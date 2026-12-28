import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';

const script = name => new vm.Script(readFileSync(new URL('../src/runtime/'+name, import.meta.url),'utf8'),{filename:name});
const skin = script('astra-skin.js');
const sky = script('astra-sky.js');

test('Astra options survive a temporarily absent main; invalid inputs, low motion and teardown are bounded',()=>{
  const attrs=new Map([['data-theme','host']]);
  let writes=0;
  const root={
    matches(s){const m=s.match(/^\[([\w-]+)="([\w-]+)"\]$/);return !!m&&attrs.get(m[1])===m[2];},
    setAttribute(k,v){writes++;attrs.set(k,v);}, hasAttribute:k=>attrs.has(k), removeAttribute(k){writes++;attrs.delete(k);},
  };
  const ctx=vm.createContext({document:{documentElement:root,querySelectorAll:()=>[]}});
  skin.runInContext(ctx);
  const options=()=>['palette','glass','motion'].map(k=>attrs.get('data-cx-prism-astra-'+k));
  const api=ctx.__cxAstraSkin;
  api.sync('lunar',true);
  assert.deepEqual(options(),['original','solid','on']);
  const cfg=Object.freeze({astraPalette:'tide',astraGlass:'clear',motionLevel:'subtle'});
  api.sync('starfield',true,cfg);
  assert.deepEqual(options(),['tide','clear','off']);
  const before=writes;
  for(let i=0;i<500;i++)api.sync('starfield',true,cfg);
  assert.equal(writes,before);
  api.sync('lunar',false,{astraPalette:'amber',astraGlass:'soft'});
  assert.deepEqual(options(),['amber','soft','off']);
  api.sync('lunar',false,{astraPalette:{toString(){throw Error('coerced input');}},astraGlass:'clear"]{}'});
  assert.deepEqual(options(),['original','solid','off']);
  api.sync('',false);api.teardown();
  assert.deepEqual([...attrs],[['data-theme','host']]);
});

test('changing palettes recolors both orbits and horizon, keeps one RAF and does not rebuild halos on glass changes',()=>{
  const colors=[], raf=new Set();
  const ctx={createRadialGradient(){return {addColorStop(stop,color){if(stop===0) colors.push(color);}};},fillRect(){},setTransform(){}};
  const events={addEventListener(){},removeEventListener(){}};
  const world={__cxAstraSkin:{}, document:{hidden:false,createElement:()=>({style:{},getContext:()=>ctx,remove(){}})},
    ResizeObserver:class {constructor(cb){this.cb=cb;} observe(){this.cb([{contentRect:{width:900,height:600}}]);} disconnect(){}},
    matchMedia:()=>({...events,matches:false}),requestAnimationFrame(fn){raf.add(fn);return fn;},cancelAnimationFrame(fn){raf.delete(fn);}};
  sky.runInNewContext(world);
  const api=world.__cxAstraSkin.createSky({isConnected:true,appendChild(){}},events);
  for(const phase of ['lunar','starfield'])for(const astraPalette of ['original','tide','amber']){
    const count=colors.length;
    for(const astraGlass of ['solid','clear','soft'])api.sync(phase,true,{astraPalette,astraGlass});
    assert.equal(colors.length,count+3);assert.equal(raf.size,1);
  }
  assert.equal(new Set(colors).size,18);
  api.sync('lunar',true,{astraPalette:'toString'});
  assert.deepEqual(colors.slice(-3),colors.slice(0,3));
  api.destroy();assert.equal(raf.size,0);
});
