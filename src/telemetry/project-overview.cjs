/* Modified 2026-12-29 for Astra R15 from WSdzy/codex-prism @ 602c653; GPL-3.0-only. See NOTICE. */
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');
const { getCodexSessionsDir, observeTelemetry, latestQuota, foreignThread } = require('./codex-rollout-reader.cjs');
const { seedFork, UUID, inheritedSample, forkTime } = require('./usage-samples.cjs');
const { buildHistory, createArchiveIndex } = require('./usage-history.cjs');
const turns = flags => flags.mission === false && flags.capsule === false ? null : require('./rollout-mission.cjs');

const REFRESH_MS = 60_000;
const RETRY_MS = 5_000;

function localDay(value) {
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return '';
  return [date.getFullYear(), date.getMonth() + 1, date.getDate()]
    .map((part) => String(part).padStart(2, '0')).join('-');
}

function projectOf(cwd) {
  if (typeof cwd !== 'string' || !cwd.trim()) return { id: 'unassigned', label: '' };
  const normalized = cwd.replace(/\\/g, '/').replace(/\/+$/, '');
  const key = process.platform === 'win32' ? normalized.toLowerCase() : normalized;
  return {
    id: createHash('sha256').update(key).digest('hex').slice(0, 16),
    label: path.posix.basename(normalized) || normalized,
  };
}

function counters() {
  return { sessions: 0, messages: 0, tokens: 0, input: 0, output: 0, cached: 0, models: Object.create(null) };
}

function addModelUsage(models, model, { tokens, input, output, cached }) {
  const usage = models[model] ||= { tokens: 0, input: 0, output: 0, cached: 0 };
  usage.tokens += tokens;
  usage.input += input;
  usage.output += output;
  usage.cached += cached;
}

const count = value => Number.isSafeInteger(value) && value >= 0 ? value : null;

function emptyState() {
  return { session: null, project: projectOf(null), days: new Map(), model: '', previous: null,
    began: false, token: null, activity: null, quota: null, subagent: false, forked: false, size: 0 };
}

function copyState(state, tracker) {
  if (!state) return emptyState();
  const next = structuredClone(state);
  tracker?.copyMission(state, next);
  for (const stats of next.days.values()) Object.setPrototypeOf(stats.models, null);
  return next;
}

function consume(state, row) {
  const { type, payload, timestamp } = row || {};
  if (!payload || typeof payload !== 'object') return;
  if (type === 'session_meta') {
    // A second session header ends the copied parent history. Keep its last
    // cumulative reading as a baseline only when the parent link is explicit.
    const key = id => typeof id==='string' && UUID.test(id) ? id.toLowerCase() : id;
    const same = typeof payload.id==='string' && key(state.session)===key(payload.id);
    if (!same && (state.session || state.began || state.token || state.activity || state.quota)) {
      const base = key(payload.forked_from_id) === key(state.session) ? state.previous : null;
      Object.assign(state, emptyState(), { previous: base, account: undefined });
    }
    state.session = key(payload.id) || state.session;
    state.project = projectOf(payload.cwd);
    state.subagent = Boolean(payload.source?.subagent || payload.source === 'subagent');
    if (!same) {
      state.forked = Boolean(payload.forked_from_id);
      state.forkAt = forkTime(payload.timestamp, timestamp);
    }
    observeTelemetry(state, row);
    return;
  }
  if (!['turn_context', 'event_msg', 'response_item'].includes(type) || foreignThread(state, payload)) return;
  const isMessage = type === 'response_item' && payload.type === 'message'
    && (payload.role === 'user' || payload.role === 'assistant');
  const totals = type === 'event_msg' && payload.type === 'token_count' ? payload.info?.total_token_usage : null;
  const current = count(totals?.total_tokens) !== null ? [
    totals.total_tokens, count(totals.input_tokens), count(totals.output_tokens), count(totals.cached_input_tokens),
  ] : null;
  // Single-header forks can replay records predating the new session. Advance
  // their baseline without charging the child or publishing inherited usage.
  const inherited = state.forked && inheritedSample(timestamp, state.forkAt);
  // Repeated totals may omit the breakdown. Carry each known baseline across
  // sparse readings, not across resets or a growing pre-fork parent counter.
  const previous = state.previous;
  const next = current && previous && (current[0] === previous[0] || (!inherited && current[0] > previous[0]))
    ? current.map((value,i)=>value ?? previous[i]) : current;
  if (inherited) {
    if (current && !state.began) state.previous = next;
    seedFork(state, totals);
    return;
  }
  observeTelemetry(state, row);
  // Retain already observed spend. A fork's next cumulative reading after
  // rollback is a new baseline, not another charge for parent history.
  if (state.forked && type==='event_msg' && payload.type==='thread_rolled_back') state.previous=null;
  if ((!isMessage && !current) || !timestamp) return;
  const day = localDay(timestamp);
  if (!day) return;
  if (state.archive && !state.days.has(day) && state.days.size >= 2048) throw new Error('Oversized session record');
  const stats = state.days.get(day) || counters();
  state.days.set(day, stats);
  if (!state.began) {
    if (!state.subagent) stats.sessions = 1;
    state.began = true;
  }
  if (isMessage) stats.messages++;
  if (!current) return;
  const base = previous;
  state.previous = next;
  // A rollback/replay is not fresh spend. Restart deltas from the lower value.
  if (base && current[0] <= base[0]) return;
  // A task marker alone cannot tell us how much of a fork's total is inherited.
  if (!base && state.forked) return;
  const [tokens, input, output, cacheDelta] = current.map((value, i) =>
    value == null || (base && base[i] == null) ? 0 : Math.max(0, value - (base?.[i] ?? 0)));
  const cached = cacheDelta <= input ? cacheDelta : 0;
  stats.tokens += tokens;
  stats.input += input;
  stats.output += output;
  stats.cached += cached;
  if (state.archive && !Object.hasOwn(stats.models, state.model) && ++state.archive.models > 4096) {
    throw new Error('Oversized session record');
  }
  if (tokens > 0) addModelUsage(stats.models, state.model, { tokens, input, output, cached });
}

