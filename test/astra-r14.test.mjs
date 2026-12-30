import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import {getDefaultConfig, sanitizeConfig} from '../src/config/schema.cjs';

const source = name => readFileSync(new URL(`../src/runtime/astra-${name}.js`,import.meta.url),'utf8');
const studio = new vm.Script(source('studio'));
const world = {};
studio.runInNewContext(world);
const {phase,dark} = world.AstraStudio;
const phases = ['lunar','starfield','rhine','stasis','monochrome','cathode'];
const at = h => new Date(2026,4,10,h);

test('R14 follows original polarity by default; all six explicit phases override both light and dark hosts',()=>{
  const cfg=getDefaultConfig();
  assert.equal(cfg.astraSchedule,'off'); assert.equal(cfg.astraIntro,'off');
  assert.equal(cfg.astraDayHour,7); assert.equal(cfg.astraNightHour,19);
  assert.equal(cfg.astraPath,'orbit'); assert.equal(cfg.astraSpeed,100); assert.equal(cfg.astraStars,100);
  for (const base of [false,true]) {
    assert.equal(phase(cfg,base),base?'starfield':'lunar');
    for (const [i,value] of phases.entries()) {
      const input=sanitizeConfig({astraPhase:value});
      assert.equal(phase(input,base),value); assert.equal(dark(input,base),i%2===1);
    }
  }
});

test('R14 exhausts all 24×24 schedules, including equal hours, inverted polarities and midnight',()=>{
  for(let day=0;day<24;day++) for(let night=0;night<24;night++) {
    const cfg={astraSchedule:'on',astraPhase:'rhine',astraDayHour:day,astraNightHour:night,astraDay:'cathode',astraNight:'monochrome'};
    for(let h=0;h<24;h++) {
      const daytime=day<night ? h>=day&&h<night : h>=day||h<night;
      assert.equal(phase(cfg,false,at(h)),day===night?'rhine':daytime?'cathode':'monochrome');
    }
  }
  assert.equal(phase({astraSchedule:'on'},false,at(19)),'starfield');
  assert.equal(phase({astraSchedule:'on'},true,at(7)),'lunar');
});

test('R14 rejects untrusted settings, limits speed and star count and does not expose arbitrary resources',()=>{
  const invalid={toString(){throw Error('not a scalar')}};
  const cfg=sanitizeConfig({astraPhase:invalid,astraDay:'__proto__',astraNight:'constructor',astraPath:'javascript:alert(1)',
    astraDayHour:invalid,astraNightHour:null,astraFont:'url(https://example.org)',astraSpeed:Infinity,astraStars:false,astraIntro:1});
  assert.deepEqual(cfg,getDefaultConfig());
  const bounded=sanitizeConfig({astraDayHour:-3,astraNightHour:91,astraSpeed:22,astraStars:500,astraDensity:'relaxed'});
  assert.deepEqual([bounded.astraDayHour,bounded.astraNightHour,bounded.astraSpeed,bounded.astraStars,bounded.astraDensity],[0,23,25,200,'relaxed']);
  assert.equal(phase({astraPhase:invalid},true),'starfield');
  for(const file of ['studio','sky'])assert.doesNotMatch(source(file),/\b(?:fetch|eval|Function|WebSocket|XMLHttpRequest|localStorage|sessionStorage)\b|innerHTML|https:|\.src\s*=/);
});

function harness(initial={}, startup=true, hidden=false, openingIndex) {
  const handlers=new Map(), timers=new Map(), nodes=new Set();
  let seq=0, hour=6, changes=0;
  const events={addEventListener:(k,fn)=>handlers.set(k,fn),removeEventListener(k,fn){assert.equal(handlers.get(k),fn);handlers.delete(k)}};
  const media={...events,matches:false}, doc={...events,hidden,querySelector:()=>null,
    createElement:()=>({append(){},remove(){nodes.delete(this)},setAttribute(){},showModal(){this.open=true},close(){this.open=false}})};
  const context={...events,document:doc,Date:class {getHours(){return hour}getSeconds(){return 59}getMilliseconds(){return 710}},matchMedia:()=>media,
    setTimeout(fn,ms){timers.set(++seq,{fn,ms});return seq},clearTimeout:id=>timers.delete(id)};
  studio.runInNewContext(context);
  const cfg={...getDefaultConfig(),...initial};
  const api=context.AstraStudio.create({shadow:{host:{isConnected:true},append:node=>nodes.add(node)},config:()=>cfg,lang:()=> 'en',startup,openingIndex,
    patch:()=>assert.fail('automatic settings write'),resync(){changes++;api.refresh()}});
  api.refresh();
  return {api,media,cfg,doc,handlers,timers,get changes(){return changes},set hour(n){hour=n},
    get intro(){return [...nodes].find(n=>n.className==='ax-intro')},
    tick(){const [id,{fn}]=[...timers][0];timers.delete(id);fn()},
    destroy(){api.destroy();api.destroy();assert.equal(nodes.size+timers.size+handlers.size,0)}};
}

