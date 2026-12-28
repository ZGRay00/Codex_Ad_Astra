import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const ripple = require('../src/runtime/ripple-core.js');
const script = name => new vm.Script(fs.readFileSync(new URL(`../src/runtime/${name}.js`, import.meta.url), 'utf8'), { filename: name });
const client = script('codex-prism-client');
const host = script('ripple-host');
const A = '0193c332-a245-7000-8000-000000000001';
const B = '0193c332-a245-7000-8000-000000000002';
const stamp = '2026-12-22T06:15:00Z';

// A minimal browser surface for the real runtime. No installation, sockets or logs.
class Events {
  listeners = new Map();
  addEventListener(key, fn) {
    if (!this.listeners.has(key)) this.listeners.set(key, new Set());
    this.listeners.get(key).add(fn);
  }
  removeEventListener(key, fn) { this.listeners.get(key)?.delete(fn); }
  emit(type, data = {}) {
    for (const fn of this.listeners.get(type) || []) fn({ type, target: this, ...data });
  }
  count() { return [...this.listeners.values()].reduce((n, set) => n + set.size, 0); }
}
class Element extends Events {
  constructor(tag) { super(); this.tag = tag; }
  nodeType = 1; children = []; attrs = new Map(); dataset = {}; style = { setProperty() {} };
  value = ''; text = ''; reads = 0;
  setAttribute(k, v) { this.attrs.set(k, String(v)); }
  getAttribute(k) { return this.attrs.get(k) ?? null; }
  hasAttribute(k) { return this.attrs.has(k); }
  removeAttribute(k) { this.attrs.delete(k); }
  toggleAttribute(k, on) { if (on) this.setAttribute(k, ''); else this.removeAttribute(k); }
  get isConnected() { return this.tag === 'html' || !!this.parentElement?.isConnected; }
  get firstChild() { return this.children[0]; }
  get nextElementSibling() { const list = this.parentElement?.children || []; return list[list.indexOf(this) + 1]; }
  attachShadow() { this.shadowRoot = new Element('shadow'); this.shadowRoot.parentElement = this; return this.shadowRoot; }
  remove() {
    const p = this.parentElement;
    if (p) p.children = p.children.filter(n => n !== this);
    this.parentElement = null;
  }
  insertBefore(n, anchor) {
    if (typeof n === 'string') n = Object.assign(new Element('text'), { text: n });
    n.remove(); n.parentElement = this;
    this.children.splice(anchor ? this.children.indexOf(anchor) : this.children.length, 0, n);
    return n;
  }
  before(n) { this.parentElement.insertBefore(n, this); }
  prepend(n) { this.insertBefore(n, this.firstChild); }
  appendChild(n) { return this.insertBefore(n, null); }
  append(...nodes) { for (const n of nodes) this.appendChild(n); }
  replaceChildren(...nodes) { for (const n of this.children) n.remove(); this.append(...nodes); }
  set textContent(value) { this.replaceChildren(); this.text = String(value); }
  get textContent() { return this.text + this.children.map(n => n.textContent).join(''); }
  matches(selector) {
    return selector.split(/,\s*/).some(s => {
      if (s === ':popover-open') return !!this.open;
      if (s.startsWith('.')) return this.className?.split(' ').includes(s.slice(1));
      if (s.startsWith('[class*=')) return this.className?.includes(s.split('"')[1]);
      if (s.startsWith('[')) return this.attrs.has(s.slice(1, -1));
      return s === this.tag;
    });
  }
  closest(s) { return this.matches(s) ? this : this.parentElement?.closest(s); }
  all() { return this.children.flatMap(n => [n, ...n.all()]); }
  querySelectorAll(s) { return this.all().filter(n => n.matches(s)); }
  querySelector(s) { return this.querySelectorAll(s)[0]; }
  getBoundingClientRect() { this.reads++; return { left: 0, top: 200, width: 640, height: 300, right: 640, bottom: 500 }; }
  getClientRects() { return [this.getBoundingClientRect()]; }
  showPopover() { this.open = true; }
  hidePopover() { this.open = false; }
  focus() {}
}
function page() {
  const root = new Element('html'), body = new Element('body'), main = new Element('main');
  const composer = new Element('div'), editor = new Element('div');
  composer.className = 'ComposerLayoutRoot'; editor.className = 'ProseMirror'; editor.isContentEditable = true;
  root.append(body); body.append(main); main.append(composer); composer.append(editor);
  const doc = Object.assign(new Events(), {
    documentElement: root, body, activeElement: editor, hidden: false, hasFocus: () => true,
    createElement: tag => new Element(tag), createElementNS: (_, tag) => new Element(tag),
    getElementById: id => root.all().find(n => n.id === id),
    querySelectorAll: s => s.includes(' .ProseMirror') ? [editor] : root.querySelectorAll(s),
    querySelector: s => s === 'main [class*="ComposerLayoutRoot"]' ? composer : root.querySelector(s),
  });
  const observers = [], timers = new Map(), frames = new Map(), events = new Events();
  let id = 0;
  class Observer {
    constructor(fn) { this.fn = fn; observers.push(this); }
    observe(node, opts) { this.node = node; this.opts = opts; }
    unobserve() {}
    disconnect() { this.stopped = true; }
    takeRecords() { return []; }
  }
  const win = {
    document: doc, performance: { now: () => 10 }, innerWidth: 1000, innerHeight: 800,
    navigator: { language: 'en' }, MutationObserver: Observer, ResizeObserver: Observer,
    addEventListener: events.addEventListener.bind(events), removeEventListener: events.removeEventListener.bind(events),
    setTimeout(fn) { timers.set(++id, fn); return id; }, clearTimeout: n => timers.delete(n),
    requestAnimationFrame(fn) { frames.set(++id, fn); return id; }, cancelAnimationFrame: n => frames.delete(n),
  };
  win.window = win;
  const flush = (map, time) => { for (const [key, fn] of [...map]) { map.delete(key); fn(time); } };
  return { win, doc, events, composer, editor, root, main, observers, timers, frames, flush };
}
function mount(tel, selected = tel.threadId) {
  const p = page();
  const calls = [], commands = [], snaps = [];
  Object.assign(p.win, {
    __CODEX_PRISM_INIT_TELEMETRY__: tel,
    __CODEX_PRISM_INIT_CONFIG__: { language: 'en' },
    __codexPrismSelectedThread: () => selected,
    __codexPrismRpc: msg => calls.push(JSON.parse(msg)),
    __cxVialCore: { mountPhysicalWaterVial: (_, opts) => ({ agitate() {}, snapToState: () => snaps.push(opts.getState()), dispose() {} }) },
    __cxDualMascotRig: { mountDualMascotStage: () => ({ setState() {}, dispose() {}, notify(ev, data) { if (ev === 'slash-cmd') commands.push(data.cmd); } }) },
    __cxSmoothCaret: {
      createSmoothCaretController: () => ({ queue() {}, bumpMetricsEpoch() {} }),
      createTypingShedBridge: opts => ({ queue: () => opts.onUserType('') }),
    },
  });
  client.runInNewContext(p.win);
  const dom = p.observers.find(o => o.opts?.subtree);
  function change(id) { selected = id; dom.fn([{ type: 'attributes', attributeName: 'data-app-action-sidebar-thread-active' }]); }
  return { ...p, dom, change, calls, commands, snaps, ui: p.win.__codexPrism, hud: p.doc.getElementById('codex-prism-host').shadowRoot };
}

