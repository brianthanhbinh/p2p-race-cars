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
let browser;
const diagnostics=[];
try{
 await new Promise(resolve=>server.listen(4173,"127.0.0.1",resolve));
 browser=await chromium.launch({headless:true,args:["--no-sandbox"]});
 const hostContext=await browser.newContext();
 const joinContext=await browser.newContext();
 const host=await hostContext.newPage();
 const join=await joinContext.newPage();
 for(const [label,page] of [["host",host],["join",join]]){
  page.on("pageerror",e=>diagnostics.push(label+" pageerror: "+e.message));
  page.on("console",m=>{if(m.type()==="error")diagnostics.push(label+" console: "+m.text())});
  page.on("requestfailed",r=>diagnostics.push(label+" request failed: "+r.url()+" · "+(r.failure()?.errorText||"unknown")));
  await page.goto("http://127.0.0.1:4173",{waitUntil:"domcontentloaded"});
  await page.waitForFunction(()=>typeof window.Peer==="function",null,{timeout:30000});
 }
 const room="RR-CI-"+Date.now().toString(36).toUpperCase();
 await host.locator("#hostId").fill(room);
 await host.locator("#host").click();
 await host.waitForFunction(code=>document.querySelector("#net").textContent.includes("Hosting · room "+code),room,{timeout:45000});
 console.log("HOST READY: "+room);
 await join.locator("#code").fill(room);
 await join.locator("#join").click();
 await join.waitForFunction(()=>document.querySelector("#net").textContent.includes("Connected · syncing race"),null,{timeout:90000});
 await host.waitForFunction(()=>document.querySelector("#net").textContent.includes("Player connected"),null,{timeout:30000});
 console.log("PASS: two independent browser contexts connected through PeerJS.");
 console.log("HOST: "+await host.locator("#net").textContent()+" | JOIN: "+await join.locator("#net").textContent());
}catch(error){
 console.error("FAIL: two-browser P2P integration test",error);
 if(diagnostics.length)console.error("Browser diagnostics:",diagnostics.join("\n"));
 process.exitCode=1;
}finally{
 if(browser)await browser.close();
 await new Promise(resolve=>server.close(resolve));
}
