// Uses the offline CDP pipe in astra-browser.cjs. No real host or settings files.
const assert = require('node:assert/strict');
module.exports = async function checkStudio({expr, call, config, frames, shot, resize}) {
  const names = ['lunar','starfield','rhine','stasis','monochrome','cathode'];
  const backgrounds = ['#f3f1e8','#111317','#f2ecdf','#161615','#f6f6f6','#131313'];
  const saved = await expr('__codexPrism.getConfig()');
  const initial = {themeOverride:'light',language:'zh-CN',astraPhase:'auto',astraSchedule:'off',astraDay:'lunar',astraNight:'starfield',
    astraDayHour:7,astraNightHour:19,astraFont:'astra',astraDensity:'normal',astraIntro:'off',astraPalette:'original',
    astraPath:'orbit',astraSpeed:100,astraStars:100,astraOrbit:'on',astraGlow:'on',astraRipple:'on',motionLevel:'ultra',performanceMode:'balanced'};
  const open = async page => {await expr(`__codexPrism.openAstraStudio('${page}');true`); await frames();
    assert(await expr(`sh('.ax-studio')?.matches(':modal') && sh('.ax-studio [aria-current]').dataset.page==='${page}'`));};
  const d = s => `sh('.ax-studio ${s}')`;
  const click = s => expr(`${d(s)}.click();true`);
  const input = (key,value) => expr(`(()=>{const node=${d(`[name="${key}"]`)};if(node.disabled)return false;
    if(node.type==='checkbox')node.click();else{node.value=${JSON.stringify(value)};node.dispatchEvent(new Event('input',{bubbles:true}))}return true})()`);
  const esc = async () => {for(const type of ['keyDown','keyUp'])await call('Input.dispatchKeyEvent',{type,key:'Escape',code:'Escape',windowsVirtualKeyCode:27});await frames()};
  const count = () => expr(`rpc.filter(m=>m.action==='updateConfig').length`);
  const preview = () => expr(`${d('.as-sim')}.dataset.phase`);
  const layout = () => expr(`(()=>{const dialog=sh('.ax-studio'),r=dialog.getBoundingClientRect();
    return r.left>=0 && r.top>=0 && r.right<=innerWidth && r.bottom<=innerHeight && [dialog,...dialog.querySelectorAll('.as-head,.as-nav,.as-body,.as-controls,.as-preview,.as-foot')].every(e=>e.scrollWidth<=e.clientWidth+1)})()`);
  await resize(1280,820); await config(initial);
  assert(!await expr(`!!sh('.ax-intro')`));
  await open('sky');assert(await input('astraGlow'));assert(await input('astraRipple'));await frames();
  assert(await layout());await shot('sky-switches');await click('.as-apply');await frames();
  assert.deepEqual(await expr(`rpc.filter(m=>m.action==='updateConfig').at(-1).patch`),{astraGlow:'off',astraRipple:'off'});
  assert.equal(await expr('__codexPrism.getConfig().astraOrbit'),'on');
  await config(initial);await open('phase'); const before=await count();
  await shot('r14-studio');
  for(const [i,key] of names.entries()) {
    await click(`button[data-phase="${key}"]`);
    assert.equal(await preview(),key);
    assert.equal(await expr(`getComputedStyle(${d('.as-sim')}).getPropertyValue('--ax-bg').trim()`),backgrounds[i]);
    assert.equal(await expr('document.documentElement.dataset.cxPrismAstraPhase'),'lunar');
  }
  await click('[data-page="sky"]');
  assert(await input('astraPath','wave'));assert(await input('astraSpeed',165));assert(await input('astraStars',0));
  assert(await expr(`${d('.as-sim')}.hasAttribute('data-live') && ${d('.as-sim svg path')}.getAttribute('d')===''`));
  await call('Emulation.setEmulatedMedia',{features:[{name:'prefers-reduced-motion',value:'reduce'}]});await frames();
  assert(!await expr(`${d('.as-sim')}.hasAttribute('data-live')`));
  await call('Emulation.setEmulatedMedia',{features:[]}); await frames();
  await click('[data-page="type"]');assert(await input('astraFont','serif'));assert(await input('astraDensity','relaxed'));
  await click('[data-page="phase"]'); assert.equal(await preview(),'cathode');
  assert.equal(await count(),before);await shot('r14-cathode-draft');await esc();
  assert(!await expr(`!!sh('.ax-studio')`));assert.equal(await count(),before);
  assert.equal(await expr(`__codexPrism.getConfig().astraFont`),'astra');
  await open('schedule'); assert(await input('astraSchedule')); assert(await input('astraDayHour',19));
  assert(await expr(`${d('.as-apply')}.disabled`));
  assert(await input('astraNightHour',7)); assert(await input('astraDay','rhine')); assert(await input('astraNight','stasis'));
  for (const [h,expected] of [[6,'rhine'],[7,'stasis'],[18,'stasis'],[19,'rhine'],[0,'rhine']]) {
    assert(await input('preview',h)); assert.equal(await preview(),expected);
  }
  await shot('r14-schedule'); assert.equal(await count(),before);
  await click('.as-apply'); await frames(); assert.equal(await count(),before+1);
  assert.deepEqual(await expr(`rpc.filter(m=>m.action==='updateConfig').at(-1).patch`),
    {astraSchedule:'on',astraDayHour:19,astraNightHour:7,astraDay:'rhine',astraNight:'stasis'});
  await open('phase'); await click('button[data-phase="monochrome"]'); await click('[data-page="type"]');
  assert(await input('astraFont','serif'));assert(await input('astraDensity','relaxed'));await click('.as-apply');await frames();
  assert(await expr(`__codexPrism.getConfig().astraSchedule==='off' && document.documentElement.dataset.cxPrismAstraPhase==='monochrome' &&
    getComputedStyle(document.querySelector('.markdown')).fontFamily.includes('Georgia') && getComputedStyle(document.querySelector('.markdown code')).fontFamily.includes('AX-JB')`));
  for (const [i,key] of names.entries()) {
    await config({astraPhase:key,astraPath:['orbit','wave','drift'][i%3]});
    const result=await expr(`(()=>{const root=document.documentElement,d=root.dataset;return [d.cxPrismAstraPhase,d.cxPrismAstra,d.cxPrismTheme,getComputedStyle(root).getPropertyValue('--ax-bg').trim(),document.querySelectorAll('canvas.ax-sky').length]})()`);
    assert.deepEqual(result,[key,i%2?'starfield':'lunar',i%2?'dark':'light',backgrounds[i],1]);
    if(i>=2)await shot(`r14-phase-${key}`);
  }
  await config({...initial,language:'en'}); await open('phase'); assert.equal(await expr(`${d('.as-apply')}.textContent`),'Apply');
  for(const [w,h] of [[986,780],[740,610],[640,560],[340,520],[320,420]]) {
    await resize(w,h);
    for(const page of ['phase','schedule','type','sky']) {
      await click(`[data-page="${page}"]`);await frames();assert(await layout(),`horizontal overflow: ${page} ${w}x${h}`);
      if(w===340 && page==='phase')await shot('r14-narrow-en');
    }
  }
  await resize(986,780); await click('[data-page="modules"]');
  assert(await expr(`!!${d('.ax-modules')}?.childElementCount`)); await esc();
  // Separate in-memory instance to test a fresh startup, without a real remount or saved preference.
  const start=`(()=>{const shadow=document.querySelector('#codex-prism-host').shadowRoot;
    window.introProbe=AstraStudio.create({shadow,config:()=>({...__codexPrism.getConfig(),astraIntro:'on'}),lang:()=> 'en',resync(){}});
    introProbe.refresh();return !!sh('.ax-intro')?.open})()`;
  assert(await expr(start));await frames();await shot('r14-intro');
  assert(await expr(`sh('.ax-intro button').click();introProbe.refresh();!sh('.ax-intro')`));
  await expr('introProbe.destroy()');
  await call('Emulation.setEmulatedMedia',{features:[{name:'forced-colors',value:'active'}]});await frames();
  assert(!await expr(start));await expr('introProbe.destroy();delete window.introProbe');
  await call('Emulation.setEmulatedMedia',{features:[]});await frames();
  await config(Object.fromEntries(Object.keys(initial).map(k=>[k,saved[k]])));
  assert.equal(await expr(`performance.getEntriesByType('resource').filter(r=>/^https?:/.test(r.name)).length`),0);
  return {phases:names.length,layouts:20,scheduled:true,draftIsolation:true};
};
