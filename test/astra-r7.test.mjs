import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
import { zstdCompressSync } from 'node:zlib';
import { createProjectOverview } from '../src/telemetry/project-overview.cjs';
import { createWindowReader } from '../src/telemetry/window-reader.cjs';
import { parseRolloutTelemetryText as parse } from '../src/telemetry/codex-rollout-reader.cjs';
import { buildHistory, createArchiveIndex } from '../src/telemetry/usage-history.cjs';

test('Review: short deltas accumulate; input-only, empty and subsecond tails retain a valid rate',t=>{
  t.mock.method(Date,'now',()=>base+20000);
  const body=meta()+start()+token(10,5,2,1)+token(20,9,4,1.6)+token(30,15,6,2.2);
  assert.equal(parse(body).usage.speed?.elapsedMs,1200);
  const tail=body+token(40,16,7,2.2)+token(50,16,8,2.4)+event('token_count',2.5,{info:{total_token_usage:{}}});
  assert.equal(parse(tail).usage.speed?.outputTokens,10);assert.equal(parse(tail).usage.outputTokens,16);
  assert.equal(parse(tail+token(60,20,9,3.5)).usage.speed?.outputTokens,5);
});
test('Review: empty reading does not replace counters or seed a fork',()=>{
  const blank=event('token_count',2,{info:{total_token_usage:{}}});
  assert.equal(parse(meta()+token(30,10,8,1)+blank).usage.inputTokens,30);
  assert.equal(parse(meta(b,{forked_from_id:a},3)+blank+token(200,10,0,4)+token(300,30,10,5)).usage.inputTokens,100);
});
test('Review: repeated fork header and rollback recover without charging inherited counters',()=>{
  const h=meta(b,{forked_from_id:a},3), body=h+token(1000,200,50,1)+token(1200,300,60,4);
  assert.equal(parse(body+h+token(1300,400,80,5)).usage?.inputTokens,300);
});
test('Review: fork discontinuity rebases after rollback',()=>{
  const body=meta(b,{forked_from_id:a},3)+token(1000,200,50,1)+token(1200,300,60,4);
  assert.equal(parse(body+event('thread_rolled_back',5)+token(20,5,1,6)+token(70,20,9,7)).usage?.inputTokens,50);
});
test('Review: bad inner timestamp falls back to envelope and boundary samples count once',async t=>{
  const {put,read,refresh}=fixture(t);
  const body=meta(b,{forked_from_id:a,timestamp:'bad'},3)+token(1000,200,50,1)+start(3)+token(1200,300,60,3)+token(1250,350,65,5);
  put(b,body,false);assert.equal((await read(b)).usage?.inputTokens,250);assert.equal(await refresh(),400);
  assert.equal(parse(body).usage?.speed?.outputTokens,50);
});
test('Review: archive backoff stays retryable and capacity misses recover when space is freed',async t=>{
  const {put}=fixture(t);const x=put(a,'x'),y=put(b,'y');const accept=()=>true;
  const retry=createArchiveIndex(async()=>null);await retry([x],accept);assert((await retry([x],accept)).retry);
  const bulk={models:Object.fromEntries(Array.from({length:32},(_,i)=>[i,1]))};
  const collect=createArchiveIndex(async f=>({mtime:fs.statSync(f).mtimeMs,data:{project:{label:'test'},session:a,days:new Map(Array.from({length:1000},(_,i)=>[i,bulk]))}}));
  assert((await collect([x,y],accept)).incomplete);assert(!(await collect([y],accept)).incomplete);
});