function consumeLine(state, bytes, tracker, flags) {
  // Do not depend on key order or a bounded prefix. Discard irrelevant large records.
  const line = bytes.toString('utf8');
  if (!/"(?:session_meta|turn_context|token_count|token_usage_record|context_compacted|compacted|thread\/compacted|stream_error|message|user_message|task_started|task_complete|turn_aborted|model_reroute|thread_rolled_back|error|update_plan|plan_update|turn\/(?:started|completed|plan\/updated)|thread\/goal\/(?:updated|cleared)|item\/completed|collab_agent_spawn_end|collab_waiting_end|collab_agent_interaction_end|collab_close_end|collab_resume_end|spawn_agent|send_input|wait_agent|close_agent|resume_agent)"/.test(line)
      && !(tracker?.awaitingPlan(state) && (line.includes('"function_call_output"') || line.includes('"function_call"')))) return;
  let row;
  try { row = JSON.parse(line); } catch {
    // A damaged receipt cannot be matched safely to a later call with a reused ID.
    if (line.includes('"function_call_output"')) tracker?.discardPending(state, bytes);
    return;
  }
  tracker?.observeMission(state, row, bytes, flags);
  consume(state, row);
}

// Byte offsets (not JS string lengths) allow exact restart even inside UTF-8.
// Never persist the trailing text; only the state at the last LF is resumable.
async function scan(fd, file, prior, size, flags = {}) {
  const tracker = turns(flags);
  const state = copyState(prior, tracker);
  const start = state.size;
  let offset = start, fragments = [], block;
  while (offset < size) {
    // Local to this scan: decoded rows and source digests retain no byte views.
    block ??= Buffer.allocUnsafe(Math.min(size - offset, 128 * 1024));
    const { bytesRead } = await fd.read(block, 0, Math.min(block.length, size - offset), offset);
    if (!bytesRead) throw new Error('Rollout changed during read');
    const chunk = block.subarray(0, bytesRead);
    let pos = 0, end;
    while ((end = chunk.indexOf(10, pos)) !== -1) {
      const part = chunk.subarray(pos, end);
      if (fragments.length) {
        fragments.push(part);
        consumeLine(state, Buffer.concat(fragments), tracker, flags);
        fragments = [];
      } else consumeLine(state, part, tracker, flags);
      pos = end + 1;
      state.size = offset + pos;
    }
    offset += bytesRead;
    if (pos < bytesRead) {
      // Detach short suffixes before reusing the block. For long lines keep
      // ownership of the whole block instead of copying each fragment twice.
      const suffix = chunk.subarray(pos);
      if (offset < size && suffix.length < block.length / 2) fragments.push(Buffer.from(suffix));
      else { fragments.push(suffix); block = null; }
    }
  }
  // A static export may end with valid JSON and no newline. Expose that row
  // provisionally, but never count it twice if the writer later appends LF.
  let data = state;
  if (fragments.length) {
    data = copyState(state, tracker);
    consumeLine(data, Buffer.concat(fragments), tracker, flags);
    data.size = size;
  }
  data.session ||= file;
  return { data, checkpoint: state, bytesScanned: size - start, complete: state.size === size };
}

