import * as THREE from "https://cdn.jsdelivr.net/npm/three@0.160.0/build/three.module.js";
import {joinRoom} from "https://esm.run/trystero@0.27.0";

const $=id=>document.getElementById(id);
const scene=new THREE.Scene();scene.background=new THREE.Color(0x91d4e5);scene.fog=new THREE.Fog(0x91d4e5,110,330);
const camera=new THREE.PerspectiveCamera(66,innerWidth/innerHeight,.1,700);
const renderer=new THREE.WebGLRenderer({antialias:true});renderer.setSize(innerWidth,innerHeight);renderer.setPixelRatio(Math.min(devicePixelRatio,2));renderer.shadowMap.enabled=true;renderer.outputColorSpace=THREE.SRGBColorSpace;$("game").appendChild(renderer.domElement);
scene.add(new THREE.HemisphereLight(0xe4f7ff,0x4e6848,2));const sun=new THREE.DirectionalLight(0xffffff,2.2);sun.position.set(-60,90,40);sun.castShadow=true;sun.shadow.mapSize.set(2048,2048);scene.add(sun);
const floor=new THREE.Mesh(new THREE.PlaneGeometry(1200,1200),new THREE.MeshStandardMaterial({color:0x64a96b}));floor.rotation.x=-Math.PI/2;floor.position.y=-1;floor.receiveShadow=true;scene.add(floor);
const keys={};function showTouchControls(show){const el=$("touchControls");if(el)el.hidden=!show;}function bindTouchControls(){const root=$("touchControls");if(!root)return;root.querySelectorAll("[data-touch-key]").forEach(button=>{const code=button.dataset.touchKey;const down=e=>{e.preventDefault();keys[code]=true;if(code==="Space")keys.Space=true;button.classList.add("pressed");try{button.setPointerCapture(e.pointerId)}catch{}};const up=e=>{e.preventDefault();keys[code]=false;button.classList.remove("pressed")};button.addEventListener("pointerdown",down);["pointerup","pointercancel","lostpointercapture"].forEach(type=>button.addEventListener(type,up));});}bindTouchControls();const isTyping=e=>{const t=e.target;return !!t&&(t.tagName==="INPUT"||t.tagName==="TEXTAREA"||t.isContentEditable)};window.addEventListener("keydown",e=>{if(isTyping(e))return;keys[e.code]=true;keys[e.key]=true;if(e.code==="Digit1"||e.code==="Numpad1"||e.key==="1"||e.which===49)keys.Rocket1=true;if(["ArrowUp","ArrowDown","ArrowLeft","ArrowRight","Space","Digit1","Numpad1","Tab"].includes(e.code)||e.key==="1"||e.which===49)e.preventDefault();if(e.code==="KeyR"&&mode==="solo")startSolo();else if(e.code==="KeyR"&&mode==="sandbox")resetSandbox()});window.addEventListener("keyup",e=>{keys[e.code]=false;keys[e.key]=false;if(e.code==="Digit1"||e.code==="Numpad1"||e.key==="1"||e.which===49)keys.Rocket1=false});window.addEventListener("blur",()=>{for(const k in keys)keys[k]=false});
addEventListener("resize",()=>{camera.aspect=innerWidth/innerHeight;camera.updateProjectionMatrix();renderer.setSize(innerWidth,innerHeight)});
let points=[],trackGroup=null,car=null,remotes=new Map(),peerToTab=new Map(),seenChats=new Set(),room=null,roomAction=null,localPeerId=null,hostPeerId=null,joinTimer=null,localChannel=null,localHeartbeat=null,localTabId="tab-"+(crypto.randomUUID?crypto.randomUUID():Math.random().toString(36).slice(2)),mode="menu",seed=0,lap=0,lastIndex=0,raceClock=0,windClock=0,windHudClock=0,windEnabled=false,multiplayerWindChoice=false,done=false,netClock=0,remoteId=0,multiplayerFinished=false,multiplayerFinal=[],roomPhase="lobby",spectatorIndex=0,multiplayerPrizesPaid=false;
const N=900,W=30;
let hazards=[],speedPads=[],mudPatches=[],fenceSegments=[];
let smokeParticles=[],smokeClock=0;

