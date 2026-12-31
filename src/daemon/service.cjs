/* Modified 2026-12-29 for Astra R15 from WSdzy/codex-prism @ 602c653; GPL-3.0-only. See NOTICE. */
'use strict';

// Codex Prism CDP Attachment, RPC Binding & Self-Healing Daemon Service (L3 module).
const fs = require('node:fs');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { readConfig, writeConfigAtomic, DEFAULT_CONFIG_PATH } = require('../config/store.cjs');
const { CdpSession, listCodexPages } = require('../cdp/transport.cjs');
const {
  discoverActiveBridge,
  parsePortFile,
  detectLockedCodexProfiles,
  detectLockedThreadWriterFiles,
  buildLaunchCommand,
} = require('../cdp/discovery.cjs');
const { guardThread, createWindowReader } = require('../telemetry/window-reader.cjs');
const { createProjectOverview } = require('../telemetry/project-overview.cjs');
const { buildLiveProbeExpression } = require('../compat/host-selectors.cjs');
const {
  sha256,
  loadRuntimeAssets,
  buildFullMountExpression,
  buildConfigDeltaExpression,
  buildTelemetryDeltaExpression,
  buildTeardownExpression,
} = require('./bundle.cjs');

const { contract, createVersionCache, inspectExpression, validInspection, checked, recovery } = require('../compat/guard.cjs');
const ownership = require('./ownership.cjs');
const versions = options => createVersionCache(options.versionQuery ?? (options.port || options.isolatedProfile ? () => null : undefined));
const RPC_BINDING_NAME = '__codexPrismRpc';
const MAX_RPC_BYTES = 16384;

function detachOwned(session) {
  return session.evaluate(`((${contract})(true) !== 'OUTSIDE_HOST' &&
    (globalThis.__codexPrism || document.getElementById('codex-prism-style')) ? ${buildTeardownExpression()} : true)`);
}

// A cache belongs to one collection policy. Never let a disabled collector
// see a newly appended row, or reuse a task-free checkpoint after re-enabling.
function readers(dir, assets, watchQuota = false) {
  const names=assets.graph.runtime;
  const flags={mission:names.includes('astra-dock.js'),capsule:names.includes('astra-capsule.js'),usage:assets.graph.usage};
  const projectOverview=createProjectOverview(dir, {...flags, watchQuota});
  return {projectOverview,readWindow:createWindowReader(dir,projectOverview.cache, flags)};
}
function makeBoard(assets){
  return assets.graph.flags.fleet && assets.graph.runtime.includes('astra-dock.js')
    ? require('./window-board.cjs').createBoard() : null;
}
async function injectOnce(options = {}) {
  const release = ownership.acquire(options.configPath || DEFAULT_CONFIG_PATH);
  try { return await oneShot(options); } finally { release(); }
}
async function oneShot(options) {
  const bridge = await discoverActiveBridge(options);
  if (!bridge) {
    return {
      ok: false,
      reason: 'NO_BRIDGE',
      message:
        'Codex DevTools bridge not found. Launch Codex via `npm run launch` or `chatgpt-desktop.exe --remote-debugging-port=0`.',
    };
  }
  const pages = bridge.pages.length ? bridge.pages : await listCodexPages(bridge.port);
  if (!pages.length) {
    return { ok: false, reason: 'NO_ELIGIBLE_PAGE', port: bridge.port };
  }

  const cfg = readConfig(options.configPath);
  const assets = loadRuntimeAssets(cfg);
  const {projectOverview,readWindow}=readers(options.sessionsDir,assets);
  const hostPackage = await versions(options).refresh();
  const attached = [];
  for (const page of pages) {
    let session, writing = false;
    try {
      session = await CdpSession.connect(page.webSocketDebuggerUrl);
      for (let attempt = 0; attempt < 2; attempt++) {
        const view = await session.evaluate(inspectExpression(assets));
        if (!validInspection(view)) break;
        const {id} = view;
        await projectOverview.refresh().catch(() => {});
        const tel = { ...await readWindow(id, assets.astra && cfg.astraMission !== 'off'), threadId: id, hostPackage, projects: projectOverview.getSnapshot(), ...(assets.graph.usage ? {usageHistory:projectOverview.getHistory?.() ?? null} : {}) };
        if (!assets.astra || cfg.astraMission === 'off') { delete tel.mission; delete tel.turnState; }
        if (!assets.graph.usage) delete tel.usage;
        if (!assets.astra || cfg.astraCapsule==='off') delete tel.capsule;
        writing = true;
        const state = await session.evaluate(checked(guardThread(id, buildFullMountExpression(assets, cfg, tel), assets.astra),assets.astra));
        writing = state != null && !(state.mounted && state.styleMounted);
        if (writing) break;
        if (state != null) {
          attached.push({ mounted: true });
          break;
        }
      }
    } catch {
      // A closed or unresponsive page does not block other eligible windows.
    } finally {
      if (writing && session && !session.closed) await detachOwned(session).catch(()=>{});
      session?.close();
    }
  }
  const ok = pages.length > 0 && attached.length === pages.length;
  return { ok, reason: ok ? undefined : 'MOUNT_NOT_CONFIRMED', port: bridge.port, bundleHash: assets.hash, attached };
}

