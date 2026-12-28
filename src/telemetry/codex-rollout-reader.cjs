/* Modified 2026-12-28 for Astra R10.1 from WSdzy/codex-prism @ 602c653; GPL-3.0-only. See NOTICE. */
'use strict';

const os = require('node:os');
const path = require('node:path');
const { createHash } = require('node:crypto');

const { observeSamples, usageSnapshot, UUID } = require('./usage-samples.cjs');
const DEFAULT_CONTEXT_WINDOW = 272000;

// Do not retain arbitrary properties nested under token_count.info.
function tokenFields(value) {
  if (!value || typeof value !== 'object') return undefined;
  const fields = {};
  for (const name of ['total_tokens', 'input_tokens', 'cached_input_tokens', 'output_tokens', 'reasoning_output_tokens']) {
    if (Number.isSafeInteger(value[name]) && value[name] >= 0) fields[name] = value[name];
  }
  return fields;
}
function foreignThread(state, payload) {
  return [payload.thread_id, payload.threadId].some(id => id != null &&
    (typeof id !== 'string' || id.toLowerCase() !== String(state.session).toLowerCase()));
}

function getCodexSessionsDir(customDir) {
  if (customDir) return path.resolve(customDir);
  if (process.env.CODEX_HOME) return path.join(process.env.CODEX_HOME, 'sessions');
  return path.join(os.homedir(), '.codex', 'sessions');
}

// Keep one coherent main-bucket snapshot. Never splice slots from different events.
function rateSlot(rate, time) {
  const used = rate?.used_percent;
  if (!Number.isFinite(used) || used < 0 || used > 100) return null;
  const reset = rate.resets_at;
  if (reset != null && (!Number.isFinite(reset) || reset < 0)) return null;
  const expires = reset ? reset * 1000 : time + rate.window_minutes * 60000;
  return Number.isFinite(expires) ? { used, reset: reset || null, expires } : null;
}

function observeTelemetry(state, row) {
  const { type, payload: p, timestamp } = row || {};
  if (!p || typeof p !== 'object') return;
  if (type === 'session_meta') {
    const id = typeof p.id==='string' && UUID.test(p.id) ? p.id.toLowerCase() : p.id;
    if (state.session !== id) {
      state.token = state.activity = state.quota = null;
      state.account = undefined; state.model = '';
    }
    state.session = typeof id === 'string' && id.length <= 128 ? id : null;
  } else if (foreignThread(state, p)) return;
  observeSamples(state, row);
  if (type !== 'session_meta' && state.samples?.fork && !(Date.parse(timestamp) > state.samples.forkAt)) return;
  if (type === 'turn_context') {
    if (typeof p.model === 'string' && p.model.length <= 128) state.model = p.model;
    return;
  }
  if (type !== 'event_msg' && type !== 'session_meta') return;
  const rl = type === 'event_msg' && p.type === 'token_count' ? p.rate_limits : null;
  const account = rl?.account_id ?? rl?.chatgpt_account_id ?? p.account_id ?? p.chatgpt_account_id ?? p.info?.account_id;
  if ((typeof account === 'string' && account.trim()) || Number.isSafeInteger(account)) {
    const key = createHash('sha256').update(String(account).trim()).digest('hex');
    if (state.account !== key) state.quota = null;
    state.account = key;
  }
  if (type !== 'event_msg') return;
  if (p.type === 'model_reroute' && typeof p.to_model === 'string' && p.to_model.length <= 128) state.model = p.to_model;
  if (['task_started', 'task_complete', 'turn_aborted'].includes(p.type)) {
    state.activity = { type, payload: { type: p.type } };
  }
  if (p.type !== 'token_count') return;
  if (p.info && typeof p.info === 'object') {
    const { model_context_window, last_token_usage, total_token_usage } = p.info;
    const info = { model_context_window: Number.isFinite(model_context_window) ? model_context_window : undefined,
      last_token_usage: tokenFields(last_token_usage), total_token_usage: tokenFields(total_token_usage) };
    state.token = { type, timestamp, payload: { type: p.type, info } };
  }
  if (!rl || (rl.limit_id != null && rl.limit_id !== '' && rl.limit_id !== 'codex')) return;
  const time = typeof timestamp === 'string' ? Date.parse(timestamp) : NaN;
  const slots = [rl.primary, rl.secondary];
  const primary = rateSlot(slots.find(r => r?.window_minutes === 300), time);
  const secondary = rateSlot(slots.find(r => r?.window_minutes === 10080), time);
  if (!primary && !secondary) return;
  if (Number.isFinite(state.quota?.time) && (!Number.isFinite(time) || time < state.quota.time)) return;
  if (time > Date.now() + 60_000) return;
  const planType = typeof rl.plan_type === 'string' ? rl.plan_type : null;
  state.quota = { time, planType, primary, secondary };
}

