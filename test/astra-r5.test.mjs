import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { zstdCompressSync } from 'node:zlib';
import { createWindowReader } from '../src/telemetry/window-reader.cjs';
import { createProjectOverview, createCompressedReader } from '../src/telemetry/project-overview.cjs';
const a = '0193c332-a245-7000-8000-000000000001', b = a.slice(0,-1)+'2';
const row = (type,payload) => JSON.stringify({type,payload})+'\n';
const header = (id=a) => row('session_meta',{id}) + row('event_msg',{type:'task_started',turn_id:'new'});
const request = (step,call_id='test') => row('response_item',{type:'function_call',name:'update_plan',call_id,arguments:JSON.stringify({plan:[{step,status:'in_progress'}]})});
const receipt = (call_id='test', output='Plan updated') => row('response_item',{type:'function_call_output',call_id,output});
const plan = step => request(step)+receipt();
const zip = text => zstdCompressSync(Buffer.from(text));
function setup(t) {
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'astra-r5-'));
  let connection;
  t.after(()=>{
    connection?.close();
    assert.equal(path.dirname(root),path.resolve(os.tmpdir()));assert.match(path.basename(root),/^astra-r5-[a-zA-Z0-9]{6}$/);
    fs.rmSync(root,{recursive:true,force:true});
  });
  const dir=path.join(root,'sessions');fs.mkdirSync(dir);
  const file=path.join(dir,'rollout-test-'+a+'.jsonl');
  const overview=createProjectOverview(dir);
  const read=createWindowReader(dir,overview.cache);
  const goals=()=>{
    const db=new DatabaseSync(path.join(root,'goals_1.sqlite'));
    db.exec('PRAGMA journal_mode=WAL; CREATE TABLE thread_goals(thread_id TEXT PRIMARY KEY,goal_id TEXT,objective TEXT,status TEXT)');
    connection=db;return db;
  };
  return {file,archive:file+'.zst',read,overview,goals};
}
test('selected zstd session: split UTF-8 records, no LF, cached once and excluded from overview',async t=>{
  const {archive,read,overview}=setup(t);
  fs.writeFileSync(archive,zip(header()+row('response_item',{type:'message',role:'user',content:'测'.repeat(40000)})+plan('轨迹').trimEnd()));
  const dec=createCompressedReader(); const [first,second]=await Promise.all([dec(archive),dec(archive)]);
  assert(first);assert.equal(first,second);assert.equal(first,await dec(archive));
  assert.equal((await read(a)).mission.plan[0].step,'轨迹');assert.equal((await read(b)).mission,null);
  await overview.refresh();assert.deepEqual(overview.getSnapshot(),[]);assert(!overview.cache.peek(archive));
});
test('plain rollout takes precedence when the desktop expands the selected file',async t=>{
  const {archive,file,read}=setup(t);fs.writeFileSync(archive,zip(header()+plan('archive')));
  assert.equal((await read(a)).mission.plan[0].step,'archive');
  fs.writeFileSync(file,header()+plan('live'));fs.utimesSync(file,new Date(10),new Date(10));
  assert.equal((await read(a)).mission.plan[0].step,'live');
  fs.appendFileSync(file,row('event_msg',{type:'turn_aborted',turn_id:'new'}));assert.equal((await read(a)).mission,null);
});
test('mismatched, oversized, truncated or corrupt archives cannot provide tasks; recovery on change',async t=>{
  const {archive,read}=setup(t); const valid=zip(header()+plan('safe'));
  for(const bytes of [zip(header(b)+plan('wrong')),Buffer.from('bad'),valid.subarray(0,-2),zip(header()+plan('old')+'x'.repeat(9*1024**2))]){
    fs.writeFileSync(archive,bytes);assert.equal((await read(a)).mission,null);
  }
  fs.truncateSync(archive,33*1024**2);assert.equal((await read(a)).mission,null);
  fs.writeFileSync(archive,valid);assert.equal((await read(a)).mission.plan[0].step,'safe');
});
test('only a positive receipt for the matching call in the current turn publishes a tool plan',async t=>{
  const {file,read}=setup(t);
  const current=async()=> (await read(a)).mission?.plan[0]?.step;
  fs.writeFileSync(file,header()+request('rejected','c1'));
  assert.equal(await current(),undefined);
  fs.appendFileSync(file,receipt('wrong')+receipt('c1','unsupported call: update_plan')+receipt('c1'));
  assert.equal(await current(),undefined);
  fs.appendFileSync(file,request('first','c2')+request('latest','c3')+receipt('c2'));
  assert.equal(await current(),undefined);
  fs.appendFileSync(file,receipt('c3'));assert.equal(await current(),'latest');
  fs.appendFileSync(file,request('failed','c4')+receipt('c4','Failed: Plan updated'));
  assert.equal(await current(),'latest');
  fs.appendFileSync(file,request('late','c5')+row('event_msg',{type:'task_started',turn_id:'next'})+receipt('c5'));
  assert.equal(await current(),undefined);
  fs.appendFileSync(file,request('stale','c6')+row('event_msg',{type:'plan_update',plan:[{step:'native',status:'pending'}]})+receipt('c6'));
  // R9: 'new' never closed before 'next' started. A snapshot without a
  // turn ID is ambiguous: neither its text nor the late receipt can win.
  assert.equal(await current(),undefined);
  fs.appendFileSync(file,request('stale','c7')+row('event_msg',{type:'plan_update',turn_id:'next',plan:[{step:'native',status:'pending'}]})+receipt('c7'));
  assert.equal(await current(),'native');
});
test('receipt rewritten inside a growing log invalidates incremental plan, stale archive cannot republish',async t=>{
  const {file,archive,read}=setup(t);const pad=row('response_item',{type:'message',role:'user',content:'z'.repeat(8100)});
  const content=header()+pad+plan('confirmed')+pad;fs.writeFileSync(archive,zip(content));fs.writeFileSync(file,content);
  assert.equal((await read(a)).mission.plan[0].step,'confirmed');
  fs.writeFileSync(file,content.replace('Plan updated','Plan refused')+pad);assert.equal((await read(a)).mission,null);
});
test('reject complete oversize lines even when the LF shares the final decompression block',async t=>{
  const {archive,read}=setup(t);fs.writeFileSync(archive,zip(header()+plan('old')+'z'.repeat(8*1024**2+1)+'\n'));
  assert.equal((await read(a)).mission,null);
});
test('thread goals are opt-in, live, scoped to a verified thread and independent of turns',async t=>{
  const {file,read,goals,overview}=setup(t);const db=goals();const put=db.prepare('INSERT INTO thread_goals VALUES (?,?,?,?)');
  put.run(a,'goal-1','local goal','active');put.run(b,'goal-2','private','active');
  fs.writeFileSync(file,header());assert.equal((await read(a)).mission,null);
  for(const id of [null,'bad',b])assert.equal((await read(id,true)).mission,null);
  assert.deepEqual((await read(a,true)).mission,{threadId:a,goalId:'goal-1',plan:[],goal:{objective:'local goal',status:'active'}});
  for(const [raw,status] of [['paused','paused'],['blocked','blocked'],['usage_limited','usageLimited'],['budget_limited','budgetLimited'],['complete','complete']]){
    db.prepare('UPDATE thread_goals SET status=? WHERE thread_id=?').run(raw,a);
    assert.equal((await read(a,true)).mission.goal.status,status);
  }
  assert(!JSON.stringify(overview.cache.peek(file)).includes('local goal'));
  db.prepare('DELETE FROM thread_goals WHERE thread_id=?').run(a);assert.equal((await read(a,true)).mission,null);
});
test('goal removal preserves verified plan, and never resurrects an outdated goal notification',async t=>{
  const {file,read,goals}=setup(t);const db=goals();
  fs.writeFileSync(file,header()+plan('step')+JSON.stringify({method:'thread/goal/updated',params:{threadId:a,turnId:'new',goal:{threadId:a,objective:'outdated',status:'active'}}})+'\n');
  db.prepare('INSERT INTO thread_goals VALUES (?,?,?,?)').run(a,'goal-1','confirmed','paused');
  assert.equal((await read(a,true)).mission.goal.objective,'confirmed');
  db.exec('DELETE FROM thread_goals');const m=(await read(a,true)).mission;
  assert.equal(m.goal,undefined);assert.equal(m.plan[0].step,'step');
  db.exec('DROP TABLE thread_goals');assert.deepEqual((await read(a,true)).mission,m);
});