async function removeOnce(options = {}) {
  const lock = path.join(path.dirname(options.configPath || DEFAULT_CONFIG_PATH), '.daemon.pid');
  if (fs.existsSync(lock)) {
    return { ok: false, reason: 'DAEMON_LOCK_PRESENT', message: 'Stop the Prism daemon before removing the UI. Check for a stale lock only after confirming the daemon has exited.' };
  }
  const bridge = await discoverActiveBridge(options);
  if (!bridge) return { ok: false, reason: 'NO_BRIDGE' };
  const pages = bridge.pages.length ? bridge.pages : await listCodexPages(bridge.port);
  if(!pages.length)return {ok:false,reason:'NO_ELIGIBLE_PAGE'};
  let removed = 0;
  for (const page of pages) {
    const session = await CdpSession.connect(page.webSocketDebuggerUrl);
    try {
      await session.send('Runtime.removeBinding', { name: RPC_BINDING_NAME }).catch(() => {});
      // A partial install may only have left the binding or helper globals.
      const safe=`((${contract})(true) !== 'OUTSIDE_HOST' && ${buildTeardownExpression()})`;
      if (await session.evaluate(safe)) removed++;
    } finally {
      session.close();
    }
  }
  return { ok: removed === pages.length, port: bridge.port, removed };
}

async function probeOnce(options = {}) {
  const hostPackage = await versions(options).refresh();
  const bridge = await discoverActiveBridge(options);
  if (!bridge) return { ok: false, reason: 'NO_BRIDGE', hostPackage };
  const pages = bridge.pages.length ? bridge.pages : await listCodexPages(bridge.port);
  const assets = loadRuntimeAssets(readConfig(options.configPath));
  const windows = [];
  for (const page of pages) {
    let session;
    try {
      session = await CdpSession.connect(page.webSocketDebuggerUrl);
      const view = await session.evaluate(inspectExpression(assets,false,true));
      const report = view?.code === 'OUTSIDE_HOST' ? null : await session.evaluate(buildLiveProbeExpression());
      windows.push({ compatible:validInspection(view), code:view?.code || 'UNKNOWN',
        currentBundle:!!view?.healthy, report });
    } catch { windows.push({ compatible:false, code:'UNREACHABLE' }); }
    finally { session?.close(); }
  }
  return { ok:windows.length > 0 && windows.every(w => w.compatible), hostPackage, windows };
}

async function wakeExistingCodexWindow(bridge, options = {}) {
  if (!bridge) return bridge;
  // 1. If the bridge is running on the native profile and may be hidden in the Windows system tray
  // (or currently has 0 open `app://-/` windows), trigger Chromium SingletonLock activation once.
  const dirLower = String(bridge.userDataDir || '').toLowerCase();
  const isNativeWebCodex = dirLower.endsWith(path.join('web', 'codex'));
  const needsTrayWake =
    options.triggerSingletonWake !== false &&
    process.platform === 'win32' &&
    !options.isolatedProfile &&
    !options.userDataDir &&
    isNativeWebCodex;

  if (needsTrayWake) {
    try {
      const wakeCmd = buildLaunchCommand({ ...options, enableBridge: false });
      const helper = spawn(wakeCmd.exe, wakeCmd.args, {
        detached: true,
        stdio: 'ignore',
        windowsHide: false,
      });
      helper.unref();
    } catch {}
  }

  // Wait briefly if no eligible page was open yet (e.g. tray restore opening main window)
  let pages = bridge.pages && bridge.pages.length ? bridge.pages : await listCodexPages(bridge.port).catch(() => []);
  if (!pages.length) {
    const deadline = Date.now() + 4000;
    while (Date.now() < deadline && !pages.length) {
      await new Promise((r) => setTimeout(r, 350));
      pages = await listCodexPages(bridge.port).catch(() => []);
    }
  }

  // 2. Ask Chromium via CDP to focus the main Codex renderer page.
  if (pages.length > 0) {
    try {
      const session = await CdpSession.connect(pages[0].webSocketDebuggerUrl);
      try {
        await session.send('Page.bringToFront').catch(() => {});
      } finally {
        session.close();
      }
    } catch {}
  }
  return { ...bridge, pages };
}

