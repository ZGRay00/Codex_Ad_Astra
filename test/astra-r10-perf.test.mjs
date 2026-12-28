import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import fixture from './astra-r10-perf-bench.cjs';
const { isolate, withFile, row, event, header, pad, plan, evidence, A } = fixture;
isolate();
const { createRolloutCache, createCompressedReader } = await import('../src/telemetry/project-overview.cjs');
const { missionFor } = await import('../src/telemetry/rollout-mission.cjs');
const B = A.slice(0, -1) + '2';
const block = 128 * 1024;
const lineOf = n => n ? 'x'.repeat(n - 1) + '\n' : '';
function r9Fingerprint(bytes) {
  const head = Math.min(4096, bytes.length), tail = Math.min(512, bytes.length - head);
  return createHash('sha256').update(bytes.subarray(0, head)).update(bytes.subarray(bytes.length - tail)).digest('hex');
}

test('R10 parallel zstd LRU follows request order, including a later single-flight subscriber', async () => {
  for (const retouch of [false, true]) {
    const { metrics } = await fixture.invertedArchives(createCompressedReader, retouch);
    assert.equal(metrics.streams, 5);
  }
});

test('R10 samples exactly the R9 fingerprint at head, overlap and disjoint-tail boundaries', async () => {
  await withFile('', async f => {
    for (const n of [0, 1, 4095, 4096, 4097, 4607, 4608, 4609, 8200]) {
      for (const added of [1, 2, 511, 512, 513, 9999]) {
        const cache = createRolloutCache();
        f.set(lineOf(n));
        const start = await cache.read(f.file);
        assert.equal(start.signature, r9Fingerprint(f.bytes));
        f.append(lineOf(added));
        const next = await cache.read(f.file);
        assert.equal(next.bytesScanned, added);
        assert.equal(next.signature, r9Fingerprint(f.bytes));
        if (n > 4096) {
          // Change the first byte of the old tail, now outside the new tail.
          f.bytes[Math.max(4096, f.bytes.length - 512)] ^= 1;
          f.append(lineOf(added));
          assert.equal((await cache.read(f.file)).bytesScanned, f.bytes.length);
        }
      }
    }
  });
});

test('R10 a partial tail is not a resumable sample; no LF means an empty checkpoint', async () => {
  for (const n of [0, 4000, 4096, 4100, 4608, 12000]) {
    await withFile(lineOf(n) + 'y'.repeat(2000), async f => {
      const cache = createRolloutCache();
      const start = await cache.read(f.file);
      assert.equal(start.complete, false);
      assert.equal(start.signature, r9Fingerprint(f.bytes.subarray(0, n)));
      f.append('\n' + header);
      const done = await cache.read(f.file);
      assert.equal(done.bytesScanned, f.bytes.length - n);
      assert.equal(done.data.session, A);
      assert.equal(done.signature, r9Fingerprint(f.bytes));
    });
  }
});

test('R10 adjacent evidence shares one read; body mutations and every shared LF invalidate it', async () => {
  const prefix = header + pad;
  await withFile(prefix + evidence + pad, async f => {
    const cache = createRolloutCache();
    await cache.read(f.file); f.reset();
    f.append('{}\n');
    const [a, b] = await Promise.all([cache.read(f.file), cache.read(f.file)]);
    assert.equal(a, b);
    assert.equal(a.bytesScanned, 3);
    assert.equal(f.metrics.calls, 6); // two pre + one group + delta + two post
    assert.equal(f.metrics.bytes, 2 * 4608 + 3 + evidence.length + 1 + 3);
    const mission = missionFor(a.data, A);
    assert.equal(mission.agents.length, 16);
    assert.equal(missionFor(a.data, B), null);
    mission.plan[0].step = 'wrong';
    assert.equal(missionFor(a.data, A).plan[0].step, 'private');
    assert.doesNotMatch(JSON.stringify(a), /private/);
    const before = { ...f.metrics };
    assert.equal(await cache.read(f.file), a);
    assert.deepEqual(f.metrics, before);
    const original = Buffer.from(f.bytes);
    const indices = [prefix.length - 1, original.indexOf('private'), original.lastIndexOf('running')];
    for (let i = 0; i < evidence.length; i++) if (evidence[i] === '\n') indices.push(prefix.length + i);
    for (const index of indices) {
      const fresh = createRolloutCache();
      f.set(original); await fresh.read(f.file);
      f.bytes[index] ^= 1; f.append('\n');
      assert.equal((await fresh.read(f.file)).bytesScanned, f.bytes.length, `mutation at ${index}`);
    }
  });
});

