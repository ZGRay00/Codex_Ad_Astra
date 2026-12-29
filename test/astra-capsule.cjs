'use strict';
const assert = require('node:assert/strict');

// Invoked by the offline Astra browser fixture. No network or real session.
module.exports = async ({ expr, call, resize, delta, config, frames, shot, threadId, mission }) => {
  let checks = 0;
  const check = async code => {
    if (!await expr(code)) {
      const details = await expr(`['.ax-cap','.ax-cap section','.ax-cap-trigger','.capsule','.vial-box','.ComposerLayoutRoot','.run'].map(sel=>{const n=sh(sel)||document.querySelector(sel);return [sel,n?.getBoundingClientRect().toJSON(),n?.scrollWidth,n?.clientWidth]})`);
      assert.fail(`${code}: ${JSON.stringify(details)}`);
    }
    checks++;
  };
  const before = await expr(`(()=>{const c=__codexPrism.getConfig();return {width:innerWidth,height:innerHeight,draft:document.querySelector('.ProseMirror').textContent,config:{astraMission:c.astraMission,astraCapsule:c.astraCapsule,language:c.language,themeOverride:c.themeOverride}}})()`);
  const at = await expr('Date.now() - 5000');
  const basic = { threadId, turnId: 'capsule-test', startedAtMs: at - 8000, updatedAtMs: at, freshUntilMs: at + 45000,
    status: 'inProgress', waitMs: 8000, ttftMs: null, tokensPerSecond: null, compactedAtMs: at - 2500,
    sampleAtMs: at - 600, contextPct: 80, cachePct: 25, issue: 'disconnect' };
  const send = patch => delta({ capsule: { ...basic, ...patch }, mission: null, turnState: null });
  const click = async selector => { await expr(`sh('${selector}').click()`); await frames(); };
  const panel = `sh('.ax-cap')`, trigger = `sh('.ax-cap-trigger')`, visible = `${panel}.matches(':popover-open')`;
  const fits = `(()=>{const p=${panel},box=p.getBoundingClientRect(),root=document.querySelector('.ComposerLayoutRoot').getBoundingClientRect(),rail=sh('.capsule'),v=sh('.vial-box');return box.x>=0&&box.y>=0&&box.right<=innerWidth&&box.bottom<=root.top&&[p,p.querySelector('section'),rail,v].every(el=>el.scrollWidth<=el.clientWidth+1)&&${trigger}.getBoundingClientRect().top>=document.querySelector('.run').getBoundingClientRect().bottom})()`;
  const outside = () => expr(`document.querySelector('.ProseMirror').dispatchEvent(new PointerEvent('pointerdown',{composed:true,bubbles:true}))`);
  const route = async id => { await expr(`document.querySelector('#row').setAttribute('data-app-action-sidebar-thread-id','local:${id}')`); await frames(); };
  try {
    await resize(986, 780); await config({ astraMission: 'off', astraCapsule: 'on', language: 'zh-CN', themeOverride: 'light' });
    await send({ turnId: 'waiting', startedAtMs: at - 27000, updatedAtMs: at - 27000, freshUntilMs: at + 18000,
      issue: null, compactedAtMs: null, sampleAtMs: null, waitMs: 0 });
    await check(`${trigger}.hasAttribute('data-wait')&&!${trigger}.hasAttribute('data-alert')&&${trigger}.title.includes('30 秒')`);
    await check(`getComputedStyle(${trigger}.querySelector('svg')).visibility==='visible'&&${trigger}.querySelector('svg').getBoundingClientRect().width>=14`);
    await shot('monitor-wait');
    await check(`(()=>{const clock=Date.now;try{Date.now=()=>${at + 18000};document.dispatchEvent(new Event('visibilitychange'));return !${trigger}.hasAttribute('data-wait')&&!${trigger}.title.includes('30 秒')}finally{Date.now=clock}})()`);
    await send({});
    await check(`!document.querySelector('.ax-mission')&&${trigger}.title.includes('断连')&&${trigger}.getAttribute('aria-expanded')==='false'`);
    await expr(`${trigger}.focus()`);
    for (const type of ['keyDown', 'keyUp']) await call('Input.dispatchKeyEvent', { type, key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, text: type === 'keyDown' ? '\r' : '' });
    await frames();
    await check(`${visible}&&${panel}.getAttribute('role')==='dialog'&&${panel}.getRootNode().activeElement===sh('.ax-cap-pin')`);
    await check(`${panel}.innerText.includes('余量不足')&&${panel}.innerText.includes('命中偏低')&&${panel}.querySelectorAll('dd')[2].innerText==='不可用'`);
    await check(fits); await shot('capsule-request');
    await outside(); await check(`!${visible}`);
    await click('.ax-cap-trigger'); await click('.ax-cap-pin'); await outside();
    await check(`${visible}&&sh('.ax-cap-pin').getAttribute('aria-pressed')==='true'`);
    await send({ status: 'completed', updatedAtMs: at + 1000, waitMs: 9000, ttftMs: 482, issue: 'rateLimit' });
    await check(`${panel}.innerText.includes('482 ms')&&${panel}.innerText.includes('限流')&&${panel}.querySelector('dd').innerText==='9.00 s'`);
    await check(`!JSON.stringify(__codexPrism.getDebugState()).includes('capsule-test')`);
    await send({}); await check(`!${panel}.innerText.includes('断连')&&!${panel}.innerText.includes('482 ms')`);
    await send({ threadId: threadId.slice(0,-1) + '2' }); await check(`!${trigger}.hasAttribute('data-alert')`);
    await send({ freshUntilMs: at - 1 }); await check(`${panel}.innerText.includes('暂无本轮数据')`);
    await send({ turnId: 'capsule-test-next', startedAtMs: at + 1000, updatedAtMs: at + 2000, issue: 'auth', cachePct: 98, contextPct: 22, sampleAtMs: at + 1600 });
    await config({ language: 'en', themeOverride: 'dark' });
    await check(`${visible}&&${panel}.innerText.includes('Auth or permission')&&${panel}.innerText.includes('Unavailable')&&!${panel}.innerText.includes('Low headroom')`);
    for (const w of [986, 900, 760, 640, 520, 420, 340]) { await resize(w, w === 340 ? 520 : 780); await check(fits); }
    await shot('capsule-pinned-en');
    await expr(`sh('.ax-cap-pin').focus()`);
    for (const type of ['keyDown','keyUp']) await call('Input.dispatchKeyEvent', { type, key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
    await frames(); await check(`!${visible}&&${trigger}.getRootNode().activeElement===${trigger}`);
    await click('.ax-cap-trigger'); await click('.ax-cap-pin');
    await route(threadId.slice(0,-1) + '2');
    await check(`!${visible}&&!${trigger}.hasAttribute('data-alert')&&!${panel}.textContent.includes('Auth or permission')`);
    await route(threadId); await config({ astraCapsule: 'off' });
    await check(`!${trigger}&&!${panel}&&!!sh('.vial-box')&&!!sh('.deck-trigger')`);
    await config({ astraMission: 'on', astraCapsule: 'on' });
    await delta({ mission, turnState: null, capsule: { ...basic, turnId: 'wrong-turn' } });
    await check(`!${trigger}.hasAttribute('data-alert')&&${trigger}.getRootNode().querySelectorAll('.ax-cap').length===1`);
    await check(`document.querySelector('.ProseMirror').textContent===${JSON.stringify(before.draft)}`);
  } finally {
    await route(threadId);
    await expr(`if(sh('.ax-cap')?.matches(':popover-open'))sh('.ax-cap-close').click()`);
    await delta({ mission, turnState: null, capsule: null });
    await config(before.config); await resize(before.width, before.height);
  }
  return { checks };
};
