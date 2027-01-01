// Lexical module of astra-workbench.js. No transcript cache or background scan.
    // Keep only this window's filter, scroll positions and weak anchors. A recycled
    // viewport must never carry its previous conversation's state into a new one.
    const outlineViews=new WeakMap();
    let outlineView;
    content.addEventListener('scroll',()=>{
      if(active&&page==='index'&&outlineView&&content.clientHeight)outlineView.listTop=content.scrollTop;
    },{passive:true});
    function outline(){
      const timeline='[data-app-action-timeline-scroll],.thread-scroll-container,[data-pip-anchor-host="codex-main-thread"]';
      const role='[data-conversation-role]', markdown='.markdown,.prose,[data-message-content],[class*="MarkdownRoot-"]';
      const blocked=[
        '[inert],[hidden],[aria-hidden=true],[data-cx-prism-ignore],[data-cx-prism-composer]',
        'dialog,[role=dialog],[role=alertdialog],[aria-modal=true],[role=menu],[role=listbox],[role=toolbar],[data-radix-menu-content]',
        'button,[role=button],textarea,select,[role=textbox],[contenteditable]:not([contenteditable=false])',
        '.ProseMirror,.monaco-editor,.monaco-diff-editor,.cm-editor,.CodeMirror,.xterm,.ace_editor,[data-diff-editor],[data-code-editor]',
        '[data-terminal-output],[data-command-output],.terminal-output,.command-output,[data-tool-call],[data-tool-call-card]',
        '[data-code-block-controls],.shiki,[data-syntax-theme],pre,script,style,svg,canvas,.katex',
      ].join(',');
      const mcp='[data-mcp-app-scroll-host]';
      const visible=e=>e.isConnected&&!e.closest(blocked)&&e.getClientRects().length&&e.checkVisibility({opacityProperty:true,visibilityProperty:true});
      function viewport(){
        const main=editor()?.closest('main,[role=main]')||document.querySelector('[data-cx-prism-astra-surface]');
        const areas=[...main?.querySelectorAll(timeline)||[]].filter(e=>visible(e)&&!e.closest(role)&&
          e.closest('main,[role=main]')===main&&!e.parentElement.closest(timeline+','+mcp)&&
          (!e.matches(mcp)||e.matches('[data-app-action-timeline-scroll][data-pip-anchor-host="codex-main-thread"]')));
        return areas.length===1?areas[0]:null;
      }
      const id=select(), scope=viewport();
      const refresh=button(tr('刷新','Refresh'),()=>{render('index');content.querySelector('input')?.focus({preventScroll:true});});
      refresh.dataset.outlineAction='refresh';
      if(!id||!scope){
        outlineView=null;
        content.append(desc(tr('无法确认当前会话或主时间线，请稍后刷新。','Cannot identify this thread or its timeline. Refresh to try again.')),refresh);return;
      }
      const old=outlineViews.get(scope), state=old?.id===id?old:{id,query:'',mode:'all',listTop:0};
      outlineViews.set(scope,state);outlineView=state;
      const host=scope.matches(mcp)?scope:null;
      const belongs=e=>e.closest(timeline)===scope&&e.closest(mcp)===host&&!e.closest(blocked);
      function owner(e){
        const msg=e.closest(role);
        if(!e.isConnected||!msg||msg.parentElement?.closest(role)||!belongs(e)||!visible(msg))return null;
        const kind=msg.dataset.conversationRole;
        if(e===msg)return kind==='user'||kind==='assistant'?msg:null;
        const md=e.closest(markdown);
        return kind==='assistant'&&md&&msg.contains(md)&&visible(e)&&!e.closest('code,samp')?msg:null;
      }
      // Check identity as well as containment: virtualized rows can reuse a node.
      const key=msg=>['data-turn-key','data-history-message-id','data-transcript-key'].map(k=>msg.closest(`[${k}]`)?.getAttribute(k)).join('\n');
      const entries=[];
      for(const e of scope.querySelectorAll(`${role},h1,h2,h3`)){
        const msg=owner(e);if(!msg)continue;
        entries.push({e,msg,kind:msg.dataset.conversationRole,key:key(msg),level:e===msg?0:Number(e.tagName[1]),index:entries.length});
      }
      const offset=e=>e.getBoundingClientRect().top-scope.getBoundingClientRect().top;
      const mark=item=>({target:new WeakRef(item.e),message:new WeakRef(item.msg),key:item.key,kind:item.kind,
        top:scope.scrollTop,offset:offset(item.e)});
      const find=point=>point&&entries.find(item=>item.e===point.target.deref()&&item.msg===point.message.deref()&&item.key===point.key&&item.kind===point.kind);
      function atReadingLine(){
        const line=Math.min(64,scope.clientHeight*.15);
        return entries.findLast(item=>offset(item.e)<=line)||entries[0];
      }
      const last=find(state.last), current=last&&Math.abs(scope.scrollTop-state.last.top)<1?last:atReadingLine();
      const questions=entries.filter(item=>item.kind==='user');
      const prev=questions.findLast(item=>item.index<current.index), next=questions.find(item=>item.index>current.index);
      const answer=current?.kind==='assistant'?current.msg:entries.find(item=>item.index>current.index&&item.index<(next?.index??Infinity)&&item.kind==='assistant')?.msg;
      if(!answer)state.mode='all';
      const out=node('div','deck-outline'), tools=node('div','deck-row'), modes=node('div','deck-row');
      const filter=field(tr('筛选章节或消息','Filter loaded outline'),state.query,96);
      const live=item=>item&&owner(item.e)===item.msg&&item.kind===item.msg.dataset.conversationRole&&item.key===key(item.msg);
      function jump(item,back=false){
        if(!active||page!=='index'||!out.isConnected)return;
        if(id!==select()||scope!==viewport()||!live(item))return say(tr('目录或阅读位置已变化，请刷新。','The outline or reading position changed. Refresh to try again.'));
        state.listTop=content.scrollTop;
        if(back){
          const top=scope.scrollTop+offset(item.e)-state.back.offset;
          state.back=null;close();scope.scrollTo({top,behavior:'instant'});
        }else{
          const origin=atReadingLine();
          state.back=live(origin)?mark(origin):null;
          close();item.e.scrollIntoView({block:'start',inline:'nearest',behavior:'instant',container:'nearest'});
        }
        state.last=mark(item);
      }
      function action(name,label,item){
        const b=button(label,()=>jump(item,name==='back'));b.dataset.outlineAction=name;b.disabled=!item;return b;
      }
      const back=find(state.back);
      if(state.back&&!back){state.back=null;say(tr('上次位置已卸载，请向上滚动加载历史。','Previous position unloaded. Scroll up to load older history.'));}
      const all=button(tr('全会话','Thread'),()=>change('all')), one=button(tr('本回答','This answer'),()=>change('answer'));
      all.dataset.outlineScope='all';one.dataset.outlineScope='answer';one.disabled=!answer;
      modes.append(all,one,action('prev',tr('上一问','Previous question'),prev),action('next',tr('下一问','Next question'),next),action('back',tr('返回上次位置','Go back'),back));
      tools.append(filter,refresh);
      content.append(node('style','',`
        .ax-deck [data-outline-action=back]{margin-inline-start:auto}
        .ax-deck :is([data-outline-scope],[data-outline-action]):disabled{opacity:.55;cursor:default}
        .ax-deck .deck-outline .deck-link{border-inline-start:2px solid transparent;border-radius:3px;padding-inline-start:calc(8px + var(--depth)*1em)}
        .ax-deck .deck-outline .deck-link[aria-current]{border-inline-start-color:var(--ax-accentStrong);background:var(--ax-accentSoft);font-weight:650}
        .deck-outline .deck-link span{font:550 11px var(--ax-mono);color:var(--ax-ink2);margin-inline-end:8px}
        .deck-outline [data-level="0"]{margin-block-start:6px;font-weight:650}
        @media(forced-colors:active){.ax-deck .deck-outline .deck-link[aria-current]{border-inline-start-color:Highlight}}
      `),desc(tr('仅列已加载的消息和章节。向上滚动加载更多历史，再刷新目录。','Loaded messages and headings only. Scroll up for older history, then refresh.')),modes,tools,out);
      // Read bounded snippets only for the open panel, never from a nested app.
      for(const item of entries){
        const {e,msg,kind,level,index}=item;
        const walker=document.createTreeWalker(e,NodeFilter.SHOW_TEXT);let snippet='';
        for(let t,n=0;n<512&&snippet.length<80&&(t=walker.nextNode());n++){
          const p=t.parentElement;
          if(p.closest(role)!==msg||!belongs(p)||p.closest('.sr-only')||!p.checkVisibility({opacityProperty:true,visibilityProperty:true}))continue;
          const value=t.data.slice(0,80).trim();if(value)snippet+=value+' ';
        }
        const name=level?'H'+level:kind==='user'?tr('提问','You'):'Codex';
        const b=item.link=button('',()=>jump(item),'deck-link');
        b.dataset.level=String(level);b.style.setProperty('--depth',String(level));
        b.append(node('span','',String(index+1).padStart(2,'0')+' · '+name),snippet.replace(/\s+/g,' ').trim().slice(0,72));
      }
      function list(){
        const query=filter.value.trim().toLowerCase();state.query=filter.value.slice(0,96);
        const location=state.mode==='answer'&&current?.kind==='user'?answer:current?.e;
        for(const item of entries){
          if(item.e===location)item.link.setAttribute('aria-current','location');
          else item.link.removeAttribute('aria-current');
        }
        all.setAttribute('aria-pressed',String(state.mode==='all'));one.setAttribute('aria-pressed',String(state.mode==='answer'));
        const found=entries.filter(item=>(state.mode==='all'||item.msg===answer)&&item.link.textContent.toLowerCase().includes(query));
        out.replaceChildren(...found.map(item=>item.link));
        if(!found.length)out.append(desc(tr('没有匹配的已加载条目','No matching loaded entries')));
      }
      function change(mode){state.mode=mode;state.listTop=content.scrollTop=0;list();}
      filter.addEventListener('input',()=>change(state.mode));list();
      // open() renders before showPopover(); wait until the scroll box exists.
      const top=state.listTop;
      if(top)queueMicrotask(()=>{if(out.isConnected&&active&&state.listTop===top)content.scrollTop=top;});
    }
