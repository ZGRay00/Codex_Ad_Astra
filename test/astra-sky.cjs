const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path');
module.exports=async function checkSky({expr,call,config,frames,shot,folder}) {
  const flags=(orbit,glow,ripple)=>({astraOrbit:orbit?'on':'off',astraGlow:glow?'on':'off',astraRipple:ripple?'on':'off'});
  await config({...flags(true,true,true),motionLevel:'ultra',performanceMode:'balanced'});
  // Count paints and the actual callback that paints this canvas, not unrelated UI frames.
  await expr(`(()=>{
    const c=document.querySelector('canvas.ax-sky'),ctx=c.getContext('2d');
    const plate=c.parentElement,surface=plate.parentElement,raf=window.requestAnimationFrame;
    const sky=window.sky={c,n:0,ticks:0,points:[],waves:[],glow:[],stars:[],sky:[]};
    window.requestAnimationFrame=fn=>raf.call(window,t=>{
      sky.current=fn;
      if(fn===sky.frame)sky.ticks++;
      try{fn(t)}finally{sky.current=null}
    });
    sky.restore=()=>{window.requestAnimationFrame=raf};
    sky.fire=(type,dx=0)=>{
      const rect=plate.getBoundingClientRect,r=rect.call(plate);
      let reads=0;
      plate.getBoundingClientRect=function(){reads++;return rect.call(this)};
      try{surface.dispatchEvent(new PointerEvent(type,{pointerType:'mouse',isPrimary:true,button:0,clientX:r.left+95+dx,clientY:r.top+190}))}
      finally{delete plate.getBoundingClientRect}
      return reads;
    };
    for(const key of ['clearRect','arc','drawImage']) {
      const fn=ctx[key];ctx[key]=function(...a){
        if(key==='clearRect'){sky.n++;for(const k of ['points','waves','glow','stars','sky'])sky[k]=[];}
        if(key==='arc'){
          if(a[2]===4&&this.globalAlpha===1){sky.points.push(a.slice(0,2));if(sky.current)sky.frame??=sky.current;}
          if(a[2]>13)sky.waves.push(a.slice(0,3));
          if(a[2]<2)sky.stars.push([...a.slice(0,2),this.globalAlpha]);
        }
        if(key==='drawImage'&&a[3]!==76)sky[a[3]===272?'glow':'sky'].push(a.slice(1));
        return fn.apply(this,a)
      }
    }
    sky.snap=()=>({n:sky.n,ticks:sky.ticks,points:sky.points,waves:sky.waves,stars:sky.stars[0],sky:sky.sky[0],glow:sky.glow,hidden:c.hidden,opacity:c.style.opacity,px:c.width*c.height});
    sky.pixels=()=>{const tmp=document.createElement('canvas');tmp.width=128;tmp.height=72;tmp.getContext('2d').drawImage(c,0,0,128,72);return tmp.toDataURL()};
    return true;
  })()`);
  const delay=ms=>expr(`new Promise(r=>setTimeout(()=>r(sky.snap()),${ms}))`);
  const result={};
  for(const mode of ['light','dark']) {
    await config({themeOverride:mode});const a=await delay(110),pixels=await expr('sky.pixels()');
    const b=await delay(370);assert(!b.hidden&&b.px>0&&b.px<=2200000&&b.n>a.n);
    assert.notEqual(pixels,await expr('sky.pixels()'));assert.equal(b.points.length,2);
    const distances=b.points.map(([x,y],i)=>Math.hypot(x-a.points[i][0],y-a.points[i][1]));
    assert(distances.every(x=>x>1));assert.notEqual(a.stars[0],b.stars[0]);assert.notEqual(a.stars[2],b.stars[2]);assert.notDeepEqual(a.sky,b.sky);
    result[mode]={frames:b.n-a.n,distances,skyMoved:true,starsMoved:true,differentPixels:true};
  }
  const pos=await expr(`(()=>{const r=sky.c.getBoundingClientRect();return {x:Math.round(r.left+95),y:Math.round(r.top+190)}})()`);
  assert(await expr(`!document.elementFromPoint(${pos.x},${pos.y}).closest('.cx-prism-astra-plate')`));
  await call('Input.dispatchMouseEvent',{type:'mouseMoved',...pos});assert.equal((await delay(85)).glow.length,1);
  for(const type of ['mousePressed','mouseReleased'])await call('Input.dispatchMouseEvent',{type,button:'left',clickCount:1,...pos});
  const early=await delay(110),later=await delay(150);assert.equal(early.waves.length,2);assert(later.waves[0][2]>early.waves[0][2]);
  await shot('pointer');await call('Input.dispatchMouseEvent',{type:'mouseMoved',x:4,y:8});
  const clear=await expr('sky.snap()');assert(!clear.waves.length&&!clear.glow.length);result.interaction={radii:[early.waves[0][2],later.waves[0][2]],cleared:true};
  const idle=(a,b,key)=>assert.deepEqual([b.n,b.ticks],[a.n,a.ticks],key+' idle paints/RAF');
  const empty=(s,key)=>assert(!s.glow.length&&!s.waves.length&&!s.points.length&&!s.sky&&!s.stars,key+' stale layers');
  const fire=type=>expr(`sky.fire('${type}')`);
  result.combinations={};
  // These are local config deltas, including 000. Daemon graph remounts are tested separately.
  for(let mask=0;mask<8;mask++){
    const key=mask.toString(2).padStart(3,'0'),orbit=!!(mask&4),glow=!!(mask&2),ripple=!!(mask&1);
    await config(flags(orbit,glow,ripple));
    const start=await expr('sky.snap()');
    assert.equal(start.hidden,mask===0,key);
    assert.equal(await fire('pointermove'),Number(glow),key+' hover layout');
    const hover=await delay(105);
    assert.equal(hover.glow.length,Number(glow),key+' hover');
    assert.equal(hover.waves.length,0,key+' hover ripple');
    if(!orbit)assert.equal(hover.n-start.n,Number(glow),key+' one-shot hover');
    await fire('pointermove'); // Same coordinates must not restart a static glow.
    const steady=await delay(105);
    if(orbit)assert(steady.n>hover.n&&steady.ticks>hover.ticks,key+' moving');
    else idle(hover,steady,key);
    assert.equal(await fire('pointerdown'),Number(ripple),key+' click layout');
    const hit=await delay(155);
    assert.equal(hit.points.length,orbit?2:0,key+' beacons');
    assert.equal(!!hit.sky,orbit,key+' horizon');assert.equal(!!hit.stars,orbit,key+' stars');
    assert.equal(hit.glow.length,Number(glow),key+' glow');assert.equal(hit.waves.length,ripple?2:0,key+' ripple');
    if(!orbit&&!ripple)idle(steady,hit,key);
    if(mask===1){
      const done=await expr(`new Promise(resolve=>{const end=performance.now()+3000;function check(){if(!sky.waves.length||performance.now()>end)resolve(sky.snap());else setTimeout(check,50)}check()})`);
      empty(done,key);idle(done,await delay(110),key+' expired');
    }
    const left=await expr(`(sky.fire('pointerleave'),sky.snap())`);
    assert(!left.glow.length&&!left.waves.length,key+' immediate leave');
    if(!orbit){empty(left,key);idle(left,await delay(100),key+' leave')}
    result.combinations[key]={hoverPaints:hover.n-start.n,steadyRAF:steady.ticks-hover.ticks,clickPaints:hit.n-steady.n,glow:hit.glow.length,waves:hit.waves.length,beacons:hit.points.length};
  }
  // Disable layers during an active burst; preserve only the surviving layer.
  await fire('pointermove');await fire('pointerdown');await delay(140);
  await config(flags(false,true,false));
  const held=await expr('sky.snap()');assert.equal(held.glow.length,1);assert(!held.points.length&&!held.waves.length);idle(held,await delay(100),'held');
  await config(flags(false,false,true));empty(await expr('sky.snap()'),'disable glow');
  await fire('pointerdown');assert.equal((await delay(150)).waves.length,2);
  await config(flags(false,false,false));empty(await expr('sky.snap()'),'all off');
  await config(flags(true,true,true));
  const paused=async key=>{const a=await delay(70),b=await delay(150);assert(a.hidden&&b.hidden,key);empty(b,key);idle(a,b,key);result[key]='paused'};
  const resumed=async()=>{const n=await expr('sky.n'),b=await delay(150);assert(!b.hidden&&b.n>n)};
  await expr(`window.dispatchEvent(new Event('blur'))`);await paused('blur');await expr(`window.dispatchEvent(new Event('focus'))`);await resumed();
  for(const [name,value] of [['prefers-reduced-motion','reduce'],['forced-colors','active']]){
    await call('Emulation.setEmulatedMedia',{features:[{name,value}]});await paused(name);await call('Emulation.setEmulatedMedia',{features:[]});await resumed();
  }
  for(const [key,off,on] of [['performanceMode','performance','balanced'],['motionLevel','subtle','ultra'],['motionLevel','off','ultra']]){
    await fire('pointermove');await fire('pointerdown');await delay(125);
    await config({[key]:off});await paused(key+'-'+off);await config({[key]:on});await resumed();
    const clean=await expr('sky.snap()');assert(!clean.glow.length&&!clean.waves.length,key+' resume');
  }
  await expr('sky.restore()');
  for (const [key,val] of [['soft','0.42'],['vivid','1'],['normal','0.79']]){await config({astraIntensity:key});assert.equal(await expr('sky.c.style.opacity'),val)}
  assert(await expr(`sky.c===document.querySelector('canvas.ax-sky')&&document.querySelectorAll('.ax-sky').length===1`));
  fs.writeFileSync(path.join(folder,'sky.json'),JSON.stringify(result,null,2));console.log('Sky:',result);
};
