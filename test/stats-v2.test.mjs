import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { createProjectOverview, createRolloutCache, summarizeRollout } = require('../src/telemetry/project-overview.cjs');
const { queryThread, guardThread, createWindowReader } = require('../src/telemetry/window-reader.cjs');
const { parseRolloutTelemetryText } = require('../src/telemetry/codex-rollout-reader.cjs');

const A = '0193c332-a245-7000-8000-000000000001', B = '0193c332-a245-7000-8000-000000000002';
const start = Date.parse('2026-12-01T00:00:00Z');
const iso = seconds => new Date(start + seconds * 1000).toISOString();
const row = (type, payload, sec = 0) => JSON.stringify({ payload, timestamp: iso(sec), type }) + '\n';
const header = (id, extra, sec) => row('session_meta', { id, cwd: 'C:/demo', ...extra }, sec);
const info = n => ({ model_context_window: 100000, total_token_usage: { total_tokens: n, input_tokens: n }, last_token_usage: { input_tokens: n } });
const token = (n, sec, rate_limits = null) => row('event_msg', { type: 'token_count', info: n == null ? null : info(n), rate_limits }, sec);
const slot = (used_percent, window_minutes = 300, resets_at) => ({ used_percent, window_minutes, resets_at });
const quota = value => ({ limit_id: 'codex', primary: slot(value) });
const message = sec => row('response_item', { role: 'assistant', content: 'x'.repeat(400), type: 'message' }, sec);
const firstDay = data => [...data.days.values()][0];
const overviewDay = overview => Object.values(overview.getSnapshot()[0].days)[0];

// Wholly synthetic tree/handles. No session, temporary directory or client access.
function fixture(t) {
  const dir = path.resolve('fake-root/sessions');
  const archive = path.resolve('fake-root/archived_sessions');
  const files = new Map();
  const metrics = { lists: 0, opens: 0, bytes: 0 };
  let now = start + 60_000, mtime = start;
  t.mock.method(Date, 'now', () => now);
  function put(id, text, day = '01', root = dir) {
    const name = path.join(root, day, `rollout-date-${id}.jsonl`);
    const f = { name, ino: files.size + 1, fail: false, truncate: false,
      write(s) { this.bytes = Buffer.from(s); this.mtime = ++mtime; },
      append(s) { this.write(Buffer.concat([this.bytes, Buffer.from(s)])); },
      stat() { return { size: this.bytes.length, mtimeMs: this.mtime, ctimeMs: this.mtime, ino: this.ino, dev: 1, birthtimeMs: start }; },
    };
    f.write(text);
    files.set(name, f);
    return f;
  }
  function get(file) {
    const f = files.get(file);
    if (!f || f.fail) throw Object.assign(new Error('mock read failed'), { code: f ? 'EBUSY' : 'ENOENT' });
    return f;
  }
  t.mock.method(fs.promises, 'readdir', async root => {
    metrics.lists++;
    assert.ok(root === dir || root === archive);
    return [...files.keys()].filter(file => file.startsWith(root + path.sep)).map(file => ({
      isFile: () => true, parentPath: path.dirname(file), name: path.basename(file),
    }));
  });
  t.mock.method(fs.promises, 'stat', async file => get(file).stat());
  t.mock.method(fs.promises, 'open', async (file, flags) => {
    assert.equal(flags, 'r');
    const f = get(file);
    metrics.opens++;
    return {
      stat: async () => f.stat(), close: async () => {},
      async read(buf, offset, length, pos) {
        if (f.truncate) return { bytesRead: 0 };
        const bytesRead = f.bytes.copy(buf, offset, pos, pos + length);
        metrics.bytes += bytesRead;
        return { bytesRead };
      },
    };
  });
  return { dir, archive, put, metrics, advance: ms => { now += ms; } };
}

