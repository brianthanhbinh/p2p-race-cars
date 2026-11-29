import assert from "node:assert/strict";
import fs from "node:fs";

const html = fs.readFileSync("index.html", "utf8");
const network = fs.readFileSync("src/network.js", "utf8");
const main = fs.readFileSync("src/main.js", "utf8");
const readme = fs.readFileSync("README.md", "utf8");

assert.match(html, /peerjs@1\.5\.5\/dist\/peerjs\.min\.js/);
assert.ok(html.indexOf("peerjs.min.js") < html.indexOf('src="./src/main.js'), "PeerJS must load before the game module");
assert.match(network, /new PeerClient\("1ps2p-creative-" \+ room/);
assert.match(network, /this\.peer\.connect\(peerId, options\)/);
assert.match(main, /conn\.on\("data"/);
assert.doesNotMatch(network, /WebSocket|SIGNAL_URL|relay/i);
assert.doesNotMatch(readme, /Render|WebSocket relay|game server/i);
assert.ok(!fs.existsSync("server.js"), "No custom signaling/game server should remain");
assert.ok(!fs.existsSync("render.yaml"), "No Render deployment config should remain");

console.log("PASS: PeerJS signaling + WebRTC data connections are configured; no Render/WebSocket backend remains.");
