"use strict";
const M = (() => {
  const DAY = 86400000;
  const districts = {BRONX:"布朗克斯",BROOKLYN:"布鲁克林",MANHATTAN:"曼哈顿",QUEENS:"皇后区","STATEN ISLAND":"斯塔滕岛",UNSPECIFIED:"未指定",UNKNOWN:"未知"};
  const iso = n => new Date(n).toISOString().slice(0,10);
  const shift = (date,days) => iso(Date.parse(date)+days*DAY);
  const dates = (a,b) => {
    const out=[];
    for(let n=Date.parse(a);n<=Date.parse(b);n+=DAY) out.push(iso(n));
    return out;
  };
  function counts(rows,key) {
    const out=new Map();
    for (const row of rows){const k=key(row);out.set(k,(out.get(k)||0)+1)}
    return out;
  }
  const rank = hist => [...hist].sort((a,b)=>b[1]-a[1]||String(a[0]).localeCompare(String(b[0])));
  const q = (sorted,p) => {
    if(!sorted.length)return null;
    const x=(sorted.length-1)*p,i=Math.floor(x);
    return sorted[i]+(x-i)*(sorted[Math.min(i+1,sorted.length-1)]-sorted[i]);
  };
  const durations = rows => rows.filter(r=>r.closed && Number.isFinite(r.hours)&&r.hours>=0).map(r=>r.hours).sort((a,b)=>a-b);
  const filter = (rows,f) => rows.filter(r=>(!f.borough||r.borough===f.borough)&&(!f.type||r.type===f.type)&&(!f.noise||/noise/i.test(r.type))&&(!f.start||r.date>=f.start)&&(!f.end||r.date<=f.end));
  function alerts(rows,f,first,last) {
    const hist=counts(filter(rows,{...f,start:"",end:""}),r=>r.date+"|"+r.hour), result=[];
    for(const date of dates(f.start>first?f.start:first,f.end<last?f.end:last)){
      for(let hour=0;hour<24;hour++){
        const previous=[];
        for(let k=1;k<=7;k++){
          const d=shift(date,-k);
          if(d>=first)previous.push(hist.get(d+"|"+hour)||0);
        }
        if(previous.length<3)continue;
        const baseline=q(previous.slice().sort((a,b)=>a-b),.5);
        if(baseline<5)continue;
        const mad=q(previous.map(n=>Math.abs(n-baseline)).sort((a,b)=>a-b),.5);
        const scale=Math.max(1.4826*mad,Math.sqrt(baseline),1),actual=hist.get(date+"|"+hour)||0;
        const score=(actual-baseline)/scale;
        if(Math.abs(score)>=3)result.push({date,hour,actual,baseline,mad,score,previous});
      }
    }
    return result.sort((a,b)=>Math.abs(b.score)-Math.abs(a.score)||a.date.localeCompare(b.date));
  }
  const explicitType = (question,types) => types.slice().sort((a,b)=>b.length-a.length)
    .find(t=>question.toLowerCase().includes(t.toLowerCase()));
  const hasConflictingScope = (question,exact) =>
    (question.includes("噪声") && exact && !/noise/i.test(exact)) ||
    (question.includes("上个月") && /20\d{2}\s*年/.test(question));
  const queryConflict = (question,types) => Boolean(hasConflictingScope(question,explicitType(question,types)));
  function parse(question,base,types) {
    let s=question.trim(), f={...base}, op="";
    // Only documented full templates are accepted; unknown qualifiers cannot silently disappear.
    const borough=Object.entries(districts).find(([key,label])=>s.includes(label)||s.toUpperCase().includes(key.toUpperCase()));
    if(borough){s=s.replace(borough[1],"").replace(new RegExp(borough[0],"i"),"");f.borough=borough[0]}
    const exact=explicitType(s,types);
    if(hasConflictingScope(s,exact))return null;
    if(exact){const pos=s.toLowerCase().indexOf(exact.toLowerCase());s=s.slice(0,pos)+s.slice(pos+exact.length);f.type=exact}
    if(s.includes("噪声")){
      s=s.replace("噪声","");f.noise=true;
    }
    const year=s.match(/(20\d{2})\s*年/);
    if(year){s=s.replace(year[0],"");f.start=year[1]+"-01-01";f.end=year[1]+"-12-31"}
    if(s.includes("上个月")){const anchor=new Date(base.end+"T00:00:00Z");anchor.setUTCDate(1);f.end=shift(iso(anchor),-1);f.start=f.end.slice(0,7)+"-01";s=s.replace("上个月","")}
    s=s.replace(/[？?，,。\s]/g,"");
    if(/^(哪些地区的?投诉数量较多|各区诉求量|的?行政区分布)$/.test(s))op="borough";
    if(/^(的?逐日趋势|每日诉求量)$/.test(s))op="day";
    if(/^(的?月度趋势|在不同月份有什么变化|各月诉求量)$/.test(s))op="month";
    if(/^(有哪些值得关注的异常|有哪些异常|的?异常日期)$/.test(s))op="alert";
    if(/^(的?结案时长|的?结案耗时中位数)$/.test(s))op="duration";
    return op?{op,f}:null;
  }
  return {districts,iso,shift,dates,counts,rank,q,durations,filter,alerts,parse,queryConflict};
})();
if(typeof module!=="undefined")module.exports=M;

