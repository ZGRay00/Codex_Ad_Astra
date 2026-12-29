// R15 · lexical module of astra-workbench.js. Inserted only when enabled.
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
