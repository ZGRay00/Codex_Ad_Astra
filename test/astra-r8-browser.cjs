'use strict';
// Offline visual contract test. No existing window, TCP port, session file or daemon.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { pathToFileURL } = require('node:url');
const bundle = require('../src/daemon/bundle.cjs');
const { getDefaultConfig } = require('../src/config/schema.cjs');
const target = path.resolve(process.argv[2] || '.r8-proof/visual');
fs.mkdirSync(target, { recursive:true });
const profile = fs.mkdtempSync(path.join(target, 'profile-'));
const chrome = spawn(process.env.CHROME_BIN || 'C:/Program Files/Google/Chrome/Application/chrome.exe', [
  '--headless=new', '--no-first-run', '--no-default-browser-check', '--disable-background-networking',
  '--disable-sync', '--disable-extensions', '--disable-component-update', '--host-resolver-rules=MAP * ~NOTFOUND',
  '--remote-debugging-pipe', '--user-data-dir=' + profile, 'about:blank',
], { stdio:['ignore','ignore','ignore','pipe','pipe'] });
let serial = 0, buffer = '', sessionId;
const pending = new Map(), errors = [], report = [];
const timeout = setTimeout(() => { console.error('renderer timeout'); process.exitCode = 1; chrome.kill(); }, 60000);
chrome.on('exit', code => { clearTimeout(timeout); if (code !== 0 || !finished) process.exitCode = 1; });
let finished = false;
chrome.stdio[4].setEncoding('utf8').on('data', chunk => {
  const parts = (buffer + chunk).split('\0'); buffer = parts.pop();
  for (const part of parts) {
    const msg = JSON.parse(part);
    if (msg.method === 'Runtime.exceptionThrown') errors.push(msg.params.exceptionDetails.exception?.description);
    const waiter = pending.get(msg.id);
    if (!waiter) continue;
    pending.delete(msg.id);
    if (msg.error) waiter.reject(new Error(msg.error.message)); else waiter.resolve(msg.result);
  }
});
function call(method, params = {}) {
  return new Promise((resolve, reject) => {
    const id = ++serial;
    pending.set(id, {resolve, reject});
    chrome.stdio[3].write(JSON.stringify({id, sessionId, method, params})+'\0');
  });
}
async function expr(expression) {
  const {result,exceptionDetails} = await call('Runtime.evaluate', {expression, returnByValue:true, awaitPromise:true});
  if (exceptionDetails) throw Error(exceptionDetails.exception?.description || exceptionDetails.text);
  return result.value;
}
async function frames() {
  await expr('document.fonts.ready.then(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>r(true)))))');
}
async function config(patch) { assert.equal(await expr(bundle.buildConfigDeltaExpression(patch)), true); await frames(); }
async function resize(width,height) {
  await call('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:false}); await frames();
}
async function shot(name) {
  const {data} = await call('Page.captureScreenshot',{format:'png'});
  fs.writeFileSync(path.join(target, name + '.png'), Buffer.from(data,'base64'));
}
async function media(name, value) {
  await call('Emulation.setEmulatedMedia',{features:name ? [{name,value}] : []}); await frames();
}
function inspect() {
  const q = s => document.querySelector(s);
  const css = s => getComputedStyle(q(s));
  const ctx = document.createElement('canvas').getContext('2d',{willReadFrequently:true});
  function pixel(value) {
    ctx.clearRect(0,0,1,1); ctx.fillStyle=value; ctx.fillRect(0,0,1,1);
    return [...ctx.getImageData(0,0,1,1).data];
  }
  const lum = a => a.slice(0,3).reduce((sum,x,i) => {
    const s=x/255; return sum+[.2126,.7152,.0722][i]*(s<=.04045?s/12.92:((s+.055)/1.055)**2.4);
  },0);
  function ratio(fg,bg) {
    const back=pixel(bg), front=pixel(fg);
    if (back[3] !== 255) throw Error('opaque reference required: '+bg);
    const a=lum(front.map((c,i)=>c*front[3]/255+back[i]*(1-front[3]/255))), b=lum(back);
    return +((Math.max(a,b)+.05)/(Math.min(a,b)+.05)).toFixed(3);
  }
  const main=css('main').backgroundColor;
  const probes=[...document.querySelectorAll('.probes :is(pre,code,p,h2):not([id])')];
  return {
    aligned:(()=>{
      const btn=q('#section button'),mark=getComputedStyle(btn,'::after'),b=btn.getBoundingClientRect(),arrow=q('#section svg').getBoundingClientRect(),label=q('#section span').getBoundingClientRect();
      return mark.pointerEvents==='none' && mark.alignSelf==='center' && mark.height==='2px' && parseFloat(mark.width)>80 &&
        Math.abs(b.top+b.height/2-arrow.top-arrow.height/2)<.6 && Math.abs(arrow.top+arrow.height/2-label.top-label.height/2)<.6 &&
        btn.contains(document.elementFromPoint(b.right-12,b.top+b.height/2)) && b.height===25 &&
        ['#nativeProject','#project','#legacyProject','#section','#menu'].every(s=>css(s).backgroundImage==='none');
    })(),
    phase:document.documentElement.dataset.cxPrismAstra,
    palette:document.documentElement.dataset.cxPrismAstraPalette,
    glass:document.documentElement.dataset.cxPrismAstraGlass,
    body:main, accent:css('#body a').color, selected:css('#a').backgroundColor,
    fonts:['#title','#body','#codebar','#project','#fence','#legacyProject','#result'].map(s=>css(s).fontFamily.split(',')[0]),
    alpha:['nav','#b','[data-cx-prism-composer]','#tool','[data-testid="user-message"]'].map(s=>pixel(css(s).backgroundColor)[3]),
    ratios:[ratio(css('#body').color,main),ratio(css('#body a').color,main),ratio(css('#fence').color,css('#fence').backgroundColor),
      ratio(css('#terminal').color,css('#terminal').backgroundColor), ratio(css('#a').color,css('#a').backgroundColor),
      ratio(css('#a time').color,css('#a').backgroundColor), ratio(css('#codebar').color,css('#codebar').backgroundColor)],
    frames:['#tool','#code','#legacyTool','#legacyFence'].map(s=>css(s).boxShadow!=='none'),
    terminal:css('#legacyTerminal').backgroundColor === css('#terminal').backgroundColor,
    controls:[css('#copy').backgroundColor, css('.run').backgroundColor, css('#menu').backgroundImage],
    probes:probes.filter(e=>{const c=getComputedStyle(e);return c.color!=='rgb(12, 34, 56)' || c.backgroundColor!=='rgb(239, 241, 243)' || c.fontFamily!=='serif' || c.boxShadow!=='none';}).map(e=>e.outerHTML),
    preserved:css('#inlineSyntax').backgroundColor==='rgb(24, 24, 24)' && css('#inlineSyntax').color==='rgb(237, 237, 237)',
    sky:window.sky===q('.ax-sky') && !sky.hidden && document.querySelectorAll('.ax-sky').length===1,
    overflow:['body','main','.timeline','article','.ComposerLayoutRoot'].filter(s=>q(s).scrollWidth>q(s).clientWidth+1),
    network:performance.getEntriesByType('resource').filter(e=>/^https?:/.test(e.name)).length,
  };
}
(async()=>{
  const {targetId}=await call('Target.createTarget',{url:'about:blank'});
  ({sessionId}=await call('Target.attachToTarget',{targetId,flatten:true}));
  await call('Page.enable'); await call('Runtime.enable'); await call('Page.bringToFront');
  await call('Network.enable'); await call('Network.setBlockedURLs',{urls:['http://*','https://*','ws://*','wss://*']});
  const url=pathToFileURL(path.resolve(__dirname,'astra-r8.html')).href;
  await call('Page.navigate',{url});
  for(let i=0;i<100;i++) {
    if(await expr(`location.href===${JSON.stringify(url)} && document.readyState==='complete' && !!document.querySelector('#a')`)) break;
    await new Promise(r=>setTimeout(r,25));
  }
  await resize(1440,920);
  const cfg={...getDefaultConfig(), language:'zh-CN', workspaceSkin:'astra'};
  await expr(bundle.buildFullMountExpression(bundle.loadRuntimeAssets(cfg),cfg,{available:false,projects:[]})); await frames();
  await expr(`window.q=s=>document.querySelector(s);window.css=s=>getComputedStyle(q(s));window.sky=q('.ax-sky');true`);
  // Desktop 26.1218 puts the app scroll marker on the conversation itself.
  // Reproduce the host's explicit paragraph/row fonts without a real user session.
  await expr(`(()=>{
    const host=q('.timeline'); host.setAttribute('data-mcp-app-scroll-host','');
    host.setAttribute('data-pip-anchor-host','codex-main-thread');
    host.insertAdjacentHTML('beforeend','<div id="nativeTurn" data-transcript-key="test"><div data-history-message-id="test"><div data-user-message-bubble><div class="text-size-chat"><div class="MarkdownRoot-fixture"><p class="markdown-prose-text">UTC 输入</p></div></div></div><div data-final-response><div class="MarkdownRoot-fixture"><p class="markdown-prose-text">UTC 输出</p></div></div></div></div><div id="embedded" data-mcp-app-scroll-host><div data-transcript-key="other"><div class="MarkdownRoot-fixture"><p class="markdown-prose-text">Embedded</p></div></div></div>');
    const style=document.createElement('style');style.id='hostType';style.textContent='.MarkdownRoot-fixture,.MarkdownRoot-fixture p{font:430 14px/22.75px system-ui} [data-thread-title-trigger]{font-size:14px}';document.head.append(style);
    q('#a [data-thread-title-trigger]').innerHTML='<span data-thread-title>极轨遥测校验</span>';
  })()`);
  for (const [astraFont,astraDensity,face,size] of [['astra','normal','AX-JB',15],['serif','relaxed','Georgia',16],['system','compact','system-ui',14]]) {
    await config({astraFont,astraDensity});
    const type=await expr(`['[data-final-response] p','[data-user-message-bubble] p','.ProseMirror','#fence','#embedded p','[data-thread-title]'].map(s=>[css(s).fontFamily.split(',')[0],css(s).fontSize,css(s).fontWeight,css(s).lineHeight])`);
    assert.deepEqual(type.map(x=>x[0]),[face,face,face,'AX-JB','system-ui','AX-JB']);
    assert.deepEqual(type.map(x=>x[1]).slice(0,2),[size+'px',(size-1)+'px']);
    assert.deepEqual(type[4],['system-ui','14px','430','22.75px']);
    assert.equal(type[5][1],'13px');
    if(astraFont==='astra')assert.deepEqual(type[0].slice(2),['450','24.75px']);
  }
  await config({astraFont:'astra',astraDensity:'normal'});
  await expr(`q('#nativeTurn').remove();q('#embedded').remove();q('#hostType').remove();q('.timeline').removeAttribute('data-mcp-app-scroll-host');q('.timeline').removeAttribute('data-pip-anchor-host');true`);
  for(const themeOverride of ['light','dark']) for(const astraPalette of ['original','tide','amber']) {
    for(const astraGlass of ['solid','soft','clear']) {
      await config({themeOverride,astraPalette,astraGlass});
      const r=await expr(`(${inspect})()`); report.push(r);
      const info=JSON.stringify(r);
      assert(r.aligned,'Sidebar line or native control geometry changed: '+info);
      assert.deepEqual([r.phase,r.palette,r.glass],[themeOverride==='light'?'lunar':'starfield',astraPalette,astraGlass],info);
      assert.deepEqual(r.fonts,['AX-Tektur','AX-JB','AX-Saira','AX-Tektur','AX-JB','AX-Tektur','AX-JB'],info);
      assert.deepEqual(r.controls,['rgb(221, 221, 221)','rgb(51, 51, 51)','none'],info);
      assert.deepEqual(r.probes,[],info);assert(r.preserved && r.sky && r.frames.every(Boolean) && r.terminal && !r.network,info);
      assert.deepEqual(r.overflow,[],info); assert(r.ratios.every(x=>x>=4.5),info);
      assert(r.alpha.every(x=>astraGlass==='solid'?x===255:astraGlass==='soft'?x>=216&&x<=235:x>=170&&x<=207),info);
      if(astraGlass==='clear') await shot(r.phase+'-'+r.palette);
    }
  }
  assert(await expr(`(()=>{const h=q('#section'),b=h.firstElementChild,s=b.firstElementChild;const original=s.textContent;h.style.width='116px';s.textContent='Projects / 项目与工作空间';const safe=b.scrollWidth<=b.clientWidth+1 && s.scrollWidth>s.clientWidth && b.getBoundingClientRect().height===25;h.style.width='';s.textContent=original;return safe})()`));
  await media('forced-colors','active');assert(await expr(`getComputedStyle(q('#section button'),'::after').content==='none'`));await media();
  for(const key of ['body','accent','selected']) assert.equal(new Set(report.map(r=>r[key])).size,6,key);
  const motion=await expr(`(()=>{q('#a').removeAttribute('data-app-action-sidebar-thread-active');q('#b').setAttribute('aria-selected','true');
    void q('#b').offsetWidth;return q('#b').getAnimations().map(x=>x.transitionProperty)})()`);
  assert(motion.includes('background-size'),String(motion));
  await expr(`Promise.all(q('#b').getAnimations().map(a=>a.finished)).then(()=>true)`);
  assert(await expr(`css('#b').backgroundSize==='6px 100%' && css('#b').backgroundColor!==css('#a').backgroundColor`));
  await expr(`q('#archive').setAttribute('aria-current','page');q('#b').setAttribute('aria-selected','false');true`);
  await frames(); assert(await expr(`css('#archive').backgroundColor!==css('#a').backgroundColor`));
  const before=await expr(`css('.ComposerLayoutRoot').boxShadow`);
  await expr(`q('.ProseMirror').focus()`); await frames();
  await expr(`Promise.all(q('.ComposerLayoutRoot').getAnimations().map(a=>a.finished)).then(()=>true)`);
  assert.notEqual(await expr(`css('.ComposerLayoutRoot').boxShadow`),before); await shot('focus');
  await expr(`q('.ProseMirror').blur();q('summary').click()`); assert(!await expr(`q('details').open`));
  await expr(`q('summary').click();q('#copy').focus()`); assert(await expr(`document.activeElement===q('#copy')`));
  const still=`['#a','#b','.ComposerLayoutRoot'].every(s=>css(s).transitionDuration.split(',').every(x=>parseFloat(x)===0))`;
  for(const [key,value] of [['motionLevel','subtle'],['motionLevel','off'],['performanceMode','performance'],['astraOrbit','off']]) {
    await config({[key]:value}); assert(await expr(still),key); await config({[key]:cfg[key]});
  }
  await media('prefers-reduced-motion','reduce'); assert(await expr(still+' && sky.hidden'));
  await media('forced-colors','active'); assert(await expr(still+` && sky.hidden && css('.cx-prism-astra-plate').display==='none' && css('#archive').outlineStyle==='solid'`));
  await expr(`q('#a').setAttribute('data-app-action-sidebar-thread-active','true');q('#archive').setAttribute('aria-current','false');true`);
  await media('prefers-reduced-transparency','reduce'); assert((await expr(`(${inspect})()`)).alpha.every(x=>x===255));
  await media();await resize(360,680);assert.deepEqual((await expr(`(${inspect})()`)).overflow,[]);await shot('narrow');
  await config({astraPalette:'__proto__',astraGlass:'unexpected'});
  assert(await expr(`document.documentElement.matches('[data-cx-prism-astra-palette="original"][data-cx-prism-astra-glass="solid"]')`));
  assert(await expr(bundle.buildTeardownExpression()));
  assert(await expr(`!q('.ax-sky,[data-cx-prism-astra-palette],[data-cx-prism-astra-glass],[data-cx-prism-astra-motion]')`));
  assert.deepEqual(errors,[]);
  fs.writeFileSync(path.join(target,'visual.json'),JSON.stringify({report,motion,errors},null,2));
  console.log('Astra R8:',report.length,'configurations; minimum sampled contrast:',Math.min(...report.flatMap(r=>r.ratios)), 'selection:',motion,'controls, motion, accessibility, lifecycle passed');
  finished=true;
})().catch(e=>{console.error(e,errors);process.exitCode=1}).finally(()=>{sessionId=undefined;void call('Browser.close')});
