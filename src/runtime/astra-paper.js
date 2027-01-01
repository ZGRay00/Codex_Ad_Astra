// Lexical reading fragment of astra-flow.js. Capture only on explicit request.
    let paperSession;
    const paperTags = new Set(('article section div p span h1 h2 h3 h4 h5 h6 strong b em i del s kbd sub sup mark small ' +
      'a br hr blockquote pre code ul ol li dl dt dd table caption thead tbody tfoot tr th td figure figcaption').split(' '));
    const paperSkip = '[hidden],[inert],[aria-hidden="true" i],[data-cx-prism-ignore],[data-cx-prism-flow-ui],'+
      '[contenteditable]:not([contenteditable="false"]),[aria-haspopup],[aria-modal="true"],button,input,select,textarea,summary,nav,dialog,'+
      '[role]:not(:is([role="document"],[role="article"],[role="heading"],[role="list"],[role="listitem"],[role="presentation"],'+
      '[role="none"],[role="table"],[role="rowgroup"],[role="row"],[role="cell"],[role="columnheader"],[role="rowheader"],'+
      '[role="region"],[role="group"],[role="tabpanel"],[role="log"],[role="main"])), ' +
      '[data-mcp-app],[data-mcp-app-root],[data-cx-prism-composer],[data-diff-editor],[data-code-editor],[data-command-output],'+
      '[data-terminal-output],[data-tool-call],[data-tool-output],[data-reasoning],[data-testid="tool-call"],[data-testid="tool-output"],'+
      '[data-file-link],[data-local-path],[data-toolbar],[data-radix-menu-content],[data-copy-button],'+
      '[data-tool-call-card],[data-code-block-controls],[data-testid="code-block-header"],.line-numbers-rows,.hljs-ln-numbers,'+
      '.ProseMirror,.monaco-editor,.monaco-diff-editor,.CodeMirror,.cm-editor,.ace_editor,.xterm,.sr-only,.katex,.mermaid';
    function paperHidden(n) {
      const s = getComputedStyle(n);
      return s.display === 'none' || s.visibility !== 'visible' || s.contentVisibility === 'hidden' || s.opacity === '0';
    }
    function paperRoot(n) {
      if (!(n instanceof HTMLElement) || !n.isConnected || n.getRootNode() !== document || !paperTags.has(n.localName) ||
          n.closest(paperSkip) || n.closest('[data-conversation-role]:not([data-conversation-role="assistant"],[data-conversation-role="user"])')) return false;
      // The main timeline may itself be the outer MCP scroll host. No inner app qualifies.
      const host = n.closest('[data-mcp-app-scroll-host]');
      if (host && (!host.matches('main [data-app-action-timeline-scroll][data-pip-anchor-host="codex-main-thread"]') ||
          host.parentElement.closest('[data-mcp-app-scroll-host]') || host === n)) return false;
      for (let p=n; p; p=p.parentElement) if (paperHidden(p)) return false;
      return true;
    }
    // No host nodes, URLs, attributes, datasets or listeners cross into the reader.
    // Limits fail the entire capture; a partial document must never look complete.
    function paperCapture(target, selectionText) {
      let count = 0, size = 0;
      const article = element('article','paper-article');
      if (selectionText !== '') {
        if (selectionText.length > 250000) throw new RangeError();
        article.append(element('p','paper-selection',selectionText));
        return {article,blocks:[{kind:'text',text:selectionText,md:paperEscape(selectionText)}]};
      }
      function add(node, parent, depth) {
        if (++count > 24000 || depth > 64) throw new RangeError();
        if (node.nodeType === 3) {
          if ((size += node.length) > 250000) throw new RangeError();
          parent.append(node.data); return;
        }
        if (!(node instanceof HTMLElement) || !paperTags.has(node.localName) || node.shadowRoot ||
            (node !== target && node.matches('[data-mcp-app-scroll-host],[data-conversation-role],'+paperSkip)) || paperHidden(node)) return;
        const tag = node.localName, out = tag === 'a' ? element('span','paper-link') : element(tag);
        if (tag === 'ol' && node.hasAttribute('start')) out.start = node.start;
        if (tag === 'li' && node.hasAttribute('value')) out.value = node.value;
        if (tag === 'code') {
          const lang = /(?:^|\s)(?:language|lang)-([a-z0-9_+#.-]{1,32})(?:\s|$)/i.exec(node.className);
          if (lang) out.dataset.language = lang[1];
        }
        for (const child of node.childNodes) add(child,out,depth+1);
        if (tag === 'table') {
          const wrap = element('div','paper-table'); wrap.tabIndex = 0; wrap.append(out); parent.append(wrap);
        } else parent.append(out);
      }
      add(target,article,0);
      return {article,blocks:paperBlocks(article)};
    }
    // Text stays literal in downstream Markdown readers too. Link labels survive,
    // but neither their destinations nor hidden image descriptions are exported.
    function paperEscape(text) {
      return text.replace(/([\\`*_\[\]<>~|])/g,'\\$1').replace(/^( {0,3})([#>+\-]|\d+[.)])(?=\s)/gm,
        (_,space,marker) => space+marker.slice(0,-1)+'\\'+marker.slice(-1));
    }
    function paperTicks(text,min) {
      let n = min;
      for (const m of text.matchAll(/`+/g)) n = Math.max(n,m[0].length+1);
      return '`'.repeat(n);
    }
    function paperBlocks(parent) {
      const blocks = [];
      function push(kind,text,md,heading) {
        if (text.length > 500000 || md.length > 1000000) throw new RangeError();
        if (text.trim() || kind === 'rule') blocks.push({kind,text,md,heading});
      }
      function raw(n) {
        if (n.nodeType === 3) return n.data;
        return n.localName === 'br' ? '\n' : Array.from(n.childNodes,raw).join('');
      }
      function inline(n,format) {
        if (n.nodeType === 3) {
          const text = n.data.replace(/[\t\r\n ]+/g,' ');
          return format ? paperEscape(text) : text;
        }
        const tag = n.localName;
        if (tag === 'br') return format ? '  \n' : '\n';
        if (tag === 'code' || tag === 'kbd') {
          const text = raw(n);
          if (!format || !text) return text;
          const ticks = paperTicks(text,1), pad = /^`|`$|^ .* $/.test(text) ? ' ' : '';
          return ticks+pad+text+pad+ticks;
        }
        const text = Array.from(n.childNodes,c => inline(c,format)).join('');
        const wrap = format && ({strong:'**',b:'**',em:'*',i:'*',del:'~~',s:'~~'})[tag];
        return wrap && text.trim() ? wrap+text+wrap : text;
      }
      function list(n) {
        let index = n.start;
        const items = [];
        for (const li of n.children) if (li.localName === 'li') {
          if (li.hasAttribute('value')) index = li.value;
          const prefix = n.localName === 'ol' ? (index++)+'. ' : '- ';
          const sub = paperBlocks(li);
          if (!sub.length) continue;
          const join = key => prefix+sub.map(b=>b[key]).join('\n').replace(/\n/g,'\n'+' '.repeat(prefix.length));
          items.push({text:join('text'),md:join('md')});
        }
        push('list',items.map(i=>i.text).join('\n'),items.map(i=>i.md).join('\n'));
      }
      function table(n) {
        if (n.caption) push('text',inline(n.caption,false).trim(),inline(n.caption,true).trim());
        const rows = [...n.rows].filter(r=>r.cells.length);
        if (!rows.length) return;
        const width = Math.max(...rows.map(r=>r.cells.length));
        if (width*rows.length > 24000) throw new RangeError();
        const row = (r,format) => Array.from(r.cells,c=>{
          const cell = inline(c,format).trim().replace(/\n/g,' ');
          return format ? cell.replace(/(?<!\\)\|/g,'\\|') : cell;
        });
        const line = a => '| '+a.join(' | ')+' |';
        const md = rows.map(r=>{ const cells=row(r,true); while (cells.length<width) cells.push(''); return line(cells); });
        if (!rows[0].querySelector('th')) md.unshift(line(Array(width).fill('')));
        md.splice(1,0,line(Array(width).fill('---')));
        push('table',rows.map(r=>row(r,false).join('  │  ')).join('\n'),md.join('\n'));
      }
      let text = '', md = '';
      function flush() { push('text',text.trim(),md.trim()); text = md = ''; }
      for (const n of parent.childNodes) {
        const tag = n.localName;
        if (!tag || !/^(article|section|figure|figcaption|div|dl|dt|dd|p|h[1-6]|blockquote|pre|ol|ul|table|hr)$/.test(tag)) {
          text += inline(n,false); md += inline(n,true); continue;
        }
        flush();
        if (tag === 'hr') push('rule','―','---');
        else if (tag === 'pre') {
          const code = raw(n), fence = paperTicks(code,3), lang = n.querySelector('code')?.dataset.language || '';
          push('code',code,fence+lang+'\n'+code+(code.endsWith('\n')?'':'\n')+fence);
        } else if (tag === 'ol' || tag === 'ul') list(n);
        else if (tag === 'table') table(n);
        else if (/^h[1-6]$/.test(tag)) push('heading',inline(n,false).trim(),'#'.repeat(+tag[1])+' '+inline(n,true).trim(),n);
        else if (tag === 'blockquote') {
          const sub = paperBlocks(n);
          push('quote',sub.map(b=>b.text).join('\n'),sub.map(b=>b.md).join('\n\n').replace(/^/gm,'> '));
        } else for (const b of paperBlocks(n)) blocks.push(b);
      }
      flush(); return blocks;
    }
    function paperMarkdown(target) {
      if (!paperRoot(target)) return '';
      try { return paperCapture(target,'').blocks.map(b=>b.md).join('\n\n'); }
      catch { return ''; }
    }

    // Text-only local typesetting. Paginate measured lines, not cropped screenshots.
    // Keep just one bounded bitmap regardless of the number of pages.
    function paperPages(canvas, blocks) {
      const pen = canvas.getContext('2d');
      if (!pen) throw new Error();
      const sans = 'system-ui, "Microsoft YaHei UI", sans-serif', mono = 'Consolas, "Microsoft YaHei UI", monospace';
      const styles = {text:['400 32px '+sans,54],heading:['700 42px '+sans,66],code:['400 28px '+mono,46],
        table:['400 28px '+mono,48],quote:['450 31px '+sans,52],rule:['400 30px '+sans,24]};
      const pages = [[]], segments = new Intl.Segmenter(undefined,{granularity:'grapheme'});
      let y = 136;
      for (const block of blocks) {
        const kind = styles[block.kind] ? block.kind : 'text', [font,lineHeight] = styles[kind];
        const inset = ['code','quote','table'].includes(kind) ? 22 : 0, width = 944-inset*2;
        pen.font = font;
        function line(text) {
          if (y+lineHeight > 3100) {
            if (pages.length >= 120) throw new RangeError();
            pages.push([]); y = 136;
          }
          pages.at(-1).push({text,kind,y,font,lineHeight,inset}); y += lineHeight;
        }
        for (const row of block.text.replace(/\r\n?/g,'\n').replace(/\t/g,'    ').split('\n')) {
          if (!row) { line(''); continue; }
          const graphemes = segments.segment(row);
          for (let start=0; start<row.length;) {
            let lo = start, hi = Math.min(start+160,row.length);
            while (lo<hi) {
              const mid = Math.ceil((lo+hi)/2);
              if (pen.measureText(row.slice(start,mid)).width <= width) lo = mid; else hi = mid-1;
            }
            let end = lo;
            if (lo<row.length) {
              const g = graphemes.containing(lo);
              end = g.index > start ? g.index : start+g.segment.length;
              // Prefer a nearby word boundary without splitting a grapheme.
              const tail = row.slice(start,end), space = tail.lastIndexOf(' ');
              if (kind !== 'code' && space > tail.length*.62) {
                const boundary = graphemes.containing(start+space);
                end = boundary.index+boundary.segment.length;
              }
            }
            line(row.slice(start,end)); start = end;
          }
        }
        y += 24;
      }
      const css = getComputedStyle(root), color = key => css.getPropertyValue('--ax-'+key).trim();
      function paint(index) {
        const lines = pages[index], last = lines.at(-1);
        canvas.width = 1080; canvas.height = last.y+last.lineHeight+118;
        const rect = (key,x,y,w,h) => { pen.fillStyle = color(key); pen.fillRect(x,y,w,h); };
        const label = (key,font,text,x,y) => { pen.fillStyle = color(key); pen.font = font; pen.fillText(text,x,y); };
        pen.textBaseline = 'middle';
        rect('pop',0,0,1080,canvas.height);
        ['accent','ochre','teal'].forEach((c,i)=>rect(c,68+i*21,53,19,18));
        label('ink2','700 25px '+mono,'ASTRA   /   PAPER',151,62);
        rect('line',68,102,944,2);
        for (const l of lines) {
          const {kind,y,lineHeight:h} = l;
          if (kind === 'rule') { rect('line',68,y+h/2,944,2); continue; }
          if (l.inset) rect('codeBg',68,y,944,h);
          if (kind === 'quote') rect('ochre',68,y,5,h);
          label(kind === 'heading' ? 'accentStrong' : 'ink',l.font,l.text,68+l.inset,y+h/2);
        }
        rect('line',68,canvas.height-80,944,2);
        pen.textAlign = 'right'; label('ink2','600 24px '+mono,`${index+1}  /  ${pages.length}`,1012,canvas.height-42);
      }
      return {count:pages.length,paint};
    }

    function closePaper() {
      const current = paperSession;
      if (!current) return;
      paperSession = null; current.dispose();
      if (current.dialog.open) current.dialog.close();
      current.dialog.remove();
    }
    ctl.signal.addEventListener('abort',closePaper,{once:true});
    function openPaper(target, mode, selectionText = '') {
      if (!state.reading || destroyed || !['read','markdown','share'].includes(mode) ||
          typeof selectionText !== 'string' || !paperRoot(target)) return false;
      closePaper();
      const selectedOnly = selectionText !== '';
      let snapshot, error = '';
      try {
        snapshot = paperCapture(target,selectionText);
        if (!snapshot.blocks.some(b=>b.text.trim() && b.kind!=='rule'))
          error = tr('没有可用的静态正文。请尝试选取一段文字。','No static text available. Try selecting a passage.');
      } catch { error = tr('内容过长或结构过深，请分段选择。','Document too large or deeply nested. Select a shorter passage.'); }
      const el = (tag,name,text) => element(tag,'paper-'+name,text);
      const action = (key,zh,en,fn) => button('paper-'+key,tr(zh,en),fn);
      const dialog = mark(element('dialog','paper')), head = el('div','head'), tools = el('div','tools');
      // A preview may identify itself by a basename. Never infer a path from its surroundings.
      const filename = selectedOnly ? '' : target.getAttribute('data-file-name') || '';
      const title = selectedOnly ? tr('所选文字','Selection') : target.closest('[data-conversation-role="assistant"]') ?
        tr('当前回答','Current answer') : target.closest('[data-conversation-role="user"]') ? tr('当前提问','Current question') : /^[^\\/\x00-\x1f\u202a-\u202e\u2066-\u2069]{1,120}\.md$/i.test(filename) ? filename : tr('文档预览','Document preview');
      dialog.setAttribute('aria-label',tr('独立阅读器','Reader')+' · '+title);
      const titleBox = el('div','title'); titleBox.append(el('span','brand','ASTRA / PAPER'),el('strong','name',title));
      const full = action('full','全屏','Full screen',()=>{
        const on = dialog.toggleAttribute('data-full');
        full.setAttribute('aria-pressed',String(on)); full.textContent = on ? tr('退出全屏','Exit full screen') : tr('全屏','Full screen');
      });
      full.setAttribute('aria-pressed','false');
      const quit = action('close','关闭','Close',closePaper); quit.autofocus = true;
      head.append(titleBox,full,quit);
      const body = el('div','body'), scroll = el('div','scroll'), foot = el('div','foot'), status = el('div','status');
      status.setAttribute('role','status'); scroll.tabIndex=0;
      const canvas = el('canvas','canvas'), links = new Map();
      let trackFrame = 0;
      function releaseLink(url) { clearTimeout(links.get(url)); links.delete(url); G.URL.revokeObjectURL(url); }
      const session = paperSession = {dialog, dispose(){
        cancelAnimationFrame(trackFrame); canvas.width = canvas.height = 0;
        for (const url of links.keys()) releaseLink(url);
      }};
      function alive() { return paperSession === session && dialog.open && dialog.isConnected; }
      dialog.addEventListener('close',()=>{ if (paperSession === session) closePaper(); });
      function show() {
        document.body.append(dialog);
        try { dialog.showModal(); return true; } catch { closePaper(); return false; }
      }
      dialog.append(head,tools,body,foot); body.append(scroll); foot.append(status);
      if (error) {
        scroll.append(el('p','error',error)); tools.hidden = foot.hidden = true;
        return show();
      }
      const {article,blocks} = snapshot, source = el('pre','source'), outline = el('nav','outline');
      const markdown = blocks.map(b=>b.md).join('\n\n'), headings = [];
      const plain = blocks.map(b=>b.text).join('\n\n');
      const toc = action('toc','目录','Contents',()=>setOutline(outline.hidden));
      const back = action('back','返回读点','Go back',()=>{ restore(returnPoint); returnPoint = null; back.hidden = true; });
      const width = action('width','全宽','Full width',()=>{
        const pos = position(), wide = dialog.toggleAttribute('data-wide');
        width.setAttribute('aria-pressed',String(wide)); width.textContent = wide ? tr('舒适宽度','Comfort width') : tr('全宽','Full width');
        restore(pos);
      });
      width.setAttribute('aria-pressed','false');
      const read = action('read','预览','Preview',()=>switchView('read'));
      const md = action('markdown','整理版源码','Rebuilt Markdown',()=>switchView('markdown'));
      const share = action('share','分享长图','Share PNG',()=>switchView('share'));
      const views = {read,markdown:md,share};
      tools.append(read,md,share,toc,back,width);
      const narrow = () => dialog.clientWidth<720;
      const label = tr('目录','Contents'); outline.setAttribute('aria-label',label);
      outline.append(el('strong','outline-title',label));
      let view, returnPoint, readerPoint, active = -1, outlineWanted;
      function setOutline(open) {
        outlineWanted = open;
        outline.hidden = !open || !headings.length || view === 'share';
        toc.setAttribute('aria-expanded',String(!outline.hidden));
        if (!outline.hidden && narrow()) headings[Math.max(0,active)].link.focus({preventScroll:true});
      }
      dialog.addEventListener('cancel',e=>{
        if (!outline.hidden && narrow()) { e.preventDefault(); setOutline(false); toc.focus(); }
        else { e.preventDefault(); closePaper(); }
      });
      const top = n => n.getBoundingClientRect().top-scroll.getBoundingClientRect().top;
      function position() {
        let low=0, high=headings.length;
        while (low<high) {
          const mid = (low+high)>>1;
          if (top(headings[mid][view]) <= 30) low = mid+1; else high = mid;
        }
        const index = low-1;
        return {index,view,y:scroll.scrollTop,delta:index<0 ? 0 : top(headings[index][view])};
      }
      function track() {
        trackFrame = 0;
        if (!alive() || view === 'share') return;
        const {index} = position();
        if (active === index) return;
        headings[active]?.link.removeAttribute('aria-current'); active = index;
        headings[active]?.link.setAttribute('aria-current','location');
      }
      function restore(pos) {
        if (!pos || pos.index<0) scroll.scrollTop = pos?.y || 0;
        else scroll.scrollTop += top(headings[pos.index][view])-(view===pos.view ? pos.delta : 22);
        track();
      }
      scroll.addEventListener('scroll',()=>{ if (!trackFrame) trackFrame = requestAnimationFrame(track); },{passive:true});
      for (const [i,b] of blocks.entries()) {
        if (i) source.append('\n\n');
        if (!b.heading) { source.append(b.md); continue; }
        const anchor = el('span','anchor',b.md), level = +b.heading.localName[1];
        source.append(anchor);
        const link = button('paper-section',b.text.slice(0,160),()=>{
          returnPoint = position(); back.hidden = false;
          if (narrow()) setOutline(false);
          scroll.scrollTop += top(view==='read' ? b.heading : anchor)-22;
          scroll.focus({preventScroll:true}); track();
        });
        link.style.setProperty('--ax-depth',level-1); outline.append(link);
        headings.push({read:b.heading,markdown:anchor,link});
      }
      body.prepend(outline); outline.hidden = true;
      const card = el('div','card'), pager = el('div','pager'), page = el('span','page');
      const prev = action('prev','上一页','Previous',()=>paint(index-1));
      const next = action('next','下一页','Next',()=>paint(index+1));
      page.setAttribute('aria-live','polite'); pager.append(prev,page,next);
      const edit = action('edit','删改文字','Edit text',()=>{
        draft.value = shareText; editingText = true; renderShare(); draft.focus();
      });
      const draft = el('textarea','draft'); draft.spellcheck=false; draft.autocomplete='off'; draft.maxLength=250000;
      draft.setAttribute('aria-label',tr('仅修改分享副本','Edit the share copy only'));
      const redact = action('redact','遮盖选区','Redact selection',()=>{
        const a = draft.selectionStart, b = draft.selectionEnd;
        if (a===b) { status.textContent = tr('请先选中文字。','Select some text first.'); draft.focus(); return; }
        draft.setRangeText('████',a,b,'end'); draft.focus();
      });
      const apply = action('apply','应用并预览','Apply & preview',()=>{
        if (!draft.value.trim()) { status.textContent = tr('分享文字不能为空。','Share text cannot be empty.'); return; }
        shareText = draft.value; pages = null; index = 0; editingText = false; renderShare();
      });
      const cancel = action('cancel','取消','Cancel',()=>{ editingText = false; renderShare(); });
      const shareTools = el('div','share-tools'); shareTools.append(pager,edit,redact,cancel,apply);
      tools.append(shareTools); card.append(canvas); scroll.append(article,source,card);
      const fallback = tr('无法生成长图。请缩短文字或改用复制。','Cannot render PNG. Shorten the text or copy it instead.');
      let shareText = plain, pages, index = 0, editingText = false, saving = false;
      function paint(i) {
        if (!pages || i<0 || i>=pages.count) return;
        pages.paint(i); index = i; scroll.scrollTop = 0;
        page.textContent = `${i+1} / ${pages.count}`;
        canvas.setAttribute('aria-label',tr('分享长图，第 ','Share preview, page ')+page.textContent);
        prev.disabled = i===0; next.disabled = i===pages.count-1;
      }
      function renderShare() {
        status.textContent = editingText ? tr('仅修改分享副本，应用后按纯文本重新排版。','Only the share copy changes. Edits use plain text layout.') :
          tr('本地排版 · 仅文字。下载前请核对路径和敏感信息。','Local text only. Check for paths and sensitive details before downloading.');
        card.hidden = editingText; draft.hidden = !editingText;
        save.hidden = copy.hidden = pager.hidden = edit.hidden = editingText;
        redact.hidden = cancel.hidden = apply.hidden = !editingText;
        for (const b of Object.values(views)) b.disabled = editingText;
        if (editingText) { scroll.append(draft); return; }
        draft.remove(); draft.value = '';
        try {
          if (!pages) pages = paperPages(canvas,shareText===plain ? blocks : [{kind:'text',text:shareText}]);
          paint(index); save.disabled = saving;
        } catch {
          pages = null; card.hidden = pager.hidden = true; save.disabled = true; status.textContent = fallback;
        }
      }
      function download(blob,name) {
        const link = element('a'), url = G.URL.createObjectURL(blob);
        links.set(url,setTimeout(()=>releaseLink(url),30000));
        link.href = url; link.download = name; link.click();
        status.textContent = tr('已请求下载。若无响应，可能被宿主拦截。','Download requested. Your host may block it.');
      }
      const copy = action('copy','','',async()=>{
        if (!alive()) return;
        const from = view, text = from==='share' ? shareText : markdown;
        try {
          await navigator.clipboard.writeText(text);
          if (alive() && from===view) status.textContent = tr('已复制。','Copied.');
        } catch {
          if (alive() && from===view) status.textContent = tr('复制受限，请在文字视图中手动选择并复制。','Clipboard unavailable. Select and copy from the text view.');
        }
      });
      const save = action('save','','',()=>{
        if (!alive() || saving) return;
        try {
          if (view!=='share') return download(new Blob([markdown],{type:'text/markdown;charset=utf-8'}),'astra-paper.md');
          if (!pages || editingText) return;
          const requested = pages, number = index;
          saving = save.disabled = true;
          canvas.toBlob(blob=>{
            if (!alive()) return;
            saving = false; save.disabled = view==='share' && !pages;
            if (view!=='share' || requested!==pages || editingText) return;
            try {
              if (!blob) throw new Error();
              download(blob,'astra-paper-'+String(number+1).padStart(2,'0')+'.png');
            } catch { status.textContent = fallback; }
          },'image/png');
        } catch {
          saving = save.disabled = false;
          status.textContent = tr('导出失败，请改用复制。','Export failed. Try copying instead.');
        }
      });
      foot.append(copy,save);
      function switchView(to) {
        if (to===view || editingText) return;
        if (view && view!=='share') readerPoint = position();
        view = dialog.dataset.view = to;
        for (const [name,b] of Object.entries(views)) b.setAttribute('aria-pressed',String(to===name));
        const sharing = to==='share';
        article.hidden = to!=='read'; source.hidden = to!=='markdown'; shareTools.hidden = !sharing;
        card.hidden = draft.hidden = true;
        toc.hidden = sharing || !headings.length; back.hidden = sharing || !returnPoint; width.hidden = sharing;
        setOutline(outlineWanted ?? !narrow());
        copy.textContent = sharing ? tr('复制文字','Copy text') : tr('复制整理版','Copy Markdown');
        save.textContent = sharing ? tr('下载本页 PNG','Download page PNG') : tr('导出 .md','Export .md');
        save.disabled = saving;
        if (sharing) return renderShare();
        status.textContent = selectedOnly ? tr('仅所选文字 · 按纯文本整理，非原始源码。','Selection only · Formatted from plain text, not original source.') :
          tr('仅已加载正文 · 整理版非原始源码，不含图片及链接地址。','Loaded text only · Reconstructed Markdown, not original source. Images and link targets omitted.');
        restore(readerPoint);
      }
      if (!show()) return false;
      switchView(mode); return true;
    }
