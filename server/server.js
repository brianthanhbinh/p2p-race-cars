import { WebSocketServer } from "ws";
import { createServer } from "node:http";

const port=Number(process.env.PORT)||3001;
const http=createServer((req,res)=>{
  if(req.url==="/health"){res.writeHead(200,{"content-type":"application/json"});res.end(JSON.stringify({ok:true,service:"random-rush-signaling"}));return;}
  res.writeHead(404);res.end("Not found");
});
const wss=new WebSocketServer({server:http,maxPayload:64*1024});
const rooms=new Map();
const peers=new Map();
const send=(ws,data)=>{if(ws.readyState===1)ws.send(JSON.stringify(data));};
function leave(ws){
 const info=peers.get(ws);if(!info)return;
 peers.delete(ws);
 const room=rooms.get(info.room);if(!room)return;
 if(info.role==="host"){
  for(const client of room.clients.values())send(client,{type:"host-left"});
  rooms.delete(info.room);
 }else{
  room.clients.delete(info.peer);
  send(room.host,{type:"peer-left",peer:info.peer});
  if(!room.host&&room.clients.size===0)rooms.delete(info.room);
 }
}
wss.on("connection",ws=>{
 let info=null;
 ws.on("message",raw=>{
  let m;try{m=JSON.parse(raw.toString())}catch{return;}
  if(!m||typeof m.type!=="string")return;
  if(m.type==="host"){
   const room=String(m.room||"").toUpperCase();
   if(!/^[A-Z0-9_-]{3,24}$/.test(room)){send(ws,{type:"error",code:"invalid-room",message:"Invalid room ID"});return;}
   const existing=rooms.get(room);
   if(existing?.host?.readyState===1){send(ws,{type:"error",code:"unavailable-id",message:"Room ID is already in use"});return;}
   info={role:"host",room,peer:String(m.peer||"")};peers.set(ws,info);rooms.set(room,{host:ws,hostPeer:info.peer,clients:new Map()});send(ws,{type:"ready"});return;
  }
  if(m.type==="hello"){info={role:"join",room:"",peer:String(m.peer||"")};peers.set(ws,info);send(ws,{type:"ready"});return;}
  if(!info){send(ws,{type:"error",code:"not-registered",message:"Register before sending messages"});return;}
  if(m.type==="join"&&info.role==="join"){
   const roomCode=String(m.room||"").toUpperCase(),room=rooms.get(roomCode);
   if(!room||room.host.readyState!==1){send(ws,{type:"error",code:"room-not-found",message:"Room not found or host offline"});return;}
   if(room.clients.size>=12){send(ws,{type:"error",code:"room-full",message:"Room is full"});return;}
   info.room=roomCode;room.clients.set(info.peer,ws);send(ws,{type:"joined",room:roomCode});send(room.host,{type:"peer-joined",peer:info.peer});return;
  }
  if(m.type==="signal"&&typeof m.to==="string"&&m.payload&&typeof m.payload==="object"){
   const room=rooms.get(info.room);if(!room)return;
   const target=m.to===room.hostPeer?room.host:room.clients.get(m.to);
   if(target)send(target,{type:"signal",from:info.peer,payload:m.payload});
  }
 });
 ws.on("close",()=>leave(ws));
 ws.on("error",()=>leave(ws));
});
http.listen(port,"0.0.0.0",()=>console.log("Random Rush signaling server listening on "+port));