function isLegacyAliasSplitBridge(bridge, options = {}) {
  if (process.platform !== 'win32' || options.isolatedProfile || options.userDataDir || !bridge) {
    return false;
  }
  const dirLower = String(bridge.userDataDir || '').toLowerCase();
  return dirLower.endsWith(path.join('web', 'chatgpt-desktop'));
}

async function launchCodexWithBridge(options = {}) {
  const log = options.log || ((...a) => console.log('[codex-prism]', ...a));
  const lockedProfiles = detectLockedCodexProfiles(options.userDataDir);
  const existingBridge = await discoverActiveBridge(options);

  // If a single healthy unified bridge already exists, wake & reuse it instead of spawning duplicates.
  if (
    existingBridge &&
    lockedProfiles.length <= 1 &&
    !isLegacyAliasSplitBridge(existingBridge, options)
  ) {
    const woken = options.wakeOnStart === false ? existingBridge : await wakeExistingCodexWindow(existingBridge, options);
    return {
      ok: true,
      reusedExisting: true,
      pid: null,
      exe: null,
      userDataDir: woken.userDataDir || options.userDataDir || null,
      bridge: woken,
    };
  }

  // Local edition: never terminate an application or its descendants.
  if (!options.isolatedProfile && (lockedProfiles.length || isLegacyAliasSplitBridge(existingBridge, options) ||
      detectLockedThreadWriterFiles(options.codexHomeDir).length)) {
    return { ok: false, reason: 'CODEX_BUSY: save work and quit Codex manually before retrying' };
  }

  if (options.port != null) return { ok: false, reason: 'NO_MATCHING_BRIDGE' };
  const plan = buildLaunchCommand(options);
  if (plan.createHostDir) {
    fs.mkdirSync(plan.createHostDir, { recursive: true });
  }

  // R10.2: discovery may outlive the click, supervisor or maintenance gate.
  if (options.canLaunch && !options.canLaunch()) return { ok:false, reason:'CANCELLED' };
  if (options.resident) plan.args.push('--remote-debugging-address=127.0.0.1');
  const child = spawn(plan.exe, plan.args, {
    detached: true,
    stdio: 'ignore',
    windowsHide: false,
  });
  let spawnError;
  child.once('error', err => { spawnError = err; });
  child.unref();
  if (child.pid) options.onSpawn?.(child.pid);

  const waitMs = Number(options.waitMs || 25000);
  const deadline = Date.now() + waitMs;
  while (Date.now() < deadline) {
    if (spawnError) throw spawnError;
    const bridge = await discoverActiveBridge({ userDataDir: plan.discoveryUserDataDir });
    if (bridge && bridge.pages && bridge.pages.length > 0) {
      return {
        ok: true,
        reusedExisting: false,
        pid: child.pid,
        exe: plan.exe,
        userDataDir: bridge.userDataDir || plan.discoveryUserDataDir,
        bridge,
      };
    }
    await new Promise((r) => setTimeout(r, options.resident && Date.now() - (deadline - waitMs) < 6500 ? 180 : 500));
  }
  return {
    ok: false,
    pid: child.pid,
    exe: plan.exe,
    userDataDir: plan.discoveryUserDataDir,
    reason: 'BRIDGE_WAIT_TIMEOUT',
  };
}

