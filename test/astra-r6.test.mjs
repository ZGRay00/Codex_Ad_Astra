import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { inspect } from 'node:util';
import vm from 'node:vm';
import { DatabaseSync } from 'node:sqlite';
import { createWindowReader } from '../src/telemetry/window-reader.cjs';
import { createProjectOverview } from '../src/telemetry/project-overview.cjs';
import { observeMission, missionFor, turnStateFor, copyMission, awaitingPlan, discardPending } from '../src/telemetry/rollout-mission.cjs';

const threadId = '0193c332-a245-7000-8000-000000000001';
const a = threadId.slice(0,-1) + '2', b = threadId.slice(0,-1) + '3';
const turnId = 't1';
const meta = { type:'session_meta', payload:{ id:threadId } };
const event = (type, fields = {}) => ({ type:'event_msg', payload:{ type, turn_id:turnId, ...fields } });
const start = event('task_started', { started_at:1700000000 });
const plan = event('plan_update', { plan:[{step:'A', status:'completed'}, {step:'B', status:'in_progress'}, {step:'C', status:'in_progress'}] });
const rpc = (method, fields) => ({ method, params:{ threadId, turnId, ...fields } });
const item = (extra = {}, wrapper = {}) => rpc('item/completed', { item:{ type:'collabAgentToolCall', id:'a1',
  senderThreadId:threadId, receiverThreadIds:[a], tool:'spawnAgent', status:'completed', agentsStates:{[a]:{status:'running', message:'PRIVATE-RESULT'}},
  prompt:'PRIVATE-PROMPT', ...extra }, ...wrapper });
const call = (name, call_id, args = { message:'PRIVATE-INPUT' }) => ({ type:'response_item', payload:{type:'function_call', name, call_id, arguments:JSON.stringify(args)} });
const output = (call_id, value) => ({ type:'response_item', payload:{type:'function_call_output', call_id, output:typeof value === 'string' ? value : JSON.stringify(value)} });
const line = row => JSON.stringify(row)+'\n';
const fixture = (...initial) => {
  const state = { size:0, session:threadId };
  function append(...rows) {
    for (const row of rows) {
      const bytes = Buffer.from(JSON.stringify(row));
      observeMission(state, row, bytes);
      state.size += bytes.length + 1;
    }
    return missionFor(state, threadId);
  }
  append(meta, ...initial);
  return { state, append, turn: () => turnStateFor(state, threadId, {complete:true,mtime:1}, true) };
};
function files(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(),'astra-r6-'));
  t.after(() => {
    assert.equal(path.dirname(root), path.resolve(os.tmpdir()));
    assert.match(path.basename(root), /^astra-r6-[\da-zA-Z]{6}$/);
    fs.rmSync(root, { recursive:true, force:true });
  });
  const dir = path.join(root, 'sessions');
  fs.mkdirSync(dir);
  const overview = createProjectOverview(dir);
  const read = createWindowReader(dir, overview.cache);
  const file = path.join(dir, `rollout-test-${threadId}.jsonl`);
  return { file, root, dir, overview, read: () => read(threadId, true),
    write: (...rows) => fs.writeFileSync(file, rows.map(line).join('')),
    append: (...rows) => fs.appendFileSync(file, rows.map(line).join('')) };
}

test('R6 shared prefilter keeps unrelated calls with colliding receipt IDs and native agent events', async t => {
  const f=files(t);
  f.write(meta,start,call('update_plan','same',{plan:plan.payload.plan}),call('list_files','same',{}),output('same','Plan updated'));
  assert.equal((await f.read()).mission,null);
  f.append(item({agentsStates:{[a]:{status:'running'}}}),call('spawn_agent','s',{}),output('s',{agent_id:b}),call('wait_agent','w',{ids:[b]}),output('w',{timed_out:false,status:{[b]:'completed'}}));
  assert.deepEqual((await f.read()).mission.agents.map(x=>x.status),['running','completed']);
});

