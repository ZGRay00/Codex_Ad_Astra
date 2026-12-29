import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
import fixture from './host-fixture.cjs';
import { startDaemon, removeOnce, RPC_BINDING_NAME } from '../src/daemon/service.cjs';
import { CdpSession } from '../src/cdp/transport.cjs';
import { loadRuntimeAssets, buildFullMountExpression, buildHealthCheckExpression } from '../src/daemon/bundle.cjs';
import { queryThread, queryLiveThread, guardThread } from '../src/telemetry/window-reader.cjs';
import { sanitizeConfig } from '../src/config/schema.cjs';

test('Astra never revives an old launch thread when the live sidebar disappears', () => {
  const id='0193c332-a245-7000-8000-000000000001';
  const page={URL,location:{href:'app://-/index.html?initialRoute=%2Flocal%2F'+id},document:{querySelectorAll:()=>[]}};
  assert.equal(vm.runInNewContext(queryThread,page),id);
  assert.equal(vm.runInNewContext(loadRuntimeAssets({workspaceSkin:'astra'}).selector,page),null);
  assert.equal(vm.runInNewContext(guardThread(id,'42',true),page),null);
  page.location.href='app://-/local/'+id;
  assert.equal(vm.runInNewContext(guardThread(id,'42',true),page),42);
});

test('Astra opt-in compiles a self-contained runtime without loading the mascot or ripple engines', t => {
  const classic = loadRuntimeAssets();
  const read = t.mock.method(fs, 'readFileSync');
  const cfg = sanitizeConfig({ workspaceSkin:'astra' });
  const astra = loadRuntimeAssets(cfg);
  const names = read.mock.calls.map(call=>path.basename(call.arguments[0]));
  assert(!names.some(s=>/^(dual-mascot|ripple-)/.test(s)));
  assert(names.includes('smooth-caret.js') && names.includes('vial-core.js'));
  assert.equal(names.filter(s=>s.endsWith('.woff2')).length,3);
  assert.equal((astra.css.match(/data:font\/woff2;base64,/g)||[]).length,3);
  assert.doesNotMatch(astra.css,/url\(\s*["']?https?:/);
  assert.notEqual(astra.hash,classic.hash);
  assert.equal(loadRuntimeAssets(cfg),astra);
  assert.equal(loadRuntimeAssets(sanitizeConfig({workspaceSkin:'unknown'})).hash,classic.hash);
  new vm.Script(buildFullMountExpression(astra,cfg,{}));
});

test('synthetic rollout → daemon: suppress classic, switch skin, off/on replay before poll and no plaintext in logs/config',async t=>{
  const d=fs.mkdtempSync(path.join(os.tmpdir(),'prism-r4-'));
  t.after(()=>{
    assert.equal(path.dirname(d),path.resolve(os.tmpdir()));assert.ok(path.basename(d).startsWith('prism-r4-'));
    fs.rmSync(d,{recursive:true,force:true});
  });
  const sessionsDir=path.join(d,'sessions'),configPath=path.join(d,'config.json');
  fs.mkdirSync(sessionsDir);fs.writeFileSync(configPath,JSON.stringify({pollIntervalMs:15000}));
  const id='0193c332-a245-7000-8000-000000000001';
  const step='LOCAL_ONLY_任务_'+Date.now();
  const rows=[{type:'session_meta',payload:{id}}, {type:'event_msg',payload:{type:'task_started',turn_id:'step01'}},
    {type:'response_item',payload:{type:'function_call',name:'update_plan',call_id:'plan-1',arguments:JSON.stringify({plan:[{step,status:'in_progress'}]})}},
    {type:'response_item',payload:{type:'function_call_output',call_id:'plan-1',output:'Plan updated'}}];
  fs.writeFileSync(path.join(sessionsDir,`rollout-testing-${id}.jsonl`),rows.map(r=>JSON.stringify(r)).join('\n')+'\n');
  const page={type:'page',id:'A1',url:'app://-/index.html',webSocketDebuggerUrl:'ws://127.0.0.1:9321/devtools/page/A1'};
  t.mock.method(globalThis,'fetch',async url=>({ok:true,json:async()=>url.endsWith('/version')?{webSocketDebuggerUrl:'ws://127.0.0.1:9321/devtools/browser/B1'}:[page]}));
  const logs=[],mounts=[],deltas=[];let notify,expectedHealth='';
  const session={closed:false,send:async()=>{},on(name,callback){notify=callback},close(){this.closed=true},async evaluate(expr){
    if(expr.startsWith('/*prism:inspect*/'))return {code:'READY',id,healthy:!!expectedHealth&&expr.includes(expectedHealth)};
    if(expr.includes('globalThis.__CODEX_PRISM_INIT_CONFIG__ = ')){
      const astra=expr.includes('data:font/woff2;base64,');
      expectedHealth=buildHealthCheckExpression(loadRuntimeAssets(JSON.parse(fs.readFileSync(configPath))).hash);
      mounts.push([astra,expr.includes(step)]);return {mounted:true,styleMounted:true};
    }
    if(expr.includes('?.updateTelemetry?.')){
      return vm.runInNewContext(expr,fixture(id,{__codexPrism:{updateTelemetry:data=>{deltas.push(data);return true}}}));
    }
    return true;
  }};
  t.mock.method(CdpSession,'connect',async()=>session);
  const wait=async fn=>{for(let i=0;i<150&&!fn();i++)await new Promise(resolve=>setTimeout(resolve,10));assert.ok(fn(),JSON.stringify(logs))};
  const patch=patch=>notify({name:RPC_BINDING_NAME,payload:JSON.stringify({action:'updateConfig',patch})});
  const daemon=startDaemon({sessionsDir,configPath,port:9321,autoLaunch:false,wakeOnStart:false,log:(...msg)=>logs.push(msg)});
  try {
    assert.equal((await removeOnce({configPath,port:9321})).reason,'DAEMON_LOCK_PRESENT');
    await wait(()=>mounts.length===1);assert.deepEqual(mounts[0],[false,false]);
    patch({workspaceSkin:'astra'});await wait(()=>mounts.length===2);assert.deepEqual(mounts[1],[true,true]);
    patch({astraMission:'off'});await wait(()=>mounts.length===3);assert.deepEqual(mounts[2],[true,false]);
    patch({astraMission:'on'});await wait(()=>mounts.length===4);assert.deepEqual(mounts[3],[true,true]);
    patch({astraMission:'off'});patch({astraMission:'on'});await wait(()=>deltas.some(x=>x.mission?.plan?.[0]?.step===step));assert(deltas.every(x=>!x.mission||x.mission.plan[0].step===step));
    patch({workspaceSkin:'classic'});await wait(()=>mounts.length===5);assert.deepEqual(mounts[4],[false,false]);
    assert(!JSON.stringify(logs).includes(step));assert(!fs.readFileSync(configPath,'utf8').includes(step));
  } finally { daemon.stop(); }
});
