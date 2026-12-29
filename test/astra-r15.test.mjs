import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import vm from 'node:vm';
import { createRequire } from 'node:module';
import { getDefaultConfig } from '../src/config/schema.cjs';
import { load, importSettings, exportSettings } from '../src/config/transfer.cjs';
import { acquire } from '../src/daemon/ownership.cjs';
import { loadRuntimeAssets, buildFullMountExpression } from '../src/daemon/bundle.cjs';
import { link, plan } from '../src/daemon/modules.cjs';
import { createWindowReader } from '../src/telemetry/window-reader.cjs';
import { offline } from '../bin/manager.cjs';
const require=createRequire(import.meta.url);
const astra={...getDefaultConfig(),workspaceSkin:'astra'};
function fixture(t) {
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'astra-r15-'));
  const app=path.join(root,'application');fs.mkdirSync(app);
  t.after(()=>{
    assert.equal(path.dirname(root),os.tmpdir());assert.ok(/^astra-r15-[a-zA-Z0-9]+$/.test(path.basename(root)));
    fs.rmSync(root,{recursive:true,force:true});
  });
  return {root,app,file:path.join(root,'saved.json'),config:path.join(app,'config.json')};
}

test('R15 disabled code is neither read nor statted; no hidden optional CSS, fonts or linked fragments',t=>{
  const minimal={...astra,astraOrbit:'off',astraGlow:'off',astraRipple:'off',astraMission:'off',astraDeck:'off',astraCapsule:'off',astraFocus:'off',astraImages:'off',astraReading:'off',vialModule:'off',smoothCaret:'off',motionLevel:'off'};
  const full=loadRuntimeAssets({...astra,astraDrafts:'on'});
  const reads=[],stats=[];
  for(const [name,out] of [['statSync',stats],['readFileSync',reads]]){
    const fn=fs[name];t.mock.method(fs,name,(file,...args)=>{out.push(path.basename(file));return fn(file,...args)});
  }
  const a=loadRuntimeAssets(minimal);
  const names=a.names.map(n=>path.basename(n)).sort();
  assert.deepEqual(reads.sort(),names);assert.deepEqual(stats.sort(),names);
  assert.deepEqual(a.graph.runtime,['astra-studio.js','astra-skin.js','codex-prism-client.js']);
  assert.deepEqual(a.graph.fragments,[]);assert.deepEqual(a.graph.hud,['astra-hud.css']);
  assert.notEqual(a.hash,full.hash);assert.equal(loadRuntimeAssets({...minimal,astraPhase:'cathode'}),a);
  const classic=loadRuntimeAssets({...minimal,workspaceSkin:'classic',rippleMode:'off',mascot:'off'});
  assert.deepEqual(classic.names,['style.css','codex-prism-client.js']);
  for (const [asset,cfg] of [[a,minimal],[full,astra],[classic,getDefaultConfig()]]) {
    const code=buildFullMountExpression(asset,cfg,{},true);
    assert.doesNotMatch(code,/\/\*@module:/);new vm.Script(code);
  }
});
test('R15 all 256 fragment combinations compile; incomplete, duplicate and foreign slots are rejected',()=>{
  const parts=['Focus','Drafts','Images','Reading','Fleet','Prompts','Outline','Library'];
  const seen=new Set();
  for(let mask=0;mask<256;mask++){
    const cfg={...astra};parts.forEach((name,i)=>cfg['astra'+name]=mask&(1<<i)?'on':'off');
    const graph=plan(cfg), names=graph.fragments;
    assert.deepEqual(names.slice().sort(),parts.filter((_,i)=>mask&(1<<i)).map(n=>n.toLowerCase()).sort());
    const a=loadRuntimeAssets(cfg);seen.add(a.hash);
    for (const name of ['astra-workbench.js','astra-flow.js']) {
      const idx=graph.runtime.indexOf(name);if(idx>=0)new vm.Script(a.scripts[idx+1]);
    }
  }
  assert.equal(seen.size,256);
  for (const body of ['','/*@module:focus*//*@module:focus*/','/*@module:alien*/'])assert.throws(()=>link('astra-flow.js',body,new Map()),/module slot/);
});
test('R15 transfer strips consent, refuses overwrite and restores legacy defaults without merging old values',t=>{
  const {config,file,app}=fixture(t);
  fs.writeFileSync(config,JSON.stringify({...astra,astraAlerts:'system',astraDrafts:'on',astraSpeed:199,astraDay:'stasis'}));
  const exported=exportSettings(file,config);
  assert.equal(exported.astraAlerts,'app');assert.equal(exported.astraDrafts,'off');assert.equal(exported.astraSpeed,199);
  assert.equal(load(config).astraDrafts,'on');assert.deepEqual(load(file),exported);
  assert.throws(()=>exportSettings(file,config),{code:'EEXIST'});
  assert.throws(()=>exportSettings(path.join(app,'other.json'),config));
  fs.writeFileSync(file,JSON.stringify({workspaceSkin:'astra',astraAlerts:'system',astraDrafts:'on'}));
  assert.deepEqual(importSettings(file,config),astra);assert.deepEqual(load(config),astra);
});
test('v1.0.0 complete exports preserve disabled effects; partial and foreign keys are rejected',t=>{
  const {file,config}=fixture(t);
  const old={$format:'codex-prism/preferences/1',...astra,astraOrbit:'off'};
  delete old.astraGlow;delete old.astraRipple;
  fs.writeFileSync(file,JSON.stringify(old));
  assert.deepEqual(importSettings(file,config),{...astra,astraOrbit:'off',astraGlow:'off',astraRipple:'off'});
  for(const change of [{astraGlow:'on'},{astraRipple:'on'},{astraPhase:undefined},{extra:true}]){
    fs.writeFileSync(file,JSON.stringify({...old,...change}));assert.throws(()=>load(file));
  }
});
test('R15 rejects malformed and nonportable inputs without changing settings',t=>{
  const {config,file}=fixture(t);const original=JSON.stringify(astra);fs.writeFileSync(config,original);
  for(const raw of ['{','[]','{}','{"$format":"codex-prism/preferences/1"}','{"workspaceSkin":"classic","workspaceSkin":"astra"}',
      '{"astraPhase":"invalid"}','{"astraStars":"1"}','{"astraSpeed":210}','{"astraDayHour":0,"astraNightHour":0,"astraSchedule":"on"}',
      '{"__proto__":{}}','{"path":"secret"}','{"workspaceSkin":"astra"}'+' '.repeat(33000)]){
    fs.writeFileSync(file,raw);assert.throws(()=>importSettings(file,config));assert.equal(fs.readFileSync(config,'utf8'),original);
  }
  assert.throws(()=>importSettings(config,config));assert.throws(()=>importSettings('relative.json',config));
  assert.equal(fs.existsSync(path.join(path.dirname(config),'.daemon.pid')),false);
});
test('R15 import respects writer, installation and maintenance locks; diagnostic compiles without a live client',t=>{
  const {config,file,app}=fixture(t);fs.writeFileSync(file,JSON.stringify(astra));
  assert.equal(offline(config).configured,false);
  const release=acquire(config);try{assert.throws(()=>importSettings(file,config),{code:'EEXIST'})}finally{release()}
  for(const name of ['.prism-maint.pending','.prism-maint.lock','.prism-auto.lock']){
    const flag=path.join(app,name);fs.writeFileSync(flag,'fixture');
    assert.throws(()=>importSettings(file,config));assert.deepEqual(fs.readdirSync(app),[name]);
    assert.equal(path.dirname(flag),app);fs.unlinkSync(flag);
  }
  importSettings(file,config);const result=offline(config);assert.equal(result.skin,'astra');assert.equal(result.hash,loadRuntimeAssets(astra).hash);
  assert.deepEqual(fs.readdirSync(app),['config.json']);
});
test('R15 collector policy: no task code on minimal scan; monitor-only collects TTFT but not plans, agents or goals',async t=>{
  const {root}=fixture(t);const dir=path.join(root,'sessions');fs.mkdirSync(dir);
  const id='0193c332-a245-7000-8000-000000000001';
  const entries=[['session_meta',{id}],['event_msg',{type:'task_started',turn_id:'t1'}],['event_msg',{type:'plan_update',turn_id:'t1',plan:[{step:'private',status:'completed'}]}],['event_msg',{type:'task_complete',turn_id:'t1',time_to_first_token_ms:123,duration_ms:1300}]];
  const now=Date.now();fs.writeFileSync(path.join(dir,`rollout-2026-01-01-${id}.jsonl`),entries.map(([type,payload],i)=>JSON.stringify({type,payload,timestamp:new Date(now-3000+i*800).toISOString()})).join('\n')+'\n');
  const loaded=name=>!!require.cache[require.resolve('../src/telemetry/'+name+'.cjs')];
  const base=await createWindowReader(dir,null,{mission:false,capsule:false})(id,true);
  assert(!base.mission&&!base.capsule);assert(!loaded('rollout-mission'));assert(!loaded('rollout-capsule'));
  const monitor=await createWindowReader(dir,null,{mission:false,capsule:true})(id,true);
  assert.equal(monitor.capsule?.ttftMs,123);assert(!monitor.mission);assert(!loaded('thread-goal'));assert(!loaded('rollout-agents'));
  assert(!JSON.stringify(monitor).includes('private'));
  const task=await createWindowReader(dir,null,{mission:true,capsule:false})(id,false);
  assert(!task.capsule);assert.equal(task.mission?.plan[0].step,'private');
});