const a = '0193c332-a245-7000-8000-00000000000a', b = a.slice(0, -1) + 'b';
const base = new Date(2026, 0, 5, 12).getTime();
const iso = n => new Date(base + n * 1000).toISOString();
const row = (type, payload, n = 0) => JSON.stringify({ type, payload, timestamp: typeof n === 'string' ? n : iso(n) }) + '\n';
const meta = (id = a, extra = {}, n) => row('session_meta', { id, cwd: 'C:/code/demo', ...extra }, n);
const event = (type, n, extra = {}) => row('event_msg', { type, ...extra }, n);
const start = (n = 0, turn_id = 'one') => event('task_started', n, { turn_id });
function token(input, output, cached, n, extra) {
  return event('token_count', n, { info: { model_context_window: 5000,
    total_token_usage: { input_tokens: input, output_tokens: output, cached_input_tokens: cached,
      total_tokens: input + output, secret: 'DO_NOT_SEND' },
    last_token_usage: { input_tokens: 111, output_tokens: 33, cached_input_tokens: 11, reasoning_output_tokens: 20 } }, ...extra });
}
const zip = text => zstdCompressSync(Buffer.from(text));
function fixture(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'r7-synthetic-'));
  t.after(() => {
    assert.equal(path.dirname(root), path.resolve(os.tmpdir()));
    assert.match(path.basename(root), /^r7-synthetic-[a-zA-Z0-9]{6}$/);
    fs.rmSync(root, { recursive: true, force: true });
  });
  const live = path.join(root, 'sessions'), archived = path.join(root, 'archived_sessions');
  fs.mkdirSync(live); fs.mkdirSync(archived);
  let now = base + 20000;
  t.mock.method(Date, 'now', () => now);
  const put = (id, text, z = true, dir = live, prefix = 'test') => {
    const file = path.join(dir, `rollout-${prefix}-${id}.jsonl` + (z ? '.zst' : ''));
    fs.writeFileSync(file, z ? zip(text) : text); return file;
  };
  const overview = createProjectOverview(live);
  const read = createWindowReader(live, overview.cache);
  const refresh = async (ms = 60001) => {
    now += ms; await overview.refresh();
    return overview.getHistory().days.at(-1).tokens;
  };
  return { put, live, archived, overview, read, refresh };
}

test('R7 · current input/output are verified cumulative fields, not context, estimates or doubled reasoning', t => {
  t.mock.method(Date, 'now', () => base + 10000);
  const body = start() + token(200, 40, 80, 2) + token(260, 60, 110, 6);
  assert.equal(parse(body).usage, null);
  const tel = parse(meta() + body + event('token_count', 7, { info: null }));
  assert.equal(tel.contextTokens, 111); assert.equal(tel.outputTokens, 33);
  assert.deepEqual(tel.usage, { threadId: a, inputTokens: 260, outputTokens: 60, cachedInputTokens: 110,
    cacheTrend: [{input:111,cached:11}, {input:60,cached:30}],
    speed: { outputTokens: 20, elapsedMs: 4000, startMs: base + 2000, endMs: base + 6000 } });
  const sparse = parse(meta() + event('token_count', 1, { info: { total_token_usage: { input_tokens: 0, total_tokens: 300, cached_input_tokens: 70 } } }));
  assert.equal(sparse.usage.inputTokens, 0); assert.equal(sparse.usage.outputTokens, null);
  assert.equal(sparse.usage.cachedInputTokens, null); assert.equal(sparse.usage.speed, null);
  assert.equal(parse(meta() + body + meta(b)).usage, null);
  assert.equal(parse(meta() + body + token(900, 900, 0, 8, { thread_id: b })).usage.outputTokens, 60);
});

