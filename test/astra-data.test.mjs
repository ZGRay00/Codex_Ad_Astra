import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { inspect } from 'node:util';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { createProjectOverview, summarizeRollout } = require('../src/telemetry/project-overview.cjs');
const { createWindowReader } = require('../src/telemetry/window-reader.cjs');
const { parseRolloutTelemetryText } = require('../src/telemetry/codex-rollout-reader.cjs');

const A = '0193c332-a245-7000-8000-00000000000a';
const B = '0193c332-a245-7000-8000-00000000000b';
const row = (type, payload, time = 5) => JSON.stringify({ payload, type, timestamp: new Date(time * 1000).toISOString() }) + '\n';
const header = (id = A, extra = {}) => row('session_meta', { id, cwd: '/example', ...extra }, 1);
const event = (type, turn_id, extra = {}) => row('event_msg', { type, turn_id, ...extra });
const start = (id = 'one') => event('task_started', id);
const item = (step, status = 'in_progress') => ({ step, status });
const call = (args, more = {}) => row('response_item', { arguments: args, type: 'function_call', name: 'update_plan', call_id: 'test', ...more })
  + row('response_item', { type: 'function_call_output', call_id: more.call_id ?? 'test', output: 'Plan updated' });
const plan = (step, status) => call(JSON.stringify({ plan: [item(step, status)] }));
const rpc = (method, params) => JSON.stringify({ method, params: { threadId: A, ...params } }) + '\n';
const expected = (step, turnId = 'one', threadId = A) => ({ threadId, turnId, plan: [item(step, 'inProgress')] });

// In-memory filesystem only. Even a stray read outside the synthetic tree fails.
function fixture(t) {
  const dir = path.resolve('mock/sessions'), archive = path.resolve('mock/archived_sessions');
  const files = new Map();
  let clock = 10000, readBytes = 0;
  const put = (id, text, root = dir) => {
    const name = path.join(root, `rollout-example-${id}.jsonl`);
    const file = { name, ino: files.size + 1,
      write(value) { this.bytes = Buffer.from(value); this.time = ++clock; },
      append(value) { this.write(Buffer.concat([this.bytes, Buffer.from(value)])); },
      stat() { return { size: this.bytes.length, mtimeMs: this.time, ctimeMs: this.time, ino: this.ino, dev: 1, birthtimeMs: 1 }; },
    };
    file.write(text);
    files.set(name, file);
    return file;
  };
  const get = name => {
    assert.ok(files.has(name));
    const f = files.get(name);
    if (f.busy) throw new Error('unreadable');
    return f;
  };
  t.mock.method(fs.promises, 'readdir', async root => {
    assert.ok(root === dir || root === archive);
    return [...files.keys()].filter(name => path.dirname(name) === root)
      .map(name => ({ isFile: () => true, name: path.basename(name), parentPath: root }));
  });
  t.mock.method(fs.promises, 'stat', async file => get(file).stat());
  t.mock.method(fs.promises, 'open', async (name, flags) => {
    assert.equal(flags, 'r');
    const f = get(name);
    return { stat: async () => f.stat(), close: async () => {}, async read(buf, off, len, pos) {
      const bytesRead = f.bytes.copy(buf, off, pos, pos + len);
      readBytes += bytesRead;
      return { bytesRead };
    } };
  });
  const overview = createProjectOverview(dir);
  const read = createWindowReader(dir, overview.cache);
  return { put, archive, overview, cache: overview.cache, read, current: async () => (await read(A)).mission, bytes: () => readBytes };
}

