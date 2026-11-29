# Random Rush

A 3D browser arcade racer with procedural tracks, solo AI, and browser-to-browser multiplayer.

## Run locally

Open the project with a local static web server, for example:

```bash
python -m http.server 8000
```

Then visit http://localhost:8000.

## Multiplayer

Multiplayer uses [Trystero](https://trystero.dev/) with its default public Nostr signaling relays. No dedicated game server, custom signaling server, or Render deployment is required.

- Host: choose a room ID or leave it blank for a generated code, then click **Host P2P**.
- Join: enter the host's room code and click **Join room**.
- Keep the host's browser open while playing.

Trystero uses signaling relays only to discover peers and exchange encrypted connection setup. Once connected, race data travels directly between browsers over WebRTC. WebRTC still uses ICE; some restrictive networks may need TURN relay support and may not connect directly.

## Controls

- W / Up: accelerate
- S / Down: brake / reverse
- A / D or Left / Right: steer
- Q: dash
- E: glide while falling
- 1 / Space: rocket
