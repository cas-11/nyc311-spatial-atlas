"use strict";
const $=id=>document.getElementById(id);
const esc=v=>String(v).replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const fmt=n=>Number.isFinite(n)?n.toLocaleString("zh-CN",{maximumFractionDigits:2}):"—";
const district=k=>M.districts[k]||M.districts[String(k).toUpperCase()]||k;
const tabs=["总览","时间规律","区域与类别","结案时长","异常诊断","规则问数","年度参照"];
let rows=[],first,last,types=[],tab=0,activeAlert=0,scope="本地研究样本",queryText="",coverage=null;
let modelEnabled=false,modelAnswer=null,queryRequest=null;
const choices=(arr,fn=x=>x)=>arr.map(x=>'<option value="'+esc(x)+'">'+esc(fn(x))+'</option>').join("");
const empty=msg=>'<p class="empty">'+esc(msg||"当前组合没有记录，可调整筛选条件。")+'</p>';
const panel=(title,sub,body,wide=false)=>'<section class="panel '+(wide?"wide":"")+'"><h2>'+esc(title)+'</h2><p class="subtitle">'+esc(sub)+'</p>'+body+'</section>';
const table=(headers,lines)=>'<div class="scroll"><table><thead><tr>'+headers.map(c=>'<th>'+esc(c)+'</th>').join('')+'</tr></thead><tbody>'+lines.map(line=>'<tr>'+line.map(c=>'<td>'+esc(c)+'</td>').join('')+'</tr>').join('')+'</tbody></table></div>';
const tooltip=s=>'data-tip="'+esc(s)+'"';
function bar(items,kind,interactive=!!kind){
  if(!items.length)return empty();
  const max=Math.max(...items.map(r=>r[1]),1);
  return items.map(([k,n])=>{
    const name=kind==="borough"?district(k):k,t=name+" · "+fmt(n)+" 件";
    const tag=interactive?"button":"div";
    return '<'+tag+' class="barrow" '+(interactive?'data-field="'+kind+'" data-value="'+esc(k)+'" ':'')+tooltip(t)+'><span>'+esc(name)+'</span><span class="track"><i class="fill" style="width:'+100*n/max+'%"></i></span><b>'+fmt(n)+'</b></'+tag+'>';
  }).join("");
}
function trend(series,interactive=true){
  if(!series.length)return empty();
  const w=650,h=176,left=48,right=25,top=12,bottom=30,max=Math.max(1,...series.map(e=>e[1]));
  const x=i=>series.length===1?w/2:left+(w-left-right)*i/(series.length-1),y=n=>top+(h-top-bottom)*(1-n/max);
  const ticks=[0,.5,1].map(f=>'<path d="M'+left+' '+y(max*f)+'H'+(w-right)+'" stroke="#d8e2df"/><text x="'+(left-6)+'" y="'+(y(max*f)+4)+'" text-anchor="end">'+fmt(Math.round(max*f))+'</text>').join("");
  const line=series.map((e,i)=>(i?'L':'M')+x(i)+' '+y(e[1])).join(" ");
  return '<svg class="chart" viewBox="0 0 '+w+' '+h+'" font-family="Arial" font-size="12" fill="#435d5d" aria-label="诉求数量折线图">'+ticks+'<path d="'+line+'" fill="none" stroke="#217668" stroke-width="3"/>'+series.map(([k,n],i)=>'<g tabindex="0" '+(interactive?'role="button" data-month="'+k+'" ':'')+tooltip(k+" · "+fmt(n)+" 件"+(interactive?"，点击下钻":""))+'><circle cx="'+x(i)+'" cy="'+y(n)+'" r="11" fill="transparent"/><circle cx="'+x(i)+'" cy="'+y(n)+'" r="4" fill="#fff" stroke="#217668" stroke-width="2"/>'+(i%Math.ceil(series.length/8)===0?'<text x="'+x(i)+'" y="'+(h-7)+'" text-anchor="middle">'+esc(k.length===10?k.slice(5):k.slice(2))+'</text>':'')+'</g>').join("")+'</svg>';
}
function heatmap(sub,f){
  const ds=M.dates(f.start,f.end),exposure=Array(7).fill(0),cnt=Array.from({length:7},()=>Array(24).fill(0));
  for(const d of ds)exposure[(new Date(d).getUTCDay()+6)%7]++;
  for(const r of sub)if(Number.isInteger(r.hour)&&r.hour>=0&&r.hour<=23)cnt[(new Date(r.date).getUTCDay()+6)%7][r.hour]++;
  const peak=Math.max(1,...cnt.flatMap((a,i)=>a.map(n=>n/Math.max(1,exposure[i]))));
  const weekdays="一二三四五六日";
  return '<div class="heat"><span></span>'+Array.from({length:24},(_,i)=>'<span>'+(i%3===0?i:'')+'</span>').join("")+cnt.map((a,i)=>'<span>周'+weekdays[i]+'</span>'+a.map((n,j)=>{
    const mean=n/exposure[i],p=Number.isFinite(mean)?mean/peak:0;
    return '<div class="cell" tabindex="0" '+tooltip('周'+weekdays[i]+' '+j+' 时，'+fmt(n)+' 件 / '+exposure[i]+' 天，平均 '+fmt(mean)+' 件')+' style="background:'+(exposure[i]?'rgb('+[231-204*p,241-117*p,237-132*p].map(Math.round).join(",")+')':'#d8d8d8')+'"></div>';
  }).join("")).join("")+'</div><p class="note">浅 → 深：0 至 '+fmt(peak)+' 件 / 观测日。灰色表示无观测日。</p>';
}
function getFilter(){return Object.fromEntries(["start","end","borough","type"].map(k=>[k,$(k).value]))}
function scopeText(f){return [f.start+" 至 "+f.end,f.borough?district(f.borough):"全部行政区",f.type|| (f.noise?"名称含 Noise 的类别":"全部类别")].join(" · ")}
function months(sub,f){
  const hist=M.counts(sub,r=>r.date.slice(0,7));
  return [...new Set(M.dates(f.start,f.end).map(d=>d.slice(0,7)))].map(k=>[k,hist.get(k)||0]);
}
function deviations(as){
  const shown=as.slice(0,6),max=Math.abs(shown[0].score);
  return '<h3>偏离幅度前六位</h3><p class="note">中心线为历史基线；左侧减少，右侧增加。单位为稳健尺度倍数。</p><div class="deviations">'+shown.map(a=>{
    const pos=a.score>=0,w=Math.abs(a.score)*50/max;
    const text=a.date.slice(5)+" "+String(a.hour).padStart(2,"0")+":00",score=(pos?"+":"")+fmt(a.score);
    return '<div class="devrow"><span>'+text+'</span><span class="devplot" '+tooltip(text+" · 实际 "+a.actual+" 件 · 基线 "+fmt(a.baseline)+" 件")+'><i class="'+(pos?"pos":"neg")+'" style="left:'+(pos?50:50-w)+'%;width:'+w+'%"></i></span><b>'+score+'</b></div>';
  }).join("")+'</div>';
}
let peakEvidence=null;
function peakComparison(a,f){
  if(!peakEvidence||f.borough||f.type||f.noise||a.date!==peakEvidence.date||a.hour!==peakEvidence.hour)
    return '<p class="note" id="unverified">该范围和小时尚无可用的官方同口径核验。</p>';
  const {history,actual,baseline,mad,scale,score,retrieved,query}=peakEvidence;
  const sampleScale=Math.max(1,1.4826*a.mad,Math.sqrt(a.baseline));
  return '<section class="crosscheck"><h3>同窗复核：样本与官方判定'+(Math.abs(score)>=3?"一致":"不同")+'</h3>'+
    table(["来源","当时件数","历史中位数","MAD","尺度分母","偏离","|偏离| ≥ 3"],[
      ["镜像样本",a.actual,fmt(a.baseline),fmt(a.mad),sampleScale.toFixed(3),a.score.toFixed(3),"达到"],
      ["官方全市",actual,fmt(baseline),fmt(mad),scale.toFixed(3),score.toFixed(3),Math.abs(score)>=3?"达到":"未达到"]])+
    '<p class="note">全市全部类别 · 当地创建小时 '+a.hour+' 时。官方历史件数为 '+history.map(([day,n])=>day.slice(5)+" "+n+" 件").join("、")+'。分母取 1、1.4826 × MAD 和基线平方根的最大值。</p>'+
    '<p class="note">官方查询日期 '+esc(retrieved.slice(0,10))+'。<a href="'+esc(query)+'">查看 NYC Open Data 原查询</a></p></section>';
}
function alertView(as,f,interactive=true){
  if(!as.length)return empty("当前范围无达到规则阈值的小时。历史不足、基线不足和未越过阈值均可能产生此结果。");
  activeAlert=Math.min(activeAlert,as.length-1);
  const a=as[activeAlert],delta=a.actual-a.baseline;
  return '<label>选择候选小时 · 按偏离绝对值排序<select id="pickAlert">'+as.map((r,i)=>'<option '+(i===activeAlert?'selected':'')+' value="'+i+'">'+r.date+' '+r.hour+'时　'+fmt(r.actual)+' 件　偏离 '+fmt(r.score)+'</option>').join("")+'</select></label>'+peakComparison(a,f)+'<dl class="facts">'+[
    ["观察事实",a.date+" "+a.hour+" 时共 "+fmt(a.actual)+" 件，较基线"+(delta>=0?"增加 ":"减少 ")+fmt(Math.abs(delta))+" 件。"],
    ["统计证据","往前 "+a.previous.length+" 天同一小时依次有 "+a.previous.join("、")+" 件。基线 "+fmt(a.baseline)+"，MAD "+fmt(a.mad)+"，标准化偏离 "+fmt(a.score)+"。"],
    ["可能解释","报告行为、业务分类或实际服务需求变化均可能改变登记量。"],
    ["尚待验证","此处没有事件核查、登记渠道变更日志及独立测量资料。"],
    ["建议行动","核查该日占比较高的类别，回看同期登记与业务日志，由管理人员判断是否跟进。"]
  ].map(([k,v])=>'<dt>'+k+'</dt><dd>'+esc(v)+'</dd>').join("")+'</dl>'+(interactive?'<button class="inline" data-day="'+a.date+'">下钻至该日总览 →</button>':'')+deviations(as);
}
function durationView(sub){
  const all=M.durations(sub);
  if(!all.length)return empty("筛选范围内没有可计算时长的已结案记录。");
  const hist=M.rank(M.counts(sub,r=>r.type)).slice(0,8);
  const stats=hist.map(([k])=>{
    const ds=M.durations(sub.filter(r=>r.type===k)),q1=M.q(ds,.25),q3=M.q(ds,.75);
    return [k,ds.length,q1,M.q(ds,.5),q3,M.q(ds,.9),ds.length?ds.filter(n=>n>q3+1.5*(q3-q1)||n<q1-1.5*(q3-q1)).length:null];
  });
  const median=M.q(all,.5),p90=M.q(all,.9);
  const boundaries=[0,1,6,24,72,168,720,Infinity];
  const bins=boundaries.slice(1).map((hi,i)=>[(hi===Infinity?"≥720":boundaries[i]+"–<"+hi)+" 小时",all.filter(n=>n>=boundaries[i]&&n<hi).length]);
  const region=M.rank(M.counts(sub,r=>r.borough)).map(([b])=>{const ds=M.durations(sub.filter(r=>r.borough===b));return [district(b),ds.length,fmt(M.q(ds,.5)),fmt(M.q(ds,.9))]});
  return panel("结案时长分布","创建至结案的本地时钟差 · 有效 "+fmt(all.length)+" 件，中位数 "+fmt(median)+" 小时，P90 "+fmt(p90)+" 小时",bar(bins))+
    panel("分区比较","可选择同一类别以减少业务构成差异 · 单位为小时",table(["行政区","有效件","中位数","P90"],region))+
    panel("类别内四分位与尾部","按诉求量取前八类；超围点按类别内 Tukey 的 1.5 × 四分位距规则计算",table(["类别","有效件","Q1 / h","中位 / h","Q3 / h","P90 / h","超围点数"],stats.map(line=>line.map((v,i)=>i?fmt(v):v))),true);
}
function answer(plan,model=false){
  const pf={...plan.f},original=scopeText(pf);
  pf.start=pf.start<first?first:pf.start;pf.end=pf.end>last?last:pf.end;
  const method=model?'<p class="note">大模型解析 · 本地计算</p>':"";
  if(pf.start>pf.end)return '<div class="result"><strong>请求日期超出明细范围</strong>'+method+'<p>'+esc(original)+'</p><p>快照覆盖 '+first+' 至 '+last+'；命中 0 件。所请求时段缺少观测，无法判断当时登记量。</p></div>';
  const sub=M.filter(rows,pf);
  let result=empty(),name={borough:"分区计数",month:"按月计数",day:"逐日计数",alert:"同小时基线诊断",duration:"结案时长分布"}[plan.op];
  if(plan.op==="alert" && pf.start<=pf.end)result=alertView(M.alerts(rows,pf,first,last),pf,false);
  if(sub.length){
    if(plan.op==="borough")result=bar(M.rank(M.counts(sub,r=>r.borough)),"borough",false);
    if(plan.op==="month")result=trend(months(sub,pf),false)+(pf.start.slice(0,7)===pf.end.slice(0,7)?'<p class="note">当前记录只覆盖一个月份内的观测日，无法据此比较跨月变化。</p>':"");
    if(plan.op==="day"){const series=M.counts(sub,r=>r.date);result=trend(M.dates(pf.start,pf.end).map(d=>[d,series.get(d)||0]),false)}
    if(plan.op==="duration")result=durationView(sub);
  }
  return '<div class="result"><strong>'+esc(name)+'</strong>'+method+'<p>'+esc(original)+'</p><p class="note">来源 · '+esc(scope)+'，覆盖 '+first+' 至 '+last+'；命中 '+fmt(sub.length)+' 件。'+(pf.noise?' 类别匹配不区分大小写。':'')+'</p></div>'+result;
}
function queryResult(f){
  if(!queryText)return "";
  if(M.queryConflict(queryText,types))return empty("问句中的日期或类别条件冲突。请保留一组一致的范围后重新提交。");
  if(queryRequest)return empty("正在用大模型解析问句…");
  if(modelAnswer?.error)return empty(modelAnswer.error);
  if(modelAnswer?.plan)return answer(modelAnswer.plan,true);
  const plan=M.parse(queryText,f,types);
  return plan?answer(plan):empty("未识别问题或限定词。请选择上方模板，也可在模板前加行政区名称、年份或完整英文类别名。");
}
function clearModelQuery(){
  queryRequest?.abort();
  queryRequest=null;
  modelAnswer=null;
}
function changeQueryScope(){
  if(!queryRequest&&!modelAnswer)return;
  clearModelQuery();
  modelAnswer={error:"筛选条件已更新，请重新提交问句。"};
}
async function askQuestion(question){
  clearModelQuery();
  queryText=question.trim();
  activeAlert=0;
  $("question").value=queryText;
  const base=getFilter();
  const local=queryText&&M.parse(queryText,base,types);
  if(!queryText||!modelEnabled||local||M.queryConflict(queryText,types)){
    $("queryResult").innerHTML=queryResult(base);
    return;
  }
  if([...queryText].length>300){
    modelAnswer={error:"大模型问句最多支持 300 个字符，请缩短问句后重试。"};
    $("queryResult").innerHTML=queryResult(base);
    return;
  }
  const request=new AbortController();
  queryRequest=request;
  $("queryResult").innerHTML=queryResult(base);
  const serviceError="模型问数暂不可用。可以重试，或选择上方模板进行本地查询。";
  const timeout=setTimeout(()=>request.abort(),15000);
  let result;
  try{
    const response=await fetch("../api/query/interpret",{
      method:"POST",
      headers:{"Content-Type":"application/json"},
      body:JSON.stringify({question:queryText,base}),
      signal:request.signal
    });
    const data=await response.json();
    result=response.ok&&data.plan?{plan:data.plan}:{error:data.error||serviceError};
  }catch{
    result={error:serviceError};
  }finally{
    clearTimeout(timeout);
  }
  if(queryRequest!==request)return;
  queryRequest=null;
  modelAnswer=result;
  $("queryResult").innerHTML=queryResult(base);
}
let officialDaily=null,annualError="",sampleTitle="",sampleDefinitions="";
function annualView(){
  if(!officialDaily)return panel("年度参照暂不可用",annualError||"正在读取官方逐日汇总。","",true);
  const monthly=new Map(),mirror=M.counts(rows,r=>r.date);
  for(const [day,n] of officialDaily){
    const key=day.slice(0,7),m=monthly.get(key)||{total:0,days:0};
    m.total+=n;m.days++;monthly.set(key,m);
  }
  const window=officialDaily.filter(([day])=>day>=first&&day<=last);
  const total=officialDaily.reduce((sum,row)=>sum+row[1],0),windowN=window.reduce((sum,row)=>sum+row[1],0);
  const cards=[["全年官方诉求量",fmt(total),"件 · 全市全部类别"],["全年日均",fmt(total/officialDaily.length),"件 / 自然日"],["同期官方诉求量",fmt(windowN),first+" 至 "+last],["同期镜像样本量",fmt(rows.length),"件 · 较官方相差 "+fmt(rows.length-windowN)+" 件"]];
  const cardHtml='<div class="kpis wide">'+cards.map(([k,v,foot])=>'<div class="kpi"><strong>'+k+'</strong><b>'+v+'</b><small>'+foot+'</small></div>').join("")+'</div>';
  function monthBars(mean){
    const values=[...monthly].map(([k,m])=>[k,mean?m.total/m.days:m.total,m.days]);
    const max=Math.max(...values.map(r=>r[1]));
    return values.map(([k,v,days])=>'<div class="barrow annualbar '+(k===first.slice(0,7)?"sample-month":"")+'" tabindex="0" '+tooltip(k+" · "+days+" 天 · "+fmt(v)+(mean?" 件 / 日":" 件"))+'><span>'+Number(k.slice(5))+' 月'+(k===first.slice(0,7)?" ◆":"")+'</span><span class="track"><i class="fill" style="width:'+100*v/max+'%"></i></span><b>'+fmt(v)+'</b></div>').join("");
  }
  return cardHtml+panel("各月诉求总量","单位为件 · ◆ 表示镜像观测窗口所在月份",monthBars(false))+panel("各月日均诉求量","单位为件 / 自然日 · 各月分别除以当月天数",monthBars(true))+
    panel("同日期双源核对","两份数据的导出时间与筛选来源不同。逐日计数相符也不能证明记录、类别或状态逐条一致。",table(["创建日期","官方计数 / 件","镜像计数 / 件","镜像减官方 / 件"],window.map(([day,n])=>[day,fmt(n),fmt(mirror.get(day)||0),fmt((mirror.get(day)||0)-n)])),true)+
    '<button class="wide" data-tab="0">返回六日样本总览 →</button>';
}
function render(){
  $("tabs").innerHTML=tabs.map((name,i)=>'<button data-tab="'+i+'" aria-current="'+(tab===i)+'">'+name+'</button>').join("");
  const annual=tab===6;
  $("returnAtlas").href="./?"+new URLSearchParams(getFilter());
  for(const id of ["filters","kpis","notice"])$(id).hidden=annual;
  $("population").textContent=annual?"NYC Open Data 官方全年汇总 · 2025 年 · 全市全部类别":sampleTitle;
  $("definitions").textContent=annual?"年度参照读取已归档的官方创建日聚合。月总量按日加总，月日均除以当月自然日数。同期列固定取镜像的实际起止日期，当前样本筛选不改变全市官方口径。":sampleDefinitions;
  if(annual){$("view").innerHTML='<div class="grid">'+annualView()+'</div>';return}

  const f=getFilter(),valid=f.start>=first&&f.end<=last&&f.start<=f.end&&!!f.end;
  const sub=valid?M.filter(rows,f):[],ds=M.durations(sub),closed=sub.filter(r=>r.closed).length;
  $("notice").textContent=valid?"":"请在研究范围内选择起止日期，开始日期应早于或等于结束日期。";
  $("kpis").innerHTML=[["筛选诉求量",fmt(sub.length),"完整快照 "+fmt(rows.length)+" 件"],["已结案件数",fmt(closed),"占筛选记录 "+(sub.length?fmt(closed/sub.length*100)+"%":"—")],["结案时长中位数",fmt(M.q(ds,.5)),"小时 · 有效 "+fmt(ds.length)+" 件"],["结案时长 P90",fmt(M.q(ds,.9)),"小时 · 线性插值分位数"]].map(([a,b,c])=>'<div class="kpi"><strong>'+a+'</strong><b>'+b+'</b><small>'+c+'</small></div>').join("");

  let body="";
  if(!valid)body=panel("日期范围无效","修正日期或重置筛选。","",true);
  else if(tab===5){
    const examples=["各区诉求量","噪声逐日趋势","曼哈顿有哪些异常","结案耗时中位数"];
    const title=modelEnabled?"中文问数":"中文规则问数";
    const hint=modelEnabled?"优先匹配本地规则。未匹配时将问句和当前筛选发送给并行智算云解析，统计和绘图在本机完成。":"示例模板支持行政区、年份及完整英文类别名。上个月以当前筛选结束日期为锚点。";
    const example=modelEnabled?"例如：布鲁克林那几天的住宅噪声每天有多少？":"例如：2025 年哪些地区的噪声投诉数量较多？";
    const form='<form id="ask" class="qform"><input id="question" aria-label="中文数据问题" placeholder="'+esc(example)+'" value="'+esc(queryText)+'"><button>查询</button></form>';
    const templates='<div class="examples">'+examples.map(q=>'<button data-question="'+q+'">'+q+'</button>').join("")+'</div>';
    body=panel(title,hint,form+templates+'<div id="queryResult" aria-live="polite">'+queryResult(f)+'</div>',true);
  }else if(!sub.length&&tab!==4)body=panel("暂无匹配记录",scopeText(f),empty(),true);
  else{
    const bs=M.rank(M.counts(sub,r=>r.borough)),ts=M.rank(M.counts(sub,r=>r.type)),ms=months(sub,f);
    const short=M.dates(f.start,f.end).length<=45;
    const daily=M.counts(sub,r=>r.date);
    const tr=panel(short?"逐日诉求量":"月度诉求量","单位为件 · 点击数据点可按日期下钻",trend(short?M.dates(f.start,f.end).map(d=>[d,daily.get(d)||0]):ms));
    const boroughPanel=panel("行政区分布","单位为件 · 点击条形筛选行政区",bar(bs,"borough"));
    const typePanel=panel("主要诉求类别","按当前范围内登记件数排序 · 点击类别查看明细",bar(ts.slice(0,7),"type"));
    if(tab===0)body=tr+boroughPanel+typePanel+panel("周内与日内节奏","当地创建时刻 · 横轴为小时，纵轴为星期",heatmap(sub,f));
    if(tab===1){
      const dayCounts=M.counts(sub,r=>r.date),byDay=M.dates(f.start,f.end).map(d=>[d,dayCounts.get(d)||0]);
      const wk=byDay.filter(([d])=>![0,6].includes(new Date(d).getUTCDay())),we=byDay.filter(([d])=>[0,6].includes(new Date(d).getUTCDay()));
      const lastDay=byDay.at(-1),prior=M.shift(lastDay[0],-1),history=M.counts(M.filter(rows,{...f,start:"",end:""}),r=>r.date),priorN=history.get(prior)||0;
      const comp=prior<first?"前一日超出快照覆盖范围。":lastDay[0]+" 共 "+fmt(lastDay[1])+" 件；前一日 "+prior+" 共 "+fmt(priorN)+" 件，相差 "+fmt(lastDay[1]-priorN)+" 件。两日均采用当前地区和类别条件。";
      body=tr+panel("工作日与周末","按自然日数归一，节假日沿用星期分类",table(["时段","天数","件数","日均件数"],[[wk,"周一至周五"],[we,"周六及周日"]].map(([arr,label])=>{const total=arr.reduce((s,e)=>s+e[1],0);return [label,arr.length,fmt(total),fmt(total/arr.length)]})))+panel("与前一日比较","以筛选结束日为观察点，基准日允许位于筛选窗口之前。",'<p>'+esc(comp)+'</p>',true)+panel("星期 × 小时","单位为平均件数 / 观测日，悬停可查原始件数和分母",heatmap(sub,f),true);
    }
    if(tab===2)body=boroughPanel+typePanel+panel("各区类别构成","单元格为类别在区内的占比；类别取当前数量前六。分母为该区全部记录。",table(["类别",...bs.map(([b])=>district(b))],ts.slice(0,6).map(([t])=>[t,...bs.map(([b,n])=>fmt(100*sub.filter(r=>r.type===t&&r.borough===b).length/n)+"%")])),true);
    if(tab===3)body=durationView(sub);
    if(tab===4){const as=M.alerts(rows,f,first,last);body=panel("同小时异常候选","共 "+as.length+" 个小时超过阈值 · 当前行政区与类别 · 日期筛选保留此前基线",alertView(as,f),true)}
  }
  $("view").innerHTML='<div class="grid">'+body+'</div>';
}
function drill(field,value){if(field==="month" && value.length===10){$("start").value=$("end").value=value}
  else if(field==="month"){const days=M.dates(first,last).filter(d=>d.startsWith(value));$("start").value=days[0];$("end").value=days.at(-1)}
  else if(field==="day"){$("start").value=$("end").value=value;tab=0}
  else $(field).value=value;
  changeQueryScope();activeAlert=0;render();
}
document.addEventListener("click",e=>{
  const el=e.target.closest("[data-tab],[data-field],[data-month],[data-day],[data-question]");if(!el)return;
  if(el.dataset.tab!==undefined){
    tab=Number(el.dataset.tab);
    if(tab!==5&&queryRequest){
      clearModelQuery();
      modelAnswer={error:"已离开问数页，请重新提交问句。"};
    }
    activeAlert=0;render();
  }
  else if(el.dataset.question)askQuestion(el.dataset.question);
  else if(el.dataset.field)drill(el.dataset.field,el.dataset.value);
  else if(el.dataset.month)drill("month",el.dataset.month);
  else if(el.dataset.day)drill("day",el.dataset.day);
});
document.addEventListener("keydown",e=>{if(e.target.dataset.month&&["Enter"," "].includes(e.key)){e.preventDefault();drill("month",e.target.dataset.month)}});
document.addEventListener("submit",e=>{e.preventDefault();if(e.target.id==="ask")askQuestion($("question").value)});
document.addEventListener("change",e=>{if(e.target.id==="pickAlert"){activeAlert=Number(e.target.value);render()}});
function tip(e){const el=e.target.closest("[data-tip]"),t=$("tip");if(!el){t.hidden=true;return}t.hidden=false;t.textContent=el.dataset.tip;
  const r=el.getBoundingClientRect();t.style.left=Math.max(3,Math.min(innerWidth-t.offsetWidth-5,(e.clientX||r.left)+9))+"px";t.style.top=Math.max(2,Math.min(innerHeight-t.offsetHeight-3,(e.clientY||r.top)+10))+"px"}