test('shared cache exposes only matching copies; overview, stats, logs, home and other windows stay clean', async t => {
  const { put, read, overview, cache, archive } = fixture(t);
  const logs = [];
  for (const key of ['warn', 'log', 'error']) t.mock.method(console, key, (...args) => logs.push(args));
  const text = header() + start() + row('response_item', { type: 'message', role: 'user', content: 'other-secret' })
    + call(JSON.stringify({ explanation: 'other-secret', plan: [item('private-step', 'completed'),
      { ...item('doing'), detail: 'other-secret' }, item('later', 'pending')] }), { call_id: 'other-secret' });
  const f = put(A, text);
  put(B, header(B) + start() + plan('private-B'), archive);
  await overview.refresh();
  const [a, b] = await Promise.all([read(A.toUpperCase()), read(B)]);
  assert.equal(a.available, false); // no token count required for a plan
  assert.deepEqual(a.mission, { threadId: A, turnId: 'one', plan: [item('private-step', 'completed'), item('doing', 'inProgress'), item('later', 'pending')] });
  assert.deepEqual(b.mission, expected('private-B', 'one', B));
  a.mission.plan[0].step = 'mutation';
  assert.equal((await read(A)).mission.plan[0].step, 'private-step');
  assert.ok(overview.getSnapshot().length);
  const stats = [overview.getSnapshot(), cache.peek(f.name), await summarizeRollout(f.name), parseRolloutTelemetryText(text)];
  assert.doesNotMatch(inspect(stats, { depth: null, showHidden: true }), /private-|other-secret|mission/);
  for (const id of [null, undefined, 'remote:' + A, B.slice(0, -1) + 'c']) {
    const tel = await read(id);
    assert.equal(tel.mission, null);
    assert.doesNotMatch(JSON.stringify(tel), /private-|other-secret/);
  }
  f.busy = true;
  assert.equal((await read(A)).mission, null);
  assert.doesNotMatch(JSON.stringify(logs), /private-|other-secret/);
});

test('replace snapshots, preserve same-turn compaction, keep only genuinely completed plans and close the turn', async t => {
  const { put, current } = fixture(t);
  const f = put(A, header() + start() + plan('first'));
  assert.deepEqual(await current(), expected('first'));
  f.append(row('compacted', { message: 'ignore', replacement_history: plan('pasted').trim().split('\n').map(JSON.parse) })
    + event('context_compacted') + row('turn_context', { turn_id: 'one', model: 'demo' }));
  assert.deepEqual(await current(), expected('first'));
  f.append(event('plan_update', 'one', { plan: [item('changed', 'completed')], explanation: 'ignore' }) + event('task_complete', 'one'));
  const done = { threadId: A, turnId: 'one', plan: [item('changed', 'completed')] };
  assert.deepEqual(await current(), done);
  f.append(row('turn_context', { turn_id: 'one' }) + plan('late'));
  assert.deepEqual(await current(), done);
  f.append(start('two'));
  assert.equal(await current(), null);
  f.append(plan('unfinished') + event('task_complete', 'two'));
  assert.equal(await current(), null);
  f.append(row('turn_context', { turn_id: 'three' }) + plan('different'));
  assert.deepEqual(await current(), expected('different', 'three'));
  f.append(row('turn_context', { turn_id: 'four' }));
  assert.equal(await current(), null);
});

test('no guesses from text, tool output, missing IDs, wrong thread/turn, or events after an abort, error or rollback', async t => {
  const { put, current } = fixture(t);
  const f = put(A, header() + event('task_started') + plan('unknown'));
  assert.equal(await current(), null);
  f.append(start() + row('response_item', { type: 'message', role: 'assistant', content: plan('pasted') })
    + row('response_item', { type: 'function_call_output', output: plan('forged') })
    + call({ plan: [item('wrong')] }, { name: 'other' }) + call({ plan: [item('wrong')] }, { turn_id: 'other' })
    + event('plan_update', 'one', { thread_id: B, plan: [item('foreign')] }));
  assert.equal(await current(), null);
  for (const reason of ['turn_aborted', 'error', 'thread_rolled_back']) {
    f.append(start(reason) + plan(reason) + event('task_complete', 'older'));
    assert.deepEqual(await current(), expected(reason, reason));
    f.append(event(reason, reason) + plan('late'));
    assert.equal(await current(), null);
  }
  f.write(start() + plan('without-header'));
  assert.equal(await current(), null);
});