test('Recheck: repeated UUID casing, numeric date and total-only snapshot do not erase verified counters',async t=>{
 const {put,read,refresh}=fixture(t);
 const head=meta(b,{forked_from_id:a,timestamp:'0'},3);
 const body=head+token(500,20,10,1)+token(650,50,20,4)+meta(b.toUpperCase(),{forked_from_id:a},6)+token(750,65,20,5);
 put(b,body,false);assert.equal(await refresh(),295);assert.equal((await read(b)).usage?.inputTokens,250);
 const sparse=event('token_count',8,{info:{total_token_usage:{total_tokens:500}}});
 assert.equal(parse(meta()+sparse).usage,null);assert.equal(parse(body+sparse).usage?.outputTokens,45);
 put(b,body+event('thread_rolled_back',9)+token(1500,200,90,10)+token(1550,250,100,11),false);
 assert.equal(await refresh(),395);
});
test('Final: sparse totals do not erase known per-field baselines, including replayed parent',async t=>{
 const {put,overview,refresh}=fixture(t);
 const sparse=n=>event('token_count',2,{info:{total_token_usage:{total_tokens:n}}});
 for(const fork of [false,true])for(const n of (fork?[1000]:[1000,1200])){
   const body=meta(b,fork?{forked_from_id:a}:{},fork?3:0)+token(800,200,100,1)+sparse(n)+token(1200,300,200,4);
   put(b,body,false);await refresh();const d=overview.getHistory().days.at(-1);
   assert.deepEqual([d.tokens,d.input,d.output,d.cached],fork?[1500-n,400,100,100]:[1500,1200,300,200]);
 }
});
test('Recheck: capacity released by a later archive schedules a new batch',async t=>{
 const {put}=fixture(t);const x=put(a,'x'),y=put(b,'y'), accept=()=>true;let small=false;
 const bulk={models:Object.fromEntries(Array.from({length:32},(_,i)=>[i,1]))};
 const collect=createArchiveIndex(async f=>({mtime:fs.statSync(f).mtimeMs,data:{project:{label:'test'},session:a,days:new Map(Array.from({length:small&&f===x?100:1000},(_,i)=>[i,bulk]))}}));
 assert((await collect([x,y],accept)).incomplete);small=true;fs.appendFileSync(x,'a');assert((await collect([y,x],accept)).retry);assert(!(await collect([y,x],accept)).incomplete);
});
test('R7 · timing rejects idle gaps, absent clocks, replay, future, rollback and cross-turn output', t => {
  t.mock.method(Date, 'now', () => base + 400000);
  const one = meta() + start() + token(10, 5, 2, 2);
  assert.equal(parse(one).usage.speed, null);
  for (const stamp of ['bad-clock', 1, 2, 2.5, 303, 500]) assert.equal(parse(one + token(20, 10, 4, stamp)).usage.speed, null);
  const second = one + token(10, 5, 2, 4) + token(20, 15, 4, 7);
  assert.equal(parse(second).usage.speed.elapsedMs, 5000);
  assert.equal(parse(second + event('task_complete', 9)).usage.speed.outputTokens, 10);
  assert.equal(parse(second + event('turn_aborted', 9)).usage.speed, null);
  assert.equal(parse(second + event('thread_rolled_back', 9)).usage, null);
  assert.equal(parse(second + token(10, 5, 2, 9)).usage.speed, null);
  assert.equal(parse(second + start(98, 'next') + token(30, 19, 4, 100)).usage.speed.elapsedMs, 2000);
  assert.equal(parse(second + start(98, 'next') + token(30, 19, 4, 100, { turn_id: 'one' })).usage.speed, null);
  assert.equal(parse(meta() + token(10, 5, 2, 2) + token(20, 10, 4, 9)).usage.speed, null);
});

test('R7 · cache trend bounded, missing or contradictory deltas omitted; identity and append isolation', async t => {
  const { put, read, overview } = fixture(t);
  const body = meta() + start() + Array.from({length: 40}, (_, i) => token(i * 10, i, i * 2, i)).join('');
  const file = put(a, body, false);
  const u = (await read(a)).usage;
  assert.equal(u.cacheTrend.length, 24); assert.deepEqual(u.cacheTrend.at(-1), {input:10,cached:2});
  u.cacheTrend[0].cached = 99999; u.speed.outputTokens = 99999;
  const again = (await read(a)).usage;
  assert.equal(again.cacheTrend[0].cached, 2); assert.equal(again.speed.outputTokens, 1);
  assert.equal((await read(b)).usage, null); assert.equal((await read(null)).usage, null);
  const more = token(400, 40, 100, 40);
  fs.appendFileSync(file, more.slice(0, 50)); assert.equal((await read(a)).usage.outputTokens, 39);
  fs.appendFileSync(file, more.slice(50)); assert.equal((await read(a)).usage.outputTokens, 40);
  assert.equal(overview.cache.peek(file).bytesScanned, Buffer.byteLength(more));
  assert.doesNotMatch(JSON.stringify(overview.cache.peek(file)), /DO_NOT_SEND/);
  assert.deepEqual((await read(a)).usage.cacheTrend, again.cacheTrend);
});

test('R7 · parent counters only serve as baseline on explicit and single-header forks', async t => {
  const { put, read, refresh } = fixture(t);
  const parent = token(1500, 500, 1000, 1), child = meta(b, { forked_from_id: a }, 5);
  const fresh = start(6) + token(1700, 600, 1050, 8);
  for (const text of [meta() + parent + child + fresh, child + parent + fresh]) {
    put(b, text, false);
    const u = (await read(b)).usage;
    assert.equal(u.inputTokens, 200); assert.equal(u.outputTokens, 100); assert.equal(u.cachedInputTokens, 50);
    assert.equal(await refresh(), 300);
  }
  put(b, child + fresh, false); assert.equal((await read(b)).usage, null);
  assert.equal(await refresh(), 0);
});