test('home follows new and appended rollouts before the minute scan without rescanning history', async t => {
  const {dir,put,metrics,advance}=fixture(t);
  let notify, closed=0;
  t.mock.method(fs,'watch',(root,options,callback)=>{
    assert.equal(root,dir);assert.equal(options.recursive,true);notify=callback;
    return {close(){closed++},on(){}};
  });
  t.mock.method(fs.promises,'lstat',async()=>({isFile:()=>true}));
  put(A,header(A)+token(2,1,quota(79)));
  const overview=createProjectOverview(dir,{watchQuota:true});
  const read=createWindowReader(dir,overview.cache);
  await overview.refresh();const lists=metrics.lists;
  assert.equal((await read(null)).primaryUsedPct,79);
  const b=put(B,header(B)+token(3,2,quota(0)));
  const name=path.relative(dir,b.name);
  notify('rename',name);notify('change',name);await overview.refresh();
  assert.equal((await read(null)).primaryUsedPct,0);
  b.append(token(null,3,quota(7)));notify('change',name);await overview.refresh();
  assert.equal((await read(null)).primaryUsedPct,7);
  assert.equal(metrics.lists,lists);assert.equal(metrics.opens,3);
  b.append(token(null,4,quota(15)));advance(2000);await overview.refresh();
  assert.equal((await read(null)).primaryUsedPct,15);
  assert.equal(metrics.lists,lists);assert.equal(metrics.opens,4);
  overview.stopWatching();assert.equal(closed,1);
});

function item(key, kind = 'active', archive) {
  const attrs = { 'data-app-action-sidebar-thread-id': key, ['data-app-action-sidebar-thread-' + kind]: 'true',
    'data-sidebar-archive-thread-id': archive, 'aria-current': kind === 'current' ? 'page' : null };
  return { getAttribute: name => attrs[name] ?? null };
}
function selected(rows, route = 'index.html') {
  const context = { URL, location: { href: 'app://-/' + route }, document: { querySelectorAll: () => rows } };
  return vm.runInNewContext(`globalThis.__codexPrismSelectedThread = () => (${queryThread}); __codexPrismSelectedThread()`, context);
}

test('active local memory route beats multiselect and stale initialRoute; reject remote and conflicting identities', () => {
  const initial = 'index.html?initialRoute=' + encodeURIComponent('/local/' + B);
  const local = item('local:' + A.toUpperCase());
  assert.equal(selected([local, item(B, 'selected')], initial), A);
  assert.equal(selected([item(null, 'current', A)]), A);
  assert.equal(selected([item(A, 'selected')], initial), A);
  assert.equal(selected([item(A, 'selected'), item(B, 'selected')], initial), null);
  assert.equal(selected([local, item(B)], initial), null);
  assert.equal(selected([item('remote:' + A, 'active', A), item(B, 'selected')], initial), null);
  assert.equal(selected([item('invalid', 'active', A)], initial), null);
  assert.equal(selected([item(A, 'active', B)]), null);
  assert.equal(selected([local], 'local/' + B), null);
  assert.equal(selected([local], 'remote/' + A), null);
  assert.equal(selected([], initial), B);
  const home = { URL, location: { href: 'app://-/' + initial }, document: {
    querySelectorAll: () => [], querySelector: selector => selector.includes('ComposerLayoutRoot') ? {} : null,
  } };
  assert.equal(vm.runInNewContext(queryThread, home), null);
  assert.equal(selected([], initial.replace('?', '#')), B);
  assert.equal(selected([], 'index.html#/local/' + A), A);
  assert.equal(selected([], 'index.html?threadId=' + A), A);
  assert.equal(selected([], 'index.html?initialRoute=%2Fremote%2F' + B), null);
  assert.equal(vm.runInNewContext(guardThread(B, '42'), { URL, location: { href: 'app://-/' }, document: { querySelectorAll: () => [local] } }), null);
});

