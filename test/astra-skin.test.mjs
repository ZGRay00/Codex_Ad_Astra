import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const read = ext => readFileSync(new URL(`../src/runtime/astra-skin.${ext}`, import.meta.url), 'utf8');
const skin = new vm.Script(read('js'), { filename: 'astra-skin.js' });
const marker = 'data-cx-prism-astra-surface';
const phase = 'data-cx-prism-astra';
const editor = 'data-cx-prism-composer';
const thread = 'data-app-action-timeline-scroll';

// Hermetic DOM contract: no real window, host app, text, timers or I/O in the VM.
function page() {
  const counts = { scans: 0, writes: 0, measures: 0 };
  class Element {
    constructor(tag) { this.tag = tag; }
    attrs = new Map();
    children = [];
    get isConnected() { return this === root || !!this.parentElement?.isConnected; }
    setAttribute(key, value) { counts.writes++; this.attrs.set(key, String(value)); }
    hasAttribute(key) { return this.attrs.has(key); }
    removeAttribute(key) { counts.writes++; this.attrs.delete(key); }
    toggleAttribute(key, on) { if (on) this.setAttribute(key, ''); else this.removeAttribute(key); }
    appendChild(child) {
      child.remove();
      child.parentElement = this;
      this.children.push(child);
      counts.writes++;
    }
    remove() {
      if (!this.parentElement) return;
      const siblings = this.parentElement.children;
      siblings.splice(siblings.indexOf(this), 1);
      this.parentElement = null;
      counts.writes++;
    }
    matches(selector) {
      return selector.split(/,\s*/).some(part => {
        const m = part.match(/^\[([\w-]+)(?:="([^"]*)")?\]$/);
        if (m) return this.hasAttribute(m[1]) && (m[2] == null || this.attrs.get(m[1]) === m[2]);
        return part === this.tag || part === `.${this.className}`;
      });
    }
    closest(selector) { return this.matches(selector) ? this : this.parentElement?.closest(selector); }
    all() { return [this, ...this.children.flatMap(child => child.all())]; }
  }
  function add(parent, tag, attrs = {}) {
    const child = new Element(tag);
    parent?.appendChild(child);
    for (const [name, value] of Object.entries(attrs)) child.setAttribute(name, value);
    return child;
  }
  const root = add(null, 'html', { 'data-theme': 'host', [phase]: 'lunar' });
  const body = add(root, 'body');
  const ctx = vm.createContext({
    document: {
      documentElement: root, body,
      createElement: tag => new Element(tag),
      createElementNS: (ns, tag) => {
        assert.equal(ns, 'http://www.w3.org/2000/svg');
        return new Element(tag);
      },
      querySelectorAll(selector) { counts.scans++; return root.all().filter(n => n.matches(selector)); },
    },
    getComputedStyle(node) { counts.measures++; return { position: node.position || 'static' }; },
  });
  skin.runInContext(ctx);
  const plates = () => root.all().filter(n => n.className === 'cx-prism-astra-plate');
  return { add, root, body, ctx, api: ctx.__cxAstraSkin, counts, plates };
}

test('R3 plate is inert, has two orbits, and reuses the same nodes through resync and polarity changes', () => {
  const { add, root, body, counts, plates, api } = page();
  const main = add(body, 'main');
  const timeline = add(main, 'div', { [thread]: '' });
  const composer = add(main, 'div', { [editor]: '' });
  api.sync('lunar', true);
  const [plate] = plates();
  assert.equal(main.attrs.get(marker), 'static');
  assert.equal(plate.attrs.get('aria-hidden'), 'true');
  assert.ok(plate.hasAttribute('inert') && plate.hasAttribute('data-cx-prism-ignore'));
  assert.equal(plate.all().filter(n => n.tag === 'ellipse').length, 2);
  const field = plate.all().find(n => n.attrs.get('class') === 'ax-stars');
  assert.equal(field.children.length, 2);
  assert.equal(field.children.map(n => n.attrs.get('d')).join('').match(/M/g).length, 42);
  const mounted = { ...counts };
  for (let i = 0; i < 1000; i++) api.sync('lunar', true);
  assert.deepEqual(counts, mounted);
  root.setAttribute(phase, 'starfield');
  api.sync('starfield', false);
  assert.deepEqual(plates(), [plate]);
  assert.equal(plate.hasAttribute('data-ax-motion'), false);
  assert.equal(counts.measures, 1);
  api.sync('', false);
  api.teardown();
  assert.deepEqual(main.children, [timeline, composer]);
  assert.equal(main.attrs.size, 0);
  assert.equal(root.attrs.get(phase), 'starfield');
  assert.equal(root.attrs.get('data-theme'), 'host');
});

test('locked thread fallback, replaced plate, pane relocation, reload and repeated cleanup', () => {
  const { add, body, ctx, plates, api } = page();
  const first = add(body, 'main');
  const timeline = add(first, 'div', { [thread]: '' });
  api.sync('starfield', true);
  const old = plates()[0];
  assert.equal(old.parentElement, first);
  old.remove();
  api.sync('starfield', true);
  assert.equal(plates().length, 1);
  assert.notEqual(plates()[0], old);
  const second = add(body, 'div', { role: 'main' });
  second.position = 'absolute';
  const composer = add(second, 'div', { [editor]: '' });
  api.sync('lunar', false);
  assert.equal(second.attrs.get(marker), 'positioned');
  assert.equal(first.hasAttribute(marker), false);
  assert.deepEqual(first.children, [timeline]);
  assert.equal(plates()[0].parentElement, second);
  skin.runInContext(ctx);
  assert.equal(plates().length, 0);
  assert.equal(second.hasAttribute(marker), false);
  ctx.__cxAstraSkin.sync('lunar', false);
  assert.equal(plates().length, 1);
  composer.remove();
  timeline.remove();
  ctx.__cxAstraSkin.sync('lunar', false);
  ctx.__cxAstraSkin.teardown();
  assert.equal(plates().length, 0);
  assert.equal(second.hasAttribute(marker), false);
});

test('no generic settings, hidden, modal or embedded transcript mount; unknown phase is off', () => {
  const { add, body, plates, api } = page();
  add(body, 'main');
  for (const attrs of [{ hidden: '' }, { inert: '' }, { 'aria-hidden': 'true' }, { role: 'dialog' }, { 'data-conversation-role': 'assistant' }]) {
    add(add(body, 'main', attrs), 'div', { [thread]: '' });
  }
  api.sync('lunar', true);
  assert.deepEqual(plates(), []);
  const main = add(body, 'main');
  add(main, 'div', { 'data-pip-anchor-host': 'codex-main-thread' });
  api.sync('starfield', false);
  assert.equal(plates()[0].parentElement, main);
  api.sync('unexpected', true);
  assert.deepEqual(plates(), []);
  assert.equal(main.hasAttribute(marker), false);
});

test('only phase scopes at top level; palette parity, self-contained tokens and opt-in motion', () => {
  const css = read('css').replace(/\/\*[\s\S]*?\*\//g, '');
  const lunar = `html[${phase}="lunar"]`;
  const starfield = `html[${phase}="starfield"]`;
  const scopes = [];
  let start = 0, depth = 0;
  for (const [i, ch] of [...css].entries()) {
    if (ch === '{' && depth++ === 0) scopes.push(css.slice(start, i).trim().split(/,\s*/));
    if (ch === '}' && --depth === 0) start = i + 1;
    assert.ok(depth >= 0);
  }
  assert.equal(depth, 0);
  assert.equal(css.slice(start).trim(), '');
  assert.deepEqual(scopes, [[lunar], [starfield], [lunar, starfield]]);
  const tokens = text => new Map([...text.matchAll(/--ax-([\w-]+):\s*([^;]+);/g)].map(m => [m[1], m[2]]));
  const day = tokens(css.split('}')[0]), night = tokens(css.split('}')[1]);
  assert.deepEqual([...day.keys()].sort(), [...night.keys()].sort());
  assert.equal(day.get('bg'), '#f3f1e8');
  assert.equal(night.get('bg'), '#111317');
  const all = tokens(css);
  for (const [, key] of (css + read('js')).matchAll(/var\(--ax-([\w-]+)/g)) assert.ok(all.has(key), key);
  for (const key of ['ink2', 'sideBorder', 'elev', 'accentStrong', 'mono', 'label', 'positive']) assert.ok(all.has(key));
  assert.match(css, /prefers-reduced-motion: no-preference/);
  assert.match(css, /data-cx-prism-motion="off"/);
  assert.doesNotMatch(css, /:has\(|url\(|@import|[^\x00-\x7f]/);
  assert.doesNotMatch(read('js'), /innerHTML|requestAnimationFrame|setInterval|setTimeout|MutationObserver|addEventListener/);
});
