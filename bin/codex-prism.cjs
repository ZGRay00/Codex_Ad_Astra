#!/usr/bin/env node
/* Modified 2026-12-29 for Astra R15 from WSdzy/codex-prism @ 602c653; GPL-3.0-only. See NOTICE. */
'use strict';

// Codex Prism CLI entrypoint (L4 module).
const { readConfig, DEFAULT_CONFIG_PATH } = require('../src/config/store.cjs');
const {
  discoverActiveBridge,
  findCodexExecutable,
  detectLockedCodexProfiles,
  detectLockedThreadWriterFiles,
} = require('../src/cdp/discovery.cjs');
const {
  injectOnce,
  removeOnce,
  probeOnce,
  launchCodexWithBridge,
  startDaemon,
} = require('../src/daemon/service.cjs');

function parseArgs(argv) {
  const opts = {
    cmd: 'daemon',
    isolatedProfile: false,
    autoLaunch: true,
    wakeOnStart: true,
    userDataDir: null,
    port: null,
  };
  const positional = [];
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--isolated') opts.isolatedProfile = true;
    else if (a === '--no-launch') opts.autoLaunch = false;
    else if (a === '--no-restart-conflict') continue; // Always enforced.
    else if (a === '--no-wake') opts.wakeOnStart = false;
    else if (a === '--user-data-dir' && argv[i + 1]) opts.userDataDir = argv[++i];
    else if (a.startsWith('--user-data-dir=')) opts.userDataDir = a.slice(16);
    else if (a === '--port' && argv[i + 1]) opts.port = Number(argv[++i]);
    else if (a.startsWith('--port=')) opts.port = Number(a.slice(7));
    else if (!a.startsWith('-')) positional.push(a);
  }
  if (positional[0]) opts.cmd = positional[0];
  return opts;
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  if (opts.isolatedProfile) {
    const path = require('node:path');
    const { getDefaultManagedProfileDir } = require('../src/cdp/discovery.cjs');
    if (opts.port != null) throw new Error('An isolated profile must discover its own debug port');
    opts.userDataDir = path.resolve(opts.userDataDir || getDefaultManagedProfileDir());
    opts.codexHomeDir = path.join(opts.userDataDir, 'prism-test-home');
    opts.sessionsDir = path.join(opts.codexHomeDir, 'sessions');
    process.env.CODEX_HOME = opts.codexHomeDir;
  }

  require('../src/daemon/ownership.cjs').available(DEFAULT_CONFIG_PATH);
  if (opts.cmd === 'check') {
    const result = await probeOnce(opts);
    const { installed, baseline, comparison } = result.hostPackage;
    console.log(`孤星 v${require('../package.json').version} · 只读兼容性检查`);
    console.log(`Codex 安装包 ${installed || '未知'}  /  R9 实测基线 ${baseline}`);
    if (comparison === 'changed') console.log('版本与基线不同，以下只检查当前窗口结构，不代表完整兼容。');
    if (!result.windows?.length) console.log('未发现可检查的 Codex 窗口。此检查不会启动或重启 Codex。');
    for (const [i,w] of (result.windows || []).entries()) {
      const message = { READY:'结构通过', WAIT_COMPOSER:'请打开含输入框的会话后重试', LOADING:'页面加载中',
        UNREACHABLE:'窗口无响应', AMBIGUOUS_COMPOSER:'多个输入区，暂停挂载', ENGINE_UNSUPPORTED:'缺少浏览器能力' }[w.code];
      console.log(`窗口 ${i+1}：${message || '宿主结构不兼容，暂停挂载'} (${w.code}) · ${w.currentBundle?'当前版本已挂载':'未确认当前版本挂载'}`);
    }
    if (!result.ok) process.exitCode=1;
    return;
  }
  if (opts.cmd === 'status') {
    const bridge = await discoverActiveBridge(opts);
    const cfg = readConfig();
    console.log(
      JSON.stringify(
        {
          codexExecutable: findCodexExecutable(),
          configPath: DEFAULT_CONFIG_PATH,
          bridgeConnected: Boolean(bridge),
          lockedProfiles: detectLockedCodexProfiles(opts.userDataDir),
          lockedThreadFiles: detectLockedThreadWriterFiles(),
          bridge: bridge
            ? {
                port: bridge.port,
                userDataDir: bridge.userDataDir,
                browser: bridge.version?.Browser,
                eligiblePageCount: bridge.pages.length,
              }
            : null,
          telemetryMode: 'selected-thread-per-window',
          config: cfg,
        },
        null,
        2
      )
    );
    return;
  }

  if (opts.cmd === 'inject') {
    const res = await injectOnce(opts);
    console.log(JSON.stringify(res, null, 2));
    if (!res.ok) process.exitCode = 1;
    return;
  }

  if (opts.cmd === 'remove') {
    const res = await removeOnce(opts);
    console.log(JSON.stringify(res, null, 2));
    if (!res.ok) process.exitCode = 1;
    return;
  }

  if (opts.cmd === 'probe') {
    const res = await probeOnce(opts);
    console.log(JSON.stringify(res, null, 2));
    if (!res.ok) process.exitCode = 1;
    return;
  }

  if (opts.cmd === 'launch') {
    console.log('[codex-prism] Launching Codex Desktop with --remote-debugging-port=0 ...');
    const launched = await launchCodexWithBridge(opts);
    console.log(JSON.stringify({ ok: launched.ok, reason: launched.reason, reusedExisting: launched.reusedExisting }));
    if (!launched.ok) {
      process.exitCode = 1;
      return;
    }
    const injected = await injectOnce({ ...opts, userDataDir: launched.userDataDir, port: launched.bridge?.port });
    console.log('[codex-prism] Initial injection:', JSON.stringify(injected, null, 2));
    if (!injected.ok) process.exitCode = 1;
    return;
  }

  if (opts.cmd === 'daemon' || opts.cmd === 'watch') {
    const handle = startDaemon(opts);
    const shutdown = () => {
      handle.stop();
      process.exit(0);
    };
    process.on('SIGINT', shutdown);
    process.on('SIGTERM', shutdown);
    process.on('SIGHUP', shutdown);
    if (process.platform === 'win32') process.on('SIGBREAK', shutdown);
    return;
  }

  console.error(`Unknown command: ${opts.cmd}. Expected: daemon | inject | remove | launch | status | probe | check`);
  process.exitCode = 1;
}

main().catch((err) => {
  console.error('[codex-prism] Fatal:', err && err.stack ? err.stack : err);
  process.exitCode = 1;
});
