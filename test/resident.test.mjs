import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
import {startDaemon} from '../src/daemon/service.cjs';
import {CdpSession} from '../src/cdp/transport.cjs';
import {loadRuntimeAssets} from '../src/daemon/bundle.cjs';
import host from './host-fixture.cjs';
test('resident: hot configuration reaches both windows, including after target replacement',async t=>{
  const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'prism-config-'));
  const configPath=path.join(tmp,'config.json');
  const save=themeOverride=>fs.writeFileSync(configPath,JSON.stringify({workspaceSkin:'astra',themeOverride,pollIntervalMs:1000}));
  save('light');const ids=['A1','A2'], states=new Map(),sessions=[];
  t.mock.method(globalThis,'fetch',async url=>({ok:true,json:async()=>url.endsWith('version')?
    {webSocketDebuggerUrl:'ws://127.0.0.1:9321/devtools/browser/B1'}:
    ids.map(id=>({type:'page',id,url:'app://-/index.html',webSocketDebuggerUrl:'ws://127.0.0.1:9321/devtools/page/'+id}))}));
  t.mock.method(CdpSession,'connect',async url=>{
    const id=url.split('/').pop();sessions.push(id);
    const ctx=host(null,{__codexPrismBundleHash:loadRuntimeAssets({workspaceSkin:'astra'}).hash,
      __codexPrism:{updateTelemetry:()=>true,updateConfig(c){states.set(id,c.themeOverride);return true;}}});
    return {closed:false,send:async()=>{},on(){},close(){this.closed=true;},async evaluate(expr){return vm.runInNewContext(expr,ctx);}};
  });
  const h=startDaemon({configPath,port:9321,sessionsDir:path.join(tmp,'sessions'),wakeOnStart:false,autoLaunch:false,log(){}});
  const wait=async value=>{for(let i=0;i<160&&!ids.every(id=>states.get(id)===value);i++)await new Promise(r=>setTimeout(r,25));assert(ids.every(id=>states.get(id)===value));};
  try {await wait('light');ids[1]='A3';save('dark');h.bridgeAppeared();await wait('dark');assert.deepEqual(sessions,['A1','A2','A3']);assert.equal(states.get('A2'),'light');}
  finally {h.stop();assert.equal(path.dirname(tmp),path.resolve(os.tmpdir()));assert(path.basename(tmp).startsWith('prism-config-'));fs.rmSync(tmp,{recursive:true,force:true});}
});
import {coordinator,coldOpening,updateRecovery,recoveryScript} from '../bin/resident.cjs';
import {getDefaultConfig} from '../src/config/schema.cjs';

