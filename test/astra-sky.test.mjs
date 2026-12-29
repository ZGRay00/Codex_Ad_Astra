import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {readConfig,writeConfigAtomic} from '../src/config/store.cjs';
import {getDefaultConfig} from '../src/config/schema.cjs';
import {loadRuntimeAssets} from '../src/daemon/bundle.cjs';
const sky=fs.readFileSync(new URL('../src/runtime/astra-sky.js',import.meta.url),'utf8');

test('R5.2 defaults, legacy off, persistence, invalid inputs, asset isolation',()=>{
  const file=path.join(fs.mkdtempSync(path.join(os.tmpdir(),'ax-config-')),'config.json');
  fs.writeFileSync(file,JSON.stringify({astraOrbit:'off',language:'en'}));
  assert.deepEqual(readConfig(file),{...getDefaultConfig(),astraOrbit:'off',astraGlow:'off',astraRipple:'off',language:'en'});
  writeConfigAtomic({astraFps:'60',astraIntensity:'vivid'},file);
  assert.deepEqual(readConfig(file),{...getDefaultConfig(),astraOrbit:'off',astraGlow:'off',astraRipple:'off',language:'en',astraFps:'60',astraIntensity:'vivid'});
  writeConfigAtomic({astraFps:'600',astraIntensity:0},file);
  assert.equal(readConfig(file).astraFps,'30');assert.equal(readConfig(file).astraIntensity,'normal');
  assert.deepEqual(getDefaultConfig(),JSON.parse(fs.readFileSync(new URL('../config.example.json',import.meta.url))));
  assert(!loadRuntimeAssets({workspaceSkin:'classic'}).scripts.includes(sky));
  assert(loadRuntimeAssets({workspaceSkin:'astra'}).scripts.includes(sky));
});
test('sky switches migrate once, persist independently and load the renderer only on demand',t=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'sky-101-')),file=path.join(dir,'config.json');
  t.after(()=>{fs.unlinkSync(file);fs.rmdirSync(dir)});
  fs.writeFileSync(file,JSON.stringify({workspaceSkin:'astra',astraOrbit:'off'}));
  assert(!loadRuntimeAssets(readConfig(file)).scripts.includes(sky));
  writeConfigAtomic({astraOrbit:'on'},file);
  assert.equal(readConfig(file).astraGlow,'off');assert.equal(readConfig(file).astraRipple,'off');
  for(let mask=0;mask<8;mask++){
    const switches={astraOrbit:mask&4?'on':'off',astraGlow:mask&2?'on':'off',astraRipple:mask&1?'on':'off'};
    writeConfigAtomic(switches,file);const c=readConfig(file);
    assert.deepEqual(c,{...getDefaultConfig(),workspaceSkin:'astra',...switches});
    assert.equal(loadRuntimeAssets(c).scripts.includes(sky),!!mask);
    assert(!loadRuntimeAssets({...c,workspaceSkin:'classic'}).scripts.includes(sky));
  }
});
function rig(){
  let id=0,paints=0,resize,canvas,handlers=0,observing=false;
  const frames=new Map();
  const events={addEventListener(){handlers++},removeEventListener(){handlers--}};
  const nop=()=>{};
  const ctx={clearRect(){paints++},drawImage:nop,createRadialGradient:()=>({addColorStop:nop}),setTransform:nop,fillRect:nop,beginPath:nop,moveTo:nop,lineTo:nop,arc:nop,fill:nop,stroke:nop};
  const win={__cxAstraSkin:{},document:{hidden:false,createElement:()=>({style:{},getContext:()=>ctx,remove:nop})},
    matchMedia:()=>({...events,matches:false}),devicePixelRatio:3,
    ResizeObserver:class{constructor(cb){resize=(width,height)=>cb([{contentRect:{width,height}}])}observe(){observing=true}disconnect(){observing=false}},
    requestAnimationFrame:fn=>{frames.set(++id,fn);return id},cancelAnimationFrame:n=>frames.delete(n)};
  vm.runInNewContext(sky,win);
  const plate={isConnected:true,appendChild:c=>{canvas=c}};
  const api=win.__cxAstraSkin.createSky(plate,events);
  return {api,plate,canvas,resize,frames,get paints(){return paints},get clean(){return !handlers&&!observing},tick(now){const callbacks=[...frames.values()];frames.clear();for(const fn of callbacks)fn(now)}};
}
for(const fps of [15,30,60])test(`one loop, ${fps} FPS on 120 Hz display, bounded retina size and teardown`,()=>{
  const r=rig();r.resize(7680,4320);assert(r.canvas.width*r.canvas.height<=2200000);
  for(let i=0;i<600;i++){
    r.api.sync('starfield',true,{astraFps:String(fps)});assert.equal(r.frames.size,1);r.tick(i*1000/120);
  }
  assert.equal(r.paints,5*fps);r.resize(0,0);assert.equal(r.frames.size,0);
  r.resize(900,600);assert.equal(r.frames.size,1);r.api.sync('lunar',false);assert.equal(r.frames.size,0);
  r.api.sync('lunar',true);r.plate.isConnected=false;r.tick(5800);assert(!r.frames.size);
  r.api.destroy();assert(r.clean);assert.equal(r.canvas.width,0);r.resize(400,400);assert(!r.frames.size);
});
