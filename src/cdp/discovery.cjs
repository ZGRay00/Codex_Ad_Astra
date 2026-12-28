/* Modified 2026-12-28 for Astra R10.1 from WSdzy/codex-prism @ 602c653; GPL-3.0-only. See NOTICE. */
'use strict';

// Pure filesystem + loopback HTTP discovery for Codex Desktop DevTools bridge (0 WMI / 0 PowerShell).
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { getBrowserVersion, listCodexPages, validSocket } = require('./transport.cjs');

function getDefaultManagedProfileDir() {
  return path.join(os.homedir(), '.codex-prism', 'codex-profile');
}

function getNativeWindowsAliasUserDataDir() {
  const appData = process.env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming');
  // Inside the OpenAI.Codex MSIX container, KnownFolder RoamingAppData maps transparently to
  // %LOCALAPPDATA%\Packages\OpenAI.Codex_*\LocalCache\Roaming\Codex\web\Codex — aligning
  // `chatgpt-desktop.exe` with the exact same SingletonLock as the Windows Start Menu shortcut.
  return path.join(appData, 'Codex', 'web', 'Codex');
}

function getCandidateUserDataDirs(explicitDir) {
  const dirs = [];
  const push = (d) => {
    if (d && typeof d === 'string') {
      const norm = path.resolve(d);
      if (!dirs.includes(norm)) dirs.push(norm);
    }
  };
  const pushWithSubdirs = (d) => {
    if (!d || typeof d !== 'string') return;
    const norm = path.resolve(d);
    const lower = norm.toLowerCase();
    if (
      lower.endsWith(path.join('web', 'codex')) ||
      lower.endsWith(path.join('web', 'chatgpt-desktop'))
    ) {
      push(norm);
      return;
    }
    // Primary native Start Menu MSIX partition (`web/Codex`) first, then alias fallback (`web/chatgpt-desktop`).
    push(path.join(norm, 'web', 'Codex'));
    push(path.join(norm, 'web', 'chatgpt-desktop'));
    push(norm);
  };
  if (explicitDir) pushWithSubdirs(explicitDir);
  if (process.env.CODEX_PRISM_USER_DATA_DIR) pushWithSubdirs(process.env.CODEX_PRISM_USER_DATA_DIR);

  const home = os.homedir();
  const localAppData = process.env.LOCALAPPDATA || path.join(home, 'AppData', 'Local');
  const appData = process.env.APPDATA || path.join(home, 'AppData', 'Roaming');

  if (process.platform === 'win32') {
    const pkgRoot = path.join(localAppData, 'Packages');
    if (fs.existsSync(pkgRoot)) {
      try {
        for (const entry of fs.readdirSync(pkgRoot)) {
          if (/^OpenAI\.Codex_/i.test(entry)) {
            pushWithSubdirs(path.join(pkgRoot, entry, 'LocalCache', 'Roaming', 'Codex'));
            pushWithSubdirs(path.join(pkgRoot, entry, 'LocalCache', 'Local', 'Codex'));
          }
        }
      } catch {}
    }
    pushWithSubdirs(path.join(appData, 'Codex'));
    pushWithSubdirs(path.join(localAppData, 'Codex'));
  } else if (process.platform === 'darwin') {
    pushWithSubdirs(path.join(home, 'Library', 'Application Support', 'Codex'));
  } else {
    pushWithSubdirs(path.join(process.env.XDG_CONFIG_HOME || path.join(home, '.config'), 'Codex'));
  }
  // The managed smoke-test profile must not be discovered by the normal launcher.
  return dirs;
}

function isFileLocked(filePath) {
  try {
    // A sharing violation may also hide a file from existsSync. Probe it directly.
    const fd = fs.openSync(filePath, 'r');
    try { fs.readSync(fd, Buffer.alloc(1), 0, 1, 0); } finally { fs.closeSync(fd); }
    return false;
  } catch (err) {
    return Boolean(err && (err.code === 'EBUSY' || err.code === 'EPERM' || err.code === 'EACCES'));
  }
}

function detectLockedCodexProfiles(explicitDir) {
  const locked = [];
  for (const dir of getCandidateUserDataDirs(explicitDir)) {
    const winLock = path.join(dir, 'lockfile');
    if (isFileLocked(winLock)) {
      locked.push(dir);
    }
  }
  return locked;
}

function detectLockedThreadWriterFiles(codexHomeDir) {
  const base = codexHomeDir || process.env.CODEX_HOME || path.join(os.homedir(), '.codex');
  const lockDir = path.join(base, 'thread-writer-locks');
  const held = [];
  try {
    if (!fs.existsSync(lockDir)) return held;
    for (const name of fs.readdirSync(lockDir)) {
      if (!name.endsWith('.lock') || name === '.coordination.lock') continue;
      const full = path.join(lockDir, name);
      if (isFileLocked(full)) held.push(full);
    }
  } catch {}
  return held;
}