test('Desktop 26.1218: local client-new-thread placeholder resolves only the matching local archive attribute', () => {
  const row = (key, archive, host = 'local', kind = 'local') => {
    const base = item(key, 'active', archive);
    return { getAttribute: name => name.endsWith('-host-id') ? host : name.endsWith('-kind') ? kind : base.getAttribute(name) };
  };
  const key = `local:client-new-thread:${A}`;
  assert.equal(selected([row(key, B)]), B);
  assert.equal(selected([row(key, null)]), null);
  assert.equal(selected([row(key, B, 'remote')]), null);
  assert.equal(selected([row(key, B, 'local', 'remote')]), null);
  assert.equal(selected([row('local:client-new-thread:invalid', B)]), null);
  assert.equal(selected([row(`local:local:${B}`, B)]), B);
  assert.equal(selected([row(`local:local:${A}`, B)]), null);
  assert.equal(selected([row(key, B)], 'local/' + A), null);
});

test('larger rewrite, same inode: validate both head and previous tail; never splice old counters', async t => {
  const { put } = fixture(t);
  const cache = createRolloutCache();
  const pad = 'x'.repeat(7000) + '\n';
  const file = put(A, header(A) + token(1000));
  const initial = await cache.read(file.name);
  assert.equal(await cache.read(file.name), initial);
  file.write(header(B) + pad + message() + token(50));
  const changed = await cache.read(file.name);
  assert.equal(changed.bytesScanned, file.bytes.length);
  assert.equal(changed.data.session, B);
  assert.equal(firstDay(changed.data).tokens, 50);
  assert.equal(firstDay(changed.data).messages, 1);
  file.write(header(B) + pad + token(15) + pad);
  const changedTail = await cache.read(file.name);
  assert.equal(changedTail.bytesScanned, file.bytes.length);
  assert.equal(firstDay(changedTail.data).tokens, 15);
  file.write(header(A) + token(4));
  assert.equal(firstDay((await cache.read(file.name)).data).tokens, 4);
});

test('half UTF-8 record and provisional final JSON resume exactly from LF, not from byte zero', async t => {
  const { put, metrics } = fixture(t);
  const cache = createRolloutCache();
  const file = put(A, header(A) + token(10) + 'x'.repeat(400_000) + '\r\n');
  const [initial, duplicate] = await Promise.all([cache.read(file.name), cache.read(file.name)]);
  assert.equal(initial, duplicate);
  assert.equal(metrics.opens, 1);
  const line = Buffer.from(row('response_item', { type: 'message', role: 'user', content: '鲸' }));
  const cut = line.indexOf('鲸') + 1;
  file.append(line.subarray(0, cut));
  const partial = await cache.read(file.name);
  assert.equal(partial.complete, false);
  assert.equal(partial.bytesScanned, cut);
  assert.equal(firstDay(partial.data).messages, 0);
  const before = metrics.bytes;
  file.append(line.subarray(cut));
  const complete = await cache.read(file.name);
  assert.equal(complete.bytesScanned, line.length);
  assert.ok(metrics.bytes - before < 20000);
  assert.equal(firstDay(complete.data).messages, 1);
  file.append(message().trimEnd());
  assert.equal(firstDay((await cache.read(file.name)).data).messages, 2);
  file.append('\n{broken}\n' + token(29));
  const last = await cache.read(file.name);
  assert.equal(firstDay(last.data).messages, 2);
  assert.equal(firstDay(last.data).tokens, 29);
  assert.deepEqual(last.data.days, (await summarizeRollout(file.name)).days);
});

test('payload-first, late message key, missing model timestamp, rollback and re-growth', async t => {
  const { put } = fixture(t);
  const model = JSON.stringify({ payload: { model: '__proto__' }, type: 'turn_context' }) + '\n';
  const file = put(A, header(A) + model + message() + token(5000) + row('event_msg', { type: 'thread_rolled_back' }) + token(2000) + token(2020));
  const data = await summarizeRollout(file.name);
  const day = firstDay(data);
  assert.equal(day.tokens, 5020);
  assert.equal(day.messages, 1);
  assert.equal(day.models.__proto__.tokens, 5020);
  assert.equal(data.model, '__proto__');
  assert.equal(data.token.payload.info.total_token_usage.total_tokens, 2020);
});