function requestFixture(t) {
  const {root}=fixture(t),dir=path.join(root,'sessions');fs.mkdirSync(dir);
  const id='0193c332-a245-7000-8000-000000000001',file=path.join(dir,`rollout-demo-${id}.jsonl`);
  const cache=require('../src/telemetry/project-overview.cjs').createRolloutCache();
  const reader=createWindowReader(dir,cache),read=()=>reader(id,true);
  const row=(type,payload,time=0)=>JSON.stringify({type,payload,timestamp:new Date(1700000000000+time).toISOString()})+'\n';
  const evt=(type,extra={},time=0)=>row('event_msg',{type,...extra},time);
  const start=turn_id=>evt('task_started',{turn_id});
  const ask=(message,props={})=>evt('user_message',{message,...props},2000);
  const append=(...items)=>fs.appendFileSync(file,items.join(''));
  append(row('session_meta',{id}),start('one'));
  return {id,file,dir,read,reader,cache,evt,start,ask,row,append};
}
test('Request: only selected live thread sees a short first request; no raw text in stats or window board',async t=>{
  const {id,reader,read,cache,file,append,ask}=requestFixture(t);
  append(ask('  摘要样本\n'+ '🚀'.repeat(100)+'尾部'),ask('later steering'));
  const d=await read(),r=d.turnState.request;assert.equal(d.mission,null);
  assert.equal(r.threadId,id);assert.equal(r.turnId,'one');assert(r.excerpt.startsWith('摘要样本 🚀'));assert(r.excerpt.endsWith('…'));assert.equal(Array.from(r.excerpt).length,96);
  assert(!JSON.stringify(cache.peek(file)).includes('摘要样本'));assert(!JSON.stringify(await reader(id)).includes('摘要样本'));
  const board=require('../src/daemon/window-board.cjs').createBoard(),entry={session:{closed:false}};
  board.observe(entry,{...d,threadId:id});assert(!JSON.stringify([entry,board.snapshot([entry],entry)]).includes('摘要样本'));
  assert(!JSON.stringify(await reader(id.slice(0,-1)+'2',true)).includes('摘要样本'));
  r.excerpt='changed';assert((await read()).turnState.request.excerpt.startsWith('摘要样本'));
});
test('Request: ignore arbitrary message roles, mismatched ids, unbound overlaps, past events, and rollback',async t=>{
  const {append,ask,read,row,evt,start}=requestFixture(t);
  append(row('response_item',{type:'message',role:'user',content:[{type:'input_text',text:'wrong'}]}),ask('wrong',{turn_id:'two'}),ask('wrong',{thread_id:'wrong'}),evt('user_message',{message:'wrong'},-1));
  assert.equal((await read()).turnState.request.excerpt,'');
  append(ask('first'),start('two'),ask('ambiguous'));assert.equal((await read()).turnState.request.excerpt,'');
  append(ask('second',{turn_id:'two'}));assert.equal((await read()).turnState.request.excerpt,'second');
  append(evt('thread_rolled_back'));assert.equal((await read()).turnState,null);
});
test('Request: known plan and standalone formal goal supersede excerpt, terminal status never asserts goal success',async t=>{
  const {append,ask,read,evt,id}=requestFixture(t);append(ask('excerpt'));
  const goal=method=>JSON.stringify({method,params:{threadId:id,turnId:'one',goal:{threadId:id,status:'active',objective:'real'}}})+'\n';
  append(goal('thread/goal/updated'));const first=await read();assert.equal(first.mission.goal.objective,'real');assert(!first.turnState.request);
  append(goal('thread/goal/cleared'));assert.equal((await read()).turnState.request.excerpt,'excerpt');
  append(evt('plan_update',{turn_id:'one',plan:[{step:'step',status:'pending'}]}));const plan=await read();assert.equal(plan.mission.plan[0].step,'step');assert(!plan.turnState.request);
  append(evt('turn_aborted',{turn_id:'one',duration_ms:3160}));const d=await read();assert.equal(d.turnState.status,'interrupted');assert.equal(d.turnState.durationMs,3160);assert.equal(d.turnState.request.excerpt,'excerpt');assert.equal(d.mission,null);
});
test('Request: reject provisional rows, replayed archive and disabled task reader; recheck changed middle bytes',async t=>{
  const {append,ask,read,dir,file,id,row}=requestFixture(t);
  const pad=row('other',{pad:'x'.repeat(5200)});append(pad,ask('first').trimEnd());assert(!(await read()).turnState.request);
  append('\n',pad);assert.equal((await read()).turnState.request.excerpt,'first');
  fs.writeFileSync(file,fs.readFileSync(file,'utf8').replace('first','other')+pad);assert.equal((await read()).turnState.request.excerpt,'other');
  assert(!(await createWindowReader(dir,null,{mission:false,capsule:true})(id,true)).turnState.request);
  const archive=path.join(dir,'..','archived_sessions');fs.mkdirSync(archive);fs.copyFileSync(file,path.join(archive,path.basename(file)));
  const dir2=path.join(dir,'..','empty');fs.mkdirSync(dir2);const older=await createWindowReader(dir2)(id,true);assert.equal(older.turnState.live,false);assert(!older.turnState.request);
});
test('Request: new native response_item only exposes aligned user.text authored in the current turn',async t=>{
  const {append,read,row,ask}=requestFixture(t);
  const message=(turn_id,kind,author)=>row('response_item',{type:'message',role:'user',content:[
    {type:'input_text',text:'injected context'},{type:'input_text',text:'selected prompt'}],
    internal_chat_message_metadata_passthrough:{turn_id,content_item_kinds:['environments.environment_context',kind],
      content_item_metadata:[{provenance:{type:'harness'}},{provenance:{type:author}}]}});
  append(ask('old',{turn_attribution:{turn_id:'other'}}),message('other','user.text','user'),message('one','user.text','harness'),message('one','other','user'));
  assert.equal((await read()).turnState.request.excerpt,'');
  append(message('one','user.text','user'));
  const result=await read();assert.equal(result.turnState.request.excerpt,'selected prompt');assert(!JSON.stringify(result).includes('injected context'));
});
test('Request: skip common credentials, metadata, oversized rows and image-only prompts',async t=>{
  const {append,start,ask,read}=requestFixture(t);let n=0;
  for(const text of ['token=redacted','<environment_context>','x'.repeat(140000),'', '密码：example']){
    const turn_id='safe'+n++;append(start(turn_id),ask(text,{turn_id}));assert.equal((await read()).turnState.request.excerpt,'');
  }
});