test('only matching structured v2 notifications carry objective and status; clear is respected', async t => {
  const { put, current } = fixture(t);
  const turnId = 'native';
  const notification = (threadId, id) => rpc('turn/plan/updated', { turnId: id, threadId, plan: [item('work', 'inProgress')], explanation: 'omit' });
  const goal = { threadId: A, objective: 'finish', status: 'active', tokensUsed: 11, extra: 'omit' };
  const f = put(A, header() + rpc('turn/started', { turn: { id: turnId } }) + notification(B, turnId) + notification(A, 'other'));
  assert.equal(await current(), null);
  f.append(notification(A, turnId) + rpc('thread/goal/updated', { turnId, goal: { ...goal, threadId: B } })
    + rpc('thread/goal/updated', { turnId: null, goal }) + call(goal, { name: 'create_goal' }));
  assert.deepEqual(await current(), expected('work', turnId));
  f.append(rpc('thread/goal/updated', { turnId, goal }));
  assert.deepEqual(await current(), { ...expected('work', turnId), goal: { objective: 'finish', status: 'active' } });
  f.append(rpc('thread/goal/cleared', {}));
  assert.deepEqual(await current(), expected('work', turnId));
  f.append(rpc('turn/completed', { turn: { id: turnId, status: 'failed' } }));
  assert.equal(await current(), null);
});

test('invalid, empty, oversized and partially valid updates cannot create a misleading partial list', async t => {
  const { put, current } = fixture(t);
  const f = put(A, header() + start());
  for (const args of ['{broken', {}, { plan: [] }, { plan: [item('good', 'completed'), item('bad', 'done')] },
    { plan: [item('  ')] }, { plan: [item('x'.repeat(513))] }, { plan: Array(65).fill(item('x')) },
    { plan: [null] }, JSON.stringify({ plan: [item('x')], extra: 'a'.repeat(70000) }), { plan: [item('x')], extra: 'a'.repeat(200000) }]) {
    f.append(plan('before') + call(args));
    assert.equal(await current(), null);
  }
  f.append('{bad json}\n' + call({ plan: [item(' valid\nlabel ')] }));
  assert.deepEqual(await current(), expected('valid label'));
});

test('append is byte-incremental with UTF-8 split, provisional final JSON and immutable LF checkpoints', async t => {
  const { put, current, cache, bytes } = fixture(t);
  const f = put(A, header() + start() + plan('prior') + row('response_item', { type: 'message', role: 'assistant', content: 'x'.repeat(400000) }));
  assert.deepEqual(await current(), expected('prior'));
  const before = bytes();
  const update = Buffer.from(plan('鲸鱼').trimEnd());
  const cut = update.indexOf('鲸') + 1;
  f.append(update.subarray(0, cut));
  assert.deepEqual(await current(), expected('prior'));
  assert.equal(cache.peek(f.name).bytesScanned, cut);
  f.append(update.subarray(cut));
  assert.deepEqual(await current(), expected('鲸鱼'));
  assert.equal(cache.peek(f.name).bytesScanned, update.length);
  assert.equal(cache.peek(f.name).complete, false);
  f.append('invalid\n'); // invalidate only the provisional record
  assert.deepEqual(await current(), expected('prior'));
  assert.ok(bytes() - before < 70000);
  f.append(plan('after'));
  assert.deepEqual(await current(), expected('after'));
  assert.equal(cache.peek(f.name).bytesScanned, Buffer.byteLength(plan('after')));
});

test('growing middle rewrite, truncation, fork replay and mismatched file/session never leak inherited tasks', async t => {
  const { put, current, cache, archive } = fixture(t);
  const pad = row('response_item', { type: 'message', role: 'assistant', content: 'p'.repeat(7000) });
  const content = (step, turn = 'one') => header() + pad + start(turn) + plan(step) + pad;
  const f = put(A, content('old'));
  put(A, header(B) + start() + plan('other-session'), archive);
  assert.deepEqual(await current(), expected('old'));
  f.write(content('new') + pad);
  assert.deepEqual(await current(), expected('new'));
  assert.equal(cache.peek(f.name).bytesScanned, f.bytes.length);
  f.write(content('new', 'two') + pad + pad);
  assert.deepEqual(await current(), expected('new', 'two'));
  f.write(header() + start());
  assert.equal(await current(), null);
  f.write(header(B) + start() + plan('parent') + header(A, { forked_from_id: B }));
  assert.equal(await current(), null);
  f.write(header(A, { forked_from_id: B, timestamp: new Date(6000).toISOString() }) + start() + plan('replayed'));
  assert.equal(await current(), null);
  f.append(row('event_msg', { type: 'task_started', turn_id: 'child' }, 7)
    + plan('own').trim().split('\n').map(line => row('response_item', JSON.parse(line).payload, 8)).join(''));
  assert.deepEqual(await current(), expected('own', 'child'));
});