async function summarizeRollout(file, prior, size) {
  const fd = await fs.promises.open(file, 'r');
  try {
    size ??= (await fd.stat()).size;
    return (await scan(fd, file, prior?.size <= size ? prior : null, size)).data;
  } finally { await fd.close(); }
}

async function listRollouts(dir, includeCompressed = false) {
  try {
    const entries = await fs.promises.readdir(dir, { recursive: true, withFileTypes: true });
    const pattern = includeCompressed ? /^rollout-.*\.jsonl(?:\.zst)?$/i : /^rollout-.*\.jsonl$/i;
    return entries.filter((entry) => entry.isFile() && pattern.test(entry.name))
      .map((entry) => path.join(entry.parentPath, entry.name));
  } catch (error) {
    if (error.code === 'ENOENT') return [];
    throw error;
  }
}

async function listSessionRollouts(dir, includeCompressed = false) {
  const roots = [dir, path.join(path.dirname(dir), 'archived_sessions')];
  return (await Promise.all(roots.map(root => listRollouts(root, includeCompressed)))).flat();
}

// Bounded decoder shared by the selected thread and background index. No
// temporary files; yield even if a stream can synchronously supply every block.
async function scanCompressed(fd, stat, signal, flags) {
  const tracker = turns(flags);
  const zlib = require('node:zlib');
  const { pipeline } = require('node:stream/promises');
  if (!stat.isFile() || !stat.size || stat.size > 32 * 1024 ** 2 || !zlib.createZstdDecompress) return null;
  const state = emptyState();
  state.archive = { models: 0 };
  let fragments = [], bytes = 0, nextYield = 256 * 1024;
  await pipeline(fd.createReadStream({ autoClose: false, start: 0, end: stat.size - 1 }),
    zlib.createZstdDecompress({ params: { [zlib.constants.ZSTD_d_windowLogMax]: 25 } }),
    async function consumeBlocks(blocks) {
      for await (const block of blocks) {
        bytes += block.length;
        if (bytes > 128 * 1024 ** 2) throw new Error('Compressed session too large');
        let start = 0, end;
        while ((end = block.indexOf(10, start)) !== -1) {
          if (bytes - block.length + end - state.size > 8 * 1024 ** 2) throw new Error('Oversized session record');
          const part = block.subarray(start, end);
          consumeLine(state, fragments.length ? Buffer.concat([...fragments, part]) : part, tracker, flags);
          fragments = [];
          start = end + 1;
          state.size = bytes - block.length + start;
        }
        if (bytes - state.size > 8 * 1024 ** 2) throw new Error('Oversized session record');
        if (start < block.length) fragments.push(block.subarray(start));
        if (bytes >= nextYield) {
          await new Promise(resolve => setImmediate(resolve));
          nextYield = bytes + 256 * 1024;
        }
      }
    }, { signal });
  if (fragments.length) consumeLine(state, Buffer.concat(fragments), tracker, flags);
  state.size = bytes;
  return state;
}