test('composer keeps the same HUD through submit → stop → submit and still supports legacy footers', () => {
  const p = mount({ threadId: A, available: true, contextWindow: 100000, contextTokens: 4000 });
  const footer = new Element('div'), actions = new Element('div');
  footer.className = 'ComposerLayoutFooter'; actions.className = 'FooterActions-YmzKe5 ms-auto';
  p.composer.append(footer); footer.append(actions);
  const host = p.doc.getElementById('codex-prism-host');
  let button;
  p.composer.querySelector = sel => {
    if (sel === '[class*="ComposerLayoutFooter"] [class*="FooterActions"].ms-auto') return actions.matches('.ms-auto') && actions.className.includes('FooterActions') ? actions : null;
    if (sel.includes('button:is(')) return button.type === 'submit' ? button : null;
    return null;
  };
  function swap(type) {
    const old = button;
    old?.remove(); button = new Element('button'); button.type = type;
    if (type === 'button') button.setAttribute('aria-label', '停止');
    actions.append(button);
    p.dom.fn([{ type: 'childList', target: actions, addedNodes: [button], removedNodes: old ? [old] : [] }]);
    p.flush(p.timers);
    assert.equal(host.parentElement, actions);
    assert.ok(host.hasAttribute('data-docked'));
    assert.equal(actions.children.filter(n => n === host).length, 1);
    assert.equal(actions.children.at(-1), button);
  }
  swap('submit'); swap('button'); swap('submit');
  actions.className = 'ms-auto'; swap('submit');
  p.ui.teardown();
});

