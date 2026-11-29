import * as THREE from "https://cdn.jsdelivr.net/npm/three@0.160.0/build/three.module.js";

const $=id=>document.getElementById(id);
const scene=new THREE.Scene();scene.background=new THREE.Color(0x91d4e5);scene.fog=new THREE.Fog(0x91d4e5,110,330);
const camera=new THREE.PerspectiveCamera(66,innerWidth/innerHeight,.1,700);
const renderer=new THREE.WebGLRenderer({antialias:true});renderer.setSize(innerWidth,innerHeight);renderer.setPixelRatio(Math.min(devicePixelRatio,2));renderer.shadowMap.enabled=true;renderer.outputColorSpace=THREE.SRGBColorSpace;$("game").appendChild(renderer.domElement);
scene.add(new THREE.HemisphereLight(0xe4f7ff,0x4e6848,2));const sun=new THREE.DirectionalLight(0xffffff,2.2);sun.position.set(-60,90,40);sun.castShadow=true;sun.shadow.mapSize.set(2048,2048);scene.add(sun);
const floor=new THREE.Mesh(new THREE.PlaneGeometry(1200,1200),new THREE.MeshStandardMaterial({color:0x64a96b}));floor.rotation.x=-Math.PI/2;floor.position.y=-1;floor.receiveShadow=true;scene.add(floor);
const keys={};window.addEventListener("keydown",e=>{keys[e.code]=true;keys[e.key]=true;if(e.code==="Digit1"||e.code==="Numpad1"||e.key==="1"||e.which===49)keys.Rocket1=true;if(["ArrowUp","ArrowDown","ArrowLeft","ArrowRight","Space","Digit1","Numpad1"].includes(e.code)||e.key==="1"||e.which===49)e.preventDefault();if(e.code==="KeyR"&&mode==="solo")startSolo()});window.addEventListener("keyup",e=>{keys[e.code]=false;keys[e.key]=false;if(e.code==="Digit1"||e.code==="Numpad1"||e.key==="1"||e.which===49)keys.Rocket1=false});window.addEventListener("blur",()=>{keys.Rocket1=false});
addEventListener("resize",()=>{camera.aspect=innerWidth/innerHeight;camera.updateProjectionMatrix();renderer.setSize(innerWidth,innerHeight)});
let points=[],trackGroup=null,car=null,remotes=new Map(),peer=null,hostConn=null,links=[],mode="menu",seed=0,lap=0,lastIndex=0,raceClock=0,done=false,netClock=0,remoteId=0,multiplayerFinished=false,multiplayerFinal=[],roomPhase="lobby",spectatorIndex=0,multiplayerPrizesPaid=false;
const N=900,W=30;
let hazards=[],speedPads=[],mudPatches=[],fenceSegments=[];
let smokeParticles=[],smokeClock=0;