test('Update: same-port new browser and new port after backoff replace sessions without a click', async t=>{
  const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'prism-update-'));
  const file=path.join(tmp,'DevToolsActivePort'),connections=[],closed=[],healthy=[];
  let now=0,next,port=9321,token='old',online=true,versions=0;
  const marker=()=>fs.writeFileSync(file,`${port}\n/devtools/browser/${token}`);marker();
  const real=setTimeout;
  t.mock.method(globalThis,'setTimeout',(fn,...args)=>{if(fn.name!=='tick')return real(fn,...args);next=fn;return 1;});
  t.mock.method(Date,'now',()=>now);
  t.mock.method(globalThis,'fetch',async url=>({ok:online&&url.startsWith(`http://127.0.0.1:${port}/`),json:async()=>url.endsWith('/version')?
    {webSocketDebuggerUrl:`ws://127.0.0.1:${port}/devtools/browser/${token}`}:
    [{type:'page',id:'A1',url:'app://-/index.html',webSocketDebuggerUrl:`ws://127.0.0.1:${port}/devtools/page/A1`}]}));
  t.mock.method(CdpSession,'connect',async()=>{
    const name=token;connections.push(name);
    return {closed:false,send:async()=>{},on(){},close(){this.closed=true;closed.push(name);},async evaluate(expr){
      return expr.startsWith('/*prism:inspect*/')?{code:'READY',id:null,healthy:true}:true;
    }};
  });
  const h=startDaemon({configPath:path.join(tmp,'config.json'),sessionsDir:path.join(tmp,'sessions'),userDataDir:tmp,
    autoLaunch:false,wakeOnStart:false,log(){},versionQuery:()=>`26.1.${++versions}.0`,onHealthyBridge:(key,v)=>healthy.push([key,v])});
  const poll=async ms=>{now+=ms;const tick=next;next=null;await tick();};
  try {
    await poll(100);token='samePort';marker();await poll(100);assert.deepEqual(connections,['old','samePort']);
    online=false;await poll(100);await poll(1000);await poll(2000);await poll(4000);
    online=true;token='newPort';port=9322;marker();await poll(100);await poll(100);
    assert.deepEqual(connections,['old','samePort','newPort']);assert.deepEqual(closed,['old','samePort']);
    assert.equal(versions,3);assert.equal(healthy.at(-1)[1],'26.1.3.0');
    fs.writeFileSync(file,`${port}\n/devtools/browser/mismatch`);await poll(100);assert.equal(closed.at(-1),'newPort');assert.equal(connections.length,3);
  } finally {h.stop();assert.equal(path.dirname(tmp),path.resolve(os.tmpdir()));assert(path.basename(tmp).startsWith('prism-update-'));fs.rmSync(tmp,{recursive:true,force:true});}
});
test('Update: consent is one-shot, bounded, and cancelled by another healthy bridge or an ownership veto',async()=>{
  let now=0,asked=0,opened=0,allow=true,approve=true;
  const seen=[];
  const w=updateRecovery({clock:()=>now,offer:async v=>{asked++;seen.push(v);return approve;},allowed:()=>allow,open:()=>opened++});
  assert(!await w.missing());w.healthy('B1','26.1.1.0');w.healthy('B1','26.1.2.0');now=7999;assert(!await w.missing());assert.equal(asked,0);
  now++;assert.deepEqual(await Promise.all([w.missing(),w.missing()]),[true,false]);assert.deepEqual(seen,['26.1.1.0']);
  assert(!await w.missing());w.healthy('B2','26.1.2.0');now+=9000;approve=false;assert(!await w.missing());
  w.healthy('B3','26.1.3.0');now+=9000;approve=true;allow=false;assert(!await w.missing());
  w.healthy('B4','26.1.4.0');now+=9000;allow=true;const late=w.missing();w.healthy('B5','26.1.5.0');assert(!await late);
  now+=120001;assert(!await w.missing());assert.equal(asked,4);assert.equal(opened,1);
  assert.throws(()=>recoveryScript("1.2.3.4';exit"));
  const ps=recoveryScript('26.1.2.0');assert.match(ps,/WaitForExit\(120000\)/);assert.match(ps,/remote-debugging/);
  assert.doesNotMatch(ps,/Stop-Process|taskkill|\.Kill\(|CloseMainWindow|Start-Process|SendKeys/i);
});
import {launchCodexWithBridge} from '../src/daemon/service.cjs';
function fixture(opts={}) {
  const messages=[]; let calls=0;
  const gate=coordinator({signal:s=>messages.push(s),allowed:()=>true,
    launch:async o=>{calls++;o.onSpawn(121);return {ok:true};},...opts});
  return {gate,messages,count:()=>calls};
}
test('on-demand: no launch for login, recovery, polling, exit, legacy warm or invalid requests',async()=>{
  const f=fixture();for(const action of ['login','watch','recover','probe','exit','warm',true,false,undefined,null])assert.equal(await f.gate.request(action),false);
  assert.equal(f.count(),0);assert.deepEqual(f.messages,[]);
});
test('on-demand: only explicit clicks start, coalesced, no relaunch on disappearance',async()=>{
  const f=fixture();assert.deepEqual(await Promise.all([f.gate.request('open'),f.gate.request('open')]),[true,false]);assert.deepEqual(f.messages,['STARTING','BRIDGE']);
  await f.gate.request('exit');assert.equal(f.count(),1);assert(await f.gate.request('open'));f.gate.stop();assert.equal(await f.gate.request('open'),false);assert.equal(f.count(),2);
});
test('native opening: one per actual spawn, never on login, reuse or a duplicate click',async()=>{
  const messages=[],signal=s=>messages.push(s);
  let reuse=true;
  const cfg={...getDefaultConfig(),workspaceSkin:'astra',astraIntro:'on',astraPhase:'stasis',language:'zh-CN',astraFps:'15'};
  const opening=coldOpening(signal,()=>cfg);
  const gate=coordinator({opening,signal,allowed:()=>true,launch:async o=>{if(!reuse)o.onSpawn(123);return {ok:true};}});
  await gate.request('login');await gate.request('open');assert.deepEqual(messages,['BRIDGE']);
  reuse=false;messages.length=0;
  assert.deepEqual(await Promise.all([gate.request('open'),gate.request('open')]),[true,false]);
  assert.deepEqual(messages.map(x=>x.split(' ')[0]),['STARTING','INTRO','BRIDGE']);
  let last;
  for(let i=0;i<12;i++) {
    const line=messages.at(-2);assert.match(line,/^INTRO D zh 15 [A-Za-z0-9+/]+=*$/);
    const quote=Buffer.from(line.split(' ')[4],'base64').toString('utf8');
    assert.match(quote,/。$/);assert.notEqual(quote,last);last=quote;await gate.request('open');
  }
  Object.assign(cfg,{language:'en',astraPhase:'auto',themeOverride:'light',astraFps:'60'});
  opening();assert.match(messages.at(-1),/^INTRO L en 60 /);
  assert.match(Buffer.from(messages.at(-1).split(' ')[4],'base64').toString('utf8'),/^[A-Za-z ,]+\.$/);
});
test('native opening: one surface from spawn through host arrival; never replay after mount',()=>{
  const cs=fs.readFileSync(new URL('../PrismResident.cs',import.meta.url),'utf8');
  const intro=cs.slice(cs.indexOf('sealed class Intro'),cs.indexOf('sealed class Sky'));
  assert.match(intro,/end==0 && elapsed.ElapsedMilliseconds<2000 &&[\s\S]*?\|\| ForegroundHost\(front\)/);
  assert.match(intro,/ShowActivated=false/);
  assert.doesNotMatch(intro,/\.Owner\s*=|Topmost\s*=\s*true|\.Activate\(|CenterScreen|Math.min\(760/i);
  assert.match(intro,/EnsureHandle\(\);[\s\S]*if\(!CanShow\(initial\)\)return;\s*win\.Show\(\);[\s\S]*timer\.Tick/);
  assert.equal(intro.match(/win\.Show\(\)/g)?.length,1);
  assert.match(intro,/WorkArea\(out area\) : ClientArea\(host,out area\)/);
  assert.match(intro,/if\(!ForegroundHost\(front\)\)return false;[\s\S]*host=front;/);
  assert.match(intro,/if\(!arriving && next.Equals\(area\)\)return true;[\s\S]*SetWindowPos\(handle,IntPtr.Zero,[^;]+arriving\?0x10u:0x14u\)/);
  assert.match(intro,/end!=0 \|\| ms>=12000[\s\S]*!Follow\(ref host,initial,handle,GetForegroundWindow\(\),ref area\)[\s\S]*timer\.Stop\(\)/);
  assert.match(cs,/if\(msg=="BRIDGE" && opening!=null\)opening.bridge=true;\s*if\(msg=="PAINTED" \|\| msg=="MOUNTED"\)FinishIntro\(true\);/);
});
test('native opening: respects opt-out, quiet motion and performance settings',()=>{
  const messages=[],signal=s=>messages.push(s),cfg={...getDefaultConfig(),workspaceSkin:'astra',astraIntro:'on'};
  for(const patch of [{workspaceSkin:'classic'},{astraIntro:'off'},{motionLevel:'off'},{motionLevel:'subtle'},{performanceMode:'performance'}]) {
    coldOpening(signal,()=>({...cfg,...patch}))();
  }
  coldOpening(signal,()=>{throw Error('invalid config')})();assert.deepEqual(messages,[]);
});
test('on-demand: busy host or maintenance veto a manual launch',async()=>{
  const f=fixture({allowed:()=>false});assert.equal(await f.gate.request('open'),false);assert.equal(f.count(),0);assert.deepEqual(f.messages,['BUSY']);
});
test('on-demand: alias error is retryable only on next click',async()=>{
  let n=0;const f=fixture({launch:async o=>{assert(o.resident);assert(!o.wakeOnStart);assert(!o.triggerSingletonWake);assert(o.canLaunch());if(++n===1)throw Error('temporarily missing');return {ok:true};}});
  assert.equal(await f.gate.request('open'),false);await f.gate.request('probe');assert.equal(n,1);assert(await f.gate.request('open'));assert.equal(n,2);
});
test('on-demand: no tray, auto-launch, window hiding or passive host start',()=>{
  const cs=fs.readFileSync(new URL('../PrismResident.cs',import.meta.url),'utf8');assert.doesNotMatch(cs,/NotifyIcon|ShowWindow|Standby|GetLastInputInfo|System.Windows.Forms|"warm"/);assert.match(cs,/if\(!click\)return;/);
  const js=fs.readFileSync(new URL('../bin/resident.cjs',import.meta.url),'utf8');assert.match(js,/autoLaunch:false, wakeOnStart:false/);assert.doesNotMatch(js,/['"]warm['"]/);
});
test('resident: reserve never activates the app, retains no old click, and obeys bounded stop-aware retry',()=>{
  const cs=fs.readFileSync(new URL('../PrismResident.cs',import.meta.url),'utf8');
  const guard=cs.slice(cs.indexOf('static int Guard('),cs.indexOf('static int Main('));
  assert.match(guard,/"--worker"/);assert.doesNotMatch(guard,/Activate\(|Send\("open"\)|open\.Set\(|"--open"/);
  assert.match(guard,/open\.Reset\(\)/);assert.match(guard,/history\.Count>=3/);assert.match(guard,/300000/);
  assert.match(guard,/stop\.WaitOne\(delay\)[\s\S]+Blocked\(stop\)/);assert.match(cs,/ManualReset,Prefix\+"stop"/);
  const js=fs.readFileSync(new URL('../bin/resident.cjs',import.meta.url),'utf8');assert.doesNotMatch(js,/--recover/);
});
test('resident: late cancel prevents spawn even with a valid executable',async()=>{
  const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'prism-guard-'));
  try { const res=await launchCodexWithBridge({exePath:process.execPath,isolatedProfile:true,userDataDir:tmp,resident:true,canLaunch:()=>false});assert.equal(res.reason,'CANCELLED'); }
  finally { if(path.dirname(tmp)===path.resolve(os.tmpdir()) && path.basename(tmp).startsWith('prism-guard-'))fs.rmdirSync(tmp); }
});
test('resident: no simulated input or forced host exit; signed family and explicit loopback required',()=>{
 const cs=fs.readFileSync(new URL('../PrismResident.cs',import.meta.url),'utf8');assert.doesNotMatch(cs,/\.Kill\(|TerminateProcess|SendKeys|SendInput|PostMessage|SetWindowsHookEx/);assert.match(cs,/GetPackageFamilyName/);assert.match(cs,/OpenAI.Codex_2p2nqsd0c76g0/);
 const service=fs.readFileSync(new URL('../src/daemon/service.cjs',import.meta.url),'utf8');assert.match(service,/--remote-debugging-address=127\.0\.0\.1/);assert.match(service,/CODEX_BUSY/);
});
