/* Modified 2026-12-29 for Astra R15 from WSdzy/codex-prism @ 602c653; GPL-3.0-only. See NOTICE. */
// Codex Prism Browser Runtime & Shadow-DOM Optical Studio (GPL-3.0-only)
// Derived & adapted on 2026-12-08 from Obsidian Prism by RMvdesi (https://github.com/RMvdesi/obsidian-prism).
// Pure DOM API construction (Trusted-Types safe), 0fps idle sleep on settled water vial/ripple, full teardown support.
// 2026-12-08: Dock the context vial in the Codex composer, with a usage popover and pointer-reactive rim.
// 2026-12-08: Show remaining context in the composer and draw the full-size vial inside usage details.

(function (G) {
  'use strict';
  if (!G || typeof document === 'undefined') return;

  const PRISM_VERSION = '1.0.6';
  const HOST_ID = 'codex-prism-host';
  const STYLE_ID = 'codex-prism-style';
  const MASCOT_STAGE_ID = 'codex-prism-mascot-stage';
  const SVG_NS = 'http://www.w3.org/2000/svg';

  const I18N = {
    'zh-CN': {
      title: 'Codex Prism 光学工作台',
      subtitle: '黑曜棱镜 · 浅水涟漪 · 平滑光标 · 像素萌宠',
      context: '上下文水瓶',
      cached: '上次缓存命中',
      sessionTotal: '本会话累计', output: '上次输出', reasoning: '其中推理',
      snapshot: '用量快照', quotaSnapshot: '账户配额快照', performanceMode: '性能档位',
      remaining: '预计剩余上下文',
      left: '剩余',
      used: '上次输入 / 上限',
      reset: '重置',
      quotaRemaining: '可用配额',
      quotaUnavailable: '暂无配额数据',
      quota5h: '5h 配额',
      quota7d: '7d 配额',
      noTelemetry: '等待会话遥测...',
      streaming: '推理流式传输中',
      palette: '光学调色板',
      lightPreset: '日间晶体预设',
      themeOverride: '明暗模式',
      accentTone: '棱镜强调色',
      motionLevel: '弹簧动效档位',
      opticalGlass: '光学毛玻璃与高光',
      backgroundEffects: '背景动效',
      rippleMode: '背景样式',
      rippleScope: '背景显示位置',
      smoothCaret: '平滑打字光标',
      mascot: '像素吉祥物剧场',
      cornerStyle: '圆角几何',
      vialModule: '浅水遥测水瓶',
      streamFeather: '消息丝绒入场',
      language: '面板语言',
      sloshBtn: '激起水花',
      theaterBtn: '萌宠剧场',
      stackBtn: '叠叠乐',
      resetBtn: '恢复默认',
      creditsLead: '基于',

      opts: {
        obsidian: '黑曜', warm: '暖碳', host: '原生',
        crystal: '冰晶', alabaster: '雪花石',
        auto: '跟随', dark: '深色', light: '浅色',
        cobalt: '钴蓝', iris: '鸢尾', amber: '琥珀', mono: '钛灰', follow: '原生',
        ultra: '极境', standard: '标准', subtle: '克制', off: '关闭',
        on: '开启', compact: '紧凑', glow: '仅天幕', home: '仅首页', all: '首页和聊天',
        quad: '四宠', 'quad-minis': '四宠+蟹群', crab: '双宠', minis: '双宠+蟹群', dragon: '小龙',
        performance: '性能优先', quality: '画质优先', sharp: '锐利', balanced: '均衡', soft: '柔和',
        'zh-CN': '中文', en: 'EN',
      },
    },
    en: {
      title: 'Codex Prism Optical Studio',
      subtitle: 'Optical UI · Water Ripple · Caret · Mascots',
      context: 'Context Vial',
      cached: 'Last cache hit',
      sessionTotal: 'Session total', output: 'Last output', reasoning: 'Reasoning included',
      snapshot: 'Usage snapshot', quotaSnapshot: 'Account quota snapshot', performanceMode: 'Performance mode',
      remaining: 'Est. context remaining',
      left: 'Left',
      used: 'Last input / limit',
      reset: 'Reset',
      quotaRemaining: 'Quota remaining',
      quotaUnavailable: 'Quota data unavailable',
      quota5h: '5h Quota',
      quota7d: '7d Quota',
      noTelemetry: 'Waiting for session telemetry...',
      streaming: 'Streaming active turn',
      palette: 'Optical Palette',
      lightPreset: 'Daylight Crystal',
      themeOverride: 'Appearance Mode',
      accentTone: 'Prism Accent',
      motionLevel: 'Spring Motion Tier',
      opticalGlass: 'Optical Glass & Rim',
      backgroundEffects: 'Background effects',
      rippleMode: 'Background style',
      rippleScope: 'Show background on',
      smoothCaret: 'Smooth Typing Caret',
      mascot: 'Pixel Mascots',
      cornerStyle: 'Corner Geometry',
      vialModule: 'Shallow-Water Vial',
      streamFeather: 'Velvet Turn Entry',
      language: 'Language',
      sloshBtn: 'Slosh Vial',
      theaterBtn: 'Pet Duet',
      stackBtn: 'Totem Stack',
      resetBtn: 'Reset',
      creditsLead: 'Adapted from',

      opts: {
        obsidian: 'Obsidian', warm: 'Warm', host: 'Host',
        crystal: 'Crystal', alabaster: 'Alabaster',
        auto: 'Auto', dark: 'Dark', light: 'Light',
        cobalt: 'Cobalt', iris: 'Iris', amber: 'Amber', mono: 'Mono', follow: 'Host',
        ultra: 'Ultra', standard: 'Standard', subtle: 'Subtle', off: 'Off',
        on: 'On', compact: 'Compact', glow: 'Glow', home: 'Home only', all: 'Home and chats',
        quad: 'Quad', 'quad-minis': 'Quad+Minis', crab: 'Dual', minis: 'Dual+Minis', dragon: 'Dragon',
        performance: 'Performance', quality: 'Quality', sharp: 'Sharp', balanced: 'Balanced', soft: 'Soft',
        'zh-CN': '中文', en: 'EN',
      },
    },
  };

  const HUD_CSS = `
    :host {
      all: initial;
      position: fixed;
      z-index: 2147483000;
      top: 92px;
      right: 16px;
      font-family: Inter, "Segoe UI Variable", "PingFang SC", "Microsoft YaHei UI", system-ui, sans-serif;
      color: var(--p-fg, #f2f4f9);
      user-select: none;
      pointer-events: none;
    }
    :host([data-docked]) {
      position: static;
      flex: 0 0 auto;
      margin-inline-end: 6px;
    }
    .wrap {
      display: flex;
      flex-direction: column;
      align-items: flex-end;
      gap: 0;
      pointer-events: none;
    }
    .capsule {
      pointer-events: auto;
      display: flex;
      align-items: center;
      gap: 6px;
      height: 28px;
    }
    .vial-box {
      display: flex;
      align-items: center;
      gap: 7px;
      height: 28px;
      padding: 0 8px;
      border: 1px solid var(--p-bd);
      border-radius: 999px;
      background: var(--p-btn);
      color: var(--p-fg);
      cursor: pointer;
      font-family: inherit;
    }
    .vial-box:hover { background: var(--p-btn-h); }
    .inline-cache {
      border-inline-start: 1px solid var(--p-bd);
      padding-inline-start: 7px;
      color: var(--p-sub);
      font-size: 10px;
      white-space: nowrap;
    }
    canvas.vial-cv {
      display: block;
      width: 96px;
      height: 220px;
      cursor: grab;
    }
    .capsule[data-mode="compact"] .inline-cache,
    :host([data-narrow]) .inline-cache { display: none; }
    .capsule[data-mode="off"] .vial-box,
    :host(:not([data-docked])) .vial-box { display: none; }
    .badge {
      font-size: 10px;
      font-weight: 600;
      letter-spacing: 0.04em;
      text-transform: uppercase;
      color: var(--p-acc, #5b9bff);
      display: flex;
      align-items: center;
      gap: 5px;
    }
    .dot {
      width: 6px;
      height: 6px;
      border-radius: 50%;
      background: var(--p-acc, #5b9bff);
      box-shadow: 0 0 8px var(--p-acc, #5b9bff);
    }
    .dot[data-stream="1"] {
      background: #34d399;
      box-shadow: 0 0 10px #34d399;
      animation: pulse 1.1s ease-in-out infinite;
    }
    @keyframes pulse { 50% { transform: scale(1.38); opacity: 0.65; } }
    .tok-main {
      font-size: 11px;
      font-weight: 650;
      font-variant-numeric: tabular-nums;
      letter-spacing: -0.01em;
      color: var(--p-fg, #f2f4f9);
      white-space: nowrap;
    }
    .sub-row {
      font-size: 11px;
      color: var(--p-sub, rgba(226, 232, 245, 0.66));
      font-variant-numeric: tabular-nums;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .quotas { display: grid; gap: 8px; }
    .q-row {
      display: grid;
      grid-template-columns: auto 1fr auto;
      align-items: center;
      gap: 3px 7px;
      font-size: 11px;
      color: var(--p-sub, rgba(226, 232, 245, 0.66));
      font-variant-numeric: tabular-nums;
    }
    .q-pct { color: var(--p-fg); font-weight: 630; }
    .q-reset { grid-column: 1 / -1; font-size: 10px; }
    .q-bar {
      flex: 1;
      height: 4px;
      border-radius: 999px;
      background: var(--p-track, rgba(255, 255, 255, 0.1));
      overflow: hidden;
    }
    .q-fill {
      height: 100%;
      border-radius: 999px;
      background: linear-gradient(90deg, var(--p-acc, #5b9bff), var(--p-iris, #a58af8));
      transition: width 0.35s cubic-bezier(0.16, 1, 0.3, 1);
    }
    .icon-btn {
      pointer-events: auto;
      appearance: none;
      border: 1px solid transparent;
      background: var(--p-btn, rgba(255, 255, 255, 0.06));
      color: var(--p-fg, #f2f4f9);
      width: 26px;
      height: 26px;
      border-radius: 999px;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      cursor: pointer;
      padding: 0;
      transition: background 0.15s ease, transform 0.15s cubic-bezier(0.22, 1.22, 0.36, 1), border-color 0.15s ease;
    }
    .icon-btn:hover {
      background: var(--p-btn-h, rgba(255, 255, 255, 0.14));
      border-color: var(--p-bd, rgba(214, 228, 255, 0.22));
    }
    .icon-btn:active { transform: scale(0.92); }
    .icon-btn[data-update] { position:relative }
    .icon-btn[data-update]::after { content:''; position:absolute; top:0; right:0; width:7px; height:7px; border-radius:50%; background:#f43f54; box-shadow:0 0 0 1px var(--ax-elev,var(--p-bg-solid)) }
    .prism-release { flex:none; min-width:0; font:500 12px/1.55 var(--ax-label,system-ui); color:var(--ax-ink,var(--p-fg)); padding:5px 8px; background:var(--p-btn); border-radius:9px; overflow-wrap:anywhere }
    .prism-release summary { cursor:pointer; font-weight:600; padding:2px 0 }
    .prism-release .release-actions { display:flex; flex-wrap:wrap; gap:6px; margin:6px 0 }
    .prism-release .release-actions>* { flex:0 1 auto; font-size:12px; color:inherit; text-decoration:none }
    .prism-release .release-actions>a:first-of-type { background:var(--ax-rowActiveBg,var(--p-seg-act)); color:var(--ax-rowActiveInk,var(--p-fg)) }
    .prism-release p { margin:5px 0; white-space:pre-wrap; max-height:104px; overflow:auto; user-select:text }
    .prism-release small { display:block; font-size:11px; color:var(--ax-ink2,var(--p-fg)) }
    .drawer {
      pointer-events: auto;
      position: fixed;
      inset: auto;
      margin: 0;
      box-sizing: border-box;
      width: min(326px, calc(100vw - 16px));
      overflow-y: auto;
      padding: 14px;
      border-radius: 20px;
      background: var(--p-bg-solid, rgba(14, 17, 25, 0.94));
      border: 1px solid var(--p-bd, rgba(214, 228, 255, 0.18));
      box-shadow:
        inset 0 1px 0 var(--p-spec, rgba(255, 255, 255, 0.14)),
        0 24px 56px -14px rgba(0, 0, 0, 0.68),
        0 4px 14px -4px rgba(0, 0, 0, 0.35);
      backdrop-filter: blur(26px) saturate(1.35);
      display: none;
      flex-direction: column;
      gap: 10px;
    }
    .drawer:popover-open { display: flex; }
    .usage {
      width: min(356px, calc(100vw - 16px));
      color: var(--p-fg);
      gap: 12px;
    }
    .usage-grid {
      display: grid;
      grid-template-columns: 100px minmax(0, 1fr);
      gap: 14px;
      align-items: center;
    }
    .vial-stage {
      display: grid;
      place-items: center;
      border-radius: 12px;
      border: 1px solid var(--p-bd-soft);
      background: radial-gradient(ellipse at 48% 65%, var(--p-seg-act), transparent 72%), var(--p-track);
    }
    .context-metrics { display: grid; gap: 8px; min-width: 0; margin: 0; }
    .context-metrics dt { color: var(--p-sub); font-size: 11px; }
    .context-metrics dd { margin: 0; font-size: 12px; font-variant-numeric: tabular-nums; }
    .context-metrics .context-left { color: var(--p-acc); font-size: 23px; font-weight: 650; }
    .context-bar { display: flex; height: 5px; border-radius: 99px; background: var(--p-track); overflow: hidden; }
    .context-bar span:first-child { background: var(--p-acc); }
    .context-bar span:last-child { background: var(--p-iris); }
    .usage-quotas { padding-top: 8px; border-top: 1px solid var(--p-bd-soft); }
    .usage [hidden], .vial-box [hidden] { display: none; }
    .drawer::-webkit-scrollbar { width: 5px; }
    .drawer::-webkit-scrollbar-thumb { background: var(--p-bd, rgba(255,255,255,0.2)); border-radius: 99px; }
    .d-head {
      display: flex;
      align-items: center;
      justify-content: space-between;
      padding-bottom: 8px;
      border-bottom: 1px solid var(--p-bd-soft, rgba(214, 228, 255, 0.09));
    }
    .d-title { font-size: 13px; font-weight: 650; }
    .d-sub { font-size: 10.5px; color: var(--p-sub, rgba(226, 232, 245, 0.62)); margin-top: 2px; }
    .background-switch {
      display: flex;
      align-items: center;
      justify-content: space-between;
      padding: 7px 9px;
      border: 1px solid var(--p-bd-soft);
      border-radius: 10px;
      background: var(--p-btn);
      color: var(--p-fg);
      font: inherit;
      font-size: 12px;
      cursor: pointer;
    }
    .background-switch:hover { background: var(--p-btn-h); }
    .switch-track {
      display: flex;
      align-items: center;
      box-sizing: border-box;
      width: 30px;
      height: 17px;
      padding: 2px;
      border: 1px solid var(--p-bd);
      border-radius: 99px;
      background: var(--p-track);
    }
    .switch-track::after {
      content: "";
      width: 11px;
      height: 11px;
      border-radius: 50%;
      background: var(--p-fg);
    }
    .background-switch[aria-checked="true"] .switch-track {
      justify-content: flex-end;
      background: var(--p-seg-act);
    }
    .sec { display: flex; flex-direction: column; gap: 4px; }
    .sec-lbl { font-size: 11px; font-weight: 550; color: var(--p-sub, rgba(226, 232, 245, 0.72)); }
    .seg {
      display: flex;
      flex-wrap: wrap;
      gap: 4px;
      padding: 3px;
      border-radius: 11px;
      background: var(--p-track, rgba(255, 255, 255, 0.055));
    }
    .seg-btn {
      flex: 1 1 auto;
      min-width: 44px;
      appearance: none;
      border: 0;
      border-radius: 8px;
      padding: 5px 6px;
      font-size: 11px;
      font-weight: 550;
      font-family: inherit;
      color: var(--p-sub, rgba(226, 232, 245, 0.74));
      background: transparent;
      cursor: pointer;
      transition: background 0.14s ease, color 0.14s ease, transform 0.14s cubic-bezier(0.22, 1.22, 0.36, 1);
    }
    .seg-btn:hover { color: var(--p-fg, #fff); }
    .seg-btn[aria-pressed="true"] {
      background: var(--p-seg-act, rgba(91, 155, 255, 0.22));
      color: var(--p-fg, #fff);
      box-shadow: inset 0 1px 0 var(--p-spec, rgba(255,255,255,0.14)), 0 1px 3px rgba(0,0,0,0.2);
    }
    .act-row { display: flex; flex-wrap: wrap; gap: 6px; padding-top: 4px; }
    .act-btn {
      flex: 1 1 68px;
      appearance: none;
      border: 1px solid var(--p-bd-soft, rgba(214, 228, 255, 0.12));
      background: var(--p-btn, rgba(255, 255, 255, 0.06));
      color: var(--p-fg, #f2f4f9);
      border-radius: 10px;
      padding: 6px 7px;
      font-size: 11px;
      font-weight: 550;
      font-family: inherit;
      cursor: pointer;
      transition: background 0.15s ease, transform 0.14s ease;
    }
    .act-btn:hover { background: var(--p-btn-h, rgba(255, 255, 255, 0.13)); }
    .act-btn:active { transform: scale(0.96); }
    button:focus-visible {
      outline: 2px solid var(--p-acc, #5b9bff);
      outline-offset: 2px;
    }
    .credits {
      font-size: 10px;
      line-height: 1.45;
      color: var(--p-sub, rgba(226, 232, 245, 0.52));
      padding-top: 8px;
      border-top: 1px solid var(--p-bd-soft, rgba(214, 228, 255, 0.08));
    }
  `;

  function el(tag, cls, text) {
    const node = document.createElement(tag);
    if (cls) node.className = cls;
    if (text !== undefined) node.textContent = text;
    return node;
  }

  function mkPrismSvg() {
    const svg = document.createElementNS(SVG_NS, 'svg');
    svg.setAttribute('viewBox', '0 0 20 20');
    svg.setAttribute('width', '14');
    svg.setAttribute('height', '14');
    svg.setAttribute('fill', 'none');
    const poly = document.createElementNS(SVG_NS, 'polygon');
    poly.setAttribute('points', '10,2.2 17.6,15.8 2.4,15.8');
    poly.setAttribute('stroke', 'currentColor');
    poly.setAttribute('stroke-width', '1.65');
    poly.setAttribute('stroke-linejoin', 'round');
    const line = document.createElementNS(SVG_NS, 'line');
    line.setAttribute('x1', '10');
    line.setAttribute('y1', '2.4');
    line.setAttribute('x2', '12.9');
    line.setAttribute('y2', '15.8');
    line.setAttribute('stroke', 'currentColor');
    line.setAttribute('stroke-width', '1.2');
    line.setAttribute('stroke-opacity', '0.65');
    svg.appendChild(poly);
    svg.appendChild(line);
    return svg;
  }

  function fmtTokens(n) {
    const v = Number(n) || 0;
    if (v >= 1e6) return (v / 1e6).toFixed(2).replace(/\.?0+$/, '') + 'M';
    if (v >= 1e3) return (v / 1e3).toFixed(1).replace(/\.0$/, '') + 'K';
    return String(Math.round(v));
  }

  // Note: pre-existing instance teardown runs in bundle bootstrap prior to style mounting.

  // Each bundle has exactly one skin. Changing skins asks the daemon to replace
  // assets, rather than starting both background engines in the same window.
  const astra = Boolean(G.__cxAstraSkin);
  const panel = astra ? G.__cxAstraDock?.makePanel() : null;
  let cfg = Object.assign({
    workspaceSkin: 'classic', astraMission: 'on', astraOrbit: 'on', astraIntensity: 'normal', astraFps: '30', astraPalette:'original', astraGlass:'solid',
    astraAlerts:'app', astraCapsule:'on', astraFocus:'on', astraDrafts:'off', astraReading:'on', astraImages:'on',
    language: 'auto',
    palette: 'obsidian',
    lightPreset: 'crystal',
    themeOverride: 'auto',
    accentTone: 'cobalt',
    cornerStyle: 'balanced',
    opticalGlass: 'on',
    motionLevel: 'ultra',
    streamFeather: 'on',
    vialModule: 'on',
    rippleMode: 'on',
    rippleScope: 'home',
    smoothCaret: 'on',
    mascot: 'quad',
    performanceMode: 'balanced',
  }, G.__CODEX_PRISM_INIT_CONFIG__ || {});
  cfg.astraGlow ??= cfg.astraOrbit;
  cfg.astraRipple ??= cfg.astraOrbit;
  let lastRippleMode = cfg.rippleMode === 'off' ? 'on' : cfg.rippleMode;

  const emptyTelemetry = {
    mission: null, capsule:null, turnState:null, usage:null, threadId: null, quotaTimestamp: null, timestamp: null,
    sessionTotalTokens: null, reasoningTokens: null, primaryResetsAt: null, secondaryResetsAt: null,
    available: false,
    streaming: false,
    contextTokens: 0,
    cachedTokens: 0,
    outputTokens: 0,
    contextWindow: 272000,
    usagePct: 0,
    fillRatio: 0.12,
    critical: false,
    primaryUsedPct: null,
    secondaryUsedPct: null,
    planType: null,
    modelName: null,
  };
  let telemetry = { ...emptyTelemetry, ...G.__CODEX_PRISM_INIT_TELEMETRY__ };
  delete G.__CODEX_PRISM_INIT_TELEMETRY__;
  function publicTelemetry() {
    const { mission, turnState, windowBoard, capsule, prismRelease, ...metrics } = telemetry;
    return metrics;
  }
  let projectRevision = 0;
  // The daemon owns project diffing. Do not stringify or walk history on token updates.
  function selectedThread() {
    if (typeof G.__codexPrismSelectedThread !== 'function') return telemetry.threadId;
    try { return G.__codexPrismSelectedThread() ?? null; } catch { return null; }
  }

  function snapshotLabel(label, timestamp, lang) {
    const date = timestamp && new Date(timestamp);
    return label + ' · ' + (date && Number.isFinite(date.getTime()) ? date.toLocaleString(lang) : '—');
  }

  let destroyed = false;
  const themeRoot = document.documentElement;
  let hostTheme = themeRoot.getAttribute('data-theme');
  let themeForced = false;
  const systemTheme = G.matchMedia?.('(prefers-color-scheme: dark)');
  let drawerOpen = false;
  let composerRoot = null;
  let composerControls = null;
  let projectHome = false;
  let rimFrame = 0;
  let rafId = 0;
  let lastFrameMs = 0;
  let vialInstance = null;
  let motionBinding = null;
  let rippleCtl = null;
  let caretCtl = null;
  let typingBridge = null;
  let mascotHostEl = null;
  let mascotStage = null;
  let mascotAnchorRo = null;
  let observedMascotAnchor = null;
  let mascotLayoutTimer = 0;
  const turnTimers = new Map();
  const isPaused = () => document.hidden || themeRoot.getAttribute('data-cx-prism-win-blur') === '1';
  let prevActiveRowRect = null;
  let prevActiveRowId = null;
  const seenTurns = new WeakSet();

  function resolveLang() {
    if (cfg.language === 'zh-CN' || cfg.language === 'en') return cfg.language;
    const hl = (document.documentElement.getAttribute('lang') || navigator.language || '').toLowerCase();
    return hl.startsWith('zh') ? 'zh-CN' : 'en';
  }

  function isEffectiveDark() {
    return astra && G.AstraStudio ? G.AstraStudio.dark(cfg,baseDark()) : baseDark();
  }
  function baseDark() {
    if (cfg.themeOverride === 'dark') return true;
    if (cfg.themeOverride === 'light') return false;
    const dt = themeForced ? hostTheme : document.documentElement.getAttribute('data-theme');
    if (dt === 'dark') return true;
    if (dt === 'light') return false;
    return Boolean(systemTheme?.matches);
  }

  function syncHostTheme(override) {
    if (themeObserver.takeRecords().length) hostTheme = themeRoot.getAttribute('data-theme');
    if (override || themeForced) {
      const theme = override || hostTheme;
      if (theme === null) themeRoot.removeAttribute('data-theme');
      else if (themeRoot.getAttribute('data-theme') !== theme) themeRoot.setAttribute('data-theme', theme);
      // Only this observer ignores Prism's own write. Host observers still receive it.
      themeObserver.takeRecords();
    }
    themeForced = Boolean(override);
  }

  function syncAstra() {
    if (!astra) return;
    const phase = isEffectiveDark() ? 'starfield' : 'lunar';
    if (themeRoot.getAttribute('data-cx-prism-astra') !== phase) themeRoot.setAttribute('data-cx-prism-astra', phase);
    const animate = !isPaused() && cfg.motionLevel !== 'subtle' && cfg.motionLevel !== 'off' && cfg.performanceMode !== 'performance';
    hostEl.toggleAttribute('data-still', !animate || cfg.astraOrbit !== 'on');
    G.__cxAstraSkin.sync(G.AstraStudio?.phase(cfg,baseDark()) || phase, animate, cfg, projectHome, projectHome ? overview : null);
  }

  function refreshTheme() {
    const fixed=astra && ((cfg.astraPhase && cfg.astraPhase!=='auto') || (cfg.astraSchedule==='on' && cfg.astraDayHour!==cfg.astraNightHour));
    syncHostTheme(fixed ? (isEffectiveDark()?'dark':'light') : cfg.themeOverride === 'auto' ? null : cfg.themeOverride);
    themeRoot.setAttribute('data-cx-prism-theme', isEffectiveDark() ? 'dark' : 'light');
    if (astra) syncAstra();
    else syncHudThemeVars();
    rippleCtl?.wake();
    wakeVial();
  }

  const themeObserver = new MutationObserver(() => {
    hostTheme = themeRoot.getAttribute('data-theme');
    refreshTheme();
  });

  function resolveMascotSpec(val) {
    if (val === 'off') return 'off';
    if (val === 'dragon') return 'r:d1';
    return val || 'quad';
  }

  function resolveCampFromModel(name) {
    const s = String(name || '').toLowerCase();
    if (s.includes('claude')) return 'claude';
    if (s.includes('gemini')) return 'gemini';
    if (s.includes('deepseek')) return 'deepseek';
    return 'gpt';
  }

  function syncRootAttributes() {
    if (destroyed) return;
    const root = document.documentElement;
    root.setAttribute('data-cx-prism', '1');
    root.setAttribute('data-cx-prism-palette', cfg.palette);
    root.setAttribute('data-cx-prism-light', cfg.lightPreset);
    root.setAttribute('data-cx-prism-accent', cfg.accentTone);
    root.setAttribute('data-cx-prism-corners', cfg.cornerStyle);
    root.setAttribute('data-cx-prism-glass', cfg.opticalGlass);
    root.setAttribute('data-cx-prism-motion', cfg.motionLevel);
    root.setAttribute('data-cx-prism-feather', cfg.streamFeather);
    root.setAttribute('data-cx-prism-perf-mode', cfg.performanceMode);
  }

  // ---------------- 1. SHADOW-DOM VIAL HUD & STUDIO DRAWER ----------------
  const hostEl = el('div');
  hostEl.id = HOST_ID;
  hostEl.setAttribute('data-cx-prism-ignore', '1');
  const shadow = hostEl.attachShadow({ mode: 'open' });
  const hudStyle = el('style', '', astra ? HUD_CSS + astraHudCSS : HUD_CSS);
  const wrap = el('div', 'wrap');

  const capsule = el('div', 'capsule');
  const vialBox = el('button', 'vial-box');
  vialBox.type = 'button';
  vialBox.setAttribute('aria-controls', 'prism-usage');
  vialBox.setAttribute('aria-expanded', 'false');
  const vialCanvas = el('canvas', 'vial-cv');
  vialCanvas.setAttribute('aria-hidden', 'true');

  const badge = el('div', 'badge');
  const statusDot = el('span', 'dot');
  const badgeText = el('span', '', 'PRISM');
  badge.appendChild(statusDot);
  badge.appendChild(badgeText);

  const studioBtn = el('button', 'icon-btn');
  studioBtn.type = 'button';
  studioBtn.appendChild(mkPrismSvg());
  const tokMain = el('span', 'tok-main', '—');
  const inlineCache = el('span', 'inline-cache');
  const meter = astra ? G.__cxAstraMeter?.makeMeter(vialBox) : null;
  if (!meter) vialBox.append(tokMain, inlineCache);
  const usageStatus = el('div', 'sub-row');
  const quotasBox = el('div', 'quotas');

  function mkQuotaBar() {
    const row = el('div', 'q-row');
    const lbl = el('span', 'q-lbl', '');
    const bar = el('div', 'q-bar');
    const fill = el('div', 'q-fill');
    fill.style.width = '0%';
    bar.appendChild(fill);
    const pct = el('span', 'q-pct');
    const reset = el('span', 'q-reset');
    row.append(lbl, bar, pct, reset);
    return { row, lbl, fill, pct, reset };
  }
  const q5h = mkQuotaBar();
  const q7d = mkQuotaBar();
  quotasBox.appendChild(q5h.row);
  quotasBox.appendChild(q7d.row);

  capsule.appendChild(vialBox);
  capsule.appendChild(studioBtn);

  const usage = el('div', 'drawer usage');
  usage.id = 'prism-usage';
  usage.setAttribute('popover', 'manual');
  usage.setAttribute('tabindex', '-1');
  usage.setAttribute('role', 'region');
  const usageHeader = el('div', 'd-head');
  const usageTitle = el('div', 'd-title');
  usageHeader.append(usageTitle, badge);
  const usageGrid = el('div', 'usage-grid');
  const vialStage = el('div', 'vial-stage');
  vialStage.appendChild(vialCanvas);
  const contextMetrics = el('dl', 'context-metrics');
  const remainingLabel = el('dt');
  const remainingValue = el('dd', 'context-left');
  const usedLabel = el('dt');
  const usedValue = el('dd');
  const cacheLabel = el('dt');
  const cacheValue = el('dd');
  const contextBar = el('dd', 'context-bar');
  contextBar.setAttribute('aria-hidden', 'true');
  const usedCachedSegment = el('span');
  const usedUncachedSegment = el('span');
  contextBar.append(usedCachedSegment, usedUncachedSegment);
  contextMetrics.append(remainingLabel, remainingValue, usedLabel, usedValue, contextBar, cacheLabel, cacheValue);
  usageGrid.append(vialStage, contextMetrics);
  const quotaSummary = el('div', 'usage-quotas quotas');
  const quotaTitle = el('div', 'd-title');
  const quotaUnavailable = el('div', 'sub-row');
  const tokenDetails = el('div', 'quotas');
  const tokenSnapshot = el('div', 'sub-row');
  const quotaSnapshot = el('div', 'sub-row');
  quotaSummary.append(quotaTitle, quotasBox, quotaUnavailable, quotaSnapshot);
  usage.append(usageHeader, usageGrid, usageStatus, tokenDetails, tokenSnapshot, quotaSummary);

  const drawer = el('div', 'drawer');
  const settingButtons = [];
  const backgroundSwitch = el('button', 'background-switch');
  backgroundSwitch.type = 'button';
  backgroundSwitch.setAttribute('role', 'switch');
  const backgroundSwitchLabel = el('span');
  const backgroundSwitchTrack = el('span', 'switch-track');
  backgroundSwitchTrack.setAttribute('aria-hidden', 'true');
  backgroundSwitch.append(backgroundSwitchLabel, backgroundSwitchTrack);
  backgroundSwitch.addEventListener('click', () => {
    applyConfigPatch({ rippleMode: cfg.rippleMode === 'off' ? lastRippleMode : 'off' });
  });
  drawer.id = 'prism-studio';
  drawer.setAttribute('popover', 'manual');
  studioBtn.setAttribute('aria-controls', drawer.id);
  studioBtn.setAttribute('aria-expanded', 'false');
  wrap.appendChild(capsule);
  wrap.appendChild(drawer);
  wrap.appendChild(usage);
  shadow.appendChild(hudStyle);
  shadow.appendChild(wrap);
  (document.body || document.documentElement).appendChild(hostEl);

  const work = astra ? G.__cxWorkbench?.create({shadow, capsule, get:()=>telemetry, config:()=>cfg,
    lang:resolveLang, select:selectedThread, patch:applyConfigPatch, editor:()=>composerRoot,
    dismiss:()=>{toggleDrawer(false);toggleUsage(false);}}) : null;
  // This entry point lives outside the optional deck so it can re-enable it.
  function modulePage(container) {
    const zh=resolveLang()==='zh-CN', tr=(a,b)=>zh?a:b;
    const writable=typeof G.__codexPrismRpc==='function';
    const list=el('div','ax-switches'), style=el('style');
    style.textContent=`.ax-switches{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,205px),1fr));gap:8px;margin-block:12px}
      .ax-switches label{display:flex;align-items:center;justify-content:space-between;gap:8px;min-height:38px;padding:6px 12px;border:1px solid var(--ax-sideBorder);border-radius:8px;cursor:pointer;font-size:13px;background:var(--ax-elev);color:var(--ax-ink)}
      .ax-switches input{cursor:pointer;width:17px;height:17px;accent-color:var(--ax-accentStrong);flex-shrink:0}
      .ax-switches label[aria-disabled=true]{opacity:.63;cursor:default}
      .ax-modules .ax-module-note{font:400 12px/1.6 var(--ax-label);color:var(--ax-ink2);overflow-wrap:anywhere}
      .ax-modules .ax-module-save{padding:8px 18px;border:1px solid var(--ax-sideBorder);border-radius:8px;cursor:pointer;color:var(--ax-rowActiveInk);background:var(--ax-rowActiveBg)}
      .ax-modules .ax-module-save:disabled{opacity:.6;cursor:default}`;
    const rows=[['astraMission','任务进度','Tasks'],['astraCapsule','回合监控','Monitor'],['astraOrbit','动态星空','Animated sky'],
      ['astraGlow','鼠标跟随光晕','Pointer glow'],['astraRipple','鼠标点击波纹','Click ripples'],
      ['vialModule','上下文仪表','Context meter'],['smoothCaret','平滑光标','Smooth caret'],['astraFocus','焦点保护','Focus guard'],
      ['astraReading','阅读、右键与导出','Reading, menu & export'],['astraImages','图片标注','Image markup'],['astraDrafts','本窗草稿','Draft capture'],
      ['astraDeck','工作台 · Alt+J','Flight deck · Alt+J'],['astraLibrary','收藏','Library',1],['astraOutline','目录','Outline',1],
      ['astraPrompts','模板','Prompts',1],['astraUsage','用量历史','Usage history',1],['astraOrganizer','定位与排序','Find & sort',1],['astraFleet','窗口与提醒','Windows & alerts',1]];
    const save=el('button','ax-module-save',tr('应用模块','Apply modules'));save.type='button';
    const controls=new Map(), changes={};
    function refresh(){
      for(const [key,,,child] of rows){
        const input=controls.get(key);
        input.disabled=!writable || !!(child&&!controls.get('astraDeck').checked);
        input.parentNode.setAttribute('aria-disabled',String(input.disabled));
      }
      save.disabled=!writable || !Object.keys(changes).length;
    }
    for(const [key,cn,en] of rows){
      const label=el('label',null,tr(cn,en)), input=el('input');input.type='checkbox';input.dataset.module=key;
      input.checked=cfg[key]!=='off';controls.set(key,input);label.append(input);list.append(label);
      input.addEventListener('change',()=>{
        if(input.checked===(cfg[key]!=='off'))delete changes[key];else changes[key]=input.checked?'on':'off';
        refresh();
      });
    }
    refresh();
    const note=el('p','ax-module-note',writable?tr('仅加载已启用的模块。关闭工作台会暂停其子项，保留选择；窗口提醒还需任务进度。应用时各窗口会重新挂载，请先保存未提交的模板和标注。','Only enabled modules load. Deck children retain their settings; alerts require Tasks. Save templates and markup before windows remount.'):tr('单次挂载无法切换模块，请启动常驻服务。','Start the daemon to change modules.'));
    const warning=el('p','ax-module-note',tr('草稿默认关闭。启用会在本窗明文暂存从空白开始的输入，可能跨账号或重载保留，2 小时失效。勿填写密钥。关闭后清空。','Drafts store plain text from an empty editor in this window for up to 2 hours, possibly across accounts or reloads. No secrets. Off clears drafts.'));
    save.addEventListener('click',()=>{
      if(!writable || !Object.keys(changes).length)return;
      save.disabled=true;sendRpc({action:'updateConfig',patch:{...changes}});
      note.textContent=tr('已请求切换。若面板没有刷新，请检查常驻服务并重试。','Change requested. If this panel does not refresh, check the daemon and retry.');
      setTimeout(()=>{if(container.isConnected)refresh();},2500);
    });
    container.append(style,note,list,warning,save);
  }
  const studio=astra ? G.AstraStudio?.create({shadow,config:()=>cfg,patch:applyConfigPatch,lang:resolveLang,
    baseDark,modules:modulePage,startup:typeof prismStartup==='undefined'||prismStartup,
    openingIndex(value) {
      // Only a line number, never the user's project, text or account.
      const key='codex-prism.astra.openingIndex';
      try {
        if (value===undefined) return Number.parseInt(G.localStorage.getItem(key),10);
        G.localStorage.setItem(key,String(value));
      } catch { /* A storage-disabled window still has in-memory rotation. */ }
    },
    dismiss:()=>{work?.close();toggleDrawer(false);toggleUsage(false);},
    resync:()=>{if(!destroyed){refreshTheme();queueLayout();}}}) : null;
  const extras = [];
  function startExtras(){
    if(!astra)return;
    for(const module of [G.AstraCapsule,G.AstraFlow]){
      try {
        const feature=module?.mount({config:cfg,telemetry,shadow,capsule,lang:resolveLang,select:selectedThread,
          editor:()=>composerRoot?.querySelector('.ProseMirror[contenteditable="true"]')});
        if(feature)extras.push(feature);
      } catch { /* Optional controls must not break the host. */ }
    }
  }
  function syncHudThemeVars() {
    const dark = isEffectiveDark();
    const accMap = {
      cobalt: dark ? '#5b9bff' : '#2563eb',
      iris: dark ? '#a58af8' : '#7c3aed',
      amber: dark ? '#e59352' : '#c25934',
      mono: dark ? '#cbd5e1' : '#334155',
      follow: dark ? '#5b9bff' : '#2563eb',
    };
    const acc = accMap[cfg.accentTone] || accMap.cobalt;
    const s = hostEl.style;
    s.setProperty('--p-acc', acc);
    s.setProperty('--p-iris', dark ? '#a58af8' : '#6366f1');
    if (dark) {
      const warm = cfg.palette === 'warm';
      s.setProperty('--p-fg', warm ? '#f3efe8' : '#f2f4f9');
      s.setProperty('--p-sub', warm ? 'rgba(232,225,213,0.68)' : 'rgba(220,228,245,0.68)');
      s.setProperty('--p-bg-solid', warm ? 'rgba(22,20,17,0.95)' : 'rgba(13,16,24,0.95)');
      s.setProperty('--p-bd', warm ? 'rgba(245,235,220,0.16)' : 'rgba(214,228,255,0.16)');
      s.setProperty('--p-bd-soft', 'rgba(255,255,255,0.09)');
      s.setProperty('--p-spec', 'rgba(255,255,255,0.13)');
      s.setProperty('--p-track', 'rgba(255,255,255,0.065)');
      s.setProperty('--p-btn', 'rgba(255,255,255,0.065)');
      s.setProperty('--p-btn-h', 'rgba(255,255,255,0.14)');
      s.setProperty('--p-seg-act', `color-mix(in srgb, ${acc} 26%, rgba(255,255,255,0.08))`);
    } else {
      const alab = cfg.lightPreset === 'alabaster';
      s.setProperty('--p-fg', alab ? '#1c1814' : '#0f172a');
      s.setProperty('--p-sub', alab ? 'rgba(63,56,48,0.72)' : 'rgba(51,65,85,0.72)');
      s.setProperty('--p-bg-solid', alab ? 'rgba(253,250,244,0.96)' : 'rgba(250,252,255,0.96)');
      s.setProperty('--p-bd', alab ? 'rgba(42,32,20,0.15)' : 'rgba(15,23,42,0.14)');
      s.setProperty('--p-bd-soft', 'rgba(15,23,42,0.08)');
      s.setProperty('--p-spec', 'rgba(255,255,255,0.95)');
      s.setProperty('--p-track', 'rgba(15,23,42,0.055)');
      s.setProperty('--p-btn', 'rgba(15,23,42,0.05)');
      s.setProperty('--p-btn-h', 'rgba(15,23,42,0.11)');
      s.setProperty('--p-seg-act', `color-mix(in srgb, ${acc} 16%, #ffffff)`);
    }
  }

  function quotaLabel(tr, language) {
    const timestamp = snapshotLabel(tr.quotaSnapshot, telemetry.quotaTimestamp, language);
    return !telemetry.quotaStale ? timestamp : timestamp + (language === 'zh-CN' ? ' · 超过 5 分钟未更新，仅供参考' : ' · Over 5 min old, not live');
  }

  function renderTelemetryHud() {
    const language = resolveLang();
    const tr = I18N[language];
    capsule.setAttribute('data-mode', cfg.vialModule);
    if (cfg.vialModule === 'off' && usage.matches(':popover-open')) toggleUsage(false);
    const r = telemetry.prismRelease;
    const notify = !!r?.available && !r.ignored;
    const title = tr.title + (notify ? (language === 'zh-CN' ? ' · 孤星有新版' : ' · Astra update available') : '');
    studioBtn.toggleAttribute('data-update', notify);
    releaseBanner.hidden = !notify;
    const banner = notify ? (language === 'zh-CN' ? `孤星 ${r.available.tag} 可更新  →  查看说明` : `Astra ${r.available.tag} available  →  View details`) : '';
    if (releaseBanner.textContent !== banner) releaseBanner.textContent = banner;
    studioBtn.title = title + ' (Alt+P)';
    studioBtn.setAttribute('aria-label', title);
    if (drawerOpen) paintRelease();
    usageTitle.textContent = tr.context;
    usage.setAttribute('aria-label', tr.context);
    remainingLabel.textContent = tr.remaining;
    usedLabel.textContent = tr.used;
    cacheLabel.textContent = tr.cached;
    quotaTitle.textContent = tr.quotaRemaining;
    quotaUnavailable.textContent = tr.quotaUnavailable;

    statusDot.setAttribute('data-stream', telemetry.streaming ? '1' : '0');
    badgeText.textContent = telemetry.modelName
      ? String(telemetry.modelName).slice(0, 14)
      : 'PRISM';

    const limit = telemetry.contextWindow;
    const hasContext = telemetry.available && Number.isFinite(limit) && limit > 0 && Number.isFinite(telemetry.contextTokens);
    const used = hasContext ? Math.max(0, telemetry.contextTokens) : 0;
    const remaining = hasContext ? Math.max(0, limit - used) : 0;
    const cached = Math.max(0, Math.min(used, Number(telemetry.cachedTokens) || 0));
    const hitRate = used > 0 ? Math.round(100 * cached / used) : null;
    const isCached = hitRate !== null;
    const remainingText = hasContext ? fmtTokens(remaining) : '—';
    tokMain.textContent = `${tr.left} ${remainingText}`;
    inlineCache.hidden = !isCached;
    inlineCache.textContent = isCached ? `${tr.cached} ${hitRate}%` : '';
    remainingValue.textContent = hasContext
      ? `${remainingText} · ${Math.floor(100 * remaining / limit)}%`
      : '—';
    usedValue.textContent = hasContext ? `${fmtTokens(used)} / ${fmtTokens(limit)}` : '—';
    cacheValue.textContent = isCached ? `${fmtTokens(cached)} · ${hitRate}%` : '—';
    usedCachedSegment.style.width = `${hasContext ? Math.min(100, 100 * cached / limit) : 0}%`;
    usedUncachedSegment.style.width = `${hasContext ? Math.max(0, 100 * (Math.min(used, limit) - cached) / limit) : 0}%`;
    usageStatus.textContent = !hasContext ? tr.noTelemetry : telemetry.streaming ? tr.streaming : '';
    usageStatus.hidden = !usageStatus.textContent;
    vialBox.title = `${tr.remaining} ${remainingText}${isCached ? ` · ${inlineCache.textContent}` : ''}`;
    vialBox.setAttribute('aria-label', vialBox.title);
    meter?.render(telemetry, language, fmtTokens, hasContext ? 100 * remaining / limit : null, hitRate);
    panel?.sync(composerRoot, telemetry, language, cfg.astraMission);
    for(const feature of extras)try{feature.update({config:cfg,telemetry});}catch{}

    tokenDetails.hidden = tokenSnapshot.hidden = !telemetry.available;
    tokenDetails.replaceChildren();
    if (telemetry.available) {
      for (const [label, count] of [[tr.sessionTotal, telemetry.sessionTotalTokens], [tr.output, telemetry.outputTokens], [tr.reasoning, telemetry.reasoningTokens]]) {
        const row = el('div', 'q-row');
        row.append(el('span', '', label), el('span'), el('span', 'q-pct', Number.isFinite(count) ? count.toLocaleString(language) : '—'));
        tokenDetails.appendChild(row);
      }
    }
    tokenSnapshot.textContent = telemetry.available ? snapshotLabel(tr.snapshot, telemetry.timestamp, language) : '';
    tokenSnapshot.title = tokenSnapshot.textContent;
    const quotas = [
      [q5h, tr.quota5h, telemetry.primaryUsedPct, telemetry.primaryResetsAt],
      [q7d, tr.quota7d, telemetry.secondaryUsedPct, telemetry.secondaryResetsAt],
    ];
    quotaUnavailable.hidden = quotas.some(([, , percent]) => Number.isFinite(percent));
    quotasBox.hidden = quotaSnapshot.hidden = !quotaUnavailable.hidden;
    quotaSnapshot.textContent = quotaSnapshot.hidden ? '' : quotaLabel(tr, language);
    quotaSnapshot.title = quotaSnapshot.textContent;
    for (const [bar, label, percent, resetAt] of quotas) {
      const available = Number.isFinite(percent);
      bar.row.style.display = available ? '' : 'none';
      if (!available) {
        bar.fill.style.width = '0%';
        bar.pct.textContent = bar.reset.textContent = '';
        continue;
      }
      const headroom = Math.max(0, Math.min(100, 100 - percent));
      bar.lbl.textContent = label;
      bar.fill.style.width = `${headroom}%`;
      bar.pct.textContent = `${Math.floor(headroom)}%`;
      const reset = Number.isFinite(resetAt) && resetAt > 0 ? new Date(resetAt * 1000) : null;
      bar.reset.textContent = reset && Number.isFinite(reset.getTime())
        ? `${tr.reset} ${reset.toLocaleString(language, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })}`
        : '';
      bar.reset.hidden = !bar.reset.textContent;
    }
  }

  // ---------------- 2. SHALLOW-WATER RIPPLE & HORIZON GLOW ----------------
  if (G.__cxRippleHost && typeof G.__cxRippleHost.createCodexRippleController === 'function') {
    rippleCtl = G.__cxRippleHost.createCodexRippleController({
      getMode: () => cfg.rippleScope === 'home' && !projectHome ? 'off' : cfg.rippleMode,
      getSurface: () => composerRoot?.closest('main'),
      isDark: isEffectiveDark,
      getAccent: () => cfg.accentTone,
      getPalette: () => cfg.palette,
      getLightPreset: () => cfg.lightPreset,
      isMotionOff: () => cfg.motionLevel === 'off',
      isStreaming: () => Boolean(telemetry.streaming),
    });
  }

  // ---------------- 3. PIXEL MASCOT RIG ----------------
  function findMascotPerchTarget() {
    const vh = G.innerHeight || 720;
    // 1. Active ProseMirror / Composer card
    const comp = document.querySelector('main [class*="ComposerLayoutRoot"]');
    if (comp) {
      const r = comp.getBoundingClientRect();
      if (r.width > 180 && r.height > 28 && r.top > 120 && r.top < vh) return { el: comp, rect: r };
    }
    // 2. Scan bottom shrink-0 footer containers inside main (e.g. composer wrapper or locked-thread banner card)
    const footers = document.querySelectorAll('main .shrink-0');
    for (let i = footers.length - 1; i >= 0; i--) {
      const f = footers[i];
      const r0 = f.getBoundingClientRect();
      if (r0.width < 200 || r0.height < 32 || r0.top < vh * 0.45 || r0.top >= vh) continue;
      const innerCard = f.querySelector('div[class*="rounded"], div[class*="border"]') || f;
      const r = innerCard.getBoundingClientRect();
      if (r.width > 180 && r.height >= 32 && r.top < vh) return { el: innerCard, rect: r };
      return { el: f, rect: r0 };
    }
    // 3. Fallback: bottom strip of main conversation timeline clamped to viewport
    const tl = document.querySelector('[data-app-action-timeline-scroll]') || document.querySelector('main');
    if (tl) {
      const r = tl.getBoundingClientRect();
      if (r.width > 220 && r.height > 180) {
        const bottomY = Math.min(vh - 14, r.bottom - 14);
        return {
          el: tl,
          rect: { left: r.left + 28, width: Math.max(240, r.width - 56), top: bottomY },
        };
      }
    }
    return null;
  }

  function hasVisibleOverlappingMenu(stageTop, stageBottom) {
    const candidates = document.querySelectorAll('[data-radix-menu-content], [role="menu"], [role="dialog"]');
    for (const m of candidates) {
      const b = m.getBoundingClientRect();
      if (b.width < 12 || b.height < 12) continue;
      const cs = getComputedStyle(m);
      if (cs.display === 'none' || cs.visibility === 'hidden' || cs.opacity === '0') continue;
      if (b.bottom > stageTop && b.top < stageBottom + 40) return true;
    }
    return false;
  }

  function syncMascotStageGeometry() {
    if (destroyed || isPaused() || !mascotHostEl || cfg.mascot === 'off') return;
    const target = findMascotPerchTarget();
    if (!target) {
      mascotHostEl.style.display = 'none';
      return;
    }
    if (typeof ResizeObserver === 'function' && target.el && target.el !== observedMascotAnchor) {
      if (!mascotAnchorRo) {
        mascotAnchorRo = new ResizeObserver(() => syncMascotStageGeometry());
      } else if (observedMascotAnchor) {
        try { mascotAnchorRo.unobserve(observedMascotAnchor); } catch {}
      }
      observedMascotAnchor = target.el;
      try { mascotAnchorRo.observe(target.el); } catch {}
    }

    const vh = G.innerHeight || 720;
    const r = target.rect;
    const left = Math.round(r.left + 8);
    const width = Math.round(Math.max(200, r.width - 16));
    const top = Math.round(Math.max(48, Math.min(vh - 88, r.top - 75)));

    Object.assign(mascotHostEl.style, {
      position: 'fixed',
      display: 'block',
      left: `${left}px`,
      top: `${top}px`,
      width: `${width}px`,
      height: '84px',
    });

    const hasOpenPopup = hasVisibleOverlappingMenu(top, top + 84);
    if (mascotStage) {
      mascotStage.setState({
        yieldMode: hasOpenPopup ? 'peek' : 'none',
      });
    }
  }

  function syncMascotLifecycle() {
    const spec = resolveMascotSpec(cfg.mascot);
    if (spec === 'off' || destroyed || !G.__cxDualMascotRig?.mountDualMascotStage) {
      if (mascotStage) { try { mascotStage.dispose(); } catch {} mascotStage = null; }
      if (mascotAnchorRo) { try { mascotAnchorRo.disconnect(); } catch {} mascotAnchorRo = null; observedMascotAnchor = null; }
      if (mascotHostEl) { mascotHostEl.remove(); mascotHostEl = null; }
      return;
    }
    if (!mascotHostEl || !mascotHostEl.isConnected) {
      mascotHostEl = el('div', 'cx-prism-mascot-stage');
      mascotHostEl.id = MASCOT_STAGE_ID;
      mascotHostEl.setAttribute('data-cx-prism-ignore', '1');
      (document.body || document.documentElement).appendChild(mascotHostEl);
    }
    syncMascotStageGeometry();
    const camp = resolveCampFromModel(telemetry.modelName);
    const reduced = cfg.motionLevel === 'off';
    if (!mascotStage) {
      mascotStage = G.__cxDualMascotRig.mountDualMascotStage(mascotHostEl, {
        mascot: spec,
        camp,
        streaming: Boolean(telemetry.streaming),
        reducedMotion: reduced,
      });
    } else {
      mascotStage.setState({
        mascot: spec,
        camp,
        streaming: Boolean(telemetry.streaming),
        reducedMotion: reduced,
      });
    }
  }

  // ---------------- 4. SMOOTH TYPING CARET & MASCOT TYPING BRIDGE ----------------
  const caretListeners = [];
  function bindCaretEvents() {
    if (!G.__cxSmoothCaret) return;
    caretCtl = G.__cxSmoothCaret.createSmoothCaretController({
      isDestroyed: () => destroyed,
      isEnabled: () => cfg.smoothCaret === 'on' && cfg.motionLevel !== 'off',
      setAttrIfChanged(node, k, v) {
        if (node && node.getAttribute(k) !== v) node.setAttribute(k, v);
      },
      runGuardedMut(fn) { fn(); },
    });

    if (!astra) typingBridge = G.__cxSmoothCaret.createTypingShedBridge({
      isDestroyed: () => destroyed,
      motionReduced: () => cfg.motionLevel === 'off',
      ceSel: '[contenteditable="true"], [contenteditable="plaintext-only"]',
      shellSel: '[class*="ComposerLayoutRoot"], main',
      onUserType(tail) {
        if (!mascotStage) return;
        mascotStage.onUserType?.(tail);
        const ed = document.activeElement;
        const full = ed && ed.isContentEditable ? String(ed.textContent || '').trim() : '';
        if (/^\/(?:review|compact|model|diff|status)(?=\s|$)/i.test(full)) {
          const cmd = full.split(/\s+/)[0].slice(1).toLowerCase();
          mascotStage.notify?.('slash-cmd', { cmd });
        }
      },
    });

    const reg = (target, ev, fn, opts) => {
      target.addEventListener(ev, fn, opts);
      caretListeners.push(() => target.removeEventListener(ev, fn, opts));
    };
    const PO = { passive: true, capture: true };
    reg(document, 'selectionchange', () => { caretCtl?.invalidateSelection(); caretCtl?.queue(false); }, { passive: true });
    reg(document, 'input', (e) => { caretCtl?.queue(true); typingBridge?.queue(e, e.target); }, PO);
    reg(document, 'keydown', () => caretCtl?.queue(true), PO);
    reg(document, 'keyup', () => caretCtl?.queue(false), PO);
    reg(document, 'compositionupdate', (e) => { caretCtl?.queue(true); typingBridge?.queue(e, e.target); }, PO);
    reg(document, 'compositionend', (e) => { caretCtl?.queue(true); typingBridge?.queue(e, e.target); }, PO);
    reg(document, 'focusin', () => caretCtl?.queue(false, false, true), PO);
    reg(document, 'focusout', () => caretCtl?.queue(false, false, true), PO);
    reg(document, 'pointerup', (e) => {
      caretCtl?.queue(false);
      // Let mascots glance toward water clicks in main thread
      if (mascotStage && mascotHostEl && e.target?.closest?.('main') && !e.target?.closest?.('button, a, [contenteditable="true"]')) {
        const sr = mascotHostEl.getBoundingClientRect();
        if (sr.width > 0) mascotStage.notify?.('ripple', { x: e.clientX - sr.left });
      }
    }, PO);
  }
  bindCaretEvents();

  function sendRpc(payload) {
    if (typeof G.__codexPrismRpc === 'function') {
      try { G.__codexPrismRpc(JSON.stringify(payload)); } catch {}
    }
  }

  // Navigation and telemetry delivery can race. Reset before painting a new route,
  // even if a late message from the previous route is what alerted us to it.
  function syncThread() {
    if (destroyed) return;
    const threadId = selectedThread();
    if (threadId === telemetry.threadId) return;
    telemetry = { ...emptyTelemetry, threadId, projects: telemetry.projects, usageHistory:telemetry.usageHistory, hostPackage:telemetry.hostPackage, prismRelease:telemetry.prismRelease };
    work?.navigate();
    renderTelemetryHud();
    if (overviewView === 'quotas') renderProjectOverview();
    vialInstance?.snapToState?.();
    mascotStage?.setState({ camp: resolveCampFromModel(null), streaming: false });
    queueLayout();
    sendRpc({ action: 'threadChanged' });
  }

  function applyConfigPatch(patch, broadcast = true) {
    if (patch.workspaceSkin && patch.workspaceSkin !== cfg.workspaceSkin) {
      if (broadcast) sendRpc({ action: 'updateConfig', patch });
      return;
    }
    if (broadcast && astra && patch.themeOverride && !patch.astraPhase) {
      patch={...patch,astraPhase:'auto',astraSchedule:'off'};
    }
    const previousLanguage = resolveLang();
    cfg = Object.assign({}, cfg, patch);
    if (cfg.astraMission === 'off') { telemetry.mission = telemetry.turnState = null; work?.board([]); }
    work?.refresh();
    studio?.refresh();
    if (cfg.rippleMode !== 'off') lastRippleMode = cfg.rippleMode;
    syncRootAttributes();
    refreshTheme();
    renderTelemetryHud();
    if (cfg.smoothCaret !== 'on' || cfg.motionLevel === 'off') caretCtl?.teardown();
    else caretCtl?.queue(false, false, true);
    rippleCtl?.sync();
    syncMascotLifecycle();
    if (drawerOpen) {
      if (previousLanguage !== resolveLang()) rebuildDrawer();
      else syncStudioOptions();
    }
    if (previousLanguage !== resolveLang()) renderProjectOverview();
    wakeVial();
    if (broadcast) sendRpc({ action: 'updateConfig', patch });
  }

  function syncStudioOptions() {
    backgroundSwitch.setAttribute('aria-checked', String(cfg.rippleMode !== 'off'));
    for (const { button, key, value } of settingButtons) {
      button.setAttribute('aria-pressed', String(cfg[key] === value));
    }
  }

  function paintRelease() {
    const box = drawer.querySelector('.prism-release');
    if (!box) return;
    const r = telemetry.prismRelease;
    const key = JSON.stringify([resolveLang(), r]);
    if (box.releaseKey === key) return;
    const tr = (zh,en) => resolveLang() === 'zh-CN' ? zh : en;
    const update = r?.available;
    const tag = update?.tag;
    const status = !r ? tr('需常驻服务','Daemon required') : r.busy ? tr('检查中…','Checking…') :
      update ? `${tag} · ` + (r.ignored ? tr('已忽略','Ignored') : tr('可更新','Available')) :
      r.failed ? tr('检查失败','Check failed') : r.checked ? tr('暂无新版','No update') : tr('检查更新','Check updates');
    const headline = el('summary','',`${tr('孤星更新','Astra updates')} v${PRISM_VERSION}  ·  ${status}`);
    const focus = shadow.activeElement?.closest('.prism-release') === box ? shadow.activeElement.dataset.op : null;
    if (!box.releaseKey && update && !r.ignored) box.open = true;
    box.releaseKey = key;
    box.replaceChildren(headline);
    if (!r) {
      box.append(el('small','',tr('请用默认配置的常驻服务检查更新。','Use the default daemon to check for releases.')));
      return;
    }
    const actions = el('div','release-actions');
    function command(op,label,args={}) {
      const btn = el('button','act-btn',label);
      btn.type = 'button'; btn.dataset.op = op;
      btn.addEventListener('click',()=>sendRpc({action:'release',op,...args}));
      actions.append(btn); return btn;
    }
    function link(text,suffix) {
      const a = el('a','act-btn',text);
      a.href = 'https://github.com/ZGRay00/Codex_Ad_Astra/releases/' + suffix;
      a.target = '_blank'; a.rel = 'noopener noreferrer'; actions.append(a);
    }
    if (r.failed) box.append(el('small','',tr('未能连接发布页或响应无效，保留上次结果。','Check failed. Showing last known result.')));
    if (r.unsaved) box.append(el('small','',tr('本地更新记录读写异常，请检查目录权限。','Update preferences unavailable. Check permissions.')));
    if (update && /^v\d+\.\d+\.\d+$/.test(tag)) {
      if (update.notes) box.append(el('p','',update.notes));
      const prefix = `download/${tag}/Prism-Astra-`;
      if (!r.custom) {
        if (update.delta) link(tr('下载增量包','Download delta'),`${prefix}v${PRISM_VERSION}-to-${tag}-delta.zip`);
        else if (update.full) link(tr('下载全量更新包','Full update'),`${prefix}${tag}-update.zip`);
        if (update.tools) link(tr('维护工具','Tools'),`${prefix}${tag}-tools.zip`);
      }
      link(tr('发布说明','Release notes'),`tag/${tag}`);
      command('ignore', r.ignored ? tr('恢复提醒','Unignore') : tr('忽略此版','Ignore version'), {tag,value:!r.ignored});
      box.append(el('small','',r.custom ? tr('本机定制版：仅提醒，请勿覆盖安装公开包。','Custom build: alerts only. Do not install public packages.') :
        tr('请独立核验摘要，用新版外部维护工具预检。定制版请勿覆盖。','Verify checksums independently. Preflight with external tools. Do not overwrite custom builds.')));
    } else link(tr('发布页','Releases'),'latest');
    command('check',r.cooldown && !r.busy ? tr('稍后再查','Wait to retry') : tr('立即检查','Check now')).disabled = r.busy || r.cooldown;
    command('auto',tr('自动检查','Auto check') + (r.auto ? tr('：开',': on') : tr('：关',': off')), {value:!r.auto}).setAttribute('aria-pressed',String(r.auto));
    const frequency = command('frequent',r.frequent ? tr('间隔：15 分钟','Every 15 min') : tr('间隔：每天','Daily'),{value:!r.frequent});
    frequency.disabled = !r.auto;
    frequency.title = r.frequent ? tr('改为每天检查','Check daily') : tr('改为每 15 分钟检查','Check every 15 minutes');
    box.append(actions,el('small','',tr('仅查询 GitHub 正式版，不自动安装。','GitHub stable releases only. No auto-install.') + (r.checked ? ' · '+new Date(r.checked).toLocaleString() : '')));
    if (focus) actions.querySelector(`[data-op="${focus}"]`)?.focus({preventScroll:true});
  }

  function rebuildDrawer() {
    const tr = I18N[resolveLang()];
    const children = [];
    const previousFocus = settingButtons.find(({ button }) => button === shadow.activeElement);
    const previousScroll = drawer.scrollTop;
    settingButtons.length = 0;

    const head = el('div', 'd-head');
    const hLeft = el('div');
    hLeft.appendChild(el('div', 'd-title', tr.title));
    const zh = resolveLang() === 'zh-CN';
    hLeft.appendChild(el('div', 'd-sub', astra ? 'RL-01  /  AD ASTRA   ·   PRISM' : tr.subtitle));
    const closeBtn = el('button', 'icon-btn', '×');
    closeBtn.type = 'button';
    closeBtn.setAttribute('aria-label', resolveLang() === 'zh-CN' ? '关闭设置' : 'Close settings');
    closeBtn.style.fontSize = '15px';
    closeBtn.addEventListener('click', () => toggleDrawer(false));
    head.appendChild(hLeft);
    if (studio) {
      const launch=el('button','act-btn','Studio');
      launch.type='button';launch.title=zh?'孤星控制中心 · Alt+Shift+P':'Ad Astra Studio · Alt+Shift+P';
      launch.setAttribute('aria-label',launch.title);launch.addEventListener('click',()=>studio.open());head.append(launch);
    }
    if (work) {
      const launch=el('button','act-btn',zh?'工作台 · Alt+J':'Deck · Alt+J');
      launch.type='button';launch.dataset.openDeck='';launch.addEventListener('click',()=>work.open('style'));head.append(launch);
    }
    head.appendChild(closeBtn);
    backgroundSwitchLabel.textContent = tr.backgroundEffects;
    children.push(head, el('details','prism-release'));
    if (!astra) children.push(backgroundSwitch);

    const groups = [
      ['workspaceSkin', zh ? '界面主题' : 'Workspace', ['classic', 'astra']],
      ...(astra ? [
        ['astraMission', zh ? '任务进度' : 'Task progress', ['on', 'off']],
        ['astraOrbit', zh ? '动态星空' : 'Animated sky', ['on', 'off']],
        ['astraGlow', zh ? '鼠标跟随光晕' : 'Pointer glow', ['on', 'off']],
        ['astraRipple', zh ? '鼠标点击波纹' : 'Click ripples', ['on', 'off']],
        ['astraIntensity', zh ? '光效强度' : 'Intensity', ['soft', 'normal', 'vivid']],
        ['astraFps', zh ? '帧率上限' : 'FPS limit', ['15', '30', '60']],
      ] : []),
      ['palette', tr.palette, ['obsidian', 'warm', 'host']],
      ['lightPreset', tr.lightPreset, ['crystal', 'alabaster']],
      ['themeOverride', tr.themeOverride, ['auto', 'dark', 'light']],
      ['accentTone', tr.accentTone, ['cobalt', 'iris', 'amber', 'mono', 'follow']],
      ['rippleMode', tr.rippleMode, ['on', 'subtle', 'glow']],
      ['rippleScope', tr.rippleScope, ['home', 'all']],
      ['mascot', tr.mascot, ['quad', 'quad-minis', 'crab', 'minis', 'dragon', 'off']],
      ['performanceMode', tr.performanceMode, ['performance', 'balanced', 'quality']],
      ['smoothCaret', tr.smoothCaret, ['on', 'off']],
      ['motionLevel', tr.motionLevel, ['ultra', 'standard', 'subtle', 'off']],
      ['opticalGlass', tr.opticalGlass, ['on', 'subtle', 'off']],
      ['cornerStyle', tr.cornerStyle, ['sharp', 'balanced', 'soft']],
      ['vialModule', tr.vialModule, ['on', 'compact', 'off']],
      ['streamFeather', tr.streamFeather, ['on', 'off']],
      ['language', tr.language, ['auto', 'zh-CN', 'en']],
    ];

    for (const [key, label, values] of groups) {
      if (astra && ['palette','lightPreset','accentTone','rippleMode','rippleScope','mascot','cornerStyle'].includes(key)) continue;
      const sec = el('div', 'sec');
      sec.appendChild(el('div', 'sec-lbl', label));
      const seg = el('div', 'seg');
      seg.setAttribute('role', 'group');
      seg.setAttribute('aria-label', label);
      if (['astraOrbit','astraGlow','astraRipple'].includes(key)) {
        sec.title = zh ? '星空、光晕和波纹可独立开关。失焦、性能优先、关闭总动效或系统减少动态效果时暂停。' : 'Sky, glow and ripples are independent. All pause when unfocused, in performance mode or with motion disabled or reduced.';
        seg.setAttribute('aria-description', sec.title);
      }
      for (const val of values) {
        const names = { classic: 'Prism', astra: zh ? '孤星' : 'Ad Astra' };
        if (key === 'astraIntensity') Object.assign(names, zh ? {soft:'轻柔',normal:'标准',vivid:'鲜明'} : {soft:'Soft',normal:'Normal',vivid:'Vivid'});
        if (astra && key === 'themeOverride') Object.assign(names, {
          light: zh ? '特里蒙' : 'Lunar', dark: zh ? '孤星破穹' : 'Starfield',
        });
        const b = el('button', 'seg-btn', names[val] || tr.opts[val] || val);
        if ((key === 'workspaceSkin' || key === 'astraMission') && typeof G.__codexPrismRpc !== 'function') {
          b.disabled = true;
          b.title = zh ? '此项需要 Prism 常驻服务' : 'Requires the Prism daemon';
        }
        b.type = 'button';
        settingButtons.push({ button: b, key, value: val });
        b.addEventListener('click', () => {
          applyConfigPatch({ [key]: val }, true);
          if (b.isConnected && G.__cxMotionEngine && cfg.motionLevel !== 'off') {
            G.__cxMotionEngine.spring(b, [{ transform: 'scale(0.93)' }, { transform: 'scale(1)' }], { preset: 'snappy' });
          }
        });
        seg.appendChild(b);
      }
      sec.appendChild(seg);
      children.push(sec);
    }

    const actRow = el('div', 'act-row');
    const sloshB = el('button', 'act-btn', tr.sloshBtn);
    sloshB.type = 'button';
    sloshB.addEventListener('click', () => {
      if (cfg.vialModule !== 'off') toggleUsage(true);
      if (vialInstance) { vialInstance.agitate(2.2); vialInstance.spawnDroplet(); wakeVial(); }
      rippleCtl?.pulse(1.35);
    });
    const theaterB = el('button', 'act-btn', tr.theaterBtn);
    theaterB.type = 'button';
    theaterB.addEventListener('click', () => {
      mascotStage?.triggerDemo?.('theater');
    });
    const stackB = el('button', 'act-btn', tr.stackBtn);
    stackB.type = 'button';
    stackB.addEventListener('click', () => {
      mascotStage?.triggerDemo?.('stack');
    });
    const resetB = el('button', 'act-btn', tr.resetBtn);
    resetB.type = 'button';
    resetB.addEventListener('click', () => {
      if (astra) {
        applyConfigPatch({ astraPhase:'auto',astraSchedule:'off',astraFont:'astra',astraDensity:'normal',astraIntro:'off',astraPath:'orbit',astraSpeed:100,astraStars:100,astraDay:'lunar',astraNight:'starfield',astraDayHour:7,astraNightHour:19,astraOrbit: 'on', astraGlow: 'on', astraRipple: 'on', astraIntensity: 'normal', astraFps: '30', astraPalette:'original', astraGlass:'solid', astraMission: typeof G.__codexPrismRpc === 'function' ? 'on' : cfg.astraMission,
          language: 'auto', themeOverride: 'auto',
          opticalGlass: 'on', motionLevel: 'ultra', streamFeather: 'on', vialModule: 'on',
          smoothCaret: 'on', performanceMode: 'balanced' });
        return;
      }
      applyConfigPatch({
        language: 'auto', palette: 'obsidian', lightPreset: 'crystal', themeOverride: 'auto',
        accentTone: 'cobalt', cornerStyle: 'balanced', opticalGlass: 'on', motionLevel: 'ultra',
        streamFeather: 'on', vialModule: 'on', rippleMode: 'on', rippleScope: 'home', smoothCaret: 'on', mascot: 'quad', performanceMode: 'balanced',
      }, true);
    });
    actRow.appendChild(sloshB);
    if (!astra) actRow.append(theaterB, stackB);
    actRow.appendChild(resetB);
    children.push(actRow);

    const credits = el('div', 'credits', `${tr.creditsLead} `);
    const sourceLink = (name, repo) => {
      const link = el('a', '', name);
      link.href = 'https://github.com/' + repo;
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
      return link;
    };
    credits.append(sourceLink('WSdzy / Codex Prism','WSdzy/codex-prism'), ' · ',
      sourceLink('RMvdesi / Obsidian Prism','RMvdesi/obsidian-prism'), el('br'),
      sourceLink('Apollyonin / Ad Astra','Apollyonin/astra-theme-antigravity'),
      zh ? ' 视觉参考 · GPL-3.0-only · 非官方' : ' visuals · GPL-3.0-only · Unofficial');
    const legal = el('details');
    legal.append(el('summary','',zh?'来源与许可 · 无担保':'Credits & licenses · No warranty'),
      el('div','',zh ? '可按 GPLv3 再分发。2026-12-29 修改。详见 LICENSE、NOTICE、CREDITS.md。' : 'Redistribution under GPLv3. Modified 2026-12-29. See LICENSE, NOTICE and CREDITS.md.'),
      el('div','','MIT · 0DNANCY · AG Pulse · 月上寒 / LLYSH-HANNARI · Antigravity Chinese Localization Contributors · chimney / Deepy · Apollyonin'),
      el('div','','OFL 1.1 · JetBrains Mono · Saira · Tektur / Fontsource'));
    credits.append(legal);
    children.push(credits);
    drawer.replaceChildren(...children);
    paintRelease();
    syncStudioOptions();
    drawer.scrollTop = previousScroll;
    if (previousFocus) {
      const nextFocus = settingButtons.find(({ key, value }) =>
        key === previousFocus.key && value === previousFocus.value);
      nextFocus?.button.focus({ preventScroll: true });
    }
  }

  function toggleDrawer(force) {
    const next = typeof force === 'boolean' ? force : !drawerOpen;
    if (drawerOpen === next) return;
    drawerOpen = next;
    drawer.setAttribute('data-open', drawerOpen ? '1' : '0');
    studioBtn.setAttribute('aria-expanded', String(drawerOpen));
    if (drawerOpen) {
      work?.close();
      toggleUsage(false);
      rebuildDrawer();
      positionPopup(drawer);
      drawer.showPopover();
      drawer.querySelector('button').focus({ preventScroll: true });
      mascotStage?.notify?.('vial-opened');
      if (G.__cxMotionEngine && cfg.motionLevel !== 'off') {
        G.__cxMotionEngine.spring(
          drawer,
          [
            { opacity: 0, transform: 'translate3d(0, -8px, 0) scale(0.96)' },
            { opacity: 1, transform: 'translate3d(0, 0, 0) scale(1)' },
          ],
          { preset: 'snappy' }
        );
      }
    } else {
      drawer.hidePopover();
      studioBtn.focus({ preventScroll: true });
    }
  }

  studioBtn.addEventListener('click', (e) => { e.stopPropagation(); toggleDrawer(); });
  vialBox.addEventListener('click', () => {
    toggleUsage(!usage.matches(':popover-open'));
  });

  function positionPopup(popup) {
    const anchor = capsule.getBoundingClientRect();
    const above = anchor.top > G.innerHeight - anchor.bottom;
    const width = Math.min(popup === usage ? 356 : astra ? 390 : 326, G.innerWidth - 16);
    popup.style.right = `${Math.max(8, Math.min(G.innerWidth - width - 8, G.innerWidth - anchor.right))}px`;
    popup.style.top = above ? 'auto' : `${anchor.bottom + 8}px`;
    popup.style.bottom = above ? `${G.innerHeight - anchor.top + 8}px` : 'auto';
    popup.style.maxHeight = `${Math.max(32, (above ? anchor.top : G.innerHeight - anchor.bottom) - 16)}px`;
  }

  function toggleUsage(open) {
    if (open === usage.matches(':popover-open')) return;
    vialBox.setAttribute('aria-expanded', String(open));
    if (open) {
      work?.close();
      toggleDrawer(false);
      positionPopup(usage);
      usage.showPopover();
      usage.focus({ preventScroll: true });
      mountVial();
      vialInstance?.agitate(1.25);
      wakeVial();
    } else {
      usage.hidePopover();
      if (rafId) G.cancelAnimationFrame(rafId);
      rafId = lastFrameMs = 0;
    }
  }

  const rim = el('div', 'cx-prism-composer-rim');
  rim.setAttribute('aria-hidden', 'true');
  rim.setAttribute('data-cx-prism-ignore', '1');
  const submitGlow = el('div', 'cx-prism-submit-glow');
  submitGlow.setAttribute('aria-hidden', 'true');
  submitGlow.setAttribute('data-cx-prism-ignore', '1');
  const submitButtonSelector = 'button[type="submit"], button.bg-composer-primary';
  let submitTimer = 0;
  let submitAt = 0;
  function triggerSubmit() {
    if (!astra || destroyed || isPaused() || cfg.motionLevel === 'off' || cfg.motionLevel === 'subtle' ||
        cfg.performanceMode === 'performance') return;
    const now = Date.now();
    if (now - submitAt < 80) return;
    submitAt = now;
    if (submitTimer) G.clearTimeout(submitTimer);
    submitGlow.removeAttribute('data-active');
    void submitGlow.offsetWidth;
    submitGlow.setAttribute('data-active', '');
    submitTimer = G.setTimeout(() => {
      submitTimer = 0;
      submitGlow.removeAttribute('data-active');
    }, 900);
  }
  const onComposerClick = (event) => {
    const button = event.target?.closest?.(submitButtonSelector);
    if (!button || !composerRoot?.contains(button) || button.disabled || button.getAttribute('aria-disabled') === 'true') return;
    triggerSubmit();
  };
  const onComposerKeyDown = (event) => {
    if (event.key !== 'Enter' || event.shiftKey || event.altKey || event.ctrlKey || event.metaKey ||
        event.isComposing || event.keyCode === 229) return;
    const editor = event.target?.closest?.('.ProseMirror[contenteditable="true"]');
    if (!editor || !composerRoot?.contains(editor)) return;
    const submit = composerRoot.querySelector(submitButtonSelector);
    if (!submit || submit.disabled || submit.getAttribute('aria-disabled') === 'true' || !editor.textContent.trim()) return;
    triggerSubmit();
  };
  const onComposerLeave = () => {
    if (rimFrame) G.cancelAnimationFrame(rimFrame);
    rimFrame = 0;
    rim.removeAttribute('data-pointer');
  };
  const onComposerMove = (event) => {
    if (cfg.opticalGlass === 'off' || cfg.motionLevel === 'off' || event.pointerType === 'touch') return;
    if (rimFrame) G.cancelAnimationFrame(rimFrame);
    rimFrame = G.requestAnimationFrame(() => {
      rimFrame = 0;
      const rect = composerRoot?.getBoundingClientRect();
      if (!rect) return;
      rim.style.setProperty('--rim-x', `${event.clientX - rect.left}px`);
      rim.style.setProperty('--rim-y', `${event.clientY - rect.top}px`);
      rim.setAttribute('data-pointer', '');
    });
  };

  const composerResize = new ResizeObserver(([entry]) => {
    if (entry.target !== composerRoot) return;
    hostEl.toggleAttribute('data-narrow', entry.contentRect.width < 580);
    if (drawerOpen) positionPopup(drawer);
    if (usage.matches(':popover-open')) positionPopup(usage);
  });

  function setComposerRoot(next) {
    if (composerRoot === next) return;
    onComposerLeave();
    if (composerRoot) {
      composerRoot.removeAttribute('data-cx-prism-composer');
      composerRoot.removeEventListener('pointermove', onComposerMove);
      composerRoot.removeEventListener('pointerleave', onComposerLeave);
      composerRoot.removeEventListener('click', onComposerClick, true);
      composerRoot.removeEventListener('keydown', onComposerKeyDown, true);
      composerResize.unobserve(composerRoot);
      rim.remove();
      submitGlow.remove();
      submitGlow.removeAttribute('data-active');
      if (submitTimer) { G.clearTimeout(submitTimer); submitTimer = 0; }
    }
    composerRoot = next;
    if (!next) return;
    next.setAttribute('data-cx-prism-composer', '');
    next.appendChild(rim);
    next.appendChild(submitGlow);
    next.addEventListener('pointermove', onComposerMove, { passive: true });
    next.addEventListener('pointerleave', onComposerLeave, { passive: true });
    next.addEventListener('click', onComposerClick, true);
    next.addEventListener('keydown', onComposerKeyDown, true);
    composerResize.observe(next);
  }

  const overview = el('section', 'cx-prism-project-overview');
  overview.setAttribute('data-cx-prism-ignore', '1');
  const overviewToolbar = el('div', 'cx-prism-overview-toolbar');
  const overviewProject = el('select');
  const overviewRange = el('select');
  const overviewBody = el('div', 'cx-prism-overview-body');
  const overviewTooltip = el('div', 'cx-prism-overview-tooltip');
  overviewTooltip.id = 'cx-prism-overview-day';
  overviewTooltip.setAttribute('popover', 'manual');
  overviewTooltip.setAttribute('role', 'tooltip');
  const views = ['overview', 'models', 'quotas'];
  let overviewView = 'overview';
  let overviewSignature = '';
  const overviewTabs = new Map(views.map((view) => {
    const button = el('button');
    button.type = 'button';
    button.addEventListener('click', () => {
      overviewView = view;
      renderProjectOverview();
    });
    return [view, button];
  }));
  overviewToolbar.append(...overviewTabs.values(), overviewProject, overviewRange);
  const releaseBanner = el('button', 'cx-prism-release-banner');
  releaseBanner.type = 'button';
  releaseBanner.hidden = true;
  releaseBanner.addEventListener('click', () => {
    toggleDrawer(true);
    drawer.querySelector('.prism-release').open = true;
    drawer.querySelector('.prism-release summary').focus();
  });
  overview.append(releaseBanner, overviewToolbar, overviewBody, overviewTooltip);
  overviewProject.addEventListener('change', () => renderProjectOverview());
  overviewRange.addEventListener('change', () => renderProjectOverview());

  function overviewDate(offset = 0) {
    const date = new Date();
    date.setDate(date.getDate() - offset);
    return [date.getFullYear(), date.getMonth() + 1, date.getDate()]
      .map((part) => String(part).padStart(2, '0')).join('-');
  }

  const modelColors = ['#528dff', '#8584f8', '#ff7186', '#11bee3', '#23cdbc', '#f5a728', '#39cf97'];
  const overviewCounters = ['sessions', 'messages', 'tokens', 'input', 'cached'];
  const percentage = (part, total) => total > 0 ? `${(100 * part / total).toFixed(1)}%` : '—';

  function addModelMetrics(target, model, usage) {
    const detailed = typeof usage === 'object';
    const row = target.get(model) || { tokens: 0, input: 0, output: 0, cached: 0, detailed: true };
    row.tokens += detailed ? usage.tokens : usage;
    row.input += detailed ? usage.input : 0;
    row.output += detailed ? usage.output : 0;
    row.cached += detailed ? usage.cached : 0;
    row.detailed &&= detailed;
    target.set(model, row);
  }

  function hideOverviewTooltip() {
    if (overviewTooltip.matches(':popover-open')) overviewTooltip.hidePopover();
  }

  function dayPoint(className, day, data, text, lang, includeModels = false) {
    const point = el('button', className);
    point.type = 'button';
    point.tabIndex = -1;
    const date = new Date(`${day}T12:00:00`).toLocaleDateString(lang, { dateStyle: 'medium' });
    const detail = [
      `${text.tokens} ${(data?.tokens || 0).toLocaleString(lang)}`,
      `${text.messages} ${(data?.messages || 0).toLocaleString(lang)}`,
      `${text.cached} ${percentage(data?.cached || 0, data?.input || 0)}`,
    ];
    if (includeModels) {
      const top = [...data.models].sort(([, a], [, b]) => b.tokens - a.tokens).slice(0, 4);
      for (const [model, usage] of top) detail.push(`${model || text.unknownModel} · ${fmtTokens(usage.tokens)}`);
    }
    point.setAttribute('aria-label', `${date}, ${detail.join(', ')}`);
    function show() {
      overviewTooltip.replaceChildren(el('strong', '', date), ...detail.map((line) => el('div', '', line)));
      if (!overviewTooltip.matches(':popover-open')) overviewTooltip.showPopover();
      const anchor = point.getBoundingClientRect();
      const rect = overviewTooltip.getBoundingClientRect();
      const left = Math.max(8, Math.min(G.innerWidth - rect.width - 8, anchor.left + anchor.width / 2 - rect.width / 2));
      const top = anchor.top - rect.height - 6;
      overviewTooltip.style.left = `${left}px`;
      overviewTooltip.style.top = `${top >= 8 ? top : Math.min(G.innerHeight - rect.height - 8, anchor.bottom + 6)}px`;
    }
    point.addEventListener('pointerenter', show);
    point.addEventListener('pointerleave', hideOverviewTooltip);
    point.addEventListener('focus', show);
    point.addEventListener('blur', hideOverviewTooltip);
    return point;
  }

  function enableDayNavigation(container, points, stride) {
    if (!points.length) return;
    points.at(-1).tabIndex = 0;
    container.addEventListener('focusin', (event) => {
      if (!points.includes(event.target)) return;
      for (const point of points) point.tabIndex = point === event.target ? 0 : -1;
    });
    container.addEventListener('keydown', (event) => {
      if (event.key === 'Escape') {
        hideOverviewTooltip();
        return;
      }
      const index = points.indexOf(event.target);
      const offset = { ArrowLeft: -stride, ArrowRight: stride, ArrowUp: -1, ArrowDown: 1 }[event.key];
      if (index < 0 || offset === undefined) return;
      event.preventDefault();
      points[Math.max(0, Math.min(points.length - 1, index + offset))].focus();
    });
  }

  function renderModelUsage(daily, ranked, totals, text, lang) {
    const days = [...daily].filter(([, day]) => day.tokens > 0).sort(([a], [b]) => a.localeCompare(b));
    if (!days.length) {
      overviewBody.appendChild(el('p', 'cx-prism-overview-note', text.missing));
      return;
    }
    const models = new Map(ranked.map(([model], i) => [model, model ? modelColors[i % modelColors.length] : '#9299ab']));
    const peak = days.reduce((highest, [, day]) => Math.max(highest, day.tokens), 1);
    const unit = 10 ** Math.floor(Math.log10(peak)) / 2;
    const max = Math.ceil(peak / unit) * unit;
    const chart = el('div', 'cx-prism-model-chart');
    const axis = el('div', 'cx-prism-model-axis');
    axis.setAttribute('aria-hidden', 'true');
    for (let tick = 4; tick >= 0; tick--) axis.appendChild(el('span', '', fmtTokens(max * tick / 4)));
    const scroll = el('div', 'cx-prism-model-scroll');
    scroll.addEventListener('scroll', hideOverviewTooltip, { passive: true });
    const track = el('div', 'cx-prism-model-track');
    track.style.setProperty('--model-days', days.length);
    track.setAttribute('role', 'group');
    track.setAttribute('aria-label', text.dailyTokens);
    const points = [];
    for (const [day, data] of days) {
      const point = dayPoint('cx-prism-model-day', day, data, text, lang, true);
      const stack = el('span', 'cx-prism-model-stack');
      for (const [model, color] of models) {
        const tokens = data.models.get(model)?.tokens;
        if (!tokens) continue;
        const slice = el('span');
        slice.style.height = `${100 * tokens / max}%`;
        slice.style.backgroundColor = color;
        stack.appendChild(slice);
      }
      const label = new Date(`${day}T12:00:00`).toLocaleDateString(lang, { month: 'short', day: 'numeric' });
      point.append(stack, el('span', 'cx-prism-model-date', label));
      points.push(point);
    }
    track.append(...points);
    enableDayNavigation(track, points, 1);
    const line = el('canvas', 'cx-prism-model-trend');
    line.setAttribute('aria-hidden', 'true');
    line.width = Math.min(4096, Math.max(576, days.length * 72));
    line.height = 256;
    const ctx = line.getContext('2d');
    if (ctx) {
      const xStep = line.width / days.length;
      const coords = days.map(([, day], i) => [(i + 0.5) * xStep, line.height - 2 - day.tokens / max * (line.height - 4)]);
      ctx.strokeStyle = modelColors[0];
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(...coords[0]);
      for (let i = 1; i < coords.length; i++) {
        const [x0, y0] = coords[i - 1], [x, y] = coords[i];
        ctx.bezierCurveTo(x0 + xStep * 0.45, y0, x - xStep * 0.45, y, x, y);
      }
      ctx.stroke();
      ctx.fillStyle = ctx.strokeStyle;
      for (const [x, y] of coords) {
        ctx.beginPath();
        ctx.arc(x, y, 3, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    track.appendChild(line);
    scroll.appendChild(track);
    chart.append(axis, scroll);

    const table = el('table', 'cx-prism-model-table');
    const heading = table.createTHead().insertRow();
    for (const label of [text.models, text.input, text.output, text.cached, text.share]) {
      const cell = el('th', '', label);
      cell.scope = 'col';
      heading.appendChild(cell);
    }
    const body = table.createTBody();
    for (const [model, data] of ranked) {
      const row = body.insertRow();
      const label = row.insertCell();
      const tag = el('span', 'cx-prism-model-name', model || text.unknownModel);
      const swatch = el('span', 'cx-prism-model-swatch');
      swatch.style.backgroundColor = models.get(model);
      tag.title = tag.textContent;
      label.append(swatch, tag);
      row.insertCell().textContent = data.detailed ? fmtTokens(data.input) : '—';
      row.insertCell().textContent = data.detailed ? fmtTokens(data.output) : '—';
      row.insertCell().textContent = data.detailed ? percentage(data.cached, data.input) : '—';
      row.insertCell().textContent = percentage(data.tokens, totals.tokens);
    }
    overviewBody.append(chart, table, el('p', 'cx-prism-overview-note', text.footer + ' · ' + text.outputNote));
    scroll.scrollLeft = scroll.scrollWidth;
  }

  function renderProjectOverview() {
    if (!overview.isConnected) return;
    const lang = resolveLang();
    const zh = lang === 'zh-CN';
    const text = zh ? {
      overview: '概览', models: '模型', quotas: '模型配额', projects: '全部项目', other: '无项目',
      period: '时间范围', all: '全部', month: '30 天', week: '7 天', waiting: '正在载入本地会话统计…',
      missing: '没有本地记录', sessions: '新聊天数', messages: '消息数', tokens: 'Token 总量',
      active: '活跃天数', cached: '缓存命中率', model: '最常用模型', history: '最近活动',
      less: '用量低', more: '用量高',
      input: '输入', output: '输出', share: '占比', dailyTokens: '每日模型 Token 用量', unknownModel: '未知模型',
      footer: '仅统计此设备的本地会话记录', outputNote: '输出包含推理 Token',
    } : {
      overview: 'Overview', models: 'Models', quotas: 'Quotas', projects: 'All projects', other: 'No project',
      period: 'Date range', all: 'All time', month: '30 days', week: '7 days', waiting: 'Loading local session statistics…',
      missing: 'No local records', sessions: 'New chats', messages: 'Messages', tokens: 'Total tokens',
      active: 'Active days', cached: 'Cache hit rate', model: 'Top model', history: 'Recent activity',
      less: 'Less usage', more: 'More usage',
      input: 'Input', output: 'Output', share: 'Share', dailyTokens: 'Daily model token usage', unknownModel: 'Unknown model',
      footer: 'Based on session records stored on this device', outputNote: 'Output includes reasoning tokens',
    };
    const projects = telemetry.projects;
    const projectId = overviewProject.value;
    const range = overviewRange.value;
    const today = overviewDate();
    const source = overviewView === 'quotas'
      ? [telemetry.primaryUsedPct, telemetry.secondaryUsedPct, telemetry.quotaTimestamp, telemetry.quotaStale]
      : projectRevision;
    const signature = JSON.stringify([lang, overviewView, projectId, range, today, source]);
    if (signature === overviewSignature) return;
    overviewSignature = signature;
    hideOverviewTooltip();
    overview.setAttribute('aria-label', text.overview);
    for (const [view, button] of overviewTabs) {
      button.textContent = text[view];
      button.setAttribute('aria-pressed', String(overviewView === view));
    }
    overviewProject.setAttribute('aria-label', text.projects);
    overviewRange.setAttribute('aria-label', text.period);
    function setOptions(select, entries, value) {
      const options = entries.map(([key, label]) => {
        const option = el('option', '', label);
        option.value = key;
        return option;
      });
      select.replaceChildren(...options);
      select.value = entries.some(([key]) => key === value) ? value : entries[0][0];
    }
    if (overviewView !== 'quotas') {
      setOptions(overviewProject, [['', text.projects], ...(projects || []).map((project) => [project.id, project.label || text.other])], projectId);
      setOptions(overviewRange, [['', text.all], ['30', text.month], ['7', text.week]], range);
    }
    overviewProject.hidden = overviewRange.hidden = overviewView === 'quotas';
    overviewBody.replaceChildren();

    const cards = el('div', 'cx-prism-overview-cards');
    const addCard = (label, value) => {
      const card = el('div', 'cx-prism-overview-card');
      const content = el('strong', '', value);
      content.title = value;
      card.append(el('span', '', label), content);
      cards.appendChild(card);
    };
    if (overviewView === 'quotas') {
      const headroom = (used) => Number.isFinite(used) ? `${Math.max(0, Math.min(100, Math.floor(100 - used)))}%` : '—';
      const tr = I18N[lang];
      addCard(tr.quota5h, headroom(telemetry.primaryUsedPct));
      addCard(tr.quota7d, headroom(telemetry.secondaryUsedPct));
      const note = [telemetry.primaryUsedPct, telemetry.secondaryUsedPct].some(Number.isFinite)
        ? quotaLabel(tr, lang) : tr.quotaUnavailable;
      overviewBody.append(cards, el('p', 'cx-prism-overview-note', note));
      return;
    }
    if (!Array.isArray(projects)) {
      overviewBody.appendChild(el('p', 'cx-prism-overview-note', text.waiting));
      return;
    }
    const cutoff = overviewRange.value ? overviewDate(Number(overviewRange.value) - 1) : '';
    const daily = new Map();
    const models = new Map();
    const totals = { sessions: 0, messages: 0, tokens: 0, input: 0, cached: 0 };
    for (const project of projects) {
      if (overviewProject.value && project.id !== overviewProject.value) continue;
      for (const [day, row] of Object.entries(project.days)) {
        if (cutoff && day < cutoff) continue;
        const data = daily.get(day) || { sessions: 0, messages: 0, tokens: 0, input: 0, cached: 0, models: new Map() };
        daily.set(day, data);
        for (const key of overviewCounters) {
          totals[key] += row[key];
          data[key] += row[key];
        }
        let modelled = 0;
        for (const [model, usage] of Object.entries(row.models)) {
          addModelMetrics(models, model, usage);
          addModelMetrics(data.models, model, usage);
          modelled += typeof usage === 'object' ? usage.tokens : usage;
        }
        // An older daemon reports token totals without a slice for unknown models.
        if (row.tokens > modelled) {
          addModelMetrics(models, '', row.tokens - modelled);
          addModelMetrics(data.models, '', row.tokens - modelled);
        }
      }
    }
    const ranked = [...models.entries()].sort((a, b) => b[1].tokens - a[1].tokens);
    if (overviewView === 'models') {
      renderModelUsage(daily, ranked, totals, text, lang);
      return;
    }
    addCard(text.sessions, totals.sessions.toLocaleString(lang));
    addCard(text.messages, totals.messages.toLocaleString(lang));
    addCard(text.tokens, fmtTokens(totals.tokens));
    addCard(text.active, String([...daily.values()].filter((day) => day.tokens || day.messages).length));
    addCard(text.cached, totals.input ? `${(100 * totals.cached / totals.input).toFixed(1)}%` : '—');
    addCard(text.model, ranked.find(([model]) => model)?.[0] || '—');
    const heatmap = el('div', 'cx-prism-overview-heatmap');
    heatmap.setAttribute('role', 'group');
    heatmap.setAttribute('aria-label', text.history);
    const cells = [];
    const heatmapStart = overviewDate(139);
    let heatmapMin = Infinity;
    let heatmapMax = 0;
    for (const [day, data] of daily) {
      if (day < heatmapStart || day > today || !data.tokens) continue;
      heatmapMin = Math.min(heatmapMin, data.tokens);
      heatmapMax = Math.max(heatmapMax, data.tokens);
    }
    const heatmapSpread = heatmapMax > heatmapMin ? Math.log(heatmapMax / heatmapMin) : 0;
    for (let offset = 139; offset >= 0; offset--) {
      const day = overviewDate(offset);
      const data = daily.get(day);
      const activity = data?.tokens || 0;
      const cell = dayPoint('cx-prism-overview-day', day, data, text, lang);
      if (activity > 0) {
        const fraction = heatmapSpread > 0 ? Math.log(activity / heatmapMin) / heatmapSpread : 1;
        cell.style.setProperty('--cx-prism-day-strength', `${(20 + 80 * fraction).toFixed(2)}%`);
      }
      cells.push(cell);
    }
    heatmap.append(...cells);
    enableDayNavigation(heatmap, cells, 7);
    const legend = el('div', 'cx-prism-heatmap-legend');
    legend.appendChild(el('span', '', text.less));
    for (const lightness of [0, 25, 50, 75, 100]) {
      const swatch = el('span', 'cx-prism-heatmap-swatch');
      swatch.setAttribute('aria-hidden', 'true');
      swatch.style.setProperty('--cx-prism-day-strength', `${lightness}%`);
      legend.appendChild(swatch);
    }
    legend.appendChild(el('span', '', text.more));
    overviewBody.append(cards, heatmap, legend, el('p', 'cx-prism-overview-note', text.footer));
  }

  function syncComposer() {
    const editors = [...document.querySelectorAll('[class*="ComposerLayoutRoot"] .ProseMirror[contenteditable="true"]')]
      .filter(el => el.getClientRects().length && !el.closest('[inert], [aria-hidden="true"], [role="dialog"], dialog'));
    // Never move the rail into a modal, to the body above an inert app, or to
    // the outgoing editor of a two-editor transition. Wait for a unique target.
    if (editors.length !== 1) return;
    const next = editors[0].closest('[class*="ComposerLayoutRoot"]');
    if (!next?.closest('main, [role="main"]')) return;
    setComposerRoot(next);
    const pane = next?.closest('main');
    // Dot uses its own transcript and has no local rollout ID. It isn't project home.
    const dot = !!next.closest('[data-dot-composer]');
    hostEl.toggleAttribute('data-ax-dot', dot);
    projectHome = Boolean(!dot && !telemetry.threadId && pane && ![...pane.querySelectorAll('[data-app-action-timeline-scroll]')].some((node) => node.getClientRects().length));
    if (projectHome) {
      if (overview.nextElementSibling !== next) next.before(overview);
      renderProjectOverview();
    } else if (overview.isConnected) {
      hideOverviewTooltip();
      overview.remove();
    }
    // During a run Codex replaces Submit with a plain Stop button, but keeps
    // the footer action group. Older layouts only expose the submit anchor.
    const controls = next?.querySelector('[class*="ComposerLayoutFooter"] [class*="FooterActions"].ms-auto')
      || next?.querySelector('[class*="ComposerLayoutFooter"] button:is([type="submit"], .bg-composer-primary)')?.closest('.ms-auto');
    // Astra owns a separate full-width status rail; never steal horizontal
    // space from native model, permissions, send or stop controls.
    syncAstra();
    panel?.sync(next, telemetry, resolveLang(), cfg.astraMission);
    const dock = astra ? next : controls?.closest('[class*="ComposerLayoutRoot"]') === next ? controls : null;
    if (composerControls === dock && hostEl.isConnected && (!dock || hostEl.parentElement === dock)) return;
    work?.close();
    if (drawerOpen) toggleDrawer(false);
    toggleUsage(false);
    composerControls = dock;
    hostEl.toggleAttribute('data-docked', Boolean(dock));
    if (astra && dock) dock.append(hostEl);
    else if (dock) dock.prepend(hostEl);
    else (document.body || document.documentElement).appendChild(hostEl);
    wakeVial();
  }

  // The editor may stop propagation before the window bubble listener. Only
  // claim the exact deck accelerator; do not consume ordinary input or AltGr.
  const onDeckKey = (e) => {
    const key=e.shiftKey?'P':'J';
    if ((e.shiftKey ? !studio : !work || studio?.isOpen()) || destroyed || !e.altKey || e.ctrlKey || e.metaKey ||
        e.isComposing || e.keyCode === 229 || e.getModifierState?.('AltGraph') ||
        (e.code !== 'Key'+key && String(e.key).toUpperCase() !== key)) return;
    if (!hostEl.isConnected || hostEl.closest('[inert],[aria-hidden="true"]') || document.querySelector('dialog:modal')) return;
    e.preventDefault();
    e.stopPropagation();
    if (!e.repeat) { if(e.shiftKey) studio.isOpen()?studio.close():studio.open(); else work.toggle(); }
  };
  const onKeyDown = (e) => {
    if (e.defaultPrevented || e.isComposing || studio?.isOpen()) return;
    if (e.key === 'Escape' && e.target === hostEl && (drawerOpen || usage.matches(':popover-open'))) {
      e.preventDefault();
      if (drawerOpen) toggleDrawer(false);
      else {
        toggleUsage(false);
        vialBox.focus({ preventScroll: true });
      }
      return;
    }
    if (e.altKey && !e.ctrlKey && !e.metaKey && String(e.key).toLowerCase() === 'p') {
      e.preventDefault();
      toggleDrawer();
    }
  };
  const onOutsidePointer = (e) => {
    if (e.target === hostEl) return;
    work?.close();
    if (drawerOpen) toggleDrawer(false);
    toggleUsage(false);
  };
  const onWinResize = () => {
    syncComposer();
    syncMascotStageGeometry();
    if (drawerOpen) positionPopup(drawer);
    if (usage.matches(':popover-open')) positionPopup(usage);
  };
  document.addEventListener('pointerdown', onOutsidePointer, true);
  if (work || studio) G.addEventListener('keydown', onDeckKey, true);
  G.addEventListener('keydown', onKeyDown);
  G.addEventListener('resize', onWinResize, { passive: true });

  // Mount Shallow-Water Vial
  function stepVialLoop(now) {
    rafId = 0;
    if (destroyed || isPaused() || !vialInstance || !usage.matches(':popover-open')) return;
    const dt = lastFrameMs > 0 ? Math.min(0.05, (now - lastFrameMs) / 1000) : 0.016;
    lastFrameMs = now;
    vialInstance.step(dt);
    if (!vialInstance.isSettled()) {
      rafId = G.requestAnimationFrame(stepVialLoop);
    } else {
      lastFrameMs = 0;
    }
  }

  function wakeVial() {
    if (destroyed || isPaused() || !vialInstance || !usage.matches(':popover-open')) return;
    if (!rafId) rafId = G.requestAnimationFrame(stepVialLoop);
  }

  function mountVial() {
    if (vialInstance || !G.__cxVialCore?.mountPhysicalWaterVial) return;
    vialInstance = G.__cxVialCore.mountPhysicalWaterVial(vialCanvas, {
      onWake: wakeVial,
      fill: telemetry.fillRatio || 0.12,
      getState: () => ({
        isDark: isEffectiveDark(),
        lightPreset: cfg.lightPreset,
        palette: cfg.palette,
        accentTone: cfg.accentTone,
        motion: cfg.motionLevel,
        fill: telemetry.fillRatio || 0.12,
        maxTokens: telemetry.contextWindow || 272000,
        critical: Boolean(telemetry.critical),
        streaming: Boolean(telemetry.streaming),
        ratios: [
          0.12,
          Math.max(0.1, (telemetry.cachedTokens || 0) / Math.max(1, telemetry.contextWindow || 272000)),
          Math.max(0.06, ((telemetry.contextTokens || 0) - (telemetry.cachedTokens || 0)) / Math.max(1, telemetry.contextWindow || 272000)),
        ],
      }),
    });
  }

  if (G.__cxMotionEngine && typeof G.__cxMotionEngine.bindMicroInteractions === 'function') {
    motionBinding = G.__cxMotionEngine.bindMicroInteractions(document);
  }

  function checkSidebarGlide() {
    if (!G.__cxMotionEngine || cfg.motionLevel === 'off') return;
    const active = document.querySelector('[data-app-action-sidebar-thread-active="true"]')
      || document.querySelector('[data-app-action-sidebar-thread-selected="true"]');
    if (!active) return;
    const tid = active.getAttribute('data-app-action-sidebar-thread-id') || active.textContent?.slice(0, 32) || '';
    const rect = active.getBoundingClientRect();
    if (prevActiveRowId && prevActiveRowId !== tid && prevActiveRowRect && rect.width > 0) {
      G.__cxMotionEngine.spring(
        active,
        [{ transform: 'translate3d(-4px, 0, 0) scale(0.985)' }, { transform: 'translate3d(0, 0, 0) scale(1)' }],
        { preset: 'indicator' }
      );
      rippleCtl?.pulse(0.75);
      queueLayout();
    }
    prevActiveRowId = tid;
    prevActiveRowRect = rect;
  }

  const turnSelector = '[data-conversation-role], [data-history-message-id]';
  function tagNewTurns(root) {
    const turns = root.matches(turnSelector) ? [root] : root.querySelectorAll(turnSelector);
    for (const node of turns) {
      if (seenTurns.has(node)) continue;
      seenTurns.add(node);
      if (cfg.streamFeather === 'on' && cfg.motionLevel !== 'off') {
        node.setAttribute('data-cx-prism-turn-enter', '1');
        turnTimers.set(node, setTimeout(() => {
          turnTimers.delete(node);
          node.removeAttribute('data-cx-prism-turn-enter');
        }, 420));
      }
      rippleCtl?.queueZones?.();
      rippleCtl?.pulse(0.85);
    }
  }

  for (const n of document.querySelectorAll('[data-conversation-role], [data-history-message-id]')) {
    seenTurns.add(n);
  }

  function queueLayout() {
    if (destroyed || isPaused() || mascotLayoutTimer) return;
    mascotLayoutTimer = setTimeout(() => {
      mascotLayoutTimer = 0;
      if (destroyed || isPaused()) return;
      syncComposer();
      rippleCtl?.sync();
      syncMascotStageGeometry();
      caretCtl?.bumpMetricsEpoch();
    }, 90);
  }

  function syncFocus(event) {
    if (destroyed) return;
    const blurred = event?.type === 'blur' || (event?.type !== 'focus' && document.hasFocus?.() === false);
    if (blurred || document.hidden) {
      themeRoot.setAttribute('data-cx-prism-win-blur', '1');
      if (rafId) G.cancelAnimationFrame(rafId);
      rafId = lastFrameMs = 0;
      onComposerLeave();
      rippleCtl?.sync();
    } else {
      themeRoot.removeAttribute('data-cx-prism-win-blur');
      syncThread();
      if (event) queueLayout();
      wakeVial();
    }
    if (event) syncAstra();
  }

  const routeAttrs = ['data-app-action-sidebar-thread-selected', 'data-app-action-sidebar-thread-active',
    'data-app-action-sidebar-thread-id', 'data-app-action-sidebar-thread-host-id', 'data-app-action-sidebar-thread-kind',
    'data-sidebar-archive-thread-id', 'aria-current'];
  const routeSelector = routeAttrs.map((attr) => '[' + attr + ']').join(',');
  const layoutSelector = 'main, [class*="ComposerLayoutRoot"], [class*="ComposerLayoutFooter"], .ProseMirror, [data-app-action-timeline-scroll], [role="menu"], [role="dialog"], [data-radix-menu-content]';
  const domObserver = new MutationObserver((records) => {
    if (destroyed) return;
    let sidebarTouched = false;
    let layoutTouched = panel?.missing() || !hostEl.isConnected || (composerRoot && !composerRoot.isConnected);
    for (const rec of records) {
      if (rec.type === 'attributes') {
        if (routeAttrs.includes(rec.attributeName)) sidebarTouched = true;
        else if (!rec.target.closest?.('[data-cx-prism-ignore]') &&
          (rec.target.contains?.(composerRoot) || rec.target.matches?.('.ProseMirror, [class*="ComposerLayoutRoot"]') ||
           (composerRoot?.contains(rec.target) && rec.target.querySelector?.('.ProseMirror')))) layoutTouched = true;
        continue;
      }
      const target = rec.target;
      // Ignore our own chart/mascot updates and streamed fragments inside a
      // mounted message. Composer height is tracked by ResizeObserver.
      if (target.closest?.('[data-cx-prism-ignore], .ProseMirror, ' + turnSelector)) continue;
      for (const nodes of [rec.addedNodes, rec.removedNodes]) {
        for (const n of nodes) {
          if (n.nodeType !== 1 || n.hasAttribute('data-cx-prism-ignore')) continue;
          if (nodes === rec.addedNodes) tagNewTurns(n);
          if (n.matches(turnSelector)) continue;
          if (!sidebarTouched && (n.matches(routeSelector) || n.querySelector(routeSelector))) sidebarTouched = true;
          if (!layoutTouched && (n.matches(layoutSelector) || n.querySelector(layoutSelector)
            || target.closest?.('[class*="ComposerLayoutFooter"]'))) layoutTouched = true;
        }
      }
    }
    if (sidebarTouched || layoutTouched) syncThread();
    if (sidebarTouched && !isPaused()) checkSidebarGlide();
    if (layoutTouched) queueLayout();
  });

  domObserver.observe(document.documentElement, {
    attributes: true, attributeFilter: [...routeAttrs, 'aria-hidden', 'inert', 'contenteditable', 'data-dot-composer'], subtree: true, childList: true,
  });
  for (const type of ['popstate', 'hashchange']) G.addEventListener(type, syncThread);
  for (const type of ['focus', 'blur']) G.addEventListener(type, syncFocus);
  document.addEventListener('visibilitychange', syncFocus);

  // Initial sync
  themeObserver.observe(themeRoot, { attributes: true, attributeFilter: ['data-theme'] });
  systemTheme?.addEventListener('change', refreshTheme);
  syncFocus();
  syncThread();
  syncRootAttributes();
  refreshTheme();
  renderTelemetryHud();
  syncComposer();
  rippleCtl?.sync();
  syncMascotLifecycle();
  caretCtl?.queue(false, false, true);
  wakeVial();

  startExtras();
  studio?.refresh();

  // Only a daemon-owned mount has a lease. Do not leave stale task or quota
  // displays indefinitely after the tray process or its CDP connection dies.
  let leaseTimer, leaseUntil = 0;
  function checkLease() {
    if (destroyed) return;
    const remaining = leaseUntil - Date.now();
    if (remaining > 0) leaseTimer = setTimeout(checkLease, remaining);
    else if (G.__codexPrism?.keepAlive === keepAlive) G.__codexPrism.teardown();
  }
  function keepAlive() {
    if (destroyed) return false;
    leaseUntil = Date.now() + 90000;
    if (!leaseTimer) leaseTimer = setTimeout(checkLease, 90000);
    return true;
  }
  // A background window may skip the debounced observer entirely. Reuse its
  // existing client after the daemon has validated the new main and footer.
  function reconcileLayout(root) {
    if (destroyed || !root?.isConnected || document.documentElement !== themeRoot) return;
    const main = root.closest('main, [role="main"]');
    const redock = composerRoot !== root || !root.hasAttribute('data-cx-prism-composer') ||
      !hostEl.isConnected || (astra && hostEl.parentElement !== root) || panel?.missing();
    if (redock) {
      syncThread();
      if (composerRoot === root && !root.hasAttribute('data-cx-prism-composer')) root.setAttribute('data-cx-prism-composer', '');
      syncComposer();
    }
    if (!themeRoot.hasAttribute('data-cx-prism') || !themeRoot.hasAttribute('data-cx-prism-theme') ||
        (astra && !themeRoot.hasAttribute('data-cx-prism-astra'))) {
      syncRootAttributes();
      refreshTheme();
    } else if (astra && (!main?.hasAttribute('data-cx-prism-astra-surface') || !main.querySelector(':scope > .cx-prism-astra-plate'))) {
      syncAstra();
    }
  }
  G.__codexPrism = {
    reconcileLayout,
    keepAlive,
    version: PRISM_VERSION,
    getConfig: () => Object.assign({}, cfg),
    isStudioOpen: () => drawerOpen,
    getTelemetry: publicTelemetry,
    updateConfig(nextCfg) {
      if (nextCfg?.workspaceSkin && nextCfg.workspaceSkin !== cfg.workspaceSkin) return false;
      applyConfigPatch(nextCfg || {}, false);
      return true;
    },
    updateTelemetry(nextTel) {
      if (destroyed || !nextTel || typeof nextTel !== 'object') return false;
      syncThread();
      const { projects, usageHistory, windowBoard, ...windowData } = nextTel;
      if (usageHistory !== undefined) telemetry.usageHistory=usageHistory;
      if (Array.isArray(windowBoard) && cfg.astraMission !== 'off') work?.board(windowBoard);
      const changedProjects = Array.isArray(projects) && projects !== telemetry.projects;
      if (changedProjects) {
        telemetry.projects = projects;
        projectRevision++;
        if (overviewView !== 'quotas') renderProjectOverview();
      }
      if (!Object.keys(windowData).length) {
        if (usageHistory !== undefined) work?.refresh();
        return changedProjects || Array.isArray(projects) || Array.isArray(windowBoard) || usageHistory !== undefined;
      }
      if (windowData.threadId !== telemetry.threadId) return false;
      const prevFill = telemetry.fillRatio;
      const prevTok = telemetry.contextTokens;
      const wasStreaming = Boolean(telemetry.streaming);
      if (!astra || cfg.astraMission === 'off') windowData.mission = windowData.turnState = null;
      telemetry = { ...telemetry, ...windowData };
      work?.refresh();
      renderTelemetryHud();
      if (overviewView === 'quotas') renderProjectOverview();
      if (vialInstance && usage.matches(':popover-open')) {
        if (Math.abs((telemetry.fillRatio || 0) - (prevFill || 0)) > 0.003) {
          vialInstance.agitate(1.35);
        } else if (telemetry.contextTokens > prevTok && prevTok > 0) {
          vialInstance.spawnDroplet();
        }
        wakeVial();
      }
      if (mascotStage) {
        mascotStage.setState({
          camp: resolveCampFromModel(telemetry.modelName),
          streaming: Boolean(telemetry.streaming),
        });
        if (wasStreaming && !telemetry.streaming) {
          mascotStage.notify?.('streamDone', { error: false });
          rippleCtl?.pulse(1.2);
        }
        if (telemetry.critical) mascotStage.notify?.('vial-high');
      }
      if (telemetry.streaming) rippleCtl?.wake();
      return true;
    },
    openStudio() { toggleDrawer(true); },
    openAstraStudio(page) { studio?.open(page); },
    activePanel(){
      if(studio?.isOpen())return {studio:studio.currentPage()};
      const deck=work?.currentPage();return deck ? {deck} : null;
    },
    restorePanel(page){
      if(page.studio)studio?.open(page.studio);
      else if(page.deck)work?.open(page.deck);
    },
    triggerMascotDemo(kind = 'theater') { mascotStage?.triggerDemo?.(kind); },
    pulseRipple(strength = 1.2) { rippleCtl?.pulse(strength); },
    getDebugState() {
      return {
        version: PRISM_VERSION,
        mounted: !destroyed && Boolean(document.getElementById(HOST_ID)),
        styleMounted: Boolean(document.getElementById(STYLE_ID)),
        effectiveDark: isEffectiveDark(),
        config: Object.assign({}, cfg),
        telemetry: publicTelemetry(),
        vial: vialInstance ? vialInstance.getDebugState() : null,
        ripple: rippleCtl ? rippleCtl.getDebugState() : null,
        mascot: mascotStage ? mascotStage.getLayoutSnapshot() : null,
        smoothCaretEnabled: cfg.smoothCaret === 'on',
      };
    },
    teardown() {
      if (destroyed) return true;
      destroyed = true;
      clearTimeout(leaseTimer);
      if (rafId) { G.cancelAnimationFrame(rafId); rafId = 0; }
      if (mascotLayoutTimer) { clearTimeout(mascotLayoutTimer); mascotLayoutTimer = 0; }
      for (const [node, id] of turnTimers) {
        clearTimeout(id);
        node.removeAttribute('data-cx-prism-turn-enter');
      }
      turnTimers.clear();
      for (const type of ['popstate', 'hashchange']) G.removeEventListener(type, syncThread);
      for (const type of ['focus', 'blur']) G.removeEventListener(type, syncFocus);
      document.removeEventListener('visibilitychange', syncFocus);
      if (work || studio) G.removeEventListener('keydown', onDeckKey, true);
      G.removeEventListener('keydown', onKeyDown);
      G.removeEventListener('resize', onWinResize);
      document.removeEventListener('pointerdown', onOutsidePointer, true);
      for(const feature of extras.splice(0))try{feature.destroy();}catch{}
      studio?.destroy();
      work?.destroy();
      panel?.clear();
      G.__cxAstraSkin?.teardown();
      setComposerRoot(null);
      composerResize.disconnect();
      overview.remove();
      for (const off of caretListeners) { try { off(); } catch {} }
      caretListeners.length = 0;
      try { domObserver.disconnect(); } catch {}
      systemTheme?.removeEventListener('change', refreshTheme);
      syncHostTheme(null);
      themeObserver.disconnect();
      try { motionBinding?.unbind?.(); } catch {}
      try { caretCtl?.teardown?.(); } catch {}
      try { typingBridge?.dispose?.(); } catch {}
      try { rippleCtl?.dispose?.(); } catch {}
      try { mascotStage?.dispose?.(); } catch {}
      try { G.__cxDualMascotRig?.dispose?.(document); } catch {}
      try { mascotAnchorRo?.disconnect?.(); } catch {}
      try { vialInstance?.dispose?.(); } catch {}
      vialInstance = rippleCtl = caretCtl = typingBridge = mascotStage = mascotAnchorRo = observedMascotAnchor = null;

      const root = document.documentElement;
      for (const attr of [
        'data-cx-prism-astra', 'data-cx-prism', 'data-cx-prism-theme', 'data-cx-prism-palette', 'data-cx-prism-light', 'data-cx-prism-accent',
        'data-cx-prism-corners', 'data-cx-prism-glass', 'data-cx-prism-motion',
        'data-cx-prism-feather', 'data-cx-prism-perf-mode', 'data-cx-prism-mascot-drag', 'data-cx-prism-win-blur',
      ]) {
        root.removeAttribute(attr);
      }
      document.getElementById(STYLE_ID)?.remove();
      document.getElementById(HOST_ID)?.remove();
      document.getElementById(MASCOT_STAGE_ID)?.remove();
      document.getElementById('ag-prism-habitat-light-css')?.remove();
      for (const key of [
        '__codexPrism', '__codexPrismBundleHash', '__codexPrismSelectedThread',
        '__CODEX_PRISM_INIT_CONFIG__', '__CODEX_PRISM_INIT_TELEMETRY__',
        '__cxMotionEngine', '__agMotionEngine', '__cxVialCore', '__agVialCore',
        '__cxRippleCore', '__agCsRippleCore', '__cxRippleHost', '__cxSmoothCaret', '__agPrismSmoothCaret',
        'AstraStudio','__cxAstraMeter','__cxAstraDock', '__cxAstraSkin', '__cxWorkbench', 'AstraUsage', 'AstraCapsule', 'AstraFlow', 'AstraOrganizer', '__cxDualMascotRig', '__agDualMascotRig', '__agPrismMascotArt',
      ]) {
        try { delete G[key]; } catch {}
      }
      return true;
    },
  };
})(typeof globalThis !== 'undefined' ? globalThis : window);
