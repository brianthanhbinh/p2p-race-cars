import { chromium } from "playwright";
import http from "node:http";
import fs from "node:fs";
import path from "node:path";

const role=process.env.P2P_ROLE;
const room=process.env.P2P_ROOM_CODE;
if(!["host","join"].includes(role)||!room)throw new Error("Set P2P_ROLE=host|join and P2P_ROOM_CODE");
const root=process.cwd();
const mime={".html":"text/html",".js":"text/javascript",".css":"text/css",".json":"application/json"};
const server=http.createServer((req,res)=>{
 const pathname=decodeURIComponent(new URL(req.url,"http://127.0.0.1").pathname);
 const file=path.resolve(root,"."+ (pathname==="/"?"/index.html":pathname));
 if(!file.startsWith(root+path.sep)){res.writeHead(403);res.end();return;}
 fs.readFile(file,(err,data)=>{if(err){res.writeHead(404);res.end("Not found");return;}res.writeHead(200,{"content-type":mime[path.extname(file)]||"application/octet-stream"});res.end(data);});
});
let browser;
const diagnostics=[];
try{
 await new Promise(resolve=>server.listen(4173,"127.0.0.1",resolve));
 browser=await chromium.launch({headless:true,args:["--no-sandbox"]});
 const page=await browser.newPage();
 page.on("pageerror",e=>diagnostics.push("pageerror: "+e.message));
 page.on("console",m=>{if(m.type()==="error")diagnostics.push("console: "+m.text())});
 page.on("requestfailed",r=>diagnostics.push("request failed: "+r.url()+" · "+(r.failure()?.errorText||"unknown")));
 await page.goto("http://127.0.0.1:4173",{waitUntil:"domcontentloaded"});
 await page.waitForFunction(()=>typeof window.Peer==="function"&&document.querySelector("#host")?.onclick!==null,null,{timeout:30000});
 if(role==="host"){
  await page.locator("#hostId").fill(room);
  await page.locator("#host").click();
  await page.waitForFunction(code=>document.querySelector("#net").textContent.includes("Hosting · room "+code),room,{timeout:45000});
  console.log("HOST READY: "+room);
  await page.waitForFunction(()=>document.querySelector("#net").textContent.includes("Player connected"),null,{timeout:120000});
  console.log("PASS: independent join runner connected to host.");
 }else{
  await page.locator("#code").fill(room);
  await page.locator("#join").click();
  await page.waitForFunction(()=>document.querySelector("#net").textContent.includes("Connected · joining lobby")||
   document.querySelector("#net").textContent.startsWith("PeerJS error:")||
   document.querySelector("#net").textContent.startsWith("Room connection failed:")||
   document.querySelector("#net").textContent.startsWith("Timed out"),null,{timeout:90000});
  const status=await page.locator("#net").textContent();
  if(!status.includes("Connected · joining lobby"))throw new Error("Join failed: "+status);
  console.log("PASS: independent join runner connected. "+status);
 }
}catch(error){
 console.error("FAIL: independent-device P2P test ("+role+")",error);
 if(diagnostics.length)console.error("Browser diagnostics:",diagnostics.join("\n"));
 process.exitCode=1;
}finally{
 if(browser)await browser.close();
 await new Promise(resolve=>server.close(resolve));
}