const AUTO_STEER_KEY="rr_auto_steering",CAMERA_POV_KEY="rr_camera_pov",SPEED_POV_KEY="rr_speed_pov",CAMERA_LOCK_KEY="rr_camera_lock";
let autoSteering=false,cameraPov="third",speedPov=false,cameraLock=true,cameraOrbitYaw=0,cameraOrbitPitch=.48,cameraDragging=false,cameraOrbitReady=false;
try{autoSteering=localStorage.getItem(AUTO_STEER_KEY)==="true";cameraPov=localStorage.getItem(CAMERA_POV_KEY)==="first"?"first":"third";speedPov=localStorage.getItem(SPEED_POV_KEY)==="true";cameraLock=localStorage.getItem(CAMERA_LOCK_KEY)!=="false"}catch{}
const LEADERBOARD_KEY="random-rush-leaderboard-v1";
function loadLeaderboard(){try{return JSON.parse(localStorage.getItem(LEADERBOARD_KEY)||"[]").filter(x=>x&&Number.isFinite(x.time)&&typeof x.name==="string").sort((a,b)=>a.time-b.time).slice(0,10)}catch{return []}}
function renderLeaderboard(){const body=$("leaderboardRows");if(!body)return;const rows=loadLeaderboard();body.innerHTML=rows.length?rows.map((r,i)=>"<tr><td>"+(i+1)+"</td><td>"+r.name.replace(/[&<>"']/g,ch=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[ch]))+"</td><td>"+r.time.toFixed(1)+"s</td></tr>").join(""):'<tr><td colspan="3">No finishes yet</td></tr>'}
function recordFinish(){if(mode!=="solo")return;const rows=loadLeaderboard();rows.push({name:car?.userData.name||"Racer",time:raceClock});rows.sort((a,b)=>a.time-b.time);try{localStorage.setItem(LEADERBOARD_KEY,JSON.stringify(rows.slice(0,10)))}catch{}renderLeaderboard()}
function escapeText(value){return String(value??"Racer").replace(/[&<>"\']/g,ch=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","\'":"&#39;"}[ch]))}
function renderRaceRows(rows,target){const el=$(target);if(!el)return;el.innerHTML=rows.length?rows.map((r,i)=>"<li><span>"+(i+1)+". "+escapeText(r.name)+"</span><span>"+(r.finished?(Number(r.time).toFixed(1)+"s"):(Math.round((r.progress||0)/ (N-1)*100)+"%"))+"</span></li>").join(""):"<li>Waiting for racers…</li>"}
function showRaceBoard(rows){$("raceBoard").hidden=false;renderRaceRows(rows,"raceBoardRows")}
function showMultiplayerResults(rows){multiplayerFinished=true;multiplayerFinal=rows.slice();roomPhase="finished";$("raceBoard").hidden=false;renderRaceRows(rows,"raceBoardRows");$("finalStandings").hidden=true;$("lobbyPanel").hidden=false;$("lobbyFinal").hidden=false;renderRaceRows(rows,"lobbyFinalRows");$("lobbyStatus").textContent="Everyone finished · host can start the next race";$("hostStart").disabled=false;$("hostStart").textContent="Start next race";}

const GARAGE_KEY="random-rush-garage-v1";
const CAR_TIERS=[
 {tier:1,name:"Tier 1",topSpeed:70,acceleration:30,handling:2.55,cost:1,upgrades:{engine:3,accel:3,handling:.18,dash:1,dashCooldown:.2,dashPower:4,glide:12,glideEfficiency:.05,rocketEfficiency:.06,rocket:8,tires:.004,armor:.04,brake:8,reverse:1.5}},
 {tier:2,name:"Tier 2",topSpeed:74,acceleration:32,handling:2.38,cost:1.12,upgrades:{engine:3.5,accel:3.5,handling:.17,dash:1,dashCooldown:.2,dashPower:4.5,glide:13,glideEfficiency:.06,rocketEfficiency:.065,rocket:9,tires:.005,armor:.045,brake:9,reverse:1.7}},
 {tier:3,name:"Tier 3",topSpeed:79,acceleration:34,handling:2.2,cost:1.25,upgrades:{engine:4,accel:4,handling:.16,dash:1,dashCooldown:.2,dashPower:5,glide:14,glideEfficiency:.07,rocketEfficiency:.07,rocket:10,tires:.006,armor:.05,brake:10,reverse:1.9}},
 {tier:4,name:"Tier 4",topSpeed:84,acceleration:36,handling:2.02,cost:1.4,upgrades:{engine:4.5,accel:4.5,handling:.15,dash:1,dashCooldown:.2,dashPower:5.5,glide:15,glideEfficiency:.08,rocketEfficiency:.075,rocket:11,tires:.007,armor:.055,brake:11,reverse:2.1}},
 {tier:5,name:"Tier 5",topSpeed:89,acceleration:38,handling:1.86,cost:1.58,upgrades:{engine:5,accel:5,handling:.14,dash:1,dashCooldown:.2,dashPower:6,glide:16,glideEfficiency:.09,rocketEfficiency:.08,rocket:12,tires:.008,armor:.06,brake:12,reverse:2.3}},
 {tier:6,name:"Tier 6",topSpeed:95,acceleration:41,handling:1.7,cost:1.8,upgrades:{engine:5.8,accel:5.5,handling:.13,dash:1,dashCooldown:.2,dashPower:6.5,glide:17,glideEfficiency:.10,rocketEfficiency:.085,rocket:14,tires:.009,armor:.065,brake:13,reverse:2.5}},
 {tier:7,name:"Tier 7",topSpeed:101,acceleration:44,handling:1.55,cost:2.05,upgrades:{engine:6.5,accel:6,handling:.12,dash:1,dashCooldown:.2,dashPower:7,glide:18,glideEfficiency:.11,rocketEfficiency:.09,rocket:16,tires:.01,armor:.07,brake:14,reverse:2.7}},
 {tier:8,name:"Tier 8",topSpeed:106,acceleration:46,handling:1.48,cost:2.2,upgrades:{engine:7,accel:6.5,handling:.115,dash:1,dashCooldown:.2,dashPower:7.5,glide:19,glideEfficiency:.12,rocketEfficiency:.095,rocket:17,tires:.011,armor:.075,brake:15,reverse:2.9}},
 {tier:9,name:"Tier 9",topSpeed:111,acceleration:49,handling:1.42,cost:2.35,upgrades:{engine:7.5,accel:7,handling:.11,dash:1,dashCooldown:.2,dashPower:8,glide:20,glideEfficiency:.13,rocketEfficiency:.1,rocket:18,tires:.012,armor:.08,brake:16,reverse:3.1}},
 {tier:10,name:"Tier 10",topSpeed:116,acceleration:52,handling:1.36,cost:2.5,upgrades:{engine:8,accel:7.5,handling:.105,dash:1,dashCooldown:.2,dashPower:8.5,glide:21,glideEfficiency:.14,rocketEfficiency:.105,rocket:19,tires:.013,armor:.085,brake:17,reverse:3.3}},
 {tier:11,name:"Tier 11",topSpeed:121,acceleration:55,handling:1.3,cost:2.7,upgrades:{engine:8.5,accel:8,handling:.10,dash:1,dashCooldown:.2,dashPower:9,glide:22,glideEfficiency:.15,rocketEfficiency:.11,rocket:20,tires:.014,armor:.09,brake:18,reverse:3.5}},
 {tier:12,name:"Tier 12",topSpeed:127,acceleration:58,handling:1.24,cost:2.9,upgrades:{engine:9,accel:8.5,handling:.095,dash:1,dashCooldown:.2,dashPower:9.5,glide:23,glideEfficiency:.16,rocketEfficiency:.115,rocket:22,tires:.015,armor:.095,brake:19,reverse:3.7}}
];
for(let tier=13;tier<=50;tier++){
 const n=tier-12;
 CAR_TIERS.push({tier,name:"Tier "+tier,topSpeed:Math.round(127+n*2.15),acceleration:Math.round(58+n*1.12),handling:Math.max(.52,1.24-n*.018),cost:Number((2.9*Math.pow(1.075,n)).toFixed(3)),upgrades:{engine:Number((9+n*.32).toFixed(2)),accel:Number((8.5+n*.28).toFixed(2)),handling:Math.max(.035,.095-n*.0014),dash:1,dashCooldown:.2,dashPower:9.5+n*.18,glide:23+n*.5,glideEfficiency:.16+n*.002,rocketEfficiency:.115+n*.001,rocket:22+n*1.8,tires:.015+n*.0009,armor:.095+n*.004,brake:19+n*.8,reverse:3.7+n*.16}});
}const UPGRADE_TYPES=[
 {id:"engine",name:"Engine",desc:"Raises your maximum speed",base:120},
 {id:"accel",name:"Acceleration",desc:"Reach top speed faster",base:100},
 {id:"handling",name:"Handling",desc:"Turn more sharply",base:110},
 {id:"dash",name:"Dash",desc:"Adds one extra Q dash charge per level",base:140},
 {id:"dashCooldown",name:"Dash Cooldown",desc:"Recharges dash charges faster",base:165},
 {id:"rocket",name:"Rocket Tank",desc:"More fuel for your one-use rocket boost",base:180},
 {id:"rocketEfficiency",name:"Rocket Efficiency",desc:"Rocket burns less fuel while thrusting",base:210},
 {id:"glide",name:"Glide Capacity",desc:"Carry more energy for parachute gliding",base:145},
 {id:"glideEfficiency",name:"Glide Efficiency",desc:"Gliding drains less energy",base:175},
 {id:"dashPower",name:"Dash Power",desc:"Get a stronger speed burst from each dash",base:190},
 {id:"tires",name:"All-terrain Tires",desc:"Less slowdown on muddy patches",base:130},
 {id:"armor",name:"Reinforced Bumper",desc:"Reduce speed lost when hitting obstacles",base:150},
 {id:"brake",name:"Brake Effectiveness",desc:"Stop faster while holding Tab",base:135},
 {id:"reverse",name:"Reverse Speed",desc:"Increase maximum speed while reversing",base:125}
];
function emptyUpgradeLevels(){return Object.fromEntries(UPGRADE_TYPES.map(x=>[x.id,0]))}
function upgradeLimit(tier=garage?.selectedTier||1){return Math.max(3,Math.min(50,Number(tier)||1)+2)}
function clampUpgradeLevels(levels,tier){const cap=upgradeLimit(tier);return Object.fromEntries(UPGRADE_TYPES.map(x=>[x.id,Math.max(0,Math.min(cap,Math.floor(Number(levels?.[x.id])||0)))]))}
function loadGarage(){try{const v=JSON.parse(localStorage.getItem(GARAGE_KEY)||"null"),selectedTier=Math.max(1,Math.min(50,Number(v?.selectedTier)||1)),legacy=v?.levels||emptyUpgradeLevels(),carLevels=v?.carLevels||{},ownedTiers=Array.from(new Set([1,selectedTier,...(Array.isArray(v?.ownedTiers)?v.ownedTiers:[])].map(Number).filter(n=>Number.isInteger(n)&&n>=1&&n<=50)));return {coins:Math.max(0,Number.isFinite(Number(v?.coins))?Number(v.coins):250),selectedTier,ownedTiers,carLevels,levels:clampUpgradeLevels(carLevels[selectedTier]||legacy,selectedTier)}}catch{return {coins:250,selectedTier:1,ownedTiers:[1],carLevels:{},levels:emptyUpgradeLevels()}}}
let garage=loadGarage();
function carProfile(){return CAR_TIERS[garage.selectedTier-1]||CAR_TIERS[0]}
function saveGarage(){garage.carLevels[garage.selectedTier]={...garage.levels};try{localStorage.setItem(GARAGE_KEY,JSON.stringify(garage))}catch{}}
const CAR_PRICES=[0,1000,2500,5000,8500,13000,20000,28000,38000,52000,70000,95000];for(let tier=13;tier<=50;tier++)CAR_PRICES.push(Math.ceil(CAR_PRICES[tier-2]*1.4/1000)*1000);
function buyCarTier(tier){tier=Math.max(1,Math.min(50,Number(tier)||1));if(garage.ownedTiers.includes(tier)){selectCarTier(tier);return}const price=CAR_PRICES[tier-1];if(garage.coins<price)return;garage.coins-=price;garage.ownedTiers.push(tier);garage.ownedTiers.sort((a,b)=>a-b);selectCarTier(tier)}
function upgradeCost(item){return Math.ceil(item.base*carProfile().cost*(garage.levels[item.id]+1))}
function selectCarTier(tier){tier=Math.max(1,Math.min(50,Number(tier)||1));if(!garage.ownedTiers.includes(tier))return;garage.carLevels[garage.selectedTier]={...garage.levels};garage.selectedTier=tier;garage.levels=clampUpgradeLevels(garage.carLevels[garage.selectedTier]||emptyUpgradeLevels(),garage.selectedTier);saveGarage();renderGarage();renderCarStats()}
function renderCarStats(){const profile=carProfile(),el=$("carStats");if(el)el.textContent="Top speed "+profile.topSpeed+" · Acceleration "+profile.acceleration+" · Handling "+profile.handling.toFixed(2)+" · Upgrade cost ×"+profile.cost.toFixed(2)}

const garagePreviewCache=new Map();
let garagePreviewRenderer=null;
function renderGarageCar3D(tier){
 if(garagePreviewCache.has(tier))return garagePreviewCache.get(tier);
 if(!garagePreviewRenderer){
  garagePreviewRenderer=new THREE.WebGLRenderer({antialias:true,alpha:false,preserveDrawingBuffer:true});
  garagePreviewRenderer.setSize(256,160,false);
  garagePreviewRenderer.setPixelRatio(1);
  garagePreviewRenderer.outputColorSpace=THREE.SRGBColorSpace;
  garagePreviewRenderer.shadowMap.enabled=true;
 }
 const previewScene=new THREE.Scene();previewScene.background=new THREE.Color(0x142438);
 previewScene.add(new THREE.HemisphereLight(0xe5f5ff,0x29394c,2.1));
 const key=new THREE.DirectionalLight(0xffffff,2.4);key.position.set(4,8,6);key.castShadow=true;previewScene.add(key);
 const rim=new THREE.DirectionalLight(0x68cfff,1.1);rim.position.set(-5.5,4,-5.5);previewScene.add(rim);
 const camera3d=new THREE.PerspectiveCamera(34,256/160,.1,50);camera3d.position.set(6.6,5.1,7.2);camera3d.lookAt(0,.75,0);
 const n=tier-1,hue=(tier*47+18)%360,paintColor=new THREE.Color().setHSL(hue/360,.78,.53);
 const paint=new THREE.MeshStandardMaterial({color:paintColor,metalness:.48,roughness:.3});
 const trim=new THREE.MeshStandardMaterial({color:0x172333,metalness:.35,roughness:.48});
 const glass=new THREE.MeshStandardMaterial({color:0x17364c,metalness:.45,roughness:.18});
 const rubber=new THREE.MeshStandardMaterial({color:0x10151b,roughness:.92});
 const alloy=new THREE.MeshStandardMaterial({color:0xb8c8d4,metalness:.8,roughness:.24});
 const accent=new THREE.MeshStandardMaterial({color:new THREE.Color().setHSL(((hue+48)%360)/360,.92,.67),metalness:.4,roughness:.3});
 const model=new THREE.Group();previewScene.add(model);
 const style=n%6,wide=1.75+(n%4)*.12,length=3.35+(n%5)*.17,low=style===2||style===3;
 const body=new THREE.Mesh(new THREE.BoxGeometry(wide,low?.48:.66,length),paint);body.position.y=.72;body.castShadow=true;body.receiveShadow=true;model.add(body);
 const hood=new THREE.Mesh(new THREE.BoxGeometry(wide*.94,.13,length*.31),accent);hood.position.set(0,.98,length*.29);model.add(hood);
 const cabinW=wide*(style===3?.57:.72),cabinH=style===2?.48:.68,cabinL=style===4?1.15:1.55;
 const cabin=new THREE.Mesh(new THREE.BoxGeometry(cabinW,cabinH,cabinL),glass);cabin.position.set(0,1.22,style===5?-.12:-.18);cabin.castShadow=true;model.add(cabin);
 const roof=new THREE.Mesh(new THREE.BoxGeometry(cabinW*.82,.1,cabinL*.7),paint);roof.position.set(0,1.22+cabinH/2+.045,cabin.position.z);model.add(roof);
 const bumper=new THREE.Mesh(new THREE.BoxGeometry(wide*1.08,.2,.18),trim);bumper.position.set(0,.48,length/2+.05);model.add(bumper);
 const rearBumper=bumper.clone();rearBumper.position.z=-length/2-.05;model.add(rearBumper);
 for(const x of [-1,1]){
  for(const z of [-length*.32,length*.32]){
   const wheel=new THREE.Mesh(new THREE.CylinderGeometry(.39,.39,.25,18),rubber);wheel.rotation.z=Math.PI/2;wheel.position.set(x*(wide*.53),.48,z);wheel.castShadow=true;model.add(wheel);
   const hub=new THREE.Mesh(new THREE.CylinderGeometry(.19,.19,.265,12),alloy);hub.rotation.z=Math.PI/2;hub.position.copy(wheel.position);model.add(hub);
  }
 }
 if(style===1||style===5){
  const rack=new THREE.Mesh(new THREE.BoxGeometry(wide*.8,.12,1.05),trim);rack.position.set(0,1.72,-.15);model.add(rack);
  for(const x of [-.55,.55]){const bar=new THREE.Mesh(new THREE.BoxGeometry(.08,.12,1.15),accent);bar.position.set(x,1.78,-.15);model.add(bar)}
 }else if(style===2||style===3){
  const spoiler=new THREE.Mesh(new THREE.BoxGeometry(wide*1.05,.12,.42),accent);spoiler.position.set(0,1.42,-length*.47);model.add(spoiler);
  for(const x of [-.62,.62]){const support=new THREE.Mesh(new THREE.BoxGeometry(.09,.34,.1),trim);support.position.set(x,1.24,-length*.45);model.add(support)}
 }else if(style===4){
  const roofPod=new THREE.Mesh(new THREE.BoxGeometry(.55,.22,.5),accent);roofPod.position.set(0,1.75,-.1);model.add(roofPod);
 }
 const stripeCount=1+(n%3);
 for(let i=0;i<stripeCount;i++){
  const stripe=new THREE.Mesh(new THREE.BoxGeometry(.075,.025,length*.65),accent);stripe.position.set((i-(stripeCount-1)/2)*.22,1.055,.02);model.add(stripe);
 }
 if(tier>=13){
  const blade=new THREE.Mesh(new THREE.BoxGeometry(wide*1.12,.1,.24),tier%2?accent:trim);blade.position.set(0,.65,length*.53);model.add(blade);
  if(tier%4===0){const pod=new THREE.Mesh(new THREE.BoxGeometry(.28,.3,.7),accent);pod.position.set(0,1.15,-length*.35);model.add(pod)}
 }
 model.rotation.y=-.42;
 garagePreviewRenderer.render(previewScene,camera3d);
 const imageUrl=garagePreviewRenderer.domElement.toDataURL("image/png");
 garagePreviewCache.set(tier,imageUrl);
 previewScene.traverse(o=>{if(o.isMesh){o.geometry.dispose();if(Array.isArray(o.material))o.material.forEach(m=>m.dispose());else o.material.dispose()}});
 return imageUrl;
}
function carPreviewSvg(tier){
 return "<img class='car-preview-3d' src='"+renderGarageCar3D(tier)+"' alt='3D model of tier "+tier+" car' loading='lazy'>";
}
function renderGarage(){
 const coins=$("garageCoins"),list=$("upgradeList"),shop=$("carShop");if(!coins||!list||!shop)return;
 coins.textContent=garage.coins.toLocaleString()+" coins";const upgradeCoins=$("upgradeCoins");if(upgradeCoins)upgradeCoins.textContent=garage.coins.toLocaleString()+" coins";const upgradeCarName=$("upgradeCarName");if(upgradeCarName)upgradeCarName.textContent=carProfile().name+" Car · Tier "+garage.selectedTier;
 renderCarStats();
 shop.innerHTML=CAR_TIERS.map(profile=>{const owned=garage.ownedTiers.includes(profile.tier),selected=garage.selectedTier===profile.tier,price=CAR_PRICES[profile.tier-1];return '<article class="car-shop-card '+(selected?'selected':'')+'">'+carPreviewSvg(profile.tier)+'<div class="car-shop-head"><b>'+profile.name+' Car</b><span>'+(owned?'OWNED':'LOCKED')+'</span></div><small>Speed '+profile.topSpeed+' · Accel '+profile.acceleration+' · Handling '+profile.handling.toFixed(2)+'</small><button data-car-tier="'+profile.tier+'" '+(selected?'disabled':'')+'>'+(selected?'SELECTED':owned?'SELECT':'BUY · '+price+' COINS')+'</button></article>'}).join("");
 shop.querySelectorAll("[data-car-tier]").forEach(button=>button.addEventListener("click",()=>{const tier=Number(button.dataset.carTier);if(garage.ownedTiers.includes(tier))selectCarTier(tier);else buyCarTier(tier)}));
 list.innerHTML=UPGRADE_TYPES.map(item=>{
  const level=garage.levels[item.id],limit=upgradeLimit(),max=level>=limit,cost=upgradeCost(item),gain=carProfile().upgrades[item.id]||0,effect=item.id==="dashCooldown"?"−"+gain.toFixed(2)+"s cooldown / level":item.id==="glideEfficiency"||item.id==="rocketEfficiency"?"−"+Math.round(gain*100)+"% drain / level":item.id==="glide"?"+"+gain+" energy / level":item.id==="dashPower"?"+"+gain+" dash speed / level":item.id==="brake"?"+"+gain+" braking force / level":item.id==="reverse"?"+"+gain+" reverse speed / level":"+"+gain+" per level";
  return '<div class="upgrade"><div class="upgrade-info"><b>'+item.name+'</b><small>'+item.desc+' · '+effect+'</small><span>LEVEL '+level+' / '+limit+'</span></div><button data-upgrade="'+item.id+'" '+(max||garage.coins<cost?'disabled':'')+'>'+(max?'MAXED':'UPGRADE · '+cost)+'</button></div>';
 }).join("");
 list.querySelectorAll("[data-upgrade]").forEach(button=>button.addEventListener("click",()=>{
  const item=UPGRADE_TYPES.find(x=>x.id===button.dataset.upgrade);if(!item)return;
  const cost=upgradeCost(item);if(garage.coins<cost||garage.levels[item.id]>=upgradeLimit())return;
  garage.coins-=cost;garage.levels[item.id]++;saveGarage();renderGarage();
 }));
}
function rewardRace(){if(mode!=="solo")return;const reward=50;garage.coins+=reward;saveGarage();renderGarage()}
function upgradeStat(id){return (garage.levels[id]||0)*(carProfile().upgrades[id]||0)}

function dashCooldownDuration(){return Math.max(.6,2.4-upgradeStat("dashCooldown"))}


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
 }}function tierPalette(tier){const hue=(tier*47+18)%360,n=tier-1;return {n,hue,paint:new THREE.Color().setHSL(hue/360,.78,.53),accent:new THREE.Color().setHSL(((hue+48)%360)/360,.92,.67),glass:new THREE.Color().setHSL(((hue+190)%360)/360,.45,.2),metal:.35+(tier>=25?.2:0)+(tier>=37?.1:0),rough:Math.max(.18,.38-tier*.003)}}
function makeCar(name,color,variant=0){ const tier=Math.max(1,Math.min(50,Math.abs(variant)+1)),pal=tierPalette(tier),g=new THREE.Group(),paint=new THREE.MeshStandardMaterial({color:pal.paint,metalness:pal.metal,roughness:pal.rough}),accent=new THREE.MeshStandardMaterial({color:pal.accent,metalness:.4,roughness:.3}),alloy=new THREE.MeshStandardMaterial({color:0xb8c8d4,metalness:.8,roughness:.24}),lampFront=new THREE.MeshBasicMaterial({color:0xfff2b8}),lampRear=new THREE.MeshBasicMaterial({color:0xff3b30}),glass=new THREE.MeshStandardMaterial({color:pal.glass,metalness:.3,roughness:.2}),rubber=new THREE.MeshStandardMaterial({color:0x17191d}),trim=new THREE.MeshStandardMaterial({color:0x202a32,metalness:.35,roughness:.5});
 const styles=[
  {body:[2.15,.7,4],cab:[1.55,.72,1.9],cabY:1.45,cabZ:-.25,wheelX:1.12,wheelZ:1.25},
  {body:[2.35,.9,3.8],cab:[1.72,.9,1.85],cabY:1.62,cabZ:-.2,wheelX:1.2,wheelZ:1.18},
  {body:[2.25,.62,4.35],cab:[1.45,.58,1.7],cabY:1.34,cabZ:-.35,wheelX:1.16,wheelZ:1.32},
  {body:[1.95,.48,4.1],cab:[.92,.85,1.35],cabY:1.48,cabZ:-.15,wheelX:1.05,wheelZ:1.32},
  {body:[2.05,.78,3.45],cab:[1.62,.78,1.65],cabY:1.52,cabZ:-.05,wheelX:1.08,wheelZ:1.05},
  {body:[2.25,.82,4.15],cab:[1.55,.8,1.45],cabY:1.56,cabZ:.35,wheelX:1.16,wheelZ:1.25}
 ];
 const s=styles[Math.abs(variant)%styles.length],body=new THREE.Mesh(new THREE.BoxGeometry(...s.body),paint);
 body.position.y=.78;body.castShadow=true;g.add(body);
 const cab=new THREE.Mesh(new THREE.BoxGeometry(...s.cab),glass);cab.position.set(0,s.cabY,s.cabZ);cab.castShadow=true;g.add(cab);
 if(variant%styles.length===1){
  const rack=new THREE.Mesh(new THREE.BoxGeometry(1.8,.12,1.65),trim);rack.position.set(0,2.12,-.15);g.add(rack);
  const bumper=new THREE.Mesh(new THREE.BoxGeometry(2.45,.22,.22),trim);bumper.position.set(0,.48,2.02);g.add(bumper);
 }else if(variant%styles.length===2){
  const spoiler=new THREE.Mesh(new THREE.BoxGeometry(1.8,.12,.45),paint);spoiler.position.set(0,1.45,-2.02);g.add(spoiler);
  for(const x of [-.65,.65]){const support=new THREE.Mesh(new THREE.BoxGeometry(.1,.38,.1),trim);support.position.set(x,1.25,-1.95);g.add(support)}
 }else if(variant%styles.length===3){
  const wing=new THREE.Mesh(new THREE.BoxGeometry(2.8,.12,.65),trim);wing.position.set(0,.72,-2.25);g.add(wing);
  const nose=new THREE.Mesh(new THREE.BoxGeometry(1.3,.18,1.15),paint);nose.position.set(0,.72,2.35);g.add(nose);
 }else if(variant%styles.length===4){
  const roof=new THREE.Mesh(new THREE.BoxGeometry(1.25,.12,1.15),paint);roof.position.set(0,1.98,-.1);g.add(roof);
 }else if(variant%styles.length===5){
  const bed=new THREE.Mesh(new THREE.BoxGeometry(1.55,.12,1.05),trim);bed.position.set(0,1.22,-1.35);g.add(bed);
  for(const x of [-.78,.78]){const rail=new THREE.Mesh(new THREE.BoxGeometry(.1,.35,1.15),paint);rail.position.set(x,1.35,-1.35);g.add(rail)}
 }
 {
  const n=pal.n,bw=s.body[0],bh=s.body[1],bl=s.body[2],top=.78+bh/2+.016,add=(w,h,d,mat,x,y,z)=>{const m=new THREE.Mesh(new THREE.BoxGeometry(w,h,d),mat);m.position.set(x,y,z);g.add(m);return m};
  const stripes=1+(n%3),livery=n%5;
  if(livery===0){for(let i=0;i<stripes;i++)add(.09,.03,bl*.92,accent,(i-(stripes-1)/2)*.26,top,0)}
  else if(livery===1){for(const x of [-1,1]){add(.06,.16,bl*.72,accent,x*(bw/2+.02),.7,0)}add(bw*.5,.03,bl*.18,accent,0,top,bl*.36)}
  else if(livery===2){for(const z of [-1,1])add(bw*.9,.03,bl*.18,accent,0,top,z*bl*.38);add(.07,.03,bl*.9,trim,0,top,0)}
  else if(livery===3){add(s.cab[0]*.96,.03,.5,accent,0,s.cabY+s.cab[1]/2+.02,s.cabZ);for(const x of [-1,1])add(.05,.1,bl*.8,accent,x*(bw/2+.02),.84,0)}
  else{for(const x of [-.5,.5])add(.08,.03,bl*.46,accent,x,top,bl*.26);for(const x of [-1,1])add(.05,.07,bl*.55,trim,x*(bw/2+.02),.62,-bl*.05)}
  add(bw*1.04,.2,.2,trim,0,.48,bl/2+.04);add(bw*1.04,.2,.2,trim,0,.48,-bl/2-.04);
  for(const x of [-1,1]){add(.34,.12,.05,lampFront,x*bw*.32,.86,bl/2+.01);add(.34,.12,.05,lampRear,x*bw*.32,.86,-bl/2-.01)}
  if(tier>=13)add(bw*1.12,.1,.24,tier%2?accent:trim,0,.65,bl*.53);
  if(tier%4===0)add(.28,.3,.7,accent,0,s.cabY+s.cab[1]/2+.12,-bl*.05);
  if(tier>=25){add(bw*1.1,.1,.36,accent,0,1.52,-bl/2-.02);for(const x of [-.55,.55])add(.08,.36,.1,trim,x,1.32,-bl/2)}
  if(tier>=37){add(bw*1.15,.04,bl*.95,new THREE.MeshBasicMaterial({color:pal.accent,transparent:true,opacity:.55}),0,.14,0)}
 }
 for(const x of [-s.wheelX,s.wheelX])for(const z of [-s.wheelZ,s.wheelZ]){const w=new THREE.Mesh(new THREE.CylinderGeometry(.42,.42,.28,12),rubber);w.rotation.z=Math.PI/2;w.position.set(x,.48,z);g.add(w);const hub=new THREE.Mesh(new THREE.CylinderGeometry(.22,.22,.3,10),alloy);hub.rotation.z=Math.PI/2;hub.position.copy(w.position);g.add(hub)}
 const parachute=new THREE.Group();parachute.visible=false;
 const canopyMat=new THREE.MeshStandardMaterial({color:0xffc83d,roughness:.72,side:THREE.DoubleSide});
 const canopy=new THREE.Mesh(new THREE.SphereGeometry(2.25,20,10,0,Math.PI*2,0,Math.PI/2),canopyMat);
 canopy.position.set(0,5.35,-.15);canopy.scale.set(1.12,.82,.88);canopy.castShadow=true;parachute.add(canopy);
 const cordMat=new THREE.LineBasicMaterial({color:0xe9edf2});
 for(const x of [-1.35,1.35])for(const z of [-.9,.9]){
  const cord=new THREE.Line(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(x,4.85,z-.15),new THREE.Vector3(x*.48,1.75,-.25)]),cordMat);
  parachute.add(cord);
 }
 g.add(parachute);
 const rocketFlame=new THREE.Group();rocketFlame.visible=false;
 const flameOuter=new THREE.Mesh(new THREE.ConeGeometry(.34,1.35,10),new THREE.MeshBasicMaterial({color:0xff6a00,transparent:true,opacity:.95}));
 flameOuter.rotation.x=Math.PI;flameOuter.position.set(0,-.35,-.15);rocketFlame.add(flameOuter);
 const flameInner=new THREE.Mesh(new THREE.ConeGeometry(.18,.9,10),new THREE.MeshBasicMaterial({color:0xfff2a0,transparent:true,opacity:.98}));
 flameInner.rotation.x=Math.PI;flameInner.position.set(0,-.48,-.15);rocketFlame.add(flameInner);g.add(rocketFlame);
 scene.add(g);g.userData={name,speed:0,heading:0,progress:0,rocketFlame,parachute,variant:Math.abs(variant)%styles.length,tier:Math.max(1,Math.min(50,Math.abs(variant)+1))};return g
}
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
// Rocket altitude is capped 150 units above the shared fall/death boundary.
const ROCKET_DEATH_Y=-45,ROCKET_ALTITUDE_LIMIT=ROCKET_DEATH_Y+150;
function place(c,lane=0){const p=points[0],t=points[1].clone().sub(p).normalize(),side=new THREE.Vector3(-t.z,0,t.x);c.position.copy(p).addScaledVector(side,lane);c.position.y=p.y-.06;c.userData.respawnY=c.position.y;c.rotation.y=Math.atan2(t.x,t.z);c.userData.heading=c.rotation.y;c.userData.speed=0;c.userData.falling=false;c.userData.rocketFlying=false;c.userData.rocketVelocity=0;c.rotation.x=0}
function lobbyPosition(index=0){const p=points[0],t=points[1].clone().sub(p).setY(0).normalize(),side=new THREE.Vector3(-t.z,0,t.x);return p.clone().addScaledVector(side,75).addScaledVector(t,((index%8)-3.5)*5).setY(p.y+.08)}
function moveToLobby(c,index=0){const p=lobbyPosition(index);c.position.copy(p);c.rotation.y=Math.atan2(points[1].x-points[0].x,points[1].z-points[0].z);c.userData.heading=c.rotation.y;c.userData.speed=0;c.userData.falling=false;c.userData.rocketFlying=false;c.userData.rocketVelocity=0}
function clampLobbyPosition(position){const center=lobbyPosition(0);position.x=THREE.MathUtils.clamp(position.x,center.x-42,center.x+42);position.z=THREE.MathUtils.clamp(position.z,center.z-42,center.z+42);position.y=center.y;return position}
function driveLobby(dt){if(!car)return;const u=car.userData,forward=keys.KeyW||keys.ArrowUp,back=keys.KeyS||keys.ArrowDown,braking=!!keys.Tab,left=keys.KeyA||keys.ArrowLeft,right=keys.KeyD||keys.ArrowRight,steer=(left?1:0)-(right?1:0);u.speed=THREE.MathUtils.clamp((u.speed||0)+((forward?24:back?-32:-(u.speed||0)*2.5))*dt,-10,22);u.heading+=steer*2.8*THREE.MathUtils.clamp(Math.abs(u.speed)/5,.25,1)*dt*Math.sign(u.speed||1);car.position.x+=Math.sin(u.heading)*u.speed*dt;car.position.z+=Math.cos(u.heading)*u.speed*dt;clampLobbyPosition(car.position);car.rotation.y=u.heading;car.position.y=lobbyPosition(0).y;$('speed').textContent=Math.round(Math.abs(u.speed)*3.6)}
function resolveCarCollisions(){if(!["host","solo"].includes(mode))return;const players=[{mesh:car},...Array.from(remotes.values()).filter(r=>mode==="solo"||!r.ai).map(r=>({mesh:r.mesh,remote:r}))];for(let i=0;i<players.length;i++)for(let j=i+1;j<players.length;j++){const a=players[i],b=players[j],pa=a.mesh.position,pb=b.mesh.position;if(Math.abs(pa.y-pb.y)>2.5)continue;let dx=pb.x-pa.x,dz=pb.z-pa.z,dist=Math.hypot(dx,dz),min=3.5;if(dist>=min)continue;if(dist<.001){dx=1;dz=0;dist=1}const push=(min-dist)*.52,nx=dx/dist,nz=dz/dist;pa.x-=nx*push;pa.z-=nz*push;pb.x+=nx*push;pb.z+=nz*push;if(a.remote)a.remote.mesh.userData.speed=(a.remote.mesh.userData.speed||0)*.72;else car.userData.speed*=.72;if(b.remote)b.remote.mesh.userData.speed=(b.remote.mesh.userData.speed||0)*.72;else car.userData.speed*=.72}if(mode==="host"){if(roomPhase!=="racing"||car.userData.raceFinished)clampLobbyPosition(car.position);for(const r of remotes.values())if(!r.ai&&(r.waiting||r.finished||roomPhase!=="racing"))clampLobbyPosition(r.mesh.position)}}
function ensureLobby(){if(lobbyWorld)scene.remove(lobbyWorld);const p=lobbyPosition(0),g=new THREE.Group(),mat=new THREE.MeshStandardMaterial({color:0x347b88,roughness:.85}),deck=new THREE.Mesh(new THREE.BoxGeometry(90,.8,90),mat);deck.position.set(p.x,p.y-.45,p.z);deck.receiveShadow=true;g.add(deck);const railMat=new THREE.MeshStandardMaterial({color:0xe7f2f4});for(const [x,z,w,d] of [[-45,0,.6,90],[45,0,.6,90],[0,-45,90,.6],[0,45,90,.6]]){const rail=new THREE.Mesh(new THREE.BoxGeometry(w,1.2,d),railMat);rail.position.set(p.x+x,p.y+.2,p.z+z);g.add(rail)}scene.add(g);lobbyWorld=g;return g}
let lobbyWorld=null;
function glideCapacity(){return 100+upgradeStat("glide")}
function glideDrainRate(){return 24/(1+upgradeStat("glideEfficiency"))}
function rocketBurnRate(){return 34*Math.max(.55,1-upgradeStat("rocketEfficiency"))}
function resetAbilities(c){const u=c.userData;u.glideEnergy=glideCapacity();u.rocketFuel=37+upgradeStat("rocket");u.rocketVelocity=0;u.rocketFlying=false;u.falling=false;u.dashMaxCharges=1+upgradeStat("dash");u.dashCharges=u.dashMaxCharges;u.dashCooldown=0;u.obstacleCooldown=0;u.padCooldown=0}
let sandboxWorld=null;
let sandboxTuning=null;
let speedLimitPercent=100;
function speedLimit(base){return Math.max(0,base*speedLimitPercent/100)}
function windSample(index){
 let x=((seed>>>0)^Math.imul(index+1,0x9e3779b1))>>>0;
 x^=x>>>16;x=Math.imul(x,0x7feb352d);x^=x>>>15;x=Math.imul(x,0x846ca68b);x^=x>>>16;
 const angle=(x>>>0)/4294967296*Math.PI*2;
 let y=(x^0xa5a5a5a5)>>>0;y^=y>>>16;y=Math.imul(y,0x7feb352d);y^=y>>>15;
 return {angle,speed:2+((y>>>0)/4294967296)*14};
}
function windState(){
 const period=22,index=Math.floor(windClock/period),t=(windClock%period)/period,a=windSample(index),b=windSample(index+1);
 const delta=Math.atan2(Math.sin(b.angle-a.angle),Math.cos(b.angle-a.angle)),blend=t*t*(3-2*t),angle=a.angle+delta*blend;
 return {x:Math.sin(angle),z:Math.cos(angle),speed:THREE.MathUtils.lerp(a.speed,b.speed,blend),angle};
}
function windArrow(angle){const arrows=["↑","↗","→","↘","↓","↙","←","↖"];return arrows[Math.round((((angle%(Math.PI*2))+(Math.PI*2))%(Math.PI*2))/(Math.PI/4))%8]}
function updateWindIndicator(){const panel=$("windIndicator"),value=$("windValue");if(panel)panel.hidden=!windEnabled;if(!windEnabled||!value)return;const w=windState();value.textContent=w.speed<3?"CALM":windArrow(w.angle)+" "+Math.round(w.speed*3.6)+" KM/H"}
function applyWind(dt,airborne=false){
 if(!windEnabled)return;
 const w=windState(),u=car.userData,factor=airborne?.075:.025;
 car.position.x+=w.x*w.speed*factor*dt;car.position.z+=w.z*w.speed*factor*dt;
 const headwind=w.x*Math.sin(u.heading)+w.z*Math.cos(u.heading);
 u.speed+=headwind*w.speed*(airborne?.006:.002)*dt;
}

