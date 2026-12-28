'use strict';

const { createHash } = require('node:crypto');
const { observeAgents, publicAgents, agentRefs } = require('./rollout-agents.cjs');

// Private, copy-on-write sidecar. Neither stats, cache entries, their clones nor
// the overview JSON contain plan text. Only a verified window gets a copy.
const sessions = new WeakMap();
const MAX_ROW = 128 * 1024;
const GOAL_STATUS = new Set(['active', 'paused', 'blocked', 'usageLimited', 'budgetLimited', 'complete']);

function copyMission(from, to) {
  if (sessions.has(from)) sessions.set(to, sessions.get(from));
}

function label(value, limit) {
  if (typeof value !== 'string' || value.length > limit) return null;
  return value.replace(/[\x00-\x1f\x7f]+/g, ' ').trim() || null;
}

function planFrom(value) {
  if (typeof value === 'string') {
    if (value.length > 64 * 1024) return null;
    try { value = JSON.parse(value); } catch { return null; }
  }
  const steps = value?.plan;
  if (!Array.isArray(steps) || !steps.length || steps.length > 64) return null;
  const plan = [];
  for (const item of steps) {
    const step = label(item?.step, 512);
    const status = item?.status === 'in_progress' ? 'inProgress' : item?.status;
    // Never present a partial, possibly all-completed subset of a bad update.
    if (!step || !['pending', 'inProgress', 'completed'].includes(status)) return null;
    plan.push({ step, status });
  }
  return plan;
}

// The rollout fingerprint covers offsets 0..4095. A checkpoint is taken only
// after LF; include both delimiters when rechecking records outside the head.
function source(state, bytes) {
  if (state.size + bytes.length < 4096) return null;
  return { offset: state.size, length: bytes.length, hash: createHash('sha256').update(bytes).digest('hex') };
}

async function missionMatches(fd, state) {
  const current = sessions.get(state);
  if (!current) return true;
  const refs = [current.turnSource, current.planSource, current.receiptSource, current.goalSource,
    current.headerSource, current.endSource, current.resetSource, ...agentRefs(current), ...(current.settled || []),
    ...(current.pending || []).flatMap(p => [p.source, p.receipt])];
  // Calls, receipts and agent updates are often consecutive lines. Coalesce
  // only touching reads, not the evidence: check every digest and both LFs.
  const ordered = [...new Set(refs)].filter(Boolean).sort((a, b) => a.offset - b.offset);
  let block;
  for (let i = 0; i < ordered.length;) {
    const first = ordered[i];
    const start = Math.max(0, first.offset - 1);
    let end = first.offset + first.length + 1, limit = i + 1;
    while (limit < ordered.length) {
      const next = ordered[limit], stop = next.offset + next.length + 1;
      if (next.offset - 1 > end || stop - start > MAX_ROW) break;
      end = Math.max(end, stop);
      limit++;
    }
    const length = Math.min(end - start, MAX_ROW);
    if (!block || block.length < length) block = Buffer.allocUnsafe(length);
    if (end - start > MAX_ROW) {
      // Even a rejected oversized row can reset a previously accepted plan.
      const hash = createHash('sha256');
      for (let pos = start; pos < end;) {
        const n = Math.min(block.length, end - pos);
        const { bytesRead } = await fd.read(block, 0, n, pos);
        const before = pos === start && first.offset > 0, last = pos + n === end;
        if (bytesRead !== n || (before && block[0] !== 10) || (last && block[n-1] !== 10)) return false;
        hash.update(block.subarray(before ? 1 : 0, last ? n-1 : n));
        pos += n;
      }
      if (hash.digest('hex') !== first.hash) return false;
      i++;
      continue;
    }
    if ((await fd.read(block, 0, length, start)).bytesRead !== length) return false;
    for (; i < limit; i++) {
      const ref = ordered[i], from = ref.offset - start, to = from + ref.length;
      if ((ref.offset && block[from-1] !== 10) || block[to] !== 10 ||
          createHash('sha256').update(block.subarray(from, to)).digest('hex') !== ref.hash) return false;
    }
  }
  return true;
}

