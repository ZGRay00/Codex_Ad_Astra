// R15 · lexical module of astra-flow.js. Inserted only when enabled.
    // Remember a focus that actually existed. A synchronous host replacement is
    // the sole automatic repair; never chase focus across navigation or a rerender delay.
    function remember(e) {
      held = null;
      const ed = e.target;
      if (state.focus && ed.matches?.(editable) && !busy() && current() === ed && selected() && !covered())
        held = {ed, id, main:ed.closest('main')};
    }
    function repair() {
      const old = held; held = null;
      if (!old || busy() || document.activeElement !== document.body || old.id !== selected() || covered()) return;
      const ed = current();
      if (ed && ed !== old.ed && ed.closest('main') === old.main && G.getSelection()?.isCollapsed)
        ed.focus({preventScroll:true});
    }
    listen(document,'focusin',remember);
    listen(document,'focusout',e => {
      const old = held;
      if (old?.ed === e.target) queueMicrotask(() => { if (held === old && old.ed.isConnected) held = null; });
    });
    listen(document,'pointerdown',e => { if (held && !held.ed.contains(e.target)) held = null; });
    listen(document,'keydown',e => {
      if (e.isComposing || e.keyCode === 229 || e.altKey || e.ctrlKey || e.metaKey || ['Tab','Escape','Enter'].includes(e.key)) held = null;
    });
    listen(G,'blur',e => { if (e.target === G) held = null; });