document.addEventListener("pointermove",tip);document.addEventListener("focusin",tip);document.addEventListener("pointerout",()=>$("tip").hidden=true);document.addEventListener("focusout",()=>$("tip").hidden=true);
$("methodBtn").onclick=()=>{$("methods").open=true;$("methods").scrollIntoView({behavior:"smooth"})};
async function init(){
  const configRequest=new AbortController();
  const configTimeout=setTimeout(()=>configRequest.abort(),2500);
  const modelConfig=fetch("../api/query/config",{signal:configRequest.signal})
    .then(response=>response.ok?response.json():null)
    .catch(()=>null)
    .finally(()=>clearTimeout(configTimeout));
  const res=await fetch("../data/processed/records.json");if(!res.ok)throw Error("records.json "+res.status);rows=await res.json();
  if(!rows.length)throw Error("快照为空");
  const days=[...new Set(rows.map(r=>r.date))].sort();first=days[0];last=days.at(-1);
  const config=await fetch("scope.json");if(config.ok){coverage=await config.json();scope=coverage.label;first=coverage.first||first;last=coverage.last||last}
  sampleTitle=scope+" · "+first+" 至 "+last+" · "+fmt(rows.length)+" 件";
  types=[...new Set(rows.map(r=>r.type))].sort();$("type").innerHTML='<option value="">全部类别</option>'+choices(types);
  $("borough").innerHTML='<option value="">全部行政区</option>'+choices([...new Set(rows.map(r=>r.borough))].sort(),district);
  for(const k of ["start","end"]){$(k).min=first;$(k).max=last}
  $("filters").onchange=()=>{changeQueryScope();activeAlert=0;render()};
  $("reset").onclick=()=>{$("start").value=first;$("end").value=last;$("borough").value=$("type").value="";activeAlert=0;queryText="";clearModelQuery();render()};
  modelEnabled=(await modelConfig)?.enabled===true;
  sampleDefinitions=scope+"。件数为当前记录数。结案和有效时长以数据字典的字段条件为准，未结案及无效时长不参与分位数。时长单位为小时。行政区计数缺少人口分母。异常基线为前七天同一小时计数的中位数，至少三日且基线至少五件。偏离分母取 1、1.4826 × MAD 与基线平方根的最大值，绝对偏离达到 3 时进入人工复核。短窗基线无法控制周周期，多次筛查可能误报。问数优先匹配本机模板，统计查询只读。";
  $("reset").click();
  const params=new URLSearchParams(location.search);
  for(const key of ["borough","type"]){
    const value=params.get(key);
    if(value && Array.from($(key).options).some(o=>o.value===value))$(key).value=value;
  }
  for(const key of ["start","end"]){
    if(days.includes(params.get(key)))$(key).value=params.get(key);
  }
  if(params.size)render();
  try {
    const response=await fetch("../data/supplemental/official_daily_2025.json");
    if(!response.ok)throw Error("HTTP "+response.status);
    const source=await response.json(),days=M.dates("2025-01-01","2025-12-31");
    const parsed=source.rows.map(r=>[r.day.slice(0,10),Number(r.n)]).sort((a,b)=>a[0].localeCompare(b[0]));
    if(parsed.length!==days.length||parsed.some(([d,n],i)=>d!==days[i]||!Number.isSafeInteger(n)||n<0))throw Error("日序列完整性校验失败");
    officialDaily=parsed;
  }catch(err){annualError="无法载入或核验官方汇总："+err.message}
  try{
    const response=await fetch("../data/supplemental/peak_check.json");
    if(!response.ok)throw Error("missing check");
    const source=await response.json(),url=new URL(source.query);
    const scope=url.searchParams.get("$where")||"",match=scope.match(/date_extract_hh\(created_date\)\s*=\s*(\d+)/i);
    const points=source.rows.map(r=>[r.day.slice(0,10),Number(r.n)]).sort((a,b)=>a[0].localeCompare(b[0]));
    const [date,actual]=points.at(-1),history=points.slice(0,-1);
    if(url.origin!=="https://data.cityofnewyork.us"||!match||history.length<3||history.length>7||history.some(([d],i)=>d!==M.shift(date,i-history.length))||points.some(([,n])=>!Number.isSafeInteger(n)||n<0))throw Error("bad check");
    const baseline=M.q(history.map(row=>row[1]).sort((a,b)=>a-b),.5),mad=M.q(history.map(row=>Math.abs(row[1]-baseline)).sort((a,b)=>a-b),.5);
    const scale=Math.max(1,1.4826*mad,Math.sqrt(baseline)),score=(actual-baseline)/scale;
    if(baseline<5||Math.abs(score-source.official_score)>1e-8)throw Error("inconsistent score");
    peakEvidence={date,hour:Number(match[1]),history,actual,baseline,mad,scale,score,retrieved:source.retrieved,query:url.href};
  }catch{peakEvidence=null}
  if([4,5,6].includes(tab))render();
}
init().catch(err=>{$("notice").textContent="无法载入本地数据："+err.message+"。请从项目根目录启动 HTTP 服务后访问 /app/。"});

