// R9. The only persistent content is explicitly saved by the user. No account
// files, host preferences, request interception, transcript or clipboard reads.
(function (G) {
  'use strict';
  const NS='codex-prism:astra:v1:', UUID=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
  const limits={book:256,prompt:40};
  function node(tag,cls,text) {
    const e=document.createElement(tag); if(cls)e.className=cls;
    if(text!=null)e.textContent=text;
    return e;
  }
  function button(label,action,cls='') {
    const b=node('button',cls,label);b.type='button';b.addEventListener('click',action);return b;
  }
  function field(label,value,max,multi=false) {
    const e=node(multi?'textarea':'input');e.setAttribute('aria-label',label);e.placeholder=label;e.maxLength=max;
    e.value=value||'';e.autocomplete='off';e.spellcheck=false;return e;
  }
  function read(kind) {
    const key=NS+kind,raw=G.localStorage.getItem(key);
    if(raw && raw.length>600000) throw Error('size');
    const items=raw==null?[]:JSON.parse(raw);
    const str=(v,n)=>typeof v==='string'&&v.length<=n;
    if(!Array.isArray(items)||items.length>limits[kind]||items.some(v=>!v||!UUID.test(v.id)||!str(v.name,72)||
      (kind==='book'?!(str(v.tags,128)&&str(v.group,48)&&typeof v.star==='boolean'):!str(v.body,4000)))) throw Error('format');
    return {items,write(next){
      if(G.localStorage.getItem(key)!==raw)throw Error('conflict');
      if(next.length>limits[kind])throw Error('limit');
      const encoded=JSON.stringify(next);if(encoded.length>600000)throw Error('limit');
      if(next.length)G.localStorage.setItem(key,encoded);else G.localStorage.removeItem(key);
    }};
  }
  function create({shadow,capsule,get,config,lang,select,patch,editor,dismiss}) {
    const tr=(zh,en)=>lang()==='zh-CN'?zh:en;
    const tabs=()=>({book:tr('收藏','Library'),index:tr('目录','Outline'),prompt:tr('模板','Prompts'),
      usage:tr('用量','Usage'),fleet:tr('窗口','Windows'),style:tr('外观','Style')});
    let page='book',active=false,usage=null,rows=[],langAtOpen,toastTimer,noticeTimer;
    const seen=new Set();
    const pop=node('section','ax-deck'),nav=node('nav'),content=node('div','deck-body'),note=node('div','deck-note');
    const head=node('header'),mark=node('b',null,'RL–01  /  FLIGHT DECK'),quit=button('×',()=>close(true),'deck-close');
    const toast=node('div','deck-toast');toast.setAttribute('popover','manual');toast.setAttribute('role','status');
    pop.setAttribute('popover','manual');pop.setAttribute('role','dialog');pop.id='ax-deck';
    note.setAttribute('role','status');head.append(mark,quit);pop.append(head,nav,content,note);shadow.append(pop,toast);
    const trigger=button('',()=>toggle(),'deck-trigger');trigger.setAttribute('aria-controls',pop.id);trigger.setAttribute('aria-expanded','false');
    trigger.setAttribute('aria-haspopup','dialog');trigger.append(node('i'));capsule.insertBefore(trigger,capsule.lastElementChild);
    function label(){
      const t=tr('孤星工作台','Flight deck')+' · Alt+J';trigger.title=t;trigger.setAttribute('aria-label',t);
      pop.setAttribute('aria-label',t);quit.setAttribute('aria-label',tr('关闭','Close'));
    }
    function say(text){note.textContent=text;}
    function desc(text){return node('p','deck-help',text);}
    function close(restore=false) {
      if(!active)return;
      active=false;usage?.destroy();usage=null;pop.hidePopover();content.replaceChildren();say('');
      trigger.setAttribute('aria-expanded','false');if(restore)trigger.focus({preventScroll:true});
    }
    function open(to=page) {
      dismiss();active=true;label();langAtOpen=lang();trigger.removeAttribute('data-unread');
      trigger.setAttribute('aria-expanded','true');render(to);
      if(!pop.matches(':popover-open'))pop.showPopover();nav.querySelector('[aria-pressed=true]')?.focus({preventScroll:true});
    }
    function toggle(){if(active)close(true);else open();}
    pop.addEventListener('keydown',e=>{
      if(e.isComposing)return;
      if(e.key==='Escape'){e.stopPropagation();e.preventDefault();close(true);return;}
      if(e.altKey && ['p','j'].includes(e.key.toLowerCase()))return;
      e.stopPropagation();
      if(e.key==='Tab'){
        const focusable=[...pop.querySelectorAll('button:not(:disabled),input,textarea,select,[tabindex="0"]')].filter(n=>n.getClientRects().length);
        if(shadow.activeElement===(e.shiftKey?focusable[0]:focusable.at(-1))){e.preventDefault();(e.shiftKey?focusable.at(-1):focusable[0]).focus();}
      }
    });
    function storageError(err) {
      say(err.message==='conflict'?tr('另一窗口已更改，请重新打开后再保存。','Changed elsewhere. Reopen before saving.'):
        err.message==='limit'?tr('已达上限，请先移除旧条目。','Limit reached. Remove an item first.'):
        tr('本地存储不可用或格式异常，未覆盖数据。','Local storage unavailable or invalid. Nothing overwritten.'));
    }
    function save(db,next){try{db.write(next);}catch(e){storageError(e);return;}render(page);say(tr('已保存到本机','Saved locally'));}
    function remove(db,item){
      const b=button(tr('移除','Remove'),()=>{
        if(!b.dataset.confirm){b.dataset.confirm='1';b.textContent=tr('确认移除','Confirm');return;}
        save(db,db.items.filter(v=>v.id!==item.id));
      },'danger');return b;
    }
    function library(){
      const db=read('book'),id=select(),current=id&&id===get().threadId&&UUID.test(id);
      content.append(desc(tr('仅保存自填别名、分组、标签、收藏状态和本机会话标识。不会复制对话。','Only aliases, groups, tags, stars and local thread IDs are stored. No transcript.')));
      if(current){
        const mine=db.items.find(x=>x.id===id),form=node('div','deck-card');
        const name=field(tr('当前会话别名','Alias for this thread'),mine?.name,72),group=field(tr('分组','Group'),mine?.group,48),tags=field(tr('标签，用逗号分隔','Comma-separated tags'),mine?.tags,128);
        const star=button('',()=>setStar(star.getAttribute('aria-pressed')!=='true'));
        function setStar(on){star.setAttribute('aria-pressed',String(on));star.textContent=on?tr('★ 已选','★ Starred'):tr('☆ 收藏','☆ Star');}
        setStar(mine?.star??true);
        const submit=button(tr('保存当前会话','Save thread'),()=>{
          if(id!==select()||id!==get().threadId)return say(tr('会话已切换','Thread changed'));
          const item={id,name:name.value.trim()||tr('会话 ','Thread ')+id.slice(-6),tags:tags.value.trim(),group:group.value.trim(),star:star.getAttribute('aria-pressed')==='true'};
          save(db,[item,...db.items.filter(x=>x.id!==id)]);
        },'primary');form.append(name,group,tags,star,submit);content.append(form);
      }else content.append(desc(tr('请选择已识别的本地会话后再收藏。','Select a verified local thread to save it.')));
      const filter=field(tr('查找别名、分组或标签','Find alias, group or tag'),'',96);
      const starOnly=button(tr('★ 只看收藏','★ Starred only'),()=>{starOnly.setAttribute('aria-pressed',String(starOnly.getAttribute('aria-pressed')!=='true'));list();});
      const tools=node('div','deck-row'),out=node('div');tools.append(filter,starOnly);content.append(tools,out);
      function list(){
        out.replaceChildren();const groups=new Map();
        for(const item of db.items){
          if(starOnly.getAttribute('aria-pressed')==='true'&&!item.star)continue;
          if(![item.name,item.group,item.tags].join(' ').toLowerCase().includes(filter.value.trim().toLowerCase()))continue;
          const title=item.group||tr('未分组','Ungrouped');if(!groups.has(title))groups.set(title,[]);groups.get(title).push(item);
        }
        if(!groups.size)out.append(desc(tr('暂无匹配的会话','No matching threads')));
        for(const [title,items] of groups){out.append(node('h3',null,title+'  /  '+items.length));
          for(const item of items){
            const r=node('div','deck-row');const jump=button((item.star?'★  ':'')+item.name,()=>go(item.id),'deck-link');
            if(item.tags)jump.append(node('small',null,item.tags));r.append(jump,remove(db,item));out.append(r);
          }
        }
      }
      filter.addEventListener('input',list);list();
    }
    function go(id){
      if(select()===id)return close(true);
      const options=[...document.querySelectorAll('[data-app-action-sidebar-thread-row]')].filter(r=>{
        const a=n=>r.getAttribute('data-app-action-sidebar-thread-'+n),key=a('id'),archive=r.getAttribute('data-sidebar-archive-thread-id');
        if(!r.getClientRects().length||r.closest('[inert],[hidden],[aria-hidden=true],[data-conversation-role]')||a('kind')!=='local'||a('host-id')!=='local'||(archive&&archive!==id))return false;
        return [id,'local:'+id,'local:local:'+id].includes(key)||(key?.startsWith('local:client-new-thread:')&&UUID.test(key.slice(24))&&archive===id);
      });
      if(options.length!==1)return say(tr('请展开侧栏中对应的项目，确保会话行可见且唯一。','Expand the project in the sidebar. A unique mounted local row is required.'));
      close();options[0].click();
    }
    function outline(){
      const root=editor()?.closest('main'),scope=root?.querySelector('[data-app-action-timeline-scroll],.thread-scroll-container,[data-pip-anchor-host="codex-main-thread"]');
      const turn='[data-conversation-role="user"],[data-conversation-role="assistant"]';
      const nodes=[...scope?.querySelectorAll(`${turn},.markdown h2,.markdown h3,[class*="MarkdownRoot-"] :is(h2,h3)`)||[]].filter(e=>!e.closest('[inert],[hidden],[aria-hidden=true],[data-cx-prism-ignore]')&&e.getClientRects().length);
      content.append(desc(tr('只列已加载的消息和章节，按原顺序跳转。更多历史请先向上滚动。','Only loaded messages and headings. Scroll up to load older history.')));
      const filter=field(tr('筛选章节或消息','Filter loaded outline'),'',96),out=node('div'),id=select();
      const tools=node('div','deck-row');tools.append(filter,button(tr('刷新','Refresh'),()=>render(page)));content.append(tools,out);
      // Bounded, transient text for navigation only, never sent to the daemon.
      const links=nodes.map((e,i)=>{
        const role=e.getAttribute('data-conversation-role');const name=role==='user'?tr('提问','You'):role==='assistant'?'Codex':'§';
        const walker=document.createTreeWalker(e,NodeFilter.SHOW_TEXT);let snippet='',n=0;
        for(let t,visited=0;(t=walker.nextNode())&&snippet.length<80&&n<30&&visited++<512;){
          if(t.parentElement.closest('style,script,button,svg,[aria-hidden=true],[hidden]'))continue;
          const value=t.data.trimStart().slice(0,80);if(value){snippet+=value+' ';n++;}
        }
        const b=button(`${String(i+1).padStart(2,'0')}  ·  ${name}   ${snippet.replace(/\s+/g,' ').trim().slice(0,72)}`,()=>{
          if(!e.isConnected||id!==select()||!scope.contains(e))return say(tr('目录已变化，请刷新。','Outline changed. Refresh it.'));
          close();e.scrollIntoView({block:'center',behavior:'instant'});
        },'deck-link');return b;
      });
      function list(){const found=links.filter(b=>b.textContent.toLowerCase().includes(filter.value.toLowerCase()));out.replaceChildren(...found);if(!found.length)out.append(desc(tr('没有匹配的已加载条目','No matching loaded entries')));}
      filter.addEventListener('input',list);list();
    }
    function prompts(){
      const db=read('prompt'),form=node('div','deck-card'),name=field(tr('模板名称','Template name'),'',72),body=field(tr('模板正文 · 不要填写密钥','Prompt · no secrets'),'',4000,true);let editing;
      content.append(desc(tr('手动保存的模板在此客户端配置中明文存储，可能跨账号共享。使用时只复制，不读取或覆盖草稿，不自动发送。','Saved as plain text in this client profile, possibly across accounts. Copy only; no draft access or auto-send.')));
      const submit=button(tr('保存模板','Save template'),()=>{
        if(!name.value.trim()||!body.value.trim())return say(tr('请填写名称和正文。','Enter a name and text.'));
        const id=editing||G.crypto.randomUUID();save(db,[{id,name:name.value.trim(),body:body.value},...db.items.filter(x=>x.id!==id)]);
      },'primary');
      const copy=text=>async()=>{
        try{await navigator.clipboard.writeText(text);say(tr('已复制，到输入框按 Ctrl+V 粘贴。','Copied. Paste with Ctrl+V.'));}
        catch{body.focus();body.select();say(tr('请按 Ctrl+C 手动复制。','Press Ctrl+C to copy.'));}
      };
      form.append(name,body,submit,button(tr('复制正文','Copy text'),()=>{if(body.value)copy(body.value)();}),button(tr('新建','New'),()=>render(page)));content.append(form);
      const builtins=[{name:tr('代码复核','Code review'),body:tr('请只读检查当前变更，按影响列出可复现问题、证据及验证建议。','Review current changes read-only. List reproducible issues, evidence and checks by impact.')},
        {name:tr('交接摘要','Handoff'),body:tr('请总结当前目标、已完成的工作、未验证项和下一步，不要修改文件。','Summarize goals, completed work, open checks and next steps. Do not edit files.')}];
      for(const item of [...db.items,...builtins]){
        const r=node('div','deck-row');r.append(button(item.name,()=>{editing=item.id;name.value=item.name;body.value=item.body;body.focus();submit.textContent=editing?tr('更新模板','Update'):tr('保存副本','Save copy');},'deck-link'));
        r.append(button(tr('复制','Copy'),async()=>{try{await navigator.clipboard.writeText(item.body);say(tr('已复制','Copied'));}catch{say(tr('请选择该模板，再手动复制正文。','Select this template to copy manually.'));}}));
        if(item.id)r.append(remove(db,item));content.append(r);
      }
    }
    function choice(key,title,values){
      const g=node('div','deck-row');g.dataset.choice=key;g.setAttribute('role','group');g.setAttribute('aria-label',title);g.append(node('strong',null,title));
      for(const [value,label] of Object.entries(values)){
        const b=button(label,async()=>{
          if(key==='astraAlerts'&&value==='system'){
            try{if(!G.Notification||await G.Notification.requestPermission()!=='granted')throw Error();}
            catch{return say(tr('系统通知不可用，未更改提醒方式。','System notifications unavailable. No change.'));}
            if(!active||page!=='fleet')return;
          }
          patch({[key]:value});render(page);
        });b.dataset.value=value;b.setAttribute('aria-pressed',String(config()[key]===value));g.append(b);
      }return g;
    }
    function fleet(){
      const list=node('div','deck-windows');content.append(choice('astraAlerts',tr('完成提醒','Alerts'),{off:tr('关','Off'),app:tr('应用内','In app'),system:tr('系统','System')}),list,
        desc(tr('按已连接的窗口编号，不共享任务文本。仅当持续观察到同一轮从执行转为明确终态时提醒。系统提醒仅用于后台窗口。','Connected windows only. No task text shared. Alerts require an observed transition in the same turn. System alerts only for background windows.')));paintFleet();
    }
    function status(s){return ({inProgress:tr('执行中','Running'),completed:tr('已完成','Completed'),failed:tr('失败','Failed'),interrupted:tr('已中断','Interrupted'),blocked:tr('暂停或受限','On hold')})[s]||tr('暂无可靠状态','No verified status');}
    function paintFleet(){
      const box=content.querySelector('.deck-windows');if(!box)return;
      box.replaceChildren();if(!rows.length)box.append(desc(config().astraMission==='off'?tr('任务进度已关闭。','Task progress is off.'):tr('等待常驻服务提供窗口状态。','Waiting for the Prism daemon.')));
      for(const r of rows){const line=node('div','deck-row');line.dataset.status=r.status;line.append(node('b',null,`W${String(r.number).padStart(2,'0')}  ${r.self?tr('当前','Here'):''}`),node('strong',null,status(r.status)));
        if(r.total)line.append(node('span',null,`${r.done}/${r.total} · ${r.parallel} ${tr('进行中','active')}`));
        if(r.agents)line.append(node('span',null,`${r.agents} ${tr('代理','agents')}`));box.append(line);}
    }
    function board(next){
      rows=config().astraMission==='off'?[]:next;paintFleet();
      const messages=[];
      if(config().astraMission==='off'||config().astraAlerts==='off'){
        clearTimeout(toastTimer);trigger.removeAttribute('data-unread');if(toast.matches(':popover-open'))toast.hidePopover();
      }
      for(const row of rows){
        if(!row.signal||seen.has(row.signal))continue;
        seen.add(row.signal);if(seen.size>256)seen.delete(seen.values().next().value);
        if(config().astraAlerts==='off')continue;
        const msg=`W${String(row.number).padStart(2,'0')} · ${status(row.status)}`;
        if(!active)trigger.setAttribute('data-unread','');
        messages.push({msg,status:row.status});
        if(row.self&&config().astraAlerts==='system'&&(document.hidden||!document.hasFocus())&&G.Notification?.permission==='granted'){
          try{const n=new G.Notification('Codex Prism',{body:msg,tag:'prism-'+row.number});clearTimeout(noticeTimer);noticeTimer=setTimeout(()=>n.close(),8000);}catch{}
        }
      }
      if(messages.length){
        toast.dataset.status=messages.every(x=>x.status==='completed')?'completed':'failed';
        toast.textContent=messages.slice(0,4).map(x=>x.msg).join(' / ')+(messages.length>4?` +${messages.length-4}`:'');
        clearTimeout(toastTimer);if(!toast.matches(':popover-open'))toast.showPopover();
        toastTimer=setTimeout(()=>toast.hidePopover(),5200);
      }
    }
    function usageData(){const {threadId,usage,usageHistory,primaryUsedPct,primaryResetsAt,secondaryUsedPct,secondaryResetsAt}=get();return {threadId,usage,usageHistory,primaryUsedPct,primaryResetsAt,secondaryUsedPct,secondaryResetsAt,language:tr('zh','en'),visible:active&&!document.hidden};}
    function showVersion(){
      const box=content.querySelector('.deck-compat');if(!box)return;
      const info=get().hostPackage;
      const detail=info?.comparison==='changed'
        ? tr(`已安装 ${info.installed}，不同于验证基线 ${info.baseline}。当前窗口结构检查通过，仍需留意布局变化。`,
             `Installed ${info.installed} differs from baseline ${info.baseline}. Window checks passed; watch for layout changes.`)
        :info?.comparison==='baseline'
          ? tr(`已安装 ${info.installed}，与验证基线一致。当前窗口结构检查通过。`,`Installed ${info.installed} matches the baseline. Window checks passed.`)
          :tr('未识别安装包版本。仅按窗口结构检测兼容性。','Package version unavailable. Compatibility is checked by window structure only.');
      if(box.textContent!==detail)box.textContent=detail;
    }
    function render(to){
      page=to;usage?.destroy();usage=null;content.replaceChildren();content.scrollTop=0;say('');
      nav.replaceChildren();for(const [key,title] of Object.entries(tabs())){
        const b=button(title,()=>{render(key);nav.querySelector('[aria-pressed=true]')?.focus({preventScroll:true});});
        b.dataset.page=key;b.setAttribute('aria-pressed',String(key===page));nav.append(b);
      }
      if(page==='book'||page==='prompt'){try{if(page==='book')library();else prompts();}catch(e){storageError(e);}}
      if(page==='index')outline();
      if(page==='usage')usage=G.AstraUsage.mount(content,usageData());
      if(page==='fleet')fleet();
      if(page==='style')content.append(node('h3',null,'01  /  SPECTRUM'),choice('astraPalette',tr('配色','Palette'),{original:tr('原色','Original'),tide:tr('潮汐','Tide'),amber:tr('琥珀','Amber')}),
        choice('astraGlass',tr('透明度','Glass'),{solid:tr('不透明','Solid'),soft:tr('柔光','Soft'),clear:tr('通透','Clear')}),desc(tr('与特里蒙、孤星破穹两种模式独立搭配。背景强度和帧率仍在 Alt+P。','Use with Lunar or Starfield. Sky intensity and FPS remain in Alt+P.')));
      if(page==='style'){
        content.append(node('h3',null,'02  /  CODEX  ·  R10.2'),node('p','deck-help deck-compat'),
          desc(tr('来源与许可：Alt+P → 面板底部 · CREDITS.md','Credits & licenses: Alt+P → panel footer · CREDITS.md')));
        showVersion();
      }
    }
    let lastTracking;
    function refresh(){
      label();
      if(config().astraAlerts==='off'){
        clearTimeout(toastTimer);trigger.removeAttribute('data-unread');if(toast.matches(':popover-open'))toast.hidePopover();
      }
      if(lastTracking!==config().astraMission){lastTracking=config().astraMission;paintFleet();}
      if(!active)return;if(langAtOpen!==lang()){close(true);return;}usage?.update(usageData());if(page==='style')showVersion();
      for(const row of content.querySelectorAll('[data-choice]'))for(const b of row.querySelectorAll('[data-value]')){
        const next=String(config()[row.dataset.choice]===b.dataset.value);
        if(b.getAttribute('aria-pressed')!==next)b.setAttribute('aria-pressed',next);
      }
    }
    function navigate(){rows=rows.filter(r=>!r.self);close();}
    function destroy(){close();clearTimeout(toastTimer);clearTimeout(noticeTimer);document.removeEventListener('visibilitychange',refresh);toast.remove();pop.remove();trigger.remove();}
    document.addEventListener('visibilitychange',refresh);label();
    return {open,close,toggle,refresh,navigate,board,destroy};
  }
  G.__cxWorkbench={create};
})(globalThis);
