import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import fs from 'node:fs/promises';
import fixture from './astra-r10-perf-bench.cjs';
const { withFile, isolate, A, pad } = fixture;
isolate();
const { createRolloutCache } = await import('../src/telemetry/project-overview.cjs');
const { createWindowReader } = await import('../src/telemetry/window-reader.cjs');
const B = A.slice(0, -1) + '2', origin = Date.UTC(2026, 10, 20, 12);
const stamp = dt => new Date(origin + dt).toISOString();
const line = obj => JSON.stringify(obj) + '\n';
const row = (type, dt, payload) => line({ type, timestamp: stamp(dt), payload });
const header = row('session_meta', -1000, { id: A });
const evt = (type, dt, extra = {}) => row('event_msg', dt, { type, turn_id: 'one', ...extra });
const rpc = (method, dt, params) => line({ method, timestamp: stamp(dt), params: { threadId: A, ...params } });
const start = evt('task_started', 0, { model_context_window: 10000 });
const usage = { input_tokens: 8200, cached_input_tokens: 2050, output_tokens: 100 };
const sample = (dt, extra = {}) => row('token_usage_record', dt, { thread_id: A, turn_id: 'one', response_id: 'not-exported', usage, ...extra });
const complete = evt('task_complete', 10000, { duration_ms: 9500, time_to_first_token_ms: 236 });

// Synthetic bytes only. Reuse the bounded-read harness and fail on any request
// for a directory other than the fake session tree and its archive sibling.
async function run(t, contents, fn, archived = false) {
  let now = origin + 12000;
  t.mock.method(Date, 'now', () => now);
  await withFile(contents, async f => {
    const root = path.dirname(f.file), sibling = path.join(root, '..', 'archived_sessions');
    const dir = archived ? path.join(root, '..', 'other-sessions') : root;
    const readdir = fs.readdir, stat = fs.stat;
    fs.readdir = async folder => {
      assert([dir, sibling].includes(folder));
      return folder === (archived ? sibling : root) ? [{ name: path.basename(f.file), parentPath: root, isFile: () => true }] : [];
    };
    fs.stat = async name => {
      const value = await stat(name);
      value.mtimeMs += origin + 11900;
      return value;
    };
    try {
      const cache = createRolloutCache(), read = createWindowReader(dir, cache);
      await fn({ ...f, cache, read, current: async () => (await read(A)).capsule, advance: ms => { now += ms; } });
    } finally { fs.readdir = readdir; fs.stat = stat; }
  });
}

test('R12 explicit task_complete TTFT only; sampled throughput is never decode speed', async t => {
  await run(t, header + start + sample(2000), async ({ read, current, append, cache, file, advance }) => {
    assert.equal((await read(null)).capsule, null);
    assert.equal((await read(B)).capsule, null);
    let c = await current();
    assert.equal(c.status, 'inProgress'); assert.equal(c.startedAtMs, origin);
    assert.equal(c.cachePct, 25); assert.equal(c.contextPct, 82);
    assert.equal(c.ttftMs, null); assert.equal(c.tokensPerSecond, null);
    append(evt('token_count', 3000, { info: { total_token_usage: usage, last_token_usage: usage } }) +
      evt('token_count', 6000, { info: { total_token_usage: { ...usage, output_tokens: 800 }, last_token_usage: usage } }));
    const tel = await read(A);
    assert.equal(tel.usage.speed.outputTokens, 700);
    assert.equal(tel.capsule.ttftMs, null); assert.equal(tel.capsule.tokensPerSecond, null);
    append(complete); c = await current();
    assert.equal(c.ttftMs, 236); assert.equal(c.waitMs, 9500); assert.equal(c.status, 'completed');
    assert.equal(c.tokensPerSecond, null);
    const clone = structuredClone(c);
    c.ttftMs = -1;
    append(evt('task_started', 10500) + evt('context_compacted', 11000));
    assert.deepEqual(await current(), clone);
    assert.doesNotMatch(JSON.stringify([cache.peek(file), tel]), /not-exported/);
    advance(43500); assert.equal(await current(), null);
  });
});

test('R12 no borrowed fields: mismatched envelopes, missing turn, wrong thread, nested strings, fork, rollback, overlap', async t => {
  await run(t, header + start, async ({ append, set, current }) => {
    const clean = await current();
    append(evt('stream_error', 100, { threadId: B, codex_error_info: 'unauthorized' }) +
      evt('context_compacted', 110, { turnId: 'other' }) + evt('context_compacted', 120, { turn_id: null }) +
      sample(140, { thread_id: B }) + sample(150, { turn_id: 'other' }) + sample(155, { turnId: 'other' }) +
      evt('token_count', 200, { turn_id: null, info: { last_token_usage: usage } }) +
      row('response_item', 250, { type: 'message', role: 'assistant', content: complete }) +
      row('compacted', 300, { message: complete, replacement_history: [JSON.parse(complete)] }) +
      rpc('error', 500, { threadId: B, turnId: 'one', willRetry: false }) +
      evt('task_complete', 600, { turn_id: 'other' }));
    assert.deepEqual(await current(), clean);
    append(evt('task_started', 1000, { turn_id: 'two' }) + sample(3000) + complete);
    const next = await current(); assert.equal(next.turnId, 'two'); assert.equal(next.cachePct, null); assert.equal(next.ttftMs, null);
    append(evt('thread_rolled_back', 11000)); assert.equal(await current(), null);
    set(row('session_meta', 1, { id: A, forked_from_id: B }) + start + sample(100) + complete);
    assert.equal(await current(), null);
    set(header + start + row('session_meta', 1, { id: B }) + sample(100)); assert.equal(await current(), null);
    set(header + start + evt('task_complete', 100, { turn_id: undefined, time_to_first_token_ms: 10 })); assert.equal(await current(), null);
  });
});

