// R15 · lexical module of astra-flow.js. Inserted only when enabled.
  const storageKey = 'codex-prism:astra:drafts:v1', ttl = 2 * 60 * 60 * 1000, maxText = 12000;
    // Drafts are opt-in and window-local. Do not sample an existing composer at
    // mount, on timers, or on navigation. Only accept a trusted edit of an empty
    // editor or our last known snapshot, with the same verified route at both ends.
    const matches = (a,b) => a?.id === b?.id && a?.at === b?.at && a?.text === b?.text;
    function read() {
      const raw = G.sessionStorage.getItem(storageKey);
      if (raw == null) return [];
      if (raw.length > 900000) throw Error('size');
      const all = JSON.parse(raw), now = Date.now();
      if (!Array.isArray(all) || all.length > 12 || all.some(v => !v || !uuid.test(v.id) || typeof v.text !== 'string' ||
        v.text.length > maxText || !Number.isSafeInteger(v.at)) || new Set(all.map(v=>v.id)).size !== all.length) throw Error('format');
      const valid = all.filter(v => now >= v.at && now - v.at < ttl);
      if (valid.length !== all.length) write(valid);
      return valid;
    }
    function write(items) {
      if (items.length) G.sessionStorage.setItem(storageKey, JSON.stringify(items));
      else G.sessionStorage.removeItem(storageKey);
    }
    function unavailable() { saved = null; note = tr('暂存不可用','Storage unavailable'); paintDraft(); }
    function syncDraft(reset = false) {
      clearTimeout(expiry);
      if (!state.drafts) return;
      if (reset) { editing = null; clearArmed = 0; note = ''; }
      const ed = current(), owner = selected();
      try {
        const items = read(); saved = items.find(v => v.id === owner);
        if (items.length) expiry = setTimeout(() => syncDraft(), Math.max(1, Math.min(...items.map(v=>v.at)) + ttl - Date.now()));
      } catch { unavailable(); }
      if (!ed) { bar?.root.remove(); bar = null; return; }
      if (bar?.ed !== ed || bar.owner !== owner || !bar.root.isConnected || reset) {
        bar?.root.remove();
        const strip = mark(element('div','draft')), label = element('span');
        const restore = button('restore',tr('恢复','Restore'),() => recover(ed,owner,strip));
        const clear = keepFocus(button('clear',tr('清除','Clear'),() => {
          if (bar?.root !== strip || !owner || owner !== selected() || current() !== ed) return;
          try { write(read().filter(v=>v.id !== owner)); } catch { return unavailable(); }
          cancelEdit(); syncDraft(true);
        }));
        const all = keepFocus(button('purge',tr('全清','Clear all'),() => {
          if (bar?.root !== strip) return;
          if (clearArmed < Date.now()) { clearArmed = Date.now()+5000; all.textContent = tr('确认全清','Confirm all'); return; }
          cancelEdit();
          try { write([]); } catch { return unavailable(); }
          syncDraft(true);
        }));
        strip.title = tr('本窗明文，可能跨账号或重载。仅从空白开始的纯文本，最多 12 个会话，每份 12000 字符，2 小时失效。不会判断是否已发送，勿输入敏感信息。关闭清空本窗。',
          'Plain text in this window; reloads and account changes may retain it. Start empty. Up to 12 threads × 12,000 characters for 2 h. Sent text may remain. No secrets. Turning off clears this window.');
        strip.append(label,restore,clear,all); ed.closest(composer).prepend(strip);
        bar = {root:strip,ed,owner,label,restore,clear};
      }
      paintDraft();
    }
    function paintDraft() {
      if (!bar) return;
      const msg = note || (!bar.owner ? tr('未确认会话','Thread unverified') : saved ? tr('已暂存','Saved') : tr('从空白开始','Start empty'));
      const text = tr('草稿 · 本窗明文 · ','Draft · Plain text · ') + msg;
      if (bar.label.textContent !== text) bar.label.textContent = text;
      bar.restore.disabled = !saved || !!pending;
      bar.clear.disabled = !saved && !pending;
    }
    function plain(ed) {
      let out = '', nodes = 0;
      // ProseMirror plain paragraphs and soft breaks only. Reject embeds,
      // mentions, rich spans and unfamiliar structures rather than serializing HTML.
      for (const child of ed.childNodes) {
        const block = child.nodeName === 'P' || child.nodeName === 'DIV';
        if (block && child.previousSibling) out += '\n';
        if (child.nodeType === 1 && child.hasAttribute('contenteditable')) return null;
        for (const n of block ? child.childNodes : [child]) {
          if (++nodes > 4096) return null;
          if (n.nodeType === 3) out += n.data;
          else if (n.nodeName === 'BR') {
            if (n.previousSibling && !n.classList.contains('ProseMirror-trailingBreak') || n.nextSibling) out += '\n';
          } else return null;
          if (out.length > maxText) return null;
        }
      }
      return out.length <= maxText ? out : null;
    }
    function beginEdit(e) {
      editing = null;
      if (!state.drafts || !e.isTrusted || restoring || !bar?.owner || e.target !== bar.ed ||
          e.target !== document.activeElement || selected() !== bar.owner || current() !== bar.ed || covered()) return;
      const before = plain(bar.ed), expected = pending?.text ?? saved?.text ?? '';
      if (before !== expected) {
        note = saved ? tr('保留原草稿','Prior draft kept') : tr('仅从空白开始','Start empty'); paintDraft(); return;
      }
      editing = {ed:bar.ed, owner:bar.owner};
    }
    function finishEdit(ed) {
      if (!editing || composing || ed !== editing.ed || !state.drafts) return;
      const {owner} = editing; editing = null;
      if (document.activeElement !== ed || current() !== ed || selected() !== owner || bar?.owner !== owner || covered()) return;
      const text = plain(ed);
      if (text == null) { note = tr('非纯文本或过长','Rich text or too long'); paintDraft(); return; }
      pending = {id:owner, text, at:Date.now(), expected:saved};
      note = tr('暂存中','Saving'); paintDraft();
      clearTimeout(timer); timer = setTimeout(flush, 260);
    }
    function cancelEdit() { clearTimeout(timer); pending = editing = null; }
    function flush() {
      if (!pending) return;
      const {id,text,at,expected} = pending; cancelEdit();
      try {
        const items = read();
        if (!matches(expected,items.find(v=>v.id === id))) { note = tr('草稿已变更','Draft changed'); return syncDraft(); }
        const others = items.filter(v=>v.id !== id);
        if (text && Date.now() - at < ttl) others.unshift({id,text,at});
        write(others.slice(0,12)); note = ''; syncDraft();
      } catch { unavailable(); }
    }
    function recover(ed,owner,strip) {
      const ok = () => owner && owner === selected() && bar?.root === strip && strip.isConnected && state.drafts &&
        !pending && !busy() && !covered() && current() === ed && plain(ed) === '';
      if (!saved || !ok()) { note = tr('仅恢复到空输入框','Empty composer only'); paintDraft(); return; }
      try {
        if (!matches(saved,read().find(v=>v.id === owner))) return syncDraft(true);
        const draft = saved;
        ed.focus({preventScroll:true});
        const sel = G.getSelection();
        if (!ok() || document.activeElement !== ed || !sel?.isCollapsed || !ed.contains(sel.anchorNode) || draft !== saved) return;
        // Use Chromium's native text-only edit, never replace DOM or synthesize keys/submission.
        restoring = true;
        const inserted = document.execCommand('insertText',false,draft.text);
        note = inserted && plain(ed) === draft.text ? tr('已恢复，请核对','Restored · review') : tr('请核对，草稿保留','Check input · kept');
        paintDraft();
      } catch { unavailable(); } finally { restoring = false; }
    }
    listen(document,'beforeinput',e => { if (!composing && !e.isComposing) beginEdit(e); });
    listen(document,'input',e => { if (e.isTrusted && !e.isComposing) finishEdit(e.target); });
    listen(G,'pagehide',flush);
