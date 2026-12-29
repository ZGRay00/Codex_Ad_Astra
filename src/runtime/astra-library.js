// R15 · lexical module of astra-workbench.js. Inserted only when enabled.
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
