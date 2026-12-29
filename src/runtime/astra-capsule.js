// Astra R12 · a non-modal, window-local readout in the existing Prism shadow tree.
(function (G) {
  'use strict';
  const css = `
    .ax-cap-trigger,.ax-cap button {box-sizing:border-box;cursor:pointer;background:transparent;border:1px solid var(--ax-sideSep);color:var(--ax-ink);font:600 12px var(--ax-label);border-radius:7px;min-width:24px;height:24px;padding:0 7px}
    .ax-cap-trigger {display:flex;align-items:center;justify-content:center;position:relative;flex:0 0 24px;padding:0;-webkit-app-region:no-drag}
    @container ax-hud (min-width:710px) {
      .ax-cap-trigger {flex-basis:56px;gap:4px;margin-right:6px}
      .ax-cap-trigger::after {content:attr(data-label);white-space:nowrap;font:600 11px/1 var(--ax-label)}
    }
    .ax-cap-trigger svg {width:16px;height:16px;fill:none;stroke:currentColor;stroke-width:1.6;stroke-linejoin:round;stroke-linecap:round}
    .ax-cap-trigger[data-wait] {border-color:var(--ax-ink2);background:var(--ax-side)}
    .ax-cap-trigger[data-wait]:not([data-alert])::before {content:'';position:absolute;top:-2px;right:0;border-radius:50%;width:6px;height:6px;background:var(--ax-ochre);box-shadow:0 0 0 1px var(--ax-elev)}
    .ax-cap-trigger[data-alert]::before {content:'!';position:absolute;top:-4px;right:0;border-radius:50%;width:11px;background:var(--ax-accentStrong);color:var(--ax-elev);font:bold 10px/11px system-ui}
    .ax-cap-trigger:hover,.ax-cap button:hover,.ax-cap-trigger[aria-expanded=true] {background:var(--ax-side)}
    .ax-cap-trigger:focus-visible,.ax-cap :focus-visible {outline:2px solid var(--ax-positive);outline-offset:1px}
    .ax-cap {position:fixed;inset:auto;margin:0;padding:0;width:min(336px,calc(100vw - 16px));box-sizing:border-box;overflow:hidden;pointer-events:auto;-webkit-app-region:no-drag;color-scheme:var(--ax-scheme);color:var(--ax-ink);background:var(--ax-elev);border:1px solid var(--ax-sideBorder);border-radius:13px;box-shadow:var(--ax-press);font:500 13px/1.5 var(--ax-label);user-select:text;overflow-wrap:anywhere}
    .ax-cap:popover-open {display:flex;flex-direction:column}
    .ax-cap::backdrop {pointer-events:none;background:transparent}
    .ax-cap header {display:flex;align-items:center;gap:7px;padding:10px 12px;border-top:3px solid var(--ax-accent);border-bottom:1px solid var(--ax-line)}
    .ax-cap header b {flex:1;min-width:0;font-size:14px}
    .ax-cap button[aria-pressed=true] {background:var(--ax-rowActiveBg);color:var(--ax-rowActiveInk)}
    .ax-cap .ax-cap-close {font-size:17px;padding:0}
    .ax-cap section {padding:10px 15px;overflow:auto;overscroll-behavior:contain;scrollbar-width:thin}
    .ax-cap dl {display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:6px 8px;margin:10px 0}
    .ax-cap dd,.ax-cap dt {margin:0;align-self:center}
    .ax-cap dd {font:600 12px/1.6 var(--ax-mono);text-align:right}
    .ax-cap [data-warn] {color:var(--ax-accentStrong)}
    .ax-cap [role=status] {color:var(--ax-positive);font-weight:650}
    .ax-cap small {display:block;border-top:1px solid var(--ax-line);padding-top:8px;color:var(--ax-ink2);font-size:12px}
    @container ax-hud (max-width:650px) {.capsule:has(.ax-cap-trigger) .vial-box .ax-total {display:none}}
    @container ax-hud (max-width:575px) {.capsule:has(.ax-cap-trigger) .vial-box .ax-cache {display:none}}
    @container ax-hud (max-width:425px) {.capsule:has(.ax-cap-trigger) .vial-box :is(.ax-five,.ax-week) {display:none}}
    @container ax-hud (max-width:218px) {.capsule:has(.ax-cap-trigger) .vial-box .ax-context :is(span,svg) {display:none}}
  `;
  const languages = {
    zh: {
      title: '本轮请求', pin: '固定', close: '关闭', missing: '不可用', none: '未观测到',
      rows: ['请求等待', '首 Token 延迟', '真实生成速度', '最近异常', '最近压缩', '缓存命中', '上下文已用'],
      statuses: ['暂无本轮数据', '等待完成', '已完成', '失败', '已中止'],
      issues: ['断连', '限流或额度受限', '认证或权限异常', '超出上下文', '其他异常'],
      cache: '命中偏低', context: '余量不足', waiting: '本轮已等待 30 秒以上，仍在进行',
      note: '等待从本轮开始计时，包含工具用时。首 Token 仅用 Codex 实测值；缺少纯生成计时，不以平均速度代替。缓存与上下文取最近一次已确认的输入。',
    },
    en: {
      title: 'Turn request', pin: 'Pin', close: 'Close', missing: 'Unavailable', none: 'Not observed',
      rows: ['Request wait', 'First token', 'Generation speed', 'Last issue', 'Last compaction', 'Cache hit rate', 'Context used'],
      statuses: ['No current turn data', 'In progress', 'Completed', 'Failed', 'Interrupted'],
      issues: ['Disconnected', 'Rate or usage limit', 'Auth or permission', 'Context exceeded', 'Other error'],
      cache: 'Low hit rate', context: 'Low headroom', waiting: 'Still in progress after 30 seconds',
      note: 'Wait includes tools since turn start. First token uses Codex timing only. No decode time; no average substituted. Cache and context use the latest verified input.',
    },
  };
  const statuses = [null, 'inProgress', 'completed', 'failed', 'interrupted'];
  const issues = ['disconnect', 'rateLimit', 'auth', 'context', 'other'];
  const ms = n => Number.isSafeInteger(n) && n >= 0;
  const pct = n => Number.isFinite(n) && n >= 0 && n <= 100;
  const ttl = 45_000;
  function liveThread(fallback) {
    try { return typeof G.__codexPrismSelectedThread === 'function' ? G.__codexPrismSelectedThread() : fallback; }
    catch { return null; }
  }
  function fresh(c, now) {
    return c && ms(c.startedAtMs) && ms(c.updatedAtMs) && ms(c.freshUntilMs) &&
      c.startedAtMs <= c.updatedAtMs && c.updatedAtMs <= now && now < c.freshUntilMs && c.freshUntilMs <= c.updatedAtMs + ttl;
  }
  function valid(tel, thread, now) {
    const c = tel?.capsule, turn = tel?.turnState;
    return fresh(c, now) && typeof thread === 'string' && /^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i.test(thread) &&
      thread === tel.threadId && thread === c.threadId && typeof c.turnId === 'string' && /^[\w.:-]{1,128}$/.test(c.turnId) &&
      statuses.indexOf(c.status) > 0 && (!turn || (c.turnId === turn.turnId && turn.live !== false &&
        (turn.startedAtMs == null || turn.startedAtMs === c.startedAtMs) && (!turn.status || turn.status === c.status ||
        (turn.status === 'unknown' && c.status === 'failed')))) && (!tel.mission?.turnId || tel.mission.turnId === c.turnId);
  }
  function element(tag, cls) {
    const el = document.createElement(tag);
    if (cls) el.className = cls;
    if (tag === 'button') el.type = 'button';
    return el;
  }
  function text(el, value) { if (el.textContent !== value) el.textContent = value; }
  function mount(options) {
    const shadow = options.shadow ?? document.getElementById('codex-prism-host')?.shadowRoot;
    const rail = options.capsule ?? shadow?.querySelector('.capsule');
    if (!rail || !shadow || typeof HTMLElement.prototype.showPopover !== 'function') return { update() {}, destroy() {} };
    const style = element('style'); style.textContent = css;
    const trigger = element('button', 'ax-cap-trigger');
    const panel = element('div', 'ax-cap'); panel.id = 'astra-capsule';
    const header = element('header'), title = element('b'), pin = element('button', 'ax-cap-pin'), close = element('button', 'ax-cap-close');
    const body = element('section'), status = element('div'), list = element('dl'), note = element('small');
    const icon = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    const line = document.createElementNS(icon.namespaceURI, 'path');
    icon.setAttribute('viewBox', '0 0 20 20'); icon.setAttribute('aria-hidden', 'true');
    line.setAttribute('d', 'M2 10h4l2-6 4 12 2-6h4'); icon.append(line); trigger.append(icon);
    panel.setAttribute('popover', 'manual'); panel.setAttribute('role', 'dialog');
    status.setAttribute('role', 'status'); body.tabIndex = 0;
    trigger.setAttribute('aria-haspopup', 'dialog'); trigger.setAttribute('aria-controls', panel.id);
    trigger.setAttribute('aria-expanded', 'false'); pin.setAttribute('aria-pressed', 'false');
    text(close, '×'); header.append(title, pin, close); body.append(status, list, note); panel.append(header, body);
    const rows = languages.en.rows.map(() => {
      const dt = element('dt'), dd = element('dd'); list.append(dt, dd); return { dt, dd };
    });
    let c, watermark, thread, words, timer, enabled = false, destroyed = false;
    const open = () => panel.matches(':popover-open');
    const pinned = () => pin.getAttribute('aria-pressed') === 'true';
    const resize = new ResizeObserver(position);
    const listener = new AbortController();
    const on = (target, type, fn, capture = false) => target.addEventListener(type, fn, { capture, signal: listener.signal });
    function hide(restore = false) {
      resize.disconnect();
      if (open()) panel.hidePopover();
      trigger.setAttribute('aria-expanded', 'false'); pin.setAttribute('aria-pressed', 'false');
      if (restore && trigger.isConnected) trigger.focus({ preventScroll: true });
    }
    function position() {
      if (!open()) return;
      const host = shadow.host;
      const box = (host.closest('[class*="ComposerLayoutRoot"]') || host).getBoundingClientRect();
      const anchor = trigger.getBoundingClientRect();
      if (!anchor.width || box.top < 133 || host.closest('[inert],[aria-hidden="true"]') || liveThread(thread) !== thread) return hide();
      const edge = Math.min(innerHeight - 8, box.top - 8);
      panel.style.maxHeight = `${edge - 52}px`; panel.style.bottom = `${innerHeight - edge}px`;
      panel.style.right = `${Math.max(8, Math.min(innerWidth - panel.offsetWidth - 8, innerWidth - anchor.right))}px`;
    }
    function draw() {
      G.clearTimeout(timer);
      if (destroyed || !enabled) return;
      const now = Date.now(), w = words;
      if (c && liveThread(thread) !== thread) { c = null; hide(); }
      if (!fresh(c, now)) c = null;
      const sample = c && ms(c.sampleAtMs) && c.sampleAtMs >= c.startedAtMs && c.sampleAtMs <= c.updatedAtMs && c.sampleAtMs + ttl > now;
      const cache = sample && pct(c.cachePct) ? c.cachePct : null;
      const context = sample && pct(c.contextPct) ? c.contextPct : null;
      const low = cache != null && cache < 50, high = context != null && context >= 80;
      const issue = issues.indexOf(c?.issue);
      const alerts = [issue >= 0 && w.issues[issue], low && w.cache, high && w.context].filter(Boolean);
      const running = c?.status === 'inProgress';
      const wait = running ? now - c.startedAtMs : c?.waitMs;
      const waiting = running && wait >= 30000;
      trigger.toggleAttribute('data-wait', waiting);
      trigger.toggleAttribute('data-alert', !!alerts.length);
      trigger.title = [w.title, waiting && w.waiting, ...alerts].filter(Boolean).join(' · '); trigger.setAttribute('aria-label', trigger.title);
      text(status, waiting ? w.waiting : w.statuses[statuses.indexOf(c?.status ?? null)]);
      const ttft = c?.status === 'completed' && ms(c.ttftMs) && ms(wait) && c.ttftMs <= wait ? c.ttftMs : null;
      const when = c?.compactedAtMs;
      const values = [ms(wait) ? (wait / 1000).toFixed(running ? 0 : 2) + ' s' : w.missing,
        ttft == null ? w.missing : ttft + ' ms', w.missing,
        issue >= 0 ? w.issues[issue] : c ? w.none : w.missing,
        ms(when) && when >= c.startedAtMs && when <= c.updatedAtMs ? new Date(when).toTimeString().slice(0, 8) : c ? w.none : w.missing,
        cache == null ? w.missing : +cache.toFixed(1) + '%' + (low ? ' · ' + w.cache : ''),
        context == null ? w.missing : +context.toFixed(1) + '%' + (high ? ' · ' + w.context : '')];
      rows.forEach(({ dt, dd }, i) => {
        text(dt, w.rows[i]); text(dd, values[i]);
        dd.toggleAttribute('data-warn', (i === 3 && issue >= 0) || (i === 5 && low) || (i === 6 && high));
      });
      if (c) {
        const next = Math.min(c.freshUntilMs, sample ? c.sampleAtMs + ttl : Infinity,
          running && !waiting ? c.startedAtMs + 30000 : Infinity,
          running && open() ? now + 1000 - (now - c.startedAtMs) % 1000 : Infinity);
        timer = G.setTimeout(draw, next - now);
      }
    }
    on(trigger, 'click', () => {
      if (open()) return hide(true);
      if (!enabled || !panel.isConnected || liveThread(thread) !== thread) return;
      panel.showPopover(); trigger.setAttribute('aria-expanded', 'true');
      resize.observe(shadow.host.closest('[class*="ComposerLayoutRoot"]') || shadow.host);
      position(); draw(); if (open()) pin.focus({ preventScroll: true });
    });
    on(close, 'click', () => hide(true));
    on(pin, 'click', () => pin.setAttribute('aria-pressed', String(!pinned())));
    on(shadow, 'beforetoggle', e => {
      if (open() && e.newState === 'open' && e.target.matches('.drawer,.ax-deck')) hide();
    }, true);
    on(shadow, 'keydown', e => {
      if (open() && e.key === 'Escape' && !e.isComposing && !e.defaultPrevented && (e.target === trigger || panel.contains(e.target))) {
        e.preventDefault(); e.stopPropagation(); hide(true);
      }
    });
    on(document, 'pointerdown', e => {
      if (open() && !pinned() && !e.composedPath().includes(panel) && !e.composedPath().includes(trigger)) hide();
    }, true);
    on(document, 'focusin', e => {
      if (open() && !pinned() && !e.composedPath().includes(panel) && !e.composedPath().includes(trigger)) hide();
    }, true);
    on(panel, 'toggle', () => { if (!open()) hide(); });
    on(G, 'resize', position); on(G, 'scroll', position); on(document, 'visibilitychange', () => { if (document.hidden) hide(); else draw(); });
    function update({ config, telemetry }) {
      if (destroyed) return;
      const selected = liveThread(telemetry?.threadId);
      if (thread !== selected) { hide(); watermark = null; thread = selected; }
      const mode = config?.astraCapsule !== 'off';
      if (!mode) {
        hide(); enabled = false; c = null; G.clearTimeout(timer); trigger.remove(); panel.remove(); style.remove(); return;
      }
      if (!enabled) { shadow.append(style, panel); rail.append(trigger); enabled = true; }
      const locale = options.lang?.() || (config?.language === 'auto' ? document.documentElement.lang || navigator.language : config?.language);
      words = /^zh/i.test(locale) ? languages.zh : languages.en;
      const caption = words === languages.zh ? '监控' : 'Turn';
      if (trigger.dataset.label !== caption) trigger.dataset.label = caption;
      text(title, words.title); text(pin, words.pin); text(note, words.note);
      panel.setAttribute('aria-label', words.title); close.setAttribute('aria-label', words.close);
      c = valid(telemetry, thread, Date.now()) ? telemetry.capsule : null;
      if (c && watermark && (c.updatedAtMs < watermark.updatedAtMs ||
          (c.turnId !== watermark.turnId ? c.startedAtMs < watermark.startedAtMs || c.updatedAtMs === watermark.updatedAtMs :
            c.startedAtMs !== watermark.startedAtMs || (watermark.status !== 'inProgress' && c.status !== watermark.status)))) c = null;
      if (c) watermark = c;
      draw(); position();
    }
    function destroy() {
      destroyed = true; listener.abort(); hide(); G.clearTimeout(timer);
      c = watermark = null; trigger.remove(); panel.remove(); style.remove();
    }
    update(options);
    return { update, destroy };
  }
  G.AstraCapsule = { mount };
})(window);
