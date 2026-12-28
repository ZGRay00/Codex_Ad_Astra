'use strict';

// Private, per-turn evidence. No prompt, result, agent path, nickname, tool
// arguments or free-form text crosses the boundary in publicAgents().
const MAX_AGENTS = 16;
const tools = new Map([['send_input', 'sendInput'], ['spawn_agent', 'spawnAgent'], ['wait_agent', 'wait'],
  ['close_agent', 'closeAgent'], ['resume_agent', 'resumeAgent']]);
const events = new Map([['collab_agent_spawn_end', 'spawnAgent'], ['collab_waiting_end', 'wait'],
  ['collab_agent_interaction_end', 'sendInput'], ['collab_close_end', 'closeAgent'], ['collab_resume_end', 'resumeAgent']]);
const states = new Set(['pendingInit', 'running', 'interrupted', 'completed', 'errored', 'shutdown', 'notFound']);
const terminal = new Set(['completed', 'interrupted', 'errored', 'shutdown', 'notFound']);
const object = v => v && typeof v === 'object' && !Array.isArray(v);
const callId = v => typeof v === 'string' && /^[\w.:-]{1,256}$/.test(v);
const uuid = v => typeof v === 'string' && /^[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}$/i.test(v) ? v.toLowerCase() : null;
function parsed(raw) {
  if (typeof raw === 'string') {
    try { raw = JSON.parse(raw); } catch { return null; }
  }
  return object(raw) ? raw : null;
}
function ids(list, parent) {
  if (!Array.isArray(list) || !list.length || list.length > MAX_AGENTS) return null;
  const values = list.map(uuid);
  return values.includes(null) || values.includes(parent) || new Set(values).size !== values.length ? null : values;
}
function rawStatus(value) {
  // Legacy AgentStatus uses externally tagged enum variants. Never interpret
  // the string inside a completed/errored variant as another status.
  if (object(value) && Object.keys(value).length === 1) {
    const [key] = Object.keys(value);
    if (['completed', 'errored'].includes(key) && (value[key] == null || typeof value[key] === 'string')) return key;
  }
  if (value === 'pending_init') return 'pendingInit';
  if (value === 'not_found') return 'notFound';
  return states.has(value) ? value : null;
}
function mapStates(values, allowed, parent, native) {
  if (!object(values) || Object.keys(values).length > MAX_AGENTS) return null;
  const result = new Map();
  for (const [key, v] of Object.entries(values)) {
    const id = uuid(key), status = native ? v?.status : rawStatus(v);
    if (!id || id === parent || result.has(id) || (allowed && !allowed.includes(id)) || !states.has(status)) return null;
    result.set(id, status);
  }
  return result;
}
function apply(current, activity, updates, evidence) {
  if (!updates?.size || current.overflow) return current;
  const agents = new Map(current.agents);
  for (const [id, status] of updates) {
    const old = agents.get(id);
    // A late wait receipt or a second representation of a spawn is not a
    // restart. Only an explicit new resume/input with a state may reopen it.
    const finishingWait = activity === 'wait' && terminal.has(status) &&
      ['started','spawnAgent'].includes(old?.activity) && !terminal.has(old.status);
    if (old && ((old.order > evidence.order && !finishingWait) || status === 'unknown' ||
      (activity==='started' && old.status!=='unknown') ||
      (evidence.replay && old.order < evidence.order && old.status === 'shutdown') ||
      (terminal.has(old.status) && !terminal.has(status) && !['resumeAgent', 'sendInput'].includes(activity)))) continue;
    agents.set(id, { activity, status, ...evidence, order: Math.max(evidence.order,old?.order ?? 0) });
  }
  // Never compute totals for a truncated set, even after further updates.
  if (agents.size > MAX_AGENTS) return { ...current, agents: null, agentPending: null, overflow: true };
  return { ...current, agents };
}
function completedItem(current, item, evidence) {
  if (!callId(item?.id) || item.timed_out === true || item.timedOut === true || item.isError === true || item.is_error === true || item.error != null) return current;
  const parent = current.threadId;
  if (item.type === 'subAgentActivity') {
    const id = uuid(item.agentThreadId);
    if (!id || id === parent || !['started','interacted','interrupted'].includes(item.kind)) return current;
    // Activity is not completion. Keep a distinct 'started' observation.
    const status = item.kind === 'interacted' ? 'unknown' : item.kind;
    return apply(current, item.kind, new Map([[id, status]]), evidence);
  }
  if (item.type !== 'collabAgentToolCall' || item.status !== 'completed' || uuid(item.senderThreadId) !== parent ||
      !['spawnAgent','sendInput','resumeAgent','wait','closeAgent'].includes(item.tool)) return current;
  const allowed = ids(item.receiverThreadIds, parent);
  if (!allowed || (item.tool === 'spawnAgent' && allowed.length !== 1)) return current;
  const updates = mapStates(item.agentsStates, allowed, parent, true);
  // Tool completion only confirms that spawn happened, not that the agent
  // succeeded. In particular, wait timeouts and tool failures are not results.
  if (item.tool === 'closeAgent' && updates && [...updates.values()].some(v=>v!=='shutdown')) return current;
  if (item.tool === 'spawnAgent' && updates?.size === 0) updates.set(allowed[0], 'unknown');
  return apply(current, item.tool, updates, evidence);
}
function eventEnd(current, p, activity, evidence) {
  const parent = current.threadId;
  if (!callId(p.call_id) || uuid(p.sender_thread_id) !== parent || p.error != null || p.success === false) return current;
  if (p.timed_out === true || p.timedOut === true || p.is_error === true || p.isError === true) return current;
  const request = current.agentPending?.get(p.call_id) ?? current.agentRecent?.get(p.call_id);
  if (p.turn_id == null && p.turnId == null && !request) return current;
  if (request) {
    if (request.activity !== activity || !request.allowed) return current;
    evidence = { order:request.order, source:request.source, receipt:evidence.source };
  }
  if (activity === 'wait') return apply(current, activity, mapStates(p.statuses, request?.allowed, parent, false), evidence);
  const id = uuid(activity === 'spawnAgent' ? p.new_thread_id : p.receiver_thread_id);
  const status = rawStatus(p.status);
  if (activity === 'closeAgent' && status !== 'shutdown') return current;
  if (!id || id === parent || !status || (request?.allowed.length && !request.allowed.includes(id))) return current;
  return apply(current, activity, new Map([[id, status]]), evidence);
}
function agentCall(current, p, evidence) {
  const activity = tools.get(p.name);
  if (!activity || p.namespace || !callId(p.call_id)) return current;
  const pending = new Map(current.agentPending);
  const args = parsed(p.arguments);
  const allowed = args && (activity === 'spawnAgent' ? [] : ids(activity === 'wait' ? args.ids : [args.id], current.threadId));
  const duplicate = pending.has(p.call_id) || current.pending?.some(item => item.id === p.call_id);
  pending.set(p.call_id, { ...evidence, activity, allowed: duplicate ? null : allowed });
  if (pending.size > MAX_AGENTS) pending.delete(pending.keys().next().value);
  const agentRecent = new Map(current.agentRecent);
  agentRecent.delete(p.call_id);
  return { ...current, agentPending: pending, agentRecent };
}
function receipt(current, p, evidence) {
  const entry = current.agentPending?.get(p.call_id);
  if (!entry) return current;
  const pending = new Map(current.agentPending);
  pending.delete(p.call_id);
  const { activity, allowed, order, source } = entry;
  // A later legacy event with the same key must not override a typed
  // timeout/error, even if it omits its own timeout flag.
  const agentRecent = new Map(current.agentRecent);
  agentRecent.set(p.call_id,{...entry,allowed:null,receipt:evidence.source});
  if(agentRecent.size>MAX_AGENTS) agentRecent.delete(agentRecent.keys().next().value);
  const next = { ...current, agentPending: pending, agentRecent, agentSettled: [...(current.agentSettled || []), source, evidence.source].filter(Boolean).slice(-16) };
  if (!allowed || typeof p.output !== 'string' || p.success === false || p.error != null || p.is_error === true || p.isError === true ||
      (p.status != null && p.status !== 'completed')) return next;
  const value = parsed(p.output);
  if (!value || value.error != null || value.success === false) return next;
  // A typed successful receipt may precede the matching legacy event. Keep
  // bounded correlation only (never the output or sender content).
  const remember = () => {
    agentRecent.set(p.call_id, {...entry, receipt:evidence.source});
  };
  if (activity === 'sendInput') {
    if (callId(value.submission_id) && Object.keys(value).length===1) remember();
    return next;
  }
  let updates;
  if (activity === 'spawnAgent') {
    const id = uuid(value.agent_id);
    if (!id || id === current.threadId || Object.keys(value).some(k => !['agent_id','nickname'].includes(k))) return next;
    updates = new Map([[id, 'unknown']]);
  } else if (activity === 'wait') {
    if (value.timed_out !== false || Object.keys(value).some(k => !['timed_out','status'].includes(k))) return next;
    updates = mapStates(value.status, allowed, current.threadId, false);
  } else {
    // previous_status (close_agent) is explicitly *not* the current state.
    const status = rawStatus(value.status);
    if (!status || Object.keys(value).length !== 1 || (activity === 'closeAgent' && status !== 'shutdown')) return next;
    updates = new Map([[allowed[0], status]]);
  }
  if (updates?.size) {
    remember();
    if (activity === 'spawnAgent') next.agentRecent.get(p.call_id).allowed = [...updates.keys()];
  }
  return apply(next, activity, updates, { order, source, receipt: evidence.source });
}
function observeAgents(current, row, p, event, method, evidence) {
  if (current.overflow) return current;
  if (method === 'item/completed') return completedItem(current, p.item, evidence);
  if (method === 'turn/completed' && Array.isArray(p.turn.items) && p.turn.items.length <= 512) {
    // All recap items have the same file offset. Respect their array order,
    // but never reopen a live shutdown observed at an earlier offset.
    for (const item of p.turn.items) current = completedItem(current, item, { ...evidence, replay:true });
    return current;
  }
  if (events.has(event)) return eventEnd(current, p, events.get(event), evidence);
  if (row.type === 'response_item' && p.type === 'function_call') return agentCall(current, p, evidence);
  if (row.type === 'response_item' && p.type === 'function_call_output') return receipt(current, p, evidence);
  return current;
}
function publicAgents(current) {
  return Array.from(current.agents?.values() || [], ({ activity, status }) => ({
    activity, status: current.closed && !terminal.has(status) ? 'unknown' : status,
  }));
}
function agentRefs(current) {
  return [...(current.agents?.values() || []), ...(current.agentPending?.values() || []), ...(current.agentRecent?.values() || [])]
    .flatMap(a => [a.source, a.receipt]).concat(current.agentSettled || []);
}
module.exports = { observeAgents, publicAgents, agentRefs };