test('R14 schedule owns one aligned timeout, handles forward/backward jumps, hide, resume and disposal',()=>{
  const h=harness({astraSchedule:'on'});
  for(let i=0;i<50;i++)h.api.refresh();
  assert.equal(h.timers.size,1); assert.equal([...h.timers.values()][0].ms,310);
  h.hour=7;h.tick();assert.equal(h.changes,1);assert.equal(h.timers.size,1);
  h.hour=10;h.tick();assert.equal(h.changes,1);
  h.hour=3;h.handlers.get('focus')();assert.equal(h.changes,2);
  h.doc.hidden=true;h.handlers.get('visibilitychange')(); assert.equal(h.timers.size,0);
  h.hour=15; h.doc.hidden=false;h.handlers.get('visibilitychange')();assert.equal(h.changes,3);
  h.hour=21;h.handlers.get('pageshow')();assert.equal(h.changes,4);
  h.cfg.astraSchedule='off';h.api.refresh();assert.equal(h.timers.size,0);h.destroy();
});

test('opening remembers only a visible startup line and skips the prior index across launches',()=>{
  let prior=NaN, writes=0;
  function remember(value) {
    if(value===undefined)return prior;
    assert(Number.isInteger(value) && value>=0 && value<10);
    assert.notEqual(value,prior);prior=value;writes++;
  }
  for(const initial of [{},{astraIntro:'on',motionLevel:'off'}])harness(initial,true,false,remember).destroy();
  assert.equal(writes,0);
  for(let i=0;i<30;i++) {
    const h=harness({astraIntro:'on'},true,true,remember);
    assert.equal(writes,i);h.doc.hidden=false;h.handlers.get('visibilitychange')();
    assert(h.intro.open);h.api.refresh();assert.equal(writes,i+1);h.destroy();
  }
});

test('hidden startup retains the opening until first visible frame only',()=>{
  const h=harness({astraIntro:'on'},true,true);assert(!h.intro);
  h.handlers.get('focus')();assert(!h.intro);
  h.doc.hidden=false;h.handlers.get('visibilitychange')();assert(h.intro.open);
  h.tick();h.handlers.get('focus')();assert(!h.intro);h.destroy();
});

test('R14 prologue is opt-in, once on startup, skippable, timed, disabled on remount or reduced motion',()=>{
  for(const [initial,startup] of [[{},true],[{astraIntro:'on'},false],[{astraIntro:'on',motionLevel:'subtle'},true],[{astraIntro:'on',performanceMode:'performance'},true]]) {
    const h=harness(initial,startup);assert(!h.intro);h.cfg.astraIntro='on';h.api.refresh();assert(!h.intro);h.destroy();
  }
  for(const way of ['cancel','time','motion']) {
    const h=harness({astraIntro:'on'});assert(h.intro.open);assert.equal(h.timers.size,1);
    if(way==='cancel')h.intro.oncancel({preventDefault(){}});
    else if(way==='time')h.tick();
    else {h.media.matches=true;h.handlers.get('change')()}
    h.api.refresh();assert(!h.intro);h.destroy();
  }
});

test('R14 sky changes paths, velocity and density without additional animation loops or malformed sRGB stops',()=>{
  const frames=new Set(),events={addEventListener(){},removeEventListener(){}};
  let points=[],stars=0;
  const ctx={setTransform(){},clearRect(){points=[];stars=0},drawImage(){},beginPath(){},fillRect(){},fill(){},stroke(){},lineTo(){},moveTo(){},
    arc(x,y,r){if(r===4)points.push([x,y]);if(r<2)stars++},createRadialGradient:()=>({addColorStop(_,s){assert.match(s,/^#[0-9a-f]{6}(?:[0-9a-f]{2})?$/)}})};
  const g={__cxAstraSkin:{},document:{createElement:()=>({style:{},getContext:()=>ctx,remove(){}})},matchMedia:()=>events,
    requestAnimationFrame(fn){frames.add(fn);return fn},cancelAnimationFrame(fn){frames.delete(fn)},
    ResizeObserver:class{constructor(f){this.cb=f}observe(){this.cb([{contentRect:{width:900,height:600}}])}disconnect(){}}};
  vm.runInNewContext(source('sky'),g);
  function sample(path,speed,density,name='lunar') {
    const sky=g.__cxAstraSkin.createSky({isConnected:true,appendChild(){}},events);
    sky.sync(name,true,{astraPath:path,astraSpeed:speed,astraStars:density});
    for(let t=0;t<=400;t+=50){assert.equal(frames.size,1);const [fn]=frames;frames.clear();fn(t)}
    assert.equal(points.length,2);assert(points.flat().every(Number.isFinite));
    const sample={points,stars};
    sky.destroy();assert.equal(frames.size,0);assert.equal(stars,0);assert.deepEqual(points,[]);return sample;
  }
  const a=sample('orbit',100,100);
  assert(a.stars>0);assert.equal(sample('wave',100,0).stars,0);
  for(const name of phases)assert.deepEqual(sample('orbit',100,100,name).points,a.points);
  assert.notDeepEqual(sample('wave',100,100).points,a.points);assert.notDeepEqual(sample('drift',100,100).points,a.points);
  assert.notDeepEqual(sample('orbit',150,100).points,a.points);
  assert.deepEqual(sample('bad',-1,400),sample('orbit',25,200));
});
