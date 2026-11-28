import { chromium } from "playwright";
import http from "node:http";
import fs from "node:fs";
import path from "node:path";

const root = process.cwd();
const mime = {".html":"text/html",".js":"text/javascript",".css":"text/css",".json":"application/json"};
const server = http.createServer((req,res)=>{
  const pathname = decodeURIComponent(new URL(req.url,"http://127.0.0.1").pathname);
  const relative = pathname === "/" ? "/index.html" : pathname;
  const file = path.resolve(root,"."+relative);
  if(!file.startsWith(root+path.sep)){res.writeHead(403);res.end();return;}
  fs.readFile(file,(err,data)=>{
    if(err){res.writeHead(404);res.end("Not found");return;}
    res.writeHead(200,{"content-type":mime[path.extname(file)]||"application/octet-stream"});
    res.end(data);
  });
});

let browser;
try{
  await new Promise(resolve=>server.listen(4173,"127.0.0.1",resolve));
  browser=await chromium.launch({headless:true,args:["--no-sandbox"]});
  const hostContext=await browser.newContext();
  const joinContext=await browser.newContext();
  const host=await hostContext.newPage();
  const join=await joinContext.newPage();

  await Promise.all([
    host.goto("http://127.0.0.1:4173"),
    join.goto("http://127.0.0.1:4173")
  ]);

  const room="rrci-"+Date.now().toString(36);
  await host.locator("#hostId").fill(room);
  await host.locator("#host").click();
  await host.waitForFunction(
    code=>document.querySelector("#net").textContent.includes("Hosting · room "+code),
    room,{timeout:25000}
  );

  await join.locator("#code").fill(room);
  await join.locator("#join").click();
  await join.waitForFunction(
    ()=>document.querySelector("#net").textContent.includes("Connected · joining lobby"),
    null,{timeout:45000}
  );
  await host.waitForFunction(
    ()=>document.querySelector("#net").textContent.includes("Player connected"),
    null,{timeout:15000}
  );

  console.log("PASS: host created a room, joiner connected, and host accepted the player.");
  await hostContext.close();
  await joinContext.close();
}catch(error){
  console.error("FAIL: P2P host/join self-test",error);
  process.exitCode=1;
}finally{
  if(browser) await browser.close();
  await new Promise(resolve=>server.close(resolve));
}
