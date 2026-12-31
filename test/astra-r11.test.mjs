import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {installer} from '../bin/auto.cjs';
import {watch} from '../bin/shortcut-guard.cjs';
import {updateRecovery,recoveryScript} from '../bin/resident.cjs';
import {startDaemon} from '../src/daemon/service.cjs';
import {CdpSession} from '../src/cdp/transport.cjs';
function fixture(t){
  const base=fs.mkdtempSync(path.join(os.tmpdir(),'r11-fixture-'));
  t.after(()=>{if(path.dirname(base)===path.resolve(os.tmpdir())&&path.basename(base).startsWith('r11-fixture-'))fs.rmSync(base,{recursive:true});});
  const at=p=>path.join(base,p),links=['Login','Programs','Desktop'].map(at);
  const osApi={links,official:()=>1,active:()=>true,start(){},stop(){},
    readLink:p=>({description:'Codex Prism / Astra',args:'',dir:base,target:at('PrismResident.exe')}),
    build(dir){return ['EXE','WATCH','OPEN1','OPEN2'].map((v,i)=>{const f=path.join(dir,''+i);fs.writeFileSync(f,v);return f;});}};
  return {base,at,osApi,links,run:installer(base,osApi)};
}
test('R11: backed-up installer links restore missing entries and verified argument drift only',async t=>{
  const {links,osApi,run,base}=fixture(t);await run('install');
  assert.equal(path.dirname(links[0]),base);fs.unlinkSync(links[0]);fs.writeFileSync(links[1],'missing flag');fs.writeFileSync(links[2],'personal');
  const orig=osApi.readLink;osApi.readLink=p=>p===links[2]?{description:'other'}:orig(p);
  assert.deepEqual((await run('status')).entries,['missing','drift','foreign']);
  assert.deepEqual(await run('repair'),['restored','restored','foreign']);
  assert.deepEqual(links.map(p=>fs.readFileSync(p,'utf8')),['WATCH','OPEN1','personal']);
  assert.equal(fs.readdirSync(base).filter(x=>x.endsWith('.bak')).length,1);
  assert.deepEqual(await run('repair'),['intact','intact','foreign']);
  await run('uninstall');assert.equal(fs.readFileSync(links[2],'utf8'),'personal');
});
test('R11: recheck wrong target, veto tampered backup, maintenance and hardlinks',async t=>{
  const {base,links,osApi,at,run}=fixture(t);await run('install');
  osApi.readLink=()=>({description:'Codex Prism / Astra',args:'--open',target:at('elsewhere.exe'),dir:base,icon:at('PrismResident.exe')});
  fs.writeFileSync(links[1],'redirect');fs.linkSync(links[2],at('copy'));
  const marker=at('.prism-auto.enabled'),s=JSON.parse(fs.readFileSync(marker));s.copies[0]='AAAA';fs.writeFileSync(marker,JSON.stringify(s));fs.writeFileSync(links[0],'bad');
  assert.deepEqual(await run('repair'),['invalid-backup','restored','unsafe']);
  fs.writeFileSync(at('.prism-maint.pending'),'pending');await assert.rejects(run('repair'),{code:'EMAINTENANCE'});
});
test('R11: passive guard never runs a repair when intact or repeatedly on the same drift',async t=>{
  const {base,links,run}=fixture(t);await run('install');let calls=0;
  const poll=watch(base,links,async()=>{calls++;return true;});await poll(1);assert.equal(calls,0);
  fs.writeFileSync(links[2],'short');await poll(100);assert.equal(calls,0);await poll(90001);await poll(180001);assert.equal(calls,1);
  fs.writeFileSync(links[2],'shorter?');await poll(270001);assert.equal(calls,2);
});
test('R11: repeated removal between consecutive checks cannot match a previous repaired signature',async t=>{
  const {base,links,run}=fixture(t);await run('install');let calls=0;
  const poll=watch(base,links,async()=>{calls++;await run('repair');return true;});
  for(const at of [1,90001]){
    assert.equal(path.dirname(links[0]),base);fs.unlinkSync(links[0]);await poll(at);
    assert.equal(fs.readFileSync(links[0],'utf8'),'WATCH');
  }
  assert.equal(calls,2);
});
test('R11: repeated loss is repaired even alongside a permanently customized link',async t=>{
  const {base,links,run,osApi}=fixture(t);await run('install');let calls=0;
  const orig=osApi.readLink;osApi.readLink=p=>({...orig(p),args:'--open'});
  fs.writeFileSync(links[2],'my icon');
  const poll=watch(base,links,async()=>{calls++;await run('repair');return true;});
  for(const at of [1,90001]){
    assert.equal(path.dirname(links[0]),base);fs.unlinkSync(links[0]);await poll(at);
    assert.equal(fs.readFileSync(links[0],'utf8'),'WATCH');
  }
  await poll(180001);await poll(270001);
  assert.equal(calls,2);assert.equal(fs.readFileSync(links[2],'utf8'),'my icon');
});
test('R11: native recovery does not require an earlier connection; cancel, ownership, epoch and debounce apply',async()=>{
  let clock=1,answer=false,allowed=false,opens=0,calls=0;
  const w=updateRecovery({ordinary:true,clock:()=>clock,offer:async(v,n)=>{assert(n);calls++;return answer;},allowed:()=>allowed,open:()=>opens++});
  assert(!await w.missing());answer=true;assert(!await w.missing());assert.equal(calls,1);
  clock+=90000;assert(!await w.missing());allowed=true;w.appeared();const pending=w.missing();w.healthy('new','26.2.3.4');assert(!await pending);
  assert.deepEqual(await Promise.all([w.missing(),w.missing()]),[true,false]);assert.equal(opens,1);
  const script=recoveryScript('0.0.0.0',true);assert.match(script,/TotalSeconds -lt 300/);assert.match(script,/WaitForExit\(120000\)/);assert.doesNotMatch(script,/\.Kill\(|SendKeys|Stop-Process|Start-Process|CloseMainWindow/);
});
test('R11: login idle does not poll CDP; presence wakes; cold shell precedes telemetry and is reused',async t=>{
  const {at}=fixture(t);fs.writeFileSync(at('config.json'),JSON.stringify({workspaceSkin:'astra'}));
  let next,gets=0,ready=false,mounted=false,events=[];
  const real=setTimeout;t.mock.method(globalThis,'setTimeout',(fn,ms,...args)=>{if(fn.name!=='tick')return real(fn,ms,...args);next={fn,ms};return 1;});
  t.mock.method(globalThis,'fetch',async url=>{gets++;return {ok:true,json:async()=>url.endsWith('/version')?{webSocketDebuggerUrl:'ws://127.0.0.1:9351/devtools/browser/X'}:[{type:'page',id:'A1',url:'app://-/index.html',webSocketDebuggerUrl:'ws://127.0.0.1:9351/devtools/page/A1'}]};});
  t.mock.method(CdpSession,'connect',async()=>({closed:false,on(){},send:async()=>{},close(){this.closed=true;},evaluate:async exp=>{
    if(exp.startsWith('/*prism:inspect*/'))return ready?{code:'READY',healthy:mounted,id:null}:{code:'WAIT_COMPOSER'};
    if(exp.includes('globalThis.__CODEX_PRISM_INIT_TELEMETRY__ = ')){
      assert(exp.includes('const prismStartup = false && !globalThis.__codexPrism;'));
      assert(exp.includes('globalThis.__CODEX_PRISM_INIT_TELEMETRY__ = {"threadId":null};'));events.push('paint');mounted=true;return {mounted:true,styleMounted:true};
    }
    if(exp.includes('updateTelemetry'))events.push('delta');return true;
  }}));
  const handoffs=[];
  const daemon=startDaemon({configPath:at('config.json'),sessionsDir:at('sessions'),port:9351,resident:true,autoLaunch:false,wakeOnStart:false,log(){},
    onInitialMount(){handoffs.push([...events]);},onHealthyBridge(){events.push('ready');}});
  try{
    await next.fn();assert.equal(gets,0);assert.equal(next.ms,60000);daemon.bridgeAppeared();assert.equal(next.ms,0);
    await next.fn();assert.deepEqual(events,[]);assert(next.ms<=200);ready=true;await next.fn();await next.fn();
    assert.deepEqual(events.slice(0,3),['paint','delta','ready']);assert.equal(events.filter(x=>x==='paint').length,1);
    assert.deepEqual(handoffs,[['paint']]);
    const n=gets;daemon.idle();await next.fn();assert.equal(gets,n);
  }finally{daemon.stop();}
});
