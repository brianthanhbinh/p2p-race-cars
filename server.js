const http = require("node:http");
const { WebSocketServer, WebSocket } = require("ws");
const { randomUUID } = require("node:crypto");

const rooms = new Map();
const clients = new Map();
const server = http.createServer((req,res)=>{
  if(req.url==="/health"){res.writeHead(200,{"content-type":"application/json"});res.end(JSON.stringify({ok:true,rooms:rooms.size,clients:clients.size}));return;}
  res.writeHead(200,{"content-type":"text/plain"});res.end("Random Rush signaling service");
});
const wss = new WebSocketServer({server,maxPayload:128*1024});
function send(ws,payload){if(ws?.readyState===WebSocket.OPEN)ws.send(JSON.stringify(payload));}
function roomFor(code){let room=rooms.get(code);if(!room){room={host:null,guests:new Map()};rooms.set(code,room);}return room;}
function removeClient(ws){
  const meta=clients.get(ws);if(!meta)return;clients.delete(ws);
  const room=rooms.get(meta.room);if(!room)return;
  if(meta.role==="host"){
    for(const guest of room.guests.values())send(guest,{type:"host-left"});
    rooms.delete(meta.room);
  }else{
    room.guests.delete(meta.id);send(room.host,{type:"peer-left",peerId:meta.id});
    if(!room.host&&!room.guests.size)rooms.delete(meta.room);
  }
}
wss.on("connection",ws=>{
  const id=randomUUID();ws.clientId=id;
  ws.on("message",raw=>{
    let msg;try{msg=JSON.parse(raw.toString());}catch{return;}
    if(msg.type==="host"){
      const code=String(msg.room||"").toUpperCase();
      if(!/^[A-Z0-9_-]{3,24}$/.test(code)){send(ws,{type:"room-error",code:"INVALID",message:"Invalid room code"});return;}
      const room=roomFor(code);
      if(room.host&&room.host.readyState===WebSocket.OPEN){send(ws,{type:"room-error",code:"TAKEN",message:"Room ID is already in use"});return;}
      room.host=ws;clients.set(ws,{role:"host",room:code,id:"host"});send(ws,{type:"host-ready",room:code});return;
    }
    if(msg.type==="join"){
      const code=String(msg.room||"").toUpperCase(),room=rooms.get(code);
      if(!room?.host||room.host.readyState!==WebSocket.OPEN){send(ws,{type:"room-error",code:"NOT_FOUND",message:"Room not found"});return;}
      if(room.guests.size>=12){send(ws,{type:"room-error",code:"FULL",message:"Room is full"});return;}
      room.guests.set(id,ws);clients.set(ws,{role:"guest",room:code,id});
      send(ws,{type:"room-joined",hostId:"host"});
      send(room.host,{type:"peer-joined",peerId:id});return;
    }
    const meta=clients.get(ws);if(!meta)return;
    const room=rooms.get(meta.room);if(!room)return;
    if(msg.type==="signal"&&typeof msg.to==="string"){
      const target=msg.to==="host"?room.host:room.guests.get(msg.to);
      send(target,{type:"signal",from:meta.id,payload:msg.payload});return;
    }
    if(msg.type==="data"&&typeof msg.to==="string"){
      const target=msg.to==="host"?room.host:room.guests.get(msg.to);
      send(target,{type:"data",from:meta.id,payload:msg.payload});return;
    }
    if(msg.type==="leave-peer"&&meta.role==="host"){
      const guest=room.guests.get(msg.peerId);if(guest){send(guest,{type:"host-left"});room.guests.delete(msg.peerId);}return;
    }
    if(msg.type==="leave")removeClient(ws);
  });
  ws.on("close",()=>removeClient(ws));
  ws.on("error",()=>removeClient(ws));
});
const port=Number(process.env.PORT)||10000;
server.listen(port,"0.0.0.0",()=>console.log("Random Rush signaling listening on "+port));
