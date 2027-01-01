// Astra R15 · renderer only. No CDP payloads, transcript copies, host commands or image requests.
(function (G) {
  'use strict';
  const timeline = '[data-app-action-timeline-scroll],[data-pip-anchor-host="codex-main-thread"],.thread-scroll-container';
  const turn = '[data-conversation-role="user"],[data-conversation-role="assistant"]';
  const composer = '[class*="ComposerLayoutRoot"]', editable = '.ProseMirror[contenteditable="true"]';
  const excluded = '[hidden],[inert],[aria-hidden="true"],[data-cx-prism-ignore],[role="dialog"],dialog,[role="menu"],[role="toolbar"],[data-mcp-app-scroll-host]';
  const interactive = 'button,a,[role="button"],[role="link"],summary';
  const unsafe = excluded + ',[contenteditable]:not([contenteditable="false"]),[role="textbox"],.ProseMirror,.monaco-editor,.monaco-diff-editor,.CodeMirror,.cm-editor,.ace_editor,.xterm,[data-diff-editor],[data-code-editor],[data-terminal-output],[data-command-output]';
  const popup = 'dialog[open],[role="dialog"],[aria-modal="true"],[role="menu"],[role="listbox"],[role="alertdialog"],[data-radix-menu-content],:popover-open';
  const route = ['active','selected','kind','host-id','id'].map(x=>'data-app-action-sidebar-thread-'+x).concat('aria-current','data-sidebar-archive-thread-id');
  const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
  const ui = 'data-cx-prism-flow-ui', folded = 'data-cx-prism-flow-folded';
  // Only reading surfaces may cross the host's own main scroll boundary.
  const embedded = '[data-mcp-app-scroll-host]';
  const mainHost = embedded+'[data-pip-anchor-host="codex-main-thread"][data-app-action-timeline-scroll]';
  const readUnsafe = unsafe.replace(','+embedded,'')+', [data-mcp-app-frame], [data-floating-chat-surface], [data-work-side-chat="true"] [data-side-chat-surface]';
  const visible = (el,reading=false) => !!(el?.isConnected && (reading || !el.closest(excluded)) && el.getClientRects().length &&
    el.checkVisibility({opacityProperty:true, visibilityProperty:true, contentVisibilityAuto:true}));
  function element(tag, cls, text) {
    const n = document.createElement(tag);
    if (cls) n.className = 'ax-flow-' + cls;
    if (text != null) n.textContent = text;
    return n;
  }
  function own(n) {
    n.setAttribute(ui, ''); n.setAttribute('data-cx-prism-ignore','1'); return n;
  }
  function button(cls, text, fn) {
    const b = element('button', cls, text); b.type = 'button';
    b.addEventListener('click', e => { e.stopPropagation(); if (!e.defaultPrevented) fn(e); });
    return b;
  }
  function mount({config = {}, telemetry = {}, editor, select, lang} = {}) {
    if (!G.document?.documentElement || !G.IntersectionObserver || !G.AbortController) return {update(){},destroy(){}};
    const features = {focus:typeof repair==='function', drafts:typeof syncDraft==='function', reading:typeof inspectCode==='function', images:typeof inspectImage==='function'};
    const ctl = new AbortController(), root = document.documentElement;
    const listen = (target,type,fn) => target.addEventListener(type, fn, {capture:true, passive:true, signal:ctl.signal});
    const generated = new WeakSet();
    function mark(n) { generated.add(n); return own(n); }
    let state = {}, id = null, destroyed = false;
    const tr = (zh,en) => state.zh ? zh : en;
    function selected() {
      if (!uuid.test(id)) return null;
      try {
        const get = select || G.__codexPrismSelectedThread;
        if (get && get() !== id) return null;
        // Require one confirmed local route even if an integration falls back to a startup URL.
        const rows = document.querySelectorAll('[data-app-action-sidebar-thread-active="true"],[data-app-action-sidebar-thread-selected="true"],[aria-current="page"][data-app-action-sidebar-thread-id]');
        const row = rows[0], attr = k => row.getAttribute('data-app-action-sidebar-thread-'+k);
        if (rows.length !== 1 || row.closest(turn+','+excluded) || attr('kind') !== 'local' || attr('host-id') !== 'local') return null;
        const archive = row.getAttribute('data-sidebar-archive-thread-id'), key = attr('id');
        if (archive && archive !== id) return null;
        if ([id,'local:'+id,'local:local:'+id].includes(key)) return id;
        return archive === id && key?.startsWith('local:client-new-thread:') && uuid.test(key.slice(24)) ? id : null;
      } catch { return null; }
    }
    function current() {
      const list = [...document.querySelectorAll('main '+editable)].filter(n => n.closest(composer) && !n.closest(turn) && visible(n));
      if (list.length !== 1) return null;
      const hint = editor?.();
      return hint?.isConnected && !hint.contains(list[0]) ? null : list[0];
    }
    function covered(allowSelection=false) {
      for (const scope of [document,document.getElementById('codex-prism-host')?.shadowRoot]) {
        if (scope) for (const n of scope.querySelectorAll(popup)) {
          if (allowSelection && n.matches(':popover-open:not([role=dialog],[aria-modal=true])') && n.querySelector('[data-selection-popup="actions"]')) continue;
          if (n.getClientRects().length) return true;
        }
      }
      return false;
    }
    let held, composing, quietUntil = 0;
    const busy = () => composing || performance.now() < quietUntil || document.hidden || !document.hasFocus();
    /*@module:focus*/
    listen(document,'compositionstart',e => { held = null; composing = e.target; if (state.drafts) beginEdit(e); });
    listen(document,'compositionend',e => {
      composing = null; quietUntil = performance.now() + 250;
      if (state.drafts && e.isTrusted) queueMicrotask(() => finishEdit(e.target));
    });
    function keepFocus(b) {
      // Only our own non-modal action buttons, not clicks/keys in the host.
      b.addEventListener('mousedown', e => {
        if (state.focus && !e.button && !e.ctrlKey && !e.altKey && !e.metaKey && !e.shiftKey &&
            document.activeElement?.matches(editable) && !busy() && !covered()) e.preventDefault();
      });
      return b;
    }

    let bar, saved, editing, pending, timer, expiry, note = '', clearArmed = 0, restoring = false;
    /*@module:drafts*/
    // No cloning, wrapping or reparenting of host content. An adjacent toolbar
    // travels only within its own fence; native copy/preview handlers stay put.
    const tools = new Map(), view = new Set(), dirty = new Set();
    let frame, scanFrame, redraw = false, routeDirty = false, draftDirty = false, preview;
    const candidates = features.reading && features.images ? 'pre,img' : features.reading ? 'pre' : features.images ? 'img' : ':not(*)';
    function inTurn(n) {
      const msg = n.closest('[data-conversation-role]'), area = msg?.closest(timeline);
      const host = n.closest(embedded);
      if (host && (!host.matches(mainHost) || host.parentElement?.closest(embedded) || !host.contains(msg))) return null;
      return msg?.matches(turn) && area?.closest('main') && !n.closest(readUnsafe) && visible(n,true) ? area : null;
    }
    function removeTool(n) {
      const tool = tools.get(n);
      if (!tool) return;
      tool.node.remove(); tools.delete(n);
      if (tool.code) { n.removeAttribute(folded); n.removeAttribute('data-ax-wrap'); }
    }
    function inspect(n) {
      const code = n.tagName === 'PRE', area = inTurn(n), existing = tools.get(n);
      if (!area || !(code ? state.reading : state.images)) return removeTool(n);
      if (code) inspectCode(n,area,existing); else inspectImage(n,area,existing);
    }
    const resize = new ResizeObserver(entries => {
      for (const {target} of entries) if (view.has(target)) dirty.add(target);
      if (dirty.size) schedule();
    });
    const intersections = new IntersectionObserver(entries => {
      if (destroyed) return;
      for (const {target:n,isIntersecting,intersectionRect:r} of entries) {
        if (isIntersecting && r.width && r.height && n.isConnected) {
          view.add(n); dirty.add(n); resize.observe(n);
        } else {
          view.delete(n); resize.unobserve(n);
          const t = tools.get(n);
          if (!t?.code) removeTool(n);
          else for(const b of t.node.children) b.style.transform = '';
        }
      }
      if (dirty.size) schedule();
    });
    function watch(n) {
      if (!(n.tagName === 'IMG' ? state.images : state.reading) || !n.closest(turn) || !n.closest(timeline)) return;
      intersections.observe(n);
      if (view.has(n)) dirty.add(n);
    }
    function scan(node) {
      if (node.matches(candidates)) watch(node);
      if (node.childElementCount) for (const item of node.querySelectorAll(candidates)) watch(item);
    }
    // Some hosts clone a whole rendered composer or turn during a theme rebuild.
    // Such clones contain inert copies of our controls but none of their handlers.
    const replicas = `[${ui}]:is(.ax-flow-slot,.ax-flow-image,.ax-flow-draft)`;
    function discardReplica(n) {
      if (generated.has(n)) return;
      if (n.matches('.ax-flow-slot')) n.nextElementSibling?.removeAttribute(folded);
      n.remove();
    }
    function clearTools() {
      intersections.disconnect(); resize.disconnect(); dirty.clear(); view.clear();
      for (const n of tools.keys()) removeTool(n);
      cancelAnimationFrame(frame); frame = 0;
    }
    /*@module:reading*/
    /*@module:images*/
    function schedule() {
      if (scanFrame || destroyed || document.hidden) return;
      scanFrame = requestAnimationFrame(() => {
        scanFrame = 0;
        if (routeDirty || redraw) {
          clearTools();
          if (state.images || state.reading) for (const area of document.querySelectorAll(timeline)) scan(area);
        }
        if (draftDirty && state.drafts) syncDraft(routeDirty);
        draftDirty = routeDirty = redraw = false;
        for (const n of tools.keys()) if (!n.isConnected || !tools.get(n).node.isConnected) removeTool(n);
        for (const n of dirty) if (view.has(n)) inspect(n);
        dirty.clear(); if (features.reading) queuePosition();
      });
    }
    function changedRoute() {
      if (features.reading) dismissReading();
      held = null; editing = null; if (features.images) closeImage();
      if (state.drafts) { if (features.drafts) flush(); bar?.root.remove(); bar = saved = null; draftDirty = true; }
      routeDirty = true; schedule();
    }
    for (const type of ['popstate','hashchange']) listen(G,type,changedRoute);
    listen(document,'visibilitychange',() => {
      held = null;
      if (document.hidden) { if (features.reading) dismissReading(); if (features.drafts) flush(); if (features.images) closeImage(); }
      else { draftDirty = true; schedule(); }
    });
    const observer = new MutationObserver(records => {
      if (destroyed) return;
      if (composing && !composing.isConnected) composing = null;
      if (preview && (!preview.img.isConnected || !preview.dialog.isConnected || preview.img.currentSrc !== preview.src)) closeImage();
      if (state.drafts && bar && (!bar.root.isConnected || !bar.ed.isConnected)) draftDirty = true;
      let removed = false, routed = false;
      for (const r of records) {
        const target = r.target;
        if (target.closest('[data-cx-prism-ignore]')) continue;
        if (r.type === 'attributes') {
          if (route.includes(r.attributeName)) {
            if (r.attributeName !== 'aria-current' || target.hasAttribute('data-app-action-sidebar-thread-id')) routed = true;
            continue;
          }
          if (r.attributeName === 'src' || r.attributeName === 'srcset') {
            if (preview?.img === target) closeImage();
            if (state.images && view.has(target)) dirty.add(target);
          } else {
            if (state.drafts && (!bar || target.contains(bar.ed) || target.matches(editable))) draftDirty = true;
            if (target.matches(candidates)) watch(target);
            for (const n of view) if (target.contains(n)) dirty.add(n);
            if (preview && target.contains(preview.img) && !inTurn(preview.img)) closeImage();
          }
          continue;
        }
        if (target.closest(editable)) continue;
        if (state.reading && target.matches('pre') && view.has(target)) dirty.add(target);
        if (target.closest('pre,code')) continue;
        for (const list of [r.removedNodes,r.addedNodes]) for (const n of list) {
          if (n.nodeType !== 1 || generated.has(n)) continue;
          if (n.matches(replicas)) { if (list === r.addedNodes) discardReplica(n); continue; }
          if (n.hasAttribute('data-cx-prism-ignore')) continue;
          if (state.drafts && (n.matches(editable) || (n.childElementCount && n.querySelector(editable)))) draftDirty = true;
          if (list === r.removedNodes) {
            if (tools.size && (n.matches(candidates) || (n.childElementCount && n.querySelector(candidates)))) removed = true;
            continue;
          }
          if (n.childElementCount) for (const copy of n.querySelectorAll(replicas)) discardReplica(copy);
          if (state.reading || state.images) scan(n);
        }
      }
      if (features.reading && state.reading) checkReading(routed);
      if (routed) return changedRoute();
      if (state.focus && held && !held.ed.isConnected) repair();
      if (dirty.size || draftDirty || (removed && tools.size)) schedule();
    });
    function update(next = {}) {
      if (destroyed) return;
      config = next.config ?? config;
      const nextId = next.telemetry === undefined ? id : next.telemetry?.threadId ?? null;
      const language = lang?.() || config.language;
      const prev = state;
      state = {zh:language === 'zh-CN' || (!['zh-CN','en'].includes(language) && /^zh/i.test(root.lang || navigator.language)),
        focus:features.focus && config.astraFocus !== 'off', drafts:features.drafts && config.astraDrafts === 'on', reading:features.reading && config.astraReading !== 'off', images:features.images && config.astraImages !== 'off'};
      if (!state.focus) held = null;
      if (state.drafts !== prev.drafts || state.zh !== prev.zh) {
        if (!state.drafts) {
          clearTimeout(expiry); if (features.drafts) cancelEdit(); bar?.root.remove(); bar = saved = null;
          if (prev.drafts) try { write([]); } catch { /* Storage may be denied. */ }
        } else draftDirty = true;
      }
      if (prev.zh !== state.zh || prev.images !== state.images || prev.reading !== state.reading) {
        if (features.images && (!state.images || prev.zh !== state.zh)) closeImage();
        if (prev.zh !== state.zh) { bar?.root.remove(); bar = null; note = ''; }
        root.toggleAttribute('data-cx-prism-flow-reading',state.reading);
        clearTools(); redraw = true;
      }
      if (features.reading && (!state.reading || prev.zh !== state.zh)) dismissReading(true);
      if (nextId !== id) { id = nextId; changedRoute(); }
      if (features.reading && state.reading) updateRail(next.telemetry);
      if (redraw || draftDirty) schedule();
    }
    function destroy() {
      if (destroyed) return;
      if (features.reading) dismissReading(true);
      destroyed = true; observer.disconnect(); ctl.abort(); held = composing = null;
      if (features.drafts) flush(); if (features.drafts) cancelEdit(); clearTimeout(expiry); cancelAnimationFrame(scanFrame);
      bar?.root.remove(); bar = saved = null; clearTools(); if (features.images) closeImage();
      if (features.images) for (const url of urls.keys()) release(url);
      root.removeAttribute('data-cx-prism-flow-reading');
    }
    observer.observe(root,{childList:true,subtree:true,attributes:true,
      attributeFilter:[...route,'inert','hidden','aria-hidden','contenteditable','src','srcset','data-conversation-role']});
    update({config,telemetry});
    return {update,destroy};
  }
  G.AstraFlow = {mount};
})(globalThis);
