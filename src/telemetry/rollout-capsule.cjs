'use strict';

// Lives in the private copy-on-write mission sidecar. No messages, response IDs,
// raw errors, nested history, or arbitrary protocol values leave this reducer.
const TTL = 45_000;
const natural = n => Number.isSafeInteger(n) && n >= 0 ? n : null;
const positive = n => natural(n) > 0 ? n : null;
function clock(value, seconds) {
  if (value == null) return positive(seconds) && positive(seconds * 1000);
  if (typeof value !== 'string' || !/^\d{4}-\d\d-\d\dT(?:[01]\d|2[0-3]):\d\d:\d\d(?:\.\d+)?(?:Z|[+-]\d\d:\d\d)$/.test(value)) return null;
  const day = new Date(value.slice(0, 10) + 'T00:00:00Z');
  return Number.isFinite(+day) && day.toISOString().startsWith(value.slice(0, 10)) ? positive(Date.parse(value)) : null;
}

// CodexErrorInfo (rollout snake_case, app-server v2 camelCase). A structured
// HTTP failure is more specific than a network wrapper. Never parse messages.
function issueOf(error) {
  const info = error?.codex_error_info ?? error?.codexErrorInfo;
  const variant = info && typeof info === 'object' && Object.keys(info).length === 1 ? Object.keys(info)[0] : null;
  const kind = variant ?? info;
  const detail = variant && info[variant];
  const code = detail?.http_status_code ?? detail?.httpStatusCode ?? error?.http_status_code ?? error?.httpStatusCode;
  if (code === 429 || ['usage_limit_exceeded', 'usageLimitExceeded', 'rate_limit_exceeded', 'rateLimitExceeded'].includes(kind)) return 'rateLimit';
  if (code === 401 || code === 403 || kind === 'unauthorized') return 'auth';
  if (['context_window_exceeded', 'contextWindowExceeded'].includes(kind)) return 'context';
  if (['response_stream_disconnected', 'responseStreamDisconnected', 'response_stream_connection_failed',
    'responseStreamConnectionFailed'].includes(kind) || (code == null && ['http_connection_failed', 'httpConnectionFailed'].includes(kind))) return 'disconnect';
  return 'other';
}

function belongs(p, current) {
  return [p?.thread_id, p?.threadId].every(v => v == null || (typeof v === 'string' && v.toLowerCase() === current.threadId)) &&
    [p?.turn_id, p?.turnId].every(v => v == null || v === current.turnId);
}

