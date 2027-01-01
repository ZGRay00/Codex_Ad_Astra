/* Modified 2026-12-29 for Astra R15 from WSdzy/codex-prism @ 602c653; GPL-3.0-only. See NOTICE. */
'use strict';

// Content-hashed runtime payload compiler & delta expression builders (L3 module).
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { serializeJsonForEval } = require('../config/store.cjs');

const RUNTIME_DIR = path.resolve(__dirname, '..', 'runtime');

const {RUNTIME_SCRIPT_ORDER,plan,link}=require('./modules.cjs');

function sha256(str) {
  return crypto.createHash('sha256').update(str, 'utf8').digest('hex').slice(0, 16);
}

const { queryThread, queryLiveThread } = require('../telemetry/window-reader.cjs');
let cachedAssets, lastSignature;
const fonts = [
  ['AX-JB', 'jetbrains-mono-latin-wght-normal.woff2', '100 800'],
  ['AX-Saira', 'saira-latin-wdth-normal.woff2', '100 900'],
  ['AX-Tektur', 'tektur-latin-wdth-normal.woff2', '400 900'],
];
function loadRuntimeAssets(config) {
  const graph=plan(config);
  const {astra,styles,runtime,fragments,hud}=graph;
  const reading=graph.flags.reading ? ['astra-actions.js','astra-paper.js'] : [];
  const names=[...styles,...runtime,...fragments.map(k=>'astra-'+k+'.js'),...reading,...hud];
  if(astra)names.push(...fonts.map(([,n])=>'fonts/'+n));
  const file=n=>path.join(RUNTIME_DIR,n);
  const signature=names.map(name=>{
    const st=fs.statSync(file(name));
    return `${name}:${st.size}:${st.mtimeMs}:${st.ctimeMs}:${st.ino}`;
  }).join('|');
  if(lastSignature===signature)return cachedAssets;
  const read=name=>fs.readFileSync(file(name),'utf8');
  const pieces=new Map(fragments.map(part=>[part,read('astra-'+part+'.js')]));
  if(reading.length)pieces.set('reading',[pieces.get('reading'),...reading.map(read)].join('\n'));
  const scripts=runtime.map(name=>link(name,read(name),pieces));
  let css=styles.map(read).join('\n');
  if(astra){
    scripts.unshift('const astraHudCSS = '+serializeJsonForEval(hud.map(read).join('\n'))+';');
    for(const [family,name,weight] of fonts){
      const src=fs.readFileSync(file('fonts/'+name)).toString('base64');
      css += '\n@font-face{font-family:' + family + ';font-weight:' + weight + ';font-display:swap;src:url(data:font/woff2;base64,' + src + ') format("woff2")}';
    }
  }
  // A changed selector must also replace the function installed in a live window.
  const selector = astra ? queryLiveThread : queryThread;
  const hash = sha256([selector, css, ...scripts].join('\n/*---*/\n'));
  cachedAssets = { css, scripts, hash, astra, selector, graph, names };
  lastSignature = signature;
  return cachedAssets;
}