const SANDBOX_DEFAULTS=()=>({speed:carProfile().topSpeed+upgradeStat("engine"),accel:carProfile().acceleration+upgradeStat("accel"),handling:carProfile().handling+upgradeStat("handling"),dash:1+upgradeStat("dash"),fuel:37+upgradeStat("rocket"),glide:glideCapacity(),reverse:12,brake:60,dashPower:34,rocketThrust:42,gravity:24,glideGravity:1.8,rocketBurn:34});
function setSandboxTuning(values=SANDBOX_DEFAULTS()){
 sandboxTuning={...values};
 const fields=[["speed","sbSpeed"],["accel","sbAccel"],["handling","sbHandling"],["dash","sbDash"],["fuel","sbFuel"],["glide","sbGlide"],["reverse","sbReverse"],["brake","sbBrake"],["dashPower","sbDashPower"],["rocketThrust","sbRocketThrust"],["gravity","sbGravity"],["glideGravity","sbGlideGravity"],["rocketBurn","sbRocketBurn"]];
 for(const [key,inputId] of fields){const input=$(inputId);if(input)input.value=sandboxTuning[key];}
 if(car){const u=car.userData;u.dashMaxCharges=sandboxTuning.dash;u.dashCharges=Math.min(u.dashCharges??sandboxTuning.dash,sandboxTuning.dash);u.rocketFuel=Math.min(u.rocketFuel??sandboxTuning.fuel,sandboxTuning.fuel);u.glideEnergy=Math.min(u.glideEnergy??sandboxTuning.glide,sandboxTuning.glide);updateAbilityBars(u);}
}
function readSandboxTuning(changedId){if(!sandboxTuning)return;const fields=[["speed","sbSpeed"],["accel","sbAccel"],["handling","sbHandling"],["dash","sbDash"],["fuel","sbFuel"],["glide","sbGlide"],["reverse","sbReverse"],["brake","sbBrake"],["dashPower","sbDashPower"],["rocketThrust","sbRocketThrust"],["gravity","sbGravity"],["glideGravity","sbGlideGravity"],["rocketBurn","sbRocketBurn"]];const field=fields.find(([,id])=>id===changedId);if(!field)return;const [key,id]=field,input=$(id),raw=input.value.trim();if(!/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i.test(raw))return;let value=Number(raw);if(!Number.isFinite(value))value=raw.startsWith("-")?-Number.MAX_VALUE:Number.MAX_VALUE;value=Math.max(0,value);sandboxTuning={...sandboxTuning,[key]:value};if(car){const u=car.userData;if(key==="dash"){u.dashMaxCharges=value;u.dashCharges=Math.min(u.dashCharges??value,value);}if(key==="fuel")u.rocketFuel=Math.min(u.rocketFuel??value,value);if(key==="glide")u.glideEnergy=Math.min(u.glideEnergy??value,value);updateAbilityBars(u);}}

