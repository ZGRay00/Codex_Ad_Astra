'use strict';
// Windowless desktop companion. The GUI owns stdin; no network control listener.
const fs = require('node:fs');
const path = require('node:path');
const { startDaemon, launchCodexWithBridge, wakeExistingCodexWindow } = require('../src/daemon/service.cjs');
const { discoverActiveBridge } = require('../src/cdp/discovery.cjs');
const { DEFAULT_CONFIG_PATH } = require('../src/config/store.cjs');
const lock = path.join(path.dirname(DEFAULT_CONFIG_PATH), '.daemon.pid');
const options = { triggerSingletonWake: false, log() {} };
async function main() {
  require('../src/daemon/ownership.cjs').available(DEFAULT_CONFIG_PATH);
  if (fs.existsSync(lock)) {
    const pid = Number(fs.readFileSync(lock, 'utf8').trim());
    if (!Number.isSafeInteger(pid) || pid <= 0) return 3;
    try { process.kill(pid, 0); } catch { return 3; } // PID existence only, never terminate
    const bridge = await discoverActiveBridge();
    if (bridge) await wakeExistingCodexWindow(bridge, options);
    else if (!(await launchCodexWithBridge(options)).ok) return 2;
    return 0;
  }
  const daemon = startDaemon({ ...options, log(label, detail) {
    if (label === 'Auto-launch note:') {
      process.stdout.write(String(detail).startsWith('CODEX_BUSY') ? 'BUSY\n' : 'FAILED\n');
      process.stdin.destroy();
    }
  } });
  const close = () => { daemon.stop(); process.exit(0); };
  process.stdin.on('data', close).on('end', close);
  return undefined;
}
main().then(code => { if (code !== undefined) process.exitCode = code; }, e => {
  process.exitCode = e.code === 'EEXIST' ? 0 : 1;
});