test('R6 window turn timing, LF confirmation, terminal retention and no fabricated card', async t => {
  const f = files(t);
  f.write(meta, start);
  const active = await f.read();
  assert.equal(active.mission, null);
  assert.equal(active.turnState.status, 'inProgress');
  assert.equal(active.turnState.startedAtMs, 1700000000000);
  assert(active.turnState.live && active.turnState.confirmed);
  assert.equal(active.turnState.durationMs, null);
  f.append(plan, event('error', {will_retry:true}));
  assert.deepEqual((await f.read()).mission.plan.map(i => i.status), ['completed','inProgress','inProgress']);
  fs.appendFileSync(f.file, JSON.stringify(event('turn_aborted', { completed_at:1700000007 })));
  assert.equal((await f.read()).turnState.confirmed, false);
  fs.appendFileSync(f.file,'\n');
  f.append(start, plan, event('task_complete'));
  const closed = await f.read();
  assert.equal(closed.mission, null);
  assert.equal(closed.turnState.status, 'interrupted');
  assert.equal(closed.turnState.durationMs, 7000);
  assert.equal(closed.turnState.confirmed, true);
  f.append(event('task_started',{turn_id:'t2'}),start,plan);
  assert.equal((await f.read()).mission, null);
  assert.equal((await f.read()).turnState.turnId, 't2');
  f.append(event('thread_rolled_back'));
  assert.equal((await f.read()).turnState, null);
});

test('R6 v2 boundary IDs, clock units, explicit durations, cancellation, retry and contradictions', () => {
  for (const status of ['failed','completed','interrupted']) {
    const f = fixture(rpc('turn/started',{turn:{ id:turnId, status:'inProgress', startedAt:100 }}));
    f.append(rpc('error',{willRetry:true}),rpc('turn/completed',{turn:{id:'other',status}}));
    assert.equal(f.turn().status, 'inProgress');
    f.append(rpc('turn/completed',{turn:{id:turnId, completedAt:103, durationMs:3210, status}}));
    assert.deepEqual(f.turn(), {turnId, status, startedAtMs:100000, completedAtMs:103000, durationMs:3210,
      confirmed:true, live:true, freshUntilMs:45001});
  }
  const f = fixture({ ...event('task_started'), timestamp:'2026-01-02T00:00:02Z' });
  f.append({...event('task_complete',{turn_id:undefined}), timestamp:'2026-01-02T00:00:01Z'});
  assert.equal(f.turn().durationMs, null);
  assert.equal(f.turn().confirmed, false);
  const invalid = fixture(start, rpc('turn/completed',{turn:{id:turnId,status:'inProgress'}}));
  assert.equal(invalid.turn().status,'unknown');
  assert.equal(invalid.turn().confirmed,false);
  assert.equal(fixture(start,rpc('error',{willRetry:false})).turn().status,'failed');
  assert.equal(fixture({type:'turn_context', payload:{turn_id:turnId}}).turn().status,'unknown');
});

test('R6 plan receipt: single native text item only, not a message, delta, mixed array or failed receipt', async t => {
  const f = files(t);
  const inputs = [{type:'input_text', text:'Plan updated'}];
  const request = call('update_plan','p',{plan:plan.payload.plan});
  const ack = { type:'response_item', payload:{type:'function_call_output', call_id:'p', output:inputs} };
  f.write(meta, start, request, {...ack,payload:{...ack.payload, success:false}},request,
    {...ack,payload:{...ack.payload,output:[...inputs,...inputs]}},request,
    {type:'response_item', payload:{type:'message',role:'assistant',content:line(ack)}},
    rpc('item/plan/delta',{delta:line(plan)}));
  assert.equal((await f.read()).mission,null);
  f.append(ack);
  assert.equal((await f.read()).mission.plan.length,3);
  f.append(event('error'));
  assert.equal((await f.read()).turnState.status,'failed');
  assert.equal((await f.read()).mission,null);
});

