'use strict';
const { execFile } = require('node:child_process');
const path = require('node:path');
const { buildHealthCheckExpression } = require('../daemon/bundle.cjs');
const BASELINE = '26.1218.6710.0'; // Last MSIX observed with the R9 desktop layout, not a version allowlist.
function packageInfo(value) {
  const installed = typeof value === 'string' && /^\d{1,5}(?:\.\d{1,5}){3}$/.test(value.trim()) ? value.trim() : null;
  return { installed, baseline: BASELINE, comparison: !installed ? 'unknown' : installed === BASELINE ? 'baseline' : 'changed' };
}
function installedVersion() {
  if (process.platform !== 'win32' || !process.env.SystemRoot) return Promise.resolve(null);
  const ps = path.join(process.env.SystemRoot, 'System32/WindowsPowerShell/v1.0/powershell.exe');
  return new Promise(resolve => execFile(ps, ['-NoLogo','-NoProfile','-NonInteractive','-Command',
    '(Get-AppxPackage -Name OpenAI.Codex -ErrorAction Stop | Select-Object -First 1).Version'],
    { windowsHide: true, timeout: 5000, maxBuffer: 4096 }, (error, text) => resolve(error ? null : text)));
}
function createVersionCache(query = installedVersion, clock = Date.now) {
  let current = packageInfo(null), pending, next = -Infinity;
  return {
    get: () => current,
    refresh() {
      if (pending) return pending;
      if (clock() < next) return Promise.resolve(current);
      pending = Promise.resolve().then(query).catch(() => null).then(value => {
        current = packageInfo(value);
        next = clock() + 600000;
        pending = null;
        return current;
      });
      return pending;
    },
  };
}
// Serialized into the main world. No text, URL, DOM node or title leaves the page.
function contract(astra, capture) {
  const u = new URL(location.href);
  const allowed = !u.username && !u.password && !u.port && (
    (u.protocol === 'app:' && u.host === '-' && /^\/(?:index\.html|(?:local|thread|threads|c|conversation)\/[a-f0-9-]{36})?$/i.test(u.pathname)) ||
    (u.protocol === 'codex-frame:' && u.host === 'prod' && /^\/desktop-frame\/(?:index\.html)?$/.test(u.pathname)));
  if (!allowed) return 'OUTSIDE_HOST';
  if (!document.body || document.readyState === 'loading') return 'LOADING';
  if (!globalThis.ResizeObserver || !globalThis.MutationObserver || !globalThis.HTMLElement?.prototype?.showPopover || !globalThis.CSS?.supports('selector(:has(*))')) return 'ENGINE_UNSUPPORTED';
  const editors = [...document.querySelectorAll('[class*="ComposerLayoutRoot"] .ProseMirror[contenteditable="true"]')]
    .filter(el => el.getClientRects().length && !el.closest('[inert], [aria-hidden="true"], [role="dialog"], dialog'));
  if (!editors.length) return 'WAIT_COMPOSER';
  if (editors.length !== 1) return 'AMBIGUOUS_COMPOSER';
  const root = editors[0].closest('[class*="ComposerLayoutRoot"]');
  if (!root?.closest('main, [role="main"]')) return 'NO_MAIN';
  const footer = root.querySelector('[class*="ComposerLayoutFooter"]');
  if (!footer?.querySelector('button')) return 'NO_ACTIONS';
  if (!astra && !footer.querySelector('[class*="FooterActions"].ms-auto, .ms-auto button:is([type="submit"], .bg-composer-primary)')) return 'NO_DOCK';
  capture?.(root); // Local to the renderer; never serialize a DOM node over CDP.
  return 'READY';
}
const test = astra => `(${contract})(${!!astra})`;
function inspectExpression(assets, daemon = false, diagnostic = false) {
  return `/*prism:inspect*/(() => {
    let root;
    const code=(${contract})(${!!assets.astra},node=>{root=node});
    const owned=code!=='OUTSIDE_HOST' && !!(globalThis.__codexPrism || document.getElementById('codex-prism-style'));
    ${daemon ? `const current=owned && !!globalThis.__codexPrism && globalThis.__codexPrismBundleHash===${JSON.stringify(assets.hash)} && !!document.getElementById('codex-prism-style');
    if(current && (code==='WAIT_COMPOSER' || code==='AMBIGUOUS_COMPOSER')) {
      const rail=document.getElementById('codex-prism-host');
      const covered=code==='WAIT_COMPOSER' && !!rail?.closest('[inert], [aria-hidden="true"]') &&
        !!document.querySelector('[role="dialog"], dialog[open], [aria-modal="true"]');
      return {code,owned,retain:true,covered};
    }
    if(current && code==='READY') globalThis.__codexPrism.reconcileLayout?.(root);` : ''}
    if(code!=='READY')return {code,owned};
    const healthy=${buildHealthCheckExpression(assets.hash)};
    ${daemon ? 'if (healthy) globalThis.__codexPrism.keepAlive?.();' : ''}
    return {code,owned,id:${diagnostic ? 'null' : assets.selector},healthy};
  })()`;
}
function checked(expression, astra) {
  return `(${test(astra)} === 'READY' ? (${expression}) : null)`;
}
function validInspection(r) {
  return r?.code === 'READY' && typeof r.healthy === 'boolean' &&
    (r.id === null || typeof r.id === 'string' && /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(r.id));
}
// Per-target breaker survives lost sockets. Renderer reload loops count even if the
// individual mounts report success; normal user-directed theme switches do not.
function recovery(clock = Date.now) {
  let attempts = 0, until = 0, mounts = [], hash;
  return {
    ready: () => clock() >= until,
    fail() { const delay = Math.min(60000, 1000 * 2 ** Math.min(6,attempts++)); until = clock()+delay; return delay; },
    success() { attempts = until = 0; },
    mount(next) {
      const now = clock();
      mounts = next === hash ? mounts.filter(at => now - at < 30000) : [];
      hash = next;
      if (mounts.length >= 3) { until = now + 30000; return false; }
      mounts.push(now); return true;
    },
  };
}
module.exports={contract,createVersionCache,packageInfo,inspectExpression,validInspection,checked,recovery};
