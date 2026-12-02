"use strict";
// Row positions are verified against the exact JSON payload before any spatial join.
const byId = id => document.getElementById(id);
const format = n => n.toLocaleString("zh-CN");
const html = value => String(value).replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const districtName = code => M.districts[code] || code;
const input = key => byId("atlas" + key);
const datesControl = ["Start","End","Borough","Type"];
const option = (value, label) => '<option value="'+html(value)+'">'+html(label)+'</option>';
let records, spatial, geography, scene, days, startDay, endDay;
let mode = "3d", cityMode = "3d", selected = "", playing = 0, current, evidence = "";
let alertCache = new Map();

function filterValues() {
  return Object.fromEntries(datesControl.map(key => [key.toLowerCase(),input(key).value]));
}
function countMap(rows, key) {
  return M.rank(M.counts(rows, row => row[key]));
}
function tally(f) {
  const values = Array(spatial.cells.length).fill(0), indices = [];
  let missing = 0;
  const valid = days.includes(f.start) && days.includes(f.end) && f.start <= f.end;
  if (valid) records.forEach((row,i) => {
    if (row.date < f.start || row.date > f.end || (f.borough && row.borough !== f.borough) || (f.type && row.type !== f.type)) return;
    const cell = spatial.rowCell[i];
    indices.push(i);
    if (cell < 0) missing++; else values[cell]++;
  });
  const cells = spatial.cells.map((cell,i) => ({...cell,n:values[i],index:i})).filter(cell => cell.n);
  cells.sort((a,b) => b.n-a.n || a.id.localeCompare(b.id));
  return {valid,indices,missing,mapped:indices.length-missing,cells};
}
function metric(title, number, unit) {
  return '<div class="metric"><small>'+title+'</small><b>'+format(number)+'</b><span>'+unit+'</span></div>';
}
function detailBars(pairs, field) {
  if (!pairs.length) return "";
  const maximum = Math.max(1,...pairs.map(pair => pair[1]));
  return '<div class="mini-bars">'+pairs.map(([label,n]) =>
    '<button type="button" class="mini-bar" data-detail="'+field+'" data-value="'+html(label)+'" title="'+html(label)+'：'+n+' 件"><span>'+
    html(field==="date"?label.slice(5):label)+'</span><i style="--w:'+Math.round(n*100/maximum)+'%;width:'+Math.round(n*100/maximum)+'%"></i><b>'+
    format(n)+'</b></button>').join("")+'</div>';
}
function drawDetail(f,cell) {
  const indices = cell ? current.indices.filter(i => spatial.rowCell[i]===cell.index) : current.indices;
  const rows = indices.map(i => records[i]);
  const histogram = M.counts(rows,row => row.date);
  const daily = days.filter(day => day>=f.start && day<=f.end).map(day => [day,histogram.get(day)||0]);
  const types = countMap(rows,"type").slice(0,3);
  const boroughs = countMap(rows,"borough");
  const title = cell?"网格 "+cell.id:"当前筛选";
  let body = '<strong>'+html(title)+' · '+format(rows.length)+' 件</strong>';
  if (cell) body += '<p>'+html(boroughs.map(([k,n])=>districtName(k)+" "+format(n)).join(" · "))+' <button type="button" data-clear-cell>清除选格</button></p>';
  if (rows.length) body += '<h3>逐日登记量</h3>'+detailBars(daily,"date")+'<h3>主要诉求类别</h3>'+detailBars(types,"type");
  else body += cell?'<p>该格在当前切片中有 0 件可定位记录。</p>':'<p>当前条件没有匹配记录。</p>';
  input("Detail").innerHTML=body;
}
function showBuilding(building) {
  input("BuildingPicker").value=building?.id||"";
  input("BuildingDetail").innerHTML=building
    ? '<dl><dt>DOITT 编号</dt><dd>'+html(building.id)+'</dd><dt>屋顶离地高度</dt><dd>'+format(building.h)+' 米</dd></dl>'
    : '点选轮廓或按编号选择建筑，查看屋顶离地高度。';
}
function prepareBuildingPanel() {
  const buildings=geography.buildings;
  const bins=[
    {limit:10,label:"＜ 10 米"},
    {limit:25,label:"10 至 ＜ 25 米"},
    {limit:50,label:"25 至 ＜ 50 米"},
    {limit:100,label:"50 至 ＜ 100 米"},
    {limit:Infinity,label:"≥ 100 米"}
  ];
  const counts=Array(bins.length).fill(0);
  for(const building of buildings)counts[bins.findIndex(bin=>building.h<bin.limit)]++;
  const max=Math.max(...counts);
  input("BuildingScope").textContent="共 "+format(buildings.length)+" 栋建筑。该参照层独立于 311 工单切片。";
  input("BuildingHeights").innerHTML=bins.map((bin,i)=>
    '<div class="mini-bar"><span>'+html(bin.label)+'</span><i aria-hidden="true" style="width:'+100*counts[i]/max+'%"></i><b>'+format(counts[i])+'</b></div>'
  ).join("");
  input("BuildingPicker").innerHTML=option("","选择编号")+buildings.map(b=>option(b.id,"DOITT "+b.id)).join("");
  showBuilding(null);
}
function draw() {
  const buildingMode=mode==="buildings";
  for(const key of ["Metrics","Filters","Dates","Query","Ranking","Slice"])input(key).hidden=buildingMode;
  input("BuildingPanel").hidden=!buildingMode;
  byId("main-title").textContent=buildingMode?"Flatiron 街区建筑轮廓":"纽约市服务诉求分布";
  input("Title").textContent=!scene?"网格排行模式":buildingMode?"Flatiron 街区 · 建筑参照":mode==="2d"?"诉求网格 · 正上方俯视":"诉求网格 · 三维沙盘";
  for(const [key,value] of [["3d","3d"],["2d","2d"],["Buildings","buildings"]])input(key).setAttribute("aria-pressed",String(mode===value));
  input("Buildings").textContent=buildingMode?"返回统计层":"建筑参照";
  input("Canvas")?.setAttribute("aria-label",buildingMode?"Flatiron 街区建筑轮廓":"纽约市 311 诉求网格沙盘");
  byId("map-help").textContent=buildingMode?"点击建筑查看 DOITT 编号与距地高度 · 拖动旋转 · 滚轮缩放":"点选网格查看证据 · 拖动旋转或俯视平移 · Shift 拖动平移 · 滚轮缩放";
  if(buildingMode){
    input("Range").textContent="曼哈顿局部查询窗口 · 纽约市官方建筑轮廓";
    input("Legend").textContent="屋顶离地高度 · 米";
    scene.update({cells:[],mode,selected:null,borough:""});
    return;
  }
  const f=filterValues();
  current=tally(f);
  let cell=current.cells.find(c => c.id===selected);
  // A selected cell may legitimately have no geocoded records on the next day.
  const emptyIndex=selected && !cell && current.valid ? spatial.cells.findIndex(c=>c.id===selected) : -1;
  if(emptyIndex>=0) cell={...spatial.cells[emptyIndex],index:emptyIndex,n:0};
  if(!cell) selected="";
  const displayCells=cell?.n===0?[...current.cells,cell]:current.cells;
  const total=current.indices.length;
  input("Range").textContent = f.start+" 至 "+f.end+" · "+(districtName(f.borough)||"全市")+" · "+(f.type||"全部类别");
  input("Metrics").innerHTML=metric("筛选诉求",total,"件")+metric("可定位",current.mapped,"件")+metric("缺可用坐标",current.missing,"件");
  input("Status").textContent=!current.valid?"日期无效，请在六日观察窗内选择有序区间。":
    (total&&!current.mapped?"当前 "+format(total)+" 件均缺可用坐标。":"已核对 "+format(total)+" 条记录；"+current.cells.length+" 个有记录的网格。");
  input("Legend").innerHTML='<span>每格件数 · '+(cell?.n===0?"描边标出已选空格":"仅绘有记录格")+'</span> '+(window.AtlasScene?.legend||[]).filter(b=>b.min>0).map(b=>'<span style="white-space:nowrap"><i style="display:inline-block;width:10px;height:10px;background:'+b.color+'"></i> '+html(b.label)+'</span>').join(" ");
  input("Rank").innerHTML=current.cells.slice(0,5).map((c,i)=>
    '<button type="button" class="rank-row" data-cell="'+html(c.id)+'" aria-pressed="'+(selected===c.id)+'"><span>'+String(i+1).padStart(2,"0")+'　'+html(c.id)+'</span><i style="--w:'+Math.round(c.n*100/current.cells[0].n)+'%"></i><b>'+format(c.n)+'</b></button>').join("")||"<p>此范围没有可定位记录。</p>";
  input("Table").innerHTML=option("","全部网格")+displayCells.map(c=>option(c.id,c.id+" · "+format(c.n)+" 件")).join("");
  input("Table").value=selected;
  drawDetail(f,cell);
  input("Timeline").innerHTML=[["","六日合计"],...days.map(d=>[d,d.slice(5)])].map(([d,name])=>
    '<button class="day-button" type="button" data-atlas-day="'+d+'" aria-pressed="'+(d?f.start===d&&f.end===d:f.start===startDay&&f.end===endDay)+'">'+name+'</button>').join("");
  input("Legacy").href="index.html?"+new URLSearchParams(f);
  input("Answer").innerHTML=evidence;
  scene?.update({cells:displayCells,mode,selected:selected||null,borough:f.borough});
}
function stop() {
  clearInterval(playing);playing=0;input("Play").textContent="逐日播放";input("Play").setAttribute("aria-pressed","false");
}
function setDay(day) {
  input("Start").value=day||startDay;input("End").value=day||endDay;
  evidence="";draw();
}
function chooseCell(id,focus) {
  stop();
  if (mode==="buildings") mode="3d";
  selected=id||"";evidence="";draw();
  if(focus && selected) scene?.focusCell(selected);
}
function chooseMode(value) {
  if(value==="buildings"){
    if(mode==="buildings")value=cityMode;
    else {cityMode=mode;showBuilding(null);}
  }
  mode=value;draw();
}
function showAnswer(text) { evidence='<p class="evidence">'+html(text)+'</p>';input("Answer").innerHTML=evidence; }
function regionalAlerts(f) {
  // Dates only restrict the target hours. Their reference days may precede the active dates.
  const cacheKey=f.type;
  if (!alertCache.has(cacheKey)) {
    const alerts=[];
    for (const b of Object.keys(M.districts).filter(k=>!["UNSPECIFIED","UNKNOWN"].includes(k))) {
      const result=M.alerts(records,{start:startDay,end:endDay,borough:b,type:f.type},startDay,endDay);
      for (const a of result) alerts.push({...a,borough:b});
    }
    // Cache only the last category; memory stays bounded while browsing all 144 types.
    alertCache.clear();alertCache.set(cacheKey,alerts.sort((a,b)=>Math.abs(b.score)-Math.abs(a.score)||a.date.localeCompare(b.date)||a.hour-b.hour));
  }
  return alertCache.get(cacheKey).filter(a=>a.date>=f.start&&a.date<=f.end&&(!f.borough||f.borough===a.borough));
}
function ask() {
  stop();
  const q=input("Question").value.trim().replace(/[？?。，,\s]/g,""), f=filterValues();
  if (!current.valid) {showAnswer("请先修正日期范围。");return;}
  if (/^(哪些区域(最近)?出现了?(比较)?(明显的?)?异常|查看分区异常|哪些区域最近出现了比较明显的异常|哪个行政区偏离最大)$/.test(q)) {
    const candidate=regionalAlerts(f)[0];
    if (!candidate) {showAnswer("当前日期、行政区及类别没有达到阈值的分区小时。至少需要三个历史同小时，基线须达到五件。");return;}
    const a=candidate;
    selected="";mode="3d";input("Borough").value=a.borough;input("Start").value=input("End").value=a.date;
    draw();scene?.focusBorough(a.borough);
    showAnswer("在 "+f.start+" 至 "+f.end+"、"+(districtName(f.borough)||"五个具名行政区")+"、"+(f.type||"全部类别")+" 中，按绝对偏离排序首位为"+districtName(a.borough)+" "+a.date+" "+a.hour+" 时。实际 "+a.actual+" 件，历史同小时从近到远为 "+a.previous.join("、")+" 件，中位数 "+a.baseline+"，MAD "+a.mad+"，分数 "+a.score.toFixed(3)+"（阈值 ±3）。"+(scene?"地图已定位该区当日":"排行已筛选至该区当日")+"；分数计算包含缺坐标记录。请核对同区登记与后补录，此候选尚无官方同区核验。");
  } else if (/^(哪个网格(登记|诉求|记录)?最多|最高网格|定位最高网格)$/.test(q)) {
    const c=current.cells[0];
    if (!c){showAnswer("当前筛选没有可定位网格。");return;}
    chooseCell(c.id,true); showAnswer("网格 "+c.id+" 排名第一，"+c.n+" 件，占该切片可定位 "+format(current.mapped)+" 件的 "+(100*c.n/current.mapped).toFixed(2)+"%。范围为 "+input("Range").textContent+"。");
  } else if (/^(多少(条|件)?(记录|诉求)?(缺少坐标|缺坐标|无法定位)|有多少(条|件)?(记录|诉求)?无法定位|坐标缺失情况)$/.test(q)) {
    showAnswer(input("Range").textContent+"：筛选总数 "+format(current.indices.length)+" 件，可定位 "+format(current.mapped)+" 件，缺坐标 "+format(current.missing)+" 件。");
  } else showAnswer("未识别问题或限定词。可问「哪个网格最多」「多少件无法定位」或「哪些区域最近出现了明显的异常」。日期、行政区及类别取当前筛选。");
}
function bindEvents() {
  datesControl.forEach(key=>input(key).onchange=()=>{stop();selected="";evidence="";draw();if(key==="Borough"){if(input(key).value)scene?.focusBorough(input(key).value);else scene?.reset();}});
  input("Reset").onclick=()=>{stop();input("Type").value=input("Borough").value="";selected="";mode="3d";setDay("");scene?.reset();};
  input("Timeline").onclick=e=>{const b=e.target.closest("[data-atlas-day]");if(b){stop();setDay(b.dataset.atlasDay);}};
  input("Play").onclick=()=>{
    if (playing){stop();return;}
    let pos=days.indexOf(input("End").value);
    if(input("Start").value!==input("End").value||pos===days.length-1)pos=-1;
    setDay(days[++pos]);input("Play").textContent="暂停";input("Play").setAttribute("aria-pressed","true");
    playing=setInterval(()=>{if(++pos>=days.length){stop();return;}setDay(days[pos]);},1100);
  };
  input("Rank").onclick=e=>{const b=e.target.closest("[data-cell]");if(b)chooseCell(b.dataset.cell,true);};
  input("Table").onchange=()=>chooseCell(input("Table").value,true);
  input("Detail").onclick=e=>{
    if(e.target.closest("[data-clear-cell]")){chooseCell("",false);return;}
    const b=e.target.closest("[data-detail]");if(!b)return;stop();evidence="";
    if(b.dataset.detail==="date")setDay(b.dataset.value);
    else {input("Type").value=b.dataset.value;draw();}
  };
  for(const [key,val] of [["3d","3d"],["2d","2d"],["Buildings","buildings"]]) input(key).onclick=()=>{stop();chooseMode(val);};
  input("BuildingPicker").onchange=event=>scene.selectBuilding(event.target.value);
  input("ZoomIn").onclick=()=>scene?.zoom(1.25);input("ZoomOut").onclick=()=>scene?.zoom(.8);
  input("Home").onclick=()=>{stop();if(mode==="buildings")chooseMode("3d");scene?.reset();};
  input("Rotate").onclick=()=>scene?.rotate(Math.PI/8);
  input("Ask").onsubmit=e=>{e.preventDefault();ask();};
  input("QueryButton").onclick=()=>{input("Question").value="哪些区域最近出现了明显的异常？";ask();};
  document.addEventListener("visibilitychange",()=>{if(document.hidden)stop();});
}
async function readFile(name,asBytes=false) {
  const r=await fetch("../data/processed/"+name+".json");
  if(!r.ok)throw Error(name+" HTTP "+r.status);return asBytes?r.arrayBuffer():r.json();
}
async function initAtlas() {
  const [bytes,idx,geo]=await Promise.all([readFile("records",true),readFile("spatial_index"),readFile("geography")]);
  const digest=Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",bytes)),n=>n.toString(16).padStart(2,"0")).join("");
  records=JSON.parse(new TextDecoder().decode(bytes));
  if(idx.version!==1 || idx.recordsSha256!==digest || idx.cellKm!==2 || !Array.isArray(idx.cells) || !Array.isArray(idx.rowCell) ||
     idx.rowCell.length!==records.length || idx.rowCell.some(i=>!Number.isInteger(i)||i< -1||i>=idx.cells.length) ||
     idx.cells.some(c=>!/^(-?\d+):(-?\d+)$/.test(c.id)||!Number.isFinite(c.x)||!Number.isFinite(c.y)) ||
     new Set(idx.cells.map(c=>c.id)).size!==idx.cells.length) throw Error("空间索引与展示记录不匹配");
  const named=["BRONX","BROOKLYN","MANHATTAN","QUEENS","STATEN ISLAND"];
  if(!Array.isArray(geo.land)||geo.land.length!==named.length||
     !named.every(b=>geo.land.some(f=>f.borough===b))||!Array.isArray(geo.buildings)||!geo.buildings.length||
     ![...geo.land,...geo.buildings].every(AtlasScene.validFeature)||
     !geo.buildings.every(b=>Number.isFinite(b.h)&&b.h>0&&b.id)||
     new Set(geo.buildings.map(b=>b.id)).size!==geo.buildings.length)throw Error("地理参照文件不完整");
  spatial=idx;geography=geo;
  days=[...new Set(records.map(r=>r.date))].sort();startDay=days[0];endDay=days.at(-1);
  for(const key of ["Start","End"]){input(key).min=startDay;input(key).max=endDay;}
  input("Start").value=startDay;input("End").value=endDay;
  for(const [key,label] of [["Borough","全部行政区"],["Type","全部类别"]]){
    const values=[...new Set(records.map(row=>row[key.toLowerCase()]))].sort();
    input(key).innerHTML=option("",label)+values.map(v=>option(v,key==="Borough"?districtName(v):v)).join("");
  }
  const p=new URLSearchParams(location.search);
  for(const key of datesControl){
    const val=p.get(key.toLowerCase());if(!val)continue;
    if(key==="Start"||key==="End"){if(days.includes(val))input(key).value=val;}
    else if(Array.from(input(key).options).some(o=>o.value===val))input(key).value=val;
  }
  let fallback="";
  try { scene=AtlasScene(input("Canvas"),geography,id=>chooseCell(id,false),showBuilding); }
  catch (e){fallback="当前环境未能启用画布，可通过精确排行与网格索引探索。";input("Canvas").hidden=true;}
  prepareBuildingPanel();bindEvents();draw();
  if(fallback){input("Canvas").parentElement.textContent=fallback;
    for(const id of ["2d","3d","Buildings","ZoomIn","ZoomOut","Home","Rotate"])input(id).disabled=true;}
  if(input("Borough").value)scene?.focusBorough(input("Borough").value);
}
initAtlas().catch(error=>{
  input("Status").textContent="空间数据载入失败："+error.message+"。可进入统计观察台检查固定快照。";
  input("Title").textContent="空间资料暂不可用";input("Range").textContent=input("Status").textContent;
  document.querySelectorAll("main button,main select,main input").forEach(el=>el.disabled=true);
});
