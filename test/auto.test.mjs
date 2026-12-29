import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {installer,icon} from '../bin/auto.cjs';

// Real private files, synthetic Shell/registry/process boundary. No desktop actions.
function setup(t, initial=2) {
  const base=fs.mkdtempSync(path.join(os.tmpdir(),'astra-install-'));
  t.after(()=>{if(path.dirname(base)===path.resolve(os.tmpdir()) && path.basename(base).startsWith('astra-install-'))fs.rmSync(base,{recursive:true});});
  const at=name=>path.join(base,name);
  const host={ links:['login','menu','desktop'].map(at),prior:initial,started:false,mutations:[],
    official(from,to){if(from!==undefined && this.prior===from){this.mutations.push([from,to]);this.prior=to;}return this.prior;},
    build(tmp){return ['program','watch','open','open'].map((v,i)=>{const p=path.join(tmp,String(i));fs.writeFileSync(p,v);return p;});},
    async start(){this.started=true;},async stop(){this.started=false;},active(){return this.started;}};
  return {at,host,run:installer(base,host),list:()=>fs.readdirSync(base).sort()};
}
test('installer: login watches only, new config follows host, pause/resume and uninstall retain preferences',async t=>{
  const {run,at,host,list}=setup(t);await run('install');
  assert.equal(host.started,true);assert.equal(host.prior,1);
  assert.deepEqual(host.links.map(p=>fs.readFileSync(p,'utf8')),['watch','open','open']);
  const cfg=JSON.parse(fs.readFileSync(at('config.json')));assert.equal(cfg.workspaceSkin,'astra');assert.equal(cfg.themeOverride,'auto');
  assert.deepEqual((await run('status')).valid,[true,true,true,true]);
  await run('pause');assert.equal(host.started,false);await run('resume');assert.equal(host.started,true);
  await assert.rejects(run('install'),/已安装/);await run('uninstall');await run('uninstall');
  assert.equal(host.started,false);assert.deepEqual(host.mutations,[[2,1],[1,2]]);assert.deepEqual(list(),['config.json']);
});
test('installer: personal choices, unmanaged login and changed link survive',async t=>{
  const {run,at,host,list}=setup(t,0);const cfg='{"themeOverride":"dark","workspaceSkin":"classic"}';
  fs.writeFileSync(at('config.json'),cfg);await run('install');fs.writeFileSync(at('menu'),'changed');
  await run('uninstall');assert.deepEqual(list(),['config.json','menu']);assert.equal(fs.readFileSync(at('config.json'),'utf8'),cfg);
  assert.equal(fs.readFileSync(at('menu'),'utf8'),'changed');assert.deepEqual(host.mutations,[]);
});
test('installer: existing name, service and maintenance locks veto writes',async t=>{
  for(const name of ['login','desktop','menu','PrismResident.exe','.prism-auto.lock','.daemon.pid','.prism-maint.lock','.prism-maint.pending']) {
    const {at,run,list,host}=setup(t);fs.writeFileSync(at(name),'mine');await assert.rejects(run('install'));
    assert.deepEqual(list(),[name]);assert.deepEqual(host.mutations,[]);assert.equal(fs.readFileSync(at(name),'utf8'),'mine');
  }
});
test('installer: supervisor failure rolls back only this transaction',async t=>{
  const {host,run,list}=setup(t);host.start=async()=>{throw Error('not ready');};
  await assert.rejects(run('install'),/not ready/);assert.equal(host.prior,2);assert.deepEqual(list(),[]);
});
test('installer: interrupted build and maintenance race leave no external changes',async t=>{
  const {host,run,list,at}=setup(t);const build=host.build;
  host.build=()=>{throw Error('compile');};await assert.rejects(run('install'),/compile/);assert.deepEqual(list(),[]);
  host.build=tmp=>{fs.writeFileSync(at('.prism-maint.pending'),'pending');return build(tmp);};
  await assert.rejects(run('install'),{code:'EMAINTENANCE'});assert.deepEqual(list(),['.prism-maint.pending']);assert.deepEqual(host.mutations,[]);
});
test('installer: preserve externally changed login and fail closed on launcher replacement',async t=>{
  const {host,run,at}=setup(t);await run('install');host.prior=3;
  fs.writeFileSync(at('PrismResident.exe'),'unknown');await assert.rejects(run('uninstall'),/启动器/);assert.equal(host.started,true);
  fs.writeFileSync(at('PrismResident.exe'),'program');await run('uninstall');assert.equal(host.prior,3);
});
test('installer: racing desktop link is not owned even if its bytes match',async t=>{
  const {run,at,host,list}=setup(t);const build=host.build;
  host.build=tmp=>{fs.writeFileSync(at('desktop'),'open');return build(tmp);};
  await assert.rejects(run('install'),{code:'EEXIST'});assert.deepEqual(list(),['desktop']);assert.equal(host.prior,2);
});
test('installer: cancelled login change does not undo a concurrent user choice',async t=>{
  const {run,host,list}=setup(t);const calls=[];
  host.official=(from,to)=>{if(from===undefined)return 2;calls.push([from,to]);return -2;};
  await assert.rejects(run('install'),/登录项已变化/);assert.deepEqual(calls,[[2,1]]);assert.deepEqual(list(),[]);
});
test('installer: portable state cannot target arbitrary files',async t=>{
  const {run,at}=setup(t);await run('install');const p=at('.prism-auto.enabled');const state=JSON.parse(fs.readFileSync(p));
  state.links[0]=at('private');fs.writeFileSync(at('private'),'watch');fs.writeFileSync(p,JSON.stringify(state));
  await assert.rejects(run('uninstall'),/记录/);assert.equal(fs.readFileSync(at('private'),'utf8'),'watch');
});
test('installer: guard and worker have separate status; history survives pause without implying health',async t=>{
  const {run,at,host}=setup(t);await run('install');host.guard=()=>false;
  const value='2026-12-29T04:16:01Z RETRY_2_-2';fs.writeFileSync(at('.prism-auto.recovery'),value);
  const s=await run('status');assert.equal(s.monitor,true);assert.equal(s.guard,false);assert.deepEqual(s.events,[value]);
  await run('pause');host.guard=()=>true;const backoff=await run('status');assert.equal(backoff.guard,true);assert.equal(backoff.monitor,false);
  fs.writeFileSync(at('.prism-auto.node-exit'),'2026-12-29T04:16:02Z NODE_EXIT_7');assert.equal((await run('status')).events.length,2);
});
test('installer: diagnostics never echo arbitrary files, implausible codes or linked records',async t=>{
  const {run,at}=setup(t);await run('install');const slot=at('.prism-auto.recovery');
  for(const v of ['hello','2026-12-29T00:00:00Z RETRY_4_7','2026-12-29T00:00:00Z LIMIT_1\nextra','2026-12-29T00:00:00Z LIMIT_1 extra','x'.repeat(8192)]){
    fs.writeFileSync(slot,v);assert.deepEqual((await run('status')).events,[]);
  }
  fs.writeFileSync(slot,'2026-12-29T00:00:00Z LIMIT_1');fs.linkSync(slot,at('alias'));assert.deepEqual((await run('status')).events,[]);
});
test('installer: fallback when MSIX resources move, no bundled icon or proxy override',t=>{
  const {at}=setup(t);assert.equal(icon(at('missing')),null);
  const service=fs.readFileSync(new URL('../src/daemon/service.cjs',import.meta.url),'utf8');
  assert.doesNotMatch(service,/--proxy-server|HTTP_PROXY|HTTPS_PROXY|ALL_PROXY/i);
  const auto=fs.readFileSync(new URL('../bin/auto.cjs',import.meta.url),'utf8');
  assert.ok(!auto.includes('\\${family}'));assert.doesNotMatch(auto,/HKLM:|Stop-Process|taskkill/i);
});
