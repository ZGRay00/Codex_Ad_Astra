import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
const require = createRequire(import.meta.url);
const { startDaemon, injectOnce, removeOnce, RPC_BINDING_NAME } = require('../src/daemon/service.cjs');
const { loadRuntimeAssets, buildTeardownExpression } = require('../src/daemon/bundle.cjs');
const fixture = require('./host-fixture.cjs');
const { discoverActiveBridge } = require('../src/cdp/discovery.cjs');
const { CdpSession, isEligibleCodexTarget } = require('../src/cdp/transport.cjs');
function dir(t) {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'prism-v2-test-'));
  t.after(() => {
    assert.equal(path.dirname(d),os.tmpdir()); assert.ok(path.basename(d).startsWith('prism-v2-test-'));
    fs.rmSync(d,{recursive:true,force:true});
  });
  return d;
}
const page = { type:'page', id:'A1', url:'app://-/index.html', webSocketDebuggerUrl:'ws://127.0.0.1:9321/devtools/page/A1' };
function mockDiscovery(t, pages=[page]) {
  const fetch = t.mock.method(globalThis, 'fetch', async (url, opts) => {
    assert.equal(opts.redirect,'error');
    assert.ok(url.startsWith('http://127.0.0.1:9321/json/'));
    return { ok:true, json:async () => url.endsWith('/version') ? {webSocketDebuggerUrl:'ws://127.0.0.1:9321/devtools/browser/B1'} : pages };
  });
  return fetch;
}
test('Config failure leaves no PID lock; exit hook owned by daemon is removed', t => {
  const d = dir(t), configPath = path.join(d,'config.json');
  fs.writeFileSync(configPath,'{');
  assert.throws(() => startDaemon({configPath}),/Invalid JSON/);
  assert.equal(fs.existsSync(path.join(d,'.daemon.pid')),false);
  fs.writeFileSync(configPath,'{}');
  const count=process.listenerCount('exit');
  const handle=startDaemon({configPath,autoLaunch:false,log() {}});
  assert.equal(process.listenerCount('exit'),count+1);
  handle.stop(); assert.equal(process.listenerCount('exit'),count);
});
test('Only local, matching debugger targets can receive a runtime payload', async t => {
  const d=dir(t);const portFile=path.join(d,'DevToolsActivePort');const pages=[page];mockDiscovery(t,pages);
  fs.writeFileSync(portFile,'9321\n/devtools/browser/stale');assert.equal(await discoverActiveBridge({userDataDir:d}),null);
  fs.writeFileSync(portFile,'9321\n/devtools/browser/B1');assert.equal((await discoverActiveBridge({userDataDir:d})).pages.length,1);
  assert.ok(isEligibleCodexTarget({...page,url:'codex-frame://prod/desktop-frame/index.html'}));
  for(const url of ['app://-/check.html','app://-/Skydive','app://-/application-network','app://-/detached-window.html','https://chatgpt.com/']) assert.ok(!isEligibleCodexTarget({...page,url}));
  assert.ok(!isEligibleCodexTarget(page,9322));pages.length=0;assert.equal(await discoverActiveBridge({port:9321}),null);
  await assert.rejects(CdpSession.connect('ws://example.invalid:9321/devtools/page/A1'),/local CDP/);
  assert.throws(()=>CdpSession.prototype.send.call({},'Browser.close'),/blocked/);
});
test('Unchanged assets avoid payload reads; remove unbinds and cleans even a partial mount',async t=>{
  const a=loadRuntimeAssets();const orig=fs.readFileSync;
  const reads=t.mock.method(fs,'readFileSync',(...args)=>orig(...args));
  assert.equal(loadRuntimeAssets(),a);assert.equal(reads.mock.callCount(),0);reads.mock.restore();
  mockDiscovery(t);const events=[];const context={URL,location:{href:page.url},__cxVialCore:{},__codexPrismRpc(){},document:{getElementById:()=>null,querySelectorAll:selector=>selector==='*'?[{getAttributeNames:()=>['data-cx-prism','data-cx-prism-win-blur','data-host'],removeAttribute:x=>events.push(x)}]:[{remove:()=>events.push(selector)}]}};
  t.mock.method(CdpSession,'connect',async()=>({send:async(method,o)=>events.push([method,o.name]),evaluate:async expr=>vm.runInNewContext(expr,context),close(){}}));
  assert.equal((await removeOnce({port:9321})).removed,1);assert.deepEqual(events[0],['Runtime.removeBinding',RPC_BINDING_NAME]);
  assert.ok(events.includes('data-cx-prism-win-blur'));assert.ok(!events.includes('data-host'));assert.ok(!context.__cxVialCore && !context.__codexPrismRpc);
  assert.ok(vm.runInNewContext(buildTeardownExpression(),context));
  context.location.href='https://unrelated.invalid/';context.__cxVialCore={};
  assert.equal((await removeOnce({port:9321})).ok,false);assert.ok(context.__cxVialCore);
});
test('One-shot injection retries navigation once, and never claims an unmounted window', async t=>{
  const d=dir(t); mockDiscovery(t);
  let attempts=0, succeed=false;
  t.mock.method(CdpSession,'connect',async()=>({close(){}, async evaluate(expr){
    if(expr.startsWith('/*prism:inspect*/'))return vm.runInNewContext(expr,fixture(null));
    attempts++;
    return succeed && attempts===2 ? {mounted:true,styleMounted:true} : null;
  }}));
  const options={port:9321,configPath:path.join(d,'config.json'),sessionsDir:path.join(d,'sessions')};
  const failed=await injectOnce(options);assert.equal(failed.ok,false);assert.equal(failed.attached.length,0);assert.equal(attempts,2);
  attempts=0;succeed=true;assert.equal((await injectOnce(options)).ok,true);assert.equal(attempts,2);
});
test('R9: two simulated renderers receive only their own plan and one anonymous completion',async t=>{
  const d=dir(t), sessionsDir=path.join(d,'sessions'), configPath=path.join(d,'config.json');
  fs.mkdirSync(sessionsDir);fs.writeFileSync(configPath,JSON.stringify({workspaceSkin:'astra',pollIntervalMs:1000}));
  const pages=[page,{...page,id:'A2',webSocketDebuggerUrl:page.webSocketDebuggerUrl.replace(/A1$/,'A2')}];
  mockDiscovery(t,pages);
  const ids=['0193c332-a245-7000-8000-000000000001','0193c332-a245-7000-8000-000000000002'];
  const changes=[[],[]], append=(i,...rows)=>fs.appendFileSync(path.join(sessionsDir,`rollout-${ids[i]}.jsonl`),rows.map(row=>JSON.stringify({timestamp:new Date().toISOString(),...row})+'\n').join(''));
  ids.forEach((threadId,i)=>append(i,{type:'session_meta',payload:{id:threadId}},{type:'event_msg',payload:{type:'task_started',turn_id:'turn'+i}},
    {method:'turn/plan/updated',params:{threadId,turnId:'turn'+i,plan:[{step:'PRIVATE_STEP_'+i,status:'inProgress'}]}}));
  t.mock.method(CdpSession,'connect',async url=>{
    const i=pages.findIndex(p=>p.webSocketDebuggerUrl===url),id=ids[i];
    return {closed:false,send:async()=>{},on(){},close(){this.closed=true;},async evaluate(expr){
      if(!expr.startsWith('/*prism:inspect*/')&&!expr.includes('?.updateTelemetry?.'))return true;
      return vm.runInNewContext(expr,fixture(id,{__codexPrismBundleHash:loadRuntimeAssets({workspaceSkin:'astra'}).hash,__codexPrism:{updateTelemetry:x=>{changes[i].push(x);return true;}}}));
    }};
  });
  const h=startDaemon({configPath,sessionsDir,port:9321,autoLaunch:false,wakeOnStart:false,log(){}});
  const wait=async pred=>{for(let i=0;i<220&&!pred();i++)await new Promise(r=>setTimeout(r,25));assert(pred());};
  try {
    await wait(()=>changes.every(list=>list.some(x=>x.windowBoard?.length===2)));
    for(const [i,list] of changes.entries())assert.equal(list.find(x=>x.mission).mission.plan[0].step,'PRIVATE_STEP_'+i);
    append(0,{type:'event_msg',payload:{type:'task_complete',turn_id:'turn0'}});
    await wait(()=>changes.every(list=>list.some(x=>x.windowBoard?.some(y=>y.signal))));
    for(const [i,list] of changes.entries()){
      const raw=JSON.stringify(list);assert(!raw.includes('PRIVATE_STEP_'+(1-i))&&!raw.includes(ids[1-i]));
      const rows=list.at(-1).windowBoard;assert.equal(rows.filter(x=>x.signal).length,1);
      assert.equal(rows[0].self,i===0);assert.equal(rows[0].status,'completed');assert.equal(rows[1].status,'inProgress');
      assert(list.some(x=>x.usageHistory?.days.length===14));
    }
  } finally {h.stop();}
});
test('R15: re-enabling the fleet before a second window opens keeps the board numbers unique',async t=>{
  const d=dir(t),configPath=path.join(d,'config.json'),pages=[page],rows=[];
  const set=fleet=>fs.writeFileSync(configPath,JSON.stringify({workspaceSkin:'astra',astraFleet:fleet,pollIntervalMs:15000}));
  set('on');mockDiscovery(t,pages);let inspected=0;
  const id='0193c332-a245-7000-8000-000000000001';
  t.mock.method(CdpSession,'connect',async()=>({closed:false,send:async()=>{},on(){},close(){this.closed=true},async evaluate(expr){
    if(expr.startsWith('/*prism:inspect*/')){inspected++;return {code:'READY',id,healthy:true};}
    if(!expr.includes('?.updateTelemetry?.'))return true;
    return vm.runInNewContext(expr,fixture(id,{__codexPrism:{updateTelemetry:x=>{if(x.windowBoard)rows.push(x.windowBoard);return true;}}}));
  }}));
  const h=startDaemon({configPath,sessionsDir:path.join(d,'sessions'),resident:true,autoLaunch:false,port:9321,log(){}});
  async function check(pred){h.bridgeAppeared();for(let i=0;i<200&&!pred();i++)await new Promise(r=>setTimeout(r,10));assert(pred());}
  try{
    await check(()=>rows.length===1);set('off');await check(()=>inspected===2);
    set('on');await check(()=>rows.length===2);
    pages.push({...page,id:'A2',webSocketDebuggerUrl:page.webSocketDebuggerUrl.replace(/A1$/,'A2')});
    await check(()=>rows.at(-1)?.length===2);
    assert.equal(new Set(rows.at(-1).map(r=>r.number)).size,2);
  }finally{h.stop();}
});
test('Simulated CDP: retry on switch, fast refresh, avoid resending unchanged overview',async t=>{
  const d=dir(t);const fetch=mockDiscovery(t);const changes=[];
  const ids=['0193c332-a245-7000-8000-000000000001','0193c332-a245-7000-8000-000000000002'];
  let active=ids[0],notify,first=true;
  const session={closed:false,send:async()=>{},on(name,cb){notify=cb;},close(){this.closed=true;},async evaluate(expr){
    if(expr.startsWith('/*prism:inspect*/')||expr.includes('?.updateTelemetry?.')){
      if(first&&expr.includes('?.updateTelemetry?.')){active=ids[1];first=false;}
      return vm.runInNewContext(expr,fixture(active,{__codexPrismBundleHash:loadRuntimeAssets().hash,__codexPrism:{updateTelemetry:x=>{changes.push(x);return true;}}}));
    }
    return true;
  }};
  t.mock.method(CdpSession,'connect',async()=>session);
  const h=startDaemon({configPath:path.join(d,'config.json'),sessionsDir:path.join(d,'sessions'),port:9321,autoLaunch:false,wakeOnStart:false,log(){}});
  const wait=async n=>{for(let i=0;i<100 && changes.length<n;i++)await new Promise(r=>setTimeout(r,10));assert.equal(changes.length,n);};
  try {
    await wait(1);assert.equal(changes[0].threadId,ids[1]);assert.ok('projects' in changes[0]);
    active=ids[0];notify({name:RPC_BINDING_NAME,payload:JSON.stringify({action:'threadChanged'})});
    await wait(2);assert.equal(changes[1].threadId,ids[0]);
    // The initial directory walk is deliberately asynchronous. null -> [] is
    // a real update (loading -> empty), not a duplicate. Demand a subsequent
    // unchanged delta in either case, without waiting for the next poll.
    if ('projects' in changes[1]) {
      assert.equal(changes[0].projects,null);
      assert.ok(Array.isArray(changes[1].projects));assert.equal(changes[1].projects.length,0);
      active=ids[1];notify({name:RPC_BINDING_NAME,payload:JSON.stringify({action:'threadChanged'})});
      await wait(3);assert.equal(changes[2].threadId,ids[1]);
      assert.ok(!('projects' in changes[2]));
    }
    assert.equal(fetch.mock.callCount(),2);
  } finally {h.stop();}
});
