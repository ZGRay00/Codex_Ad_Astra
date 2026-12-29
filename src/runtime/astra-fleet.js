// R15 · lexical module of astra-workbench.js. Inserted only when enabled.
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
