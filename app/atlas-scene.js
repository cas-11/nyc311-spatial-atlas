/* Local orthographic map, with coordinates in km east/north of (-74, 40.72).
   The camera projects actual x/y/z vertices. Roof elevation uses metres from
   the source. Grid z is a fixed linear drawing scale for request counts. */
(() => {
  "use strict";

  const BANDS = [
    {min:0, label:"0", color:"#50676e"},
    {min:1, label:"1–24", color:"#48888e"},
    {min:25, label:"25–99", color:"#44a49e"},
    {min:100, label:"100–249", color:"#62c0a9"},
    {min:250, label:"250–499", color:"#97d5ae"},
    {min:500, label:"≥500", color:"#d2edac"}
  ];
  const HALF_WIDTH = 0.84; // Leave a small gap between adjacent 2 km cells.
  const COUNT_SCALE = 0.006;
  const RAD = Math.PI/180;
  const START_ANGLE = -15*RAD;
  const START_PITCH = 43*RAD;
  const GOLD = "#ffcf72";
  const NAMES = {
    MANHATTAN:["曼哈顿",-73.968,40.799,-1],
    BRONX:["布朗克斯",-73.87,40.871,1],
    BROOKLYN:["布鲁克林",-73.979,40.626,-1],
    QUEENS:["皇后区",-73.771,40.718,1],
    "STATEN ISLAND":["斯塔滕岛",-74.156,40.568,-1]
  };
  const clamp = (value,min,max) => Math.max(min,Math.min(max,value));
  const finite = Number.isFinite;
  const reduced = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  function colorFor(n) {
    for(let i=BANDS.length-1;i>=1;i--) if(n>=BANDS[i].min)return BANDS[i].color;
    return BANDS[0].color;
  }
  function shade(hex,factor) {
    const n=parseInt(hex.slice(1),16);
    return "rgb("+[n>>16,(n>>8)&255,n&255].map(c=>Math.round(c*factor)).join(",")+")";
  }
  function bounds(features) {
    let x0=Infinity,x1=-Infinity,y0=Infinity,y1=-Infinity;
    for(const f of features) for(const polygon of f.polygons) for(const [x,y] of polygon[0] || []) {
      x0=Math.min(x,x0);x1=Math.max(x,x1);y0=Math.min(y,y0);y1=Math.max(y,y1);
    }
    return finite(x0) && finite(y0) ? {x:(x0+x1)/2,y:(y0+y1)/2,w:Math.max(.02,x1-x0),h:Math.max(.02,y1-y0)} : null;
  }
  // Fit in projected space: the southwest corner extends farther left after
  // rotation, especially in portrait layouts. Use a fixed frame for all dates.
  function fitFrame(features,yaw,pitch,useRoofs) {
    const c=Math.cos(yaw),s=Math.sin(yaw),p=Math.sin(pitch),v=Math.cos(pitch);
    let left=Infinity,right=-Infinity,bottom=Infinity,top=-Infinity;
    for(const f of features)for(const poly of f.polygons)for(const [x,y] of poly[0]){
      const u=x*c-y*s,far=(x*s+y*c)*p;
      left=Math.min(left,u);right=Math.max(right,u);
      bottom=Math.min(bottom,far);top=Math.max(top,far+(useRoofs?f.h/1000:0)*v);
    }
    if(!finite(left))return {x:0,y:0,w:53,h:45};
    const u=(left+right)/2,far=(bottom+top)/(2*p);
    return {x:u*c+far*s,y:-u*s+far*c,w:right-left+(useRoofs?.01:3),h:top-bottom+(useRoofs?.01:4)};
  }
  function onCanvas(poly,x,y) {
    let hit=false;
    for(let i=0,j=poly.length-1;i<poly.length;j=i++) {
      const a=poly[i],b=poly[j];
      if((a[1]>y)!==(b[1]>y) && x<(b[0]-a[0])*(y-a[1])/(b[1]-a[1])+a[0])hit=!hit;
    }
    return hit;
  }
  function usable(feature) {
    return Array.isArray(feature?.polygons) && feature.polygons.length>0 && feature.polygons.every(p=>
      Array.isArray(p) && p.length>0 && p.every(r=>Array.isArray(r) && r.length>=3 &&
        r.every(v=>Array.isArray(v) && v.length>=2 && finite(v[0]) && finite(v[1]))));
  }
  function pathOf(ctx,polygons) {
    ctx.beginPath();
    for(const ring of polygons) {
      if(!ring.length)continue;
      ctx.moveTo(ring[0][0],ring[0][1]);
      for(let i=1;i<ring.length;i++)ctx.lineTo(ring[i][0],ring[i][1]);
      ctx.closePath();
    }
  }

  function AtlasScene(canvas,geo,onPick,onBuildingPick) {
    const ctx=canvas.getContext("2d",{alpha:false});
    if(!ctx)throw Error("浏览器无法创建绘图画布，请查阅空间统计表。");
    const land=(Array.isArray(geo?.land)?geo.land:[]).filter(usable);
    const buildings=(Array.isArray(geo?.buildings)?geo.buildings:[]).filter(f=>usable(f)&&finite(f.h)&&f.h>0);
    const city=bounds(land);
    const blocks=bounds(buildings);
    const boroughs=new Map(land.map(f=>[f.borough,bounds([f])]));
    const cityFrame=city || {x:0,y:0,w:56,h:55};
    const frames={
      "3d":fitFrame(land,START_ANGLE,START_PITCH,false),
      "2d":fitFrame(land,0,Math.PI/2,false),
      buildings:fitFrame(buildings,START_ANGLE,START_PITCH,true)
    };
    const observer=new ResizeObserver(()=>schedule());
    const controller=new AbortController();
    const eventOptions={signal:controller.signal};
    canvas.style.touchAction="none";
    if(!canvas.hasAttribute("tabindex"))canvas.tabIndex=0;
    if(!canvas.hasAttribute("aria-label"))canvas.setAttribute("aria-label","纽约空间沙盘。方向键旋转或平移，加减号缩放，Home 返回总览。");
    let state={mode:"3d",cells:[],selected:null,borough:""};
    let cam={x:frames["3d"].x,y:frames["3d"].y,zoom:1,yaw:START_ANGLE,pitch:START_PITCH,dx:0,dy:0};
    let w=0,h=0,scale=1,px=1,trig={},anim=null,raf=0,closed=false;
    let hits=[],shownBuildings=0,frameMs=0,localPick=null,hover=null;
    const pointers=new Map();
    let drag=null,pinch=null;
    function schedule() {
      if(!closed && !raf)raf=requestAnimationFrame(tick);
    }
    function tick(now) {
      raf=0;
      if(anim) {
        const t=clamp((now-anim.start)/anim.duration,0,1);
        const eased=1-(1-t)**3;
        for(const k of Object.keys(anim.to))cam[k]=anim.from[k]+(anim.to[k]-anim.from[k])*eased;
        if(t===1)anim=null;
      }
      draw();
      if(anim)schedule();
    }
    function move(next,smooth=true) {
      if(smooth && !reduced())anim={from:{...cam},to:next,start:performance.now(),duration:290};
      else {anim=null;Object.assign(cam,next);}
      schedule();
    }
    function frame() {return frames[state.mode];}
    function reset(smooth=true) {
      const f=frame();
      move({x:f.x,y:f.y,zoom:1,yaw:state.mode==="2d"?0:START_ANGLE,
        pitch:state.mode==="2d"?Math.PI/2:START_PITCH,dx:0,dy:0},smooth);
    }
    function project(x,y,z=0) {
      const dx=x-cam.x,dy=y-cam.y;
      const right=dx*trig.c-dy*trig.s,far=dx*trig.s+dy*trig.c;
      return [w*.50+cam.dx+right*scale,h*.50+cam.dy-(far*trig.p+z*trig.v)*scale];
    }
    function depth(x,y) {return x*trig.s+y*trig.c;}
    function drawLine(a,b,color,width=1) {
      ctx.beginPath();ctx.moveTo(...a);ctx.lineTo(...b);ctx.strokeStyle=color;ctx.lineWidth=width;ctx.stroke();
    }
    function face(p,fill,edge,width=.65) {
      pathOf(ctx,[p]);ctx.fillStyle=fill;ctx.fill();
      if(edge){ctx.strokeStyle=edge;ctx.lineWidth=width;ctx.stroke();}
    }
    function baseMap() {
      const bg=ctx.createLinearGradient(0,0,w,h);
      bg.addColorStop(0,"#132c39");bg.addColorStop(.65,"#183948");bg.addColorStop(1,"#102b3b");
      ctx.fillStyle=bg;ctx.fillRect(0,0,w,h);
      const step=state.mode==="buildings"?.2:5;
      const r=Math.min(300,(w+h+Math.abs(cam.dx)+Math.abs(cam.dy))/(scale*Math.max(.35,trig.p)));
      const col="rgba(151,190,194,.13)";
      for(let x=Math.floor((cam.x-r)/step)*step;x<=cam.x+r;x+=step)
        drawLine(project(x,cam.y-r),project(x,cam.y+r),col,.65);
      for(let y=Math.floor((cam.y-r)/step)*step;y<=cam.y+r;y+=step)
        drawLine(project(cam.x-r,y),project(cam.x+r,y),col,.65);
      for(const f of land) {
        const selected=!!state.borough && state.borough===f.borough;
        for(const poly of f.polygons) {
          const sheet=poly.map(r=>r.map(([x,y])=>project(x,y)));
          pathOf(ctx,sheet);
          ctx.fillStyle=selected?"#71827b":state.mode==="buildings"?"#405963":"#536972";ctx.fill("evenodd");
          ctx.strokeStyle=selected?"#e1c788":"#9cb5b2";ctx.lineWidth=selected?1.5:.9;ctx.stroke();
        }
      }
    }
    function walls(ring,top,ground,color,outline,width) {
      const sides=[];
      for(let i=0;i<ring.length;i++) {
        const j=(i+1)%ring.length;
        if(ring[i][0]===ring[j][0] && ring[i][1]===ring[j][1])continue;
        sides.push({i,j,d:depth(ring[i][0]+ring[j][0],ring[i][1]+ring[j][1])});
      }
      sides.sort((a,b)=>b.d-a.d);
      for(const {i,j} of sides) {
        const pts=[ground[i],ground[j],top[j],top[i]];
        const dx=ring[j][0]-ring[i][0],dy=ring[j][1]-ring[i][1];
        const tone=Math.abs(dx)/Math.max(.00001,Math.hypot(dx,dy));
        face(pts,shade(color,.52+.23*tone),outline,width);
      }
    }
    function drawCells() {
      const sequence=state.cells.slice().sort((a,b)=>depth(b.x,b.y)-depth(a.x,a.y));
      for(const c of sequence) {
        const z=state.mode==="2d"?0:COUNT_SCALE*c.n;
        const [cx,cy]=project(c.x,c.y);
        const radius=scale*1.6;
        if(cx < -radius || cx > w+radius || cy < -radius || cy-z*scale > h+radius)continue;
        const x=c.x,y=c.y,b=HALF_WIDTH;
        const ring=[[x-b,y-b],[x+b,y-b],[x+b,y+b],[x-b,y+b]];
        const bottom=ring.map(([a,d])=>project(a,d)),top=ring.map(([a,d])=>project(a,d,z));
        const selected=c.id===state.selected,highlight=selected||c.id===hover;
        const tint=colorFor(c.n);
        const outline=highlight?GOLD:"rgba(20,56,63,.60)";
        if(z>0)walls(ring,top,bottom,tint,outline,highlight?1.4:.5);
        face(top,tint,highlight?GOLD:state.mode==="2d"?"#94adaa":"#a1c4ba",highlight?2.4:.60);
        const faces=[top];
        if(z>0)for(let i=0;i<4;i++){const j=(i+1)%4;faces.push([top[i],bottom[i],bottom[j],top[j]]);}
        hits.push({id:c.id,faces,center:project(x,y,z),c});
      }
    }
    const buildingObjects=buildings.map(b=>({b,box:bounds([b])}));
    function drawBuildings() {
      const items=buildingObjects.slice().sort((a,b)=>depth(b.box.x,b.box.y)-depth(a.box.x,a.box.y));
      // Muted cast shadows anchor roof prisms to the common ground plane.
      ctx.fillStyle="rgba(15,34,41,.28)";
      for(const {b} of items)for(const rings of b.polygons) {
        const shadow=rings.map(r=>r.map(([x,y])=>project(x+b.h*.00020,y-b.h*.00012)));
        pathOf(ctx,shadow);ctx.fill("evenodd");
      }
      for(const {b} of items) {
        let visible=false;
        for(const rings of b.polygons) {
          const top=rings.map(r=>r.map(([x,y])=>project(x,y,b.h/1000)));
          const bottom=rings.map(r=>r.map(([x,y])=>project(x,y)));
          const all=top[0].concat(bottom[0]);
          if(all.every(p=>p[0]<0)||all.every(p=>p[0]>w)||all.every(p=>p[1]<0)||all.every(p=>p[1]>h))continue;
          visible=true;
          const selected=localPick===b.id;
          for(let i=0;i<rings.length;i++)walls(rings[i],top[i],bottom[i],"#dbd4bd",selected?GOLD:"#62727a",selected?1:.5);
          pathOf(ctx,top);ctx.fillStyle=selected?"#ffe0a1":"#dedcca";ctx.fill("evenodd");
          ctx.strokeStyle=selected?GOLD:"#889797";ctx.lineWidth=selected?2:.65;ctx.stroke();
          const wallsOnScreen=[];
          for(let part=0;part<rings.length;part++){
            const lo=bottom[part],hi=top[part];
            for(let i=0;i<lo.length;i++){
              const j=(i+1)%lo.length;
              wallsOnScreen.push([lo[i],lo[j],hi[j],hi[i]]);
            }
          }
          hits.push({id:b.id,faces:top,wallsOnScreen,b});
        }
        if(visible)shownBuildings++;
      }
    }
    function tag(text,ax,ay,direction,selected=false,offset=10) {
      ctx.font="bold 11px 'Microsoft YaHei',Arial,sans-serif";
      const boxW=ctx.measureText(text).width+12;
      let x=direction>0?ax+offset:ax-offset-boxW;
      x=clamp(x,5,Math.max(5,w-boxW-5));
      const y=clamp(ay-9,30,h-37);
      drawLine([ax,ay],[direction>0?x:x+boxW,y+9],selected?GOLD:"#b4c3bd",.9);
      ctx.fillStyle="rgba(15,38,48,.91)";ctx.fillRect(x,y,boxW,18);
      ctx.fillStyle=selected?GOLD:"#e3eae0";ctx.textBaseline="middle";ctx.textAlign="left";ctx.fillText(text,x+6,y+9);
    }
    function labels() {
      if(state.mode==="buildings"){
        const item=buildingObjects.find(o=>o.b.id===localPick);
        if(item) {
          const p=project(item.box.x,item.box.y,item.b.h/1000);
          if(p[0]>=0&&p[0]<w&&p[1]>=0&&p[1]<h)tag("DOITT "+item.b.id+" · 屋顶高 "+item.b.h.toFixed(1)+" m",...p,1,true);
        }
        return;
      }
      for(const [f,[name,lon,lat,side]] of Object.entries(NAMES)) {
        if(!boroughs.has(f))continue;
        const p=project((lon+74)*111.195*Math.cos(40.72*RAD),(lat-40.72)*111.195);
        if(p[0]<10||p[0]>w-10||p[1]<26||p[1]>h-34)continue;
        // Keep the annotation away from the cell interior at city scale.
        tag(name,...p,side,state.borough===f,cam.zoom<=1.4?(w<420?11:23):9);
      }
      const selected=hits.find(o=>o.id===state.selected);
      if(selected)tag(selected.id+" · "+selected.c.n+" 件",...selected.center,1,true,16);
    }
    function instruments() {
      const k=clamp(w*.10,36,75)/scale;
      const km=[.01,.02,.05,.1,.2,.5,1,2,5,10,20,50].filter(i=>i<=k).pop()||.01;
      // Scale applies to the screen-right direction in the local horizontal plane.
      const x=15,y=h-15,len=km*scale;
      drawLine([x,y],[x+len,y],"#e3e9df",1.4);
      for(const xx of [x,x+len])drawLine([xx,y-4],[xx,y+1],"#e3e9df",1.4);
      ctx.fillStyle="#e3e9df";ctx.font="10px Arial,sans-serif";ctx.textAlign="left";ctx.textBaseline="bottom";
      ctx.fillText(km>=1?km+" km":Math.round(km*1000)+" m",x,y-5);
      const nx=-trig.s,ny=-trig.c*trig.p,mag=Math.hypot(nx,ny);
      const bx=w-28,by=33,dx=nx/mag,dy=ny/mag;
      face([[bx+dx*10,by+dy*10],[bx-dx*4-dy*3.8,by-dy*4+dx*3.8],[bx,by],[bx-dx*4+dy*3.8,by-dy*4-dx*3.8]],"#e6ede2");
      ctx.fillStyle="#e3e9df";ctx.textAlign="center";ctx.fillText("N",bx,by-12);
      if(state.mode!=="buildings" && w>=265){
        const bands=state.cells.some(c=>c.n===0)?BANDS:BANDS.slice(1),bw=w<380?15:21;
        const bx=w-16-bw*bands.length,by=h-14;
        bands.forEach((band,i)=>{ctx.fillStyle=band.color;ctx.fillRect(bx+bw*i,by,bw-1,4);});
        ctx.fillStyle="#e3e9df";ctx.textAlign="left";
        ctx.fillText(String(bands[0].min),bx,by-3);ctx.textAlign="right";ctx.fillText("≥500 件",w-16,by-3);
      }
    }
    function draw() {
      if(closed)return;
      const start=performance.now(),rect=canvas.getBoundingClientRect();
      w=rect.width;h=rect.height;
      if(w<2 || h<2)return;
      px=Math.min(2,window.devicePixelRatio||1);
      const pw=Math.round(w*px),ph=Math.round(h*px);
      if(canvas.width!==pw||canvas.height!==ph){canvas.width=pw;canvas.height=ph;}
      ctx.setTransform(px,0,0,px,0,0);
      const f=frame();
      scale=cam.zoom*Math.min((w*.92)/f.w,(h*.84)/f.h);
      trig={s:Math.sin(cam.yaw),c:Math.cos(cam.yaw),p:Math.sin(cam.pitch),v:Math.cos(cam.pitch)};
      hits=[];shownBuildings=0;
      ctx.lineJoin="round";
      baseMap();
      if(state.mode==="buildings")drawBuildings();else drawCells();
      labels();instruments();
      if(!city || (state.mode==="buildings" && !blocks) || (state.mode!=="buildings" && !state.cells.length)){
        const message=!city?"岸线资料未载入":state.mode==="buildings"?"该窗口尚无有效建筑高度":"当前筛选无可定位网格";
        ctx.font="13px 'Microsoft YaHei',sans-serif";ctx.textAlign="center";ctx.textBaseline="middle";
        const bw=ctx.measureText(message).width+24;ctx.fillStyle="#183240";ctx.fillRect((w-bw)/2,h*.46-14,bw,28);
        ctx.fillStyle="#f0e2b5";ctx.fillText(message,w/2,h*.46);
      }
      frameMs=performance.now()-start;
    }
    function update(next) {
      const last=state.mode;
      state={...state,...next};
      if(!["2d","3d","buildings"].includes(state.mode))state.mode="2d";
      state.cells=(Array.isArray(state.cells)?state.cells:[]).filter(c=>typeof c?.id==="string" && finite(c.x) && finite(c.y) && Number.isSafeInteger(c.n) && c.n>=0);
      if(last!==state.mode) {
        hover=null;localPick=null;
        if(last==="buildings"||state.mode==="buildings"||(cam.zoom===1&&!cam.dx&&!cam.dy))reset(false);
        else move({pitch:state.mode==="2d"?Math.PI/2:START_PITCH,yaw:state.mode==="2d"?0:START_ANGLE},false);
      }
      schedule();
    }
    function zoom(factor) {if(finite(factor)&&factor>0)move({zoom:clamp(cam.zoom*factor,.5,14)},false);}
    function rotate(angle) {if(finite(angle))move({yaw:(cam.yaw+angle)%(2*Math.PI)},false);}
    function pan(dx,dy) {if(finite(dx)&&finite(dy))move({dx:clamp(cam.dx+dx,-w*6,w*6),dy:clamp(cam.dy+dy,-h*6,h*6)},false);}
    function focusCell(id) {
      const c=state.cells.find(o=>o.id===id);
      if(!c||state.mode==="buildings")return false;
      move({x:c.x,y:c.y,dx:0,dy:0,zoom:Math.max(2,cam.zoom)});return true;
    }
    function focusBorough(key) {
      const box=boroughs.get(key);
      if(!box||state.mode==="buildings")return false;
      move({x:box.x,y:box.y,dx:0,dy:0,zoom:clamp(Math.min(cityFrame.w/box.w,cityFrame.h/box.h)*.94,1,4)});return true;
    }
    function selectBuilding(id) {
      if(state.mode!=="buildings")return;
      const building=buildings.find(item=>item.id===id);
      localPick=building?.id??null;
      onBuildingPick?.(building);
      schedule();
    }
    function hit(x,y) {
      for(let i=hits.length-1;i>=0;i--) {
        const o=hits[i];
        if(o.b) {
          if(onCanvas(o.faces[0],x,y)&&!o.faces.slice(1).some(poly=>onCanvas(poly,x,y)))return o;
          if(o.wallsOnScreen.some(poly=>onCanvas(poly,x,y)))return o;
        } else if(o.faces.some(poly=>onCanvas(poly,x,y)))return o;
      }
      return null;
    }
    function pointForObject(id) {
      const obj=hits.find(o=>o.id===id);
      if(!obj)return null;
      const probes=obj.center?[obj.center]:[];
      for(const face of obj.faces.concat(obj.wallsOnScreen||[]))probes.push(face.reduce(([x,y],[a,b])=>[x+a/face.length,y+b/face.length],[0,0]));
      for(const [x,y] of probes)if(x>=0&&x<w&&y>=0&&y<h&&hit(x,y)?.id===id)return {x,y};
      return null;
    }
    const position=e=>{const r=canvas.getBoundingClientRect();return [e.clientX-r.left,e.clientY-r.top];};
    function pinchStart() {
      const [a,b]=[...pointers.values()];
      pinch={d:Math.max(1,Math.hypot(a[0]-b[0],a[1]-b[1])),x:(a[0]+b[0])/2,y:(a[1]+b[1])/2};
    }
    canvas.addEventListener("pointerdown",e=>{
      if(e.button!==0&&e.button!==1&&e.button!==2)return;
      anim=null;const p=position(e);pointers.set(e.pointerId,p);canvas.setPointerCapture(e.pointerId);
      drag={last:p,start:p,moved:pointers.size>1,pan:e.shiftKey||e.button!==0||state.mode==="2d"};
      if(pointers.size===2)pinchStart();
    },eventOptions);
    canvas.addEventListener("pointermove",e=>{
      const [x,y]=position(e);
      if(!pointers.has(e.pointerId)) {
        if(e.pointerType!=="mouse")return;
        const id=hit(x,y)?.id||null;
        if(hover!==id){hover=id;canvas.style.cursor=id?"pointer":"grab";schedule();}
        return;
      }
      pointers.set(e.pointerId,[x,y]);
      if(pointers.size===2 && pinch) {
        const prev=pinch;pinchStart();zoom(pinch.d/prev.d);pan(pinch.x-prev.x,pinch.y-prev.y);return;
      }
      if(!drag||pointers.size!==1)return;
      if(!drag.moved && Math.hypot(x-drag.start[0],y-drag.start[1])<4)return;
      drag.moved=true;
      const dx=x-drag.last[0],dy=y-drag.last[1];drag.last=[x,y];
      if(drag.pan)pan(dx,dy);
      else move({yaw:(cam.yaw+dx*.009)%(2*Math.PI),pitch:clamp(cam.pitch+dy*.006,24*RAD,80*RAD)},false);
    },eventOptions);
    function endPointer(e) {
      const tracked=pointers.delete(e.pointerId);
      if(!tracked)return;
      if(e.type==="pointerup" && drag && !drag.moved && pointers.size===0) {
        const o=hit(...position(e));
        if(state.mode==="buildings")selectBuilding(o?.id);
        else if(o && onPick)onPick(o.id);
      }
      pinch=null;
      if(pointers.size===1){const p=[...pointers.values()][0];drag={last:p,start:p,moved:true,pan:true};}
      else drag=null;
    }
    canvas.addEventListener("pointerup",endPointer,eventOptions);
    canvas.addEventListener("pointercancel",endPointer,eventOptions);
    canvas.addEventListener("lostpointercapture",endPointer,eventOptions);
    canvas.addEventListener("pointerleave",()=>{if(hover){hover=null;schedule();}},eventOptions);
    canvas.addEventListener("contextmenu",e=>e.preventDefault(),eventOptions);
    canvas.addEventListener("wheel",e=>{
      e.preventDefault();const units=e.deltaMode===1?16:e.deltaMode===2?h:1;
      zoom(Math.exp(-clamp(e.deltaY*units,-240,240)*.003));
    },{...eventOptions,passive:false});
    canvas.addEventListener("keydown",e=>{
      const actions={
        ArrowLeft:()=>e.shiftKey?pan(-22,0):rotate(-.12),ArrowRight:()=>e.shiftKey?pan(22,0):rotate(.12),
        ArrowUp:()=>pan(0,-22),ArrowDown:()=>pan(0,22),"+":()=>zoom(1.2),"=":()=>zoom(1.2),"-":()=>zoom(1/1.2),
        Home:()=>reset()
      };
      if(actions[e.key]){e.preventDefault();actions[e.key]();}
    },eventOptions);
    observer.observe(canvas);schedule();
    return {update,reset,zoom,rotate,pan,focusCell,focusBorough,pointForObject,selectBuilding,
      getState:()=>({mode:state.mode,selected:state.selected,yaw:cam.yaw,pitch:cam.pitch,zoom:cam.zoom,panX:cam.dx,panY:cam.dy,
        targetX:cam.x,targetY:cam.y,renderedCells:hits.filter(o=>!!o.c).length,visibleBuildings:shownBuildings,
        pickedBuilding:localPick,width:w,height:h,drawMs:frameMs,pixelRatio:px,bufferBytes:canvas.width*canvas.height*4}),
      destroy(){closed=true;observer.disconnect();controller.abort();cancelAnimationFrame(raf);hits=[];}
    };
  }
  AtlasScene.validFeature=usable;
  AtlasScene.legend=BANDS;
  window.AtlasScene=AtlasScene;
})();