test('R6 v2 collaboration: strict ownership, no call-status inference, no plaintext in cache or payload', async t => {
  const f = files(t);
  f.write(meta, start, item({senderThreadId:b}), item({status:'failed'}), item({status:'inProgress'}),
    item({receiverThreadIds:[b]}), item({}, {turnId:'other'}), item({}, {threadId:a}),
    {...item(),method:'item/started'}, {type:'response_item',payload:{type:'message',role:'user',content:line(item())}});
  assert.equal((await f.read()).mission,null);
  f.append(item());
  const actual = await f.read();
  assert.deepEqual(actual.mission, {threadId,turnId,plan:[],agents:[{activity:'spawnAgent',status:'running'}]});
  actual.mission.agents[0].status='completed';
  assert.equal((await f.read()).mission.agents[0].status,'running');
  await f.overview.refresh();
  assert.doesNotMatch(inspect([actual,f.overview.cache.peek(f.file),f.overview.getSnapshot()],{depth:null,showHidden:true}),
    new RegExp('PRIVATE-|'+a));
  f.append(item({tool:'wait', receiverThreadIds:[a,b], agentsStates:{[a]:{status:'completed',message:'PRIVATE'},[b]:{status:'errored',message:'PRIVATE'}}}),item());
  assert.deepEqual((await f.read()).mission.agents.map(v=>v.status), ['completed','errored']);
  f.append(event('task_started',{turn_id:'t2'}));
  assert.equal((await f.read()).mission,null);
});

test('R6 agents: goal DB wins or is removed without removing an agent-only card', async t => {
  const f = files(t);
  f.write(meta, start, item(), rpc('thread/goal/updated',{goal:{threadId,status:'active',objective:'PRIVATE-LOG',timeUsedSeconds:12}}));
  assert.equal((await f.read()).mission.goal.timeUsedSeconds,12);
  const db = new DatabaseSync(path.join(f.root,'goals_1.sqlite'));
  try {
    db.exec('CREATE TABLE thread_goals(thread_id TEXT, goal_id TEXT, objective TEXT, status TEXT)');
    const m = (await f.read()).mission;
    assert.equal(m.goal,undefined);
    assert.equal(m.agents.length,1);
    db.prepare('INSERT INTO thread_goals VALUES (?,?,?,?)').run(threadId,'goal-id','confirmed','blocked');
    assert.equal((await f.read()).mission.goal.status,'blocked');
    db.exec('ALTER TABLE thread_goals ADD COLUMN time_used_seconds INTEGER; UPDATE thread_goals SET time_used_seconds=82');
    assert.equal((await f.read()).mission.goal.timeUsedSeconds,82);
    db.exec('UPDATE thread_goals SET time_used_seconds=-1');
    assert.equal((await f.read()).mission.goal.timeUsedSeconds,undefined);
    db.exec('DELETE FROM thread_goals');
    assert.deepEqual((await f.read()).mission,m);
  } finally { db.close(); }
});

test('R6 invalid or coercible session headers never authorize a goal database lookup', async t => {
  const f=files(t);
  const db=new DatabaseSync(path.join(f.root,'goals_1.sqlite'));
  try {
    db.exec('CREATE TABLE thread_goals(thread_id TEXT,goal_id TEXT,objective TEXT,status TEXT)');
    db.prepare('INSERT INTO thread_goals VALUES (?,?,?,?)').run(threadId,'g','PRIVATE-OBJECTIVE','active');
    f.write(meta);
    assert.equal((await f.read()).mission.goal.objective,'PRIVATE-OBJECTIVE');
    f.write(meta,{type:'session_meta',payload:{}});
    assert.equal((await f.read()).mission,null);
    f.write({type:'session_meta',payload:{id:[threadId]}});
    assert.equal((await f.read()).mission,null);
  } finally { db.close(); }
});

test('R6 agent snapshots: completed spawn can have unknown state; end of parent is not child success', () => {
  const f = fixture(start);
  assert.deepEqual(f.append(item({agentsStates:{}})).agents,[{activity:'spawnAgent',status:'unknown'}]);
  f.append(item(), rpc('item/completed',{item:{type:'subAgentActivity',id:'activity',kind:'started',agentThreadId:b,agentPath:'/PRIVATE'}}));
  const end = f.append(rpc('turn/completed',{turn:{id:turnId,status:'failed',items:[item({tool:'wait',agentsStates:{[a]:{status:'errored'}}}).params.item]}}));
  assert.deepEqual(end.agents.map(v => v.status),['errored','unknown']);
  assert.deepEqual(f.append(item()),end);
  assert.doesNotMatch(JSON.stringify(end),/PRIVATE/);
});