function createCompressedReader(flags = {}) {
  const recent = new Map(), pending = new Map(), queue = [];
  const matches = (entry, s) => s.isFile() && sameFile(entry, s) && entry.size === s.size && entry.mtime === s.mtimeMs && entry.ctime === s.ctimeMs;
  let active = 0, sequence = 0;
  async function load(job) {
    const { file, controller: { signal } } = job;
    const stat = await fs.promises.stat(file);
    const cached = recent.get(file);
    if (matches(cached, stat) && (cached.result || cached.retryAt > Date.now())) return cached.result;
    recent.delete(file);
    if (signal.aborted || !stat.isFile() || !stat.size || stat.size > 32 * 1024 ** 2) return null;
    const entry = { size: stat.size, ino: stat.ino, dev: stat.dev, birth: stat.birthtimeMs, mtime: stat.mtimeMs, ctime: stat.ctimeMs };
    const fd = await fs.promises.open(file, 'r');
    try {
      const opened = await fd.stat();
      if (signal.aborted || !matches(entry, opened)) return null;
      let data;
      try { data = await scanCompressed(fd, opened, signal, flags); }
      catch (error) {
        // Back off only on malformed or oversized input, not transient I/O.
        if (!/^Z(STD)?_/.test(error.code || '') && !['Compressed session too large','Oversized session record'].includes(error.message)) throw error;
      }
      if (signal.aborted || !matches(entry, await fd.stat()) || !matches(entry, await fs.promises.stat(file))) return null;
      entry.result = data ? { data, mtime: stat.mtimeMs } : null;
      entry.retryAt = Date.now() + RETRY_MS;
      entry.used = job.used;
      recent.set(file, entry);
      if (recent.size > 4) {
        // Parallel decoders can finish out of order. Evict by last request,
        // not by completion time. Keep a fresh invalid marker for the index.
        let victim, oldest = Infinity;
        for (const [key, candidate] of recent) {
          if (candidate === entry && !entry.result) continue;
          if (candidate.used < oldest) { victim = key; oldest = candidate.used; }
        }
        recent.delete(victim);
      }
      return entry.result;
    } finally { await fd.close(); }
  }
  function pump() {
    while (active < 2 && queue.length) {
      const job = queue.shift();
      if (job.controller.signal.aborted) { job.finish(null); continue; }
      active++;
      load(job).catch(() => null).then(result => {
        active--;
        if (pending.get(job.file) === job) pending.delete(job.file);
        job.finish(result);
        pump();
      });
    }
  }
  function readCompressed(file, signal) {
    if (signal?.aborted) return Promise.resolve(null);
    let job = pending.get(file);
    if (!job) {
      if (queue.length >= 32) return Promise.resolve(null);
      job = { file, controller: new AbortController(), users: 0 };
      job.promise = new Promise(resolve => { job.finish = resolve; });
      pending.set(file, job);
      queue.push(job);
    }
    job.used = ++sequence;
    const cached = recent.get(file);
    if (cached) cached.used = job.used;
    job.users++;
    pump();
    if (!signal) return job.promise;
    return new Promise(resolve => {
      const cancel = () => {
        if (!--job.users && pending.get(file) === job) {
          pending.delete(file);
          job.controller.abort();
          const pos = queue.indexOf(job);
          if (pos !== -1) { queue.splice(pos, 1); job.finish(null); }
        }
        resolve(null);
      };
      signal.addEventListener('abort', cancel, { once: true });
      job.promise.then(value => { signal.removeEventListener('abort', cancel); resolve(value); });
    });
  }
  readCompressed.invalid = (file, stat) => {
    const cached = recent.get(file);
    return matches(cached, stat) && cached.result === null;
  };
  return readCompressed;
}

// The checkpoint and the new file share their head and often part of their
// tails. Take one pre-scan sample of that union, never of the gap in between.
// The post-scan sample is independent. No bytes survive in the cache.
async function fingerprints(fd, size, priorSize) {
  async function sample(start, end) {
    const length = end - start;
    const bytes = Buffer.allocUnsafe(length);
    if (length && (await fd.read(bytes, 0, length, start)).bytesRead !== length) {
      throw new Error('Rollout changed during read');
    }
    return bytes;
  }
  const head = await sample(0, size <= 4096 + 512 ? size : 4096);
  const hash = createHash('sha256').update(head);
  let previous;
  if (size === head.length) {
    if (priorSize != null) previous = createHash('sha256').update(head.subarray(0, priorSize)).digest('hex');
  } else {
    const tailStart = size - 512;
    const priorStart = Math.max(4096, (priorSize ?? 0) - 512);
    const joined = priorSize >= tailStart;
    const tail = await sample(joined ? priorStart : tailStart, size);
    if (priorSize != null) {
      const old = priorSize < 4096 ? createHash('sha256').update(head.subarray(0, priorSize)) : hash.copy();
      if (priorSize > 4096) old.update(joined ? tail.subarray(0, priorSize - priorStart) : await sample(priorStart, priorSize));
      previous = old.digest('hex');
    }
    hash.update(tail.subarray(-512));
  }
  return { signature: hash.digest('hex'), previous };
}

