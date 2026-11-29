// PeerJS is used only for signaling and establishing the WebRTC connection.
// Game packets are sent through PeerJS DataConnections (WebRTC data channels).
const PEER_OPTIONS = {
  debug: 1,
  // Keep PeerJS's default ICE configuration so its configured STUN/TURN
  // servers can help establish direct peer connections on more networks.
};

export class RandomRushPeer {
  constructor({ role, room = "" }) {
    const PeerClient = window.Peer;
    if (typeof PeerClient !== "function") {
      throw new Error("PeerJS did not load. Check the PeerJS CDN connection and refresh.");
    }

    this.role = role;
    this.room = room;
    this.peer = role === "host"
      ? new PeerClient("1ps2p-creative-" + room, PEER_OPTIONS)
      : new PeerClient(undefined, PEER_OPTIONS);
  }

  get id() {
    return this.peer.id;
  }

  on(eventName, callback) {
    this.peer.on(eventName, callback);
    return this;
  }

  connect(peerId, options = { reliable: true }) {
    return this.peer.connect(peerId, options);
  }

  reconnect() {
    return this.peer.reconnect();
  }

  destroy() {
    if (!this.peer.destroyed) this.peer.destroy();
  }
}

window.RR_NETWORK_READY = true;
