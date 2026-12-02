/* All fixtures in this file are synthetic and never imported by the application. */
const test=require("node:test"), assert=require("node:assert/strict"), M=require("../app/metrics.js");
const ref={start:"2025-08-01",end:"2025-08-10",borough:"",type:""};
const fixtures=Array.from({length:10},(_,i)=>Array.from({length:i===9?24:8},()=>({date:M.shift(ref.start,i),hour:10,borough:"QUEENS",type:"Noise - Residential",closed:true,hours:1}))).flat();
test("date, district and category intersection and empty result",()=>{
  assert.equal(M.filter(fixtures,{...ref,start:ref.end,type:"Noise - Residential",borough:"QUEENS"}).length,24);
  assert.equal(M.filter(fixtures,{...ref,borough:"BRONX"}).length,0);
});
test("reject missing, negative and unclosed durations, preserve zero",()=>{
  const ds=M.durations([{closed:true,hours:0},{closed:true,hours:null},{closed:false,hours:8},{closed:true,hours:-1},{closed:true,hours:4}]);
  assert.deepEqual(ds,[0,4]);assert.equal(M.q(ds,.5),2);
});
test("trailing same hour history survives date restriction; no cold-start alerts",()=>{
  const a=M.alerts(fixtures,{...ref,start:ref.end},ref.start,ref.end);
  assert.equal(a.length,1);assert.equal(a[0].actual,24);assert.equal(a[0].baseline,8);assert.deepEqual(a[0].previous,Array(7).fill(8));
  assert.deepEqual(M.alerts(fixtures,{...ref,end:M.shift(ref.start,2)},ref.start,ref.end),[]);
});
test("parse exact templates, year, previous calendar month, noisy unsupported text",()=>{
  const ex=M.parse("2025 年哪些地区的噪声投诉数量较多？",ref,[]);assert.equal(ex.op,"borough");assert.equal(ex.f.noise,true);
  assert.equal(M.parse("Noise - Residential噪声逐日趋势",ref,["Noise - Residential"]).f.type,"Noise - Residential");
  assert.equal(M.parse("Illegal Parking噪声各区诉求量",ref,["Illegal Parking"]),null);
  assert.equal(M.parse("2024年上个月各区诉求量",ref,[]),null);
  const last=M.parse("曼哈顿上个月有哪些值得关注的异常？",ref,[]);assert.equal(last.op,"alert");assert.equal(last.f.borough,"MANHATTAN");assert.equal(last.f.start,"2025-07-01");assert.equal(last.f.end,"2025-07-31");
  assert.equal(M.parse("天气原因造成多少投诉？",ref,[]),null);
  assert.equal(M.parse("不存在的地区各区诉求量",ref,[]),null);
  assert.equal(M.parse("Noise - Residential在不同月份有什么变化",ref,["Noise - Residential"]).f.type,"Noise - Residential");
});
test("recognized conflicts can be stopped before optional model interpretation",()=>{
  const types=["Noise","Noise - Residential","Illegal Parking"];
  assert.equal(M.queryConflict("2024年上个月各区诉求量",types),true);
  assert.equal(M.queryConflict("Illegal Parking噪声各区诉求量",types),true);
  assert.equal(M.queryConflict("Noise - Residential噪声各区诉求量",types),false);
  assert.equal(M.queryConflict("住宅噪声投诉在各区是怎么分布的？",types),false);
});