const LEADERBOARD_KEY="random-rush-leaderboard-v1";
function loadLeaderboard(){try{return JSON.parse(localStorage.getItem(LEADERBOARD_KEY)||"[]").filter(x=>x&&Number.isFinite(x.time)&&typeof x.name==="string").sort((a,b)=>a.time-b.time).slice(0,10)}catch{return []}}
function renderLeaderboard(){const body=$("leaderboardRows");if(!body)return;const rows=loadLeaderboard();body.innerHTML=rows.length?rows.map((r,i)=>"<tr><td>"+(i+1)+"</td><td>"+r.name.replace(/[&<>"']/g,ch=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[ch]))+"</td><td>"+r.time.toFixed(1)+"s</td></tr>").join(""):'<tr><td colspan="3">No finishes yet</td></tr>'}
function recordFinish(){if(mode!=="solo")return;const rows=loadLeaderboard();rows.push({name:car?.userData.name||"Racer",time:raceClock});rows.sort((a,b)=>a.time-b.time);try{localStorage.setItem(LEADERBOARD_KEY,JSON.stringify(rows.slice(0,10)))}catch{}renderLeaderboard()}
function escapeText(value){return String(value??"Racer").replace(/[&<>"\']/g,ch=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","\'":"&#39;"}[ch]))}
function renderRaceRows(rows,target){const el=$(target);if(!el)return;el.innerHTML=rows.length?rows.map((r,i)=>"<li><span>"+(i+1)+". "+escapeText(r.name)+"</span><span>"+(r.finished?(Number(r.time).toFixed(1)+"s"):(Math.round((r.progress||0)/ (N-1)*100)+"%"))+"</span></li>").join(""):"<li>Waiting for racers…</li>"}
function showRaceBoard(rows){$("raceBoard").hidden=false;renderRaceRows(rows,"raceBoardRows")}
function showMultiplayerResults(rows){multiplayerFinished=true;multiplayerFinal=rows.slice();roomPhase="finished";$("raceBoard").hidden=false;renderRaceRows(rows,"raceBoardRows");$("finalStandings").hidden=true;$("lobbyPanel").hidden=false;$("lobbyFinal").hidden=false;renderRaceRows(rows,"lobbyFinalRows");$("lobbyStatus").textContent="Everyone finished · host can start the next race";$("hostStart").disabled=false;$("hostStart").textContent="Start next race";}

const GARAGE_KEY="random-rush-garage-v1";
const UPGRADE_TYPES=[
 {id:"engine",name:"Engine",desc:"Raises your maximum speed",base:120},
 {id:"accel",name:"Acceleration",desc:"Reach top speed faster",base:100},
 {id:"handling",name:"Handling",desc:"Turn more sharply",base:110},
 {id:"dash",name:"Dash",desc:"Adds one extra Q dash charge per level",base:140},
 {id:"rocket",name:"Rocket Tank",desc:"More fuel for your one-use rocket boost",base:180},
 {id:"tires",name:"All-terrain Tires",desc:"Less slowdown on muddy patches",base:130},
 {id:"armor",name:"Reinforced Bumper",desc:"Reduce speed lost when hitting obstacles",base:150}
];
function loadGarage(){try{const v=JSON.parse(localStorage.getItem(GARAGE_KEY)||"null");return {coins:Math.max(0,Number.isFinite(Number(v?.coins))?Number(v.coins):250),levels:Object.fromEntries(UPGRADE_TYPES.map(x=>[x.id,Math.max(0,Math.min(5,Number(v?.levels?.[x.id])||0))]))}}catch{return {coins:250,levels:{engine:0,accel:0,handling:0,dash:0}}}}
let garage=loadGarage();
function saveGarage(){try{localStorage.setItem(GARAGE_KEY,JSON.stringify(garage))}catch{}}
function upgradeCost(item){return item.base*(garage.levels[item.id]+1)}
function renderGarage(){
 const coins=$("garageCoins"),list=$("upgradeList");if(!coins||!list)return;
 coins.textContent=garage.coins.toLocaleString()+" coins";
 list.innerHTML=UPGRADE_TYPES.map(item=>{
  const level=garage.levels[item.id],max=level>=5,cost=upgradeCost(item);
  return '<div class="upgrade"><div class="upgrade-info"><b>'+item.name+'</b><small>'+item.desc+'</small><span>LEVEL '+level+' / 5</span></div><button data-upgrade="'+item.id+'" '+(max||garage.coins<cost?'disabled':'')+'>'+(max?'MAXED':'UPGRADE · '+cost)+'</button></div>';
 }).join("");
 list.querySelectorAll("[data-upgrade]").forEach(button=>button.addEventListener("click",()=>{
  const item=UPGRADE_TYPES.find(x=>x.id===button.dataset.upgrade);if(!item)return;
  const cost=upgradeCost(item);if(garage.coins<cost||garage.levels[item.id]>=5)return;
  garage.coins-=cost;garage.levels[item.id]++;saveGarage();renderGarage();
 }));
}
function rewardRace(){if(mode!=="solo")return;const reward=50;garage.coins+=reward;saveGarage();renderGarage()}
function upgradeStat(id){return garage.levels[id]||0}


function rng(s){return()=>{s=(s*1664525+1013904223)>>>0;return s/4294967296}}
function makeTrack(s){
 seed=s>>>0;const rand=rng(seed);
 if(trackGroup)scene.remove(trackGroup);
 trackGroup=new THREE.Group();scene.add(trackGroup);points=[];hazards=[];speedPads=[];mudPatches=[];fenceSegments=[];
 // Fully randomized 3D route: sharp turns can loop back and cross earlier
 // sections. Crossings are separated vertically so a car can pass underneath.
 const count=48,controls=[];
 let routeX=0,routeZ=0,heading=rand()*Math.PI*2,elevation=34;
 for(let i=0;i<count;i++){
  if(i>0){
   heading+=((rand()-.5)*2.25);
   const step=43+rand()*22;
   routeX+=Math.sin(heading)*step;
   routeZ+=Math.cos(heading)*step;
   elevation=THREE.MathUtils.clamp(elevation+(rand()-.5)*24,14,92);
  }
  controls.push(new THREE.Vector3(routeX,elevation,routeZ));
 }
 // Detect crossings between non-adjacent control segments in the XZ plane.
 // Lift the later segment and its neighbours to guarantee at least 18 units
 // of vertical clearance (the car is under 2 units tall).
 for(let i=2;i<controls.length-1;i++){
  const a=controls[i],b=controls[i+1];
  for(let j=0;j<i-2;j++){
   const c=controls[j],d=controls[j+1];
   const rx=b.x-a.x,rz=b.z-a.z,sx=d.x-c.x,sz=d.z-c.z;
   const den=rx*sz-rz*sx;
   if(Math.abs(den)<.0001)continue;
   const qx=c.x-a.x,qz=c.z-a.z;
   const t=(qx*sz-qz*sx)/den,u=(qx*rz-qz*rx)/den;
   if(t<=.04||t>=.96||u<=.04||u>=.96)continue;
   const oldY=THREE.MathUtils.lerp(a.y,b.y,t);
   const priorY=THREE.MathUtils.lerp(c.y,d.y,u);
   if(Math.abs(oldY-priorY)<18){
    const lift=priorY+18-oldY;
    for(let k=Math.max(0,i-2);k<=Math.min(controls.length-1,i+3);k++){
     const weight=(k===i||k===i+1)?1:((k===i-1||k===i+2)?0.55:0.2);
     controls[k].y=THREE.MathUtils.clamp(controls[k].y+lift*weight,12,120);
    }
   }
  }
 }
 const curve=new THREE.CatmullRomCurve3(controls,false,"centripetal");
 for(let i=0;i<N;i++)points.push(curve.getPoint(i/(N-1)));
 const v=[],idx=[],left=[],right=[];
 for(let i=0;i<N;i++){
  const p=points[i],t=points[Math.min(i+1,N-1)].clone().sub(points[Math.max(i-1,0)]).normalize();
  const side=new THREE.Vector3(-t.z,0,t.x).normalize();
  const a=p.clone().addScaledVector(side,W/2),b=p.clone().addScaledVector(side,-W/2);
  v.push(a.x,a.y,a.z,b.x,b.y,b.z);left.push(a);right.push(b);
  if(i<N-1){const j=(i+1)*2,k=i*2;idx.push(k,j,k+1,k+1,j,j+1);}
 }
 const g=new THREE.BufferGeometry();g.setAttribute("position",new THREE.Float32BufferAttribute(v,3));g.setIndex(idx);g.computeVertexNormals();
 const road=new THREE.Mesh(g,new THREE.MeshStandardMaterial({color:0x303943,roughness:.88,side:THREE.DoubleSide}));road.receiveShadow=true;trackGroup.add(road);
 const edgeMat=new THREE.MeshStandardMaterial({color:0xf4e8bd}),railMat=new THREE.MeshStandardMaterial({color:0xffc94a,metalness:.25,roughness:.45});
 for(const arr of [left,right]){
  trackGroup.add(new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(arr,false),N*2,.22,7,false),edgeMat));
 }
 // Safety fences follow the outside edge of sharper turns.
 const fencePostMat=new THREE.MeshStandardMaterial({color:0xe8edf2,metalness:.3,roughness:.55});
 const fenceRailMat=new THREE.MeshStandardMaterial({color:0xffbd45,metalness:.25,roughness:.45});
 for(let i=1;i<N-1;i++){
  const prev=points[i].clone().sub(points[i-1]).setY(0).normalize();
  const next=points[i+1].clone().sub(points[i]).setY(0).normalize();
  const cross=prev.z*next.x-prev.x*next.z;
  const turn=Math.abs(Math.atan2(cross,THREE.MathUtils.clamp(prev.dot(next),-1,1)));
  if(turn<.014)continue;
  const p=points[i],following=points[i+1];
  const tangent=following.clone().sub(p).setY(0),length=tangent.length();
  if(length<.01)continue;
  tangent.normalize();
  const side=new THREE.Vector3(-tangent.z,0,tangent.x).multiplyScalar(cross>=0?1:-1);
  const a=p.clone().addScaledVector(side,W/2+.85);
  const b=following.clone().addScaledVector(side,W/2+.85);
  fenceSegments.push({a:a.clone(),b:b.clone()});
  const mid=a.clone().add(b).multiplyScalar(.5);
  const yaw=Math.atan2(b.x-a.x,b.z-a.z);
  if(i%3===0){
   const post=new THREE.Mesh(new THREE.BoxGeometry(.28,1.75,.28),fencePostMat);
   post.position.set(a.x,a.y+.82,a.z);post.castShadow=true;trackGroup.add(post);
  }
  for(const height of [.72,1.48]){
   const rail=new THREE.Mesh(new THREE.BoxGeometry(.2,.2,length+.18),fenceRailMat);
   rail.position.set(mid.x,mid.y+height,mid.z);rail.rotation.y=yaw;rail.castShadow=true;trackGroup.add(rail);
  }
 }
 // Repeated supports make the height of the track obvious from a distance.
 const supportMat=new THREE.MeshStandardMaterial({color:0x667786,metalness:.35,roughness:.55});
 for(let i=0;i<N;i+=12){
  const p=points[i],height=Math.max(4,p.y+1);
  const pillar=new THREE.Mesh(new THREE.CylinderGeometry(.65,.95,height,8),supportMat);
  pillar.position.set(p.x,-1+height/2,p.z);pillar.castShadow=true;trackGroup.add(pillar);
  const cap=new THREE.Mesh(new THREE.CylinderGeometry(1.15,1.15,.45,8),railMat);
  cap.position.set(p.x,p.y-.05,p.z);trackGroup.add(cap);
 }
 const dashMat=new THREE.MeshStandardMaterial({color:0xffe8a0});
 for(let i=0;i<N-1;i+=9){
  const p=points[i],t=points[i+1].clone().sub(p);
  const d=new THREE.Mesh(new THREE.BoxGeometry(.18,.06,2.5),dashMat);
  d.position.set(p.x,p.y+.12,p.z);d.rotation.y=Math.atan2(t.x,t.z);trackGroup.add(d);
 }
 // Random obstacle groups: cones, crates and lane-blocking barriers.
 const coneMat=new THREE.MeshStandardMaterial({color:0xff762e,roughness:.8});
 const crateMat=new THREE.MeshStandardMaterial({color:0xb8793d,roughness:.9});
 const stripeMat=new THREE.MeshStandardMaterial({color:0xf3d34a});
 let cursor=25;
 while(cursor<N-25){
  cursor+=9+Math.floor(rand()*15);
  const p=points[cursor],t=points[(cursor+1)%N].clone().sub(points[(cursor-1+N)%N]).normalize();
  const side=new THREE.Vector3(-t.z,0,t.x).normalize();
  const lane=(rand()-.5)*W*.62;
  const pos=p.clone().addScaledVector(side,lane);let mesh,radius=1.7;
  const type=Math.floor(rand()*5);
  if(type===0){
   mesh=new THREE.Mesh(new THREE.ConeGeometry(1.05,2.5,7),coneMat);mesh.position.set(pos.x,pos.y+1.25,pos.z);radius=1.5;
  }else if(type===1){
   mesh=new THREE.Mesh(new THREE.BoxGeometry(2.6,2.3,2.6),crateMat);mesh.position.set(pos.x,pos.y+1.15,pos.z);mesh.rotation.y=rand()*Math.PI;radius=2;
  }else if(type===2){
   mesh=new THREE.Mesh(new THREE.BoxGeometry(5.2,1.15,.65),stripeMat);mesh.position.set(pos.x,pos.y+.85,pos.z);mesh.rotation.y=Math.atan2(t.x,t.z);radius=3;
  }else if(type===3){
   mesh=new THREE.Mesh(new THREE.CylinderGeometry(.9,.9,2.1,10),new THREE.MeshStandardMaterial({color:0xe64b38,metalness:.35,roughness:.45}));mesh.position.set(pos.x,pos.y+1.05,pos.z);mesh.rotation.z=Math.PI/2;radius=1.8;
  }else{
   mesh=new THREE.Mesh(new THREE.BoxGeometry(8.5,.65,1.15),new THREE.MeshStandardMaterial({color:0xc4d2db,metalness:.45,roughness:.5}));mesh.position.set(pos.x,pos.y+.65,pos.z);mesh.rotation.y=Math.atan2(t.x,t.z);radius=4.6;
  }
  mesh.castShadow=true;mesh.receiveShadow=true;trackGroup.add(mesh);
  hazards.push({position:pos,radius,hit:false});
 }
 // Random boost pads and muddy patches are generated independently for every seed.
 const padMat=new THREE.MeshStandardMaterial({color:0x22dfff,emissive:0x07556a,metalness:.35,roughness:.3});
 const padStripe=new THREE.MeshStandardMaterial({color:0xeaffff,emissive:0x335566});
 const mudMat=new THREE.MeshStandardMaterial({color:0x59402b,roughness:1});
 const mudEdge=new THREE.MeshStandardMaterial({color:0x82613c,roughness:1});
 const placePatch=(index,material,width,length,kind)=>{
  const p=points[index],t=points[(index+1)%N].clone().sub(points[(index-1+N)%N]).normalize();
  const side=new THREE.Vector3(-t.z,0,t.x).normalize(),lane=(rand()-.5)*W*.42;
  const pos=p.clone().addScaledVector(side,lane);
  const patch=new THREE.Mesh(new THREE.BoxGeometry(width,.12,length),material);
  patch.position.set(pos.x,pos.y+.19,pos.z);patch.rotation.y=Math.atan2(t.x,t.z);trackGroup.add(patch);
  if(kind==="pad"){
   for(let stripe=-1;stripe<=1;stripe++){
    const line=new THREE.Mesh(new THREE.BoxGeometry(.18,.035,length*.78),padStripe);
    line.position.set(stripe*width*.27,.085,0);patch.add(line);
   }
   speedPads.push({position:pos,radius:Math.max(width,length)*.55});
  }else mudPatches.push({position:pos,radius:Math.max(width,length)*.55});
 };
 for(let i=28+Math.floor(rand()*30);i<N;i+=42+Math.floor(rand()*55))placePatch(i,padMat,5.5,8,"pad");
 for(let i=55+Math.floor(rand()*35);i<N;i+=50+Math.floor(rand()*65))placePatch(i,mudMat,7.5,10,"mud");
 // A few floating hoops add landmarks and make each generated route feel different.
 const hoopMat=new THREE.MeshStandardMaterial({color:0x48d8ee,metalness:.45,roughness:.25,emissive:0x073b48});
 for(let i=80+Math.floor(rand()*35);i<N-20;i+=85+Math.floor(rand()*45)){
  const p=points[i],t=points[(i+1)%N].clone().sub(points[i-1]).normalize();
  const hoop=new THREE.Mesh(new THREE.TorusGeometry(3.2,.28,10,28),hoopMat);
  hoop.position.set(p.x,p.y+4.2,p.z);hoop.rotation.y=Math.atan2(t.x,t.z);trackGroup.add(hoop);
 }
 const gold=new THREE.MeshStandardMaterial({color:0xffd13c,metalness:.25});
 for(const [pointIndex,finish] of [[0,false],[N-1,true]]){
  const p=points[pointIndex],t=points[finish?N-1:N>1?1:0].clone().sub(points[finish?N-2:0]),gate=new THREE.Group();
  gate.position.copy(p);gate.rotation.y=Math.atan2(t.x,t.z);trackGroup.add(gate);
  for(const x of [-W/2,W/2]){const post=new THREE.Mesh(new THREE.BoxGeometry(.5,6,.5),gold);post.position.set(x,3,0);gate.add(post)}
  const beam=new THREE.Mesh(new THREE.BoxGeometry(W+1,.6,.6),gold);beam.position.y=6;gate.add(beam);
  if(finish){const flag=new THREE.Mesh(new THREE.BoxGeometry(W,2,.12),new THREE.MeshStandardMaterial({color:0xffffff}));flag.position.y=4.5;gate.add(flag);}
 }
}function makeCar(name,color){const g=new THREE.Group(),paint=new THREE.MeshStandardMaterial({color,metalness:.2,roughness:.4}),glass=new THREE.MeshStandardMaterial({color:0x213e55,metalness:.25,roughness:.2}),rubber=new THREE.MeshStandardMaterial({color:0x17191d});const body=new THREE.Mesh(new THREE.BoxGeometry(2.15,.7,4),paint);body.position.y=.78;body.castShadow=true;g.add(body);const cab=new THREE.Mesh(new THREE.BoxGeometry(1.55,.72,1.9),glass);cab.position.set(0,1.45,-.25);g.add(cab);for(const x of [-1.12,1.12])for(const z of [-1.25,1.25]){const w=new THREE.Mesh(new THREE.CylinderGeometry(.42,.42,.28,12),rubber);w.rotation.z=Math.PI/2;w.position.set(x,.48,z);g.add(w)}scene.add(g);g.userData={name,speed:0,heading:0,progress:0};return g}
function nearest(p){
 let best=Infinity,bestIndex=0,bestPoint=points[0];
 for(let i=0;i<N-1;i++){
  const a=points[i],b=points[i+1],dx=b.x-a.x,dy=b.y-a.y,dz=b.z-a.z;
  const len=dx*dx+dy*dy+dz*dz;
  const t=len?THREE.MathUtils.clamp(((p.x-a.x)*dx+(p.y-a.y)*dy+(p.z-a.z)*dz)/len,0,1):0;
  const x=a.x+dx*t,y=a.y+dy*t,z=a.z+dz*t;
  const ox=p.x-x,oy=p.y-y,oz=p.z-z,d=ox*ox+oy*oy+oz*oz;
  if(d<best){best=d;bestIndex=i;bestPoint=new THREE.Vector3(x,y,z)}
 }
 return {distance:Math.sqrt(best),index:bestIndex,point:bestPoint}
}
function place(c,lane=0){const p=points[0],t=points[1].clone().sub(p).normalize(),side=new THREE.Vector3(-t.z,0,t.x);c.position.copy(p).addScaledVector(side,lane);c.position.y=p.y-.06;c.rotation.y=Math.atan2(t.x,t.z);c.userData.heading=c.rotation.y;c.userData.speed=0}
function lobbyPosition(index=0){const p=points[0],t=points[1].clone().sub(p).setY(0).normalize(),side=new THREE.Vector3(-t.z,0,t.x);return p.clone().addScaledVector(side,75).addScaledVector(t,((index%8)-3.5)*5).setY(p.y+.08)}
function moveToLobby(c,index=0){const p=lobbyPosition(index);c.position.copy(p);c.rotation.y=Math.atan2(points[1].x-points[0].x,points[1].z-points[0].z);c.userData.heading=c.rotation.y;c.userData.speed=0;c.userData.falling=false;c.userData.rocketFlying=false;c.userData.rocketVelocity=0}
function clampLobbyPosition(position){const center=lobbyPosition(0);position.x=THREE.MathUtils.clamp(position.x,center.x-42,center.x+42);position.z=THREE.MathUtils.clamp(position.z,center.z-42,center.z+42);position.y=center.y;return position}
function driveLobby(dt){if(!car)return;const u=car.userData,forward=keys.KeyW||keys.ArrowUp,back=keys.KeyS||keys.ArrowDown,left=keys.KeyA||keys.ArrowLeft,right=keys.KeyD||keys.ArrowRight,steer=(left?1:0)-(right?1:0);u.speed=THREE.MathUtils.clamp((u.speed||0)+((forward?24:back?-32:-(u.speed||0)*2.5))*dt,-10,22);u.heading+=steer*2.8*THREE.MathUtils.clamp(Math.abs(u.speed)/5,.25,1)*dt*Math.sign(u.speed||1);car.position.x+=Math.sin(u.heading)*u.speed*dt;car.position.z+=Math.cos(u.heading)*u.speed*dt;clampLobbyPosition(car.position);car.rotation.y=u.heading;car.position.y=lobbyPosition(0).y;$('speed').textContent=Math.round(Math.abs(u.speed)*3.6)}
function resolveCarCollisions(){if(!["host","solo"].includes(mode))return;const players=[{mesh:car},...Array.from(remotes.values()).filter(r=>mode==="solo"||!r.ai).map(r=>({mesh:r.mesh,remote:r}))];for(let i=0;i<players.length;i++)for(let j=i+1;j<players.length;j++){const a=players[i],b=players[j],pa=a.mesh.position,pb=b.mesh.position;if(Math.abs(pa.y-pb.y)>2.5)continue;let dx=pb.x-pa.x,dz=pb.z-pa.z,dist=Math.hypot(dx,dz),min=3.5;if(dist>=min)continue;if(dist<.001){dx=1;dz=0;dist=1}const push=(min-dist)*.52,nx=dx/dist,nz=dz/dist;pa.x-=nx*push;pa.z-=nz*push;pb.x+=nx*push;pb.z+=nz*push;if(a.remote)a.remote.mesh.userData.speed=(a.remote.mesh.userData.speed||0)*.72;else car.userData.speed*=.72;if(b.remote)b.remote.mesh.userData.speed=(b.remote.mesh.userData.speed||0)*.72;else car.userData.speed*=.72}if(mode==="host"){if(roomPhase!=="racing"||car.userData.raceFinished)clampLobbyPosition(car.position);for(const r of remotes.values())if(!r.ai&&(r.waiting||r.finished||roomPhase!=="racing"))clampLobbyPosition(r.mesh.position)}}
function ensureLobby(){if(lobbyWorld)scene.remove(lobbyWorld);const p=lobbyPosition(0),g=new THREE.Group(),mat=new THREE.MeshStandardMaterial({color:0x347b88,roughness:.85}),deck=new THREE.Mesh(new THREE.BoxGeometry(90,.8,90),mat);deck.position.set(p.x,p.y-.45,p.z);deck.receiveShadow=true;g.add(deck);const railMat=new THREE.MeshStandardMaterial({color:0xe7f2f4});for(const [x,z,w,d] of [[-45,0,.6,90],[45,0,.6,90],[0,-45,90,.6],[0,45,90,.6]]){const rail=new THREE.Mesh(new THREE.BoxGeometry(w,1.2,d),railMat);rail.position.set(p.x+x,p.y+.2,p.z+z);g.add(rail)}scene.add(g);lobbyWorld=g;return g}
let lobbyWorld=null;
function setup(seedValue,network=false){multiplayerFinished=false;multiplayerFinal=[];multiplayerPrizesPaid=false;roomPhase=network?"lobby":"racing";$("raceBoard").hidden=true;$("finalStandings").hidden=true;$("lobbyPanel").hidden=!network;$("lobbyFinal").hidden=true;makeTrack(seedValue);for(const r of remotes.values())scene.remove(r.mesh);remotes.clear();if(car)scene.remove(car);$("roomCode").hidden=true;car=makeCar($("name").value.trim()||"Racer",0xffbd32);place(car,-2);car.userData.glideEnergy=100;car.userData.rocketFuel=45+upgradeStat("rocket")*12;car.userData.rocketVelocity=0;car.userData.rocketFlying=false;car.userData.dashMaxCharges=1+upgradeStat("dash");car.userData.dashCharges=car.userData.dashMaxCharges;car.userData.dashCooldown=0;lap=0;lastIndex=0;raceClock=0;done=false;mode=network?"network":"solo";$("menu").hidden=true;$("result").hidden=true;$("lobbyPanel").hidden=!network;$("chatPanel").hidden=!network;$("leaveSession").hidden=false;$("lap").textContent="LONG TRACK";$("net").textContent=network?(mode==="host"?"Hosting":"P2P connected"):"Solo race"}
function startSolo(){mode="solo";setup(Math.floor(Math.random()*0xffffffff),false);for(let i=0;i<3;i++){const ai=makeCar(["Comet","Drift","Turbo"][i],[0x45a5ff,0xf16b73,0x80d88b][i]);place(ai,(i+1)*2);ai.userData.ai=true;remotes.set("ai"+i,{mesh:ai,ai:true})}}
function updateAbilityBars(u){
 const dashMax=u.dashMaxCharges||1,dashCharges=THREE.MathUtils.clamp(u.dashCharges??dashMax,0,dashMax),dashReady=dashCharges/dashMax;
 $("dashFill").style.width=(dashReady*100)+"%";$("dashStatus").textContent=dashCharges+"/"+dashMax+" CHARGES";
 const glide=THREE.MathUtils.clamp(u.glideEnergy??100,0,100);
 $("glideFill").style.width=glide+"%";$("glideStatus").textContent=Math.round(glide)+"%";
 $("glideFill").classList.toggle("empty",glide<1);
 const rocket=THREE.MathUtils.clamp((u.rocketFuel??45)/(45+upgradeStat("rocket")*12)*100,0,100);
 $("rocketFill").style.width=rocket+"%";$("rocketStatus").textContent=Math.round(rocket)+"%";
 $("rocketFill").classList.toggle("empty",rocket<1);
}
function spawnDashSmoke(){
 if(!car)return;
 const material=new THREE.MeshBasicMaterial({color:0xd7e0e5,transparent:true,opacity:.48,depthWrite:false});
 const puff=new THREE.Mesh(new THREE.SphereGeometry(.42,7,6),material);
 const h=car.userData.heading,side=(Math.random()-.5)*1.2;
 puff.position.set(car.position.x-Math.sin(h)*2.1+Math.cos(h)*side,car.position.y+.35,car.position.z-Math.cos(h)*2.1-Math.sin(h)*side);
 puff.userData={life:.65,maxLife:.65,driftX:(Math.random()-.5)*.7,driftZ:(Math.random()-.5)*.7};
 scene.add(puff);smokeParticles.push(puff);
}
function updateSmoke(dt){
 for(let i=smokeParticles.length-1;i>=0;i--){
  const p=smokeParticles[i],u=p.userData;u.life-=dt;
  p.position.x+=u.driftX*dt;p.position.y+=1.15*dt;p.position.z+=u.driftZ*dt;
  const t=Math.max(0,u.life/u.maxLife);p.scale.setScalar(1+(1-t)*1.7);p.material.opacity=.48*t;
  if(u.life<=0){scene.remove(p);p.geometry.dispose();p.material.dispose();smokeParticles.splice(i,1)}
 }
}
function resolveFenceCollision(position,u){
 for(const fence of fenceSegments){
  const ax=fence.a.x,az=fence.a.z,bx=fence.b.x,bz=fence.b.z;
  const dx=bx-ax,dz=bz-az,len2=dx*dx+dz*dz;
  if(len2<.0001)continue;
  const t=THREE.MathUtils.clamp(((position.x-ax)*dx+(position.z-az)*dz)/len2,0,1);
  const qx=ax+dx*t,qz=az+dz*t,qy=THREE.MathUtils.lerp(fence.a.y,fence.b.y,t);
  if(Math.abs(position.y-qy)>4)continue;
  const ox=position.x-qx,oz=position.z-qz;
  const limit=1.5;
  if(ox*ox+oz*oz<limit*limit){
   const track=nearest(position),ix=track.point.x-qx,iz=track.point.z-qz,il=Math.hypot(ix,iz)||1;
   position.x=qx+ix/il*limit;
   position.z=qz+iz/il*limit;
   if(u.speed>0)u.speed*=.35;
  }
 }
}
function drive(dt){
 if(!car||!["solo","network","host"].includes(mode))return;
 if(mode!=="solo"&&(roomPhase!=="racing"||car.userData.raceFinished)){driveLobby(dt);return;}
 if(mode!=="solo"&&car.userData.raceFinished)return;
 const u=car.userData,forward=keys.KeyW||keys.ArrowUp,back=keys.KeyS||keys.ArrowDown,left=keys.KeyA||keys.ArrowLeft,right=keys.KeyD||keys.ArrowRight;
 const n=nearest(car.position),steer=(left?1:0)-(right?1:0);
 u.obstacleCooldown=Math.max(0,(u.obstacleCooldown||0)-dt);
 u.padCooldown=Math.max(0,(u.padCooldown||0)-dt);
 u.dashMaxCharges=1+upgradeStat("dash");u.dashCharges=THREE.MathUtils.clamp(u.dashCharges??u.dashMaxCharges,0,u.dashMaxCharges);
 if(u.dashCharges<u.dashMaxCharges){u.dashCooldown=Math.max(0,(u.dashCooldown||0)-dt);if(u.dashCooldown<=0){u.dashCharges++;if(u.dashCharges<u.dashMaxCharges)u.dashCooldown=2.4;}}
 else u.dashCooldown=0;
 const dashDown=!!keys.KeyQ;
 if(dashDown&&!u.dashWasDown&&u.dashCharges>0){u.dashCharges--;u.speed=Math.min(100+upgradeStat("engine")*6,u.speed+34);if(u.dashCharges<u.dashMaxCharges&&u.dashCooldown<=0)u.dashCooldown=2.4;u.dashSmokeTimer=.62;}
 u.dashWasDown=dashDown;
 u.glideEnergy=THREE.MathUtils.clamp(u.glideEnergy??100,0,100);
 if(u.dashSmokeTimer>0){u.dashSmokeTimer-=dt;smokeClock+=dt;if(smokeClock>.035){spawnDashSmoke();smokeClock=0}}
 const rocketDown=!!(keys.Rocket1||keys.Digit1||keys.Numpad1||keys["1"]||keys.Space);
 if(rocketDown&&u.rocketFuel>0&&!u.rocketFlying){
  u.rocketFlying=true;u.falling=false;u.rocketVelocity=Math.max(u.rocketVelocity||0,18);
 }
 if(u.falling||u.rocketFlying){
  // Preserve air momentum and give the player real steering/throttle control.
  u.heading+=steer*3.4*dt*Math.sign(u.speed||1);
  u.speed+=((forward?18:0)-(back?24:0))*dt;
  u.speed=THREE.MathUtils.clamp(u.speed,-18,90+upgradeStat("engine")*6);
  u.speed*=Math.pow(.9995,dt*60);
  car.position.x+=Math.sin(u.heading)*u.speed*dt;
  car.position.z+=Math.cos(u.heading)*u.speed*dt;
  car.rotation.y=u.heading;
  const gliding=!!keys.KeyE&&u.glideEnergy>0;
  if(gliding)u.glideEnergy=Math.max(0,u.glideEnergy-24*dt);
  else u.glideEnergy=Math.min(100,u.glideEnergy+10*dt);
  const thrust=rocketDown&&u.rocketFuel>0;
  if(thrust){u.rocketFuel=Math.max(0,u.rocketFuel-34*dt);u.rocketFlying=true;u.rocketVelocity=Math.min(36+upgradeStat("rocket")*2,(u.rocketVelocity||0)+(70+upgradeStat("rocket")*8)*dt);}
  else u.rocketVelocity=(u.rocketVelocity||0)-(gliding?1.8:24)*dt;
  if(gliding&&!thrust){u.speed*=Math.pow(.999,dt*60);u.rocketVelocity=Math.max(u.rocketVelocity,-5.5);}
  if(!thrust&&!gliding)u.rocketVelocity=Math.max(u.rocketVelocity,-32);
  const previousY=car.position.y;
  car.position.y+=u.rocketVelocity*dt;
  const landing=nearest(car.position),roadY=landing.point.y-.06;
  if(mode==="solo"&&landing.index>=N-12&&!done){done=true;rewardRace();recordFinish();$("resultText").textContent="You reached the finish! Time: "+raceClock.toFixed(1)+"s · +50 coins";$("result").hidden=false;}
  const overRoad=landing.distance<W*.5-.5;
  const crossedRoad=previousY>=roadY-.5&&car.position.y<=roadY+1.5;
  const nearRoadSurface=car.position.y>=roadY-1.5&&car.position.y<=roadY+1.5;
  if(overRoad&&previousY<roadY&&car.position.y>=roadY-.25){
   // Hit the underside of the road: resolve the overlap and bounce upward.
   car.position.y=roadY+.12;u.rocketVelocity=Math.max(8,u.rocketVelocity);u.falling=false;u.rocketFlying=true;car.rotation.x=0;lastIndex=landing.index;
  }else if(overRoad&&u.rocketVelocity<=0&&(crossedRoad||nearRoadSurface||car.position.y<roadY)){
   // The road surface is solid: never let the car pass through it.
   car.position.y=roadY;u.falling=false;u.rocketFlying=false;u.rocketVelocity=0;u.glideEnergy=Math.max(0,u.glideEnergy-(gliding?8:0));car.rotation.x=0;lastIndex=landing.index;
  }else car.rotation.x=THREE.MathUtils.lerp(car.rotation.x,-.18,.06);
  if((u.falling||u.rocketFlying)&&car.position.y < -45){place(car,-2);u.speed=0;u.falling=false;u.rocketFlying=false;u.rocketVelocity=0;u.rocketFuel=45+upgradeStat("rocket")*12;u.obstacleCooldown=0;lastIndex=0;car.rotation.x=0;updateAbilityBars(u)}
  $("speed").textContent=Math.round(Math.abs(u.speed)*3.6);updateAbilityBars(u);return;
 }
 u.glideEnergy=Math.min(100,(u.glideEnergy??100)+10*dt);
 const onMud=mudPatches.some(p=>car.position.distanceToSquared(p.position)<p.radius*p.radius);
 const coastDrag=Math.sign(u.speed)*Math.min(8,Math.abs(u.speed)*.65);
 u.speed+=((forward?(onMud?13:34+upgradeStat("accel")*5):back?-48:-coastDrag))*dt;
 u.speed=THREE.MathUtils.clamp(u.speed,-12,onMud?25:76+upgradeStat("engine")*6);
 u.heading+=steer*(2.2+upgradeStat("handling")*.22)*THREE.MathUtils.clamp(Math.abs(u.speed)/18,.12,1)*dt*Math.sign(u.speed||1);
 car.position.x+=Math.sin(u.heading)*u.speed*dt;
 car.position.z+=Math.cos(u.heading)*u.speed*dt;
 resolveFenceCollision(car.position,u);
 const track=nearest(car.position);
 if(track.distance>W*.5-.5)u.speed*=Math.pow(.965,dt*60);
 if(track.distance>W*.5+1.2){u.falling=true;u.rocketFlying=false;u.rocketVelocity=-1.5;car.position.y=track.point.y-.06;}
 else car.position.y=track.point.y-.06;
 if(!u.falling){
  if(u.obstacleCooldown===0){for(const h of hazards){if(car.position.distanceToSquared(h.position)<(h.radius+1.35)*(h.radius+1.35)){u.speed*=Math.max(.25,.48+upgradeStat("armor")*.07);u.obstacleCooldown=.75;break}}}
  if(u.padCooldown===0){for(const p of speedPads){if(car.position.distanceToSquared(p.position)<p.radius*p.radius){u.speed=Math.min(76,u.speed+24);u.padCooldown=1.1;break}}}
  if(onMud)u.speed*=Math.pow(.965+upgradeStat("tires")*.006,dt*60);
 }
 car.rotation.y=u.heading;updateAbilityBars(u);
 lastIndex=track.index;$("speed").textContent=Math.round(Math.abs(u.speed)*3.6);
 if(mode==="solo"&&track.index>=N-12&&!done){done=true;rewardRace();recordFinish();$("resultText").textContent="You reached the finish! Time: "+raceClock.toFixed(1)+"s · +50 coins";$("result").hidden=false}
}
function aiDrive(dt){for(const {mesh:c,ai} of remotes.values()){if(!ai)continue;const n=nearest(c.position),target=points[Math.min(N-1,n.index+8)],u=c.userData,desired=Math.atan2(target.x-c.position.x,target.z-c.position.z),diff=Math.atan2(Math.sin(desired-u.heading),Math.cos(desired-u.heading));u.heading+=THREE.MathUtils.clamp(diff,-2*dt,2*dt);u.speed=THREE.MathUtils.lerp(u.speed,25,dt*.8);c.position.x+=Math.sin(u.heading)*u.speed*dt;c.position.z+=Math.cos(u.heading)*u.speed*dt;c.position.y=n.point.y-.06;c.rotation.y=u.heading}}
function follow(dt){if(!car)return;let target=car;if(mode!=="solo"&&(roomPhase!=="racing"||car.userData.raceFinished)){const targets=Array.from(remotes.values()).filter(r=>!r.ai&&!r.finished&&!r.waiting).map(r=>r.mesh);if(targets.length)target=targets[spectatorIndex%targets.length]}const h=target.userData.heading??target.rotation.y,offset=new THREE.Vector3(-Math.sin(h)*13,8,-Math.cos(h)*13),goal=target.position.clone().add(offset);camera.position.lerp(goal,1-Math.pow(.001,dt));camera.lookAt(target.position.clone().add(new THREE.Vector3(Math.sin(h)*5,1.5,Math.cos(h)*5)))}
function myState(){return {id:peer?.id||"host",name:car?.userData.name||"Racer",x:car?.position.x||0,y:car?.position.y||0,z:car?.position.z||0,h:car?.rotation.y||0,finished:!!car?.userData.raceFinished,finishTime:car?.userData.finishTime||0,waiting:false}}
function send(conn,message){if(conn?.open)try{conn.send(message)}catch(error){console.warn("[Random Rush P2P] send failed",error)}}
function snapshot(){return {type:"snapshot",seed,phase:roomPhase,players:[myState(),...Array.from(remotes.entries()).filter(([,r])=>!r.ai).map(([id,r])=>({id,name:r.mesh.userData.name,x:r.mesh.position.x,y:r.mesh.position.y,z:r.mesh.position.z,h:r.mesh.rotation.y,finished:!!r.finished,finishTime:r.finishTime||0,waiting:!!r.waiting}))]}}
function applyStates(list){if(!Array.isArray(list))return;for(const p of list){if(!p||typeof p.id!=="string"||![p.x,p.y,p.z,p.h].every(Number.isFinite))continue;if(p.id===peer?.id)continue;let r=remotes.get(p.id);if(!r){const mesh=makeCar(p.name||"Racer",0x42a5ff);r={mesh,ai:false,finished:false,finishTime:0,waiting:false};remotes.set(p.id,r)}r.mesh.userData.name=String(p.name||"Racer").slice(0,14);r.mesh.position.set(p.x,p.y,p.z);r.mesh.rotation.y=p.h;r.finished=!!p.finished;r.finishTime=Number(p.finishTime)||0;r.waiting=!!p.waiting;if(p.finished)r.mesh.position.y=lobbyPosition(Array.from(remotes.keys()).indexOf(p.id)+1).y}}
function broadcast(message=null,except=null){const packet=message||{type:"states",players:snapshot().players,phase:roomPhase};for(const c of links)if(c.peer!==except)send(c,packet)}
function accept(conn){
 if(links.some(c=>c.peer===conn.peer)){try{conn.close()}catch{}return}
 links.push(conn);if(mode!=="host")hostConn=conn;
 conn.on("open",()=>{if(mode==="host")send(conn,snapshot());send(conn,{type:"hello",name:car?.userData.name||"Racer"});$("net").textContent=mode==="host"?"Player connected · "+conn.peer:"Connected · syncing race";});
 conn.on("data",message=>receive(message,conn.peer));
 conn.on("close",()=>{links=links.filter(c=>c!==conn);if(hostConn===conn)hostConn=null;const r=remotes.get(conn.peer);if(r){scene.remove(r.mesh);remotes.delete(conn.peer)}if(mode==="host")broadcast({type:"leave",id:conn.peer});$("net").textContent=mode==="host"?"Player disconnected":"Connection to host closed"});
 conn.on("error",error=>{$("net").textContent="P2P connection error · "+(error.type||"unknown");console.error("[Random Rush P2P] data connection error",error)});
}
function receive(message,from){
 if(!message||typeof message!=="object")return;
 if(message.type==="snapshot"&&mode!=="host"){
  if(!car)setup(Number.isFinite(message.seed)?message.seed:Math.floor(Math.random()*0xffffffff),true);
  mode="network";seed=message.seed>>>0;roomPhase=message.phase==="racing"?"lobby":(message.phase||"lobby");lobbyWorld=ensureLobby();moveToLobby(car,0);
  $("hostStart").hidden=true;$("lobbyPanel").hidden=false;$("roomCode").hidden=false;$("roomCode").textContent="CONNECTED TO ROOM "+$("code").value.trim().toUpperCase();$("net").textContent="Connected · syncing race";
  applyStates(message.players||[]);send(hostConn,{type:"room",phase:roomPhase,seed});return;
 }
 if(message.type==="hello"&&mode==="host"){
  let r=remotes.get(from);if(!r){r={mesh:makeCar(message.name||"Racer",0x42a5ff),ai:false,finished:false,finishTime:0,waiting:roomPhase==="racing"};remotes.set(from,r)}
  r.mesh.userData.name=String(message.name||"Racer").slice(0,14);moveToLobby(r.mesh,Array.from(remotes.keys()).indexOf(from)+1);
  send(links.find(c=>c.peer===from),{type:"room",phase:roomPhase,seed});broadcast();return;
 }
 if(message.type==="room"&&mode!=="host"){roomPhase=message.phase==="racing"?"lobby":(message.phase||"lobby");if(car)moveToLobby(car,0);$("lobbyStatus").textContent=message.phase==="racing"?"Race underway · waiting for next race":"Waiting in lobby for host";return}
 if(message.type==="player"&&mode==="host"&&message.state){
  const st=message.state;if(![st.x,st.y,st.z,st.h].every(Number.isFinite))return;
  let r=remotes.get(from);if(!r){r={mesh:makeCar(st.name||"Racer",0x42a5ff),ai:false,finished:false,finishTime:0,waiting:roomPhase==="racing"};remotes.set(from,r)}
  r.mesh.userData.name=String(st.name||r.mesh.userData.name||"Racer").slice(0,14);
  r.mesh.position.set(st.x,st.y,st.z);r.mesh.rotation.y=st.h;r.waiting=!!r.waiting;
  if(roomPhase!=="racing"||r.waiting||r.finished)clampLobbyPosition(r.mesh.position);
  return;
 }
 if(message.type==="states"&&mode!=="host"){applyStates(message.players||[]);if(message.phase)roomPhase=message.phase;return}
 if(message.type==="race-start"&&mode!=="host"){
  makeTrack(message.seed);seed=message.seed;roomPhase="racing";raceClock=0;car.userData.raceFinished=false;car.userData.finishTime=0;place(car,-2);
  $("lobbyPanel").hidden=true;$("raceBoard").hidden=false;$("net").textContent="Race in progress";return;
 }
 if(message.type==="race"){acceptRaceUpdate(message);return}
 if(message.type==="chat"){
  const packet={type:"chat",name:String(message.name||"Racer").slice(0,14),text:String(message.text||"").slice(0,180)};
  addChatMessage(packet);if(mode==="host")broadcast(packet,from);return;
 }
 if(message.type==="prize"&&mode!=="host"){
  garage.coins+=Number(message.amount)||0;saveGarage();renderGarage();$("lobbyStatus").textContent="You placed "+message.place+(message.place===1?"st":message.place===2?"nd":"rd")+" · +"+message.amount+" coins";return;
 }
 if(message.type==="leave"){const r=remotes.get(message.id);if(r)scene.remove(r.mesh);remotes.delete(message.id);return}
 if(mode==="host")broadcast(message,from);
}
function sendToHost(){if(hostConn?.open&&car)send(hostConn,{type:"player",state:myState()})}
function updateMultiplayerRace(){if(mode==="host"&&roomPhase==="racing"){
 const racers=[{id:"host",name:car.userData.name,position:car.position,finished:!!car.userData.raceFinished,finishTime:car.userData.finishTime||0}];
 for(const [id,r] of remotes){if(r.ai||r.waiting)continue;racers.push({id,name:r.mesh.userData.name,position:r.mesh.position,finished:!!r.finished,finishTime:r.finishTime||0,ref:r});}
 const rows=racers.map((r,i)=>{const progress=r.finished?N-1:nearest(r.position).index;if(!r.finished&&progress>=N-12){r.finished=true;r.finishTime=raceClock;if(r.id==="host"){car.userData.raceFinished=true;car.userData.finishTime=raceClock;moveToLobby(car,0);}else if(r.ref){r.ref.finished=true;r.ref.finishTime=raceClock;moveToLobby(r.ref.mesh,Array.from(remotes.keys()).indexOf(r.id)+1);}}return {id:r.id,name:r.name,progress,finished:r.finished,time:r.finishTime||0};});
 rows.sort((a,b)=>a.finished&&b.finished?a.time-b.time:a.finished?-1:b.finished?1:b.progress-a.progress);
 const allFinished=rows.length>0&&rows.every(r=>r.finished);if(allFinished&&!multiplayerFinished){showMultiplayerResults(rows);awardMultiplayerPrizes(rows)}
 if(netClock>.05){broadcast({type:"race",rows,complete:multiplayerFinished});}
 showRaceBoard(rows);
 } }
function acceptRaceUpdate(msg){if(!Array.isArray(msg.rows))return;showRaceBoard(msg.rows);if(msg.complete&&!multiplayerFinished)showMultiplayerResults(msg.rows)}
function startMultiplayerRace(){if(mode!=="host"||!["lobby","finished"].includes(roomPhase))return;multiplayerPrizesPaid=false;const nextSeed=Math.floor(Math.random()*0xffffffff);makeTrack(nextSeed);ensureLobby();seed=nextSeed;raceClock=0;multiplayerFinished=false;multiplayerFinal=[];$("lobbyFinal").hidden=true;$("raceBoard").hidden=false;car.userData.raceFinished=false;car.userData.finishTime=0;place(car,-2);for(const [i,[id,r]] of Array.from(remotes.entries()).filter(([,r])=>!r.ai).entries()){r.finished=false;r.finishTime=0;r.waiting=false;place(r.mesh,(i+1)*2)}roomPhase="racing";$("lobbyPanel").hidden=true;for(const conn of links){if(conn.open){send(conn,{type:"race-start",seed:nextSeed});conn.waiting=false}}broadcast()}
function addChatMessage(msg){if(!msg||typeof msg.text!=="string")return;const row=document.createElement("div");row.className="chat-line";row.innerHTML="<b>"+escapeText(msg.name||"Racer")+"</b> "+escapeText(msg.text.slice(0,180));$("chatMessages").appendChild(row);while($("chatMessages").children.length>40)$("chatMessages").firstChild.remove();$("chatMessages").scrollTop=$("chatMessages").scrollHeight}
function sendChat(){const textValue=$("chatInput").value.trim().slice(0,180);if(!textValue||!["host","network"].includes(mode))return;const packet={type:"chat",name:car?.userData.name||"Racer",text:textValue};$("chatInput").value="";addChatMessage(packet);if(mode==="host")broadcast(packet);else send(hostConn,packet)}
function leaveSession(){if(peer){try{peer.destroy()}catch{}}peer=null;hostConn=null;links=[];for(const r of remotes.values())scene.remove(r.mesh);remotes.clear();if(car){scene.remove(car);car=null}if(trackGroup){scene.remove(trackGroup);trackGroup=null}if(lobbyWorld){scene.remove(lobbyWorld);lobbyWorld=null}mode="menu";roomPhase="lobby";multiplayerFinished=false;$("menu").hidden=false;$("result").hidden=true;$("lobbyPanel").hidden=true;$("raceBoard").hidden=true;$("leaveSession").hidden=true;$("chatPanel").hidden=true;$("share").hidden=true;$("roomCode").hidden=true;$("net").textContent="Offline";$("speed").textContent="0";$("chatMessages").innerHTML=""}
function awardMultiplayerPrizes(rows){if(mode!=="host"||multiplayerPrizesPaid)return;multiplayerPrizesPaid=true;const prizes=[150,100,50];rows.slice(0,3).forEach((r,i)=>{const amount=prizes[i];if(r.id==="host"){garage.coins+=amount}else{const conn=links.find(c=>c.peer===r.id);if(conn?.open)conn.send({type:"prize",amount,place:i+1})}});saveGarage();renderGarage();$("lobbyStatus").textContent="Rewards paid · 1st +150 · 2nd +100 · 3rd +50 coins"}
// Match P2A's working WebRTC ICE setup. PeerJS's older bundled client
// only uses STUN by default; TURN relay candidates are needed on networks
// where direct browser-to-browser ICE negotiation cannot complete.
function installWebRTCDiagnostics(){
 if(window.__rrWebRTCDiagnostics||typeof window.RTCPeerConnection!=="function")return;
 window.__rrWebRTCDiagnostics=true;
 const Native=window.RTCPeerConnection;
 window.RTCPeerConnection=new Proxy(Native,{
  construct(target,args){
   const pc=Reflect.construct(target,args);
   const log=(event,extra={})=>{
    const info={event,iceConnectionState:pc.iceConnectionState,iceGatheringState:pc.iceGatheringState,connectionState:pc.connectionState,...extra};
    console.info("[Random Rush WebRTC]",info);
    if(event==="iceconnectionstatechange"||event==="connectionstatechange"){
     const status=$("net");
     if(status&&["failed","disconnected","closed"].includes(pc.iceConnectionState)){
      status.textContent="WebRTC "+pc.iceConnectionState+" · check F12 console";
     }
    }
   };
   pc.addEventListener("iceconnectionstatechange",()=>log("iceconnectionstatechange"));
   pc.addEventListener("icegatheringstatechange",()=>log("icegatheringstatechange"));
   pc.addEventListener("connectionstatechange",()=>log("connectionstatechange"));
   pc.addEventListener("icecandidate",event=>{
    if(event.candidate){
     const candidate=event.candidate;
     log("icecandidate",{candidateType:candidate.type,protocol:candidate.protocol,address:candidate.address||"(hidden)",url:candidate.url||""});
    }else log("icecandidate-complete");
   });
   pc.addEventListener("icecandidateerror",event=>{
    log("icecandidateerror",{url:event.url||"",errorCode:event.errorCode,errorText:event.errorText||"",hostCandidate:event.hostCandidate||"",port:event.port||0});
   });
   const reportStats=async()=>{
    try{
     const stats=await pc.getStats();
     const rows=[];
     stats.forEach(item=>{
      if(item.type==="candidate-pair"&&(item.state==="succeeded"||item.nominated)){
       const local=stats.get(item.localCandidateId),remote=stats.get(item.remoteCandidateId);
       rows.push({state:item.state,nominated:item.nominated,currentRoundTripTime:item.currentRoundTripTime,localType:local?.candidateType,localProtocol:local?.protocol,localUrl:local?.url,remoteType:remote?.candidateType,remoteProtocol:remote?.protocol});
      }
     });
     console.info("[Random Rush WebRTC] candidate-pair stats",rows.length?rows:"No successful candidate pair");
    }catch(error){console.warn("[Random Rush WebRTC] getStats failed",error)}
   };
   pc.addEventListener("iceconnectionstatechange",()=>{
    if(pc.iceConnectionState==="failed")reportStats();
   });
   return pc;
  }
 });
 console.info("[Random Rush WebRTC] diagnostics installed");
}
function createPeer(...args){
 if(window.peerJsLoadFailed||typeof window.Peer!=="function"){$("net").textContent="PeerJS failed to load. Refresh and try again.";throw new Error("PeerJS is unavailable.")}
 const defaultIceServers=[
  {urls:"stun:stun.l.google.com:19302"},
  {urls:"stun:stun.cloudflare.com:3478"},
  {urls:[
   "turn:eu-0.turn.peerjs.com:3478?transport=udp",
   "turn:us-0.turn.peerjs.com:3478?transport=udp",
   "turn:eu-0.turn.peerjs.com:3478?transport=tcp",
   "turn:us-0.turn.peerjs.com:3478?transport=tcp"
  ],username:"peerjs",credential:"peerjsp"}
 ];
 const last=args[args.length-1];
 const suppliedOptions=last&&typeof last==="object"&&!Array.isArray(last)?last:{};
 const suppliedConfig=suppliedOptions.config||{};
 const suppliedIceServers=Array.isArray(suppliedConfig.iceServers)?suppliedConfig.iceServers:[];
 const options={
  ...suppliedOptions,
  debug:suppliedOptions.debug??3,
  config:{
   ...suppliedConfig,
   iceServers:[...defaultIceServers,...suppliedIceServers],
   sdpSemantics:suppliedConfig.sdpSemantics||"unified-plan",
   iceCandidatePoolSize:suppliedConfig.iceCandidatePoolSize||10
  }
 };
 if(last===suppliedOptions&&args.length)args[args.length-1]=options;
 else args.push(options);
 console.info("[Random Rush P2P] ICE configuration enabled",{
  stunServers:defaultIceServers.slice(0,2).map(server=>server.urls),
  turnServers:defaultIceServers[2].urls,
  candidatePoolSize:options.config.iceCandidatePoolSize
 });
 installWebRTCDiagnostics();
 peer=new window.Peer(...args);
 peer.on("open",()=>{$("net").textContent=mode==="host"?"Hosting · room ready":"Signaling connected · finding host"});
 peer.on("connection",accept);
 peer.on("disconnected",()=>{if(peer&&!peer.destroyed){$("net").textContent="Signaling disconnected · reconnecting…";try{peer.reconnect()}catch(error){console.error(error)}}});
 peer.on("error",error=>{$("net").textContent="P2P error: "+(error.type||"unknown");console.error("[Random Rush P2P] peer error",error)});
 return peer;
}
function makeRoomCode(){const consonants="BCDFGHJKLMNPRSTVWZ",vowels="AEUY";let code="";for(let i=0;i<3;i++){code+=consonants[Math.floor(Math.random()*consonants.length)];code+=vowels[Math.floor(Math.random()*vowels.length)];}return code;}
function hostGame(attempt=0){
 const requestedId=$("hostId").value.trim().toUpperCase();
 if(requestedId&&!/^[A-Z0-9_-]{3,24}$/.test(requestedId)){$("net").textContent="Room ID must be 3–24 letters, numbers, _ or -";return}
 if(typeof window.Peer!=="function"){$("net").textContent="PeerJS failed to load. Refresh and try again.";return}
 if(peer){try{peer.destroy()}catch{}}
 mode="host";setup(Math.floor(Math.random()*0xffffffff),true);mode="host";roomPhase="lobby";lobbyWorld=ensureLobby();moveToLobby(car,0);
 $("lobbyPanel").hidden=false;$("hostStart").hidden=false;$("hostStart").disabled=false;$("hostStart").textContent="Start race";$("lobbyStatus").textContent="Lobby open · start when everyone is ready";
 $("share").hidden=true;$("roomCode").hidden=true;$("net").textContent="Starting host…";
 const code=requestedId||makeRoomCode(),peerRoomId="1ps2p-creative-"+code;
 links=[];remotes.clear();hostConn=null;
 try{createPeer(peerRoomId)}catch(error){return}
 peer.on("open",id=>{$("share").hidden=false;$("share").textContent="Room code · tell your friends: "+code;$("roomCode").hidden=false;$("roomCode").textContent="ROOM CODE · SHARE WITH FRIENDS "+code;$("net").textContent=id===peerRoomId?"Hosting · room "+code:"Hosting · room ID mismatch"});
 peer.on("error",error=>{if(error.type==="unavailable-id"&&!requestedId&&attempt<8){try{peer.destroy()}catch{}hostGame(attempt+1)}});
}
function joinGame(){
 const code=$("code").value.trim().toUpperCase();
 if(!code){$("net").textContent="Enter a host code";return}
 if(!/^[A-Z0-9_-]{3,24}$/.test(code)){$("net").textContent="Invalid room ID";return}
 if(typeof window.Peer!=="function"){$("net").textContent="PeerJS failed to load. Refresh and try again.";return}
 if(peer){try{peer.destroy()}catch{}}
 if(hostConn){try{hostConn.close()}catch{}}
 links=[];hostConn=null;remotes.clear();mode="network";
 const targetId="1ps2p-creative-"+code;
 let finished=false,joinTimer=null;
 $("net").textContent="Connecting to room…";
 try{
  createPeer();
 }catch(error){
  $("net").textContent="Could not start P2P connection";
  console.error("[Random Rush P2P] peer creation failed",error);
  return;
 }
 const joiningPeer=peer;
 const clearJoinTimer=()=>{if(joinTimer){clearTimeout(joinTimer);joinTimer=null}};
 const fail=(message,error)=>{
  if(finished||peer!==joiningPeer)return;
  finished=true;clearJoinTimer();
  $("net").textContent=message;
  if(error)console.error("[Random Rush P2P] join failed",error);
  try{joiningPeer.destroy()}catch{}
  if(peer===joiningPeer)peer=null;
 };
 joiningPeer.on("open",()=>{
  if(finished||peer!==joiningPeer)return;
  $("net").textContent="Signaling ready · contacting host…";
  try{
   const conn=joiningPeer.connect(targetId,{reliable:true});
   if(!conn){fail("Could not create connection to host");return}
   accept(conn);
   conn.on("open",()=>{
    if(finished||peer!==joiningPeer)return;
    finished=true;clearJoinTimer();
    $("net").textContent="Connected · syncing race";
   });
   conn.on("error",error=>{
    if(error?.type==="peer-unavailable")fail("Room not found · check the code and make sure the host is online",error);
    else if(!finished)$("net").textContent="P2P connection error · "+(error?.type||"unknown");
   });
  }catch(error){fail("Could not contact room",error)}
 });
 joiningPeer.on("error",error=>{
  if(finished||peer!==joiningPeer)return;
  if(error.type==="peer-unavailable")fail("Room not found · check the code and make sure the host is online",error);
  else if(error.type==="network"||error.type==="server-error")fail("Signaling server unavailable · try again shortly",error);
  else $("net").textContent="P2P error · "+(error.type||"unknown");
 });
 joiningPeer.on("disconnected",()=>{
  if(finished||peer!==joiningPeer)return;
  $("net").textContent="Signaling disconnected · reconnecting…";
  try{joiningPeer.reconnect()}catch(error){fail("Could not reconnect to signaling server",error)}
 });
 joinTimer=setTimeout(()=>fail("Connection timed out after 60 seconds · make sure the host is still online and the room code is correct"),60000);
}
renderLeaderboard();renderGarage();
let last=performance.now();function frame(now){requestAnimationFrame(frame);const dt=Math.min((now-last)/1000,.04);last=now;if(car&&["solo","network","host"].includes(mode)){if(mode==="solo"||roomPhase==="racing")raceClock+=dt;drive(dt);if(mode==="solo"){aiDrive(dt);resolveCarCollisions()}if(mode==="network"){netClock+=dt;if(netClock>.05){sendToHost();netClock=0}}if(mode==="host"){netClock+=dt;if(netClock>.05){updateMultiplayerRace();resolveCarCollisions();broadcast();netClock=0}}follow(dt)}updateSmoke(dt);renderer.render(scene,camera)}requestAnimationFrame(frame);
$("solo").onclick=startSolo;$("host").onclick=hostGame;$("join").onclick=joinGame;$("again").onclick=()=>{if(mode==="host")startMultiplayerRace();else startSolo()};$("hostStart").onclick=startMultiplayerRace;$("spectateNext").onclick=()=>{spectatorIndex++};$("chatSend").onclick=sendChat;$("chatInput").addEventListener("keydown",e=>{if(e.key==="Enter"){e.preventDefault();sendChat()}});$("leaveSession").onclick=leaveSession;