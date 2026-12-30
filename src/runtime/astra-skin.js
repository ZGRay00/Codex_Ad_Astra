// Codex Prism - R3 orbital plate. The client owns phase selection and DOM resync.
(function (G) {
  'use strict';
  if (typeof document === 'undefined') return;
  G.__cxAstraSkin?.teardown?.();

  const surfaceAttr = 'data-cx-prism-astra-surface';
  const paletteAttr = 'data-cx-prism-astra-palette';
  const glassAttr = 'data-cx-prism-astra-glass';
  const motionAttr = 'data-cx-prism-astra-motion';
  const phaseAttr = 'data-cx-prism-astra-phase';
  const fontAttr = 'data-cx-prism-astra-font';
  const densityAttr = 'data-cx-prism-astra-density';
  const pathAttr = 'data-cx-prism-astra-path';
  const phases = ['lunar', 'starfield', 'rhine', 'stasis', 'monochrome', 'cathode'];

  // Only closed-set values reach document attributes; no inline paints or
  // class mutations on host rows. Keep the rail themed between main mounts.
  function option(key, value) {
    const root = document.documentElement;
    if (!root.matches(`[${key}="${value}"]`)) root.setAttribute(key, value);
  }
  const mainSelector = 'main, [role="main"]';
  const composer = '[data-cx-prism-composer]';
  const timeline = '[data-app-action-timeline-scroll], [data-pip-anchor-host="codex-main-thread"], .thread-scroll-container';
  const excluded = '[hidden], [inert], [aria-hidden="true"], [role="dialog"], [data-cx-prism-ignore], [data-conversation-role]';
  let surface = null;
  let anchor = null;
  let plate = null;

  // Prefer Prism's already resolved, visible composer (also covers project home).
  // A locked conversation can have only a timeline. Don't decorate unrelated
  // settings, dialogs or embedded apps simply because they contain a <main>.
  function findSurface() {
    if (anchor?.isConnected && anchor.matches(composer) && !anchor.closest(excluded)) {
      return anchor.closest(mainSelector);
    }
    anchor = null;
    for (const selector of [composer, timeline]) {
      for (const node of document.querySelectorAll(selector)) {
        if (node.closest(excluded)) continue;
        const main = node.closest(mainSelector);
        if (main) {
          anchor = node;
          return main;
        }
      }
    }
    return null;
  }

  function svg(parent, tag, attrs) {
    const node = document.createElementNS('http://www.w3.org/2000/svg', tag);
    for (const [name, value] of Object.entries(attrs)) node.setAttribute(name, String(value));
    parent.appendChild(node);
    return node;
  }

  // Batch the fixed star sample into two paths instead of a node per point.
  function stars(field) {
    const paths = { 1.4: '', 2.2: '' };
    for (let i = 0; i < 42; i++) {
      const x = ((i * 197 + 43) % 1000) * 1.45;
      const y = ((i * 311 + 89) % 1000) * 0.84;
      paths[i % 5 === 0 ? 2.2 : 1.4] += `M${x.toFixed(2)} ${y.toFixed(2)}h.01`;
    }
    for (const [size, d] of Object.entries(paths)) svg(field, 'path', { 'stroke-width': size, d });
  }

  function makePlate() {
    const layer = document.createElement('div');
    layer.className = 'cx-prism-astra-plate';
    layer.setAttribute('aria-hidden', 'true');
    layer.setAttribute('inert', '');
    layer.setAttribute('data-cx-prism-ignore', '1');
    const map = svg(layer, 'svg', {
      viewBox: '0 0 1450 840', preserveAspectRatio: 'none', fill: 'none', focusable: 'false',
    });
    const field = svg(map, 'g', { class: 'ax-stars', stroke: 'currentColor', 'stroke-linecap': 'round' });
    stars(field);

    // The dash lengths are normalized to one division: 120 fine, 20 major.
    const dial = svg(map, 'g', { class: 'ax-dial', stroke: 'currentColor', opacity: 0.13 });
    svg(dial, 'circle', { cx: 770, cy: 394, r: 311.5, 'stroke-width': 5, pathLength: 120, 'stroke-dasharray': '.06 .94' });
    svg(dial, 'circle', { cx: 770, cy: 394, r: 313, 'stroke-width': 12, pathLength: 20, 'stroke-dasharray': '.01 .99' });

    // Registration corners and two broken sectors, drawn once. Neither
    // modifies the geometry used by the sky's moving beacons.
    const guides = svg(map, 'g', { class: 'ax-guides', stroke: 'var(--ax-ink3)', opacity: 0.32 });
    svg(guides, 'path', {
      d: 'M38 68V38H72 M1378 38H1412V68 M1412 772V802H1378 M72 802H38V772 ' +
        'M725 36v18m-9-9h18 M725 786v18m-9-9h18 M37 420h18m-9-9v18',
      'vector-effect': 'non-scaling-stroke',
    });
    svg(guides, 'path', { d: 'M57 49h46m5 0h9 M1393 791h-46m-5 0h-9', stroke: 'var(--ax-accent)', 'stroke-width': 2 });
    svg(dial, 'path', { d: 'M456 394a314 314 0 0 1 157-272 M1084 394a314 314 0 0 1-157 272', 'stroke-width': 1.6 });

    const amber = svg(map, 'g', { class: 'ax-track-guide', transform: 'rotate(5.7 725 410)', stroke: 'var(--ax-ochre)' });
    svg(amber, 'ellipse', { cx: 725, cy: 410, rx: 638, ry: 164, 'stroke-dasharray': '5 7', opacity: 0.28 });
    svg(amber, 'path', { d: 'M1363 410A638 164 0 0 1 1278 492', opacity: 0.5 });
    svg(amber, 'circle', { cx: 1278, cy: 492, r: 9, opacity: 0.35 });
    svg(amber, 'rect', { x: 1276, y: 490, width: 4, height: 4, fill: 'var(--ax-ochre)' });

    const red = svg(map, 'g', { class: 'ax-track-guide', transform: 'rotate(-16.6 725 410)', stroke: 'var(--ax-accent)' });
    svg(red, 'ellipse', { cx: 725, cy: 410, rx: 578, ry: 129, opacity: 0.26 });
    svg(red, 'path', { d: 'M1168 327A578 129 0 0 1 1294.2 387.6', 'stroke-width': 1.6, opacity: 0.58 });
    svg(red, 'circle', { cx: 1294.2, cy: 387.6, r: 10, opacity: 0.38 });
    svg(red, 'rect', { x: 1292, y: 385.4, width: 4.4, height: 4.4, fill: 'var(--ax-accent)' });
    const ticks = document.createElement('div');
    ticks.className = 'ax-ticks';
    layer.appendChild(ticks);
    const imprint = document.createElement('div');
    imprint.className = 'ax-rhine-imprint';
    function label(parent, name, text) {
      const item = document.createElement('span');
      item.className = 'ax-' + name;
      item.textContent = text;
      parent.appendChild(item);
      return item;
    }
    const rail = label(imprint, 'survey', '');
    label(rail, 'operation', 'OP. LONE TRAIL');
    label(rail, 'station', 'TRIMOUNT DOME  //  RL–01');
    label(rail, 'scale', '');
    label(rail, 'orbit', 'GEO   /   35 786 KM');
    const mast = label(imprint, 'mast', '');
    const wordmark = label(mast, 'wordmark', 'RHINE LAB');
    const emblem = svg(wordmark, 'svg', {viewBox:'0 0 38 18', fill:'none', stroke:'currentColor', 'stroke-width':1.8});
    svg(emblem, 'path', {d:'M19 9C11 -1 2 1 2 9S11 19 19 9S36 -1 36 9S27 19 19 9ZM6 9H14M10 5V13M24 9H32'});
    label(mast, 'division', 'LONE TRAIL WORKING GROUP');
    label(mast, 'archive', 'TRM–01   /   ARCHIVE TERMINAL');
    label(mast, 'unit', '莱茵生命  ·  孤星工作组');
    label(mast, 'barcode', 'RL–OS   3.6');
    const prompt = label(imprint, 'command', '');
    label(prompt, 'path', 'RL-OS://TRIMOUNT/TERMINAL  >  READY_FOR_DIRECTIVE');
    label(prompt, 'channel', '●  RHINE–01');
    label(imprint, 'epigraph', '「 在星图的空白处，写下第一行坐标。 」');
    layer.appendChild(imprint);
    return layer;
  }

  // The native logo, greeting and project picker sit above the log. Refit
  // on log tab changes and multiline drafts, not on every telemetry update.
  let homeLog = null, homeComposer = null, homeResize = null;
  function fitHeader() {
    if (!homeLog?.isConnected || !plate) return;
    const room = Math.floor(homeLog.getBoundingClientRect().top - plate.getBoundingClientRect().top) - 220;
    const height = Math.max(0, Math.min(room, 280)) + 'px';
    if (plate.style.getPropertyValue('--ax-room') !== height) plate.style.setProperty('--ax-room', height);
  }
  function watchHeader(log) {
    const editor = log ? anchor : null;
    if (homeLog === log && homeComposer === editor) return;
    homeResize?.disconnect();
    homeLog = log;
    homeComposer = editor;
    if (!log) return;
    fitHeader();
    homeResize ??= new G.ResizeObserver(fitHeader);
    for (const node of [plate, log, editor]) homeResize.observe(node);
  }

  let sky = null;
  function unmount() {
    watchHeader(null);
    sky?.destroy();
    sky = null;
    plate?.remove();
    surface?.removeAttribute(surfaceAttr);
    surface = plate = null;
  }

  function teardown() {
    anchor = null;
    unmount();
    const root = document.documentElement;
    for (const key of [paletteAttr, glassAttr, motionAttr, phaseAttr, fontAttr, densityAttr, pathAttr]) {
      if (root.hasAttribute(key)) root.removeAttribute(key);
    }
  }

  function sync(phase, animate, config = {}, home = false, overview = null) {
    if (!phases.includes(phase)) return teardown();
    const { astraPalette, astraGlass, astraFont, astraDensity, astraPath } = config;
    const base = phase === 'lunar' || phase === 'starfield';
    const palette = base && (astraPalette === 'tide' || astraPalette === 'amber') ? astraPalette : 'original';
    animate = animate && config.motionLevel !== 'subtle' && config.motionLevel !== 'off' &&
      config.performanceMode !== 'performance';
    const movingSky = animate && config.astraOrbit !== 'off';
    option(phaseAttr, phase);
    option(fontAttr, astraFont === 'system' || astraFont === 'serif' ? astraFont : 'astra');
    option(densityAttr, astraDensity === 'compact' || astraDensity === 'relaxed' ? astraDensity : 'normal');
    option(pathAttr, astraPath === 'wave' || astraPath === 'drift' ? astraPath : 'orbit');
    option(paletteAttr, palette);
    option(glassAttr, astraGlass === 'soft' || astraGlass === 'clear' ? astraGlass : 'solid');
    option(motionAttr, movingSky ? 'on' : 'off');
    const next = findSurface();
    if (!next) return unmount();
    if (next !== surface || plate?.parentElement !== next || !next.hasAttribute(surfaceAttr)) {
      unmount();
      // Read once per mount, never during streaming. Preserve positioned panes.
      const position = G.getComputedStyle?.(next)?.position || 'static';
      plate = makePlate();
      surface = next;
      surface.setAttribute(surfaceAttr, position === 'static' ? 'static' : 'positioned');
      surface.appendChild(plate);
      sky = G.__cxAstraSkin.createSky?.(plate, surface);
    }
    if (plate.hasAttribute('data-ax-home') !== home) plate.toggleAttribute('data-ax-home', home);
    watchHeader(home ? overview : null);
    sky?.sync(phase, animate, config);
    if (plate.hasAttribute('data-ax-motion') !== Boolean(movingSky)) {
      plate.toggleAttribute('data-ax-motion', Boolean(movingSky));
    }
  }

  G.__cxAstraSkin = { sync, teardown };
})(globalThis);