function startDaemon(options = {}) {
  const configPath = options.configPath || DEFAULT_CONFIG_PATH;
  ownership.available(configPath);
  const log = options.log || ((...a) => console.log('[codex-prism]', ...a));

  let running = true;
  const sessions = new Map(); // One isolated recovery state and telemetry cursor per target.
  let lastConfig = readConfig(configPath);
  let lastAssets = loadRuntimeAssets(lastConfig);
  let lastConfigHash = sha256(JSON.stringify(lastConfig));
  let board=makeBoard(lastAssets);
  let {projectOverview,readWindow}=readers(options.sessionsDir,lastAssets,true);
  function selectAssets(next) {
    const policy=a=>[a.astra,a.graph.usage,...a.graph.runtime.filter(n=>n==='astra-dock.js'||n==='astra-capsule.js')].join(':');
    if (policy(next)!==policy(lastAssets)) {
      projectOverview.stopWatching();
      ({projectOverview,readWindow}=readers(options.sessionsDir,next,true));
      projectRef=projectHash=undefined;
    }
    const needBoard=next.graph.flags.fleet && next.graph.runtime.includes('astra-dock.js');
    if(needBoard!==Boolean(board)) {
      // A new board starts its serial at zero. Retaining old entry numbers
      // would give the next window the same number as an existing one.
      for(const entry of sessions.values()) {
        entry.board=null;entry.boardHash='';delete entry.number;
      }
      board=makeBoard(next);
    }
    lastAssets=next;
  }

  const releaseLock = ownership.acquire(configPath);
  const releases = options.port || options.isolatedProfile || configPath !== DEFAULT_CONFIG_PATH ? null
    : require('./releases.cjs').createReleases(path.dirname(configPath));
  let version = versions(options);
  let browserKey, lastPortFile, lastHint;
  const breakers = new Map();
  const reconnect = recovery();
  function forget(entry) {
    entry.enabled = false;
    entry.readController?.abort();
    board?.clear(entry);
    entry.boardHash = entry.projectHash = entry.telHash = entry.configHash = '';
  }
  async function suspend(entry, owned) {
    forget(entry);
    const {session} = entry;
    if (entry.bound) {
      await session.send('Runtime.removeBinding',{name:RPC_BINDING_NAME}).catch(()=>{});
      entry.bound = false;
    }
    if (owned && running && !session.closed) {
      await detachOwned(session);
    }
  }
  function disconnected(entry) {
    forget(entry);
    entry.session.close();
    if (sessions.get(entry.id) === entry) sessions.delete(entry.id);
  }
  let projectRef, projectHash, cachedBridge;
  async function broadcastConfig(nextCfg) {
    const nextAssets=loadRuntimeAssets(nextCfg);
    const remount=lastAssets.hash!==nextAssets.hash;
    const refreshMission = nextCfg.workspaceSkin === 'astra' && lastConfig.astraMission !== nextCfg.astraMission;
    selectAssets(nextAssets);
    lastConfig = nextCfg;
    lastConfigHash = sha256(JSON.stringify(nextCfg));
    if (remount || refreshMission) {
      // Off clears the panel immediately. A quick off/on between two polls
      // must still deliver the same plan again, even when its hash is stable.
      for (const entry of sessions.values()) { board?.clear(entry); entry.boardHash = ''; entry.telHash = ''; entry.projectHash = ''; }
      await Promise.allSettled([...sessions.values()].map(syncEntry));
      return;
    }
    const expr = buildConfigDeltaExpression(nextCfg);
    for (const entry of sessions.values()) {
      if (!entry.enabled || entry.session.closed) continue;
      if (await entry.session.evaluate(checked(expr,lastAssets.astra)).catch(() => false)) entry.configHash = sha256(JSON.stringify(nextCfg));
    }
  }

  async function attachPage(page, breaker) {
    const session = await CdpSession.connect(page.webSocketDebuggerUrl);
    const entry = {
      id: page.id,
      breaker, session, enabled:false, bound:false,
      configHash: '',
      telHash: '',
    };
    session.onClose = () => {
      forget(entry);
      if (sessions.get(page.id) === entry) { sessions.delete(page.id); breaker.fail(); }
    };

    try {
      await session.send('Runtime.enable');
    } catch (error) {
      session.close();
      throw error;
    }
    if (!running || idle || session.closed) return session.close();
    session.on('Runtime.bindingCalled', (params) => {
      if (!running || !entry.enabled || session.closed || !params || params.name !== RPC_BINDING_NAME) return;
      const raw = params.payload;
      if (typeof raw !== 'string' || raw.length > MAX_RPC_BYTES) return;
      let msg;
      try {
        msg = JSON.parse(raw);
      } catch {
        return;
      }
      if (msg?.action === 'release') {
        releases?.action(msg);
        return;
      }
      if (msg?.action === 'threadChanged') {
        board?.clear(entry); entry.boardHash = '';
        entry.readController?.abort();
        entry.telHash = '';
        syncEntry(entry).catch(() => session.close());
        return;
      }
      if (msg && msg.action === 'updateConfig' && msg.patch && typeof msg.patch === 'object') {
        try {
          const saved = writeConfigAtomic(msg.patch, configPath);
          broadcastConfig(saved).catch(() => {});
          log('Saved config update from Studio UI');
        } catch (err) {
          log('Config save rejected');
        }
      }
    });

    sessions.set(page.id, entry);
    await syncEntry(entry);
    if (entry.enabled) log(`Connected to Codex renderer [${lastAssets.hash}]`);
  }

  function syncEntry(entry) {
    if (!entry.breaker.ready()) return Promise.resolve();
    if (entry.pending) {
      entry.changed = true;
      return entry.pending;
    }
    entry.pending = (async () => {
      for (let attempt = 0; attempt < 2 && running && !entry.session.closed; attempt++) {
        entry.changed = false;
        const synced = await syncOnce(entry);
        if (synced && !entry.changed) return;
        board?.clear(entry);
        entry.telHash = '';
      }
      // Two rapid navigations: discard any old notification and retry next poll.
      forget(entry);
    })().catch(async () => {
      const delay = entry.breaker.fail();
      log('Renderer unavailable; next check in ms:', delay);
      try { await suspend(entry,true); } catch {}
      disconnected(entry);
    }).finally(() => { entry.pending = null; });
    return entry.pending;
  }

  async function syncOnce(entry) {
    const { session } = entry;
    const assets = lastAssets;
    const view = await session.evaluate(inspectExpression(assets,true));
    if (!running || session.closed || entry.changed || assets !== lastAssets) return false;
    if (!validInspection(view)) {
      // A portal can make the whole app inert. Pause data and ignore RPC, but
      // don't spend a mount attempt or renew the lease on an unverified layout.
      if (entry.bound && view?.owned && view.retain === true &&
          (view.code === 'WAIT_COMPOSER' || view.code === 'AMBIGUOUS_COMPOSER')) {
        entry.waitSince ??= Date.now();
        const elapsed = Date.now() - entry.waitSince;
        if (elapsed >= 0 && elapsed < (view.covered === true ? 90000 : 8000)) {
          forget(entry);
          return true;
        }
      }
      entry.waitSince = null;
      if (entry.enabled || entry.bound || view?.owned) await suspend(entry,view?.owned);
      return true;
    }
    entry.waitSince = null;
    const { id } = view;
    let healthy=view.healthy;
    if (!entry.bound) {
      await session.send('Runtime.addBinding', { name: RPC_BINDING_NAME });
      entry.bound = true;
    }
    if (!running || session.closed || entry.changed) return false;
    // Resident cold path: paint the verified shell before any archive walk,
    // SQLite or compressed thread read. No shadow UI on unsupported pages.
    if (!healthy && assets.astra && options.resident) {
      if (!entry.breaker.mount(assets.hash)) { await suspend(entry,view.owned); return true; }
      // The Windows launcher owns the one cold prologue. Reconnecting, opening
      // a second window or skipping the native animation must not replay it.
      const first=buildFullMountExpression(assets,lastConfig,{threadId:id},true,true);
      const initial=await session.evaluate(checked(guardThread(id,first,true),true));
      if(initial==null)return false;
      if(!initial.mounted||!initial.styleMounted)throw Error('Initial mount not confirmed');
      if(!running||session.closed||entry.changed||assets!==lastAssets)return false;
      options.onInitialMount?.();
      entry.boardHash=entry.telHash=entry.projectHash=entry.configHash='';
      healthy=true;
    }
    void version.refresh();
    projectOverview.refresh().catch(() => log('Project overview unavailable'));
    const hostPackage = version.get();
    const controller = entry.readController = new AbortController();
    let tel;
    try {
      tel = { ...await readWindow(id, assets.astra && lastConfig.astraMission !== 'off', controller.signal), threadId: id, hostPackage };
    } finally { entry.readController = null; }
    if (!running || session.closed || controller.signal.aborted) return false;
    if (!running || entry.changed || assets !== lastAssets) return false;
    const track = assets.astra && lastConfig.astraMission !== 'off';
    if (!track) { tel.mission = null; tel.turnState = null; board?.clear(entry); entry.boardHash = ''; }

    if (releases) {
      void releases.check(); // Do not block rendering on the network.
      tel.prismRelease = releases.view();
    }
    tel.quotaStale = Date.now() - Date.parse(tel.quotaTimestamp) >= 5 * 60_000;
    if(!assets.graph.usage)delete tel.usage;
    if(!assets.astra || lastConfig.astraCapsule==='off')tel.capsule=null;
    const usageHistory = projectOverview.getHistory?.() ?? null;
    const projects = projectOverview.getSnapshot();
    if (projects !== projectRef) {
      projectRef = projects;
      projectHash = sha256(JSON.stringify([projects,usageHistory]));
    }
    const hash = (assets.astra ? 'a' : 'c') + projectHash;
    const telHash = sha256(JSON.stringify(tel));
    const cfgHash = lastConfigHash;
    const update = {};
    if (!healthy || entry.telHash !== telHash) Object.assign(update, tel);
    if (!healthy) entry.boardHash = '';
    if (!healthy || entry.projectHash !== hash) {
      update.projects = projects;
      if (assets.graph.usage) update.usageHistory = usageHistory;
    }
    if (healthy && entry.configHash !== cfgHash) {
      if (!await session.evaluate(checked(buildConfigDeltaExpression(lastConfig),assets.astra))) return false;
    }
    if (!healthy || Object.keys(update).length) {
      const expression = healthy ? buildTelemetryDeltaExpression(update) : buildFullMountExpression(assets, lastConfig, update,true);
      if (!healthy && !entry.breaker.mount(assets.hash)) {
        log('Repeated mount loss; reverting to native layout for 30s');
        await suspend(entry,view.owned);
        return true;
      }
      const result = await session.evaluate(checked(guardThread(id,expression,assets.astra),assets.astra));
      if (result == null) return false;
      if (healthy ? result !== true : !result.mounted || !result.styleMounted) throw Error('Mount not confirmed');
    }
    if (entry.changed || !running || session.closed || assets !== lastAssets || cfgHash !== lastConfigHash) return false;
    entry.enabled = true;
    entry.breaker.success();
    if (track && assets.graph.flags.fleet) board.observe(entry,tel);
    entry.configHash = cfgHash;
    entry.telHash = telHash;
    entry.projectHash = hash;
    return true;
  }

  // The updater can reuse a TCP port (and even a page ID) with a different
  // browser. A changed marker only wakes discovery; it never authorizes CDP.
  function portHint() {
    const file = lastPortFile && parsePortFile(lastPortFile);
    return file && /^\/devtools\/browser\/[a-z0-9_-]+$/i.test(file.wsPath)
      ? `ws://127.0.0.1:${file.port}${file.wsPath}` : null;
  }
  async function findBridge(hint) {
    if (cachedBridge && (!cachedBridge.portFilePath || hint === browserKey)) {
      const pages = await listCodexPages(cachedBridge.port).catch(() => []);
      if (pages.length && pages.some(p => sessions.has(p.id))) return { ...cachedBridge, pages };
    }
    return discoverActiveBridge(options);
  }

  let initialBootstrapDone = false;

  // Login waits for a presence signal. A click or a new host can preempt an
  // idle timer, but never start a concurrent tick or clear a target breaker.
  let polling=false,wake=false,idle=!!options.resident,boostUntil=0;
  async function tick() {
    if(!running||polling)return;
    polling=true;
    try{await poll();}finally{polling=false;schedule();}
  }
  async function poll() {
    if (idle) return;
    try {
      const config = readConfig(configPath);
      selectAssets(loadRuntimeAssets(config));
      lastConfig = config;
      lastConfigHash = sha256(JSON.stringify(lastConfig));
      const hint = portHint();
      if (hint && hint !== lastHint) reconnect.success();
      lastHint = hint;
      if (!reconnect.ready()) return;
      let bridge = await findBridge(hint);
      if (!running || idle) return;
      if (!initialBootstrapDone) {
        initialBootstrapDone = true;
        if (!bridge && options.autoLaunch !== false) {
          log('No running Codex DevTools bridge detected; checking for conflicts ...');
          const launched = await launchCodexWithBridge({ ...options, log }).catch((e) => ({
            ok: false,
            reason: e.message,
          }));
          if (launched && launched.ok && launched.bridge) {
            bridge = launched.bridge;
            log(`Codex Desktop ready (port ${bridge.port}).`);
          } else {
            log('Auto-launch note:', launched?.reason || 'waiting for Codex bridge...');
            stop(); process.exitCode = 1; return;
          }
        } else if (bridge && options.wakeOnStart !== false) {
          // Bring hidden tray or background Codex window onto screen once when daemon starts.
          bridge = await wakeExistingCodexWindow(bridge, options);
        }
      }

      if (!running) return;
      const key = bridge?.version.webSocketDebuggerUrl;
      if (!bridge || key !== browserKey) {
        for (const ent of sessions.values()) disconnected(ent);
        sessions.clear();
      }
      cachedBridge = bridge;
      if (bridge) {
        if (browserKey && key !== browserKey) {
          breakers.clear();
          version = versions(options);
        }
        browserKey = key;
        lastPortFile = bridge.portFilePath;
        if (lastPortFile) lastHint = key;
        reconnect.success();
        const pages = bridge.pages.length ? bridge.pages : await listCodexPages(bridge.port);
        const liveIds = new Set(pages.map((p) => p.id));
        for (const [id, ent] of [...sessions.entries()]) {
          if (!liveIds.has(id) || ent.session.closed) {
            disconnected(ent);
          }
        }
        for (const id of breakers.keys()) if (!liveIds.has(id)) breakers.delete(id);
        // A stalled renderer must not block other windows from receiving this tick.
        await Promise.allSettled(pages.map(async p => {
          const existing = sessions.get(p.id);
          if (existing) return syncEntry(existing);
          if (!breakers.has(p.id)) breakers.set(p.id,recovery());
          const breaker = breakers.get(p.id);
          if (running && breaker.ready()) {
            try { await attachPage(p,breaker); }
            catch { log('Attach retry in ms:',breaker.fail()); }
          }
        }));
        if (running && options.onHealthyBridge && [...sessions.values()].some(ent => ent.enabled && !ent.session.closed)) {
          options.onHealthyBridge(browserKey, version.get().installed);
        }
        if (running && board && lastAssets.graph.flags.fleet && lastConfig.astraMission !== 'off') {
          await Promise.allSettled([...sessions.values()].map(async ent => {
            if (!ent.enabled || ent.session.closed || !ent.board) return;
            const rows = board.snapshot(sessions.values(),ent);
            const hash = sha256(JSON.stringify(rows));
            if (hash === ent.boardHash) return;
            if (await ent.session.evaluate(checked(buildTelemetryDeltaExpression({windowBoard:rows}),true))) ent.boardHash = hash;
          }));
        }
      } else reconnect.fail();
    } catch {
      log('Bridge or config unavailable; retry in ms:',reconnect.fail());
    }
  }
  function schedule() {
    if (running) {
      const interval = Math.max(800, Number(lastConfig.pollIntervalMs) || 2000);
      const quick=Date.now()<boostUntil && ![...sessions.values()].some(e=>e.enabled);
      timer = setTimeout(tick, wake?0:idle?60000:quick?180:interval);
      wake=false;
    }
  }

  let timer = setTimeout(tick, 50);
  log('Daemon watching for Codex Desktop (`app://-/index.html`)...');

  function stop() {
    running = false;
    releases?.stop();
    projectOverview.stopWatching();
    clearTimeout(timer);
    for (const ent of sessions.values()) disconnected(ent);
    sessions.clear();
    releaseLock();
  }
  return { stop,
    idle() {
      if(!options.resident)return;
      idle=true;boostUntil=0;
      for(const entry of sessions.values())disconnected(entry);
      cachedBridge=null;
    },
    bridgeAppeared() {
      if(!running)return;
      reconnect.success();
      if(!options.resident)return;
      idle=false;boostUntil=Date.now()+6500;
      if(polling){wake=true;return;}
      clearTimeout(timer);timer=setTimeout(tick,0);
    } };
}

module.exports = {
  RPC_BINDING_NAME,
  injectOnce,
  removeOnce,
  probeOnce,
  wakeExistingCodexWindow,
  launchCodexWithBridge,
  startDaemon,
};