function buildLaunchCommand(options = {}) {
  const exe = options.exePath || findCodexExecutable();
  if (!exe) {
    throw new Error('Could not locate Codex executable (`chatgpt-desktop.exe` / `Codex.exe`).');
  }
  const args = [];
  let discoveryUserDataDir = null;
  let createHostDir = null;
  let launchUserDataDirArg = null;

  if (options.isolatedProfile) {
    const dir = options.userDataDir || getDefaultManagedProfileDir();
    launchUserDataDirArg = dir;
    discoveryUserDataDir = dir;
    createHostDir = dir;
  } else if (options.userDataDir) {
    launchUserDataDirArg = options.userDataDir;
    discoveryUserDataDir = options.userDataDir;
    createHostDir = options.userDataDir;
  } else if (process.platform === 'win32' && /chatgpt-desktop\.exe$/i.test(exe)) {
    // Force the MSIX alias onto the exact `web\Codex` profile used by the Start Menu tile
    // so two competing Codex instances (`web\chatgpt-desktop` vs `web\Codex`) can never coexist.
    launchUserDataDirArg = getNativeWindowsAliasUserDataDir();
    discoveryUserDataDir = null;
    createHostDir = null;
  }

  if (launchUserDataDirArg) {
    args.push(`--user-data-dir=${launchUserDataDirArg}`);
  }
  if (options.enableBridge !== false) {
    args.push('--remote-debugging-port=0');
  }

  return {
    exe,
    args,
    launchUserDataDirArg,
    discoveryUserDataDir,
    createHostDir,
  };
}

function parsePortFile(portFilePath) {
  try {
    if (!fs.existsSync(portFilePath)) return null;
    const lines = fs.readFileSync(portFilePath, 'utf8').trim().split(/\r?\n/);
    const port = Number(lines[0]);
    if (!Number.isInteger(port) || port <= 0 || port > 65535) return null;
    return { port, wsPath: lines[1] || '', portFilePath };
  } catch {
    return null;
  }
}

async function checkBridge(port, expectedPath) {
  if (!Number.isInteger(port) || port <= 0 || port > 65535) return null;
  const version = await getBrowserVersion(port);
  if (!version || !validSocket(version.webSocketDebuggerUrl, port, 'browser')) return null;
  if (expectedPath && new URL(version.webSocketDebuggerUrl).pathname !== expectedPath) return null;
  const pages = await listCodexPages(port).catch(() => []);
  return pages.length ? { port, version, pages } : null;
}

async function discoverActiveBridge(options = {}) {
  if (options.port != null) {
    const bridge = await checkBridge(Number(options.port));
    return bridge && { ...bridge, source: 'explicit-port' };
  }
  const dir = options.userDataDir || (options.isolatedProfile && getDefaultManagedProfileDir());
  const dirs = dir ? [path.resolve(dir)] : getCandidateUserDataDirs();
  for (const userDataDir of dirs) {
    const parsed = parsePortFile(path.join(userDataDir, 'DevToolsActivePort'));
    if (!parsed?.wsPath) continue;
    const bridge = await checkBridge(parsed.port, parsed.wsPath);
    if (bridge) return { ...bridge, portFilePath: parsed.portFilePath, userDataDir, source: 'DevToolsActivePort' };
  }
  return null;
}

function fileOrAliasExists(p) {
  if (!p) return false;
  try {
    fs.lstatSync(p);
    return true;
  } catch {
    return false;
  }
}

function findCodexExecutable() {
  if (process.env.CODEX_PRISM_EXE && fileOrAliasExists(process.env.CODEX_PRISM_EXE)) {
    return process.env.CODEX_PRISM_EXE;
  }
  if (process.platform === 'win32') {
    const localAppData = process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local');
    const aliasExe = path.join(localAppData, 'Microsoft', 'WindowsApps', 'chatgpt-desktop.exe');
    if (fileOrAliasExists(aliasExe)) return aliasExe;
    const directExe = path.join(localAppData, 'Programs', 'OpenAI', 'Codex', 'Codex.exe');
    if (fileOrAliasExists(directExe)) return directExe;
  } else if (process.platform === 'darwin') {
    const macApp = '/Applications/Codex.app/Contents/MacOS/Codex';
    if (fileOrAliasExists(macApp)) return macApp;
  }
  return null;
}

module.exports = {
  getDefaultManagedProfileDir,
  getNativeWindowsAliasUserDataDir,
  getCandidateUserDataDirs,
  isFileLocked,
  detectLockedCodexProfiles,
  detectLockedThreadWriterFiles,
  buildLaunchCommand,
  parsePortFile,
  discoverActiveBridge,
  findCodexExecutable,
};
