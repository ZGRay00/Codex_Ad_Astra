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
import {coordinator} from '../bin/resident.cjs';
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
test('resident: late cancel prevents spawn even with a valid executable',async()=>{
  const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'prism-guard-'));
  try { const res=await launchCodexWithBridge({exePath:process.execPath,isolatedProfile:true,userDataDir:tmp,resident:true,canLaunch:()=>false});assert.equal(res.reason,'CANCELLED'); }
  finally { if(path.dirname(tmp)===path.resolve(os.tmpdir()) && path.basename(tmp).startsWith('prism-guard-'))fs.rmdirSync(tmp); }
});
test('resident: no simulated input or forced host exit; signed family and explicit loopback required',()=>{
 const cs=fs.readFileSync(new URL('../PrismResident.cs',import.meta.url),'utf8');assert.doesNotMatch(cs,/\.Kill\(|TerminateProcess|SendKeys|SendInput|PostMessage|SetWindowsHookEx/);assert.match(cs,/GetPackageFamilyName/);assert.match(cs,/OpenAI.Codex_2p2nqsd0c76g0/);
 const service=fs.readFileSync(new URL('../src/daemon/service.cjs',import.meta.url),'utf8');assert.match(service,/--remote-debugging-address=127\.0\.0\.1/);assert.match(service,/CODEX_BUSY/);
});
