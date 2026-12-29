// R15 · lexical module of astra-workbench.js. Inserted only when enabled.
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
