import { chromium } from "playwright";
import http from "node:http";
import fs from "node:fs";
import path from "node:path";

const root=process.cwd();
const mime={".html":"text/html",".js":"text/javascript",".css":"text/css",".json":"application/json"};
const server=http.createServer((req,res)=>{
 const pathname=decodeURIComponent(new URL(req.url,"http://127.0.0.1").pathname);
 const file=path.resolve(root,"."+ (pathname==="/"?"/index.html":pathname));
 if(!file.startsWith(root+path.sep)){res.writeHead(403);res.end();return;}
 fs.readFile(file,(err,data)=>{if(err){res.writeHead(404);res.end("Not found");return;}res.writeHead(200,{"content-type":mime[path.extname(file)]||"application/octet-stream"});res.end(data);});
});
let browser,hostPage,joinPage;
const diagnostics=[];
// Public Nostr/Trystero relays are third-party and flaky (504s, handshake failures). Their connection errors are not game bugs.
const isRelayNoise=t=>/WebSocket connection to .wss?:\/\/.+. failed/i.test(t)||/Failed to load resource.*(502|503|504)/i.test(t);
try{
 await new Promise(resolve=>server.listen(4173,"127.0.0.1",resolve));
 browser=await chromium.launch({headless:true,args:["--no-sandbox"]});
 // Both tabs deliberately share one browser profile/device. identity:"none"
 // in the game gives each tab a distinct Trystero user identity.
 const sameDeviceContext=await browser.newContext();
 const host=await sameDeviceContext.newPage();
 const join=await sameDeviceContext.newPage();
 hostPage=host;joinPage=join;
 for(const [label,page] of [["host",host],["join",join]]){
  page.on("pageerror",e=>diagnostics.push(label+" pageerror: "+e.message));
  page.on("console",m=>{if(m.type()==="error"&&!isRelayNoise(m.text()))diagnostics.push(label+" console: "+m.text())});
  page.on("requestfailed",r=>{if(!/^wss?:/i.test(r.url()))diagnostics.push(label+" request failed: "+r.url()+" · "+(r.failure()?.errorText||"unknown"))});
  await page.goto("http://127.0.0.1:4173",{waitUntil:"domcontentloaded"});
  await page.waitForFunction(()=>typeof document.querySelector("#host")?.onclick==="function",{},{timeout:30000});
 }
 const room="RR-CI-"+Date.now().toString(36).toUpperCase();
 await host.locator("#multiplayer").click();
 await host.locator("#multiNormal").click();
 await host.locator("#hostId").fill(room);
 await host.locator("#host").click();
 if(!await host.locator("#hostStart").isDisabled())throw new Error("Host must not start with only one car.");
 await host.waitForFunction(code=>document.querySelector("#net").textContent.includes("Hosting · room "+code)||document.querySelector("#net").textContent.includes("Player connected"),room,{timeout:45000});
 console.log("HOST READY: "+room);
 await join.locator("#multiplayer").click();
 await join.locator("#multiNormal").click();
 await join.locator("#code").fill(room);
 await join.locator("#join").click();
 await join.waitForFunction(()=>document.querySelector("#net").textContent.includes("Connected · syncing race"),null,{timeout:90000});
 await host.waitForFunction(()=>document.querySelector("#net").textContent.includes("Player connected"),null,{timeout:30000});
 await host.waitForFunction(()=>!document.querySelector("#hostStart").disabled,null,{timeout:10000});
 console.log("PASS: two tabs joined and the host can start with two cars.");
 await host.locator("#hostStart").click();
 await join.waitForFunction(()=>document.querySelector("#net").textContent.includes("Race in progress"),null,{timeout:30000});
 await host.waitForFunction(()=>document.querySelectorAll("#raceBoardRows li").length>=2,null,{timeout:30000});
 await host.waitForTimeout(1200);
 const racerCount=await host.locator("#raceBoardRows li").count();
 if(racerCount!==2)throw new Error("Expected 2 racers (host + one joining tab), found "+racerCount);
 console.log("PASS: exactly two racers are listed.");
 await host.locator("#chatInput").fill("dedupe-check");
 await host.locator("#chatSend").click();
 await join.waitForFunction(()=>document.querySelector("#chatMessages")?.textContent.includes("dedupe-check"),null,{timeout:15000});
 await join.waitForTimeout(1200);
 const chatCount=await join.locator("#chatMessages .chat-line").count();
 if(chatCount!==1)throw new Error("Expected one copy of chat message, found "+chatCount);
 console.log("PASS: duplicate chat delivery is suppressed.");
 console.log("PASS: host race-start message reached the joining browser.");
 if(diagnostics.length)throw new Error("Browser diagnostics: "+diagnostics.join("\n"));
}catch(error){
 let state="";
 try{state="host #net="+await hostPage.locator("#net").textContent({timeout:2000})+" | join #net="+await joinPage.locator("#net").textContent({timeout:2000})}catch(e){state="(could not read #net: "+e.message+")"}
 const esc=t=>String(t).replace(/%/g,"%25").replace(/\r/g,"%0D").replace(/\n/g,"%0A");
 console.log("::error title=P2P test failure detail::"+esc(String(error.message).split("\n").slice(0,3).join("\n")+"\n"+String(error.stack).split("\n").filter(l=>l.includes("p2p-self-test")).slice(0,2).join("\n")+"\n"+state+"\ndiagnostics: "+diagnostics.join(" || ").slice(0,1500)));
 console.error("FAIL: Trystero two-browser integration test",error);
 if(diagnostics.length)console.error("Browser diagnostics:",diagnostics.join("\n"));
 process.exitCode=1;
}finally{
 if(browser)await browser.close();
 await new Promise(resolve=>server.close(resolve));
}