test('R7 · live plain > live zstd > archived plain > archived zstd; cached history never retains task contents', async t => {
  const { live, archived, overview, put, refresh } = fixture(t);
  const payload = n => meta() + start() + event('plan_update', 1, { plan: [{step:'SECRET_PLAN',status:'pending'}] }) +
    row('response_item', {type:'message',role:'user',content:'SECRET_BODY'}, 2) + token(n, 7, 4, 3).trimEnd();
  put(a, payload(10), true, archived);
  assert.equal(await refresh(), 17);
  const first = overview.getHistory(); assert.equal(first, overview.getHistory());
  put(a, payload(20), false, archived, 'plain'); assert.equal(await refresh(), 27);
  const file = put(a, payload(30), true, live); assert.equal(await refresh(), 37);
  assert.notEqual(first, overview.getHistory()); assert.equal(overview.cache.peek(file), undefined);
  const plain = put(a, payload(40), false, live, 'another'); fs.utimesSync(plain, new Date(20), new Date(20));
  assert.equal(await refresh(), 47);
  assert.equal(overview.getHistory().days.at(-1).output, 7);
  assert.doesNotMatch(JSON.stringify([overview.getHistory(),overview.getSnapshot()]), /SECRET_|DO_NOT_SEND|mission|threadId|session_meta/);
  fs.writeFileSync(plain, ''); assert.equal(await refresh(), 0);
  fs.writeFileSync(plain, payload(50));
  const realStat = fs.promises.stat; t.mock.method(fs.promises, 'stat', async (p, ...rest) => {
    if (p === plain) throw Object.assign(new Error('busy'), { code:'EBUSY' });
    return realStat(p, ...rest);
  });
  t.mock.method(console,'warn',()=>{});
  assert.equal(await refresh(), 0); assert.equal(overview.getHistory().partial, true);
});

test('R7 · bounded archive batches make progress, skip re-inflation of unchanged files and reject corrupt/mismatched inputs', async t => {
  const { put, overview, refresh } = fixture(t);
  const orig = fs.promises.open; let opens = 0;
  t.mock.method(fs.promises, 'open', async (...args) => { opens++; return orig(...args); });
  for (let i = 0; i < 19; i++) {
    const id = a.slice(0, -4) + String(1000 + i);
    put(id, meta(id) + token(7, 3, 2, 5));
  }
  const first = await refresh(); assert.ok(first > 0 && first <= 160); assert.equal(overview.getHistory().partial,true);
  for (let i = 0; i < 19 && overview.getHistory().partial; i++) await refresh(5001);
  assert.equal(await refresh(), 190); assert.equal(opens,19); assert.equal(overview.getHistory().partial,false);
  const corrupt = put(a, meta() + token(7,3,2,5)); fs.writeFileSync(corrupt, 'broken');
  put(b, meta() + token(900,900,90,5));
  assert.equal(await refresh(),190); assert.equal(overview.getHistory().partial,true);
  put(a, meta() + token(7,3,2,5)); put(b, meta(b) + token(8,3,2,5));
  assert.equal(await refresh(),211); assert.equal(overview.getHistory().partial,false);
  fs.truncateSync(corrupt, 33 * 1024 ** 2); assert.equal(await refresh(),201);
});

test('R7 · transient compressed open failure retries in 5s and cannot restore an archived plain duplicate', async t => {
  const { put, archived, refresh, overview } = fixture(t);
  const file = put(a, meta() + token(20, 7, 3, 1));
  put(a, meta() + token(200, 70, 30, 1), false, archived);
  const open = fs.promises.open; let busy = true;
  t.mock.method(fs.promises, 'open', async (p, ...args) => {
    if (p === file && busy) throw Object.assign(new Error('busy'), {code:'EBUSY'});
    return open(p, ...args);
  });
  assert.equal(await refresh(), 0); assert.equal(overview.getHistory().partial, true);
  busy = false; assert.equal(await refresh(4999), 0); assert.equal(await refresh(1), 27);
  assert.equal(overview.getHistory().partial, false);
});

