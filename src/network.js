const DEFAULT_SIGNAL_URL = "wss://random-rush-signaling.onrender.com";
const SIGNAL_URL = window.RANDOM_RUSH_SIGNAL_URL || DEFAULT_SIGNAL_URL;

class Emitter {
  constructor(){ this.handlers = new Map(); }
  on(type, fn){ if(!this.handlers.has(type)) this.handlers.set(type,[]); this.handlers.get(type).push(fn); return this; }
  emit(type, value){ for(const fn of this.handlers.get(type)||[]) { try{ fn(value); }catch(e){ console.error(e); } } }
}

class DataLink extends Emitter {
  constructor(peerId, pc, channel){
    super(); this.peer=peerId; this.pc=pc; this.channel=channel; this.open=false; this.closed=false;
    this.pending=[];
    channel.onopen=()=>{ if(this.closed)return; this.open=true; this.emit("open"); for(const msg of this.pending.splice(0)) this.send(msg); };
    channel.onmessage=e=>{ let value; try{value=JSON.parse(e.data)}catch{return} this.emit("data",value); };
    channel.onerror=e=>this.emit("error",e);
    channel.onclose=()=>this.finish();
    pc.onconnectionstatechange=()=>{ if(["failed","closed"].includes(pc.connectionState))this.finish(); };
  }
  send(value){ if(this.closed)return; const raw=JSON.stringify(value); if(this.open&&this.channel.readyState==="open")this.channel.send(raw); else this.pending.push(value); }
  finish(){ if(this.closed)return; this.closed=true;this.open=false;this.emit("close");try{this.pc.close()}catch{} }
  close(){this.finish();}
}

class PendingLink extends Emitter {
  constructor(peer){super();this.peer=peer;this.open=false;this.closed=false;this.real=null;this.pending=[];}
  attach(real){
    if(this.closed){real.close();return;}
    this.real=real;
    for(const type of ["open","data","close","error"])real.on(type,value=>{
      if(type==="open")this.open=true;
      if(type==="close"){this.open=false;this.closed=true;}
      this.emit(type,value);
    });
    for(const value of this.pending.splice(0))real.send(value);
  }
  send(value){if(this.closed)return;if(this.real)this.real.send(value);else this.pending.push(value);}
  close(){this.closed=true;this.open=false;this.real?.close();this.emit("close");}
}

export class SignalPeer extends Emitter {
  constructor(role, room=""){
    super(); this.role=role;this.room=room;this.id="rr-"+crypto.randomUUID().replaceAll("-","").slice(0,16);
    this.socket=null;this.destroyed=false;this.links=new Map();this.waiting=new Map();this.ready=false;this.joinPc=null;this.pendingIce=[];
    this.connectSocket();
  }
  connectSocket(){
    let ws;
    try{ws=new WebSocket(SIGNAL_URL)}catch(e){this.emit("error",e);return}
    this.socket=ws;
    ws.onopen=()=>{
      if(this.destroyed)return;
      ws.send(JSON.stringify(this.role==="host"?{type:"host",room:this.room,peer:this.id}:{type:"hello",peer:this.id}));
    };
    ws.onmessage=e=>{let m;try{m=JSON.parse(e.data)}catch{return}this.handle(m)};
    ws.onerror=e=>{this.emit("error",e);};
    ws.onclose=()=>{if(!this.destroyed){this.ready=false;this.emit("disconnected");}};
  }
  sendSignal(message){if(this.socket?.readyState===WebSocket.OPEN)this.socket.send(JSON.stringify(message));}
  handle(m){
    if(m.type==="ready"){this.ready=true;this.emit("open",this.id);return;}
    if(m.type==="error"){this.emit("error",Object.assign(new Error(m.message||"Signaling error"),{type:m.code||"server-error"}));return;}
    if(m.type==="peer-joined"&&this.role==="host"){this.acceptPeer(m.peer);return;}
    if(m.type==="peer-left"&&this.role==="host"){this.links.get(m.peer)?.close();return;}
    if(m.type==="joined"&&this.role==="join"){this.room=m.room;return;}
    if(m.type==="host-left"){this.emit("error",Object.assign(new Error("Host left the room"),{type:"host-left"}));return;}
    if(m.type==="signal")this.handleSignal(m.from,m.payload);
  }
  async acceptPeer(peerId){
    if(this.links.has(peerId))return;
    const pc=new RTCPeerConnection({iceServers:[{urls:"stun:stun.l.google.com:19302"},{urls:"stun:stun1.l.google.com:19302"}]});
    const channel=pc.createDataChannel("game",{ordered:true});
    const link=new DataLink(peerId,pc,channel);this.links.set(peerId,link);
    link.on("close",()=>this.links.delete(peerId));
    pc.onicecandidate=e=>{if(e.candidate)this.sendSignal({type:"signal",to:peerId,payload:{kind:"ice",candidate:e.candidate}})};
    try{const offer=await pc.createOffer();await pc.setLocalDescription(offer);this.sendSignal({type:"signal",to:peerId,payload:{kind:"offer",description:pc.localDescription}});this.emit("connection",link);}
    catch(e){link.finish();this.emit("error",e);}
  }
  async handleSignal(from,payload){
    if(this.role==="join"&&payload.kind==="offer"){
      let link=this.links.get(from);
      if(link)return;
      const pc=new RTCPeerConnection({iceServers:[{urls:"stun:stun.l.google.com:19302"},{urls:"stun:stun1.l.google.com:19302"}]});
      this.joinPc=pc;
      pc.ondatachannel=e=>{link=new DataLink(from,pc,e.channel);this.links.set(from,link);this.pendingJoin?.attach(link);link.on("close",()=>this.links.delete(from));};
      pc.onicecandidate=e=>{if(e.candidate)this.sendSignal({type:"signal",to:from,payload:{kind:"ice",candidate:e.candidate}})};
      try{await pc.setRemoteDescription(payload.description);for(const candidate of this.pendingIce.splice(0))await pc.addIceCandidate(candidate);const answer=await pc.createAnswer();await pc.setLocalDescription(answer);this.sendSignal({type:"signal",to:from,payload:{kind:"answer",description:pc.localDescription}});}
      catch(e){this.emit("error",e);}
      return;
    }
    if(this.role==="join"&&payload.kind==="ice"&&!this.joinPc){if(payload.candidate)this.pendingIce.push(payload.candidate);return;}
    const link=this.links.get(from);if(!link){if(this.role==="join"&&payload.kind==="ice"&&this.joinPc){try{await this.joinPc.addIceCandidate(payload.candidate)}catch(e){console.warn(e)}}return;}
    try{
      if(payload.kind==="answer")await link.pc.setRemoteDescription(payload.description);
      if(payload.kind==="ice"&&payload.candidate)await link.pc.addIceCandidate(payload.candidate);
    }catch(e){console.warn("[Random Rush] ICE/signaling update failed",e);}
  }
  connect(room){
    this.role="join";this.room=room;
    const proxy=new PendingLink("host");
    const attach=()=>{
      if(this.socket?.readyState===WebSocket.OPEN)this.sendSignal({type:"join",room,peer:this.id});
      else if(!this.destroyed)setTimeout(attach,100);
    };
    attach();
    this.pendingJoin=proxy;
    return proxy;
  }
  destroy(){
    this.destroyed=true;
    for(const link of this.links.values())link.close();
    this.links.clear();
    try{this.socket?.close()}catch{}
  }
}