function sameFile(entry, stat) {
  return entry && entry.ino === stat.ino && entry.dev === stat.dev && entry.birth === stat.birthtimeMs;
}

function createRolloutCache(flags = {}) {
  const tracker = turns(flags);
  const entries = new Map();
  const pending = new Map();
  async function update(file) {
    const cached = entries.get(file);
    const initial = await fs.promises.stat(file);
    if (sameFile(cached, initial) && cached.mtime === initial.mtimeMs && cached.ctime === initial.ctimeMs
      && cached.size === initial.size) return cached;
    const fd = await fs.promises.open(file, 'r');
    try {
      const stat = await fd.stat();
      const growing = sameFile(cached, stat) && stat.size > cached.size;
      const { signature, previous } = await fingerprints(fd, stat.size, growing ? cached.checkpoint.size : undefined);
      const append = growing && cached.signature === previous && (!tracker || await tracker.missionMatches(fd, cached.checkpoint));
      const result = await scan(fd, file, append ? cached.checkpoint : null, stat.size, flags);
      const after = await fd.stat();
      if (after.size < stat.size || (after.size === stat.size && after.mtimeMs !== stat.mtimeMs)
        || signature !== (await fingerprints(fd, stat.size)).signature) throw new Error('Rollout changed during read');
      const entry = { mtime: stat.mtimeMs, ctime: stat.ctimeMs, size: stat.size, dev: stat.dev,
        ino: stat.ino, birth: stat.birthtimeMs, ...result,
        signature: result.complete ? signature : (await fingerprints(fd, result.checkpoint.size)).signature };
      entries.set(file, entry);
      return entry;
    } finally { await fd.close(); }
  }
  return {
    read(file) {
      if (!pending.has(file)) pending.set(file, update(file).finally(() => pending.delete(file)));
      return pending.get(file);
    },
    peek: file => entries.get(file),
    quotaFor: data => latestQuota(entries.values(), data),
    prune(paths) { for (const file of entries.keys()) if (!paths.has(file)) entries.delete(file); },
  };
}

// Block lower tiers by file identity *before* opening. An empty or busy live
// file does not mean it is safe to resurrect an archived copy of that thread.
function candidates(paths, dir) {
  const groups = new Map();
  const rank = new Map();
  for (const file of paths) {
    const stem = path.basename(file).replace(/\.jsonl(?:\.zst)?$/i, '').toLowerCase();
    const id = stem.slice(-36);
    const key = UUID.test(id) ? id : stem;
    const tier = (path.relative(dir, file).startsWith('..' + path.sep) ? 2 : 0) + Number(/\.zst$/i.test(file));
    if (!groups.has(key) || tier < rank.get(key)) {
      groups.set(key, []);
      rank.set(key, tier);
    }
    if (tier === rank.get(key)) groups.get(key).push({ file, tier, id: UUID.test(id) ? id : null });
  }
  return [...groups.values()].flat();
}