test('R7 · calendar history includes Monday, Sunday, year boundary, empty intervals and excludes tomorrow', () => {
  const stats = n => ({tokens:n,input:n-1,output:1,cached:0});
  const p = [{days:{'2025-12-31':stats(3),'2026-01-04':stats(5),'2026-01-05':stats(7),'2026-01-06':stats(700)}}];
  const h = buildHistory(p, false, base);
  assert.deepEqual([h.days.length,h.weeks.length,h.months.length],[14,12,12]);
  assert.deepEqual(h.days.slice(-3).map(p=>p.tokens),[0,5,7]);
  assert.deepEqual(h.weeks.slice(-2).map(p=>[p.start,p.tokens]),[['2025-12-29',8],['2026-01-05',7]]);
  assert.deepEqual(h.months.slice(-2).map(p=>p.tokens),[3,12]);
});

function fakeView() {
  const timers = new Map(), listeners = new Map(); let now = base, id = 0;
  const doc = { createElement: () => new Element(), addEventListener: (k,f) => listeners.set(k,f), removeEventListener: k => listeners.delete(k) };
  class Element {
    constructor() { this.children = []; this.events = {}; this.style = {}; this.ownerDocument = doc; }
    appendChild(child) { child.parent = this; this.children.push(child); }
    replaceChildren() { this.children = []; this.textContent = ''; }
    setAttribute(name,value) { this[name] = value; }
    addEventListener(name,fn) { this.events[name] = fn; }
    focus() { this.events.focus?.(); }
    remove() { this.parent.children = this.parent.children.filter(child => child !== this); }
    find(name) { return [...(this.className === 'ax-usage-' + name ? [this] : []), ...this.children.flatMap(c => c.find(name))]; }
  }
  const sandbox = { Date: { now: () => now }, setTimeout: f => { timers.set(++id, f); return id; }, clearTimeout: n => timers.delete(n) };
  vm.runInNewContext(fs.readFileSync(new URL('../src/runtime/astra-usage.js', import.meta.url),'utf8'), sandbox);
  const host = new Element();
  return { view: sandbox.AstraUsage, host, timers, listeners, doc, advance(ms) { now += ms; [...timers.values()].forEach(f => f()); } };
}

test('R7 · narrow scoped component: language, chart controls, absolute countdown, identity reset, timer and teardown', () => {
  const { view, host, timers, listeners, doc, advance } = fakeView();
  const data = { threadId:a, usage:{threadId:a,inputTokens:12345,outputTokens:120,cachedInputTokens:0,cacheTrend:[{input:20,cached:0}],
    speed:{outputTokens:25,elapsedMs:5000,startMs:base,endMs:base+5000}},
    primaryResetsAt:base/1000+3,primaryUsedPct:0,secondaryUsedPct:22,
    usageHistory:buildHistory([{days:{'2026-01-05':{tokens:100,input:90,output:10,cached:10}}}],true,base) };
  const c = view.mount(host, data);
  const values = () => host.find('number').map(e => e.textContent);
  assert.deepEqual(values(), ['12,345','120','5.0 tok/s','0%','0% 已用','22% 已用']);
  assert.equal(host.find('hit').length,1); assert.equal(host.find('bar').length,14);
  host.find('button')[1].events.click(); assert.equal(host.find('bar').length,12);
  host.find('button')[2].events.click(); assert.match(host.find('detail')[0].textContent,/2026-01 · 100/);
  assert.match(host.find('range')[1].textContent,/0%/);
  assert.equal(timers.size,1); assert.match(host.find('range')[2].textContent,/00:00:03/);
  c.update({...data,visible:false}); assert.equal(timers.size,0);
  c.update({...data,language:'en'}); assert.match(host.find('range')[3].textContent,/Resets in —/);
  doc.hidden = true; listeners.get('visibilitychange')(); assert.equal(timers.size,0);
  doc.hidden = false; listeners.get('visibilitychange')(); advance(3500); assert.equal(timers.size,0);
  assert.equal(values()[4],'—');
  c.update({...data,threadId:b}); assert.deepEqual(values().slice(0,4),['—','—','—','—']);
  assert.equal(host.find('hit').length,0);
  view.mount(host,{}).destroy(); c.destroy(); assert.equal(host.children.length,0);
  assert.equal(timers.size,0); assert.equal(listeners.size,0);
});
