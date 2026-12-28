import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { zstdCompressSync } from 'node:zlib';
import { createWindowReader } from '../src/telemetry/window-reader.cjs';
import { createCompressedReader } from '../src/telemetry/project-overview.cjs';
import { withThreadGoal } from '../src/telemetry/thread-goal.cjs';
const id = '0193c332-a245-7000-8000-00000000000a';
const row = (type,payload) => JSON.stringify({type,payload})+'\n';
const start = turn_id => row('event_msg',{type:'task_started',turn_id});
const meta = row('session_meta',{id}), header = meta + start('one');
const plan = step => row('event_msg',{type:'plan_update',plan:[{step,status:'pending'}]});
const call = (call_id,step=call_id) => row('response_item',{type:'function_call',name:'update_plan',call_id,arguments:step ? {plan:[{step,status:'in_progress'}]} : {}});
const ack = (call_id,output='Plan updated') => row('response_item',{type:'function_call_output',call_id,output});
const rpc = (method,turnId,goal) => JSON.stringify({method:'thread/goal/'+method,params:{threadId:id,turnId,goal}})+'\n';
const objective = {threadId:id.toUpperCase(),objective:'goal',status:'active'};
const pad = row('response_item',{type:'message',role:'user',content:'x'.repeat(8192)});
const zip = text => zstdCompressSync(Buffer.from(text));
function fixture(t) {
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'r51-fixture-'));
  t.after(()=>{
    assert.equal(path.dirname(root),path.resolve(os.tmpdir()));assert.match(path.basename(root),/^r51-fixture-[a-zA-Z0-9]{6}$/);
    fs.rmSync(root,{recursive:true,force:true});
  });
  const dir=path.join(root,'sessions'),archive=path.join(root,'archived_sessions');
  fs.mkdirSync(dir);fs.mkdirSync(archive);
  const file=path.join(dir,'rollout-r51-'+id+'.jsonl'), zst=file+'.zst';
  const read=createWindowReader(dir);
  const mission=async()=> (await read(id,true)).mission;
  const step=async()=> (await mission())?.plan[0]?.step??null;
  return {dir,file,zst,archive,mission,step,write:s=>fs.writeFileSync(file,s),append:s=>fs.appendFileSync(file,s)};
}

