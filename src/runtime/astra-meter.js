// R15: context rail, independent of the optional task panel.
(function(G){
  'use strict';
  function element(tag, cls, text) {
    const n = document.createElement(tag);
    if (cls) n.className = 'ax-' + cls;
    if (text !== undefined) n.textContent = text;
    return n;
  }
  function icon(path) {
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('viewBox', '0 0 20 20');
    svg.setAttribute('aria-hidden', 'true');
    const stroke = document.createElementNS(svg.namespaceURI, 'path');
    stroke.setAttribute('d', path);
    svg.append(stroke);
    return svg;
  }
  function makeMeter(button) {
    const slots = ['five', 'week', 'cache', 'total', 'context'].map((name, i) => {
      const slot = element('span', name), caption = element('span'), value = element('b');
      slot.append(icon([
        'M2 10a8 8 0 1 1 16 0 8 8 0 1 1-16 0M10 5v5l4 2',
        'M3 4h14v13H3zM3 8h14M6 2v4M14 2v4',
        'M3 5a7 3 0 1 1 14 0 7 3 0 1 1-14 0v10a7 3 0 0 0 14 0V5M3 10a7 3 0 0 0 14 0',
        'M1 10h4l3-7 4 14 3-7h4',
        'M8 2a8 8 0 1 0 10 10H8zM11 2a7 7 0 0 1 7 7h-7z',
      ][i]), caption, value);
      return { slot, caption, value };
    });
    const vial = element('span', 'vial');
    vial.setAttribute('aria-hidden', 'true');
    const readings = element('span', 'readings');
    readings.append(...slots.slice(0, 4).map(v => v.slot));
    button.replaceChildren(readings, slots[4].slot, vial);
    function render(t, lang, fmt, remaining, hit) {
      const words = lang === 'zh-CN' ? ['5h 剩余', '7d 剩余', '上次缓存命中', '会话', '上下文剩余'] :
        ['5h left', '7d left', 'Last cache hit', 'Session', 'Context left'];
      const pct = value => Number.isFinite(value) ? `${Math.floor(Math.max(0, Math.min(100, value)))}%` : '—';
      const left = used => Number.isFinite(used) ? (t.quotaStale ? '◷ ' : '') + pct(100 - used) : '—';
      const values = [left(t.primaryUsedPct), left(t.secondaryUsedPct), pct(hit),
        t.available && Number.isFinite(t.sessionTotalTokens) ? fmt(t.sessionTotalTokens) + ' tok' : '—', pct(remaining)];
      for (const [i, n] of slots.entries()) {
        n.caption.textContent = words[i];
        n.value.textContent = values[i];
      }
      vial.style.setProperty('--level', remaining == null ? '0%' : pct(100 - remaining));
      vial.title = (lang === 'zh-CN' ? '水位：上下文已用 ' : 'Vial: context used ') + pct(remaining == null ? null : 100 - remaining);
      button.title = [...words.map((w,i) => w + ' ' + values[i]), vial.title].join(' · ');
      button.setAttribute('aria-label', button.title);
    }
    return { render };
  }
  G.__cxAstraMeter = { makeMeter };
})(globalThis);
