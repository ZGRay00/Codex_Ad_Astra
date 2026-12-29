'use strict';
const assert=require('node:assert/strict');
module.exports=async({expr,call,resize,frames,shot,mount,cfg,tel})=>{
  const saved=await expr('__codexPrism.getConfig()');
  const apply=async c=>{assert((await mount(c,tel)).mounted);await frames();};
  await resize(986,780);await apply({...cfg,language:'zh-CN'});
  await expr(`document.querySelector('.ProseMirror').focus()`);
  for(const type of ['keyDown','keyUp'])await call('Input.dispatchKeyEvent',{type,key:'P',code:'KeyP',modifiers:9,windowsVirtualKeyCode:80});
  await frames();assert(await expr(`sh('.ax-studio')?.open`),'Alt+Shift+P');
  await expr(`sh('.ax-studio [data-page=modules]').click()`);await frames();await shot('r15-modules');
  for(const width of [986,340]){
    await resize(width,620);
    assert(await expr(`['.ax-modules','.ax-switches','.ax-studio','.as-nav'].every(s=>sh(s).scrollWidth<=sh(s).clientWidth+1)`),'module layout '+width);
  }
  await expr(`sh('[data-module=astraDeck]').click();sh('[data-module=astraOrbit]').click();sh('[data-module=astraGlow]').click();sh('[data-module=astraRipple]').click();sh('.ax-module-save').click()`);
  assert(await expr(`sh('[data-module=astraLibrary]').disabled`));
  assert.deepEqual(await expr('rpc.at(-1).patch'),{astraDeck:'off',astraOrbit:'off',astraGlow:'off',astraRipple:'off'});
  await apply({...cfg,astraDeck:'off',astraOrbit:'off',astraGlow:'off',astraRipple:'off'});
  assert(await expr(`sh('.ax-studio').open&&sh('[data-module=astraDeck]')&&!sh('.deck-trigger')&&!window.__cxWorkbench&&!document.querySelector('.ax-sky')`));
  await expr(`sh('[data-module=astraDeck]').click();sh('.ax-module-save').click()`);
  assert.deepEqual(await expr('rpc.at(-1).patch'),{astraDeck:'on'});
  await apply(cfg);await expr(`__codexPrism.openAstraStudio('modules');sh('.ax-studio').dispatchEvent(new Event('cancel',{cancelable:true}))`);
  await resize(986,780);
  const off={...cfg,astraOrbit:'off',astraGlow:'off',astraRipple:'off',astraMission:'off',astraCapsule:'off',smoothCaret:'off',vialModule:'off',motionLevel:'off',
    astraFocus:'off',astraDrafts:'off',astraReading:'off',astraImages:'off',astraFleet:'off',astraOrganizer:'off',astraUsage:'off',astraLibrary:'off',astraOutline:'off',astraPrompts:'off'};
  await apply(off);
  assert(await expr(`!window.__cxAstraMeter&&!window.__cxAstraDock&&!window.AstraCapsule&&!window.AstraFlow&&!window.AstraUsage&&!window.AstraOrganizer&&!window.__cxMotionEngine&&!window.__cxSmoothCaret&&!window.__cxVialCore&&!sh('.vial-box').offsetWidth`));
  await expr(`sh('.deck-trigger').click()`);await frames();
  assert.deepEqual(await expr(`Array.from(sh('.ax-deck nav').children,b=>b.dataset.page)`),['tools','style']);
  await expr(`sh('.deck-close').click()`);
  const features=['astraFocus','astraDrafts','astraReading','astraImages','astraFleet','astraOrganizer','astraUsage','astraLibrary','astraOutline','astraPrompts','astraMission','astraCapsule','astraOrbit','astraGlow','astraRipple','smoothCaret','vialModule'];
  for(const [i,key] of features.entries()){
    await apply({...off,[key]:'on'});
    assert.equal(await expr(`!!document.querySelector('.ax-sky')`),['astraOrbit','astraGlow','astraRipple'].includes(key),key);
    assert(await expr(`document.querySelectorAll('#codex-prism-host').length===1&&!!sh('.deck-trigger')&&!!window.AstraFlow===${i<4}`),key);
    await expr(`sh('.deck-trigger').click();for(const b of [...sh('.ax-deck nav').children])sh('.ax-deck nav [data-page='+b.dataset.page+']').click();sh('.deck-close').click();true`);
    await frames();
  }
  await apply({...off,workspaceSkin:'classic',rippleMode:'off',mascot:'off'});
  assert(await expr('!window.AstraStudio&&!window.__cxDualMascotRig&&!window.__cxRippleHost&&!window.__cxSmoothCaret&&!window.__cxVialCore'));
  await apply(saved);assert(await expr('!!window.AstraStudio&&!!sh(".ax-cap-trigger")'));
  return {singleFeatures:features.length,hotkey:true,restore:true,minimal:true};
};