function setup(seedValue,network=false){
 floor.visible=true;
 if(sandboxWorld){scene.remove(sandboxWorld);sandboxWorld.traverse(o=>{if(o.geometry)o.geometry.dispose();if(o.material){if(Array.isArray(o.material))o.material.forEach(m=>m.dispose());else o.material.dispose()}});sandboxWorld=null;}peerToTab.clear();seenChats.clear();multiplayerFinished=false;multiplayerFinal=[];multiplayerPrizesPaid=false;roomPhase=network?"lobby":"racing";$("raceBoard").hidden=true;$("finalStandings").hidden=true;$("lobbyPanel").hidden=!network;$("lobbyFinal").hidden=true;makeTrack(seedValue);for(const r of remotes.values())scene.remove(r.mesh);remotes.clear();if(car)scene.remove(car);$("roomCode").hidden=true;const playerTier=garage.selectedTier,playerColors=[0xffbd32,0x45a5ff,0xf16b73,0x80d88b,0xffc14d,0xb28cff,0x36d6c3,0xff4fa3,0x50b6ff,0xff8c42,0x9cff50,0xb68cff];const playerColor=playerColors[(playerTier-1)%playerColors.length];car=makeCar($("name").value.trim()||"Racer",playerColor,playerTier-1);place(car,-2);resetAbilities(car);lap=0;lastIndex=0;raceClock=0;windClock=0;windHudClock=0;done=false;mode=network?"network":"solo";$("menu").hidden=true;$("result").hidden=true;$("lobbyPanel").hidden=!network;$("chatPanel").hidden=!network;$("leaveSession").hidden=false;$("lap").textContent="LONG TRACK";$("net").textContent=network?(mode==="host"?"Hosting":"P2P connected"):"Solo race"}
