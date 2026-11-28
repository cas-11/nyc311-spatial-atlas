/* Run from the repository root with Node 22+ and a local Chromium browser. */
const {spawn}=require("node:child_process");
const fs=require("node:fs"),os=require("node:os"),path=require("node:path");
const assert=require("node:assert/strict");
const {createInterface}=require("node:readline");
const {once}=require("node:events");
const root=process.cwd(),tmp=fs.mkdtempSync(path.join(os.tmpdir(),"nyc311-ui-"));
const executable=process.env.CHROME_PATH||"C:/Program Files/Google/Chrome/Application/chrome.exe";
const wait=ms=>new Promise(r=>setTimeout(r,ms));
async function main(){
  const records=JSON.parse(fs.readFileSync("data/processed/records.json","utf8").replace(/^\uFEFF/,""));
  const server=spawn(process.env.PYTHON||"python",["app.py","--port","0"],{stdio:["ignore","pipe","inherit"],windowsHide:true});
  const lines=createInterface({input:server.stdout});
  const [message]=await once(lines,"line"),url=message.match(/https?:\/\/[^ ]+/)?.[0];
  if(!url){server.kill();throw Error("No application URL in "+message)}
  const proc=spawn(executable,["--headless=new","--disable-gpu","--no-first-run","--no-default-browser-check","--disable-background-networking","--remote-debugging-pipe","--user-data-dir="+tmp,"about:blank"],{stdio:["ignore","ignore","ignore","pipe","pipe"],windowsHide:true});
  let seq=0,session,buf="",pending=new Map();
  const guard=setTimeout(()=>{proc.kill();server.kill();process.exit(1)},90000);
  proc.stdio[4].setEncoding("utf8");proc.stdio[4].on("data",str=>{
    buf+=str;let i;
    while((i=buf.indexOf("\0"))>=0){const m=JSON.parse(buf.slice(0,i));buf=buf.slice(i+1);if(pending.has(m.id)){const [ok,no]=pending.get(m.id);pending.delete(m.id);m.error?no(Error(m.error.message)):ok(m.result)}}
  });
  function call(method,params={},sid=session){const id=++seq;return new Promise((ok,no)=>{pending.set(id,[ok,no]);proc.stdio[3].write(JSON.stringify({method,params,id,sessionId:sid})+"\0")})}
  async function expr(s){const r=await call("Runtime.evaluate",{expression:s,returnByValue:true});if(r.exceptionDetails)throw Error(r.exceptionDetails.exception?.description||r.exceptionDetails.text);return r.result.value}
  async function shot(name){const r=await call("Page.captureScreenshot",{format:"png",captureBeyondViewport:false});fs.mkdirSync("screenshots",{recursive:true});fs.writeFileSync("screenshots/"+name+".png",Buffer.from(r.data,"base64"))}
  try{
    const target=(await call("Target.createTarget",{url:"about:blank"})).targetId;
    session=(await call("Target.attachToTarget",{targetId:target,flatten:true})).sessionId;
    const resize=async(width,height)=>call("Emulation.setDeviceMetricsOverride",{width,height,deviceScaleFactor:1,mobile:false});
    await resize(1440,1080);await call("Page.navigate",{url:new URL("index.html",url).href});
    let ready=false;for(let i=0;i<150&&!ready;i++){ready=await expr('!!document.querySelector(".kpi b")');if(!ready)await wait(100)}
    assert.ok(ready,"snapshot loaded");
    const kpi=()=>expr('Number(document.querySelector(".kpi b").textContent.replaceAll(",",""))');
    assert.equal(await kpi(),records.length);
    const overflow=()=>expr("document.documentElement.scrollWidth>innerWidth");
    assert.equal(await overflow(),false);
    const sorted=records.filter(r=>r.closed&&r.hours!==null&&r.hours>=0).map(r=>r.hours).sort((a,b)=>a-b);
    const percentile=p=>{const i=p*(sorted.length-1);return sorted[Math.floor(i)]+(sorted[Math.ceil(i)]-sorted[Math.floor(i)])*(i%1)};
    const actualKpis=await expr('Array.from(document.querySelectorAll(".kpi b"),b=>b.textContent)');
    const pretty=x=>x.toLocaleString("zh-CN",{maximumFractionDigits:2});
    assert.deepEqual(actualKpis,[records.length,records.filter(r=>r.closed).length,percentile(.5),percentile(.9)].map(pretty));
    await shot("overview");
    const f=records[Math.floor(records.length/2)],str=JSON.stringify;
    await expr('for(const [k,v] of Object.entries('+str({borough:f.borough,type:f.type,start:f.date,end:f.date})+'))document.getElementById(k).value=v;document.getElementById("filters").dispatchEvent(new Event("change"))');
    assert.equal(await kpi(),records.filter(r=>r.date===f.date&&r.borough===f.borough&&r.type===f.type).length);
    await expr('document.getElementById("start").value="";document.getElementById("filters").dispatchEvent(new Event("change"))');assert.equal(await kpi(),0);
    assert.match(await expr('document.getElementById("notice").textContent'),/日期/);
    await expr('document.getElementById("reset").click()');assert.equal(await kpi(),records.length);
    const documentedFirstDay=await expr('document.querySelector("[data-month]").dataset.month');
    await expr('document.querySelector("[data-month]").dispatchEvent(new MouseEvent("click",{bubbles:true}))');assert.equal(await kpi(),records.filter(r=>r.date===documentedFirstDay).length);
    await expr('document.getElementById("reset").click()');
    for(let i=0;i<=5;i++){await expr('document.querySelector(\'[data-tab="'+i+'"]\').click()');assert.equal(await overflow(),false)}
    await expr('document.querySelector("[data-question]").click()');
    assert.match(await expr('document.querySelector(".result").textContent'),new RegExp(records.length.toLocaleString("zh-CN")));
    assert.equal(await expr('document.querySelectorAll("#view [data-field],#view [data-month],#view [data-day]").length'),0);
    async function ask(question){await expr('document.getElementById("question").value='+str(question)+';document.getElementById("ask").requestSubmit()')}
    await ask("2025 年哪些地区的噪声投诉数量较多？");
    const noise=records.filter(r=>/noise/i.test(r.type)),groups=new Map();
    for(const r of noise)groups.set(r.borough,(groups.get(r.borough)||0)+1);
    const groupsObserved=await expr('Array.from(document.querySelectorAll("#view .barrow b"),e=>Number(e.textContent.replaceAll(",","")))');
    assert.deepEqual(groupsObserved,[...groups.values()].sort((a,b)=>b-a));
    await shot("query");
    await ask("噪声月度趋势");
    assert.equal(await expr('document.querySelectorAll("#view [data-month]").length'),0);
    assert.match(await expr('document.getElementById("view").textContent'),/无法据此比较跨月变化/);
    assert.match(await expr('document.querySelector(".result").textContent'),new RegExp(records.filter(r=>/noise/i.test(r.type)).length.toLocaleString("zh-CN")));
    await ask("推断所有故障原因");assert.match(await expr('document.getElementById("view").textContent'),/未识别/);
    await ask("上个月有哪些异常");assert.match(await expr('document.querySelector(".result").textContent'),/命中 0 件/);
    const pairs=new Set(records.map(r=>r.borough+"|"+r.type));
    const absent=[...new Set(records.map(r=>r.borough))].flatMap(b=>[...new Set(records.map(r=>r.type))].map(t=>[b,t])).find(([b,t])=>!pairs.has(b+"|"+t));
    assert.ok(absent);
    await expr('document.querySelector(\'[data-tab="0"]\').click();document.getElementById("borough").value='+str(absent[0])+';document.getElementById("type").value='+str(absent[1])+';document.getElementById("filters").dispatchEvent(new Event("change"))');
    assert.equal(await kpi(),0);
    await expr('document.getElementById("reset").click()');
    await expr('document.getElementById("methodBtn").click()');assert.ok(await expr('document.getElementById("methods").open'));
    await expr('document.getElementById("methods").open=false;window.scrollTo({top:0,behavior:"instant"})');

    await expr('document.querySelector(\'[data-tab="4"]\').click()');const peak=JSON.parse(fs.readFileSync("data/supplemental/peak_check.json","utf8"));
    const proof=await expr('document.querySelector(".crosscheck").textContent');
    assert.ok(proof.includes(peak.snapshot_score.toFixed(3))&&proof.includes(peak.official_score.toFixed(3))&&proof.includes("未达到"));
    await shot("diagnosis");
    await expr('document.getElementById("pickAlert").value=1;document.getElementById("pickAlert").dispatchEvent(new Event("change",{bubbles:true}))');
    assert.equal(await expr('!!document.querySelector(".crosscheck")'),false);assert.ok(await expr('!!document.getElementById("unverified")'));
    await expr('document.getElementById("borough").value="BRONX";document.getElementById("filters").dispatchEvent(new Event("change"));const pick=document.getElementById("pickAlert");pick.selectedIndex=Array.from(pick.options).findIndex(o=>o.textContent.includes("2025-08-24 19时"));pick.dispatchEvent(new Event("change",{bubbles:true}))');
    assert.match(await expr('document.getElementById("pickAlert").selectedOptions[0].textContent'),/2025-08-24 19时/);
    assert.equal(await expr('!!document.querySelector(".crosscheck")'),false);assert.ok(await expr('!!document.getElementById("unverified")'));
    await expr('document.getElementById("reset").click()');
    const official=JSON.parse(fs.readFileSync("data/supplemental/official_daily_2025.json","utf8")).rows;
    await expr('document.querySelector(\'[data-tab="6"]\').click()');
    assert.equal(await expr('document.getElementById("filters").offsetHeight'),0);assert.equal(await expr('document.getElementById("kpis").offsetHeight'),0);
    const annualSum=official.reduce((sum,r)=>sum+Number(r.n),0);
    assert.equal(await expr('document.querySelector("#view .kpi b").textContent'),pretty(annualSum));
    const months=new Map();
    for(const r of official){const month=r.day.slice(0,7),g=months.get(month)||[0,0];g[0]+=Number(r.n);g[1]++;months.set(month,g)}
    assert.deepEqual(await expr('Array.from(document.querySelectorAll(".annualbar b"),e=>e.textContent)'),[...months.values()].map(([sum])=>pretty(sum)).concat([...months.values()].map(([sum,n])=>pretty(sum/n))));
    assert.equal(await expr('document.querySelectorAll(".sample-month").length'),2);
    assert.equal(await expr('document.querySelectorAll("#view tbody tr").length'),new Set(records.map(r=>r.date)).size);
    await shot("annual");
    await expr('document.querySelector("#view [data-tab]").click()');assert.equal(await kpi(),records.length);
    await resize(390,844);
    for(let i=0;i<=6;i++){await expr('document.querySelector(\'[data-tab="'+i+'"]\').click()');assert.equal(await overflow(),false,"mobile "+i)}
    await expr('document.querySelector(\'[data-tab="0"]\').click()');await shot("mobile");
    console.log(JSON.stringify({pass:true,records:records.length,annualSum,actualKpis,noiseGroups:Object.fromEntries(groups),combination:{date:f.date,borough:f.borough,type:f.type},screens:["overview","diagnosis","query","mobile","annual"],checked:["full count","intersection","invalid dates","reset","chart drill","six desktop tabs","query evidence","read-only answers","single-month warning","unknown question rejection","previous month outside coverage","valid empty pair","methods","seven mobile tabs","annual total","monthly totals and per-day means","scope isolation and return","official anomaly-score recalculation","no cross-hour or cross-borough evidence reuse"]},null,2));
  }finally{clearTimeout(guard);proc.kill();server.kill();await once(proc,"exit").catch(()=>{});try{if(path.dirname(path.resolve(tmp))!==path.resolve(os.tmpdir())||!path.basename(tmp).startsWith("nyc311-ui-"))throw Error("Unexpected temporary profile");fs.rmSync(tmp,{recursive:true,force:true,maxRetries:5,retryDelay:150})}catch{}}
}
main().catch(e=>{console.error(e);process.exitCode=1});

