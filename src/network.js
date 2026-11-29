const SIGNAL_URL = window.RR_SIGNAL_SERVER_URL || "wss://random-rush-signal-brianthanhbinh.onrender.com";
const ICE_CONFIG = {
  iceServers: [
    { urls: "stun:stun.l.google.com:19302" },
    { urls: "stun:stun.cloudflare.com:3478" }
  ],
  iceCandidatePoolSize: 8
};

class Events {
  constructor(){ this.handlers = new Map(); }
  on(name, fn){ if(!this.handlers.has(name)) this.handlers.set(name,[]); this.handlers.get(name).push(fn); return this; }
  emit(name, value){ for(const fn of this.handlers.get(name)||[]) { try{ fn(value); }catch(error){ console.error("[Random Rush Net] event handler",error); } } }
}

class RoomLink extends Events {
  constructor(owner, peerId){
    super(); this.owner=owner; this.peer=peerId; this.open=false; this.closed=false;
    this.pc=null; this.channel=null; this.pendingCandidates=[]; this.relay=true;
    this.fallbackTimer=setTimeout(()=>this.markOpen(true),9000);
  }
  markOpen(relay){
    if(this.closed)return;
    if(relay)this.relay=true;
    if(!this.open){this.open=true;this.emit("open");}
  }
  setup(initiator){
    if(this.pc || this.closed)return;
    const pc=this.pc=new RTCPeerConnection(ICE_CONFIG);
    pc.onicecandidate=e=>{if(e.candidate)this.owner.signal(this.peer,{kind:"candidate",candidate:e.candidate});};
    pc.onconnectionstatechange=()=>{
      if(pc.connectionState==="failed" || pc.connectionState==="closed")this.markOpen(true);
    };
    pc.ondatachannel=e=>this.attachChannel(e.channel);
    if(initiator)this.attachChannel(pc.createDataChannel("random-rush",{ordered:true}));
  }
  attachChannel(channel){
    this.channel=channel;
    channel.onopen=()=>{clearTimeout(this.fallbackTimer);this.relay=false;this.markOpen(false);};
    channel.onmessage=e=>{try{this.emit("data",JSON.parse(e.data));}catch(error){console.warn("[Random Rush Net] invalid packet",error);}};
    channel.onclose=()=>{if(!this.closed)this.markOpen(true);this.emit("close");};
    channel.onerror=()=>this.markOpen(true);
  }
  async receiveSignal(payload){
    try{
      if(payload.kind==="offer"){
        this.setup(false);
        await this.pc.setRemoteDescription(payload.description);
        for(const candidate of this.pendingCandidates.splice(0))await this.pc.addIceCandidate(candidate);
        const answer=await this.pc.createAnswer();
        await this.pc.setLocalDescription(answer);
        this.owner.signal(this.peer,{kind:"answer",description:this.pc.localDescription});
      }else if(payload.kind==="answer"&&this.pc){
        await this.pc.setRemoteDescription(payload.description);
        for(const candidate of this.pendingCandidates.splice(0))await this.pc.addIceCandidate(candidate);
      }else if(payload.kind==="candidate"&&this.pc){
        if(this.pc.remoteDescription)await this.pc.addIceCandidate(payload.candidate);
        else this.pendingCandidates.push(payload.candidate);
      }
    }catch(error){console.warn("[Random Rush Net] WebRTC negotiation failed; using WebSocket relay",error);this.markOpen(true);}
  }
  send(message){
    if(this.closed)return;
    try{
      if(this.channel?.readyState==="open"&&!this.relay)this.channel.send(JSON.stringify(message));
      else this.owner.send({type:"data",to:this.peer,payload:message});
    }catch(error){console.warn("[Random Rush Net] send failed",error);this.owner.send({type:"data",to:this.peer,payload:message});}
  }
  receiveRelay(message){this.emit("data",message);}
  close(){
    if(this.closed)return;this.closed=true;clearTimeout(this.fallbackTimer);
    this.owner.send({type:"leave-peer",peerId:this.peer});
    try{this.channel?.close();}catch{}
    try{this.pc?.close();}catch{}
    this.emit("close");
  }
}