// Only use explicit protocol seconds, milliseconds or a zoned ISO timestamp.
// A file mtime is a freshness bound, never an event time or duration.
const ms = n => Number.isSafeInteger(n) && n >= 0 && n <= 8640000000000000 ? n : null;
const seconds = n => Number.isSafeInteger(n) ? ms(n * 1000) : null;
const timestamp = value => typeof value === 'string' && /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?(?:Z|[+-]\d\d:\d\d)$/.test(value)
  ? ms(Date.parse(value)) : null;
function receiptText(output) {
  if (Array.isArray(output) && output.length === 1 && output[0]?.type === 'input_text') output = output[0].text;
  return typeof output === 'string' ? output.trim() : null;
}
function verifiedSession(data, threadId) {
  return typeof threadId === 'string' && sessions.get(data)?.threadId === threadId &&
    typeof data.session === 'string' && data.session.toLowerCase() === threadId;
}
function turnStateFor(data, threadId, entry, live = false) {
  const current = sessions.get(data);
  if (!current?.turnId || !verifiedSession(data, threadId)) return null;
  const { turnId, status, startedAtMs = null, completedAtMs = null, durationMs = null } = current;
  const freshUntilMs = live && Number.isFinite(entry?.mtime) && entry.mtime <= Date.now() + 60000 ? Math.floor(entry.mtime) + 45000 : null;
  return { turnId, status, startedAtMs, completedAtMs, durationMs, live, freshUntilMs,
    confirmed: Boolean(current.explicitStart && status !== 'unknown' && (!current.closed || current.explicitEnd) && entry?.complete === true) };
}
function observeMission(state, row, bytes) {
  if (!row) return;
  if (row.type === 'session_meta') {
    sessions.delete(state);
    const id = row.payload?.id;
    if (typeof id === 'string' && /^[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}$/i.test(id)) {
      sessions.set(state, { threadId: id.toLowerCase(), headerSource: source(state, bytes) });
    }
    return;
  }
  let current = sessions.get(state);
  if (!current || (state.forked && !(Date.parse(row.timestamp) > state.forkAt))) return;
  const { threadId, turnId, closed, plan } = current;
  // Only consume structured envelopes. In particular, a message, plan delta,
  // compaction summary, tool output or pasted notification isn't a plan.
  const rpc = row.type == null && row.id == null && typeof row.method === 'string';
  const p = rpc ? row.params : row.payload;
  if (!p || typeof p !== 'object') return;
  if (rpc && p.threadId == null) return;
  if ([p.thread_id, p.threadId].some(id => id != null && (typeof id !== 'string' || id.toLowerCase() !== threadId))) return;
  if (p.turn_id != null && p.turnId != null && p.turn_id !== p.turnId) return;
  const event = row.type === 'event_msg' ? p.type : null;
  const method = rpc ? row.method : null;
  const id = method === 'turn/started' || method === 'turn/completed' ? p.turn?.id : (p.turn_id ?? p.turnId);
  const valid = typeof id === 'string' && /^[\w.:-]{1,128}$/.test(id);
  if (id !== (p.turn_id ?? p.turnId ?? id)) return;
  const { headerSource } = current;
  if (event === 'thread_rolled_back') {
    const retired = [...(current.retired || []), ...(turnId ? [turnId] : [])].slice(-16);
    sessions.set(state, { threadId, headerSource, retired, resetSource: source(state, bytes) });
    return;
  }
  if (event === 'task_started' || method === 'turn/started' || row.type === 'turn_context') {
    const context = row.type === 'turn_context';
    if (context && id == null) return;
    if (event === 'task_started' && id == null && turnId && !current.explicitStart && !closed) return;
    if (method === 'turn/started' && p.turn?.status != null && p.turn.status !== 'inProgress') return;
    // Same-turn context refreshes (compaction), duplicate starts and delayed
    // boundaries for a recent turn must not erase or revive a finished list.
    if (valid && (current.retired?.includes(id) || (id === turnId && (context || closed || current.explicitStart)))) return;
    const retired = [...(current.retired || []), ...(turnId && turnId !== id ? [turnId] : [])].slice(-16);
    const startedAtMs = context ? null : seconds(method ? p.turn?.startedAt : p.started_at) ?? timestamp(row.timestamp);
    sessions.set(state, { ...(valid && id === turnId ? current : {}), threadId, headerSource, retired,
      overlap: valid && id === turnId ? current.overlap : Boolean(turnId && !closed),
      turnId: valid ? id : null, turnSource: source(state, bytes), startedAtMs,
      status: context ? 'unknown' : 'inProgress', explicitStart: !context,
      goal: current.goal, goalSource: current.goalSource });
    return;
  }
  if (method === 'thread/goal/cleared') {
    if (id != null && id !== turnId) return;
    sessions.set(state, { ...current, goal: null, goalSource: source(state, bytes) });
    return;
  }
  // Never start a task whose explicit terminal record has already arrived.
  if (valid && id !== turnId && (event === 'task_complete' || event === 'turn_aborted' || method === 'turn/completed')) {
    if (!current.retired?.includes(id)) sessions.set(state, { ...current,
      retired:[...(current.retired||[]),id].slice(-16), resetSource:source(state,bytes) });
    return;
  }
  if (!turnId || closed || ((rpc || id != null) && id !== turnId)) return;
  if (event && id == null && ['task_complete','turn_aborted','error','plan_update'].includes(event)) {
    const at=timestamp(row.timestamp);
    if (current.overlap || (at!=null && current.startedAtMs!=null && at<current.startedAtMs)) {
      // An unbound snapshot must not publish text or let an outstanding
      // older receipt overwrite it. A contradictory terminal is not success.
      if (event==='plan_update') sessions.set(state,{...current,pending:null,resetSource:source(state,bytes)});
      else if (!current.overlap) sessions.set(state,{...current,status:'unknown',resetSource:source(state,bytes)});
      return;
    }
  }
  const response = row.type === 'response_item';
  if (response && p.type === 'function_call_output' && bytes.length > MAX_ROW && current.agentPending?.has(p.call_id)) {
    const agentPending = new Map(current.agentPending);
    agentPending.delete(p.call_id);
    current = { ...current, agentPending, resetSource: source(state, bytes) };
    sessions.set(state, current);
  }
  if (response && p.type === 'function_call' && (current.agentPending?.has(p.call_id) ||
      (p.name !== 'update_plan' && current.pending?.some(v => v.id === p.call_id)))) {
    // A collision across tool types also poisons the outstanding receipt.
    const agentPending = new Map(current.agentPending);
    agentPending.set(p.call_id, { source: source(state, bytes), allowed: null });
    if (agentPending.size > 16) agentPending.delete(agentPending.keys().next().value);
    const pending = current.pending?.map(v => v.id === p.call_id ? { ...v, ambiguous: true, plan: null } : v);
    sessions.set(state, { ...current, agentPending, pending });
    return;
  }
  if (bytes.length <= MAX_ROW && (method === 'item/completed' || method === 'turn/completed' ||
      (typeof event === 'string' && event.startsWith('collab_')) ||
      (response && (p.type === 'function_call' || p.type === 'function_call_output')))) {
    const next = observeAgents(current, row, p, event, method, { source: source(state, bytes), order: state.size });
    if (next !== current) { current = next; sessions.set(state, current); }
  }
  const error = (event === 'error' || (method === 'error' && p.willRetry === false)) && p.willRetry !== true && p.will_retry !== true;
  if (event === 'task_complete' || error || event === 'turn_aborted' || method === 'turn/completed') {
    const turn = method === 'turn/completed' ? p.turn : null;
    const status = error ? 'failed' : event === 'turn_aborted' ? 'interrupted' :
      event === 'task_complete' ? (p.error == null && p.success !== false && (p.status == null || p.status === 'completed') ? 'completed' : 'unknown') :
      ['completed','failed','interrupted'].includes(turn.status) && !(turn.status === 'completed' && turn.error != null) ? turn.status : 'unknown';
    const startedAtMs = seconds(turn?.startedAt) ?? current.startedAtMs;
    const end = seconds(turn ? turn.completedAt : p.completed_at) ?? timestamp(row.timestamp);
    const completedAtMs = end != null && (startedAtMs == null || end >= startedAtMs) ? end : null;
    const durationMs = ms(turn ? turn.durationMs : p.duration_ms) ??
      (startedAtMs != null && completedAtMs != null ? completedAtMs - startedAtMs : null);
    // Completion does not imply every task succeeded. Retain only an explicitly
    // finished list, and do not resurrect a closed turn on delayed plan events.
    const settledPlan = current.pending?.find(v=>v.accepted && !v.ambiguous);
    const finalPlan = settledPlan ? settledPlan.plan : plan;
    const keep = status === 'completed' && finalPlan?.every(item => item.status === 'completed');
    sessions.set(state, { ...current, plan: keep ? finalPlan : null, closed: true, pending: null, agentPending: null, agentRecent:null,
      ...(settledPlan && {planSource:settledPlan.source, receiptSource:settledPlan.receipt}),
      status, startedAtMs, completedAtMs, durationMs, explicitEnd: id === turnId && (!error || !method || p.willRetry === false),
      endSource: source(state, bytes) });
    return;
  }
  // Codex can log a syntactically valid call even when the tool is unsupported.
  // Request order wins, not receipt order. Hold an older success while a newer
  // call is unresolved. Copy on write: provisional rows share the LF checkpoint.
  if (row.type === 'response_item' && p.type === 'function_call' && p.name === 'update_plan' && !p.namespace) {
    if (typeof p.call_id !== 'string' || !/^[\w.:-]{1,256}$/.test(p.call_id)) return;
    const pending = current.pending || [];
    const item = { id: p.call_id, plan: bytes.length <= MAX_ROW ? planFrom(p.arguments) : null, source: source(state, bytes) };
    const duplicate = pending.some(v => v.id === item.id);
    sessions.set(state, { ...current, pending: [...pending.filter(v => v.id !== item.id).slice(-7),
      duplicate ? { ...item, ambiguous: true, plan: null } : item] });
    return;
  }
  if (row.type === 'response_item' && p.type === 'function_call_output' && current.pending?.length) {
    const index = current.pending.findIndex(v => v.id === p.call_id && !v.accepted);
    if (index < 0) return;
    const item = current.pending[index], receipt = source(state, bytes);
    const accepted = !item.ambiguous && bytes.length <= MAX_ROW && p.success !== false && p.error == null &&
      p.is_error !== true && p.isError !== true && (p.status == null || p.status === 'completed') && receiptText(p.output) === 'Plan updated';
    const pending = accepted ? [{ ...item, accepted: true, receipt }, ...current.pending.slice(index+1)] :
      current.pending.filter(v => v !== item);
    const latest = pending.at(-1);
    const settled = accepted ? [] : [...(current.settled || []), item.source, receipt].filter(Boolean).slice(-16);
    sessions.set(state, latest?.accepted ? { ...current, settled, pending: null, plan: latest.plan,
      planSource: latest.source, receiptSource: latest.receipt } : { ...current, settled, pending });
    return;
  }
  if (event === 'plan_update' || method === 'turn/plan/updated') {
    const next = bytes.length <= MAX_ROW ? planFrom(p) : null;
    // A native snapshot has no call ID; treat it as a barrier against older receipts.
    sessions.set(state, { ...current, pending: null, settled: [], receiptSource: null, plan: next, planSource: source(state, bytes) });
  }
  // v2 ThreadGoalUpdatedNotification is optional. No inference from attempted
  // goal tool calls; require both thread IDs and a concrete matching turn.
  if (method === 'thread/goal/updated') {
    const value = p.goal;
    if (typeof value?.threadId !== 'string' || value.threadId.toLowerCase() !== threadId) return;
    const objective = bytes.length <= MAX_ROW && GOAL_STATUS.has(value.status) && label(value.objective, 1024);
    const used = seconds(value.timeUsedSeconds);
    const goal = objective ? { objective, status: value.status, ...(used != null && { timeUsedSeconds: value.timeUsedSeconds }) } : null;
    sessions.set(state, { ...current, goal, goalSource: source(state, bytes) });
  }
}

function missionFor(data, threadId) {
  const current = sessions.get(data);
  if (!current?.turnId || !verifiedSession(data, threadId)) return null;
  const { turnId, plan, goal } = current;
  const agents = publicAgents(current);
  if (!plan?.length && !agents.length) return null;
  return structuredClone({ threadId, turnId, plan: plan || [], ...(goal && { goal }), ...(agents.length && { agents }) });
}

function awaitingPlan(state) {
  const current = sessions.get(state);
  return Boolean(current?.pending?.length || current?.agentPending?.size);
}
function discardPending(state, bytes) {
  if (awaitingPlan(state)) sessions.set(state, { ...sessions.get(state), pending: null, agentPending: null, resetSource: source(state, bytes) });
}
module.exports = { copyMission, observeMission, missionMatches, missionFor, turnStateFor, verifiedSession, awaitingPlan, discardPending };
