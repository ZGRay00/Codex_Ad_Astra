const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path');
module.exports=async function checkSky({expr,call,config,frames,shot,folder}) {
  // Count actual raster operations only inside the temporary test browser.
  await expr(`(()=>{
    const c=document.querySelector('canvas.ax-sky'),ctx=c.getContext('2d');
    window.sky={c,n:0,last:null,points:[],waves:[],glow:[],stars:[],sky:[]};
    for(const key of ['clearRect','arc','drawImage']) {
      const fn=ctx[key];ctx[key]=function(...a){
        if(key==='clearRect'){sky.n++;for(const k of ['points','waves','glow','stars','sky'])sky[k]=[];}
        if(key==='arc'){
          if(a[2]===4)sky.points.push(a.slice(0,2));
          if(a[2]>13)sky.waves.push(a.slice(0,3));
          if(a[2]<2)sky.stars.push([...a.slice(0,2),this.globalAlpha]);
        }
        if(key==='drawImage')sky[a[3]===272?'glow':'sky'].push(a.slice(1));
        return fn.apply(this,a)
      }
    }
    sky.snap=()=>({n:sky.n,points:sky.points,waves:sky.waves,stars:sky.stars[0],sky:sky.sky[0],glow:sky.glow,hidden:c.hidden,opacity:c.style.opacity,px:c.width*c.height});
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
  const clear=await delay(1020);assert(!clear.waves.length&&!clear.glow.length);result.interaction={radii:[early.waves[0][2],later.waves[0][2]],cleared:true};
  const paused=async key=>{const a=await delay(70),b=await delay(150);assert(a.hidden&&b.hidden&&a.n===b.n,key);result[key]='paused'};
  const resumed=async()=>{const n=await expr('sky.n'),b=await delay(150);assert(!b.hidden&&b.n>n)};
  await expr(`window.dispatchEvent(new Event('blur'))`);await paused('blur');await expr(`window.dispatchEvent(new Event('focus'))`);await resumed();
  for(const [name,value] of [['prefers-reduced-motion','reduce'],['forced-colors','active']]){
    await call('Emulation.setEmulatedMedia',{features:[{name,value}]});await paused(name);await call('Emulation.setEmulatedMedia',{features:[]});await resumed();
  }
  for(const [key,off,on] of [['astraOrbit','off','on'],['performanceMode','performance','balanced'],['motionLevel','off','ultra']]){
    await config({[key]:off});await paused(key);await config({[key]:on});await resumed();
  }
  for (const [key,val] of [['soft','0.42'],['vivid','1'],['normal','0.79']]){await config({astraIntensity:key});assert.equal(await expr('sky.c.style.opacity'),val)}
  assert(await expr(`sky.c===document.querySelector('canvas.ax-sky')&&document.querySelectorAll('.ax-sky').length===1`));
  fs.writeFileSync(path.join(folder,'sky.json'),JSON.stringify(result,null,2));console.log('Sky:',result);
};
