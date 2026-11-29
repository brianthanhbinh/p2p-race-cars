# Random Rush

Random Rush is a browser-based 3D racing game hosted on GitHub Pages.

## Multiplayer

Multiplayer uses **PeerJS for signaling** and **WebRTC data channels for peer-to-peer gameplay**.

- PeerJS's public cloud helps players discover each other and exchange connection details.
- After the connection is established, car positions, race updates, and chat travel directly between players over WebRTC.
- There is no game server, WebSocket relay, Render service, or self-hosted backend in this project.
- Direct connections can fail on networks that block WebRTC or cannot establish a usable ICE route. In that case, players need to try another network; the game does not relay gameplay through a server.

The PeerJS public cloud is an external service and its availability or free access is not guaranteed forever.
