'use strict';
const assert = require('node:assert/strict');
// Reuse the home composer: Dot has neither a local rollout ID nor a Codex timeline.
module.exports = async ({expr,config,frames,shot}) => {
  await expr(`const dotRoot=document.createElement('div'),dotBottom=document.querySelector('.bottom');
    dotRoot.className='messaging-root messaging-embedded';home.before(dotRoot);home.remove();
    dotRoot.innerHTML=\`<style>
      .messaging-root{--color-background-primary:white;--color-text-primary:#1a1c1f;--codex-row-hover:#242424;background:var(--color-background-primary);color:var(--color-text-primary);display:flex;flex-direction:column;flex:1}
      .thread-pane{background:var(--color-background-primary);flex:1;display:flex;flex-direction:column}
      .messages-scroll{flex:1}.message-list{width:min(100%,736px);margin:auto}
      .message-bubble{width:fit-content;max-width:88%;margin:8px 0;background:var(--codex-row-hover);color:var(--color-text-primary);border-radius:18px;padding:10px 16px}
      .self .message-bubble{margin-left:auto}.timestamp-divider{text-align:center;padding:35px 0 12px;color:var(--color-text-secondary)}
    </style><div class="thread-pane"><div class="messages-scroll" data-mcp-app-scroll-host><div class="message-list">
      <div class="timestamp-divider">今天 14:26</div>
      <div class="message-row" data-dot-message><div class="message-bubble"><div class="message-text" data-dot-selectable-message>你好，我是 Dot。今天从哪里开始？</div></div></div>
      <div class="message-row self"><div class="message-bubble"><div class="message-text">一起检查今天的观测计划。</div></div></div>
      <div hidden data-mcp-app-scroll-host><div class="message-bubble" style="background:#abc"></div></div>
    </div></div></div>\`;
    dotRoot.style.cssText='--color-text-secondary:rgba(26,28,31,.65);--color-background-primary:white';
    dotRoot.after(dotBottom);dotBottom.setAttribute('data-dot-composer','');
    window.dispatchEvent(new Event('resize'));true`);
  for(const astraPhase of ['starfield','lunar','rhine','stasis','monochrome','cathode']) {
    await config({astraPhase,astraSchedule:'off'});
    const result=await expr(`(()=>{const cs=n=>getComputedStyle(n),q=s=>dotRoot.querySelector(s),contrast=n=>{
      const lum=c=>c.match(/[0-9.]+/g).slice(0,3).map(v=>v/255).reduce((a,v,i)=>a+[.2126,.7152,.0722][i]*(v<=.04045?v/12.92:((v+.055)/1.055)**2.4),0);
      const x=lum(cs(n).backgroundColor),y=lum(cs(n.firstElementChild).color);return (Math.max(x,y)+.05)/(Math.min(x,y)+.05)};
      return {phase:document.documentElement.dataset.cxPrismAstraPhase,ratios:[...dotRoot.querySelectorAll('.message-row .message-bubble')].map(contrast),
       clear:[dotRoot,q('.thread-pane')].every(n=>cs(n).backgroundColor==='rgba(0, 0, 0, 0)'),
       time:cs(q('.timestamp-divider')).getPropertyValue('--color-text-secondary')===cs(dotRoot).getPropertyValue('--ax-ink2'),
       clean:!document.querySelector('.cx-prism-project-overview,[data-ax-home]')&&!sh('.vial-box').offsetWidth&&!!sh('.icon-btn').offsetWidth,
       nested:cs(q('[hidden] .message-bubble')).backgroundColor==='rgb(170, 187, 204)'};})()`);
    assert(result.phase===astraPhase&&result.ratios.length===2&&result.ratios.every(v=>v>=4.5&&v<=21)&&result.clean&&result.clear&&result.time&&result.nested,JSON.stringify(result));
    if(['starfield','lunar'].includes(astraPhase))await shot('dot-'+astraPhase);
  }
  await expr(`dotRoot.before(dotBottom);dotRoot.remove();dotBottom.removeAttribute('data-dot-composer');window.dispatchEvent(new Event('resize'));true`);await frames();
  assert(await expr(`!!document.querySelector('.cx-prism-project-overview')&&!!sh('.vial-box').offsetWidth`));
  console.log('Dot: 6 phases, incoming/outgoing contrast, narrow HUD, nested app and home restore passed');
};
