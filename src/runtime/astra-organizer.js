// Local project organization is an overlay, not an edit of Codex's sidebar store.
(function(G){
  'use strict';
  const KEY='codex-prism:astra:v1:sections',ID=/^[a-f0-9]{16}$/,MAX=512;
  function projects({content,get,tr,node,button,field,desc,say}){
    const source=new Map();
    for(const p of get().projects||[]){
      if(!ID.test(p?.id)||typeof p.label!=='string'||!p.label)continue;
      source.set(p.id,p.label.slice(0,120));
    }
    const raw=G.localStorage.getItem(KEY);
    if(raw?.length>120000)throw Error('size');
    const prior=raw===null?[]:JSON.parse(raw);
    if(!Array.isArray(prior)||prior.length>MAX||new Set(prior.map(p=>p.id)).size!==prior.length||
      prior.some(p=>!ID.test(p.id)||typeof p.group!=='string'||p.group.length>48))throw Error('format');
    let entries=prior.map(p=>({id:p.id,group:p.group}));
    const existing=new Set(entries.map(p=>p.id));
    for(const id of source.keys())if(!existing.has(id))entries.push({id,group:''});
    const help=desc(tr('按项目用量中的工作目录整理。仅在工作台保存项目代号、分区和顺序，不改原生侧栏。拖动或用箭头排序，填写分区后按回车。','Organize usage projects here without editing the sidebar. Only project keys, sections and order are saved. Drag or use arrows; press Enter to assign.'));
    const search=field(tr('查找项目或分区','Find project or section'),'',80),out=node('div','org-list'),tools=node('div','deck-row');
    let original=raw,drag=null;
    function save(next){
      try{
        const json=JSON.stringify(next);
        if(next.length>MAX||json.length>120000)return say(tr('最多 512 个项目。','Up to 512 projects.'));
        if(G.localStorage.getItem(KEY)!==original)return say(tr('另一窗口已更改，请重新打开。','Changed elsewhere. Reopen this tab.'));
        if(next.length)G.localStorage.setItem(KEY,json);else G.localStorage.removeItem(KEY);
        original=next.length?json:null;entries=next;paint();say(tr('已保存到本机','Saved locally'));
      }catch{say(tr('无法保存，未应用更改。','Could not save. No changes applied.'));}
    }
    function move(from,to){
      if(!from||from===to||!entries.includes(from)||!entries.includes(to))return;
      const next=entries.slice(),a=next.indexOf(from),b=next.indexOf(to);
      next.splice(a,1);next.splice(b,0,{...from,group:to.group});save(next);
    }
    function paint(){
      drag=null;out.replaceChildren();const groups=new Map(),q=search.value.toLowerCase().trim();
      for(const item of entries){
        if(!source.has(item.id)||!(source.get(item.id)+' '+item.group).toLowerCase().includes(q))continue;
        if(!groups.has(item.group))groups.set(item.group,[]);groups.get(item.group).push(item);
      }
      if(!groups.size)out.append(desc(tr('暂无匹配的项目。历史统计加载后可刷新。','No matching projects. Refresh after usage data loads.')));
      for(const [group,rows] of groups){
        out.append(node('h3',null,(group||tr('未分区','Unassigned'))+'  /  '+rows.length));
        rows.forEach((item,i)=>{
          const row=node('div','deck-row org-project'),name=node('strong',null,source.get(item.id));
          name.append(node('small',null,'  /  '+item.id.slice(-5)));name.draggable=true;
          name.addEventListener('dragstart',e=>{drag=item;e.dataTransfer.setData('text/plain','Prism');});
          name.addEventListener('dragend',()=>{drag=null;});
          row.addEventListener('dragover',e=>{if(drag)e.preventDefault();});
          row.addEventListener('drop',e=>{if(drag){e.preventDefault();move(drag,item);drag=null;}});
          row.append(name);
          for(const d of [-1,1]){
            const step=button(d===1?'↓':'↑',()=>move(item,rows[i+d]));step.disabled=!rows[i+d];
            step.setAttribute('aria-label',d===1?tr('下移','Move down'):tr('上移','Move up'));row.append(step);
          }
          const groupField=field(tr('分区','Section'),item.group,48);
          const apply=()=>save(entries.map(it=>it!==item?it:{id:item.id,group:groupField.value.trim()}));
          groupField.addEventListener('keydown',e=>{if(e.key==='Enter'&&!e.isComposing){e.preventDefault();apply();}});
          row.append(groupField,button(tr('分配','Assign'),apply));out.append(row);
        });
      }
    }
    const reset=button(tr('重置顺序与分区','Reset organization'),()=>{
      if(!reset.dataset.confirm){reset.dataset.confirm='1';reset.textContent=tr('确认重置','Confirm reset');return;}
      save([]);if(original===null){entries=[...source.keys()].map(id=>({id,group:''}));paint();reset.remove();}
    });
    tools.append(search,reset);search.addEventListener('input',paint);content.append(help,tools,out);paint();
  }
  function threads({content,tr,go,desc,button,node,field}){
    const input=field(tr('搜索已展开会话，回车跳转','Find a visible thread · Enter to jump'),'',96),out=node('div','org-list');
    const rows=[];
    for(const r of document.querySelectorAll('[data-app-action-sidebar-thread-row][data-app-action-sidebar-thread-kind="local"][data-app-action-sidebar-thread-host-id="local"]')){
      if(r.closest('[inert],[hidden],[aria-hidden=true],[data-conversation-role]')||!r.getClientRects().length)continue;
      const key=r.getAttribute('data-app-action-sidebar-thread-id')||'',archive=r.getAttribute('data-sidebar-archive-thread-id');
      const temp=key.startsWith('local:client-new-thread:')&&/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(key.slice(24));
      const id=temp?archive:key.replace(/^(local:){1,2}/,'');
      if(archive&&archive!==id)continue;
      if(!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(id))continue;
      const title=(r.textContent||'').replace(/\s+/g,' ').trim().slice(0,128);if(!title)continue;
      rows.push({title,id});if(rows.length>=512)break;
    }
    function list(){
      out.replaceChildren();for(const {title,id} of rows){
        if(title.toLowerCase().includes(input.value.trim().toLowerCase()))out.append(button(title,()=>go(id),'deck-link'));
      }
      if(!out.childElementCount)out.append(desc(tr('未找到，请先展开侧栏项目。','No match. Expand the sidebar first.')));
    }
    input.addEventListener('input',list);input.addEventListener('keydown',e=>{
      if(!e.isComposing&&e.key==='Enter'){e.preventDefault();out.querySelector('button')?.click();}
    });
    content.append(desc(tr('只在此页临时读取已挂载的本地会话标题，不保存、不上传。','Visible local thread titles are read only while opening this list. No storage or upload.')),input,out);list();input.focus();
  }
  G.AstraOrganizer={projects,threads};
})(globalThis);