export class RandomRushPeer extends Events {
  constructor({role,room=""}){
    super();this.role=role;this.room=room;this.id=role==="host"?"1ps2p-creative-"+room:"guest-"+crypto.randomUUID();
    this.socket=null;this.links=new Map();this.destroyed=false;
    this.socket=new WebSocket(SIGNAL_URL);
    this.socket.addEventListener("open",()=>{
      if(this.role==="host")this.send({type:"host",room:this.room});
      else this.emit("open",this.id);
    });
    this.socket.addEventListener("message",event=>this.handleMessage(event));
    this.socket.addEventListener("error",()=>this.emit("error",{type:"network",message:"WebSocket signaling server unavailable"}));
    this.socket.addEventListener("close",()=>{if(!this.destroyed)this.emit("disconnected");});
  }
  send(packet){if(this.socket?.readyState===WebSocket.OPEN)this.socket.send(JSON.stringify(packet));}
  signal(to,payload){this.send({type:"signal",to,payload});}
  connect(targetId){
    const room=String(targetId||"").replace(/^1ps2p-creative-/,"");
    const link=new RoomLink(this,"pending-host");this.links.set("pending-host",link);
    link.peer="host";
    this.send({type:"join",room});
    return link;
  }
  handleMessage(event){
    let msg;try{msg=JSON.parse(event.data);}catch{return;}
    if(msg.type==="host-ready"){this.id="1ps2p-creative-"+msg.room;this.emit("open",this.id);return;}
    if(msg.type==="room-joined"){
      this.hostId=msg.hostId;
      const link=this.links.get("host")||this.links.get("pending-host");if(link){link.peer=msg.hostId;this.links.set("host",link);this.links.delete("pending-host");}
      return;
    }
    if(msg.type==="room-error"){this.emit("error",{type:msg.code==="NOT_FOUND"?"peer-unavailable":"unavailable-id",message:msg.message});return;}
    if(msg.type==="peer-joined"&&this.role==="host"){
      const link=this.makeLink(msg.peerId,true);
      this.emit("connection",link);
      return;
    }
    if(msg.type==="signal"){
      let link=this.links.get(msg.from);
      if(!link){
        link=this.makeLink(msg.from,false);
        if(this.role!=="host")this.emit("connection",link);
      }
      link.receiveSignal(msg.payload);
      return;
    }
    if(msg.type==="data"){
      const link=this.links.get(msg.from)||this.links.get("host");
      if(link)link.receiveRelay(msg.payload);
      return;
    }
    if(msg.type==="peer-left"){
      const link=this.links.get(msg.peerId);if(link){this.links.delete(msg.peerId);link.emit("close");}
      return;
    }
    if(msg.type==="host-left"){this.emit("error",{type:"network",message:"Host disconnected"});return;}
  }
  makeLink(peerId,initiator){
    let link=this.links.get(peerId);if(link)return link;
    link=new RoomLink(this,peerId);this.links.set(peerId,link);link.setup(initiator);
    if(initiator){
      link.pc.createOffer().then(offer=>link.pc.setLocalDescription(offer)).then(()=>this.signal(peerId,{kind:"offer",description:link.pc.localDescription})).catch(error=>{console.error("[Random Rush Net] offer failed",error);link.markOpen(true);});
    }
    return link;
  }
  destroy(){
    this.destroyed=true;
    for(const link of this.links.values()){link.closed=true;clearTimeout(link.fallbackTimer);try{link.pc?.close();}catch{}}
    this.links.clear();try{this.send({type:"leave"});this.socket?.close();}catch{}
  }
  reconnect(){if(!this.destroyed)this.emit("error",{type:"network",message:"Refresh to reconnect"});}
}

window.RR_NETWORK_READY = true;
