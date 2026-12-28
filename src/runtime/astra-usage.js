// Standalone Shadow DOM-friendly view. The caller supplies full, scoped updates.
(() => {
  'use strict';
  const dash = '—';
  const uuid = /^[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}$/i;
  const valid = n => Number.isSafeInteger(n) && n >= 0;
  const words = {
    zh: { session: '当前会话', input: '输入', output: '输出', speed: '输出区间均速',
      note: '按记录区间计算，含推理、工具及等待，并非纯生成速度。',
      cache: '缓存命中', trend: '最近输入区间 · 从左到右', quota: '账户配额', reset: '距重置', used: '已用',
      history: '全部项目', days: '日', weeks: '周', months: '月', from: '起',
      partial: '部分记录尚未纳入统计', empty: '暂无用量记录', day: '天', latest: '最近区间' },
    en: { session: 'This session', input: 'Input', output: 'Output', speed: 'Output · interval avg.',
      note: 'Includes reasoning, tools and waiting, not just generation.',
      cache: 'Cache hit', trend: 'Recent input intervals · oldest first', quota: 'Account quota', reset: 'Resets in', used: 'used',
      history: 'All projects', days: 'Day', weeks: 'Week', months: 'Month', from: ' onwards',
      partial: 'Some records are not included yet', empty: 'No usage records', day: 'd', latest: 'Latest interval' },
  };
  const mounts = new WeakMap();
  function mount(host, initial) {
    mounts.get(host)?.destroy();
    const doc = host.ownerDocument;
    function el(tag, name, parent) {
      const node = doc.createElement(tag);
      node.className = 'ax-usage' + (name ? '-' + name : '');
      parent.appendChild(node);
      return node;
    }
    function text(node, value) { if (node.textContent !== value) node.textContent = value; }
    const root = el('section', '', host);
    root.setAttribute('data-cx-prism-ignore', '');
    const title = el('h3', 'title', root);
    const grid = el('div', 'grid', root);
    const metric = parent => {
      const cell = el('div', 'metric', parent);
      return { cell, label: el('span', 'label', cell), value: el('strong', 'number', cell) };
    };
    const input = metric(grid), output = metric(grid), speed = metric(grid), cache = metric(grid);
    const speedRange = el('small', 'range', speed.cell);
    const trend = el('div', 'trend', cache.cell);
    const trendCaption = el('small', 'range', cache.cell);
    const note = el('p', 'note', root);
    const quotaTitle = el('h3', 'title', root), quotaGrid = el('div', 'grid', root);
    const slots = ['5h', '7d'].map(name => {
      const box = metric(quotaGrid);
      return { ...box, name, meter: el('meter', 'meter', box.cell), time: el('small', 'range', box.cell) };
    });
    const head = el('div', 'head', root), historyTitle = el('h3', 'title', head);
    const buttons = el('div', 'switch', head);
    const chart = el('div', 'chart', root), axis = el('div', 'axis', root);
    const begin = el('span', 'date', axis), end = el('span', 'date', axis);
    const detail = el('div', 'detail', root), partial = el('p', 'note', root);
    let lang, w, formatter, period = 'days', history, selected, destroyed = false, visible = false, timer;
    const count = n => valid(n) ? formatter.format(n) : dash;
    const pct = n => Number.isFinite(n) && n >= 0 && n <= 100 ? `${Number(n.toFixed(1))}%` : dash;
    const rate = (hit, n) => valid(hit) && valid(n) && hit <= n && n > 0 ? pct(hit / n * 100) : dash;
    const switches = ['days', 'weeks', 'months'].map(key => {
      const btn = el('button', 'button', buttons);
      btn.type = 'button';
      btn.addEventListener('click', () => {
        if (key === period) return;
        period = key; selected = null; drawHistory();
      });
      return { key, btn };
    });
    function drawHistory() {
      for (const { key, btn } of switches) {
        text(btn, w[key]); btn.setAttribute('aria-pressed', String(period === key));
      }
      partial.hidden = !history?.partial;
      text(partial, history?.partial ? w.partial : '');
      const data = history?.[period];
      const points = Array.isArray(data) ? data.slice(period === 'days' ? -14 : -12)
        .filter(p => typeof p?.start === 'string' && /^\d{4}-\d\d-\d\d$/.test(p.start) && valid(p.tokens)) : [];
      const peak = Math.max(0, ...points.map(p => p.tokens));
      chart.replaceChildren(); chart.hidden = axis.hidden = !peak;
      if (!peak) { text(detail, w.empty); return; }
      const label = p => period === 'months' ? p.start.slice(0, 7) : p.start;
      const describe = p => `${label(p)}${period === 'weeks' ? w.from : ''} · ${count(p.tokens)} tokens`;
      text(begin, label(points[0])); text(end, label(points.at(-1)));
      const bars = [];
      const choose = i => {
        const p = points[i];
        selected = p.start;
        text(detail, describe(p));
        for (const [n, bar] of bars.entries()) {
          bar.setAttribute('aria-pressed', String(n === i)); bar.tabIndex = n === i ? 0 : -1;
        }
      };
      points.forEach((p, i) => {
        const bar = el('button', 'bar', chart);
        bars.push(bar); bar.type = 'button'; bar.title = describe(p);
        bar.setAttribute('aria-label', bar.title);
        const fill = el('i', 'fill', bar);
        fill.style.height = (p.tokens ? Math.max(3, p.tokens / peak * 100) : 0) + '%';
        bar.addEventListener('click', () => choose(i));
        bar.addEventListener('focus', () => choose(i));
        bar.addEventListener('pointerenter', () => choose(i));
        bar.addEventListener('keydown', e => {
          const next = { ArrowLeft: i - 1, ArrowRight: i + 1, Home: 0, End: bars.length - 1 }[e.key];
          if (!Number.isInteger(next)) return;
          e.preventDefault(); e.stopPropagation(); bars[Math.min(bars.length - 1, Math.max(0, next))].focus();
        });
      });
      const current = points.findIndex(p => p.start === selected);
      choose(current >= 0 ? current : points.findLastIndex(p => p.tokens > 0));
    }
    function tick() {
      if (timer != null) clearTimeout(timer);
      timer = undefined;
      if (destroyed || !visible || doc.hidden) return;
      const now = Date.now();
      let running = false;
      for (const slot of slots) {
        const left = slot.reset === null ? null : Math.ceil((slot.reset * 1000 - now) / 1000);
        const expired = left !== null && left <= 0;
        const percent = expired ? dash : pct(slot.used);
        text(slot.value, percent === dash ? dash : `${percent} ${w.used}`);
        slot.meter.hidden = percent === dash;
        slot.meter.max = 100; slot.meter.value = percent === dash ? 0 : slot.used;
        let duration = dash;
        if (left > 0 && percent !== dash) {
          const days = Math.floor(left / 86400);
          duration = (days ? `${days}${w.day} ` : '') + [Math.floor(left / 3600) % 24, Math.floor(left / 60) % 60, left % 60]
            .map(n => String(n).padStart(2, '0')).join(':');
          running = true;
        }
        text(slot.time, `${w.reset} ${duration}`);
      }
      if (running) timer = setTimeout(tick, 1000 - now % 1000);
    }
    function update(data = {}) {
      if (destroyed) return;
      const next = /^en/i.test(data.language) ? 'en' : 'zh';
      const changed = next !== lang;
      if (changed) {
        lang = next; w = words[lang]; formatter = new Intl.NumberFormat(lang === 'zh' ? 'zh-CN' : 'en-US');
        text(title, w.session); text(note, w.note); text(quotaTitle, w.quota); text(historyTitle, w.history);
        text(input.label, w.input + ' · tokens'); text(output.label, w.output + ' · tokens');
        text(speed.label, w.speed); text(cache.label, w.cache); trend.title = w.trend;
        buttons.setAttribute('role', 'group'); buttons.setAttribute('aria-label', w.history);
      }
      visible = data.visible !== false; root.hidden = !visible;
      const usage = typeof data.threadId === 'string' && uuid.test(data.threadId) &&
        data.usage?.threadId === data.threadId.toLowerCase() ? data.usage : null;
      text(input.value, count(usage?.inputTokens)); text(output.value, count(usage?.outputTokens));
      const s = usage?.speed;
      const timed = valid(s?.elapsedMs) && s.elapsedMs >= 1000 && s.elapsedMs <= 300000 && valid(s.outputTokens) && s.outputTokens > 0 &&
        valid(s.startMs) && valid(s.endMs) && s.endMs - s.startMs === s.elapsedMs;
      const avg = timed && s.outputTokens / (s.elapsedMs / 1000);
      text(speed.value, timed ? `${avg < 0.1 ? '<0.1' : avg.toFixed(1)} tok/s` : dash);
      text(speedRange, timed ? `${count(s.outputTokens)} / ${s.elapsedMs / 1000} s` : '');
      text(cache.value, rate(usage?.cachedInputTokens, usage?.inputTokens));
      const points = Array.isArray(usage?.cacheTrend) ? usage.cacheTrend.slice(-24).filter(p => rate(p?.cached, p?.input) !== dash) : [];
      trend.replaceChildren();
      for (const p of points) {
        const bar = el('i', 'hit', trend);
        bar.style.height = `${p.cached / p.input * 100}%`;
        bar.title = `${rate(p.cached, p.input)} · ${count(p.cached)} / ${count(p.input)}`;
      }
      const amounts = points.map(p => rate(p.cached, p.input)).join(', ');
      if (!amounts) text(trend, dash);
      trend.setAttribute('role', 'img'); trend.setAttribute('aria-label', `${w.trend}: ${amounts || dash}`);
      text(trendCaption, `${w.latest}: ${amounts ? rate(points.at(-1).cached, points.at(-1).input) : dash}`);
      trend.title = `${w.trend} · ${trendCaption.textContent}`;
      slots.forEach((slot, i) => {
        const prefix = i ? 'secondary' : 'primary';
        slot.used = data[prefix + 'UsedPct'];
        const reset = data[prefix + 'ResetsAt'];
        slot.reset = valid(reset) && reset > 0 && reset < 1e11 ? reset : null;
        text(slot.label, slot.name); slot.meter.setAttribute('aria-label', `${slot.name} ${w.used}`);
      });
      tick();
      if (changed || history !== data.usageHistory) { history = data.usageHistory; drawHistory(); }
    }
    function destroy() {
      if (destroyed) return;
      destroyed = true; history = null;
      if (timer != null) clearTimeout(timer);
      doc.removeEventListener('visibilitychange', tick);
      root.remove(); mounts.delete(host);
    }
    const controller = { update, destroy };
    mounts.set(host, controller); doc.addEventListener('visibilitychange', tick);
    update(initial);
    return controller;
  }
  globalThis.AstraUsage = Object.freeze({ mount });
})();
