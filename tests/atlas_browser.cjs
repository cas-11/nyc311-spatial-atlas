/* Optional integration test. Uses Playwright and a locally installed Chrome. */
"use strict";
const assert = require("node:assert/strict");
const fs = require("node:fs");
const {spawn} = require("node:child_process");
const {once} = require("node:events");
const {createInterface} = require("node:readline");
const {chromium} = require("playwright");
const audit = require("../docs/spatial_case.json");
const heightBounds = [10,25,50,100,Infinity];
const viewport = {width:1260,height:920};
const dpr = 2;
const reportPath = process.env.NYC311_BROWSER_REPORT || "review/browser_acceptance.json";
function summarize(samples){
  const sorted=samples.slice().sort((a,b)=>a-b),middle=Math.floor(sorted.length/2);
  return {samples:sorted.length,medianMs:(sorted[middle-1]+sorted[middle])/2,p95Ms:sorted[Math.ceil(.95*sorted.length)-1]};
}

async function run(){
  const server=spawn(process.env.PYTHON||"python",["-B","app.py","--port","0"],{stdio:["ignore","pipe","inherit"],windowsHide:true});
  let browser;
  try {
    const [line]=await once(createInterface({input:server.stdout}),"line");
    const url=line.match(/http:\/\/[^ ]+/)[0];
    browser=await chromium.launch({headless:true,channel:process.env.CHROME_PATH?undefined:"chrome",executablePath:process.env.CHROME_PATH});
    const page=await browser.newPage({viewport,deviceScaleFactor:dpr,reducedMotion:"reduce"});
    const capture=await page.context().newCDPSession(page);
    page.setDefaultTimeout(10000);
    const errors=[],remote=[],checks=[];
    page.on("pageerror",e=>errors.push(String(e)));
    page.on("request",r=>{if(r.url().startsWith("http")&&!r.url().startsWith(new URL(url).origin+"/"))remote.push(r.url());});
    const el=id=>page.locator("#atlas"+id);
    const state=()=>page.evaluate(()=>scene.getState());
    const ready=()=>page.waitForFunction(()=>typeof scene!=="undefined"&&scene?.getState().renderedCells>0);
    const nums=async()=> (await el("Metrics").locator("b").allTextContents()).map(s=>Number(s.replaceAll(",","")));
    const record=name=>{checks.push(name);console.log("PASS",name);};
    async function shot(name,region){
      const path="screenshots/atlas-"+name+".png";
      if(!region){await page.screenshot({path,animations:"disabled"});return;}
      const clip=await page.evaluate(({top,bottom})=>{
        const a=document.querySelector(top).getBoundingClientRect();
        const end=Math.max(...bottom.map(selector=>document.querySelector(selector).getBoundingClientRect().bottom));
        const workspace=document.querySelector(".workspace").getBoundingClientRect();
        const x=Math.floor(workspace.left)-2,y=Math.max(0,Math.floor(a.top)+scrollY);
        return {x,y,width:Math.ceil(workspace.right)+2-x,height:Math.ceil(end+scrollY)+2-y,scale:1};
      },region);
      clip.scale=dpr;
      const result=await capture.send("Page.captureScreenshot",{format:"png",captureBeyondViewport:true,clip});
      fs.writeFileSync(path,Buffer.from(result.data,"base64"));
    }
    const reset=async()=>{await el("Reset").click();await ready();await page.evaluate(()=>window.scrollTo(0,0));};
    const started=Date.now();await page.goto(url);await ready();
    const loadedMs=Date.now()-started;
    assert.deepEqual(await nums(),[50975,50080,895]);
    assert.equal(await el("Borough").locator('option[value="STATEN ISLAND"]').textContent(),"斯塔滕岛");
    assert.equal(await el("Rank").locator("button").first().getAttribute("data-cell"),"8:0");
    assert.equal(await el("Rank").locator("b").first().textContent(),"1,164");
    await shot("city",{top:".overview",bottom:["#scene","#atlasSlice"]});record("city totals, borough translation and ranking");
    const benchmark=await page.evaluate(async()=>{
      const recompute=[],render=[],inputRows=records.length;
      const bounds=filterValues();
      let result;
      for(let i=0;i<40;i++){
        const started=performance.now();
        result=tally({...bounds,borough:"QUEENS"});
        if(i>=8)recompute.push(performance.now()-started);
      }
      const cells=[];
      for(let i=0;i<40;i++){
        scene.rotate(i%2===0?.014:-.014);
        await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
        if(i>=8){
          const frame=scene.getState();
          render.push(frame.drawMs);
          cells.push(frame.renderedCells);
        }
      }
      scene.reset();
      return {inputRows,matchedRows:result.indices.length,cells,recompute,render};
    });
    assert.equal(benchmark.inputRows,50975);
    assert.equal(benchmark.matchedRows,15473);
    assert.ok(benchmark.cells.every(count=>count===251),JSON.stringify(benchmark.cells));
    const canvas=el("Canvas"),box=await canvas.boundingBox();
    const xx=box.x+box.width*.46,yy=box.y+box.height*.48;
    async function drag(dx,dy){
      await page.mouse.move(xx,yy);await page.mouse.down();await page.mouse.move(xx+dx,yy+dy,{steps:5});await page.mouse.up();
    }
    let before=await state();await drag(55,16);assert.notEqual((await state()).yaw,before.yaw);
    before=await state();await page.mouse.wheel(0,-140);await page.waitForFunction(z=>scene.getState().zoom>z,before.zoom);
    before=await state();await page.keyboard.down("Shift");await drag(24,12);await page.keyboard.up("Shift");
    assert.notEqual((await state()).panX,before.panX);await el("Home").click();record("actual rotate wheel and shift-pan");
    await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
    await page.waitForFunction(()=>!!scene.pointForObject("8:0"));
    const point=await page.evaluate(()=>scene.pointForObject("8:0"));
    const hitBox=await canvas.boundingBox();
    await page.mouse.click(hitBox.x+point.x,hitBox.y+point.y);
    assert.equal(await el("Table").inputValue(),"8:0");
    assert.match(await el("Detail").textContent(),/1,164 件/);
    assert.deepEqual(await el("Detail").locator('[data-detail="date"] b').allTextContents(),["190","219","136","179","214","226"]);
    await el("Rank").locator("[data-cell='8:0']").click();
    await page.evaluate(()=>window.scrollTo(0,0));await shot("cell",{top:"#scene",bottom:["#scene","#atlasSlice"]});record("pointer hit, rank, six daily values");
    const legend=await el("Legend").innerText();
    await el("2d").click();assert.deepEqual(await nums(),[50975,50080,895]);assert.equal(await el("Table").inputValue(),"8:0");
    assert.equal(await el("Legend").innerText(),legend);await shot("plan");
    await el("Detail").locator('[data-detail="date"][data-value="2025-08-22"]').click();
    assert.equal(await el("Start").inputValue(),"2025-08-22");assert.match(await el("Detail").textContent(),/网格 8:0 · 219 件/);
    await el("Detail").locator('[data-detail="type"]').first().click();assert.notEqual(await el("Type").inputValue(),"");
    record("2D/3D same totals and daily/category drill");
    await el("Buildings").click();await page.waitForFunction(()=>scene.getState().visibleBuildings>0);
    const buildingState=await state();assert.equal(buildingState.visibleBuildings,101);assert.equal(buildingState.renderedCells,0);
    assert.ok(await el("BuildingPanel").isVisible());
    for(const id of ["Metrics","Ranking","Slice","Dates","Filters","Query"])assert.ok(!await el(id).isVisible(),id);
    assert.match(await el("BuildingScope").textContent(),/101 栋建筑.*独立于 311 工单切片/);
    const geo=JSON.parse(fs.readFileSync("data/processed/geography.json","utf8"));
    const counts=heightBounds.map((end,i)=>geo.buildings.filter(({h})=>h>=(heightBounds[i-1]||0)&&h<end).length);
    assert.deepEqual((await el("BuildingHeights").locator("b").allTextContents()).map(Number),counts);
    record("building height distribution and city denominator hidden");
    const candidates=geo.buildings.slice().sort((a,b)=>b.h-a.h);
    const pick=await page.evaluate(ids=>{
      for(const id of ids){
        const p=scene.pointForObject(id);
        if(p)return {id,...p};
      }
    },candidates.map(b=>b.id));
    assert.ok(pick);
    const building=candidates.find(b=>b.id===pick.id);
    const buildingBox=await canvas.boundingBox();
    await page.mouse.click(buildingBox.x+pick.x,buildingBox.y+pick.y);
    assert.equal(await el("BuildingPicker").inputValue(),building.id);
    assert.deepEqual(await el("BuildingDetail").locator("dd").allTextContents(),[building.id,building.h.toLocaleString("zh-CN")+" 米"]);
    await page.evaluate(()=>window.scrollTo(0,0));
    await shot("buildings",{top:".overview",bottom:["#scene","#atlasBuildingPanel"]});
    const alternative=candidates.find(b=>b.id!==building.id);
    await el("BuildingPicker").selectOption(alternative.id);
    assert.equal((await state()).pickedBuilding,alternative.id);
    await el("Buildings").click();await ready();
    assert.ok(!await el("BuildingPanel").isVisible());
    assert.ok(await el("Ranking").isVisible()&&await el("Slice").isVisible());
    assert.equal((await state()).mode,"2d");
    assert.equal(await el("Table").inputValue(),"8:0");
    assert.match(await el("Detail").textContent(),/网格 8:0/);
    assert.equal(await el("Start").inputValue(),"2025-08-22");
    assert.notEqual(await el("Type").inputValue(),"");
    record("building pointer and accessible picker, prior city slice and view restored");
    await reset();
    await el("Play").click();await page.waitForFunction(()=>document.getElementById("atlasStart").value==="2025-08-22");
    await el("Play").click();assert.equal(await el("Legend").innerText(),legend);
    assert.equal(await el("Play").getAttribute("aria-pressed"),"false");
    const frozen=await el("Start").inputValue();await page.waitForTimeout(1250);assert.equal(await el("Start").inputValue(),frozen);
    record("actual playback pause and fixed legend");
    await reset();
    const sparse=await page.evaluate(()=>{
      const seen=new Map();
      records.forEach((r,i)=>{const n=spatial.rowCell[i];if(n<0)return;if(!seen.has(n))seen.set(n,new Set());seen.get(n).add(r.date);});
      for(const [index,datesSeen] of seen)if(datesSeen.size<days.length)return {id:spatial.cells[index].id,day:days.find(d=>!datesSeen.has(d))};
    });
    assert.ok(sparse);await el("Table").selectOption(sparse.id);
    await page.locator('[data-atlas-day="'+sparse.day+'"]').click();assert.equal(await el("Table").inputValue(),sparse.id);
    assert.match(await el("Detail").textContent(),/0 件可定位记录/);
    const zoomLimits=await page.evaluate(()=>{scene.zoom(1e300);const high=scene.getState().zoom;scene.zoom(1e-300);return [high,scene.getState().zoom];});
    assert.deepEqual(zoomLimits,[14,.5]);record("selected cell with no events retains denominator and zoom limits");
    await reset();await el("Type").selectOption("Highway Condition");assert.deepEqual(await nums(),[44,0,44]);
    assert.equal(await el("Rank").locator("button").count(),0);
    await el("Type").selectOption("Street Condition");assert.deepEqual(await nums(),[1032,717,315]);record("nonrandom missing spatial cases");
    await reset();await el("Start").fill("2025-08-26");await el("End").fill("2025-08-21");
    assert.match(await el("Status").innerText(),/日期无效/);assert.deepEqual(await nums(),[0,0,0]);await reset();
    await el("QueryButton").click();assert.equal(await el("Borough").inputValue(),"BRONX");assert.equal(await el("Start").inputValue(),"2025-08-26");
    assert.match(await el("Answer").innerText(),/39 件.*131.*-7\.757/);
    await el("Question").fill("预测明天的犯罪");await el("Ask").locator('[type="submit"]').click();assert.match(await el("Answer").innerText(),/未识别/);
    await el("Question").fill("多少件无法定位");await el("Ask").locator('[type="submit"]').click();assert.match(await el("Answer").innerText(),/缺坐标/);
    await el("Question").fill("哪个网格最多");await el("Ask").locator('[type="submit"]').click();assert.match(await el("Answer").innerText(),/排名第一/);
    await el("Legacy").click();await page.waitForFunction(()=>document.getElementById("borough")?.value==="BRONX");
    assert.equal(await page.locator("#start").inputValue(),"2025-08-26");
    await page.locator("#returnAtlas").click();await ready();assert.equal(await el("Borough").inputValue(),"BRONX");record("invalid date, three questions, rejection and round-trip filters");
    await reset();await page.setViewportSize({width:390,height:844});await page.waitForTimeout(100);
    const mobile=await canvas.boundingBox();assert.ok(mobile.y+mobile.height<=844);
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));await shot("mobile");
    await page.locator('label[for="revealFilters"]').click();await el("Borough").selectOption("QUEENS");
    assert.ok((await nums())[0]===15473);record("mobile first screen, filter and viewport");
    const sizes=await page.evaluate(()=>performance.getEntriesByType("resource").filter(r=>r.name.endsWith(".json")).map(r=>({file:r.name.split("/").pop(),bodyBytes:r.decodedBodySize})));
    const auditState=await state();assert.equal(remote.length,0);assert.deepEqual(errors,[]);record("no external HTTP requests or page exceptions");
    await page.route("**/spatial_index.json",async route=>{const response=await route.fetch(),j=await response.json();j.recordsSha256="invalid";await route.fulfill({json:j});});
    await page.reload();await page.waitForFunction(()=>document.getElementById("atlasStatus").textContent.includes("不匹配"));
    assert.equal(await el("Play").isDisabled(),true);record("corrupt index fails visibly");
    await page.unrouteAll();await page.route("**/geography.json",async route=>{const response=await route.fetch(),g=await response.json();g.land[0].polygons=[];await route.fulfill({json:g});});
    await page.goto(url);await page.waitForFunction(()=>document.getElementById("atlasStatus").textContent.includes("地理参照文件不完整"));record("invalid geographic polygons rejected");
    await page.unrouteAll();await page.addInitScript(()=>{const original=HTMLCanvasElement.prototype.getContext;HTMLCanvasElement.prototype.getContext=function(kind,...rest){return kind==="2d"?null:original.call(this,kind,...rest);};});
    await page.goto(url);await page.waitForFunction(()=>document.getElementById("atlas2d").disabled&&document.querySelector("[data-cell]"));
    await el("Rank").locator("button").first().click();assert.match(await el("Detail").textContent(),/1,164/);assert.equal(await el("Title").innerText(),"网格排行模式");
    await el("QueryButton").click();assert.match(await el("Answer").textContent(),/排行已筛选/);record("no canvas: accessible ranking, detail and truthful answer");
    const result={date:new Date().toISOString(),chrome:browser.version(),cpu:require("node:os").cpus()[0]?.model,
      viewport:[viewport.width,viewport.height],devicePixelRatio:dpr,mobile:[390,844],loadedMs,
      recompute:{...summarize(benchmark.recompute),inputRows:benchmark.inputRows,matchedRows:benchmark.matchedRows,filter:"QUEENS"},
      drawSample:{...summarize(benchmark.render),cells:benchmark.cells[0]},canvasDesktopRGBABytes:Math.round(box.width*dpr)*Math.round(box.height*dpr)*4,
      mobileRGBABytes:auditState.bufferBytes,peakCell:audit.grids[0].highestCell,buildings:{count:buildingState.visibleBuildings,counts,selected:{id:building.id,meters:building.h}},sizes,checks};
    fs.writeFileSync(reportPath,JSON.stringify(result,null,2)+"\n");
    console.log(JSON.stringify(result,null,2));
  }finally{if(browser)await browser.close();server.kill();}
}
run().catch(e=>{console.error(e);process.exitCode=1;});
