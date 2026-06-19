import { AndroidRemote, RemoteKeyCode, RemoteDirection } from 'androidtv-remote';
import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DATA_DIR = path.join(__dirname, '..', '.data');

/**
 * Manages a single connection to an Android TV / Google TV (e.g. ChiQ).
 *
 * Lifecycle / status values:
 *   idle          - nothing connected
 *   connecting    - attempting to reach the TV / start pairing
 *   awaiting_code - TV is showing a 6-digit code, waiting for user to submit it
 *   connected     - remote channel is live, commands can be sent
 *   error         - last attempt failed (see `error` field)
 *
 * Emits 'update' whenever the public state changes so the HTTP layer can push
 * it to the browser over SSE.
 */
class TvManager extends EventEmitter {
  constructor() {
    super();
    this.remote = null;
    this.host = null;
    this.status = 'idle';
    this.error = null;
    // Live state reported by the TV.
    this.powered = null;
    this.volume = null; // { level, maximum, muted }
    this.currentApp = null;

    fs.mkdirSync(DATA_DIR, { recursive: true });
  }

  get state() {
    return {
      status: this.status,
      host: this.host,
      error: this.error,
      powered: this.powered,
      volume: this.volume,
      currentApp: this.currentApp,
    };
  }

  _setStatus(status, error = null) {
    this.status = status;
    this.error = error;
    this.emit('update', this.state);
  }

  _certPath(host) {
    // One cert file per TV so multiple sets stay paired independently.
    const safe = host.replace(/[^a-z0-9._-]/gi, '_');
    return path.join(DATA_DIR, `cert-${safe}.json`);
  }

  _loadCert(host) {
    try {
      const raw = fs.readFileSync(this._certPath(host), 'utf8');
      return JSON.parse(raw);
    } catch {
      return undefined;
    }
  }

  _saveCert(host, cert) {
    if (!cert?.key || !cert?.cert) return;
    fs.writeFileSync(this._certPath(host), JSON.stringify(cert), { mode: 0o600 });
  }

  isPaired(host) {
    return Boolean(this._loadCert(host));
  }

  /**
   * Begin connecting to a TV. If we already have a stored certificate this goes
   * straight to a live connection; otherwise it triggers pairing and the TV will
   * display a code (status becomes 'awaiting_code').
   */
  async connect(host) {
    if (!host) throw new Error('Host (TV IP address) is required');

    // Tear down any previous connection first.
    this.disconnect();

    this.host = host;
    this._setStatus('connecting');

    // Watchdog: the underlying library silently swallows connection failures
    // (e.g. wrong IP, TV unreachable), so surface a timeout ourselves if we
    // never reach pairing or a live connection.
    const watchdog = setTimeout(() => {
      if (this.status === 'connecting') {
        this._setStatus('error', `Could not reach ${host}. Check the IP address and that the TV is on the same network.`);
      }
    }, 12000);
    this._clearWatchdog = () => clearTimeout(watchdog);

    const cert = this._loadCert(host);
    const remote = new AndroidRemote(host, {
      pairing_port: 6467,
      remote_port: 6466,
      service_name: 'ChiQ Web Remote',
      cert: cert ?? {},
    });
    this.remote = remote;

    remote.on('secret', () => {
      // TV is now displaying a pairing code.
      this._clearWatchdog?.();
      this._setStatus('awaiting_code');
    });

    remote.on('ready', () => {
      // Connection is live. Persist the (possibly freshly generated) cert.
      this._clearWatchdog?.();
      this._saveCert(host, remote.getCertificate());
      this._setStatus('connected');
    });

    remote.on('powered', (powered) => {
      this.powered = powered;
      this.emit('update', this.state);
    });

    remote.on('volume', (volume) => {
      this.volume = volume;
      this.emit('update', this.state);
    });

    remote.on('current_app', (app) => {
      this.currentApp = app;
      this.emit('update', this.state);
    });

    remote.on('unpaired', () => {
      this._setStatus('error', 'TV reported the remote as unpaired. Re-pair to continue.');
    });

    remote.on('error', (err) => {
      this._setStatus('error', String(err?.message || err));
    });

    // start() resolves once the remote channel is up (cert present) or stays
    // pending through pairing until sendCode() succeeds. Run it in the
    // background; events drive the status transitions.
    remote.start().catch((err) => {
      this._setStatus('error', `Could not connect to ${host}: ${err?.message || err}`);
    });

    return this.state;
  }

  /** Submit the 6-digit code shown on the TV to complete pairing. */
  async submitCode(code) {
    if (!this.remote) throw new Error('Not connecting to any TV');
    if (this.status !== 'awaiting_code') {
      throw new Error('TV is not waiting for a pairing code');
    }
    this._setStatus('connecting');
    try {
      await this.remote.sendCode(String(code).trim());
      // On success the remote channel comes up and 'ready' fires.
    } catch (err) {
      this._setStatus('error', `Pairing failed: ${err?.message || err}. Check the code and try again.`);
      throw err;
    }
    return this.state;
  }

  _ensureConnected() {
    if (!this.remote || this.status !== 'connected') {
      throw new Error('TV is not connected');
    }
  }

  /** Send a named key (validated against the Android TV keycode table). */
  sendKey(keyName, direction = 'SHORT') {
    this._ensureConnected();
    const code = RemoteKeyCode[keyName];
    if (typeof code !== 'number') {
      throw new Error(`Unknown key: ${keyName}`);
    }
    const dir = RemoteDirection[direction] ?? RemoteDirection.SHORT;
    this.remote.sendKey(code, dir);
  }

  /** Dedicated power toggle (uses the remote's power message). */
  sendPower() {
    this._ensureConnected();
    this.remote.sendPower();
  }

  /** Launch an app / deep link, e.g. a YouTube or Netflix URL. */
  sendAppLink(link) {
    this._ensureConnected();
    if (!link) throw new Error('App link is required');
    this.remote.sendAppLink(link);
  }

  disconnect() {
    this._clearWatchdog?.();
    if (this.remote) {
      try {
        this.remote.stop();
      } catch {
        /* ignore */
      }
      this.remote = null;
    }
    this.powered = null;
    this.volume = null;
    this.currentApp = null;
    if (this.status !== 'idle') this._setStatus('idle');
  }
}

export const tv = new TvManager();
export { RemoteKeyCode };