function createProjectOverview(sessionsDir = getCodexSessionsDir(), flags = {}) {
  const cache = createRolloutCache(flags);
  cache.readCompressed = createCompressedReader(flags);
  const index = createArchiveIndex(cache.readCompressed);
  let snapshot = null, history = null, nextRefresh = 0, pending;
  // Windows may keep mtime unchanged while Codex holds a rollout open.
  // Coalesce hints until the next verified window tick, not a full history scan.
  let watcher, draining, nextProbe = 0;
  const dirty = new Set(), recent = new Set();
  function remember(file) {
    recent.delete(file);
    recent.add(file);
    if (recent.size > 8) recent.delete(recent.values().next().value);
  }
  function stopWatching() {
    watcher?.close();
    watcher = null;
    dirty.clear();
  }
  function watchQuota() {
    if (watcher) return;
    try {
      watcher = fs.watch(sessionsDir, {recursive:true, persistent:false}, (_, name) => {
        if (!name || !/^rollout-.*\.jsonl$/i.test(path.basename(name))) return;
        const file = path.join(sessionsDir, name);
        if (!path.relative(sessionsDir, file).startsWith('..')) { dirty.add(file); remember(file); }
      });
      watcher.on('error', stopWatching);
    } catch { /* The periodic index remains available without change notifications. */ }
  }
  async function drain() {
    const batch = [...dirty];
    dirty.clear();
    for (const file of batch) {
      try {
        const stat = await fs.promises.lstat(file);
        if (!stat.isFile()) continue;
        const entry = cache.peek(file);
        if (entry && entry.size === stat.size && entry.ctime === stat.ctimeMs && entry.mtime === stat.mtimeMs) continue;
        await cache.read(file);
      } catch { /* Rename, deletion or concurrent write: periodic scan reconciles. */ }
    }
  }
  async function collect() {
    let retry = true;
    try {
      const paths = candidates(await listSessionRollouts(sessionsDir, true), sessionsDir);
      cache.prune(new Set(paths.filter(p => !(p.tier % 2)).map(p => p.file)));
      const sessions = new Map(), archives = new Map();
      let failed = 0, partial = false;
      function accept({ tier, id }, entry) {
        const session = entry.data.session;
        if (typeof session !== 'string' || !session || (id && session.toLowerCase() !== id)) return false;
        const key = UUID.test(session) ? session.toLowerCase() : session;
        const old = sessions.get(key);
        if (!old || tier < old.tier || (tier === old.tier && entry.mtime > old.mtime)) {
          sessions.set(key, { tier, mtime: entry.mtime, data: entry.data });
        }
        return true;
      }
      for (const candidate of paths) {
        const { file, tier } = candidate;
        if (tier % 2) { archives.set(file, candidate); continue; }
        let entry;
        try { entry = await cache.read(file); }
        catch {
          failed++;
          entry = cache.peek(file);
          if (!entry) continue;
        }
        if (!accept(candidate, entry)) partial = true;
      }
      if (flags.watchQuota) {
        const live = paths.filter(p => p.tier === 0 && cache.peek(p.file));
        live.sort((a,b) => cache.peek(a.file).ctime - cache.peek(b.file).ctime);
        recent.clear();
        for (const {file} of live.slice(-8)) remember(file);
      }
      const status = await index([...archives.keys()], (file, entry) => accept(archives.get(file), entry));
      if (failed) console.warn(`Project overview: ${failed} rollout(s) temporarily unreadable; retrying in 5s`);
      const projects = new Map();
      for (const { data } of sessions.values()) {
        if (!data.days.size) continue;
        const { id, label } = data.project;
        const project = projects.get(id) || { id, label, days: Object.create(null) };
        projects.set(id, project);
        for (const [day, stats] of data.days) {
          const total = project.days[day] ||= counters();
          for (const name of ['sessions', 'messages', 'tokens', 'input', 'output', 'cached']) total[name] += stats[name];
          for (const [model, usage] of Object.entries(stats.models)) addModelUsage(total.models, model, usage);
        }
      }
      const next = [...projects.values()].sort((a, b) => a.label.localeCompare(b.label));
      if (flags.usage !== false) history = buildHistory(next, partial || status.incomplete || failed > 0);
      snapshot = next;
      retry = failed > 0 || status.retry;
    } finally {
      nextRefresh = Date.now() + (retry ? RETRY_MS : REFRESH_MS);
    }
  }
  async function refresh() {
    // Windows can also defer directory notifications until the writer closes.
    if (recent.size && Date.now() >= nextProbe) {
      nextProbe = Date.now() + 2000;
      for (const file of recent) dirty.add(file);
    }
    if (dirty.size && !draining) draining = drain().finally(() => { draining = null; });
    if (pending) return pending;
    if (Date.now() < nextRefresh) return draining;
    if (flags.watchQuota) watchQuota();
    pending = collect().finally(() => { pending = null; });
    return pending;
  }
  return { refresh, cache, stopWatching, getSnapshot: () => snapshot, getHistory: () => history };
}

module.exports = { createProjectOverview, summarizeRollout, createRolloutCache, createCompressedReader, listRollouts, listSessionRollouts };