test('R6 legacy collab ends need sender, child and receipt ID; no downgrade or stale turn', () => {
  const f = fixture(start);
  const spawn = event('collab_agent_spawn_end',{sender_thread_id:threadId,new_thread_id:a,status:'running',call_id:'one'});
  for (const bad of [{sender_thread_id:b},{new_thread_id:threadId},{turn_id:'earlier'},{status:'ok'},{call_id:''}])
    assert.equal(f.append({...spawn,payload:{...spawn.payload,...bad}}),null);
  assert.equal(f.append(spawn).agents[0].status,'running');
  const end = event('collab_waiting_end',{sender_thread_id:threadId, call_id:'two',statuses:{[a]:{completed:'PRIVATE'}}});
  assert.equal(f.append(end,spawn).agents[0].status,'completed');
  assert.equal(f.append(event('collab_resume_end',{sender_thread_id:threadId,receiver_thread_id:a,status:'running',call_id:'three'})).agents[0].status,'running');
  assert.equal(f.append(event('thread_rolled_back'),spawn),null);
});

test('R6 agent tool calls require positive typed receipts; timeout, duplicate, pasted, wrong ID and cross-turn are ignored', () => {
  const f = fixture(start);
  const spawn = call('spawn_agent','new');
  const ack = output('new',{agent_id:a,nickname:'PRIVATE'});
  assert.equal(f.append(spawn,output('other',{agent_id:a})),null);
  assert(awaitingPlan(f.state));
  assert.equal(f.append(spawn,ack,output('new',{agent_id:a})),null);
  assert.equal(f.append(spawn,output('new','text '+ack.payload.output)),null);
  assert.equal(f.append(spawn,output('new',{agent_id:a,error:'refused'})),null);
  assert.deepEqual(f.append(spawn,ack).agents,[{activity:'spawnAgent',status:'unknown'}]);
  const wait = call('wait_agent','w',{ids:[a]});
  assert.equal(f.append(wait,output('w',{timed_out:true,status:{[a]:'completed'}})).agents[0].status,'unknown');
  assert.equal(f.append(wait,output('w',{timed_out:false,status:{[b]:'completed'}})).agents.length,1);
  const reply = output('w',{timed_out:false,status:{[a]:{completed:'PRIVATE'}}});
  f.append(wait);
  const checkpoint = {...f.state}; copyMission(f.state,checkpoint);
  assert.deepEqual(f.append(reply).agents,[{activity:'wait',status:'completed'}]);
  assert.equal(missionFor(checkpoint,threadId).agents[0].status,'unknown');
  discardPending(checkpoint,Buffer.from('broken'));
  assert(!awaitingPlan(checkpoint));
  assert.equal(f.append(wait,event('task_started',{turn_id:'t2'}),reply),null);
});

test('R6 scrolling files revalidate agent evidence and invalidate stale statuses', async t => {
  const f = files(t);
  const pad = {type:'response_item',payload:{type:'message',role:'user',content:'x'.repeat(9000)}};
  f.write(meta,start,pad,item(),pad);
  assert.equal((await f.read()).mission.agents[0].status,'running');
  f.write(meta,start,pad,item({senderThreadId:b}),pad,pad);
  assert.equal((await f.read()).mission,null);
});

test('R6 archives never count as live, and an existing shared compressed reader is reused', async t => {
  const f = files(t);
  const archive = path.join(f.root,'archived_sessions'); fs.mkdirSync(archive);
  fs.writeFileSync(path.join(archive,path.basename(f.file)),[meta,start,plan].map(line).join(''));
  const archived = await f.read();
  assert.equal(archived.turnState.live,false);
  assert.equal(archived.turnState.freshUntilMs,null);
  fs.writeFileSync(f.file+'.zst','synthetic');
  let calls=0;
  const read = createWindowReader(f.dir,{ ...f.overview.cache, readCompressed:async () => { calls++; return null; } });
  assert.equal((await read(threadId)).mission,null);
  assert.equal(calls,1);
});

