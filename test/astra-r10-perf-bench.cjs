'use strict';
// Pure synthetic input. No temporary session files or timers. The optional
// comparison loads only the sibling R9 telemetry sources, never a daemon.
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs/promises');
const root = path.resolve(__dirname, '..');
const A = '00000000-0000-4000-8000-000000000001';
const stamp = '2025-01-01T00:00:00.000Z';
const row = (type, payload) => JSON.stringify({ type, timestamp: stamp, payload }) + '\n';
const event = (type, values) => row('event_msg', { type, turn_id: 't', ...values });
const header = row('session_meta', { id: A, cwd: '/synthetic' });
const pad = 'x'.repeat(8191) + '\n';
const plan = event('plan_update', { plan: [{ step: 'private', status: 'in_progress' }] });
const agents = Array.from({ length: 16 }, (_, i) => event('collab_agent_spawn_end', {
  sender_thread_id: A, new_thread_id: A.slice(0, -3) + String(100 + i), call_id: `c${i}`, status: 'running',
})).join('');
const evidence = event('task_started') + plan + agents;
function isolate() {
  const box = path.join(__dirname, '.r10-perf-memory-only');
  for (const name of ['HOME','USERPROFILE','APPDATA','LOCALAPPDATA','CODEX_HOME','DSH_HOME','TMP','TEMP','TMPDIR',
    'XDG_CACHE_HOME','XDG_CONFIG_HOME','XDG_DATA_HOME','XDG_STATE_HOME']) process.env[name] = box;
}
async function withFile(text, fn) {
  const file = path.join(__dirname, '.r10-perf-memory-only', `rollout-test-${A}.jsonl`);
  const { stat, open } = fs;
  let clock = 1, buffers;
  const f = {
    file, bytes: Buffer.from(text),
    set(bytes) { f.bytes = Buffer.from(bytes); clock++; },
    append(s) { f.set(Buffer.concat([f.bytes, Buffer.from(s)])); },
    reset() { buffers = new WeakSet(); f.metrics = { calls: 0, bytes: 0, readBufferBytes: 0 }; },
  };
  f.reset();
  fs.stat = async name => {
    assert.equal(name, file);
    return { size: f.bytes.length, mtimeMs: clock, ctimeMs: clock, dev: 1, ino: 1, birthtimeMs: 1 };
  };
  fs.open = async (name, flags) => {
    assert.equal(name, file); assert.equal(flags, 'r');
    return { stat: () => fs.stat(name), close: async () => {}, async read(buf, offset, len, pos) {
      assert.ok(len > 0 && len <= 128 * 1024);
      f.metrics.calls++;
      if (!buffers.has(buf)) { buffers.add(buf); f.metrics.readBufferBytes += buf.length; }
      const n = f.beforeRead?.(pos, len) ?? len;
      const bytesRead = f.bytes.copy(buf, offset, pos, pos + n);
      f.metrics.bytes += bytesRead;
      return { bytesRead };
    } };
  };
  try { return await fn(f); } finally { fs.open = open; fs.stat = stat; }
}
// Force request 1 to finish after 2, 3, 4 without depending on wall time.
async function invertedArchives(createCompressedReader, retouch = false) {
  const { Readable } = require('node:stream');
  const { zstdCompressSync } = require('node:zlib');
  const data = zstdCompressSync(Buffer.from(header + plan));
  const { stat, open } = fs;
  const names = ['a','b','c','d','e'].map(k => path.join(__dirname, '.r10-perf-memory-only', k + '.jsonl.zst'));
  const metrics = { streams: 0, bytes: 0 }, sessions = [];
  const gate = Promise.withResolvers();
  fs.stat = async name => {
    assert.ok(names.includes(name));
    return { size: data.length, mtimeMs: 1, ctimeMs: 1, dev: 1, ino: 1 + names.indexOf(name), birthtimeMs: 1, isFile: () => true };
  };
  fs.open = async (name, flags) => {
    assert.equal(flags, 'r');
    if (name === names[0]) await gate.promise;
    return { stat: () => fs.stat(name), close: async () => {}, createReadStream() {
      metrics.streams++; metrics.bytes += data.length;
      return Readable.from([data]);
    } };
  };
  try {
    const read = createCompressedReader();
    async function check(promise) {
      const entry = await promise;
      assert.equal(entry.data.session, A);
      sessions.push(entry.data.session);
    }
    const first = read(names[0]);
    for (const key of [1, 2, 3]) await check(read(names[key]));
    if (retouch) assert.equal(read(names[0]), first);
    gate.resolve();
    await check(first);
    for (const key of [4, retouch ? 0 : 1, 2, 3, 4]) await check(read(names[key]));
    return { metrics, sessions };
  } finally { gate.resolve(); fs.open = open; fs.stat = stat; }
}
async function run(dir) {
  const { createRolloutCache, createCompressedReader } = require(path.join(dir, 'src/telemetry/project-overview.cjs'));
  const { missionFor, turnStateFor } = require(path.join(dir, 'src/telemetry/rollout-mission.cjs'));
  const metrics = {}, results = {};
  const line = row('response_item', { type: 'message', role: 'user', content: 'x'.repeat(1011) });
  const count = Math.ceil(16 * 1024 ** 2 / line.length);
  await withFile(header + line.repeat(count), async f => {
    const cache = createRolloutCache(), entry = await cache.read(f.file);
    assert.equal([...entry.data.days.values()][0].messages, count);
    metrics.cold = f.metrics; results.cold = entry;
    f.reset();
    for (let i = 0; i < 64; i++) assert.equal(await cache.read(f.file), entry);
    assert.equal(f.metrics.calls, 0); metrics.idle = f.metrics;
  });
  for (const [key, records] of [['plain', ''], ['agents', evidence]]) {
    await withFile(header + pad + records + pad, async f => {
      const cache = createRolloutCache();
      await cache.read(f.file); f.reset();
      let entry;
      for (let n = 1; n <= 256; n++) {
        const token = event('token_count', { info: { total_token_usage: { total_tokens: n, input_tokens: n } } });
        f.append(token);
        entry = await cache.read(f.file);
        assert.equal(entry.bytesScanned, Buffer.byteLength(token));
        assert.equal([...entry.data.days.values()][0].tokens, n);
      }
      const mission = missionFor(entry.data, A);
      if (records) assert.equal(mission.agents.length, 16);
      metrics[key] = f.metrics;
      results[key] = { entry, mission, turn: turnStateFor(entry.data, A, entry, true) };
    });
  }
  const archives = await invertedArchives(createCompressedReader);
  metrics.archives = archives.metrics; results.archives = archives.sessions;
  return { metrics, results };
}
async function main() {
  isolate();
  const compare = process.argv[2] === '--compare-r9';
  assert.equal(process.argv.length, compare ? 4 : 2, 'Use no arguments or --compare-r9 <trusted-source-root>');
  const before = compare ? await run(path.resolve(process.argv[3])) : null;
  const after = await run(root);
  if (before) assert.deepEqual(after.results, before.results);
  console.log(JSON.stringify({ node: process.version, R9: before?.metrics, R10: after.metrics,
    ...(before && { finalStatesEqual: true }) }, null, 2));
}
if (require.main === module) main().catch(error => { console.error(error); process.exitCode = 1; });
module.exports = { isolate, withFile, invertedArchives, row, event, header, pad, plan, evidence, A };
