// R15 · lexical module of astra-flow.js. Inserted only when enabled.
    function fence(pre) {
      return pre.matches('pre') && !pre.closest(interactive) && pre.querySelector(':scope > code:only-child') &&
        !pre.querySelector(interactive+',input,select,textarea,[contenteditable],[role="textbox"],.monaco-editor,.cm-editor') &&
        pre.closest('.markdown,.prose,[class*="MarkdownRoot-"],[data-message-content],[data-code-block],.code-block,[data-testid="code-block"],[class*="CodeBlockRoot-"]');
    }
    function labelCode(pre, b) {
      const closed = pre.hasAttribute(folded), text = closed ? tr('展开代码','Expand code') : tr('折叠代码','Fold code');
      b.setAttribute('aria-expanded', String(!closed)); b.setAttribute('aria-label',text);
      b.dataset.action = text;
    }
    function inspectCode(n, area, existing) {
      const code = true;
        if (!fence(n) || n.scrollHeight < 12 * (parseFloat(getComputedStyle(n).lineHeight) || 18)) return removeTool(n);
        if (existing && existing.node.nextElementSibling === n) return;
        removeTool(n);
        const slot = mark(element('div','slot'));
        const b = keepFocus(button('fold',null,() => {
          if (!state.reading || !slot.isConnected || !fence(n) || !inTurn(n) || composing || covered()) return;
          const offset = slot.getBoundingClientRect().top - area.getBoundingClientRect().top;
          n.toggleAttribute(folded); labelCode(n,b);
          if (offset < 0) area.scrollTop += offset;
          queuePosition();
        }));
        labelCode(n,b); slot.append(b);
        const wrap = button('wrap',tr('换行','Wrap'),()=>toggleWrap(n));
        wrap.setAttribute('aria-pressed',String(n.hasAttribute('data-ax-wrap')));
        slot.append(wrap,button('download',tr('另存','Save'),()=>saveCode(n)));
        n.before(slot); tools.set(n,{code,node:slot,b,area});
    }
    function queuePosition() {
      if (!state.reading || !tools.size || frame || destroyed || document.hidden) return;
      frame = requestAnimationFrame(() => {
        frame = 0;
        const places = [];
        for (const n of view) {
          const t = tools.get(n); if (!t?.code || !t.node.isConnected) continue;
          const a = t.node.getBoundingClientRect(), top = Math.max(0,t.area.getBoundingClientRect().top);
          const y = Math.max(0, Math.min(top - a.top, n.getBoundingClientRect().bottom - a.bottom));
          for (const child of t.node.children) places.push([child,Math.round(y)]);
        }
        for (const [b,y] of places) {
          const move = y ? 'translateY('+y+'px)' : '';
          if (b.style.transform !== move) b.style.transform = move;
        }
      });
    }
    listen(document,'scroll',queuePosition);
    listen(G,'resize',queuePosition);
    // An entering turn moves without resizing or scrolling. Realign once at
    // its final geometry rather than polling every animation frame.
    for (const type of ['animationend','animationcancel','transitionend','transitioncancel']) {
      listen(document,type,e => {
        if (tools.size && e.target.closest?.(timeline) && !e.target.closest('[data-cx-prism-ignore]')) queuePosition();
      });
    }