test('R6 out-of-turn collab end needs matching request; unrelated calls and ambiguous IDs cannot publish', () => {
  const f = fixture(start);
  const spawn = event('collab_agent_spawn_end',{turn_id:undefined, sender_thread_id:threadId,new_thread_id:a,status:'running',call_id:'one'});
  assert.equal(f.append(spawn),null);
  assert.equal(f.append(call('update_plan','one',{plan:plan.payload.plan}), call('spawn_agent','one'), output('one','Plan updated')),null);
  assert.equal(f.append(call('spawn_agent','one'),spawn).agents[0].status,'running');
  const wait = call('wait_agent','now',{ids:[a]});
  const late = output('now',{timed_out:false,status:{[a]:'completed'}});
  f.append(wait, item({tool:'resumeAgent'}));
  assert.equal(f.append(late).agents[0].status,'running');
  const next = event('task_started',{turn_id:'new'});
  assert.equal(f.append(next,spawn),null);
});

test('Review: a wait can finish after a startup observation, not after an explicit restart',()=>{
 const wait=call('wait_agent','w',{ids:[a]}),done=output('w',{timed_out:false,status:{[a]:'completed'}});
 const started=rpc('item/completed',{item:{type:'subAgentActivity',kind:'started',id:'i',agentThreadId:a}});
 const f=fixture(start,wait,started);assert.equal(f.append(done).agents[0].status,'completed');
 const g=fixture(start,wait,item({tool:'resumeAgent'}),started);assert.equal(g.append(done).agents[0].status,'running');
});
test('Review: terminal agent snapshot not reopened by parent replay; typed errors do not publish',()=>{
 const resume=item({tool:'resumeAgent'}),close=item({id:'close',tool:'closeAgent',agentsStates:{[a]:{status:'shutdown'}}});
 const f=fixture(start,resume,close);assert.equal(f.append(rpc('turn/completed',{turn:{id:turnId,status:'completed',items:[resume.params.item]}})).agents[0].status,'shutdown');
 for(const flags of [{timed_out:true},{is_error:true},{isError:true}])assert.equal(fixture(start).append(event('collab_waiting_end',{call_id:'end',sender_thread_id:threadId,statuses:{[a]:'completed'},...flags})),null);
 assert.equal(fixture(start).append(event('collab_close_end',{call_id:'end',sender_thread_id:threadId,receiver_thread_id:a,status:'running'})),null);
});
test('Final: failed wait receipt prevents a later event without a timeout flag from claiming completion',()=>{
 const f=fixture(start,call('wait_agent','wait',{ids:[a]}),output('wait',{timed_out:true,status:{}}));
 assert.equal(f.append(event('collab_waiting_end',{call_id:'wait',sender_thread_id:threadId,statuses:{[a]:'completed'}})),null);
});
test('Recheck: within a terminal recap, apply later child evidence in item order',()=>{
 const change=(id,tool,status)=>item({id,tool,agentsStates:{[a]:{status}}}).params.item;
 for(const [action,status,expected] of [['closeAgent','shutdown','shutdown'],['sendInput','running','unknown']]){
   const items=[change('1','spawnAgent','running'),change('2','wait','completed'),change('3',action,status)];
   const h=fixture(start).append(rpc('turn/completed',{turn:{id:turnId,status:'completed',items}}));
   assert.deepEqual(h.agents,[{activity:action,status:expected}]);
 }
});
test('Review: anonymous legacy events require same-turn typed success correlation and matching receiver',()=>{
 const end=(id,child)=>event('collab_agent_interaction_end',{turn_id:undefined,sender_thread_id:threadId,receiver_thread_id:child,status:'running',call_id:id});
 const f=fixture(start,call('send_input','id',{id:a}),output('id',{submission_id:'ok'}));
 assert.equal(f.append(end('id',b)),null);assert.equal(f.append(end('id',a)).agents[0].status,'running');
 assert.equal(f.append(event('task_started',{turn_id:'new'}),end('id',a)),null);
 const g=fixture(start,call('send_input','bad',{id:a}),output('bad',{error:'failed'}));assert.equal(g.append(end('bad',a)),null);
});
test('Review: overlapping turns, delayed starts and rollback cannot replay retired tasks',()=>{
 const f=fixture(start,event('task_started',{turn_id:'t2'}));
 f.append(event('error',{turn_id:undefined}),event('task_complete',{turn_id:undefined}));assert.equal(f.turn().status,'inProgress');
 assert.equal(f.append(event('plan_update',{turn_id:undefined,plan:plan.payload.plan})),null);
 const g=fixture(start,event('thread_rolled_back'));assert.equal(g.append(start,plan),null);
 const h=fixture({type:'turn_context',payload:{turn_id:turnId}},event('task_started',{turn_id:undefined}));assert.equal(h.turn()?.turnId,turnId);assert.equal(h.turn().confirmed,false);
 const late=fixture(event('task_complete'),start);assert.equal(late.turn(),null);
});
test('Review: incomplete RPC errors require terminal evidence; successful final plan survives unanswered newer call',()=>{
 const f=fixture(start,plan,rpc('error',{}));assert.equal(f.turn().status,'inProgress');
 const g=fixture(start,call('update_plan','c1',{plan:[plan.payload.plan[0]]}),call('update_plan','c2',{plan:plan.payload.plan}),output('c1','Plan updated'));
 assert.equal(g.append(event('task_complete')).plan.length,1);
});

