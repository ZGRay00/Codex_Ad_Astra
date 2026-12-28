'use strict';

// Keep only counters. No event object, per-turn text, or account identifier is
// needed in the window payload. An unknown counter is different from zero.
const UUID = /^[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}$/i;
const integer = n => Number.isSafeInteger(n) && n >= 0 ? n : null;
function reading(total) {
  if (!total || typeof total !== 'object') return null;
  const input = integer(total.input_tokens), cached = integer(total.cached_input_tokens);
  if (input == null && integer(total.output_tokens) == null) return null;
  return { input, cached: input !== null && cached <= input ? cached : null,
    output: integer(total.output_tokens), total: integer(total.total_tokens) };
}
function difference(n, before) {
  return n !== null && before != null && n >= before ? n - before : null;
}
function clock(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?(?:Z|[+-]\d\d:\d\d)$/.test(value)) return null;
  const time = Date.parse(value);
  return Number.isFinite(time) && time > 0 && time <= Date.now() + 60_000 ? time : null;
}
function forkTime(inner, outer) {
  // Date.parse accepts ambiguous numbers (e.g. "0" as January 2000).
  const zoned = value => {
    if (typeof value !== 'string' || !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?(?:Z|[+-]\d\d:\d\d)$/.test(value)) return NaN;
    const date = new Date(value.slice(0,10)+'T00:00:00Z');
    return Number.isFinite(+date) && date.toISOString().slice(0,10)===value.slice(0,10) ? Date.parse(value) : NaN;
  };
  const ms = zoned(inner);
  return Number.isFinite(ms) ? ms : zoned(outer);
}
function inheritedSample(timestamp, at) {
  // Without a reliable boundary do not charge potentially replayed parent data.
  return !(Date.parse(timestamp) >= at);
}
function startSamples(state, p, timestamp) {
  const id = typeof p.id === 'string' && UUID.test(p.id) ? p.id.toLowerCase() : null;
  const old = state.samples;
  if (id && id === old?.id) return;
  const inherited = typeof p.forked_from_id === 'string' && p.forked_from_id.toLowerCase() === old?.id ? old.last : null;
  state.samples = id ? { id, fork: Boolean(p.forked_from_id), forkAt: forkTime(p.timestamp, timestamp),
    base: inherited, last: inherited, trend: [], speed: null, anchor: null, active: false, seen: false } : null;
}
function seedFork(state, total) {
  const s = state.samples;
  if (!s?.fork || s.seen || !total) return;
  const value = reading(total);
  if (value) s.base = s.last = value;
}
function observeSamples(state, { type, payload: p, timestamp }) {
  if (type === 'session_meta') return startSamples(state, p, timestamp);
  const s = state.samples;
  if (!s || (type !== 'event_msg' && type !== 'turn_context')) return;
  const event = type === 'event_msg' ? p.type : null;
  if (s.fork && inheritedSample(timestamp, s.forkAt)) {
    if (event === 'token_count') seedFork(state, p.info?.total_token_usage);
    return;
  }
  const turn = p.turn_id ?? p.turnId;
  if ((turn != null && (typeof turn !== 'string' || !/^[\w.:-]{1,128}$/.test(turn))) ||
    (p.turnId != null && p.turn_id != null && p.turn_id !== p.turnId)) {
    s.active = false; s.anchor = s.speed = null;
    return;
  }
  if (event === 'task_started' || (type === 'turn_context' && turn && turn !== s.turn)) {
    s.turn = turn ?? null;
    s.active = true;
    s.speed = null;
    const ms = clock(timestamp);
    // Never time a user's idle gap. Even a task start is a valid baseline
    // only if the prior output counter is known from this same session.
    s.anchor = ms && s.last?.output != null && s.lastMs && ms >= s.lastMs ? { ms, output: s.last.output } : null;
    return;
  }
  if (event === 'thread_rolled_back') {
    s.trend = []; s.base = s.last = s.lastMs = s.anchor = s.speed = null; s.active = s.seen = false;
    return;
  }
  if (turn != null && s.turn && turn !== s.turn) return;
  if (event === 'turn_aborted' || event === 'error' || event === 'task_complete') {
    s.active = false; s.anchor = null;
    if (event !== 'task_complete') s.speed = null;
    return;
  }
  if (event !== 'token_count') return;
  const now = reading(p.info?.total_token_usage);
  if (!now) return; // Quota-only snapshots have no usage semantics.
  const last = s.last;
  if (s.fork && !s.base) {
    // A re-stamped inherited cumulative cannot be charged to this thread.
    s.base = s.last = now; s.anchor = null;
    return;
  }
  const reset = last && ['total','input','output','cached'].some(k => now[k] != null && last[k] != null && now[k] < last[k]);
  if (reset) {
    s.trend = []; s.anchor = s.speed = null;
    if (s.fork) { s.base = s.last = now; s.seen = false; return; }
  }
  if (last && ['total','input','output','cached'].every(k => now[k] === last[k])) return;
  s.last = now; s.seen = true;
  const input = difference(now.input, last?.input), cached = difference(now.cached, last?.cached);
  const point = last ? { input, cached } : reading(p.info.last_token_usage);
  if (!reset && point?.input > 0 && point.cached !== null && point.cached <= point.input &&
      (now.input == null || point.input <= now.input) && (now.cached == null || point.cached <= now.cached)) {
    s.trend.push({ input: point.input, cached: point.cached });
    if (s.trend.length > 24) s.trend.shift();
  }
  const ms = clock(timestamp), start = s.anchor;
  if (!ms || now.output === null || (s.lastMs && ms < s.lastMs)) {
    s.anchor = s.speed = null;
    return;
  }
  s.lastMs = ms;
  if (!s.active) return;
  const span = start ? ms - start.ms : 0;
  const delta = difference(now.output, start?.output);
  if (!start || span > 300_000 || span < 0 || delta === null) s.speed = null;
  else if (span < 1000 || delta === 0) return; // accumulate short bursts without losing the last measured interval
  else s.speed = { outputTokens: delta, elapsedMs: span, startMs: start.ms, endMs: ms };
  s.anchor = { ms, output: now.output };
}
function usageSnapshot(state) {
  const s = state?.samples;
  if (!s?.seen || !s.last || String(state.session).toLowerCase() !== s.id) return null;
  const field = key => s.fork ? difference(s.last[key], s.base?.[key]) : s.last[key];
  const inputTokens = field('input'), outputTokens = field('output'), cached = field('cached');
  if (inputTokens == null && outputTokens == null) return null;
  return { threadId: s.id, inputTokens, outputTokens,
    cachedInputTokens: inputTokens != null && cached <= inputTokens ? cached : null,
    cacheTrend: s.trend.map(p => ({ ...p })), speed: s.speed && { ...s.speed } };
}
module.exports = { observeSamples, seedFork, usageSnapshot, UUID, forkTime, inheritedSample };