test('switch clears before next delivery, rejects late tokens, preserves projects and resets the vial', () => {
  const projects = [];
  const p = mount({ threadId: A, projects, available: true, streaming: true, fillRatio: 0.91,
    contextTokens: 9100, contextWindow: 10000, cachedTokens: 4550, modelName: 'model-A', timestamp: stamp,
    sessionTotalTokens: 13579, outputTokens: 302, reasoningTokens: 201, primaryUsedPct: 11, quotaTimestamp: stamp });
  const usage = p.hud.querySelector('.usage');
  assert.match(usage.textContent, /Session total13,579Last output302Reasoning included201/);
  assert.match(usage.textContent, /Usage snapshot.*2026/);
  assert.match(usage.textContent, /Account quota snapshot.*2026/);
  assert.match(p.hud.querySelector('.inline-cache').textContent, /Last cache hit 50%/);
  p.hud.querySelector('.vial-box').emit('click');
  p.change(B); p.change(B);
  assert.deepEqual(p.calls, [{ action: 'threadChanged' }]);
  assert.equal(p.ui.getTelemetry().threadId, B);
  assert.equal(p.ui.getTelemetry().available, false);
  assert.equal(p.ui.getTelemetry().projects, projects);
  assert.equal(p.snaps[0].streaming, false);
  assert.ok(p.snaps[0].fill < 0.2);
  assert.doesNotMatch(usage.textContent, /model-A|13,579|302|201|50%|89%|2026/);
  assert.equal(p.ui.updateTelemetry({ threadId: A, available: true, contextTokens: 9100 }), false);
  assert.equal(p.ui.getTelemetry().contextTokens, 0);
  assert.equal(p.ui.updateTelemetry({ threadId: B, available: true, contextTokens: 333, contextWindow: 666 }), true);
  assert.equal(p.hud.querySelector('.tok-main').textContent, 'Left 333');
  p.change(null); p.flush(p.timers);
  assert.equal(p.ui.getTelemetry().projects, projects);
  assert.equal(p.hud.querySelector('.tok-main').textContent, 'Left —');
  assert.ok(p.main.querySelector('.cx-prism-project-overview'));
  p.ui.teardown();
});

test('home quota is independent of token availability and updates without traversing project history', () => {
  let scans = 0;
  const projects = [{ id: 'a', label: 'Example', get days() { scans++; return {}; }, toJSON() { throw Error('project serialization'); } }];
  const p = mount({ threadId: null, available: false, projects, primaryUsedPct: 12, secondaryUsedPct: 40, quotaTimestamp: stamp });
  const body = p.main.querySelector('.cx-prism-overview-body');
  const heatmap = body.querySelector('.cx-prism-overview-heatmap');
  assert.equal(heatmap.children.length, 140);
  const before = scans;
  for (let i = 1; i < 10; i++) p.ui.updateTelemetry({ threadId: null, primaryUsedPct: i, quotaTimestamp: stamp });
  assert.equal(scans, before);
  assert.equal(body.querySelector('.cx-prism-overview-heatmap'), heatmap);
  const tabs = p.main.querySelector('.cx-prism-overview-toolbar');
  tabs.children[2].emit('click');
  assert.match(body.textContent, /5h Quota91%7d Quota60%Account quota snapshot.*2026/);
  p.ui.updateTelemetry({ threadId: null, quotaTimestamp: '2027-04-05T06:30:00Z' });
  assert.match(body.textContent, /2027/);
  const replacement = [{ id: 'next', label: 'Next', days: {} }];
  p.ui.updateTelemetry({ projects: replacement });
  p.ui.updateTelemetry({ threadId: null, projects: undefined, primaryUsedPct: null, secondaryUsedPct: null, quotaTimestamp: null });
  assert.doesNotMatch(body.textContent, /2027|91%|60%/);
  tabs.children[0].emit('click');
  assert.equal(p.ui.getTelemetry().projects, replacement);
  assert.match(tabs.textContent, /Next/);
  assert.notEqual(body.querySelector('.cx-prism-overview-heatmap'), heatmap);
  p.ui.teardown();
});

