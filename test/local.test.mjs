import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url);
const {createRolloutCache, summarizeRollout}=require('../src/telemetry/project-overview.cjs');
const {createWindowReader, queryThread, guardThread}=require('../src/telemetry/window-reader.cjs');
const {startDaemon}=require('../src/daemon/service.cjs');
const {buildFullMountExpression,loadRuntimeAssets}=require('../src/daemon/bundle.cjs');
const a='0193c332-a245-7000-8000-000000000001', b='0193c332-a245-7000-8000-000000000002';
const row=(type,payload)=>JSON.stringify({timestamp:'2026-12-01T00:00:00Z',type,payload})+'\n';
const token=n=>row('event_msg',{type:'token_count',info:{model_context_window:100000,last_token_usage:{input_tokens:n},total_token_usage:{total_tokens:n,input_tokens:n}},rate_limits:{primary:{window_minutes:300,used_percent:23},secondary:{window_minutes:600,used_percent:12}}});
function fixture(t){
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'local-prism-'));
 t.after(()=>{assert.equal(path.dirname(root),os.tmpdir());assert.ok(path.basename(root).startsWith('local-prism-'));fs.rmSync(root,{recursive:true,force:true});});
 const cache=createRolloutCache();const read=createWindowReader(root,cache);
 function put(id,day,n){const dir=path.join(root,'2026','12',String(day));fs.mkdirSync(dir,{recursive:true});const file=path.join(dir,`rollout-date-${id}.jsonl`);fs.writeFileSync(file,row('session_meta',{id,cwd:'C:/sample'})+token(n));return file;}
 return {root,read,cache,put};
}
test('Window selection: URL, sidebar, conflict, navigation during read, bundle syntax',()=>{
 const page={URL,location:{href:`app://-/local/${a}`},document:{querySelectorAll:()=>[]}};
 assert.equal(vm.runInNewContext(queryThread,page),a);
 page.document.querySelectorAll=()=>[{getAttribute:name=>({
   'data-app-action-sidebar-thread-id':b,'data-app-action-sidebar-thread-active':'true',
   'data-sidebar-archive-thread-id':b,
 })[name]??null}];
 assert.equal(vm.runInNewContext(queryThread,page),null);
 page.location.href='app://-/index.html';assert.equal(vm.runInNewContext(queryThread,page),b);
 assert.equal(vm.runInNewContext(guardThread(a,'42'),page),null);
 assert.equal(vm.runInNewContext(guardThread(b,'42'),page),42);
 new vm.Script(guardThread(a,buildFullMountExpression(loadRuntimeAssets(),{},{})));
});
test('Independent old and new sessions after long output; no cross-window fallback',async t=>{
 t.mock.method(Date, 'now', () => Date.parse('2026-12-01T00:01:00Z'));
 const {put,read}=fixture(t);const f=put(a,1,123);for(let i=2;i<8;i++)put(a.slice(0,-1)+i,i,i*100);
 fs.appendFileSync(f,row('response_item',{type:'message',role:'assistant',text:'x'.repeat(400000)}));
 const [x,y]=await Promise.all([read(a),read(b)]);assert.equal(x.contextTokens,123);assert.equal(y.contextTokens,200);
 assert.equal(x.primaryUsedPct,23);assert.equal(x.secondaryUsedPct,null);
 assert.equal((await read(null)).available,false);assert.equal((await read(a.slice(0,-1)+'9')).available,false);
 fs.writeFileSync(f,row('session_meta',{id:b})+token(600));assert.equal((await read(a)).available,false);
});
test('Shared cache: append bytes only, half line, truncation and full-scan parity',async t=>{
 const {put,cache,read}=fixture(t);const f=put(a,1,120);const first=await cache.read(f);assert.equal(first,await cache.read(f));
 const next=token(250);fs.appendFileSync(f,next);const second=await cache.read(f);assert.equal(second.bytesScanned,Buffer.byteLength(next));
 assert.equal([...second.data.days.values()][0].tokens,250);
 const last=token(330);fs.appendFileSync(f,last.slice(0,80));assert.equal((await read(a)).contextTokens,250);
 fs.appendFileSync(f,last.slice(80));assert.equal((await read(a)).contextTokens,330);
 assert.deepEqual((await cache.read(f)).data.days,(await summarizeRollout(f)).days);
 fs.writeFileSync(f,row('session_meta',{id:a})+token(44));assert.equal((await read(a)).contextTokens,44);
});
test('Daemon refuses an existing PID file without overwriting it; normal stop releases its own file',t=>{
 const {root}=fixture(t); const opts={configPath:path.join(root,'config.json'),sessionsDir:root,autoLaunch:false,log:()=>{}};
 const file=path.join(root,'.daemon.pid');fs.writeFileSync(file,'999999999');
 assert.throws(()=>startDaemon(opts),{code:'EEXIST'});assert.equal(fs.readFileSync(file,'utf8'),'999999999');fs.unlinkSync(file);
 const daemon=startDaemon(opts);daemon.stop();assert.equal(fs.existsSync(file),false);
 assert.doesNotMatch(fs.readFileSync(new URL('../src/daemon/service.cjs',import.meta.url),'utf8'),/taskkill|process\.kill\s*\(|Stop-Process/i);
});