function validQuota(quota, now) {
  return quota?.primary?.expires > now || quota?.secondary?.expires > now;
}

// Rollouts do not necessarily identify the logged-in account. Prefer a local
// snapshot over mixing known/unknown accounts or conflicting plans. On home,
// conflicting plausible accounts have no safe tie-breaker, so show no quota.
function latestQuota(entries, selected) {
  const now = Date.now();
  let best = validQuota(selected?.quota, now) ? selected.quota : null;
  let account = selected?.account, plan = selected?.quota?.planType;
  for (const { data } of entries) {
    const q = data.quota;
    if (!validQuota(q, now) || !Number.isFinite(q.time)) continue;
    if (selected && selected.account !== data.account) continue;
    if (selected?.quota?.planType && selected.quota.planType !== q.planType) continue;
    if ((account && data.account && account !== data.account) || (plan && q.planType && plan !== q.planType)) {
      return validQuota(selected?.quota, now) ? selected.quota : null;
    }
    account ||= data.account;
    plan ||= q.planType;
    if (!best || !(best.time >= q.time)) best = q;
  }
  return best;
}

function telemetryFromState(state, meta = {}, quota = state?.quota) {
  const now = Date.now();
  const info = state?.token?.payload.info;
  const last = info?.last_token_usage || {};
  const total = info?.total_token_usage || {};
  const contextTokens = Math.max(0, Number(last.input_tokens) || 0);
  const contextWindow = Math.max(16000, Number(info?.model_context_window) || DEFAULT_CONTEXT_WINDOW);
  const rawRatio = contextTokens / contextWindow;
  const freshActivity = !meta.mtimeMs || now - meta.mtimeMs < 45000;
  const primary = quota?.primary?.expires > now ? quota.primary : null;
  const secondary = quota?.secondary?.expires > now ? quota.secondary : null;
  return {
    usage: usageSnapshot(state),
    available: Boolean(info),
    streaming: Boolean(info && state.activity?.payload.type === 'task_started' && freshActivity),
    contextTokens,
    cachedTokens: Math.max(0, Number(last.cached_input_tokens) || 0),
    outputTokens: Math.max(0, Number(last.output_tokens) || 0),
    reasoningTokens: Math.max(0, Number(last.reasoning_output_tokens) || 0),
    sessionTotalTokens: Math.max(0, Number(total.total_tokens) || 0),
    contextWindow,
    usagePct: info ? Number((rawRatio * 100).toFixed(1)) : null,
    fillRatio: info ? Number(Math.max(0.06, Math.min(0.96, rawRatio)).toFixed(4)) : 0.08,
    critical: rawRatio >= 0.8,
    planType: primary || secondary ? quota.planType : null,
    primaryUsedPct: primary?.used ?? null,
    primaryWindowMin: 300,
    primaryResetsAt: primary?.reset ?? null,
    secondaryUsedPct: secondary?.used ?? null,
    secondaryWindowMin: 10080,
    secondaryResetsAt: secondary?.reset ?? null,
    quotaTimestamp: (primary || secondary) && Number.isFinite(quota.time) ? new Date(quota.time).toISOString() : null,
    modelName: state?.model || null,
    timestamp: state?.token?.timestamp || null,
    updatedAt: meta.mtimeMs || (info ? now : null),
  };
}

function parseRolloutTelemetryText(jsonlTailText, meta = {}) {
  const state = {};
  for (const line of String(jsonlTailText || '').split(/\r?\n/)) {
    if (!line) continue;
    let row;
    try { row = JSON.parse(line); } catch { continue; }
    observeTelemetry(state, row);
  }
  return telemetryFromState(state, meta);
}

module.exports = {
  DEFAULT_CONTEXT_WINDOW, getCodexSessionsDir, parseRolloutTelemetryText,
  observeTelemetry, telemetryFromState, latestQuota, foreignThread,
};