function startSolo(withWind=false){windEnabled=!!withWind;showTouchControls(true);mode="solo";setup(Math.floor(Math.random()*0xffffffff),false);updateWindIndicator();const opponents=[["Tier 1 Car",0x45a5ff,-7,1],["Tier 2 Car",0xf16b73,0,2],["Tier 3 Car",0x80d88b,7,3]];for(let i=0;i<opponents.length;i++){const [name,color,lane,tier]=opponents[i],ai=makeCar(name,color,tier-1);place(ai,lane);ai.userData.ai=true;ai.userData.tier=tier;remotes.set("ai"+i,{mesh:ai,ai:true})}}
function resetSandbox(){
 if(!car)return;
 car.position.set(0,0,0);car.userData.respawnY=car.position.y;car.rotation.set(0,0,0);
 const u=car.userData;u.heading=0;u.speed=0;u.falling=false;u.rocketFlying=false;u.rocketVelocity=0;u.dashWasDown=false;u.dashSmokeTimer=0;
 resetAbilities(car);if(sandboxTuning){car.userData.rocketFuel=sandboxTuning.fuel;car.userData.glideEnergy=sandboxTuning.glide;car.userData.dashMaxCharges=sandboxTuning.dash;car.userData.dashCharges=sandboxTuning.dash;} $("speed").textContent="0";$("lap").textContent="INFINITE TEST AREA";$("result").hidden=true;
}
async function startSandbox(){
 // Finish leaving any online session before creating the sandbox car.
 // Otherwise leaveSession() can resume later and remove this newly-created car.
 if(room)await leaveSession();
 floor.visible=false;
 for(const r of remotes.values())scene.remove(r.mesh);remotes.clear();
 if(trackGroup){scene.remove(trackGroup);trackGroup=null}
 points=[];hazards=[];speedPads=[];mudPatches=[];fenceSegments=[];
 if(sandboxWorld)scene.remove(sandboxWorld);
 sandboxWorld=new THREE.Group();
 const ground=new THREE.Mesh(new THREE.PlaneGeometry(100000,100000),new THREE.MeshStandardMaterial({color:0x668d64,roughness:1}));
 ground.rotation.x=-Math.PI/2;ground.position.y=-1;ground.receiveShadow=true;sandboxWorld.add(ground);
 const grid=new THREE.GridHelper(100000,1000,0x9acb91,0x789d70);grid.position.y=-.94;sandboxWorld.add(grid);scene.add(sandboxWorld);
 windEnabled=false;updateWindIndicator();showTouchControls(true);windClock=0;windHudClock=0;mode="sandbox";roomPhase="sandbox";car=makeCar($("name").value.trim()||"Racer",0xffbd32,garage.selectedTier-1);
 setSandboxTuning();resetSandbox();$("sandboxPanel").hidden=false;$("menu").hidden=true;$("result").hidden=true;$("lobbyPanel").hidden=true;$("chatPanel").hidden=true;$("leaveSession").hidden=false;$("raceBoard").hidden=true;$("roomCode").hidden=true;$("net").textContent="Sandbox · Offline";
}
function autoSteerValue(position,heading){
  // Deliberately weak assistance: it nudges the car toward the track,
  // but reacts slowly and cannot replace proper manual steering.
  const current=nearest(position),target=points[Math.min(N-1,current.index+12)];
  if(!target)return 0;
  const desired=Math.atan2(target.x-position.x,target.z-position.z);
  const diff=Math.atan2(Math.sin(desired-heading),Math.cos(desired-heading));
  return THREE.MathUtils.clamp(diff*.16,-.18,.18);
}
function driveSandbox(dt){
 if(!car)return;
 const u=car.userData,forward=keys.KeyW||keys.ArrowUp,back=keys.KeyS||keys.ArrowDown,braking=!!keys.Tab,left=keys.KeyA||keys.ArrowLeft,right=keys.KeyD||keys.ArrowRight,steer=(left?1:0)-(right?1:0);
 u.dashMaxCharges=sandboxTuning?.dash??(1+upgradeStat("dash"));u.dashCharges=THREE.MathUtils.clamp(u.dashCharges??u.dashMaxCharges,0,u.dashMaxCharges);
 if(u.dashCharges<u.dashMaxCharges){u.dashCooldown=Math.max(0,(u.dashCooldown||0)-dt);if(u.dashCooldown<=0){u.dashCharges++;if(u.dashCharges<u.dashMaxCharges)u.dashCooldown=dashCooldownDuration()}}
 if(keys.KeyQ&&!u.dashWasDown&&u.dashCharges>0){u.dashCharges--;u.speed+=(sandboxTuning?.dashPower??34);u.dashCooldown=dashCooldownDuration();u.dashSmokeTimer=.6}
 u.dashWasDown=!!keys.KeyQ;
 const rocketDown=!!(keys.Rocket1||keys.Digit1||keys.Numpad1||keys["1"]||keys.Space);
 if(rocketDown&&u.rocketFuel>0&&!u.rocketFlying){u.rocketFlying=true;u.falling=true;u.rocketVelocity=Math.max(10,u.rocketVelocity||0)}
 u.heading+=steer*(sandboxTuning?.handling??(carProfile().handling+upgradeStat("handling")))*THREE.MathUtils.clamp(Math.abs(u.speed)/18,.12,1)*dt*Math.sign(u.speed||1);
 if(braking)u.speed=Math.sign(u.speed)*Math.max(0,Math.abs(u.speed)-(sandboxTuning?.brake??60)*dt);
 else u.speed+=((forward?(sandboxTuning?.accel??(carProfile().acceleration+upgradeStat("accel"))):back?-(sandboxTuning?.reverse??12)*4:-Math.sign(u.speed)*Math.min(8,Math.abs(u.speed)*.65))*dt);
 u.speed=Math.max(-(sandboxTuning?.reverse??12),u.speed); // Sandbox has no forward speed cap.
 car.position.x+=Math.sin(u.heading)*u.speed*dt;car.position.z+=Math.cos(u.heading)*u.speed*dt;applyWind(dt,!!(u.falling||u.rocketFlying));car.rotation.y=u.heading;
 if(u.falling||u.rocketFlying){
  const gliding=!!keys.KeyE&&u.glideEnergy>0;if(u.parachute){u.parachute.visible=gliding;u.parachute.rotation.z=Math.sin(performance.now()*.0018)*.045;}if(gliding)u.glideEnergy=Math.max(0,u.glideEnergy-glideDrainRate()*dt);else if(!keys.KeyE)u.glideEnergy=Math.min(sandboxTuning?.glide??glideCapacity(),(u.glideEnergy??glideCapacity())+10*dt);
  const sandboxCeiling=ROCKET_ALTITUDE_LIMIT;
  const thrust=rocketDown&&u.rocketFuel>0&&car.position.y<sandboxCeiling;
  if(u.rocketFlame)u.rocketFlame.visible=thrust;
  if(thrust){u.rocketFuel=Math.max(0,u.rocketFuel-(sandboxTuning?.rocketBurn??34)*Math.max(.55,(sandboxTuning?.rocketBurn??34)/34)*dt);u.rocketVelocity=Math.min(30,(u.rocketVelocity||0)+(sandboxTuning?.rocketThrust??42)*dt)}
  else {u.rocketVelocity=(u.rocketVelocity||0)-(gliding?(sandboxTuning?.glideGravity??1.8):(sandboxTuning?.gravity??24))*dt;if(gliding)u.rocketVelocity=Math.max(-5.5,u.rocketVelocity)}
  car.position.y+=u.rocketVelocity*dt;
  if(car.position.y>sandboxCeiling){car.position.y=sandboxCeiling;u.rocketVelocity=Math.min(0,u.rocketVelocity);u.rocketFlying=false;}
  if(car.position.y<=0){car.position.y=0;u.rocketVelocity=0;u.falling=false;u.rocketFlying=false;u.rocketFuel=sandboxTuning?.fuel??(37+upgradeStat("rocket"));if(u.rocketFlame)u.rocketFlame.visible=false}
 }else car.position.y=0;
 if(u.dashSmokeTimer>0){u.dashSmokeTimer-=dt;smokeClock+=dt;if(smokeClock>.035){spawnDashSmoke();smokeClock=0}}
 $("speed").textContent=Math.round(Math.abs(u.speed)*3.6);updateAbilityBars(u);
}