test('single-header fork avoids parent history, subagent adds spend but no chat', async t => {
  const { dir, put } = fixture(t);
  put(A, header(A) + message(1) + token(1000, 2));
  put(B, header(B, { forked_from_id: A }, 5) + message(1) + token(1000, 2) + message(7) + token(1100, 8));
  put('agent', header('agent', { source: { subagent: { thread_spawn: {} } } }) + token(500, 9));
  const overview = createProjectOverview(dir);
  await overview.refresh();
  const day = overviewDay(overview);
  assert.equal(day.tokens, 1600);
  assert.equal(day.sessions, 2);
  assert.equal(day.messages, 2);
});

test('explicit second fork header and re-stamped baseline do not recharge parent spend', async t => {
  const { put } = fixture(t);
  const parent = header(A) + message(1) + token(1000, 2);
  const child = header(B, { forked_from_id: A }, 5);
  const file = put(B, parent + child + message(6) + token(1100, 7));
  const data = await summarizeRollout(file.name);
  assert.equal(data.session, B);
  assert.equal(firstDay(data).tokens, 100);
  assert.equal(firstDay(data).messages, 1);
  file.write(child + token(1000, 6) + token(1100, 7));
  assert.equal(firstDay(await summarizeRollout(file.name)).tokens, 100);
});

test('busy file or short read does not cancel overview; keep old counters and retry in 5 seconds', async t => {
  const { put, dir, advance } = fixture(t);
  t.mock.method(console, 'warn', () => {});
  const f = put(A, header(A) + token(20));
  put(B, header(B) + token(80));
  const overview = createProjectOverview(dir);
  f.fail = true;
  await overview.refresh();
  assert.equal(overviewDay(overview).tokens, 80);
  f.fail = false;
  advance(5000);
  await overview.refresh();
  assert.equal(overviewDay(overview).tokens, 100);
  f.append(token(40));
  f.truncate = true;
  advance(60000);
  await overview.refresh();
  assert.equal(overviewDay(overview).tokens, 100);
  f.truncate = false;
  advance(5000);
  await overview.refresh();
  assert.equal(overviewDay(overview).tokens, 120);
});

test('shared single-flight index includes archive, prefers newest verified duplicate and cools misses', async t => {
  const { put, dir, archive, metrics, advance } = fixture(t);
  put(A, header(A) + token(17));
  put(A, header(A) + token(23), '02');
  put(A, header(B) + token(99), '03');
  put(B, header(B) + token(42), '01', archive);
  const read = createWindowReader(dir, createRolloutCache());
  const [a, b] = await Promise.all([read(A), read(B)]);
  assert.equal(a.contextTokens, 23);
  assert.equal(b.contextTokens, 42);
  assert.equal(metrics.lists, 2);
  const c = B.slice(0, -1) + '3';
  assert.equal((await read(c)).available, false);
  put(c, header(c) + token(70));
  advance(1000);
  assert.equal((await read(c)).contextTokens, 70);
  assert.equal(metrics.lists, 4);
});

test('quota-only and usage-only events are independent; swap slots, ignore ancillary buckets and expire as a pair', t => {
  const { advance } = fixture(t);
  const reset = start / 1000 + 70;
  const input = token(11, 1, quota(20)) + token(null, 2, { primary: slot(42, 10080), secondary: slot(65, 300, reset) })
    + token(30, 3) + token(null, 4, { ...quota(92), limit_id: 'codex_bengalfox' });
  const tel = parseRolloutTelemetryText(input);
  assert.equal(tel.contextTokens, 30);
  assert.equal(tel.timestamp, iso(3));
  assert.equal(tel.quotaTimestamp, iso(2));
  assert.equal(tel.primaryUsedPct, 65);
  assert.equal(tel.primaryResetsAt, reset);
  assert.equal(tel.secondaryUsedPct, 42);
  advance(10000);
  const after = parseRolloutTelemetryText(input);
  assert.equal(after.primaryUsedPct, null);
  assert.equal(after.primaryResetsAt, null);
  assert.equal(after.secondaryUsedPct, 42);
  advance(7 * 86400000);
  assert.equal(parseRolloutTelemetryText(input).quotaTimestamp, null);
});