test('R6 mock DOM: parallel progress, anonymous agent-only state, timeout and teardown, no new browser or timers', () => {
  class Node {
    constructor(tag) { this.tag = tag; this.children = []; this.style = {}; this.attrs = {}; }
    setAttribute(k,v) { this.attrs[k] = v; }
    removeAttribute(k) { delete this.attrs[k]; }
    addEventListener() {}
    append(...nodes) { this.children.push(...nodes); }
    replaceChildren(...nodes) { this.children = nodes; }
    get firstChild() { return this.children[0]; }
    remove() { this.isConnected=false; this.nextElementSibling=null; }
    querySelector(selector) {
      for (const n of this.children) {
        if (n.className?.split(' ').includes(selector.slice(1)) || n.tag === selector) return n;
        const child = n.querySelector(selector);
        if (child) return child;
      }
    }
  }
  let now=25000, tick=null, box;
  const env={document:{createElement:tag=>new Node(tag), createElementNS:(_,tag)=>new Node(tag)},
    Date:{now:()=>now},setTimeout:fn=>{tick=fn;return 1;},clearTimeout:()=>{tick=null;}};
  vm.runInNewContext(fs.readFileSync(new URL('../src/runtime/astra-dock.js',import.meta.url),'utf8'),env);
  const panel=env.__cxAstraDock.makePanel();
  const anchor={isConnected:true,before(node){ box=node;node.isConnected=true;node.nextElementSibling=this; }};
  const sync=(mission, turnState) => panel.sync(anchor,{threadId,mission,turnState},'zh-CN','on');
  const turn={turnId,confirmed:true,live:true,startedAtMs:1000,freshUntilMs:27000,status:'inProgress'};
  const f=fixture(start,plan,item());
  sync(f.append(),turn);
  assert.equal(box.querySelector('.ax-percent').textContent,'33%');
  assert.match(box.querySelector('.ax-stats').textContent,/并行 ×2/);
  assert.equal(box.querySelector('.ax-elapsed').textContent,'00:00:24');
  now=26000; tick(); assert.equal(box.querySelector('.ax-elapsed').textContent,'00:00:25');
  now=27000; tick(); assert.equal(box.querySelector('.ax-elapsed').hidden,true);assert.equal(tick,null);
  const agents=fixture(start,item()).append();
  sync(agents,{...turn,freshUntilMs:30000});
  assert.equal(box.querySelector('ol').hidden,true);
  assert.equal(box.querySelector('ul').children.length,1);
  assert.equal(box.querySelector('.ax-percent').hidden,true);
  sync(agents,{...turn,status:'failed',durationMs:9000});
  assert.equal(box.querySelector('.ax-phase').textContent,'本轮失败');
  assert.equal(box.querySelector('.ax-elapsed').textContent,'00:00:09');assert.equal(tick,null);
  sync(agents,{...turn,freshUntilMs:30000}); assert(tick);
  sync({...agents,threadId:a},turn);
  assert.equal(tick,null);assert.equal(box.isConnected,false);assert.equal(box.querySelector('ul'),undefined);
});
