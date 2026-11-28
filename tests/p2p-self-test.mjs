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
const diagnostics=[];
try{
  await new Promise(resolve=>server.listen(4173,"127.0.0.1",resolve));
  browser=await chromium.launch({headless:true,args:["--no-sandbox"]});
  const hostContext=await browser.newContext();
  const joinContext=await browser.newContext();
  const host=await hostContext.newPage();
  const join=await joinContext.newPage();
  for(const [label,page] of [["host",host],["join",join]]){
    page.on("pageerror",error=>diagnostics.push(label+" pageerror: "+error.message));
    page.on("console",message=>{if(message.type()==="error")diagnostics.push(label+" console: "+message.text())});
    page.on("requestfailed",request=>diagnostics.push(label+" request failed: "+request.url()+" · "+(request.failure()?.errorText||"unknown")));
  }

  await Promise.all([
    host.goto("http://127.0.0.1:4173",{waitUntil:"domcontentloaded"}),
    join.goto("http://127.0.0.1:4173",{waitUntil:"domcontentloaded"})
  ]);
  await Promise.all([host,join].map(page=>page.waitForFunction(
    ()=>typeof window.Peer==="function" && document.querySelector("#host")?.onclick!==null,
    null,{timeout:30000}
  )));

  const room=("rrci"+Date.now().toString(36)).toUpperCase();
  await host.locator("#hostId").fill(room);
  await host.locator("#host").click();
  try{
    await host.waitForFunction(
      code=>document.querySelector("#net").textContent.includes("Hosting · room "+code) ||
        document.querySelector("#net").textContent.startsWith("P2P error:") ||
        document.querySelector("#net").textContent.startsWith("PeerJS error:"),
      room,{timeout:30000}
    );
  }catch{
    const state=await host.locator("#net").textContent();
    throw new Error("Host did not become ready. Status: "+state+
      "; PeerJS: "+await host.evaluate(()=>typeof window.Peer)+
      "; diagnostics: "+diagnostics.join(" | "));
  }
  const hostStatus=await host.locator("#net").textContent();
  if(!hostStatus.includes("Hosting · room "+room))
    throw new Error("Host failed: "+hostStatus+"; "+diagnostics.join(" | "));

  await join.locator("#code").fill(room);
  await join.locator("#join").click();
  try{
    await join.waitForFunction(
      ()=>document.querySelector("#net").textContent.includes("Connected · joining lobby") ||
        document.querySelector("#net").textContent.startsWith("PeerJS error:") ||
        document.querySelector("#net").textContent.startsWith("Room connection failed:") ||
        document.querySelector("#net").textContent.startsWith("Timed out"),
      null,{timeout:50000}
    );
  }catch{
    throw new Error("Join did not finish. Status: "+await join.locator("#net").textContent()+
      "; diagnostics: "+diagnostics.join(" | "));
  }
  const joinStatus=await join.locator("#net").textContent();
  if(!joinStatus.includes("Connected · joining lobby"))
    throw new Error("Join failed: "+joinStatus+"; "+diagnostics.join(" | "));
  await host.waitForFunction(
    ()=>document.querySelector("#net").textContent.includes("Player connected"),
    null,{timeout:15000}
  );

  console.log("PASS: host created a room, joiner connected, and host accepted the player.");
  await hostContext.close();
  await joinContext.close();
}catch(error){
  console.error("FAIL: P2P host/join self-test",error);
  if(diagnostics.length)console.error("Browser diagnostics:",diagnostics.join("\n"));
  process.exitCode=1;
}finally{
  if(browser) await browser.close();
  await new Promise(resolve=>server.close(resolve));
}