function updateAbilityBars(u){
 const dashMax=u.dashMaxCharges||1,dashCharges=THREE.MathUtils.clamp(u.dashCharges??dashMax,0,dashMax),dashReady=dashCharges/dashMax;
 $("dashFill").style.width=(dashReady*100)+"%";$("dashStatus").textContent=dashCharges+"/"+dashMax+" CHARGES";
 const glide=THREE.MathUtils.clamp(u.glideEnergy??100,0,100);
 $("glideFill").style.width=glide+"%";$("glideStatus").textContent=Math.round(glide)+"%";
 $("glideFill").classList.toggle("empty",glide<1);
 const rocket=THREE.MathUtils.clamp((u.rocketFuel??37)/(37+upgradeStat("rocket"))*100,0,100);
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
 if(mode==="sandbox"){driveSandbox(dt);return;}
 if(!car||!["solo","network","host"].includes(mode))return;
 if(mode!=="solo"&&(roomPhase!=="racing"||car.userData.raceFinished)){driveLobby(dt);return;}
 if(mode!=="solo"&&car.userData.raceFinished)return;
 const u=car.userData,forward=keys.KeyW||keys.ArrowUp,back=keys.KeyS||keys.ArrowDown,braking=!!keys.Tab,left=keys.KeyA||keys.ArrowLeft,right=keys.KeyD||keys.ArrowRight;
 const n=nearest(car.position),manualSteer=(left?1:0)-(right?1:0),steer=manualSteer|| (autoSteering?autoSteerValue(car.position,u.heading):0);
 u.obstacleCooldown=Math.max(0,(u.obstacleCooldown||0)-dt);
 u.padCooldown=Math.max(0,(u.padCooldown||0)-dt);
 u.dashMaxCharges=1+upgradeStat("dash");u.dashCharges=THREE.MathUtils.clamp(u.dashCharges??u.dashMaxCharges,0,u.dashMaxCharges);
 if(u.dashCharges<u.dashMaxCharges){u.dashCooldown=Math.max(0,(u.dashCooldown||0)-dt);if(u.dashCooldown<=0){u.dashCharges++;if(u.dashCharges<u.dashMaxCharges)u.dashCooldown=dashCooldownDuration();}}
 else u.dashCooldown=0;
 const dashDown=!!keys.KeyQ;
 if(dashDown&&!u.dashWasDown&&u.dashCharges>0){u.dashCharges--;u.speed=Math.min(speedLimit(carProfile().topSpeed+upgradeStat("engine")),u.speed+34+upgradeStat("dashPower"));if(u.dashCharges<u.dashMaxCharges&&u.dashCooldown<=0)u.dashCooldown=dashCooldownDuration();u.dashSmokeTimer=.62;}
 u.dashWasDown=dashDown;
 u.glideEnergy=THREE.MathUtils.clamp(u.glideEnergy??100,0,100);
 if(u.dashSmokeTimer>0){u.dashSmokeTimer-=dt;smokeClock+=dt;if(smokeClock>.035){spawnDashSmoke();smokeClock=0}}
 const rocketDown=!!(keys.Rocket1||keys.Digit1||keys.Numpad1||keys["1"]||keys.Space);
 if(rocketDown&&u.rocketFuel>0&&!u.rocketFlying){
  u.rocketFlying=true;u.falling=false;u.rocketVelocity=Math.max(u.rocketVelocity||0,10);
 }
 if(u.falling||u.rocketFlying){
  // Preserve air momentum and give the player real steering/throttle control.
  u.heading+=steer*3.4*dt*Math.sign(u.speed||1);
  if(braking)u.speed=Math.sign(u.speed)*Math.max(0,Math.abs(u.speed)-(60+upgradeStat("brake"))*dt);
  else u.speed+=((forward?18:0)-(back?24:0))*dt;
  u.speed=THREE.MathUtils.clamp(u.speed,-18-upgradeStat("reverse"),speedLimit(carProfile().topSpeed+upgradeStat("engine")));
  u.speed*=Math.pow(.9995,dt*60);
  car.position.x+=Math.sin(u.heading)*u.speed*dt;
  car.position.z+=Math.cos(u.heading)*u.speed*dt;
  applyWind(dt,true);
  car.rotation.y=u.heading;
  const gliding=!!keys.KeyE&&u.glideEnergy>0;
  if(u.parachute){u.parachute.visible=gliding;u.parachute.rotation.z=Math.sin(performance.now()*.0018)*.045;}
  if(gliding)u.glideEnergy=Math.max(0,u.glideEnergy-glideDrainRate()*dt);
  else if(!keys.KeyE)u.glideEnergy=Math.min(glideCapacity(),u.glideEnergy+10*dt);
  const rocketCeiling=ROCKET_ALTITUDE_LIMIT;
  const thrust=rocketDown&&u.rocketFuel>0&&car.position.y<rocketCeiling;
  if(u.rocketFlame){u.rocketFlame.visible=thrust;if(thrust){const pulse=.88+Math.sin(performance.now()*.035)*.12;u.rocketFlame.scale.set(pulse,.85+Math.sin(performance.now()*.05)*.22,pulse);}}
  if(thrust){u.rocketFuel=Math.max(0,u.rocketFuel-rocketBurnRate()*dt);u.rocketFlying=true;u.rocketVelocity=Math.min(21+upgradeStat("rocket")*.08,(u.rocketVelocity||0)+(42+upgradeStat("rocket")*.35)*dt);}
  else u.rocketVelocity=(u.rocketVelocity||0)-(gliding?1.8:24)*dt;
  if(gliding&&!thrust){u.speed*=Math.pow(.999,dt*60);u.rocketVelocity=Math.max(u.rocketVelocity,-5.5);}
  if(!thrust&&!gliding)u.rocketVelocity=Math.max(u.rocketVelocity,-32);
  const previousY=car.position.y;
  car.position.y+=u.rocketVelocity*dt;
  const landing=nearest(car.position),roadY=landing.point.y-.06;
   if(car.position.y>rocketCeiling){car.position.y=rocketCeiling;u.rocketVelocity=Math.min(0,u.rocketVelocity);u.rocketFlying=false;u.falling=true;}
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
  if((u.falling||u.rocketFlying)&&car.position.y < ROCKET_DEATH_Y){place(car,-2);u.speed=0;u.falling=false;u.rocketFlying=false;u.rocketVelocity=0;u.rocketFuel=37+upgradeStat("rocket");u.obstacleCooldown=0;lastIndex=0;car.rotation.x=0;updateAbilityBars(u)}
  $("speed").textContent=Math.round(Math.abs(u.speed)*3.6);updateAbilityBars(u);return;
 }
 u.glideEnergy=Math.min(glideCapacity(),(u.glideEnergy??glideCapacity())+10*dt);
 const onMud=mudPatches.some(p=>car.position.distanceToSquared(p.position)<p.radius*p.radius);
 const coastDrag=Math.sign(u.speed)*Math.min(8,Math.abs(u.speed)*.65);
 if(braking)u.speed=Math.sign(u.speed)*Math.max(0,Math.abs(u.speed)-(60+upgradeStat("brake"))*dt);
 else u.speed+=((forward?(onMud?13:carProfile().acceleration+upgradeStat("accel")):back?-48:-coastDrag))*dt;
 u.speed=THREE.MathUtils.clamp(u.speed,-12-upgradeStat("reverse"),Math.min(onMud?25:Infinity,speedLimit(carProfile().topSpeed+upgradeStat("engine"))));
 u.heading+=steer*(carProfile().handling+upgradeStat("handling"))*THREE.MathUtils.clamp(Math.abs(u.speed)/18,.12,1)*dt*Math.sign(u.speed||1);
 car.position.x+=Math.sin(u.heading)*u.speed*dt;
 car.position.z+=Math.cos(u.heading)*u.speed*dt;
 applyWind(dt,false);
 resolveFenceCollision(car.position,u);
 const track=nearest(car.position);
 if(track.distance>W*.5-.5)u.speed*=Math.pow(.965,dt*60);
 if(track.distance>W*.5+1.2){u.falling=true;u.rocketFlying=false;u.rocketVelocity=-1.5;car.position.y=track.point.y-.06;}
 else car.position.y=track.point.y-.06;
 if(!u.falling){
  if(u.obstacleCooldown===0){for(const h of hazards){if(car.position.distanceToSquared(h.position)<(h.radius+1.35)*(h.radius+1.35)){u.speed*=Math.max(.25,.48+upgradeStat("armor"));u.obstacleCooldown=.75;break}}}
  if(u.padCooldown===0){for(const p of speedPads){if(car.position.distanceToSquared(p.position)<p.radius*p.radius){u.speed=Math.min(speedLimit(carProfile().topSpeed+upgradeStat("engine")),u.speed+24);u.padCooldown=1.1;break}}}
  if(onMud)u.speed*=Math.pow(.965+upgradeStat("tires"),dt*60);
 }
 car.rotation.y=u.heading;updateAbilityBars(u);
 lastIndex=track.index;$("speed").textContent=Math.round(Math.abs(u.speed)*3.6);
 if(mode==="solo"&&track.index>=N-12&&!done){done=true;rewardRace();recordFinish();$("resultText").textContent="You reached the finish! Time: "+raceClock.toFixed(1)+"s · +50 coins";$("result").hidden=false}
}
function aiDrive(dt){for(const {mesh:c,ai} of remotes.values()){if(!ai)continue;const n=nearest(c.position),target=points[Math.min(N-1,n.index+8)],u=c.userData,desired=Math.atan2(target.x-c.position.x,target.z-c.position.z),diff=Math.atan2(Math.sin(desired-u.heading),Math.cos(desired-u.heading)),profile=CAR_TIERS[(u.tier||1)-1];u.heading+=THREE.MathUtils.clamp(diff,-profile.handling*.8*dt,profile.handling*.8*dt);u.speed=THREE.MathUtils.lerp(u.speed,profile.topSpeed*.42,dt*.8);c.position.x+=Math.sin(u.heading)*u.speed*dt;c.position.z+=Math.cos(u.heading)*u.speed*dt;c.position.y=n.point.y-.06;c.rotation.y=u.heading}}
function follow(dt){if(!car)return;let target=car;if(mode!=="solo"&&roomPhase==="racing"&&car.userData.raceFinished){const targets=Array.from(remotes.values()).filter(r=>!r.ai&&!r.finished&&!r.waiting).map(r=>r.mesh);if(targets.length)target=targets[spectatorIndex%targets.length]}const h=target.userData.heading??target.rotation.y,speed=Math.max(0,target.userData.speed||0),first=cameraPov==="first";let goal,look;if(cameraLock||!cameraOrbitReady){cameraOrbitYaw=h;cameraOrbitPitch=.48;cameraOrbitReady=true}if(first){goal=target.position.clone().add(new THREE.Vector3(0,1.45,0));const viewYaw=cameraLock?h:cameraOrbitYaw,viewPitch=cameraLock?0:cameraOrbitPitch-.48;look=goal.clone().add(new THREE.Vector3(Math.sin(viewYaw)*24,Math.sin(viewPitch)*24,Math.cos(viewYaw)*24));camera.position.copy(goal);}else{const distance=13+(speedPov?Math.min(13,speed*.055):0),height=8+(speedPov?Math.min(3,speed*.012):0),angle=cameraLock?h:cameraOrbitYaw,pitch=cameraLock?.48:cameraOrbitPitch;const horizontal=Math.cos(pitch)*distance,offset=new THREE.Vector3(-Math.sin(angle)*horizontal,Math.sin(pitch)*distance+height-8,-Math.cos(angle)*horizontal);goal=target.position.clone().add(offset);look=target.position.clone().add(new THREE.Vector3(Math.sin(h)*5,1.5,Math.cos(h)*5));if(speedPov)camera.position.lerp(goal,1-Math.pow(.001,dt));else camera.position.copy(goal);}camera.lookAt(look);const desiredFov=first?78:66+(speedPov?Math.min(12,speed*.045):0);if(first||!speedPov)camera.fov=desiredFov;else camera.fov=THREE.MathUtils.lerp(camera.fov,desiredFov,1-Math.pow(.02,dt));camera.updateProjectionMatrix()}
function myState(){return {id:mode==="host"?"host":(localTabId||localPeerId||"player"),tabId:localTabId,name:car?.userData.name||"Racer",x:car?.position.x||0,y:car?.position.y||0,z:car?.position.z||0,h:car?.rotation.y||0,finished:!!car?.userData.raceFinished,finishTime:car?.userData.finishTime||0,waiting:false,tier:car?.userData.tier||1,t:!!car?.userData.rocketFlame?.visible}}
function openLocalTabLink(code){
 if(typeof BroadcastChannel==="undefined")return;
 if(localChannel){localChannel.close();localChannel=null}
 if(localHeartbeat){clearInterval(localHeartbeat);localHeartbeat=null}
 localChannel=new BroadcastChannel("random-rush-local-"+code);
 localChannel.onmessage=({data})=>{
  if(!data||data.from===localTabId)return;
  if(data.kind==="announce"&&mode==="network"&&data.role==="host"){
   if(hostPeerId===data.from&&car)return;
   const alreadyConnected=!!car;
   hostPeerId=data.from;
   // Do not let a later host heartbeat replace the connected/racing status.
   if(!alreadyConnected){
    localChannel.postMessage({kind:"data",from:localTabId,target:data.from,message:{type:"hello",name:car?.userData.name||"Racer",tabId:localTabId}});
    $("net").textContent="Connecting through same-device tab link…";
   }
   if(joinTimer){clearTimeout(joinTimer);joinTimer=null}
   return;
  }
  if(data.kind==="data"&&(!data.target||data.target===localTabId)){receive(data.message,data.from);return}
  if(data.kind==="bye"){
   if(mode==="host"){removeRemote(data.from);broadcast({type:"leave",id:data.from})}
   else if(data.from===hostPeerId){hostPeerId=null;$("net").textContent="Host tab disconnected"}
  }
 };
 if(mode==="host"){
  const announce=()=>localChannel?.postMessage({kind:"announce",role:"host",from:localTabId});
  announce();localHeartbeat=setInterval(announce,900);
 }
}
function sendAction(message,target=null){
 const options=target?{target}:undefined;
 const isLocalTarget=typeof target==="string"&&target.startsWith("tab-");
 if(roomAction&&!isLocalTarget)roomAction.send(message,options).catch(error=>console.warn("[Random Rush P2P] send failed",error));
 if(localChannel)localChannel.postMessage({kind:"data",from:localTabId,target,message});
}
function snapshot(){return {type:"snapshot",host:true,seed,phase:roomPhase,players:[myState(),...Array.from(remotes.entries()).filter(([,r])=>!r.ai).map(([id,r])=>({id,name:r.mesh.userData.name,x:r.mesh.position.x,y:r.mesh.position.y,z:r.mesh.position.z,h:r.mesh.rotation.y,finished:!!r.finished,finishTime:r.finishTime||0,waiting:!!r.waiting,tier:r.mesh.userData.tier||1,t:!!r.mesh.userData.rocketFlame?.visible}))]}}
function syncTier(r,rawTier){const tier=Math.max(1,Math.min(50,Math.floor(Number(rawTier))||1)),u=r.mesh.userData;if(u.tier===tier)return;const old=r.mesh,n=makeCar(u.name,0,tier-1);n.position.copy(old.position);n.rotation.copy(old.rotation);for(const k of ["speed","heading","progress","name","ai"])if(old.userData[k]!==undefined)n.userData[k]=old.userData[k];scene.remove(old);r.mesh=n}
function setRemoteFlame(r,on){const f=r.mesh.userData.rocketFlame;if(!f)return;f.visible=!!on;if(on){const t=performance.now();f.scale.set(.88+Math.sin(t*.035)*.12,.85+Math.sin(t*.05)*.22,.88+Math.sin(t*.035)*.12)}}
function applyStates(list){
 if(!Array.isArray(list))return;
 for(const p of list){
  if(!p||typeof p.id!=="string"||![p.x,p.y,p.z,p.h].every(Number.isFinite)||p.id===localPeerId||p.id===localTabId)continue;
  let r=remotes.get(p.id);
  if(!r){const mesh=makeCar(p.name||"Racer",0x42a5ff,(Math.max(1,Math.min(50,Math.floor(Number(p.tier))||1)))-1);r={mesh,ai:false,finished:false,finishTime:0,waiting:false};remotes.set(p.id,r)}
  syncTier(r,p.tier);setRemoteFlame(r,p.t);
  r.mesh.userData.name=String(p.name||"Racer").slice(0,14);r.mesh.position.set(p.x,p.y,p.z);r.mesh.rotation.y=p.h;r.mesh.userData.heading=p.h;r.finished=!!p.finished;r.finishTime=Number(p.finishTime)||0;r.waiting=!!p.waiting;
  if(p.finished)r.mesh.position.y=lobbyPosition(Array.from(remotes.keys()).indexOf(p.id)+1).y;
 }
}function broadcast(message=null){
 const packet=message||{type:"states",players:snapshot().players,phase:roomPhase};
 sendAction(mode==="host"?{...packet,host:true}:packet);
}
function removeRemote(id){
 const r=remotes.get(id);
 if(r){scene.remove(r.mesh);remotes.delete(id)}
}
async function openRoom(code){
 room=joinRoom({appId:"com.randomrush.p2p-race-cars",identity:"none",maxUsers:8},code);
 roomAction=room.makeAction("rr-game");
 roomAction.onMessage((message,{peerId})=>receive(message,peerId));
 room.onPeerJoin(({peerId})=>{
  if(mode==="host"){
   sendAction(snapshot(),peerId);
   $("net").textContent="Peer discovered · waiting for player";
  }else if(mode==="network"){
   sendAction({type:"hello",name:car?.userData.name||"Racer",tabId:localTabId},peerId);
  }
 },{replay:true});
 room.onPeerLeave(({peerId})=>{
  const clientId=peerToTab.get(peerId)||peerId;peerToTab.delete(peerId);removeRemote(clientId);
  if(mode==="host"){broadcast({type:"leave",id:clientId});$("net").textContent="Player disconnected";updateLobbyStartButton()}
  else if(peerId===hostPeerId){removeRemote("host");hostPeerId=null;$("net").textContent="Host disconnected"}
 }); room.onError(error=>{
  console.error("[Random Rush P2P] Trystero error",error);
  const localLinkReady=mode==="host"?Array.from(remotes.keys()).some(id=>id.startsWith("tab-")):!!(mode==="network"&&hostPeerId?.startsWith("tab-"));
  if(error.code==="relay-failed"&&!localLinkReady)$("net").textContent="Signaling relay unavailable · same-device tabs can still link";
  else if(error.code==="peer-connect-failed"&&!localLinkReady)$("net").textContent="WebRTC link failed · same-device tabs use the local tab link";
  else if(error.code==="room-full")$("net").textContent="Room is full";
  else $("net").textContent="P2P error · "+(error.code||"unknown");
 });
 const self=await room.getSelf();
 localPeerId=self.peerId;
 openLocalTabLink(code);
 return self;
}
function receive(message,from){
 if(!message||typeof message!=="object")return;
 const incomingTabId=message.tabId||message.state?.tabId;if(incomingTabId&&from!==incomingTabId)peerToTab.set(from,incomingTabId);const clientId=incomingTabId||peerToTab.get(from)||from;
 if(mode==="host"){
  if(message.type==="hello"){
   let r=remotes.get(clientId);
   if(!r){r={mesh:makeCar(message.name||"Racer",0x42a5ff),ai:false,finished:false,finishTime:0,waiting:roomPhase==="racing"};remotes.set(clientId,r)}
   r.mesh.userData.name=String(message.name||"Racer").slice(0,14);
   moveToLobby(r.mesh,Array.from(remotes.keys()).indexOf(clientId)+1);
   $("net").textContent="Player connected";updateLobbyStartButton();
   sendAction(snapshot(),from);broadcast();return;
  }
  if(message.type==="player"&&message.state){
   const st=message.state;if(![st.x,st.y,st.z,st.h].every(Number.isFinite))return;
   let r=remotes.get(clientId);
   if(!r){r={mesh:makeCar(st.name||"Racer",0x42a5ff),ai:false,finished:false,finishTime:0,waiting:roomPhase==="racing"};remotes.set(clientId,r);updateLobbyStartButton()}
   syncTier(r,st.tier);setRemoteFlame(r,st.t);
   r.mesh.userData.name=String(st.name||r.mesh.userData.name||"Racer").slice(0,14);
   r.mesh.position.set(st.x,st.y,st.z);r.mesh.rotation.y=st.h;r.mesh.userData.heading=st.h;
   if(roomPhase!=="racing"||r.waiting||r.finished)clampLobbyPosition(r.mesh.position);
   return;
  }
  if(message.type==="chat"){
   const msgId=message.msgId||(clientId+":"+message.text);if(seenChats.has(msgId))return;seenChats.add(msgId);if(seenChats.size>500)seenChats.delete(seenChats.values().next().value);
   const packet={type:"chat",msgId,name:String(message.name||"Racer").slice(0,14),text:String(message.text||"").slice(0,180),sender:clientId};
   addChatMessage(packet);broadcast(packet);return;
  }
  return;
 }
 if(mode!=="network"||message.host!==true)return;
 hostPeerId=from;
 if(joinTimer){clearTimeout(joinTimer);joinTimer=null}
 if(message.type==="snapshot"){
  if(car&&roomPhase==="racing"&&message.phase==="racing"){applyStates(message.players||[]);return}
  if(!car)setup(Number.isFinite(message.seed)?message.seed:Math.floor(Math.random()*0xffffffff),true);
  seed=message.seed>>>0;roomPhase=message.phase==="racing"?"lobby":(message.phase||"lobby");lobbyWorld=ensureLobby();moveToLobby(car,0);
  $("hostStart").hidden=true;$("lobbyPanel").hidden=false;$("roomCode").hidden=false;$("roomCode").textContent="CONNECTED TO ROOM "+$("code").value.trim().toUpperCase();$("net").textContent="Connected · syncing race";
  applyStates(message.players||[]);return;
 }
 if(message.type==="states"){applyStates(message.players||[]);if(message.phase&&(message.phase!=="racing"||roomPhase==="racing"))roomPhase=message.phase;return}
 if(message.type==="race-start"){
  makeTrack(message.seed);lobbyWorld=ensureLobby();seed=message.seed;roomPhase="racing";windEnabled=!!message.wind;raceClock=0;windClock=0;windHudClock=0;updateWindIndicator();multiplayerFinished=false;multiplayerFinal=[];car.userData.raceFinished=false;car.userData.finishTime=0;place(car,Number.isFinite(message.lanes?.[localPeerId]??message.lanes?.[localTabId])?(message.lanes[localPeerId]??message.lanes[localTabId]):-2);resetAbilities(car);
  $("lobbyFinal").hidden=true;$("lobbyPanel").hidden=true;$("raceBoard").hidden=false;$("net").textContent="Race in progress";return;
 }
 if(message.type==="race"){acceptRaceUpdate(message);return}
 if(message.type==="chat"){
  if(message.msgId){if(seenChats.has(message.msgId))return;seenChats.add(message.msgId);if(seenChats.size>500)seenChats.delete(seenChats.values().next().value)}
  if(message.sender!==localPeerId&&message.sender!==localTabId)addChatMessage({name:String(message.name||"Racer").slice(0,14),text:String(message.text||"").slice(0,180)});
  return;
 }
 if(message.type==="prize"&&(message.target===localPeerId||message.target===localTabId)){
  garage.coins+=Number(message.amount)||0;saveGarage();renderGarage();$("lobbyStatus").textContent="You placed "+message.place+(message.place===1?"st":message.place===2?"nd":"rd")+" · +"+message.amount+" coins";return;
 }
 if(message.type==="leave"){removeRemote(message.id);return}
}
function sendToHost(){if(hostPeerId&&car)sendAction({type:"player",state:myState()},hostPeerId)}
function updateMultiplayerRace(){if(mode==="host"&&roomPhase==="racing"){
 const racers=[{id:"host",name:car.userData.name,position:car.position,finished:!!car.userData.raceFinished,finishTime:car.userData.finishTime||0}];
 for(const [id,r] of remotes){if(r.ai||r.waiting)continue;racers.push({id,name:r.mesh.userData.name,position:r.mesh.position,finished:!!r.finished,finishTime:r.finishTime||0,ref:r});}
 const rows=racers.map(r=>{const progress=r.finished?N-1:nearest(r.position).index;if(!r.finished&&progress>=N-12){r.finished=true;r.finishTime=raceClock;if(r.id==="host"){car.userData.raceFinished=true;car.userData.finishTime=raceClock;moveToLobby(car,0)}else if(r.ref){r.ref.finished=true;r.ref.finishTime=raceClock;moveToLobby(r.ref.mesh,Array.from(remotes.keys()).indexOf(r.id)+1)}}return {id:r.id,name:r.name,progress,finished:r.finished,time:r.finishTime||0}});
 rows.sort((a,b)=>a.finished&&b.finished?a.time-b.time:a.finished?-1:b.finished?1:b.progress-a.progress);
 const allFinished=rows.length>0&&rows.every(r=>r.finished);if(allFinished&&!multiplayerFinished){showMultiplayerResults(rows);awardMultiplayerPrizes(rows)}
 if(netClock>.05)broadcast({type:"race",rows,complete:multiplayerFinished});
 showRaceBoard(rows);
}}
function acceptRaceUpdate(msg){if(!Array.isArray(msg.rows))return;const idx=msg.rows.findIndex(r=>r.id===localPeerId||r.id===localTabId);const mine=idx>=0?msg.rows[idx]:null;if(mine&&mine.finished&&car&&!car.userData.raceFinished){car.userData.raceFinished=true;car.userData.finishTime=Number(mine.time)||0;moveToLobby(car,0)}showRaceBoard(msg.rows);if(msg.complete&&!multiplayerFinished)showMultiplayerResults(msg.rows)}
function startMultiplayerRace(){
 const playerCount=1+Array.from(remotes.values()).filter(r=>!r.ai).length;
 if(mode!=="host"||!["lobby","finished"].includes(roomPhase))return;
 if(playerCount<2){$("lobbyStatus").textContent="At least 2 cars are required to start";$("hostStart").disabled=true;$("hostStart").textContent="Need 2 cars";return;}
 multiplayerPrizesPaid=false;const nextSeed=Math.floor(Math.random()*0xffffffff);makeTrack(nextSeed);ensureLobby();seed=nextSeed;raceClock=0;windClock=0;windHudClock=0;multiplayerFinished=false;multiplayerFinal=[];$("lobbyFinal").hidden=true;$("raceBoard").hidden=false;car.userData.raceFinished=false;car.userData.finishTime=0;place(car,-2);resetAbilities(car);const lanes={};
 for(const [i,[id,r]] of Array.from(remotes.entries()).filter(([,r])=>!r.ai).entries()){const lane=Math.min(14,(i+1)*2);r.finished=false;r.finishTime=0;r.waiting=false;lanes[id]=lane;place(r.mesh,lane)}
 roomPhase="racing";$("lobbyPanel").hidden=true;broadcast({type:"race-start",seed:nextSeed,lanes,wind:windEnabled});broadcast();
}
function updateLobbyStartButton(){if(mode!=="host")return;const count=1+Array.from(remotes.values()).filter(r=>!r.ai).length,button=$("hostStart");if(button){button.disabled=count<2;button.textContent=count<2?"Need 2 cars":(roomPhase==="finished"?"Start next race":"Start race")}if(count<2)$("lobbyStatus").textContent="Waiting for another racer · "+count+"/2 cars"}
function addChatMessage(msg){if(!msg||typeof msg.text!=="string")return;const row=document.createElement("div");row.className="chat-line";row.innerHTML="<b>"+escapeText(msg.name||"Racer")+"</b> "+escapeText(msg.text.slice(0,180));$("chatMessages").appendChild(row);while($("chatMessages").children.length>40)$("chatMessages").firstChild.remove();$("chatMessages").scrollTop=$("chatMessages").scrollHeight}
function sendChat(){
 const textValue=$("chatInput").value.trim().slice(0,180);if(!textValue||!["host","network"].includes(mode))return;
 const packet={type:"chat",msgId:(localTabId||localPeerId||"player")+":"+Date.now()+":"+Math.random().toString(36).slice(2),tabId:localTabId,name:car?.userData.name||"Racer",text:textValue};$("chatInput").value="";seenChats.add(packet.msgId);addChatMessage(packet);
 if(mode==="host")broadcast(packet);else if(hostPeerId)sendAction(packet,hostPeerId);
}
async function leaveSession(){
 if(localChannel){try{localChannel.postMessage({kind:"bye",from:localTabId})}catch{}localChannel.close();localChannel=null}
 if(localHeartbeat){clearInterval(localHeartbeat);localHeartbeat=null}
 if(room){try{await room.leave()}catch(error){console.warn("[Random Rush P2P] room cleanup failed",error)}}
 room=null;roomAction=null;peerToTab.clear();seenChats.clear();localPeerId=null;hostPeerId=null;if(joinTimer){clearTimeout(joinTimer);joinTimer=null}
 for(const r of remotes.values())scene.remove(r.mesh);remotes.clear();
 if(car){scene.remove(car);car=null}if(trackGroup){scene.remove(trackGroup);trackGroup=null}if(lobbyWorld){scene.remove(lobbyWorld);lobbyWorld=null}if(sandboxWorld){scene.remove(sandboxWorld);sandboxWorld=null}sandboxTuning=null;$("sandboxPanel").hidden=true;floor.visible=true
 showTouchControls(false);mode="menu";roomPhase="lobby";multiplayerFinished=false;$("menu").hidden=false;$("result").hidden=true;$("lobbyPanel").hidden=true;$("raceBoard").hidden=true;$("leaveSession").hidden=true;$("chatPanel").hidden=true;$("share").hidden=true;$("roomCode").hidden=true;$("net").textContent="Offline";$("speed").textContent="0";$("chatMessages").innerHTML="";
}
function awardMultiplayerPrizes(rows){
 if(mode!=="host"||multiplayerPrizesPaid)return;
 multiplayerPrizesPaid=true;const prizes=[150,100,50];
 rows.slice(0,3).forEach((r,i)=>{const amount=prizes[i];if(r.id==="host")garage.coins+=amount;else sendAction({type:"prize",host:true,amount,place:i+1,target:r.id},r.id)});
 saveGarage();renderGarage();$("lobbyStatus").textContent="Rewards paid · 1st +150 · 2nd +100 · 3rd +50 coins";
}
function makeRoomCode(){const consonants="BCDFGHJKLMNPRSTVWZ",vowels="AEUY";let code="";for(let i=0;i<3;i++){code+=consonants[Math.floor(Math.random()*consonants.length)];code+=vowels[Math.floor(Math.random()*vowels.length)];}return code;}
async function hostGame(){
 windEnabled=multiplayerWindChoice;windClock=0;windHudClock=0;updateWindIndicator();
 showTouchControls(true);
 const requestedId=$("hostId").value.trim().toUpperCase();
 if(requestedId&&!/^[A-Z0-9_-]{3,24}$/.test(requestedId)){$("net").textContent="Room ID must be 3–24 letters, numbers, _ or -";return}
 if(room)await leaveSession();
 mode="host";setup(Math.floor(Math.random()*0xffffffff),true);mode="host";roomPhase="lobby";lobbyWorld=ensureLobby();moveToLobby(car,0);
 $("lobbyPanel").hidden=false;$("hostStart").hidden=false;$("hostStart").disabled=false;$("hostStart").textContent="Start race";$("lobbyStatus").textContent="Waiting for another racer · 1/2 cars";$("hostStart").disabled=true;$("hostStart").textContent="Need 2 cars";
 $("share").hidden=true;$("roomCode").hidden=true;$("net").textContent="Starting room…";
 const code=requestedId||makeRoomCode();
 try{await openRoom(code)}catch(error){$("net").textContent="Could not start Trystero room";console.error("[Random Rush P2P] room creation failed",error);return}
 $("share").hidden=false;$("share").textContent="Room code · tell your friends: "+code;$("roomCode").hidden=false;$("roomCode").textContent="ROOM CODE · SHARE WITH FRIENDS "+code;$("net").textContent=Object.keys(room.getPeers()).length?"Player connected":"Hosting · room "+code;
}
async function joinGame(){
 showTouchControls(true);
 const code=$("code").value.trim().toUpperCase();
 if(!code){$("net").textContent="Enter a host code";return}
 if(!/^[A-Z0-9_-]{3,24}$/.test(code)){$("net").textContent="Invalid room ID";return}
 if(room)await leaveSession();
 mode="network";hostPeerId=null;localPeerId=null;remotes.clear();$("net").textContent="Searching for room…";
 try{await openRoom(code)}catch(error){$("net").textContent="Could not join Trystero room";console.error("[Random Rush P2P] room join failed",error);return}
 if(hostPeerId)$("net").textContent="Connected · syncing race";
 else $("net").textContent="Room found · establishing peer connection…";
 if(!hostPeerId)joinTimer=setTimeout(async()=>{
  if(mode==="network"&&!hostPeerId){
   $("net").textContent="No host response · check the room code and try again";
   if(room){try{await room.leave()}catch{}}
   room=null;roomAction=null;localPeerId=null;mode="menu";
  }
 },45000);
}
function setMenuTab(tab){
 ["sbSpeed","sbAccel","sbHandling","sbDash","sbFuel","sbGlide","sbReverse","sbBrake","sbDashPower","sbRocketThrust","sbGravity","sbGlideGravity","sbRocketBurn"].forEach(id=>$(id).addEventListener("input",()=>readSandboxTuning(id)));
$("sandboxResetStats").onclick=()=>setSandboxTuning(SANDBOX_DEFAULTS());
document.querySelectorAll("[data-menu-tab]").forEach(button=>button.classList.toggle("active",button.dataset.menuTab===tab));
 document.querySelectorAll(".menu-tab-content").forEach(panel=>{const active=panel.id==="menuTab"+tab[0].toUpperCase()+tab.slice(1);panel.hidden=!active;panel.classList.toggle("active",active)});
}
renderLeaderboard();renderGarage();
 let cameraLastX=0,cameraLastY=0;window.addEventListener("pointerdown",e=>{if(e.pointerType!=="mouse"||e.button!==0||cameraLock||!car||!["solo","network","host","sandbox"].includes(mode))return;if(e.target?.closest?.("button,input,select,textarea,a,.panel,.lobby-panel,.chat-panel,#sandboxPanel,#speedControl"))return;cameraDragging=true;cameraLastX=e.clientX;cameraLastY=e.clientY;});window.addEventListener("pointermove",e=>{if(!cameraDragging)return;const dx=e.clientX-cameraLastX,dy=e.clientY-cameraLastY;cameraLastX=e.clientX;cameraLastY=e.clientY;cameraOrbitYaw-=dx*.006;cameraOrbitPitch=THREE.MathUtils.clamp(cameraOrbitPitch+dy*.004,-.15,1.25);});window.addEventListener("pointerup",()=>{cameraDragging=false;});window.addEventListener("pointercancel",()=>{cameraDragging=false;});window.addEventListener("blur",()=>{cameraDragging=false;});const autoSteerToggle=$("autoSteering");if(autoSteerToggle){autoSteerToggle.checked=autoSteering;autoSteerToggle.addEventListener("change",()=>{autoSteering=autoSteerToggle.checked;try{localStorage.setItem(AUTO_STEER_KEY,String(autoSteering))}catch{}})}const povSelect=$("cameraPov"),speedPovToggle=$("speedPov"),cameraLockToggle=$("cameraLock");if(povSelect){povSelect.value=cameraPov;povSelect.addEventListener("change",()=>{cameraPov=povSelect.value==="first"?"first":"third";try{localStorage.setItem(CAMERA_POV_KEY,cameraPov)}catch{}})}if(speedPovToggle){speedPovToggle.checked=speedPov;speedPovToggle.addEventListener("change",()=>{speedPov=speedPovToggle.checked;try{localStorage.setItem(SPEED_POV_KEY,String(speedPov))}catch{}})}if(cameraLockToggle){cameraLockToggle.checked=cameraLock;cameraLockToggle.addEventListener("change",()=>{cameraLock=cameraLockToggle.checked;if(!cameraLock&&car){cameraOrbitYaw=car.userData.heading??car.rotation.y;cameraOrbitPitch=.48;cameraOrbitReady=true}try{localStorage.setItem(CAMERA_LOCK_KEY,String(cameraLock))}catch{}})}
