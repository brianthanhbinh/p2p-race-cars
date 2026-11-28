# Random Rush

A 3D browser arcade racer: third-person chase camera, cars, deterministic procedural tracks, solo AI opponents, and browser-to-browser multiplayer using PeerJS/WebRTC.

## Run
Serve the repository root over HTTP. For example, with Python:
`python -m http.server 8000`
Then open http://localhost:8000.

## Controls
- W / Up: accelerate
- S / Down: brake / reverse
- A / D or Left / Right: steer
- Space: handbrake
- R: restart with a new solo track

## P2P
1. One player selects **Host P2P** and shares the generated code.
2. Other players paste the code and select **Join race**.
3. The host sends a deterministic track seed; clients generate the same course locally.
4. Players exchange car states over WebRTC, using PeerJS for signaling.

This is an early playable prototype. The host relays car positions; it does not yet implement authoritative collision validation, matchmaking, reconnection, or anti-cheat. PeerJS's public signaling infrastructure is used for connection setup.

## Deploy
This is a static site and needs no build step. It can be deployed to GitHub Pages or another static host.