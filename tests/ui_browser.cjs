/* Run from the repository root with Node 22+ and a local Chromium browser. */
const {spawn}=require("node:child_process");
const fs=require("node:fs"),path=require("node:path");
const assert=require("node:assert/strict");
const {createInterface}=require("node:readline");
const {once}=require("node:events");
const {chromium}=require("playwright");
const screenshots=process.env.NYC311_SCREENSHOTS_DIR||"screenshots";
const wait=ms=>new Promise(r=>setTimeout(r,ms));
function mockModelRequests(){
  const nativeFetch=window.fetch.bind(window);
  const requests=[];
  window.modelTest={requests};
  const json=(data,status=200)=>new Response(JSON.stringify(data),{
    status,headers:{"Content-Type":"application/json"}
  });
  window.fetch=async(input,options)=>{
    const route=new URL(typeof input==="string"?input:input.url,location.href).pathname;
    if(route==="/api/query/config"){
      return json({enabled:sessionStorage.getItem("modelTestEnabled")==="yes"});
    }
    if(route!=="/api/query/interpret")return nativeFetch(input,options);
    const request=JSON.parse(options.body);
    requests.push(request);
    if(request.question==="按街区排查路面状况"){
      return json({error:"大模型暂不可用，请使用本地规则示例。"},503);
    }
    const response=()=>json({plan:{
      op:"borough",f:{...request.base,type:"Noise - Residential",noise:false}
    }});
    if(request.question==="居民住处的噪音在各区各有几单"){
      return new Promise(resolve=>{
        window.modelTest.finishLateResponse=()=>resolve(response());
      });
    }
    return response();
  };
}
async function waitFor(predicate,description){
  for(let i=0;i<100;i++){
    if(await predicate())return;
    await wait(50);
  }
  assert.fail(description);
}
async function main(){
  const records=JSON.parse(fs.readFileSync("data/processed/records.json","utf8").replace(/^\uFEFF/,""));
  const server=spawn(process.env.PYTHON||"python",["app.py","--port","0"],{stdio:["ignore","pipe","inherit"],windowsHide:true});
  const lines=createInterface({input:server.stdout});
  const [message]=await once(lines,"line"),url=message.match(/https?:\/\/[^ ]+/)?.[0];
  if(!url){server.kill();throw Error("No application URL in "+message)}
  let browser,session;
  const call=(method,params={})=>session.send(method,params);
  async function expr(s){const r=await call("Runtime.evaluate",{expression:s,returnByValue:true,awaitPromise:true});if(r.exceptionDetails)throw Error(r.exceptionDetails.exception?.description||r.exceptionDetails.text);return r.result.value}
  async function shot(name,targets){
    const clip=targets?await expr(`(() => {
      const boxes = ${JSON.stringify(targets)}.map(s => document.querySelector(s).getBoundingClientRect());
      const x = Math.max(0, Math.floor(Math.min(...boxes.map(b => b.left))) - 4);
      const y = Math.max(0, Math.floor(Math.min(...boxes.map(b => b.top))) + scrollY - 4);
      return {
        x, y,
        width: Math.ceil(Math.max(...boxes.map(b => b.right))) + 4 - x,
        height: Math.ceil(Math.max(...boxes.map(b => b.bottom))) + scrollY + 4 - y,
        scale: 1
      };
    })()`):undefined;
    const r=await call("Page.captureScreenshot",{format:"png",captureBeyondViewport:Boolean(clip),clip});
    fs.mkdirSync(screenshots,{recursive:true});
    fs.writeFileSync(path.join(screenshots,name+".png"),Buffer.from(r.data,"base64"));
  }
  try{
    browser=await chromium.launch({
      headless:true,channel:process.env.CHROME_PATH?undefined:"chrome",executablePath:process.env.CHROME_PATH,
      args:["--hide-scrollbars"]
    });
    const page=await browser.newPage();
    session=await page.context().newCDPSession(page);
    const resize=async(width,height)=>call("Emulation.setDeviceMetricsOverride",{width,height,deviceScaleFactor:2,mobile:false});
    const dashboardUrl=new URL("index.html",url).href;
    await call("Page.enable");
    await call("Page.addScriptToEvaluateOnNewDocument",{
      source:"("+mockModelRequests.toString()+")()"
    });
    await resize(1040,1000);await call("Page.navigate",{url:dashboardUrl});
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
    assert.equal(await expr('document.querySelector(\'#borough option[value="STATEN ISLAND"]\').textContent'),"斯塔滕岛");
    assert.equal(await expr('document.querySelector(\'#view [data-value="STATEN ISLAND"] span\').textContent'),"斯塔滕岛");
    await shot("overview",[".intro","#view .panel:nth-child(1)","#view .panel:nth-child(2)"]);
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
    assert.match(await expr('document.querySelector("#view").innerText'),/斯塔滕岛/);
    await shot("query",["#view .panel"]);
    await ask("斯塔滕岛噪声各区诉求量");
    assert.match(await expr('document.querySelector(".result").textContent'),/斯塔滕岛.*命中 403 件/);
    await ask("噪声月度趋势");
    assert.equal(await expr('document.querySelectorAll("#view [data-month]").length'),0);
    assert.match(await expr('document.getElementById("view").textContent'),/无法据此比较跨月变化/);
    assert.match(await expr('document.querySelector(".result").textContent'),new RegExp(records.filter(r=>/noise/i.test(r.type)).length.toLocaleString("zh-CN")));
    await ask("推断所有故障原因");assert.match(await expr('document.getElementById("view").textContent'),/未识别/);
    assert.equal(await expr("window.modelTest.requests.length"),0,"unconfigured model stays offline");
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
    await shot("diagnosis",["#view .panel"]);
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

    await expr('sessionStorage.setItem("modelTestEnabled","yes")');
    await resize(1440,1080);
    await call("Page.navigate",{url:dashboardUrl});
    await waitFor(()=>expr('!!document.querySelector(".kpi b")'),"model-configured dashboard loaded");
    await expr('document.querySelector(\'[data-tab="5"]\').click()');
    const exact=records.filter(r=>r.type==="Noise - Residential"),exactGroups=new Map();
    for(const record of exact)exactGroups.set(record.borough,(exactGroups.get(record.borough)||0)+1);
    const resultText=()=>expr('document.querySelector("#view .result")?.textContent||""');
    const exactCount=new RegExp("命中 "+pretty(exact.length)+" 件");

    await ask("Noise - Residential噪声各区诉求量");
    assert.match(await resultText(),exactCount);
    assert.equal(await expr("window.modelTest.requests.length"),0,"recognized template stays local");

    for(const conflict of ["Illegal Parking噪声各区诉求量","2025年上个月各区诉求量"]){
      await ask(conflict);
      assert.match(await expr('document.getElementById("queryResult").textContent'),/条件冲突/);
      assert.equal(await expr("window.modelTest.requests.length"),0,"known conflict stays offline");
    }

    const naturalQuestion="住宅区的噪音投诉分别有多少？";
    await ask(naturalQuestion);
    await waitFor(async()=>/大模型解析 · 本地计算/.test(await resultText()),"model-derived response rendered");
    assert.match(await resultText(),exactCount);
    assert.match(await resultText(),/Noise - Residential/);
    assert.deepEqual(
      await expr('Array.from(document.querySelectorAll("#view .barrow b"),e=>Number(e.textContent.replaceAll(",","")))'),
      [...exactGroups.values()].sort((a,b)=>b-a)
    );
    const coverage=[...new Set(records.map(r=>r.date))].sort();
    assert.deepEqual(await expr("window.modelTest.requests"),[{
      question:naturalQuestion,base:{start:coverage[0],end:coverage.at(-1),borough:"",type:""}
    }]);

    await ask("按街区排查路面状况");
    await waitFor(
      ()=>expr('/暂不可用/.test(document.getElementById("queryResult")?.textContent)'),
      "model failure is visible"
    );
    assert.equal(await expr('document.querySelectorAll("#view .barrow").length'),0,"failed plan did not draw a chart");
    await ask("居民住处的噪音在各区各有几单");
    await waitFor(()=>expr("typeof window.modelTest.finishLateResponse==='function'"),"older model request is pending");
    await ask("各区诉求量");
    const currentResult=await resultText();
    assert.match(currentResult,new RegExp("命中 "+pretty(records.length)+" 件"));
    await expr("window.modelTest.finishLateResponse()");
    await expr("new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve(true))))");
    assert.equal(await resultText(),currentResult,"late model response did not overwrite newer answer");
    console.log(JSON.stringify({
      pass:true,records:records.length,annualSum,actualKpis,noiseGroups:Object.fromEntries(groups),
      combination:{date:f.date,borough:f.borough,type:f.type},
      screens:["overview","diagnosis","query","mobile","annual"],
      checked:[
        "full count","intersection","invalid dates","reset","chart drill","six desktop tabs",
        "query evidence","consistent Staten Island label in selector, chart and rule query",
        "read-only answers","single-month warning","unknown question rejection",
        "previous month outside coverage","valid empty pair","methods","seven mobile tabs",
        "annual total","monthly totals and per-day means","scope isolation and return",
        "official anomaly-score recalculation","no cross-hour or cross-borough evidence reuse",
        "model-disabled offline mode","rule-first routing","explicit conflicts prevent model requests",
        "model-derived exact category count and chart","provider failure","stale model response discarded"
      ]
    },null,2));
  }finally{server.kill();if(browser)await browser.close();}
}
main().catch(e=>{console.error(e);process.exitCode=1});