test('drawer sends performance/minis, restores balanced; input and streamed fragments avoid layout', () => {
  const p = mount({ threadId: A });
  p.events.emit('keydown', { key: 'p', altKey: true, preventDefault() {} });
  const click = text => p.hud.all().find(n => n.tag === 'button' && n.textContent === text).emit('click');
  click('Quality'); click('Dual+Minis');
  assert.equal(p.ui.getConfig().mascot, 'minis');
  assert.equal(p.root.getAttribute('data-cx-prism-perf-mode'), 'quality');
  click('Reset');
  assert.equal(p.calls.at(-1).patch.performanceMode, 'balanced');
  assert.equal(p.ui.getConfig().mascot, 'quad');
  const before = p.composer.reads;
  for (const cmd of ['review', 'compact', 'model', 'diff', 'status', 'boost', 'status-foo']) {
    p.editor.textContent = '/' + cmd;
    p.doc.emit('input', { target: p.editor });
  }
  assert.deepEqual(p.commands, ['review', 'compact', 'model', 'diff', 'status']);
  const turn = new Element('div'); turn.setAttribute('data-conversation-role', 'assistant');
  p.dom.fn([{ type: 'childList', target: p.main, addedNodes: [turn], removedNodes: [] }]);
  assert.equal(turn.getAttribute('data-cx-prism-turn-enter'), '1');
  for (let i = 0; i < 30; i++) p.dom.fn([{ type: 'childList', target: turn, addedNodes: [new Element('span')], removedNodes: [] }]);
  assert.equal(p.timers.size, 1, 'only the turn animation timer');
  assert.equal(p.composer.reads, before);
  p.events.emit('blur'); assert.equal(p.root.getAttribute('data-cx-prism-win-blur'), '1');
  p.events.emit('focus'); assert.equal(p.root.hasAttribute('data-cx-prism-win-blur'), false);
  p.events.emit('blur');
  assert.ok(p.ui.teardown()); assert.ok(p.ui.teardown());
  assert.ok(p.observers.every(o => o.stopped));
  assert.equal(p.events.count() + p.doc.count() + p.composer.count() + p.timers.size + p.frames.size, 0);
  assert.ok(!turn.hasAttribute('data-cx-prism-turn-enter'));
  assert.ok(!p.root.hasAttribute('data-cx-prism-win-blur'));
  assert.ok(!p.composer.hasAttribute('data-cx-prism-composer'));
  assert.ok(!p.win.__codexPrism && !p.win.__cxDualMascotRig && !p.win.__codexPrismSelectedThread);
});

test('same calm geometry leaves GPU on the no-upload path; geometry and alpha changes invalidate', () => {
  const uploads = [];
  const renderer = { mode: 'webgl2', data: new Uint8Array(32 * 16 * 4), draw(_, __, upload) { uploads.push(upload !== false); } };
  const field = ripple.createGlyphField({ width: 224 }, 32, 16, ripple.createWaveField(32, 16), { externalRenderer: renderer });
  const zone = { x: 20, y: 12, w: 80, h: 50, alpha: 0.3 };
  field.setCalmZones([zone]); field.draw(10, {}, false);
  for (let i = 1; i <= 5; i++) { field.setCalmZones([{ ...zone }]); field.draw(10 + 10 * i, {}, false); }
  field.setCalmZones([{ ...zone, x: 40 }]); field.draw(70, {}, false);
  field.setCalmZones([{ ...zone, x: 40, alpha: 0.5 }]); field.draw(80, {}, false);
  assert.deepEqual(uploads, [true, false, false, false, false, false, true, true]);
});

test('active ripple frames avoid layout; scroll coalesces and blur/dispose stop work', () => {
  const p = page(); let draws = 0, masks = 0;
  p.win.__cxRippleCore = {
    createWaveField: () => ({ advance() {}, active: () => false }),
    createGlyphField: () => ({ draw() { draws++; }, setCalmZones() { masks++; return true; }, dispose() {} }),
    mountBrandHorizonGlow: () => ({ draw() {}, resize() {}, dispose() {} }),
  };
  host.runInNewContext(p.win);
  const ctl = p.win.__cxRippleHost.createCodexRippleController({ getSurface: () => p.main, isStreaming: () => true });
  ctl.sync();
  const reads = p.main.reads + p.composer.reads;
  assert.ok(reads >= 2);
  for (let n = 1; n <= 60; n++) p.flush(p.frames, n * 16);
  assert.equal(draws, 60); assert.equal(p.main.reads + p.composer.reads, reads);
  for (let n = 0; n < 20; n++) p.main.emit('scroll');
  assert.equal(p.timers.size, 1); p.flush(p.timers); assert.equal(masks, 1);
  p.root.setAttribute('data-cx-prism-win-blur', '1'); ctl.sync(); ctl.wake();
  assert.equal(p.frames.size, 0);
  p.root.removeAttribute('data-cx-prism-win-blur'); ctl.sync();
  assert.equal(p.frames.size, 1);
  p.main.emit('scroll'); ctl.dispose();
  assert.equal(p.main.count() + p.frames.size + p.timers.size, 0);
  assert.ok(!p.main.hasAttribute('data-cx-prism-ripple-host'));
  assert.ok(p.observers.every(o => o.stopped));
});