test('invalid request waits for receipt; rejection preserves accepted plan; confirmed invalid snapshot fails closed',async t=>{
  const {write,append,step}=fixture(t);
  write(header+plan('first')+call('bad',null));assert.equal(await step(),'first');
  append(ack('bad','invalid arguments'));assert.equal(await step(),'first');
  append(call('bad2',null)+ack('bad2'));assert.equal(await step(),null);
});
test('request order, not reply order, decides which success survives; a native snapshot is authoritative',async t=>{
  const {write,append,step}=fixture(t);
  for(const reverse of [false,true]) {
    write(header+call('a')+call('b')+(reverse?ack('b','no'):ack('a')));assert.equal(await step(),null);
    append(reverse?ack('a'):ack('b','no'));assert.equal(await step(),'a');
    append(call('c')+call('d')+ack('d')+ack('c'));assert.equal(await step(),'d');
    append(call('e')+plan('native')+ack('e'));assert.equal(await step(),'native');
  }
});
test('bounded concurrent calls, ambiguous IDs and provisional receipts never leak a stale success',async t=>{
  const {write,append,step}=fixture(t);
  write(header+Array.from({length:9},(_,i)=>call('p'+i)).join('')+ack('p0')+Array.from({length:8},(_,i)=>ack('p'+(i+1),'no')).join(''));
  assert.equal(await step(),null);
  append(call('dup')+call('dup','other')+ack('dup'));assert.equal(await step(),null);
  append(call('x')+call('y')+ack('x')+ack('y').trimEnd());assert.equal(await step(),'y');
  append('invalid\n');assert.equal(await step(),null);
});
test('matching thread goal survives next turn; old clears and mismatched IDs cannot delete it',async t=>{
  const {write,append,mission}=fixture(t);
  write(header+rpc('updated','one',objective)+row('event_msg',{type:'turn_aborted',turn_id:'one'})+start('two')+plan('task'));
  assert.equal((await mission()).goal.objective,'goal');
  append(rpc('cleared','one')+rpc('updated','two',{...objective,threadId:'another'}));assert.equal((await mission()).goal.objective,'goal');
  append(rpc('cleared','two'));assert.equal((await mission()).goal,undefined);
});
test('SQLite duplicate rows and missing rows are ambiguous; do not mutate cache or fabricate goal-only output',t=>{
  const {dir}=fixture(t),db=new DatabaseSync(path.join(dir,'..','goals_1.sqlite'));
  try {
    db.exec('CREATE TABLE thread_goals(thread_id TEXT,goal_id TEXT,objective TEXT,status TEXT)');
    const m=Object.freeze({threadId:id,plan:[{step:'p',status:'pending'}],goal:objective});
    assert.equal(withThreadGoal(dir,id,m).goal,undefined);assert.equal(m.goal,objective);
    for(const k of ['a','b'])db.prepare('INSERT INTO thread_goals VALUES (?,?,?,?)').run(id,k,k,'active');
    assert.equal(withThreadGoal(dir,id,m).goal,undefined);assert.equal(withThreadGoal(dir,id,{...m,plan:[]}),null);
  } finally {db.close()}
});
test('growing overwrite: LF at byte 4096 and preceding separator are part of the plan evidence',async t=>{
  const {write,step}=fixture(t);
  for(const edge of [true,false]) {
    const prefix=edge?header+' '.repeat(4096-header.length-plan('p').length)+'\n':header+pad;
    const text=prefix+plan('p')+pad, pos=edge?4096:prefix.length-1;
    assert.equal(text[pos],'\n');write(text);assert.equal(await step(),'p');
    write(text.slice(0,pos)+'x'+text.slice(pos+1)+'\n');assert.equal(await step(),null);
  }
});
test('large turn_context, aborted turn, rollback and rejected receipt are rechecked on growth',async t=>{
  const {write,step,mission}=fixture(t);
  const big=row('turn_context',{turn_id:'one',instructions:'x'.repeat(150000)});
  write(meta+pad+big+plan('p')+pad);assert.equal(await step(),'p');
  const newId=meta+pad+big.replace('one','two')+plan('p')+pad+'\n';write(newId);assert.equal((await mission()).turnId,'two');
  for(const type of ['turn_aborted','thread_rolled_back']) {
    const text=header+pad+plan('old')+row('event_msg',{type})+pad;write(text);assert.equal(await step(),null);
    write(text.replace(type,'z'.repeat(type.length))+'\n');assert.equal(await step(),'old');
  }
  const rejected=header+pad+call('a')+ack('a','Plan refused')+pad;write(rejected);assert.equal(await step(),null);
  write(rejected.replace('Plan refused','Plan updated')+'\n');assert.equal(await step(),'a');
});
test('archive-only index refreshes after one second and a live busy/empty file blocks fallback',async t=>{
  const {file,zst,archive,step,write}=fixture(t);let now=Date.now();t.mock.method(Date,'now',()=>now);
  fs.writeFileSync(path.join(archive,path.basename(zst)),zip(header+plan('old')));assert.equal(await step(),'old');
  write('');now+=1001;assert.equal(await step(),null);write(header+plan('live'));assert.equal(await step(),'live');
  const real=fs.promises.stat;const mock=t.mock.method(fs.promises,'stat',async (p,...args)=>{if(p===file)throw Object.assign(new Error('busy'),{code:'EBUSY'});return real(p,...args)});
  assert.equal(await step(),null);mock.mock.restore();assert.equal(await step(),'live');
});
test('transient open failure does not poison the archive cache; same-path zero-length plain file prevents flashback',async t=>{
  const {write,zst,step}=fixture(t);fs.writeFileSync(zst,zip(header+plan('ok')));
  const mock=t.mock.method(fs.promises,'open',async()=>{throw Object.assign(new Error('busy'),{code:'EBUSY'})});
  const read=createCompressedReader();assert.equal(await read(zst),null);mock.mock.restore();assert.ok(await read(zst));
  assert.equal(await step(),'ok');write('');assert.equal(await step(),null);
});
test('archive replacement before open is rejected before streaming and successful reads have a fixed end',async t=>{
  const {zst}=fixture(t);fs.writeFileSync(zst,zip(header+plan('ok')));const read=createCompressedReader();
  const open=fs.promises.open;let swap=true;const ranges=[];
  t.mock.method(fs.promises,'open',async(...args)=>{
    if(swap){swap=false;fs.truncateSync(zst,33*1024**2)}
    const fd=await open(...args),stream=fd.createReadStream.bind(fd);
    fd.createReadStream=opts=>{ranges.push([opts.start,opts.end]);return stream(opts)};return fd;
  });
  assert.equal(await read(zst),null);assert.deepEqual(ranges,[]);
  const packed=zip(header+plan('live'));fs.writeFileSync(zst,packed);assert.ok(await read(zst));assert.deepEqual(ranges,[[0,packed.length-1]]);
});
test('two decompressions at most, single-flight, per-subscriber abort and true LRU',async t=>{
  const {zst}=fixture(t);const read=createCompressedReader(),paths=Array.from({length:5},(_,i)=>zst+i);
  for(const p of paths)fs.writeFileSync(p,zip(header+plan('ok')));
  const open=fs.promises.open;let active=0,peak=0;const counts=new Map();
  t.mock.method(fs.promises,'open',async(...args)=>{
    const fd=await open(...args);counts.set(args[0],(counts.get(args[0])||0)+1);peak=Math.max(peak,++active);
    const close=fd.close.bind(fd);let closed=false;
    fd.close=async()=>{if(!closed){closed=true;active--}return close()};return fd;
  });
  const c=new AbortController(),a=read(paths[0],c.signal),b=read(paths[0]);c.abort();assert.equal(await a,null);assert.ok(await b);
  assert.equal(counts.get(paths[0]),1);await Promise.all(paths.slice(1,4).map(p=>read(p)));
  await read(paths[0]);await read(paths[4]);await read(paths[0]);await read(paths[1]);
  assert.equal(counts.get(paths[0]),1);assert.equal(counts.get(paths[1]),2);assert(peak<=2);assert.equal(active,0);
});