function buildFullMountExpression(assets, config, telemetry, daemon = false, openingHandled = false) {
  const cssJson = serializeJsonForEval(assets.css);
  const cfgJson = serializeJsonForEval(config);
  const telJson = serializeJsonForEval(telemetry);
  const hashJson = serializeJsonForEval(assets.hash);

  return `(() => {
    const prismStartup = ${!openingHandled} && !globalThis.__codexPrism;
    const restorePage = globalThis.__codexPrism?.activePanel?.();
    const restoreStudio = globalThis.__codexPrism?.isStudioOpen?.();
    if (globalThis.__codexPrism && typeof globalThis.__codexPrism.teardown === 'function') {
      try { globalThis.__codexPrism.teardown(); } catch {}
    }
    ${config.astraDrafts==='off'?`try { globalThis.sessionStorage?.removeItem('codex-prism:astra:drafts:v1'); } catch {}`:''}
    globalThis.__codexPrismSelectedThread = () => (${assets.selector});
    globalThis.__CODEX_PRISM_INIT_CONFIG__ = ${cfgJson};
    globalThis.__CODEX_PRISM_INIT_TELEMETRY__ = ${telJson};
    let st = document.getElementById('codex-prism-style');
    if (!st) {
      st = document.createElement('style');
      st.id = 'codex-prism-style';
      (document.head || document.documentElement).appendChild(st);
    }
    const nextCss = ${cssJson};
    if (st.textContent !== nextCss) st.textContent = nextCss;
    ${assets.scripts.join('\n;\n')}
    globalThis.__codexPrismBundleHash = ${hashJson};
    ${daemon ? 'globalThis.__codexPrism?.keepAlive?.();' : ''}
    if (restorePage && ${!!assets.astra}) globalThis.__codexPrism?.restorePanel?.(restorePage);
    else if (restoreStudio) globalThis.__codexPrism?.openStudio?.();
    // Never echo project history, usage or preferences over CDP on mount.
    return {mounted: Boolean(globalThis.__codexPrism && document.getElementById('codex-prism-host')),
      styleMounted: Boolean(document.getElementById('codex-prism-style'))};
  })()`;
}

function buildHealthCheckExpression(expectedHash) {
  return `(() => Boolean(
    globalThis.__codexPrism &&
    globalThis.__codexPrismBundleHash === ${serializeJsonForEval(expectedHash)} &&
    document.getElementById('codex-prism-style') &&
    document.getElementById('codex-prism-host')
  ))()`;
}

function buildConfigDeltaExpression(config) {
  return `(() => globalThis.__codexPrism?.updateConfig?.(${serializeJsonForEval(config)}) || false)()`;
}

function buildTelemetryDeltaExpression(telemetry) {
  return `(() => globalThis.__codexPrism?.updateTelemetry?.(${serializeJsonForEval(telemetry)}) || false)()`;
}

function buildTeardownExpression() {
  return `(() => {
    let ok = true;
    try { globalThis.__codexPrism?.teardown?.(); } catch { ok = false; }
    document.getElementById('codex-prism-style')?.remove();
    document.getElementById('codex-prism-host')?.remove();
    document.getElementById('codex-prism-mascot-stage')?.remove();
    document.getElementById('ag-prism-habitat-light-css')?.remove();
    document.querySelectorAll('.cx-prism-ripple-stage, .cx-prism-smooth-caret').forEach((n) => n.remove());
    document.querySelectorAll('.cx-prism-project-overview, .cx-prism-composer-rim, .cx-prism-astra-plate, .ax-mission[data-cx-prism-ignore], [data-cx-prism-flow-ui]').forEach(n => n.remove());
    for (const node of document.querySelectorAll('*')) {
      for (const attr of node.getAttributeNames()) {
        if (attr === 'data-cx-prism' || attr.startsWith('data-cx-prism-')) node.removeAttribute(attr);
      }
    }
    for (const key of ['__codexPrismBundleHash','__codexPrism','__codexPrismRpc','__codexPrismSelectedThread',
      '__CODEX_PRISM_INIT_CONFIG__','__CODEX_PRISM_INIT_TELEMETRY__','__cxMotionEngine','__agMotionEngine',
      '__cxVialCore','__agVialCore','__cxSmoothCaret','__agPrismSmoothCaret','__cxRippleHost','__cxRippleCore',
      'AstraStudio','__cxAstraMeter','__cxAstraSkin','__cxAstraDock','__cxWorkbench','AstraUsage','AstraCapsule','AstraFlow','AstraOrganizer','__agCsRippleCore','__cxDualMascotRig','__agDualMascotRig','__agPrismMascotArt']) delete globalThis[key];
    return Boolean(ok);
  })()`;
}

module.exports = {
  RUNTIME_DIR,
  RUNTIME_SCRIPT_ORDER,
  sha256,
  loadRuntimeAssets,
  buildFullMountExpression,
  buildHealthCheckExpression,
  buildConfigDeltaExpression,
  buildTelemetryDeltaExpression,
  buildTeardownExpression,
};