test('R12 compacted checkpoint / item, invalid counters, out of order and LF-only evidence', async t => {
  await run(t, header + start + sample(100), async ({ append, current, set }) => {
    append(row('compacted', 500, { resume_metadata: { last_started_turn_id: 'one' } }));
    let c = await current(); assert.equal(c.compactedAtMs, origin + 500); assert.equal(c.contextPct, null);
    append(sample(300)); assert.deepEqual(await current(), c);
    append(rpc('item/completed', 800, { turnId: 'one', item: { type: 'contextCompaction', id: 'not-exported' } }));
    assert.equal((await current()).compactedAtMs, origin + 800);
    append(evt('token_count', 900, { info: { model_context_window: 0, last_token_usage: { input_tokens: 40, cached_input_tokens: 41 } } }));
    c = await current(); assert.equal(c.contextPct, null); assert.equal(c.cachePct, null);
    append(evt('context_compacted', 2000).trim()); assert.equal(await current(), null);
    append('\n'); assert.equal((await current()).compactedAtMs, origin + 2000);
    append(evt('task_complete', 1300)); assert.equal(await current(), null);
    set(header + evt('task_complete', 200) + start); assert.equal(await current(), null);
  });
});

test('R12 refuse invalid or fabricated timing, late completion, stale observations, and future starts', async t => {
  await run(t, header + start, async ({ set, current, advance, append }) => {
    for (const value of [-1, '32', 1.5, 101, null, { time_to_first_token_ms: 30 }]) {
      set(header + start + evt('task_complete', 100, { duration_ms: 100, time_to_first_token_ms: value, ttft_ms: 99, tokens_per_second: 15 }));
      const c = await current(); assert.equal(c.ttftMs, null); assert.equal(c.tokensPerSecond, null);
    }
    for (const events of [evt('task_started', 12001), evt('task_started', -45000), start + evt('task_complete', 1000, { duration_ms: -5 }),
      start + evt('task_complete', 15000), row('turn_context', 0, { turn_id: 'one' }), start + evt('task_started', -5, { turn_id: 'two' }),
      evt('task_started', 0, { started_at: origin / 1000 - 100 }), start + evt('task_complete', 1000, { started_at: origin / 1000 - 100 }),
      evt('task_started', -100000) + evt('task_complete', 0, { completed_at: origin / 1000 - 50 }),
      line({ type: 'event_msg', payload: { type: 'task_started', turn_id: 'one' }, timestamp: '2026-02-30T12:00:00Z' })]) {
      set(header + events); assert.equal(await current(), null, events);
    }
    set(header + start); assert.ok(await current()); advance(33000); append('{}\n'); assert.equal(await current(), null);
  });
});

test('R12 structured errors only; no raw detail in window, shared cache or output', async t => {
  await run(t, '', async ({ set, current, read, file, cache }) => {
    const secret = 'not-exported-429-auth-message';
    for (const [info, issue] of [['unauthorized', 'auth'], ['usage_limit_exceeded', 'rateLimit'],
      [{ response_stream_disconnected: { http_status_code: 429 } }, 'rateLimit'],
      [{ responseStreamConnectionFailed: { httpStatusCode: 401 } }, 'auth'],
      [{ response_stream_disconnected: {} }, 'disconnect'], ['contextWindowExceeded', 'context'], [null, 'other']]) {
      set(header + start + evt('error', 100, { message: secret, codex_error_info: info }));
      const c = await current(); assert.equal(c.issue, issue); assert.equal(c.status, 'failed');
      assert.doesNotMatch(JSON.stringify([await read(A), cache.peek(file)]), /not-exported/);
    }
    set(header + start + evt('task_complete', 100, { error: { message: secret, codex_error_info: 'rate_limit_exceeded' } }));
    assert.equal((await current()).issue, 'rateLimit');
    set(header + rpc('turn/started', 0, { turn: { id: 'one', status: 'inProgress' } }) +
      rpc('error', 150, { error: { message: secret, codexErrorInfo: 'unauthorized' }, willRetry: true, turnId: 'one' }));
    const c = await current(); assert.equal(c.status, 'inProgress'); assert.equal(c.issue, 'auth');
    set(header + start + rpc('turn/completed', 200, { turn: { id: 'one', status: 'failed', error: { codexErrorInfo: 'usageLimitExceeded' } } }));
    assert.equal((await current()).issue, 'rateLimit');
  });
});

test('R12 source digests invalidate changed counters on append outside head/tail', async t => {
  const original = header + start + pad + sample(1000) + pad;
  await run(t, original, async ({ current, set }) => {
    assert.equal((await current()).cachePct, 25);
    set(original.replace('2050', '4100') + '{}\n');
    assert.equal((await current()).cachePct, 50);
  });
});

test('R12 archive is never live even after a file touch', async t => {
  await run(t, header + start + complete, async ({ current, read }) => {
    assert.equal((await read(A)).turnState.live, false); assert.equal(await current(), null);
  }, true);
});
