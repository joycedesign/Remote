// ChiQ Web Remote — frontend logic.
// Talks to the Node backend over a small JSON API and listens to live TV
// state via Server-Sent Events.

const $ = (sel) => document.querySelector(sel);

const els = {
  statusDot: $('#status-dot'),
  statusText: $('#status-text'),
  screens: {
    connect: $('#screen-connect'),
    pair: $('#screen-pair'),
    remote: $('#screen-remote'),
  },
  host: $('#host'),
  connectError: $('#connect-error'),
  code: $('#code'),
  pairError: $('#pair-error'),
  nowPlaying: $('#now-playing'),
  volReadout: $('#vol-readout'),
  apps: $('#apps'),
};

// Common Android TV app launch links. sendAppLink accepts a URL/deep link;
// these open the app (and, where supported, deep-link into it).
const APPS = [
  { name: 'YouTube',  link: 'https://www.youtube.com',         color: '#ff0000' },
  { name: 'Netflix',  link: 'https://www.netflix.com/title',   color: '#e50914' },
  { name: 'Prime',    link: 'https://app.primevideo.com',      color: '#1f9fe0' },
  { name: 'Disney+',  link: 'https://www.disneyplus.com',      color: '#113ccf' },
  { name: 'Stan',     link: 'https://play.stan.com.au',        color: '#0073ff' },
  { name: 'Spotify',  link: 'spotify://',                      color: '#1db954' },
];

let lastStatus = null;

// --- API helpers ----------------------------------------------------------

async function api(path, body) {
  const res = await fetch(path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body || {}),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || data.ok === false) {
    throw new Error(data.error || `Request failed (${res.status})`);
  }
  return data;
}

function showScreen(name) {
  for (const [key, el] of Object.entries(els.screens)) {
    el.classList.toggle('hidden', key !== name);
  }
}

// --- State handling -------------------------------------------------------

function applyState(state) {
  // Status indicator
  els.statusDot.className = 'dot ' + (state.status || '');
  const labels = {
    idle: 'Not connected',
    connecting: 'Connecting…',
    awaiting_code: 'Waiting for code',
    connected: state.host ? `Connected · ${state.host}` : 'Connected',
    error: 'Error',
  };
  els.statusText.textContent = labels[state.status] || state.status;

  // Screen routing (only switch when status actually changes to avoid
  // clobbering whatever the user is typing).
  if (state.status !== lastStatus) {
    if (state.status === 'connected') showScreen('remote');
    else if (state.status === 'awaiting_code') showScreen('pair');
    else if (state.status === 'idle') showScreen('connect');
    // 'connecting' / 'error' keep the current screen.
    lastStatus = state.status;
  }

  if (state.status === 'error' && state.error) {
    const target = els.screens.pair.classList.contains('hidden')
      ? els.connectError : els.pairError;
    target.textContent = state.error;
  }

  // Volume readout
  if (state.volume && typeof state.volume.level === 'number') {
    els.volReadout.textContent = state.volume.muted ? 'MUTE' : state.volume.level;
  } else {
    els.volReadout.textContent = '—';
  }

  // Now playing
  if (state.currentApp) {
    const pretty = String(state.currentApp).split('.').pop();
    els.nowPlaying.innerHTML = `Open: <strong>${pretty}</strong>`;
  } else {
    els.nowPlaying.textContent = '';
  }
}

function connectEvents() {
  const es = new EventSource('/api/events');
  es.onmessage = (e) => {
    try { applyState(JSON.parse(e.data)); } catch { /* ignore */ }
  };
  es.onerror = () => { /* EventSource auto-reconnects */ };
}

// --- Actions --------------------------------------------------------------

async function doConnect() {
  els.connectError.textContent = '';
  const host = els.host.value.trim();
  if (!host) { els.connectError.textContent = 'Please enter the TV IP address.'; return; }
  localStorage.setItem('chiq-host', host);
  try {
    await api('/api/connect', { host });
  } catch (err) {
    els.connectError.textContent = err.message;
  }
}

async function doPair() {
  els.pairError.textContent = '';
  const code = els.code.value.trim();
  if (code.length < 4) { els.pairError.textContent = 'Enter the code from your TV.'; return; }
  try {
    await api('/api/pair', { code });
    els.code.value = '';
  } catch (err) {
    els.pairError.textContent = err.message;
  }
}

async function sendKey(key) {
  try { await api('/api/key', { key }); }
  catch (err) { flashStatus(err.message); }
}

let flashTimer;
function flashStatus(msg) {
  els.statusText.textContent = msg;
  clearTimeout(flashTimer);
  flashTimer = setTimeout(() => fetch('/api/state').then(r => r.json()).then(applyState), 1800);
}

// --- Wire up UI -----------------------------------------------------------

function buildApps() {
  els.apps.innerHTML = '';
  for (const a of APPS) {
    const btn = document.createElement('button');
    btn.className = 'app-btn';
    btn.textContent = a.name;
    btn.style.borderColor = a.color;
    btn.style.color = a.color;
    btn.addEventListener('click', async () => {
      try { await api('/api/app', { link: a.link }); }
      catch (err) { flashStatus(err.message); }
    });
    els.apps.appendChild(btn);
  }
}

function init() {
  els.host.value = localStorage.getItem('chiq-host') || '';

  $('#btn-connect').addEventListener('click', doConnect);
  els.host.addEventListener('keydown', (e) => { if (e.key === 'Enter') doConnect(); });

  $('#btn-pair').addEventListener('click', doPair);
  els.code.addEventListener('keydown', (e) => { if (e.key === 'Enter') doPair(); });
  $('#btn-cancel-pair').addEventListener('click', () => api('/api/disconnect'));

  $('#btn-disconnect').addEventListener('click', () => api('/api/disconnect'));

  // Power has its own endpoint.
  document.querySelectorAll('[data-power]').forEach((b) =>
    b.addEventListener('click', async () => {
      try { await api('/api/power'); } catch (err) { flashStatus(err.message); }
    }));

  // Every [data-key] button sends that keycode.
  document.querySelectorAll('[data-key]').forEach((b) =>
    b.addEventListener('click', () => sendKey(b.dataset.key)));

  buildApps();
  connectEvents();
}

document.addEventListener('DOMContentLoaded', init);
