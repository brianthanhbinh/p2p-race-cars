# Random Rush

Random Rush is a browser-based 3D racing game. The frontend is hosted on GitHub Pages.

## Multiplayer service

Multiplayer uses a standalone WebSocket signaling service and WebRTC data channels. If direct WebRTC cannot connect, game packets automatically fall back to WebSocket relay so players can still race without depending on P2A's PeerJS setup.

### Deploy the signaling service

1. Open Render and create a new **Blueprint** from this repository.
2. Render reads `render.yaml` and creates `random-rush-signal-brianthanhbinh`.
3. Wait for `/health` to report `ok: true`.
4. The frontend expects `wss://random-rush-signal-brianthanhbinh.onrender.com`. If Render assigns another hostname, set `window.RR_SIGNAL_SERVER_URL` in `index.html` before `src/main.js` loads.

The free Render service may sleep when idle; the first connection after inactivity can take longer.
