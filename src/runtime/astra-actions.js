// Reading fragment. Only a live selection and explicit user actions can produce text.
    const readFileRoot = '[data-markdown-file-preview]';
    const quietAttr = 'data-ax-quiet';
    const rowSelector = '[data-app-action-sidebar-thread-id]';
    let floating, toast, toastTimer, selectionJob, returnQuiet, lastTurn, railFrame, railExpiry;
    const codeDownloads = new Map(), decoratedRows = new Set();
    const readOn = (obj,type,fn) => obj.addEventListener(type,fn,{capture:true,signal:ctl.signal});
    const readElement = node => node?.nodeType===1 ? node : node?.parentElement;
    function notifyReading(text) {
      toast?.remove(); clearTimeout(toastTimer);
      toast=mark(element('div','notice',text)); toast.setAttribute('role','status');document.body.append(toast);
      toastTimer=setTimeout(()=>toast?.remove(),2400);
    }
    async function copyReading(text) {
      try {
        if(!text) throw Error();
        await navigator.clipboard.writeText(text);
        if(!destroyed)notifyReading(tr('已复制','Copied'));
      } catch { if(!destroyed)notifyReading(tr('无法复制，请手动选取','Copy unavailable. Select the text manually.')); }
    }
    function toggleWrap(n) {
      if(!state.reading||!inTurn(n)||!fence(n))return;
      const wrap=n.toggleAttribute('data-ax-wrap');
      tools.get(n)?.node.querySelector('.ax-flow-wrap')?.setAttribute('aria-pressed',String(wrap));
    }
    function saveCode(n) {
      if(!state.reading||!inTurn(n)||!fence(n))return;
      const a=element('a'), blob=new Blob([n.querySelector('code').textContent],{type:'text/plain;charset=utf-8'});
      const url=URL.createObjectURL(blob); a.href=url; a.download='snippet.txt';a.click();
      codeDownloads.set(url,setTimeout(()=>{URL.revokeObjectURL(url);codeDownloads.delete(url);},30000));
    }
    function setQuiet(on){
      returnQuiet?.remove();returnQuiet=null;root.toggleAttribute(quietAttr,on);
      if(!on)return;
      returnQuiet=mark(button('resume',tr('退出专注','Exit focus'),()=>setQuiet(false)));
      document.body.append(returnQuiet);
    }
    function closeFloating(restore=false){
      const old=floating;floating=null;old?.panel.remove();
      if(restore && old?.focus?.isConnected)old.focus.focus({preventScroll:true});
    }
    function dismissReading(reset=false){
      clearTimeout(selectionJob);closeFloating();closePaper();clearTimeout(toastTimer);toast?.remove();
      if(!reset)return;
      setQuiet(false);cancelAnimationFrame(railFrame);railFrame=0;clearTimeout(railExpiry);
      for(const entry of decoratedRows)entry.remove();decoratedRows.clear();lastTurn=null;
      for(const [url,t] of codeDownloads){clearTimeout(t);URL.revokeObjectURL(url);}codeDownloads.clear();
      for(const n of document.querySelectorAll('pre[data-ax-wrap]'))n.removeAttribute('data-ax-wrap');
    }
    function checkReading(routed){
      if(floating&&!validRead(floating.context))closeFloating();
      if(routed)updateRail();
    }
    // Host-provided status wins. No guessing from message contents or row colour.
    function updateRail(tel){
      if(tel)lastTurn=tel.threadId===id?tel.turnState:null;
      if(railFrame||!state.reading)return;
      railFrame=requestAnimationFrame(()=>{
        railFrame=0;clearTimeout(railExpiry);
        const active=selected(), turnInfo=lastTurn;
        const live=turnInfo?.status==='inProgress'&&turnInfo.live&&turnInfo.confirmed&&turnInfo.freshUntilMs>Date.now();
        if(live)railExpiry=setTimeout(()=>updateRail(),Math.max(1,turnInfo.freshUntilMs-Date.now()+1));
        const seen=new Set();
        for(const row of document.querySelectorAll(rowSelector)){
          if(row.closest(turn+','+excluded)||row.parentElement.closest(rowSelector))continue;
          const status=row.getAttribute('data-thread-status');
          const pending=status==='waitingForApproval'||row.querySelector('[aria-label="Waiting for approval"],[aria-label="等待批准"],[aria-label="Awaiting approval"],[aria-label="待审批"]');
          const unread=row.matches('[data-unread="true"]')||row.querySelector('[data-unread="true"],[aria-label="Unread updates"],[aria-label="未读更新"],[aria-label="有未读更新"]');
          const here=active&&row.matches('[data-app-action-sidebar-thread-active=true],[data-app-action-sidebar-thread-selected=true],[aria-current=page]');
          const running=['running','inProgress'].includes(status)||row.matches('[aria-busy=true]')||here&&live;
          const done=status==='completed'||here&&turnInfo?.status==='completed';
          const flag=pending?['waiting','!',tr('等待确认','Waiting for approval')]:unread?['unread','●',tr('未读','Unread')]:running?['running','▶',tr('运行中','Running')]:done?['done','✓',tr('已完成','Complete')]:null;
          if(!flag)continue;
          let badge=row.querySelector(':scope > .ax-flow-rail');
          if(!badge){badge=mark(element('span','rail'));row.append(badge);}
          if(badge.dataset.state!==flag[0]||badge.title!==flag[2]){
            badge.dataset.state=flag[0];badge.textContent=flag[1];badge.title=flag[2];badge.setAttribute('aria-label',flag[2]);badge.setAttribute('role','img');
          }
          seen.add(badge);
        }
        for(const n of decoratedRows)if(!seen.has(n))n.remove();decoratedRows.clear();for(const n of seen)decoratedRows.add(n);
      });
    }
    const railWatch=new MutationObserver(records=>{
      if(!state.reading)return;
      for(const r of records){
        if(r.target.closest('[data-cx-prism-ignore],'+turn+','+embedded))continue;
        if(r.target.closest(rowSelector)||[...r.addedNodes,...r.removedNodes].some(n=>n.nodeType===1&&(n.matches(rowSelector)||n.querySelector(rowSelector))))return updateRail();
      }
    });
    railWatch.observe(root,{subtree:true,childList:true,attributes:true,attributeFilter:['aria-label','aria-busy','data-thread-status','data-unread']});
    ctl.signal.addEventListener('abort',()=>railWatch.disconnect(),{once:true});

    function readOwner(n){
      if(!n?.closest||n.closest(readUnsafe+',input,textarea,select,[data-terminal],iframe,video,audio,canvas'))return null;
      const file=n.closest(readFileRoot);
      if(file && !file.closest(turn) && n.closest(embedded)===file.closest(embedded) && paperRoot(file) && visible(n,true))return file;
      if(!inTurn(n)||n.closest('[data-tool-call],[data-tool-call-card],[data-tool-output],[data-reasoning],[data-code-block-controls],.katex,.mermaid'))return null;
      const msg=n.closest(turn);
      if(msg.parentElement.closest('[data-conversation-role]'))return null;
      const body=n.closest('.markdown,.prose,[class*="MarkdownRoot-"],[data-message-content],[data-testid="user-message"]');
      return body&&msg.contains(body)?body:n.tagName==='IMG'?msg:null;
    }
    function readContext(n){
      const owner=readOwner(n);if(!owner)return null;
      const s=G.getSelection(), file=owner.matches(readFileRoot);
      let text='',range;
      if(s&&!s.isCollapsed){
        if(s.rangeCount!==1||readOwner(readElement(s.anchorNode))!==owner||readOwner(readElement(s.focusNode))!==owner)return null;
        range=s.getRangeAt(0).cloneRange();
        const ancestor=readElement(range.commonAncestorContainer);
        for(const bad of ancestor.querySelectorAll(readUnsafe+','+embedded+',input,textarea,[data-conversation-role]'))if(range.intersectsNode(bad))return null;
        text=s.toString();if(!text.trim())return null;
      }
      return {owner,n,file,text,range,thread:id,url:location.href,turnKey:owner.closest('[data-turn-key]')?.dataset.turnKey,routeId:select?.()};
    }
    function validRead(c){
      if(!state.reading||destroyed||composing||!c||id!==c.thread||location.href!==c.url||c.routeId!==select?.()||readOwner(c.n)!==c.owner||c.owner.closest('[data-turn-key]')?.dataset.turnKey!==c.turnKey)return false;
      if(!c.range)return true;
      const s=G.getSelection();return s?.rangeCount===1&&!s.isCollapsed&&s.toString()===c.text&&s.getRangeAt(0).compareBoundaryPoints(Range.START_TO_START,c.range)===0&&s.getRangeAt(0).compareBoundaryPoints(Range.END_TO_END,c.range)===0;
    }
    function selectionButton(side){
      const match=side?/^(?:在侧边聊天中提问|Ask in side chat)$/i:/^(?:添加到聊天|Add to chat)$/i;
      const options=[...document.querySelectorAll('[data-selection-popup="actions"] button:not(:disabled)')].filter(n=>{
        const label=n.getAttribute('aria-label')||Array.from(n.childNodes).filter(x=>!x.matches?.('[aria-hidden=true],kbd,svg')).map(x=>x.textContent).join('');
        return match.test(label.trim())&&!n.closest(turn+','+embedded+',[data-cx-prism-ignore],[aria-disabled=true],[inert],[hidden],[aria-hidden=true]')&&visible(n,true);
      });
      return options.length===1?options[0]:null;
    }
    function quoteReading(c,side,native,copyOnly=false){
      const quoted=c.text.split(/\r?\n/).map(x=>'> '+x).join('\n')+'\n\n';
      if(copyOnly)return copyReading(quoted);
      if(native){
        if(native!==selectionButton(side))return notifyReading(tr('选区操作已变化，请重新选择','Selection actions changed. Select again.'));
        native.click();return;
      }
      if(side)return;
      const ed=current(),thread=selected();
      const empty=()=>ed&&thread&&selected()===thread&&current()===ed&&!busy()&&!covered()&&!ed.textContent&&!ed.querySelector('img,[contenteditable=false],[data-node-type],a,video');
      if(!empty())return copyReading(quoted);
      ed.focus({preventScroll:true});
      if(!empty()||document.activeElement!==ed||!c.owner.isConnected||location.href!==c.url)return notifyReading(tr('输入状态已改变，未插入','Composer changed. Nothing inserted.'));
      const s=getSelection();s.collapse(ed,0);
      if(!document.execCommand('insertText',false,quoted))copyReading(quoted);
    }
    function turnReview(c){
      const container=c.owner.closest('[data-turn-key]');
      if(!container||!c.turnKey||!container.closest(timeline))return null;
      const valid=n=>n.closest('[data-turn-key]')===container&&!n.closest('[data-cx-prism-ignore],[data-mcp-app-frame],[contenteditable=true],.markdown,.prose,[hidden],[inert]')&&n.closest(embedded)===c.owner.closest(embedded)&&visible(n,true);
      const files=[...container.querySelectorAll('[data-review-path],[data-app-action-review-file-toggle],[data-diff-root],[data-diff]')].filter(valid);
      if(files.length)return {label:tr('查看本轮变更','Changes in this turn'),run:()=>{
        const target=files[0];target.scrollIntoView({block:'center',behavior:'instant'});
        if(target.matches('button,[role=button]'))target.focus({preventScroll:true});
      }};
      const card=[...container.querySelectorAll('button[aria-label],[role=button][aria-label]')].find(n=>valid(n)&&!n.matches(':disabled,[aria-disabled=true]')&&/^(查看更改|查看变更|View changes)$/.test(n.ariaLabel));
      if(card)return {label:tr('打开会话审阅','Open thread review'),run:()=>card.click()};
      return null;
    }
    function readActions(c){
      const {owner,n,text,file}=c, pre=n.closest('pre'), link=n.closest('a[href]'),table=n.closest('table');
      const list=[];
      const add=(key,icon,label,run)=>list.push({key,icon,label,run});
      if(!text&&n.tagName==='IMG'){
        if(!file&&state.images&&picture(n))add('image','▧',tr('预览与标注','Preview & mark'),()=>openImage(n));
        return list;
      }
      const path=n.closest('[data-file-link],[data-local-path]');
      if(!text&&path&&owner.contains(path)){
        const value=path.getAttribute('data-local-path')?.trim();
        if(value&&!/^(true|false)$|[\r\n]/i.test(value))add('path','⧉',tr('复制文件路径','Copy file path'),()=>copyReading(value));
        if(path.innerText.trim())add('filename','¶',tr('复制文件文字','Copy file label'),()=>copyReading(path.innerText.trim()));
        return list;
      }
      if(n.closest('button,[role=button],summary')&&!link)return [];
      if(text){
        add('copy','⧉',tr('复制选区','Copy selection'),()=>copyReading(text));
        if(!file){
          const ed=current(),native=selectionButton(false),side=selectionButton(true);
          const direct=native||selected()&&ed&&!ed.textContent&&!ed.querySelector('img,[contenteditable=false],[data-node-type],a,video');
          add('quote','↳',direct?tr('引用追问','Quote in chat'):tr('复制为引用','Copy as quote'),()=>quoteReading(c,false,native,!direct));
          if(side)add('side','◫',tr('侧边追问','Ask in side chat'),()=>quoteReading(c,true,side));
        }
      }else if(pre&&!file&&fence(pre)){
        add('code','⧉',tr('复制代码','Copy code'),()=>copyReading(pre.querySelector('code').textContent));
        add('wrap','↵',pre.hasAttribute('data-ax-wrap')?tr('取消换行','Disable wrap'):tr('自动换行','Wrap lines'),()=>toggleWrap(pre));
        add('save','↓',tr('另存代码','Save code'),()=>saveCode(pre));
      }else if(link){
        if(!/^(?:https?:|file:|mailto:)/.test(link.protocol))return [];
        add('url','↗',tr('复制链接地址','Copy link address'),()=>copyReading(link.href));
        add('path','⧉',tr('复制链接文字','Copy link text'),()=>copyReading(link.innerText));
        add('link','¶',tr('复制 Markdown 链接','Copy Markdown link'),()=>copyReading('['+link.innerText.replace(/([\\\[\]])/g,'\\$1')+'](<'+link.href+'>)'));
      }else if(table){
        add('table','▦',tr('复制表格 Markdown','Copy table Markdown'),()=>copyReading(paperMarkdown(table)));
        add('tsv','⇥',tr('复制表格 TSV','Copy table TSV'),()=>copyReading([...table.rows].filter(r=>r.getClientRects().length).map(r=>[...r.cells].map(cell=>cell.innerText.replace(/[\r\n\t]+/g,' ').replace(/^(?=\s*[=+@-])/,"'")).join('\t')).join('\n')));
        add('wide','↔',tr('展开表格','Expand table'),()=>openPaper(table,'read'));
      }else{
        add('copy','⧉',file?tr('复制文档','Copy document'):tr('复制正文','Copy text'),()=>{
          let plain='';
          try { if(paperRoot(owner))plain=paperCapture(owner,'').blocks.map(b=>b.text).join('\n\n'); }
          catch { /* Oversized capture: offer manual selection rather than a partial copy. */ }
          copyReading(plain);
        });
        add('md','¶',tr('复制整理版 Markdown','Copy as Markdown'),()=>copyReading(paperMarkdown(owner)));
      }
      if(!file){
        const review=turnReview(c);
        if(review)add('changes','≡',review.label,()=>turnReview(c)?.run());
      }
      add('read','▤',file?tr('阅读文档','Read document'):tr('阅读整条消息','Read message'),()=>openPaper(owner,'read'));
      add('share','↗',text?tr('分享选区长图','Share selection'):tr('生成分享长图','Share as image'),()=>openPaper(owner,'share',text));
      add('markdown','↓',text?tr('导出选区文本为 .md','Export selection as .md'):tr('导出 Markdown','Export Markdown'),()=>openPaper(owner,'markdown',text));
      add('quiet','◐',root.hasAttribute(quietAttr)?tr('退出专注','Exit focus'):tr('专注阅读','Focus mode'),()=>setQuiet(!root.hasAttribute(quietAttr)));
      return list;
    }
    function showActions(c,point,mini=false,keyboard=false){
      if(!validRead(c))return false;
      let actions=readActions(c);if(!actions.length)return false;
      if(mini)actions=actions.filter(a=>a.key==='quote').concat({key:'more',icon:'…',label:tr('更多','More'),run:()=>showActions(c,point,false,true)});
      closeFloating();
      const panel=mark(element('div',mini?'strip':'menu'));
      panel.setAttribute('role',mini?'toolbar':'menu');panel.setAttribute('aria-label',tr('阅读操作','Reading actions'));
      for(const a of actions){
        const b=button('item',null,()=>{
          const valid=validRead(c);closeFloating();
          if(valid)a.run();else notifyReading(tr('原文已变化，请重新选择','Content changed. Select again.'));
        });
        b.dataset.action=a.key;b.setAttribute('role',mini?'button':'menuitem');
        const icon=element('span',null,a.icon);icon.setAttribute('aria-hidden','true');b.append(icon,a.label);panel.append(b);
      }
      panel.addEventListener('mousedown',e=>e.preventDefault());
      const focus=document.activeElement;
      document.body.append(panel);floating={panel,focus,context:c,mini};
      const r=panel.getBoundingClientRect(),rect=c.range?.getBoundingClientRect();
      let x=point.x,y=point.y;
      if(rect){
        const end=[...c.range.getClientRects()].at(-1)||rect;
        x=end.right-r.width/2;
        if(rect.bottom+8+r.height<=innerHeight)y=rect.bottom+7;
        else if(rect.top>r.height+8)y=rect.top-7-r.height;
        else {x=rect.right+r.width+12<innerWidth?rect.right+6:rect.left-r.width-6;y=end.bottom+6;}
      }
      panel.style.left=Math.max(6,Math.min(innerWidth-r.width-6,x))+'px';
      panel.style.top=Math.max(6,Math.min(innerHeight-r.height-6,y))+'px';
      if(keyboard)panel.firstChild.focus({preventScroll:true});
      return true;
    }
    readOn(document,'contextmenu',e=>{
      if(!state.reading||e.defaultPrevented||e.shiftKey||composing||e.target.closest?.('[data-cx-prism-ignore]'))return;
      clearTimeout(selectionJob);closeFloating();
      const c=readContext(e.target);if(!c||covered(!!c.range))return;
      if(c.range&&e.button===2&&![...c.range.getClientRects()].some(r=>e.clientX>=r.left-2&&e.clientX<=r.right+2&&e.clientY>=r.top-2&&e.clientY<=r.bottom+2))return;
      if(showActions(c,{x:e.clientX,y:e.clientY},false,e.button!==2)) {e.preventDefault();e.stopPropagation();}
    });
    readOn(document,'keydown',e=>{
      if(!state.reading||e.isComposing||e.defaultPrevented)return;
      if(floating){
        if(e.key==='Escape'){e.preventDefault();e.stopPropagation();closeFloating(true);return;}
        const entries=[...floating.panel.children], i=entries.indexOf(document.activeElement);
        if((!floating.mini||i>=0)&&['ArrowUp','ArrowDown','Home','End','Enter'].includes(e.key)){
          e.preventDefault();e.stopPropagation();
          if(e.key==='Enter'){entries[Math.max(i,0)].click();return;}
          const index=e.key==='Home'?0:e.key==='End'?entries.length-1:e.key==='ArrowUp'?(i<=0?entries.length-1:i-1):(i+1)%entries.length;
          entries[index].focus({preventScroll:true});return;
        }
        if(e.key==='Tab')closeFloating();
      }
      if(e.key!=='ContextMenu'&&!(e.key==='F10'&&e.shiftKey))return;
      if(e.target.closest?.('input,textarea,[contenteditable=true],.xterm,.monaco-editor'))return;
      const n=readElement(getSelection()?.focusNode), c=readContext(n||e.target);
      if(!c||covered(!!c.range)&&!floating)return;
      const r=c.n.getBoundingClientRect();
      if(showActions(c,{x:r.left,y:r.top},false,true)){e.preventDefault();e.stopPropagation();}
    });
    readOn(document,'pointerdown',e=>{if(floating&&!floating.panel.contains(e.target))closeFloating();});
    readOn(document,'pointerup',e=>{
      if(!state.reading||e.button||floating||!readOwner(e.target))return;
      clearTimeout(selectionJob);
      selectionJob=setTimeout(()=>{
        if(floating||composing||!state.reading||getSelection()?.isCollapsed||covered()||document.querySelector('[data-selection-popup]'))return;
        const c=readContext(e.target);if(c?.text)showActions(c,{x:e.clientX,y:e.clientY},true);
      },140);
    });
    listen(document,'selectionchange',()=>{if(floating?.context.range&&!validRead(floating.context))closeFloating();});
    listen(document,'scroll',e=>{if(floating&&!floating.panel.contains(e.target))closeFloating();});
    listen(G,'resize',()=>closeFloating());
    listen(G,'blur',e=>{if(e.target===G)closeFloating();});