test('R10 never reads sparse gaps; a short group read falls back to full verification', async () => {
  const start = event('task_started');
  const prefix = header + pad;
  await withFile(prefix + start + pad.repeat(31) + plan + pad, async f => {
    const cache = createRolloutCache();
    await cache.read(f.file); f.reset(); f.append('\n');
    assert.equal((await cache.read(f.file)).bytesScanned, 1);
    assert.equal(f.metrics.calls, 7);
    assert.equal(f.metrics.bytes, 2 * 4608 + 2 + start.length + plan.length + 2);
    let shortened = false;
    f.beforeRead = (pos, length) => {
      if (pos === prefix.length - 1) { shortened = true; return length - 1; }
    };
    f.append('\n');
    assert.equal((await cache.read(f.file)).bytesScanned, f.bytes.length);
    assert.equal(shortened, true);
  });
});

test('R10 bounded oversized evidence retains its body, both delimiters and reset semantics', async () => {
  for (const size of [block - 2, block - 1, block, block + 1, 2 * block - 1, 2 * block + 5]) {
    const prefix = header + pad + event('task_started') + plan;
    const long = event('plan_update', { plan: [{ step: 'new', status: 'pending' }], padding: '' });
    const record = long.replace('"padding":""', `"padding":"${'a'.repeat(size - long.length + 1)}"`);
    assert.equal(record.length, size + 1);
    await withFile(prefix + record + pad, async f => {
      const cache = createRolloutCache();
      await cache.read(f.file); f.append('\n');
      const next = await cache.read(f.file);
      assert.equal(next.bytesScanned, 1);
      assert.equal(missionFor(next.data, A)?.plan[0].step, size <= block ? 'new' : undefined);
      for (const i of [-1, Math.floor(size / 2), size]) {
        f.bytes[prefix.length + i] ^= 1; f.append('\n');
        assert.equal((await cache.read(f.file)).bytesScanned, f.bytes.length);
        f.bytes[prefix.length + i] ^= 1; f.set(f.bytes); await cache.read(f.file);
      }
    });
  }
});

test('R10 reused blocks preserve multibyte suffixes, CRLF, long records and short reads', async () => {
  const step = event('plan_update', { plan: [{ step: '蓝鲸', status: 'pending' }] }).replace('\n', '\r\n');
  const prefix = header + event('task_started');
  const split = lineOf(block - prefix.length - step.indexOf('蓝') - 1);
  const message = row('response_item', { type: 'message', role: 'assistant', content: '蓝'.repeat(block) });
  const body = prefix + split + step + message + pad.repeat(70) + message.trimEnd();
  await withFile(body, async f => {
    for (const short of [false, true]) {
      const cache = createRolloutCache();
      f.set(body); f.reset();
      f.beforeRead = (_, len) => short && len > 10000 ? 9973 : len;
      const entry = await cache.read(f.file);
      assert.equal(entry.complete, false);
      assert.equal(missionFor(entry.data, A).plan[0].step, '蓝鲸');
      assert.equal([...entry.data.days.values()][0].messages, 2);
      assert.equal([...entry.checkpoint.days.values()][0].messages, 1);
      f.append('\n');
      const next = await cache.read(f.file);
      assert.equal(next.bytesScanned, Buffer.byteLength(message));
      assert.equal([...next.data.days.values()][0].messages, 2);
    }
  });
});

test('R10 separate post-scan sample detects a concurrent rewrite and keeps the old entry', async () => {
  for (const index of [0, -1]) await withFile(header + pad, async f => {
    const cache = createRolloutCache(), prior = await cache.read(f.file);
    const oldSize = f.bytes.length;
    f.append('abc\n');
    f.beforeRead = pos => { if (pos === oldSize) f.bytes[index < 0 ? f.bytes.length + index : index] ^= 1; };
    await assert.rejects(cache.read(f.file), /Rollout changed during read/);
    assert.equal(cache.peek(f.file), prior);
  });
});

test('R10 cold scan recycles the read buffer for a repeated short-line workload', async () => {
  const msg = row('response_item', { type: 'message', role: 'user', content: 'z'.repeat(801) });
  await withFile(header + msg.repeat(4096), async f => {
    const entry = await createRolloutCache().read(f.file);
    assert.equal([...entry.data.days.values()][0].messages, 4096);
    assert.equal(f.metrics.readBufferBytes, block + 2 * 4608);
    assert.equal(f.metrics.bytes, f.bytes.length + 2 * 4608);
  });
});
