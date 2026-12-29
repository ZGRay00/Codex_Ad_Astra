'use strict';
// This function is stringified for the renderer: do not capture module scope.
const path = require('node:path');
const { getCodexSessionsDir, telemetryFromState } = require('./codex-rollout-reader.cjs');
const { listSessionRollouts, createRolloutCache, createCompressedReader } = require('./project-overview.cjs');


function selectedThread(liveOnly = false) {
  const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  const local = value => {
    const id = String(value || '').replace(/^local:/i, '');
    return uuid.test(id) ? id.toLowerCase() : null;
  };
  const only = ids => ids.size === 1 ? ids.values().next().value : null;
  const active = new Set(), selected = new Set(), live = new Set();
  const attr = 'data-app-action-sidebar-thread-';
  const rows = document.querySelectorAll('[data-app-action-sidebar-thread-active="true"], [data-app-action-sidebar-thread-selected="true"], [aria-current="page"][data-app-action-sidebar-thread-id], [aria-current="page"][data-sidebar-archive-thread-id]');
  for (const row of rows) {
    const target = row.getAttribute(attr + 'active') === 'true' || row.getAttribute('aria-current') === 'page'
      ? active : selected;
    const key = row.getAttribute(attr + 'id');
    const archive = row.getAttribute('data-sidebar-archive-thread-id');
    const kind = row.getAttribute(attr + 'kind');
    const host = row.getAttribute(attr + 'host-id');
    if ((kind && kind !== 'local') || (host && host !== 'local')) {
      target.add(null);
      continue;
    }
    // A new chat can keep its temporary client key after the server allocates
    // the real rollout UUID. Only this exact local placeholder may use the
    // archive attribute instead; never treat the placeholder as a file ID.
    const temp = 'local:client-new-thread:';
    if (key?.startsWith(temp) && uuid.test(key.slice(temp.length))) {
      target.add(host === 'local' && kind === 'local' && uuid.test(archive) ? local(archive) : null);
      continue;
    }
    const id = key?.startsWith('local:local:') && host === 'local' && kind === 'local'
      ? local(key.slice('local:'.length)) : local(key || archive);
    target.add(archive && local(archive) !== id ? null : id);
  }
  const url = new URL(location.href);
  const hash = url.hash.slice(1);
  for (const route of [url.pathname, hash.split('?')[0]]) {
    const match = route.match(/^(?:!\/|\/)?(local|thread|threads|conversation|c|remote)(?:\/|$)([^/?#]*)/i);
    if (match) live.add(match[1].toLowerCase() === 'remote' ? null : local(match[2]));
  }
  for (const value of url.searchParams.getAll('threadId')) live.add(local(value));
  if (active.size || selected.size) live.add(only(active.size ? active : selected));
  // Astra displays task text. Never use an old startup link to infer which
  // conversation owns the currently visible composer, even while navigating.
  if (live.size || liveOnly) return only(live);

  // initialRoute persists across memory-router navigation. It is only a last resort.
  if (!['/', '/index.html'].includes(url.pathname) || hash.startsWith('/')) return null;
  const params = new URL('app://-/?' + hash.replace(/^\?/, '')).searchParams;
  const initial = new Set();
  for (const value of [...url.searchParams.getAll('initialRoute'), ...params.getAll('initialRoute')]) {
    initial.add(local(value.match(/^\/local\/([^/?#]+)\/?(?:[?#].*)?$/i)?.[1]));
  }
  // A mounted home composer with no timeline supersedes the startup deep link.
  if (initial.size && document.querySelector?.('main [class*="ComposerLayoutRoot"] .ProseMirror[contenteditable="true"]')
    && !document.querySelector('main [data-app-action-timeline-scroll]')) return null;
  return only(initial);
}
const queryThread = `(${selectedThread.toString()})()`;
const queryLiveThread = `(${selectedThread.toString()})(true)`;
function guardThread(id, expression, liveOnly = false) {
  return `(${liveOnly ? queryLiveThread : queryThread} === ${JSON.stringify(id)} ? (${expression}) : null)`;
}

function createWindowReader(dir = getCodexSessionsDir(), sharedCache, flags = {}) {
  const cache = sharedCache ?? createRolloutCache(flags);
  const isLive = file => !path.relative(dir, file).startsWith('..' + path.sep);
  const retry = new Set();
  let files = new Map(), pendingIndex, indexedAt = -Infinity;
  const readCompressed = sharedCache?.readCompressed ?? createCompressedReader(flags);
  async function rebuild() {
    const paths = await listSessionRollouts(dir, true);
    const next = new Map();
    for (const file of paths) {
      const key = path.basename(file).match(/-([0-9a-f-]{36})\.jsonl(?:\.zst)?$/i)?.[1]?.toLowerCase();
      if (!key) continue;
      if (!next.has(key)) next.set(key, []);
      next.get(key).push(file);
    }
    if (!sharedCache) cache.prune(new Set(paths));
    files = next;
    retry.clear();
    indexedAt = Date.now();
  }
  async function read(id, includeGoals = false, signal) {
    let chosen, chosenFile, chosenLive = false;
    if (typeof id === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) {
      id = id.toLowerCase();
      const livePlain = files.get(id)?.some(file => isLive(file) && !/\.zst$/i.test(file));
      if (Date.now() - indexedAt >= (livePlain && !retry.has(id) ? 30_000 : 1000)) {
        pendingIndex ??= rebuild().finally(() => { pendingIndex = null; });
        // Continue to use the last complete index during transient directory errors.
        await pendingIndex.catch(() => {});
      }
      const paths = files.get(id) || [];
      // A live session wins over archived copies. An empty, busy or unverified
      // plain file is not evidence of absence: never resurrect a stale archive.
      for (const live of [true, false]) {
        const group = paths.filter(file => isLive(file) === live);
        const plain = new Set(group.map(file => file.replace(/\.zst$/i, '')));
        let present = false;
        for (const file of plain) {
          if (signal?.aborted) break;
          try {
            const entry = await cache.read(file);
            present = true;
            if (typeof entry.data.session !== 'string' || entry.data.session.toLowerCase() !== id) continue;
            if (!chosen || entry.mtime > chosen.mtime) { chosen = entry; chosenFile = file; chosenLive = live; }
          } catch (err) { if (err.code !== 'ENOENT') present = true; }
        }
        if (present || signal?.aborted) break;
        for (const file of group.filter(file => /\.zst$/i.test(file))) {
          if (signal?.aborted) break;
          const entry = await readCompressed(file, signal);
          if (typeof entry?.data?.session === 'string' && entry.data.session.toLowerCase() === id && (!chosen || entry.mtime > chosen.mtime)) chosen = entry;
        }
        if (chosen || group.length) break;
      }
      // Retain paths for an immediate same-file retry while expediting reindex.
      if (!chosen && !signal?.aborted && files.get(id) === paths) retry.add(id);
    }
    // No fallback for model, context, usage or activity, even on the home page.
    if (signal?.aborted || (id != null && !chosen)) return { ...telemetryFromState(null), mission: null, turnState: null, capsule: null };
    const data = chosen?.data;
    const quota = cache.quotaFor ? cache.quotaFor(data) : data?.quota;
    const tel = telemetryFromState(data, { mtimeMs: chosen?.mtime }, quota);
    const window = data?.token?.payload.info.model_context_window;
    if (!Number.isFinite(window) || window <= 0) tel.available = false;
    if (flags.mission === false && flags.capsule === false) return tel;
    const {requestFor,missionFor,turnStateFor,verifiedSession,capsuleFor} = require('./rollout-mission.cjs');
    tel.turnState = turnStateFor(data, id, chosen, chosenLive);
    if (flags.capsule !== false) tel.capsule = capsuleFor(data, id, chosen, tel.turnState);
    if (flags.mission === false) return tel;
    tel.mission = missionFor(data, id, includeGoals);
    if (includeGoals && chosen && verifiedSession(data, id)) tel.mission = require('./thread-goal.cjs').withThreadGoal(dir, id, tel.mission);
    const t = tel.turnState;
    if (includeGoals && t?.confirmed && t.live && !data.subagent && !tel.mission?.goal && !tel.mission?.plan?.length) {
      const excerpt = await requestFor(chosenFile, chosen, id, signal);
      if (!signal?.aborted) t.request = { threadId: id, turnId: t.turnId, excerpt };
    }
    return tel;
  }
  return read;
}
module.exports = { queryThread, queryLiveThread, guardThread, createWindowReader };
