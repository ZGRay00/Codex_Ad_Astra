import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import fixture from './host-fixture.cjs';
import { checked, createVersionCache, inspectExpression, validInspection, recovery, packageInfo } from '../src/compat/guard.cjs';
import { acquire } from '../src/daemon/ownership.cjs';
import { loadRuntimeAssets } from '../src/daemon/bundle.cjs';
import { CdpSession } from '../src/cdp/transport.cjs';
import { startDaemon, injectOnce, probeOnce, RPC_BINDING_NAME } from '../src/daemon/service.cjs';
const id='0193c332-a245-7000-8000-000000000001';
const assets=loadRuntimeAssets({workspaceSkin:'astra'});
const inspect=ctx=>vm.runInNewContext(inspectExpression(assets),ctx);
function settings(t){
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'prism-guard-'));
  t.after(()=>{assert.equal(path.dirname(root),path.resolve(os.tmpdir()));assert(path.basename(root).startsWith('prism-guard-'));fs.rmSync(root,{recursive:true,force:true});});
  const configPath=path.join(root,'config.json');fs.writeFileSync(configPath,'{"workspaceSkin":"astra"}');
  const pages=['A','B'].map(k=>({id:k,type:'page',url:'app://-/index.html',webSocketDebuggerUrl:'ws://127.0.0.1:9321/devtools/page/'+k}));
  t.mock.method(globalThis,'fetch',async url=>{assert(url.startsWith('http://127.0.0.1:9321/json/'));return {ok:true,json:async()=>url.endsWith('/version')?{webSocketDebuggerUrl:'ws://127.0.0.1:9321/devtools/browser/M'}:pages};});
  return {pages,root,configPath,sessionsDir:path.join(root,'sessions'),log(){},port:9321,autoLaunch:false,wakeOnStart:false};
}
function scheduler(t,opts){
  let next,now=1000;
  const real=setTimeout;
  t.mock.method(globalThis,'setTimeout',(fn,...args)=>{if(fn.name!=='tick')return real(fn,...args);next=fn;return 1;});
  t.mock.method(Date,'now',()=>now);
  const daemon=startDaemon(opts);t.after(()=>daemon.stop());
  return async(ms=2000)=>{now+=ms;const poll=next;next=null;assert.equal(typeof poll,'function');await poll();};
}
test('R10: package change is advisory, query is coalesced, bounded and fails closed on invalid data',async()=>{
  let now=0,n=0;
  const v=createVersionCache(()=>{if(++n===3)throw Error('unavailable');return n===1?'26.1218.6710.0\r\n':'27.1.7.0';},()=>now);
  assert.equal(v.get().comparison,'unknown');await Promise.all([v.refresh(),v.refresh()]);assert.equal(n,1);
  now=599999;assert.equal((await v.refresh()).comparison,'baseline');now++;assert.equal((await v.refresh()).comparison,'changed');
  now+=600000;assert.equal((await v.refresh()).installed,null);assert.equal(n,3);
  for(const value of ['27.01.0.0 private','USER\\home','v1.2','1.2.3.4\n5.6.7.8',{}])assert.equal(packageInfo(value).installed,null);
});
test('R10: unsupported engine, hidden/duplicate editors, lost footer and non-app route cannot write',()=>{
  const f=fixture(id);assert(validInspection(inspect(f)));
  const e=f.document.querySelectorAll('.ProseMirror')[0];
  for(const [code,change] of [['LOADING',g=>g.document.readyState='loading'],['ENGINE_UNSUPPORTED',g=>g.CSS=null],['AMBIGUOUS_COMPOSER',g=>g.document.querySelectorAll=()=>[e,e]],['WAIT_COMPOSER',g=>g.document.querySelectorAll=()=>[]],['NO_ACTIONS',g=>g.document.querySelectorAll=()=>[{...e,closest:s=>s.includes('ComposerLayoutRoot')?{closest:()=>true,querySelector:()=>null}:null}]],['OUTSIDE_HOST',g=>g.location.href='https://example.invalid/'],['OUTSIDE_HOST',g=>g.location.href='app://-/application-network']]){
    const ctx=fixture(id);change(ctx);const result=inspect(ctx);assert.equal(result.code,code);assert(!validInspection(result));
    assert.equal(vm.runInNewContext(checked('globalThis.written=true',true),ctx),null);assert(!ctx.written);
  }
  assert(!validInspection({code:'READY',id:'untrusted',healthy:true}));
});
test('R10: actual package probe is read-only across supported and waiting windows, no URL or thread IDs',async t=>{
  const opts=settings(t);opts.versionQuery=()=> '27.1.0.1';let closed=0;
  t.mock.method(CdpSession,'connect',async url=>{
    const ctx=fixture(id);if(url.endsWith('B'))ctx.document.querySelectorAll=()=>[];
    return {evaluate:expr=>vm.runInNewContext(expr,ctx),close(){closed++}};
  });
  const r=await probeOnce(opts);assert.equal(r.hostPackage.comparison,'changed');assert(!r.ok);
  assert.deepEqual(r.windows.map(w=>w.code),['READY','WAIT_COMPOSER']);assert.equal(closed,2);
  assert(!JSON.stringify(r).includes(id));assert(!JSON.stringify(r).includes('app://'));
});
test('R10: cold one-shot guard refuses unknown layout before loading any session or binding',async t=>{
  const opts=settings(t);let calls=0;
  t.mock.method(CdpSession,'connect',async()=>({evaluate:expr=>{calls++;assert(expr.startsWith('/*prism:inspect*/'));return {code:'NO_MAIN'};},close(){}}));
  const r=await injectOnce(opts);assert.equal(calls,2);assert(!r.ok);assert.equal(r.attached.length,0);assert(!fs.existsSync(opts.sessionsDir));
});
test('R10: one failed partial mount is cleaned and does not block a second window',async t=>{
  const opts=settings(t);let cleaned=0;
  t.mock.method(CdpSession,'connect',async url=>({close(){},async evaluate(expr){
    if(expr.startsWith('/*prism:inspect*/'))return {code:'READY',id:null,healthy:false};
    if(expr.includes('let ok = true;')){cleaned++;return true;}
    if(url.endsWith('A'))throw Error('synthetic mount failure');
    return {mounted:true,styleMounted:true};
  }}));
  const r=await injectOnce(opts);assert(!r.ok);assert.equal(cleaned,1);assert.equal(r.attached.length,1);
  assert(!fs.existsSync(path.join(opts.root,'.daemon.pid')));
});
test('R10: lock and interrupted transaction veto both launches; old release cannot delete a newer PID',async t=>{
  const o=settings(t),file=path.join(o.root,'.daemon.pid');
  for(const flag of ['.prism-maint.lock','.prism-maint.pending']){
    const f=path.join(o.root,flag);fs.writeFileSync(f,'');assert.throws(()=>startDaemon(o),{code:'EMAINTENANCE'});
    await assert.rejects(injectOnce(o),{code:'EMAINTENANCE'});assert(!fs.existsSync(file));fs.unlinkSync(f);
  }
  const release=acquire(o.configPath);fs.writeFileSync(file,'123456789\n');release();assert.equal(fs.readFileSync(file,'utf8'),'123456789\n');
});
test('R10: backoff caps and resets, successful remount loop cools off independently of theme changes',()=>{
  let now=0;const g=recovery(()=>now);
  for(const ms of [1000,2000,4000,8000,16000,32000,60000,60000]){assert.equal(g.fail(),ms);now+=ms-1;assert(!g.ready());now++;assert(g.ready());}
  g.success();assert.equal(g.fail(),1000);now+=1000;
  for(const k of ['a','a','a','b','a','a','a'])assert(g.mount(k));assert(!g.mount('a'));now+=29999;assert(!g.ready());now++;assert(g.ready()&&g.mount('a'));
});
test('R10: incompatible renderer suspends, RPC disabled, returns with fresh mount while second window stays healthy',async t=>{
  const o=settings(t),events=[],mocks={};let compatible=false;
  t.mock.method(CdpSession,'connect',async url=>{
    const name=url.at(-1);let owned=false;
    const s={closed:false,close(){this.closed=true;},on(_,fn){this.rpc=fn;},async send(method){events.push(name+method);},async evaluate(expr){
      if(expr.startsWith('/*prism:inspect*/'))return name==='A'&&!compatible?{code:'NO_ACTIONS',owned}:{code:'READY',owned,id:null,healthy:owned};
      if(expr.includes('globalThis.__CODEX_PRISM_INIT_CONFIG__ = ')){owned=true;events.push(name+'mount');return {mounted:true,styleMounted:true};}
      if(expr.includes('let ok = true;')){owned=false;events.push(name+'down');return true;}
      return true;
    }};mocks[name]=s;return s;
  });
  const poll=scheduler(t,o);await poll();assert(events.includes('Bmount'));assert(!events.includes('ARuntime.addBinding'));
  compatible=true;await poll();compatible=false;await poll();assert(events.includes('Adown'));assert(events.includes('ARuntime.removeBinding'));
  mocks.A.rpc({name:RPC_BINDING_NAME,payload:JSON.stringify({action:'updateConfig',patch:{astraAlerts:'off'}})});
  assert(!fs.readFileSync(o.configPath,'utf8').includes('astraAlerts'));
  compatible=true;await poll();assert.equal(events.filter(e=>e==='Amount').length,2);assert.equal(events.filter(e=>e==='Bmount').length,1);assert(!mocks.B.closed);
});
test('Preview, search and editor turnover pause one window without spending the remount budget',async t=>{
  const o=settings(t),events=[],mocks={};let state='READY',covered=false;
  t.mock.method(CdpSession,'connect',async url=>{
    const name=url.at(-1);let owned=false;
    return mocks[name]={closed:false,close(){this.closed=true;},on(_,fn){this.rpc=fn;},async send(method){events.push(name+method);},async evaluate(expr){
      if(expr.startsWith('/*prism:inspect*/'))return name==='A'&&state!=='READY'?{code:state,owned,retain:owned,covered}:{code:'READY',owned,id:null,healthy:owned};
      if(expr.includes('globalThis.__CODEX_PRISM_INIT_CONFIG__ = ')){owned=true;events.push(name+'mount');return {mounted:true,styleMounted:true};}
      if(expr.includes('let ok = true;')){owned=false;events.push(name+'down');return true;}
      events.push(name+'write');return true;
    }};
  });
  const poll=scheduler(t,o);await poll();
  for(let i=0;i<6;i++){
    state=i%2?'WAIT_COMPOSER':'AMBIGUOUS_COMPOSER';const before=events.filter(e=>e.startsWith('A')).length;await poll();
    mocks.A.rpc({name:RPC_BINDING_NAME,payload:JSON.stringify({action:'updateConfig',patch:{astraAlerts:'off'}})});
    assert(!fs.readFileSync(o.configPath,'utf8').includes('astraAlerts'));
    assert.equal(events.filter(e=>e.startsWith('A')).length,before,events.join(','));
    state='READY';await poll();assert.equal(events.filter(e=>e==='Amount').length,1);
  }
  covered=true;state='WAIT_COMPOSER';await poll();await poll(25000);state='READY';await poll();
  assert(!events.includes('Adown'));assert.equal(events.filter(e=>e==='ARuntime.addBinding').length,1);
  covered=false;state='WAIT_COMPOSER';await poll();await poll(10000);assert(events.includes('Adown'));
  state='READY';await poll();assert.equal(events.filter(e=>e==='Amount').length,2);
  assert.equal(events.filter(e=>e==='Bmount').length,1);assert(!events.includes('Bdown'));
});
test('R10: detached bridge, failed attachment and evaluation retry without launching or leaking an error',async t=>{
  const o=settings(t);o.pages.length=1;const [page]=o.pages.splice(0);let attempts=0,mounted=0;const logs=[];o.log=(...args)=>logs.push(args);
  t.mock.method(CdpSession,'connect',async()=>{
    if(++attempts===1)throw Error('private-evaluation-value');
    return {closed:false,on(){},send:async()=>{},close(){this.closed=true;},async evaluate(expr){
      if(expr.startsWith('/*prism:inspect*/')){if(attempts===2)throw Error('private-evaluation-value');return {code:'READY',healthy:false,id:null};}
      if(expr.includes('globalThis.__CODEX_PRISM_INIT_CONFIG__ = ')){mounted++;return {mounted:true,styleMounted:true};}return true;
    }};
  });
  const poll=scheduler(t,o);await poll();o.pages.push(page);await poll(999);assert.equal(attempts,0);await poll(1);assert.equal(attempts,1);
  await poll(999);assert.equal(attempts,1);await poll(1);assert.equal(attempts,2);await poll(1999);assert.equal(attempts,2);await poll(1);
  assert.equal(mounted,1);assert(!JSON.stringify(logs).includes('private-evaluation-value'));
});