// The surrounding reducer has already resolved session headers, fork cutoff,
// retired turns, duplicate starts, rollback and terminal identity. Consume only
// accepted transitions or evidence which names this exact thread-bound turn.
function updateCapsule(before, current, row, reference) {
  if (!current?.turnId || !current.explicitStart) return null;
  const old = before?.capsule;
  if (before?.closed && before.turnId === current.turnId) return old;
  const rpc = row.type == null && row.id == null && typeof row.method === 'string';
  const p = rpc ? row.params : row.payload;
  const turn = rpc && ['turn/started', 'turn/completed'].includes(row.method) ? p?.turn : null;
  const event = row.type === 'event_msg' ? p?.type : null;
  const start = before?.turnId !== current.turnId || !before?.explicitStart;
  const finish = !!current.closed;
  if (!start && !old) return null;
  if (!p || !belongs(p, current) || !belongs(turn, current) || (rpc && !p.threadId)) return start || finish ? null : old;
  if (start) {
    const startedAtMs = current.startedAtMs;
    const seconds = turn ? turn.startedAt : p.started_at;
    const at = clock(row.timestamp, seconds);
    if (!positive(startedAtMs) || !at || startedAtMs > at || at > Date.now() || at - startedAtMs >= TTL ||
        (seconds != null && clock(null, seconds) !== startedAtMs) || (old && at < old.updatedAtMs)) return null;
    return { startedAtMs, updatedAtMs: at, window: positive(p.model_context_window), status: 'inProgress' };
  }
  if (finish && !current.explicitEnd) return null;
  const compact = row.type === 'compacted' || event === 'context_compacted' || (rpc &&
    (row.method === 'thread/compacted' || (row.method === 'item/completed' && p.item?.type === 'contextCompaction')));
  const receipt = row.type === 'token_usage_record';
  const count = event === 'token_count' && p.info?.last_token_usage != null;
  const error = event === 'error' || event === 'stream_error' || (rpc && row.method === 'error');
  if (!finish && !compact && !receipt && !count && !error) return old;
  const checkpointId = row.type === 'compacted' ? p.resume_metadata?.last_started_turn_id : null;
  const id = turn?.id ?? p.turn_id ?? p.turnId ?? checkpointId;
  if (id !== current.turnId || (checkpointId != null && checkpointId !== id) ||
      (receipt && !p.thread_id) || !belongs(p.item, current) || !belongs(p.error, current) || !belongs(turn?.error, current) ||
      !belongs(p.info, current) || !belongs(receipt ? p.usage : p.info?.last_token_usage, current)) {
    return finish ? null : old;
  }
  const at = clock(row.timestamp, turn ? turn.completedAt : p.completed_at);
  if (!at || at < old.updatedAtMs || at > Date.now()) return finish ? null : old;
  const next = { ...old, updatedAtMs: at };
  if (finish) {
    const source = turn || p;
    const failed = source.error != null || current.status === 'failed';
    next.status = failed ? 'failed' : current.status;
    if (!['completed', 'failed', 'interrupted'].includes(next.status)) return null;
    if (failed) next.issue = issueOf(source.error ?? source);
    const elapsed = at - old.startedAtMs;
    const duration = turn ? turn.durationMs : p.duration_ms;
    // The protocol start/end are integer seconds, unlike duration_ms.
    if (duration != null && (natural(duration) == null || duration > elapsed + 1000)) return null;
    const startSeconds = turn ? turn.startedAt : p.started_at;
    const endSeconds = turn ? turn.completedAt : p.completed_at;
    if ((startSeconds != null && startSeconds !== Math.floor(old.startedAtMs / 1000)) ||
        (endSeconds != null && clock(null, endSeconds) !== current.completedAtMs) ||
        current.startedAtMs !== old.startedAtMs || current.completedAtMs == null || current.completedAtMs > at ||
        at - current.completedAtMs >= TTL || current.completedAtMs + 999 < old.updatedAtMs) return null;
    next.waitMs = duration ?? elapsed;
    // openai/codex#17696: optional TurnCompleteEvent field, not a property
    // of app-server v2 Turn. Neither an item delta nor a token count is TTFT.
    const ttft = event === 'task_complete' ? natural(p.time_to_first_token_ms) : null;
    next.ttftMs = ttft != null && ttft <= next.waitMs ? ttft : null;
  } else if (error) {
    next.issue = issueOf(p.error ?? p);
    next.issueSource = reference();
  } else if (compact) {
    next.compactedAtMs = at;
    next.compactSource = reference();
    next.sample = null; // pre-compaction occupancy is no longer current
  } else {
    const usage = receipt ? p.usage : p.info.last_token_usage;
    const input = positive(usage?.input_tokens), cached = natural(usage?.cached_input_tokens);
    const size = !receipt && p.info.model_context_window != null ? positive(p.info.model_context_window) : old.window;
    next.sample = { at, source: reference(),
      cachePct: input && cached != null && cached <= input ? cached / input * 100 : null,
      contextPct: input && size && input <= size ? input / size * 100 : null };
  }
  return next;
}

function capsuleForTurn(current, turnState) {
  const c = current?.capsule, now = Date.now();
  if (!c || !turnState?.live || !turnState.freshUntilMs || current.turnId !== turnState.turnId ||
      (!turnState.confirmed && !(c.status === 'failed' && current.explicitEnd)) ||
      (c.status === 'inProgress' && turnState.status !== 'inProgress')) return null;
  const freshUntilMs = Math.min(c.updatedAtMs + TTL, turnState.freshUntilMs);
  if (now < c.updatedAtMs || now >= freshUntilMs) return null;
  const sample = c.sample?.at + TTL > now ? c.sample : null;
  return { threadId: current.threadId, turnId: current.turnId, status: c.status,
    startedAtMs: c.startedAtMs, updatedAtMs: c.updatedAtMs, freshUntilMs,
    waitMs: c.waitMs ?? c.updatedAtMs - c.startedAtMs, ttftMs: c.ttftMs ?? null,
    // The rollout supplies no per-generation decode interval. Never divide
    // cumulative, turn, or sample tokens by wall time (which includes tools).
    tokensPerSecond: null, issue: c.issue ?? null, compactedAtMs: c.compactedAtMs ?? null,
    sampleAtMs: sample?.at ?? null, cachePct: sample?.cachePct ?? null, contextPct: sample?.contextPct ?? null };
}
module.exports = { updateCapsule, capsuleForTurn };
