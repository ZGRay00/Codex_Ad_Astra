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
    const tabs=()=>({
      ...(typeof library==='function'?{book:tr('收藏','Library')}:{}),
      ...(typeof outline==='function'?{index:tr('目录','Outline')}:{}),
      ...(typeof prompts==='function'?{prompt:tr('模板','Prompts')}:{}),
      ...(G.AstraUsage?{usage:tr('用量','Usage')}:{}),
      ...(typeof fleet==='function'?{fleet:tr('窗口','Windows')}:{}),
      ...(G.AstraOrganizer?{org:tr('定位','Find')}:{}),
      tools:tr('工具','Tools'),style:tr('外观','Style')});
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
    /*@module:library*/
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
    /*@module:outline*/
    /*@module:prompts*/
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
    /*@module:fleet*/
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
    function organize(kind){
      content.replaceChildren();say('');
      const bar=node('div','deck-row');
      for(const [key,name] of [['threads',tr('会话定位','Threads')],['projects',tr('项目分区','Projects')]]){
        const b=button(name,()=>organize(key));b.dataset.org=key;
        b.setAttribute('aria-pressed',String(kind===key));bar.append(b);
      }
      content.append(bar);
      try{ G.AstraOrganizer[kind]({content,get,tr,node,button,field,desc,say,go}); }catch(e){storageError(e);}
    }
    function tools(){
      const toggle=(key,zh,en)=>choice(key,tr(zh,en),{off:tr('关闭','Off'),on:tr('开启','On')});
      content.append(toggle('astraCapsule','回合监控','Turn monitor'),toggle('astraFocus','输入焦点保护','Focus guard'),
        toggle('astraReading','长代码与差异阅读','Code & diff'),toggle('astraImages','图片预览与标注','Image markup'),
        node('h3',null,tr('可选 · 草稿恢复','Optional · Draft recovery')),
        desc(tr('仅从空白开始记录纯文本编辑。本窗会话明文，同源脚本可读，可能跨账号、重载或随窗口恢复。2 小时失效，不判断是否已发送。勿输入敏感信息。关闭会清空本窗草稿。',
          'Records plain text started in an empty editor. Same-origin scripts can read this window’s storage, possibly across accounts and reloads. Expires in 2 hours; sent text may remain. No secrets. Off clears this window.')),
        toggle('astraDrafts','本窗草稿备份','Draft capture'),
        desc(tr('开关会同步到此服务的其他孤星窗口，草稿内容不会同步。','Settings apply to other Astra windows of this service; drafts are not synchronized.')));
    }
    function render(to){
      page=Object.hasOwn(tabs(),to)?to:Object.keys(tabs())[0];usage?.destroy();usage=null;content.replaceChildren();content.scrollTop=0;say('');
      nav.replaceChildren();for(const [key,title] of Object.entries(tabs())){
        const b=button(title,()=>{render(key);nav.querySelector('[aria-pressed=true]')?.focus({preventScroll:true});});
        b.dataset.page=key;b.setAttribute('aria-pressed',String(key===page));nav.append(b);
      }
      if(page==='book'||page==='prompt'){try{if(page==='book')library();else prompts();}catch(e){storageError(e);}}
      if(page==='index')outline();
      if(page==='usage')usage=G.AstraUsage.mount(content,usageData());
      if(page==='fleet')fleet();
      if(page==='org')organize('threads');
      if(page==='tools')tools();
      if(page==='style')content.append(node('h3',null,'01  /  SPECTRUM'),choice('astraPalette',tr('配色','Palette'),{original:tr('原色','Original'),tide:tr('潮汐','Tide'),amber:tr('琥珀','Amber')}),
        choice('astraGlass',tr('透明度','Glass'),{solid:tr('不透明','Solid'),soft:tr('柔光','Soft'),clear:tr('通透','Clear')}),desc(tr('与特里蒙、孤星破穹两种模式独立搭配。背景强度和帧率仍在 Alt+P。','Use with Lunar or Starfield. Sky intensity and FPS remain in Alt+P.')));
      if(page==='style'){
        content.append(node('h3',null,'02  /  CODEX  ·  PRISM v'+G.__codexPrism.version),node('p','deck-help deck-compat'),
          desc(tr('来源与许可：Alt+P → 面板底部 · CREDITS.md','Credits & licenses: Alt+P → panel footer · CREDITS.md')));
        content.prepend(button(tr('打开孤星 Studio','Open Ad Astra Studio'),()=>G.__codexPrism.openAstraStudio(),'primary'));
        showVersion();
      }
    }
    let lastTracking;
    function refresh(){
      label();
      if(config().astraAlerts==='off'){
        clearTimeout(toastTimer);trigger.removeAttribute('data-unread');if(toast.matches(':popover-open'))toast.hidePopover();
      }
      if(lastTracking!==config().astraMission){lastTracking=config().astraMission;if(typeof paintFleet==='function')paintFleet();}
      if(!active)return;if(langAtOpen!==lang()){close(true);return;}usage?.update(usageData());if(page==='style')showVersion();
      for(const row of content.querySelectorAll('[data-choice]'))for(const b of row.querySelectorAll('[data-value]')){
        const next=String(config()[row.dataset.choice]===b.dataset.value);
        if(b.getAttribute('aria-pressed')!==next)b.setAttribute('aria-pressed',next);
      }
    }
    function navigate(){rows=rows.filter(r=>!r.self);close();}
    function destroy(){close();clearTimeout(toastTimer);clearTimeout(noticeTimer);document.removeEventListener('visibilitychange',refresh);toast.remove();pop.remove();trigger.remove();}
    document.addEventListener('visibilitychange',refresh);label();
    return {open,close,toggle,refresh,navigate,board:typeof board==='function'?board:()=>{},destroy,currentPage:()=>active?page:null};
  }
  G.__cxWorkbench={create};
})(globalThis);
