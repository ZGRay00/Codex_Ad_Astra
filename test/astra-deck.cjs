'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path');
module.exports=async({expr,call,resize,delta,config,frames,shot,folder,threadId,mission})=>{
 const metrics=[];
 const short=()=>expr(`document.dispatchEvent(new KeyboardEvent('keydown',{key:'j',altKey:true,bubbles:true,cancelable:true}))`);
 const tab=async k=>{await expr(`sh('[data-page="${k}"]').click()`);await frames()};
 const measure=async name=>{
   const m=await expr(`(()=>{const d=sh('.ax-deck'),body=d.querySelector('.deck-body'),r=d.getBoundingClientRect();return {name:${JSON.stringify(name)},visible:d.matches(':popover-open')&&r.x>=0&&r.y>=0&&r.right<=innerWidth&&r.bottom<=innerHeight,overflow:Math.max(d.scrollWidth-d.clientWidth,body.scrollWidth-body.clientWidth),height:body.clientHeight}})()`);
   metrics.push(m);assert(m.visible&&m.overflow<2&&m.height>=100,JSON.stringify(m));
 };
 await resize(986,780);await config({language:'zh-CN',themeOverride:'light',astraMission:'on'});
 await expr(`window.fixtureRow=(id)=>{const row=document.querySelector('#row');row.setAttribute('data-app-action-sidebar-thread-id','local:'+id)};window.deck=s=>sh('.deck-body '+s);window.deckButton=i=>sh('.deck-body').querySelectorAll('button')[i];window.initialDraft=document.querySelector('.ProseMirror').textContent;true`);
 await short();await frames();await measure('open');
 await expr(`deck('input').value='<img> 轨道采样';deck('input:nth-child(2)').value='轨道工程';deck('input:nth-child(3)').value='卫星，时间';deck('.primary').click()`);
 assert(await expr(`!deck('img')&&deck('.deck-link').textContent.includes('<img>')&&deck('h3').textContent.includes('轨道工程')`));
 await shot('deck-library');
 await expr(`deck('.deck-row input').value='无关';deck('.deck-row input').dispatchEvent(new Event('input'))`);assert(!await expr(`!!deck('.deck-link')`));
 await tab('index');assert.equal(await expr(`sh('.deck-body').querySelectorAll('.deck-link').length`),2);
 await expr(`window.jumped=false;document.querySelector('[data-conversation-role=user]').scrollIntoView=()=>window.jumped=true;deck('.deck-link').click()`);assert(await expr(`window.jumped&&!sh('.ax-deck').matches(':popover-open')`));
 await short();await tab('prompt');
 await expr(`deck('input').value='验收变更';deck('textarea').value='本地模板，<b>不要发送</b>';deck('.primary').click()`);
 assert(await expr(`deck('.deck-link').textContent==='验收变更'&&!deck('b')`));
 await expr(`deck('.deck-link').click();window.copied='';Object.defineProperty(navigator,'clipboard',{configurable:true,value:{writeText:async text=>window.copied=text}});deckButton(1).click()`);
 assert(await expr(`copied==='本地模板，<b>不要发送</b>'&&initialDraft===document.querySelector('.ProseMirror').textContent&&!JSON.stringify(rpc).includes('本地模板')`));
 await shot('deck-prompts');await tab('fleet');
 const board=[{number:1,self:true,status:'inProgress',done:2,total:4,parallel:2,agents:2},{number:2,self:false,status:'completed',done:3,total:3,parallel:0,agents:0,signal:1}];
 await delta({windowBoard:board});assert(await expr(`deck('.deck-windows').innerText.includes('W02')&&sh('.deck-toast').matches(':popover-open')&&!JSON.stringify(__codexPrism.getDebugState()).includes('windowBoard')`));
 await shot('deck-fleet');await expr(`sh('.deck-toast').hidePopover()`);await delta({windowBoard:board});assert(!await expr(`sh('.deck-toast').matches(':popover-open')`));
 await delta({windowBoard:board.map((row,i)=>({...row,status:i?'failed':'completed',signal:'newboot:'+(1+i)}))});
 assert(await expr(`sh('.deck-toast').textContent.includes('W01')&&sh('.deck-toast').textContent.includes('W02')`));
 await config({astraMission:'off'});assert(await expr(`!sh('.deck-toast').matches(':popover-open')&&!deck('.deck-windows').textContent.includes('W02')&&deck('.deck-windows').textContent.includes('已关闭')`));
 await config({astraMission:'on',astraAlerts:'off'});await delta({windowBoard:board.map(row=>({...row,signal:'disabled:'+row.number}))});
 assert(await expr(`!sh('.deck-toast').matches(':popover-open')&&deck('[data-value=off]').getAttribute('aria-pressed')==='true'`));
 await config({astraAlerts:'app'});await tab('style');await expr(`deckButton(1).click();deckButton(5).click()`);await frames();assert(await expr(`__codexPrism.getConfig().astraPalette==='tide'&&__codexPrism.getConfig().astraGlass==='clear'`));
 assert(await expr(`deck('.deck-compat').innerText.includes('未识别')`));
 await delta({hostPackage:{installed:'26.1218.6710.0',comparison:'baseline'}});
 assert(await expr(`deck('.deck-compat').innerText.includes('基线一致')`));
 await delta({hostPackage:{installed:'27.100.1.0',baseline:'26.1218.6710.0',comparison:'changed'}});
 assert(await expr(`deck('.deck-compat').innerText.includes('不同于验证基线')`));
 await shot('deck-style');await short();await frames();await shot('tide-light');await config({astraPalette:'amber',astraGlass:'soft',themeOverride:'dark'});await shot('amber-dark');
 await short();await tab('usage');const day=(i,tokens)=>({start:'2026-12-'+String(i+1).padStart(2,'0'),tokens,input:tokens-12,output:12,cached:100});
 const days=Array.from({length:14},(_,i)=>day(i,2000+((i*3617)%12000)));
 const history={days,weeks:days.slice(0,12),months:days.slice(0,12),partial:false};
 await delta({usageHistory:history,usage:{threadId,inputTokens:24000,outputTokens:8000,cachedInputTokens:18000,cacheTrend:[{input:100,cached:20},{input:100,cached:80}],speed:{outputTokens:100,elapsedMs:2000,startMs:1000,endMs:3000}},primaryResetsAt:Math.floor(Date.now()/1000)+501,secondaryResetsAt:Math.floor(Date.now()/1000)+50000});
 assert(await expr(`!!sh('.ax-usage')&&sh('.deck-body').innerText.includes('50')`));await measure('usage');await shot('deck-usage');
 await config({astraPalette:'original',astraGlass:'solid'});
 for(const language of ['zh-CN','en']){
   await config({language});if(!await expr(`sh('.ax-deck').matches(':popover-open')`))await short();
   for(const [w,h] of [[986,780],[340,520]]){await resize(w,h);for(const key of ['book','index','prompt','usage','fleet','style']){await tab(key);await measure(key+'-'+w+'-'+language);if(w===340&&key==='usage')await shot('deck-narrow-'+language);}}
 }
 await resize(986,780);await tab('book');await expr(`fixtureRow('0193c332-a245-7000-8000-000000000002')`);await frames();assert(!await expr(`sh('.ax-deck').matches(':popover-open')`));
 await short();await expr(`deck('.deck-link').click()`);assert(await expr(`sh('.deck-note').textContent.includes('sidebar')`));
 await expr(`fixtureRow('${threadId}')`);await frames();await delta({mission});await config({language:'zh-CN',themeOverride:'light'});
 await expr(`__codexPrism.openStudio();sh('.d-head .act-btn').click()`);assert(await expr(`sh('.ax-deck').matches(':popover-open')&&sh('[data-page=style]').getAttribute('aria-pressed')==='true'`));
 await expr(`sh('.deck-close').click()`);
 fs.writeFileSync(path.join(folder,'deck.json'),JSON.stringify(metrics,null,2));console.log('deck:',metrics.length,'checks + storage, navigation, stale route, templates, alerts, appearance, usage');
};