test('no reset: simulated 2026-12-01 clock accepts recent 5h but not stale or unknown windows', t => {
  const { advance } = fixture(t);
  const input = token(null, 0, { primary: slot(23, 300, 0), secondary: slot(12, 600) });
  const tel = parseRolloutTelemetryText(input);
  assert.equal(tel.available, false);
  assert.equal(tel.primaryUsedPct, 23);
  assert.equal(tel.secondaryUsedPct, null);
  assert.equal(tel.primaryResetsAt, null);
  advance(300 * 60000);
  assert.equal(parseRolloutTelemetryText(input).primaryUsedPct, null);
});

test('home and older threads share only quota, never another model, token or activity; expire cache dynamically', async t => {
  const { put, dir, advance } = fixture(t);
  put(A, header(A) + token(18, 0, quota(19)));
  const f = put(B, header(B) + row('turn_context', { model: 'other' }) + token(42, 2, quota(44)) + row('event_msg', { type: 'task_started' }));
  const overview = createProjectOverview(dir);
  const read = createWindowReader(dir, overview.cache);
  await overview.refresh();
  const home = await read(null);
  assert.equal(home.primaryUsedPct, 44);
  assert.equal(home.quotaTimestamp, iso(2));
  assert.equal(home.available, false);
  assert.equal(home.modelName, null);
  assert.equal(home.contextTokens, 0);
  assert.equal(home.streaming, false);
  const old = await read(A);
  assert.equal(old.contextTokens, 18);
  assert.equal(old.primaryUsedPct, 44);
  assert.equal(old.modelName, null);
  f.append(token(null, 3, quota(65)) + token(43, 4));
  const latest = await read(B);
  assert.equal(latest.primaryUsedPct, 65);
  assert.equal(latest.contextTokens, 43);
  assert.equal((await read(null)).quotaTimestamp, iso(3));
  advance(301 * 60000);
  assert.equal((await read(null)).quotaTimestamp, null);
});

test('plan conflicts and unverified thread ids never get shared quota; never combine slots across snapshots', async t => {
  const { dir, put } = fixture(t);
  put(A, header(A) + token(1, 1, { ...quota(25), plan_type: 'plus' }));
  put(B, header(B) + token(2, 2, { secondary: slot(88, 10080), plan_type: 'pro' }));
  const overview = createProjectOverview(dir);
  await overview.refresh();
  const read = createWindowReader(dir, overview.cache);
  assert.equal((await read(null)).quotaTimestamp, null);
  assert.equal((await read(A)).secondaryUsedPct, null);
  assert.equal((await read(B)).primaryUsedPct, null);
  const latest = parseRolloutTelemetryText(token(3, 2, quota(70)) + token(null, 3, { secondary: slot(61, 10080) }));
  assert.equal(latest.primaryUsedPct, null);
  assert.equal(latest.secondaryUsedPct, 61);
  overview.cache.prune(new Set());
  assert.equal((await read(A)).primaryUsedPct, 25);
  assert.equal((await read('remote:' + B)).quotaTimestamp, null);
  assert.equal((await read(A.slice(0, -1) + '4')).quotaTimestamp, null);
});

test('known account conflicts fail closed on home; selected accounts keep separate snapshots', async t => {
  const { put, dir } = fixture(t);
  put(A, header(A, { account_id: 'one' }) + token(1, 1, quota(25)));
  put(B, header(B, { account_id: 'two' }) + token(2, 2, quota(88)));
  const overview = createProjectOverview(dir);
  await overview.refresh();
  const read = createWindowReader(dir, overview.cache);
  assert.equal((await read(null)).quotaTimestamp, null);
  assert.equal((await read(A)).primaryUsedPct, 25);
  assert.equal((await read(B)).primaryUsedPct, 88);
});