let last=performance.now();function frame(now){requestAnimationFrame(frame);const dt=Math.min((now-last)/1000,.04);last=now;if(car&&["solo","network","host","sandbox"].includes(mode)){if(mode==="solo"||mode==="sandbox"||roomPhase==="racing")raceClock+=dt;if(windEnabled){windClock+=dt;windHudClock+=dt;if(windHudClock>=.2){updateWindIndicator();windHudClock=0;}}drive(dt);if(car.position.y>ROCKET_ALTITUDE_LIMIT){car.position.y=ROCKET_ALTITUDE_LIMIT;car.userData.rocketVelocity=Math.min(0,car.userData.rocketVelocity||0);car.userData.rocketFlying=false;if(car.userData.rocketFlame)car.userData.rocketFlame.visible=false;}if(mode==="solo"){aiDrive(dt);resolveCarCollisions()}if(mode==="network"){netClock+=dt;if(netClock>.05){sendToHost();netClock=0}}if(mode==="host"){netClock+=dt;if(netClock>.05){updateMultiplayerRace();resolveCarCollisions();broadcast();netClock=0}}follow(dt)}updateSmoke(dt);renderer.render(scene,camera)}requestAnimationFrame(frame);
document.querySelectorAll("[data-menu-tab]").forEach(button=>button.addEventListener("click",()=>setMenuTab(button.dataset.menuTab)));setMenuTab("race");
const soloChoices=$("soloModeChoices"),multiChoices=$("multiplayerModeChoices"),multiConnection=$("multiplayerConnection");
function showModePicker(which){soloChoices.hidden=which!=="solo";multiChoices.hidden=which!=="multi";multiConnection.hidden=true;$("solo").hidden=which!=="";$("multiplayer").hidden=which!=="";$("sandbox").hidden=which!=="";}
$("solo").onclick=()=>showModePicker("solo");$("multiplayer").onclick=()=>showModePicker("multi");$("soloNormal").onclick=()=>startSolo(false);$("soloWind").onclick=()=>startSolo(true);$("soloBack").onclick=()=>showModePicker("");
$("multiNormal").onclick=()=>{multiplayerWindChoice=false;multiConnection.hidden=false;};$("multiWind").onclick=()=>{multiplayerWindChoice=true;multiConnection.hidden=false;};$("multiBack").onclick=()=>showModePicker("");
$("sandbox").onclick=startSandbox;$("host").onclick=hostGame;$("join").onclick=joinGame;$("again").onclick=()=>{if(mode==="host")startMultiplayerRace();else startSolo(windEnabled)};$("hostStart").onclick=startMultiplayerRace;$("spectateNext").onclick=()=>{spectatorIndex++};$("chatSend").onclick=sendChat;$("chatInput").addEventListener("keydown",e=>{if(e.key==="Enter"){e.preventDefault();sendChat()}});$("leaveSession").onclick=leaveSession;
const speedLimitInput=$("speedLimit");
const speedLimitValue=$("speedLimitValue");
if(speedLimitInput){speedLimitInput.addEventListener("input",()=>{speedLimitPercent=Number(speedLimitInput.value);if(speedLimitValue)speedLimitValue.textContent=speedLimitPercent+"%";if(car){const base=mode==="sandbox"?(sandboxTuning?.speed??carProfile().topSpeed+upgradeStat("engine")):carProfile().topSpeed+upgradeStat("engine");car.userData.speed=Math.min(car.userData.speed,speedLimit(base));}});}