# Random Rush

A 3D browser arcade racer with procedural tracks, solo AI, and browser-to-browser multiplayer.

## Run locally

1. Install Node.js.
2. Run `npm install`.
3. Run `npm start` to start the WebSocket signaling service on port 3001.
4. In another terminal, run `python -m http.server 8000` from the repository root.
5. Open `http://localhost:8000`.

For local play, set `window.RANDOM_RUSH_SIGNAL_URL = "ws://localhost:3001"` before loading `src/main.js` (or temporarily change the default in `src/network.js`).

## Multiplayer deployment

The game remains a static site. Deploy the repository's signaling service separately on Render using the included `render.yaml` blueprint. The default browser endpoint is `wss://random-rush-signaling.onrender.com`; if Render assigns a different hostname, set `window.RANDOM_RUSH_SIGNAL_URL` to that service's `wss://...` URL in a small config script before `src/main.js`.

The signaling service only exchanges WebRTC offers, answers, and ICE candidates. Car state, chat, and race messages travel directly between browsers over WebRTC data channels. STUN is configured; some restrictive networks may still require a TURN relay service.

## Controls

- W / Up: accelerate
- S / Down: brake / reverse
- A / D or Left / Right: steer
- Q: dash
- E: glide while falling
- 1 / Space: rocket
