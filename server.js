import express from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { tv } from './lib/tv.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = process.env.PORT || 3000;
const HOST = process.env.HOST || '0.0.0.0';

const app = express();
app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

// Small helper so route handlers can throw and return a clean JSON error.
const handle = (fn) => async (req, res) => {
  try {
    const result = await fn(req, res);
    if (!res.headersSent) res.json(result ?? { ok: true });
  } catch (err) {
    res.status(400).json({ ok: false, error: err?.message || String(err) });
  }
};

// --- State + live updates -------------------------------------------------

app.get('/api/state', (_req, res) => res.json(tv.state));

// Server-Sent Events: pushes the TV state to the browser whenever it changes.
app.get('/api/events', (req, res) => {
  res.set({
    'Content-Type': 'text/event-stream',
    'Cache-Control': 'no-cache',
    Connection: 'keep-alive',
  });
  res.flushHeaders?.();

  const send = (state) => res.write(`data: ${JSON.stringify(state)}\n\n`);
  send(tv.state); // prime with current state

  const onUpdate = (state) => send(state);
  tv.on('update', onUpdate);

  // Keep the connection alive through proxies.
  const ping = setInterval(() => res.write(': ping\n\n'), 25000);

  req.on('close', () => {
    clearInterval(ping);
    tv.off('update', onUpdate);
  });
});

// --- Connection / pairing -------------------------------------------------

app.post('/api/connect', handle((req) => tv.connect(req.body?.host)));
app.post('/api/pair', handle((req) => tv.submitCode(req.body?.code)));
app.post('/api/disconnect', handle(() => { tv.disconnect(); return tv.state; }));

// --- Commands -------------------------------------------------------------

app.post('/api/key', handle((req) => {
  tv.sendKey(req.body?.key, req.body?.direction);
  return { ok: true };
}));

app.post('/api/power', handle(() => { tv.sendPower(); return { ok: true }; }));

app.post('/api/app', handle((req) => {
  tv.sendAppLink(req.body?.link);
  return { ok: true };
}));

app.listen(PORT, HOST, () => {
  console.log(`ChiQ Web Remote running at http://localhost:${PORT}`);
  console.log('Open it from your phone using this computer\'s LAN IP, e.g. http://192.168.x.x:' + PORT);
});
