# ChiQ Web Remote

A web-based remote control for **ChiQ smart TVs** (and any Android TV / Google TV).
Run it on a computer on the same network as your TV, then open the page on your
phone or laptop and use it as a full remote — D-pad, volume, channels, media
controls, app shortcuts and a number pad.

It uses Google's official **Android TV Remote v2** protocol (the same one the
Google TV app uses), so the first time you connect, the TV shows a 6-digit
pairing code that you type into the app. After that it stays paired.

<p align="center">
  <em>Power · D-pad · Volume / Channel rockers · Media transport · App launcher · Number pad</em>
</p>

## Requirements

- Node.js 18+ (tested on Node 22)
- A ChiQ / Android TV / Google TV on the **same local network** as the computer
  running this app
- The TV's IP address

## Quick start

```bash
npm install
npm start
```

Then open **http://localhost:3000** in a browser.

To use it from your phone, find the LAN IP of the computer running the app
(e.g. `192.168.1.20`) and open `http://192.168.1.20:3000` on the phone — make
sure the phone is on the same Wi-Fi.

## First-time pairing

1. Find your TV's IP address:
   *Settings ▸ Network & Internet* (Google TV), or
   *Settings ▸ Device Preferences ▸ About ▸ Status* (Android TV).
2. Enter the IP in the app and tap **Connect**.
3. A 6-digit code appears on the TV. Type it into the app and tap **Pair**.
4. Done — the remote screen appears and the pairing is remembered.

The TV's certificate is stored locally in `.data/` (git-ignored) so you only
pair once per TV.

## Features

- **Power** — toggles the TV on/off (works while the TV is in standby on most
  models).
- **D-pad + OK**, **Back**, **Home**, **Menu**.
- **Volume** rocker with live on-screen volume readout, plus **Mute**.
- **Channel** up/down and **Guide**.
- **Media transport** — play/pause, skip, rewind, fast-forward.
- **App shortcuts** — YouTube, Netflix, Prime Video, Disney+, Stan, Spotify
  (edit the `APPS` list in `public/app.js` to add your own).
- **Number pad**, Info and Search.
- **Live state** over Server-Sent Events: connection status, current volume and
  the currently open app update in real time.

## How it works

```
Browser (public/)  ──HTTP/JSON + SSE──▶  Node server (server.js)
                                              │
                                              ▼
                                   androidtv-remote  ──TLS──▶  ChiQ TV
                                   (Android TV Remote v2)      :6466 / :6467
```

- `server.js` — Express server exposing a small JSON API and an SSE stream.
- `lib/tv.js` — wraps the [`androidtv-remote`](https://www.npmjs.com/package/androidtv-remote)
  library, manages the pairing/connection state machine and persists
  per-TV certificates.
- `public/` — the mobile-first remote UI (no build step, plain HTML/CSS/JS).

### API

| Method & path        | Body                          | Purpose                          |
| -------------------- | ----------------------------- | -------------------------------- |
| `GET  /api/state`    | —                             | Current connection + TV state    |
| `GET  /api/events`   | — (SSE)                       | Live state updates               |
| `POST /api/connect`  | `{ "host": "192.168.1.50" }`  | Connect / start pairing          |
| `POST /api/pair`     | `{ "code": "123456" }`        | Submit the on-screen pairing code|
| `POST /api/key`      | `{ "key": "KEYCODE_HOME" }`   | Send a key press                 |
| `POST /api/power`    | —                             | Power toggle                     |
| `POST /api/app`      | `{ "link": "https://…" }`     | Launch an app / deep link        |
| `POST /api/disconnect` | —                           | Disconnect                       |

## Configuration

- `PORT` — HTTP port (default `3000`).
- `HOST` — bind address (default `0.0.0.0`, so it's reachable from your phone).

```bash
PORT=8080 npm start
```

## Troubleshooting

- **Can't connect / pairing code never appears** — confirm the IP is correct and
  the phone/computer and TV are on the same network/VLAN. Some routers isolate
  wireless clients ("AP isolation"); disable that.
- **"TV is not connected" when pressing buttons** — the TV may have dropped the
  connection (e.g. powered fully off). Reconnect from the app.
- **Pairing fails repeatedly** — delete the matching file in `.data/` and pair
  again.
- **Ports** — the app talks to the TV on TCP `6467` (pairing) and `6466`
  (remote). These must not be blocked on your network.

## Notes

This project is not affiliated with ChiQ / Changhong or Google. "Android TV" and
"Google TV" are trademarks of Google LLC.
