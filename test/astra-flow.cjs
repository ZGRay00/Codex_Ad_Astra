'use strict';
// Runs in the existing isolated astra-shell renderer. Synthetic text and pixels only.
const assert = require('node:assert/strict');
module.exports = async ({expr,call,resize,delta,config,frames,shot,threadId}) => {
  let checks = 0;
  const row2 = '0193c332-a245-7000-8000-000000000099';
  const test = code => expr(`(async f=>{${code}})(window.axTest)`);
  const check = async (code,why) => { assert(await test('return !!('+code+')'),why); checks++; };
  const settle = async () => { await frames(); await frames(); };
  const saved = () => test('await new Promise(r=>setTimeout(r,320))');
  const insert = text => call('Input.insertText',{text});
  const restore = await expr(`(()=>{const c=__codexPrism.getConfig();return {width:innerWidth,height:innerHeight,options:{language:c.language,themeOverride:c.themeOverride,astraFocus:c.astraFocus,astraDrafts:c.astraDrafts,astraImages:c.astraImages,astraReading:c.astraReading}}})()`);
  await resize(986,780); await config({language:'zh-CN',themeOverride:'light'});
  await expr(`window.axTest = (()=>{
    const q=s=>document.querySelector(s), old=q('.ProseMirror'), box=old.closest('[class*="ComposerLayoutRoot"]');
    const row=q('#row'), key='codex-prism:astra:drafts:v1', area=q('[data-app-action-timeline-scroll]');
    const f={q,old,box,row,key,area,top:area.scrollTop,ed:old,stored:()=>JSON.parse(sessionStorage.getItem(key)||'[]'),
      route:id=>row.setAttribute('data-app-action-sidebar-thread-id','local:'+id),
      replace:()=>{const next=f.ed.cloneNode(false); f.ed.replaceWith(next); f.ed=next;},
      buttons:name=>q('.ax-flow-'+name), clicks:0};
    f.replace();return f;
  })();true`);
  try {
    await settle();
    await test(`f.ed.focus();f.replace()`); await settle();
    await check(`document.activeElement===f.ed`,'focused editor replaced in same main');
    await insert('default-off'); await saved();
    await check(`!f.stored().length&&!f.buttons('draft')`,'default off does not persist drafts');
    await test(`f.ed.dispatchEvent(new CompositionEvent('compositionstart',{bubbles:true})); f.replace()`); await settle();
    await check(`document.activeElement!==f.ed`,'IME composition precludes repair');
    await test(`f.ed.focus(); f.ok=f.ed.dispatchEvent(new KeyboardEvent('keydown',{bubbles:true,key:'k',ctrlKey:true,cancelable:true})); f.replace()`); await settle();
    await check(`f.ok&&document.activeElement!==f.ed`,'shortcut not cancelled or followed by refocus');
    await test(`f.ed.focus(); f.modal=document.createElement('div');f.modal.setAttribute('role','dialog'); f.modal.textContent='search'; document.body.append(f.modal); f.replace()`); await settle();
    await check(`document.activeElement!==f.ed`,'dialog blocks focus repair');
    await test(`f.modal.remove(); f.ed.focus(); f.row.focus(); f.replace()`); await settle();
    await check(`document.activeElement===f.row`,'respect deliberate focus');
    await config({astraFocus:'off',astraDrafts:'on'}); await settle();
    await test('f.ed.focus(); f.replace()'); await settle();
    await check(`document.activeElement!==f.ed`,'focus repair disabled');
    await test('f.ed.focus()'); await insert('trial <b>一</b>'); await saved();
    await check(`f.stored().length===1&&f.stored()[0].id==='${threadId}'&&f.stored()[0].text==='trial <b>一</b>'&&!JSON.stringify(rpc).includes('trial')&&!JSON.stringify(__codexPrism.getDebugState()).includes('trial')`,'native typing saved only locally');
    await test(`f.replace();f.route('${row2}')`); await settle(); await delta({threadId:row2}); await settle();
    await check(`!f.ed.textContent&&f.buttons('restore').disabled`,'new thread does not inherit draft');
    await test('f.ed.focus()'); await insert('thread two'); await saved();
    await check(`f.stored().length===2&&f.stored()[0].id==='${row2}'`,'thread partition');
    await test(`f.replace();f.route('${threadId}')`); await settle(); await delta({threadId}); await settle();
    await check(`!f.ed.textContent&&!f.buttons('restore').disabled`,'restore is explicit');
    await test(`f.ed.textContent='existing';f.buttons('restore').click()`);
    await check(`f.ed.textContent==='existing'`,'never overwrite existing input');
    await test(`f.ed.replaceChildren();const action=f.buttons('restore');f.route('${row2}');action.click();f.route('${threadId}')`); await settle();
    await check(`!f.ed.textContent`,'stale action refused before the observer fires');
    await test(`const other=f.ed.cloneNode(false);f.ed.after(other);f.buttons('restore').click();other.remove()`); await settle();
    await check(`!f.ed.textContent`,'ambiguous compositor cannot be restored');
    await test(`f.ed.addEventListener('focus',()=>f.ed.textContent='host filled on focus',{once:true}); f.ed.blur(); f.buttons('restore').click()`);
    await check(`f.ed.textContent==='host filled on focus'`,'empty state revalidated after native focus handlers');
    await test(`f.ed.replaceChildren(); f.buttons('restore').click()`);
    await check(`f.ed.textContent==='trial <b>一</b>'&&!f.ed.querySelector('b')`,'manual restore is plain text');
    await test(`f.buttons('clear').click()`); await settle();
    await check(`f.stored().length===1&&f.stored()[0].id==='${row2}'&&f.ed.textContent==='trial <b>一</b>'`,'clear affects current snapshot only');
    await test(`f.buttons('purge').click()`); await check('f.stored().length===1','confirmation before purge');
    await test(`f.buttons('purge').click()`); await check(`!sessionStorage.getItem(f.key)`,'purge window');
    await test(`f.ed.textContent='existing when enabled: '; f.ed.focus()`); await insert('edit'); await saved();
    await check('!f.stored().length','pre-existing text not captured');
    await test(`sessionStorage.setItem(f.key,JSON.stringify([{id:'${threadId}',at:Date.now()-7200001,text:'expired'}]));f.replace()`); await settle();
    await check(`!sessionStorage.getItem(f.key)&&f.buttons('restore').disabled`,'two-hour expiry');
    await test(`sessionStorage.setItem(f.key,'{bad');f.replace()`); await settle();
    await check(`f.buttons('restore').disabled&&sessionStorage.getItem(f.key)==='{bad'`,'damaged storage not overwritten');
    await test(`f.buttons('purge').click();f.buttons('purge').click();f.ed.focus()`); await insert('pending');
    await config({astraDrafts:'off',astraFocus:'on'}); await saved();
    await check(`!sessionStorage.getItem(f.key)&&!f.buttons('draft')`,'disabling also cancels buffered writes');
    await test(`
      const make=(tag,parent,cls)=>{const e=document.createElement(tag);parent.append(e);if(cls)e.className=cls;return e};
      const turn=f.turn=make('div',f.area);turn.dataset.conversationRole='assistant';const md=make('div',turn,'markdown');
      f.pre=make('pre',md);f.code=make('code',f.pre);f.code.textContent=Array.from({length:48},(_,i)=>'const line'+i+' = '+i+';').join('\\n');
      make('code',make('pre',md)).textContent='one line';
      const diff=make('div',md);diff.dataset.diff='';f.add=make('div',diff);f.add.dataset.lineType='change-addition';f.add.textContent='+ 42';
      f.del=make('div',diff);f.del.dataset.diffLine='deletion';f.del.textContent='- 13';
      f.neutral=make('div',diff);f.neutral.textContent='+ ordinary words';
      const editor=make('div',md,'monaco-editor');f.skip=make('div',editor);f.skip.dataset.diffLine='addition';
      make('code',make('pre',editor)).textContent=f.code.textContent;
      const picture=make('button',md);picture.type='button';picture.addEventListener('click',()=>f.clicks++);
      const c=document.createElement('canvas');c.width=300;c.height=144;c.getContext('2d').fillRect(0,0,300,144);
      const img=f.img=make('img',picture);img.src=f.source=c.toDataURL();img.style.cssText='display:block;max-width:100%';await img.decode();
      const hidden=make('div',md);hidden.hidden=true;make('img',hidden).src=f.source;
      f.pre.scrollIntoView({block:'start',behavior:'instant'});`);
    await settle();
    await check(`document.querySelectorAll('.ax-flow-slot').length===1&&!f.pre.contains(f.buttons('fold'))&&!f.buttons('image')`,'long visible fence only, offscreen image untouched');
    await test(`f.area.scrollTop+=135; await Promise.allSettled(f.turn.getAnimations().map(a=>a.finished))`); await settle();
    const sticky = await test(`const b=f.buttons('fold');return {top:b.getBoundingClientRect().top,target:f.area.getBoundingClientRect().top,slot:b.parentElement.getBoundingClientRect().top,scroll:f.area.scrollTop,move:b.style.transform,css:getComputedStyle(b).transform,transition:getComputedStyle(b).transition}`);
    assert(Math.abs(sticky.top-sticky.target)<2,'bounded sticky toolbar '+JSON.stringify(sticky));checks++;
    await test(`f.buttons('fold').click()`); await settle();
    await check(`f.pre.clientHeight<f.pre.scrollHeight&&f.code.textContent.includes('const line47')&&f.buttons('fold').getAttribute('aria-expanded')==='false'`,'fold preserves source');
    await test(`f.buttons('fold').click();f.img.scrollIntoView({block:'center',behavior:'instant'})`); await settle();
    await check(`getComputedStyle(f.add).boxShadow!=='none'&&getComputedStyle(f.del).boxShadow!=='none'&&getComputedStyle(f.add).boxShadow!==getComputedStyle(f.del).boxShadow&&getComputedStyle(f.neutral).boxShadow==='none'&&getComputedStyle(f.skip).boxShadow==='none'`,'typed diff, not prose/editor');
    await check(`document.querySelectorAll('.ax-flow-image').length===1`,'one eligible image');
    await test(`f.img.click();f.buttons('image').click()`); await settle();
    await check(`f.clicks===1&&f.buttons('preview').open&&!f.buttons('save').disabled`,'native preview and separate offline markup');
    const pos = await test(`const r=f.buttons('canvas').getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2}`);
    for (const [type,d] of [['mousePressed',-25],['mouseMoved',25],['mouseReleased',25]])
      await call('Input.dispatchMouseEvent',{type,button:'left',buttons:type==='mouseReleased'?0:1,clickCount:1,x:pos.x+d,y:pos.y});
    await check(`f.buttons('canvas').toDataURL()!==f.source&&f.img.src===f.source`,'only snapshot is annotated');
    await shot('flow-markup');
    await test(`const proto=HTMLAnchorElement.prototype, prior=proto.click; try {
      let done;const wait=new Promise(r=>done=r); proto.click=function(){f.link=[this.download,this.href.startsWith('blob:')];done()};
      f.buttons('save').click(); await Promise.race([wait,new Promise(r=>setTimeout(r,1200))]);
    } finally {proto.click=prior}`);
    await check(`f.link?.[0]==='astra-annotated.png'&&f.link[1]`,'blob download requested, no actual download');
    await test(`f.buttons('undo').click()`); await check(`f.buttons('canvas').toDataURL()===f.source`,'undo restores snapshot');
    await resize(340,520); await settle();
    await check(`f.buttons('preview').scrollWidth<=f.buttons('preview').clientWidth+1`,'narrow dialog');
    await config({astraReading:'off',astraImages:'off'}); await settle();
    await check(`!f.q('[data-cx-prism-flow-ui]')&&getComputedStyle(f.add).boxShadow==='none'&&!f.pre.hasAttribute('data-cx-prism-flow-folded')`,'hot disable removes enhancements');
    await resize(986,780); await config({astraReading:'on',astraImages:'on',language:'en',themeOverride:'dark'});
    await test(`f.img.scrollIntoView({block:'center',behavior:'instant'})`); await settle();
    await check(`f.buttons('image')?.textContent==='Preview & mark'&&f.img.src===f.source`,'bilingual remount');
    await shot('flow-reading');
    return {checks};
  } finally {
    await test(`f.modal?.remove();f.turn?.remove();f.ed.replaceWith(f.old);f.route('${threadId}');f.area.scrollTop=f.top;sessionStorage.removeItem(f.key);delete window.axTest`);
    await settle(); await delta({threadId}); await config(restore.options); await resize(restore.width,restore.height); await settle();
  }
};

// Can also run against this feature alone before the main bundle is rebuilt.
if (require.main === module) {
  const fs=require('node:fs'), path=require('node:path'), {spawn}=require('node:child_process');
  const base=require('node:os').tmpdir(), profile=fs.mkdtempSync(path.join(base,'astra-flow-synthetic-'));
  const chrome=spawn(process.env.CHROME_BIN||'C:/Program Files/Google/Chrome/Application/chrome.exe',
    ['--headless=new','--disable-background-networking','--disable-extensions','--disable-sync','--disable-component-update',
     '--no-first-run','--no-default-browser-check','--remote-debugging-pipe','--user-data-dir='+profile,'about:blank'],
    {stdio:['ignore','ignore','ignore','pipe','pipe']});
  let n=0,sid,buffer=''; const waits=new Map(),errors=[];
  const timeout=setTimeout(()=>{chrome.kill();process.exitCode=1;console.error('Flow smoke timed out')},22000);
  chrome.on('exit',code=>{
    clearTimeout(timeout); if (code!==0) process.exitCode=1;
    if (path.dirname(path.resolve(profile))===path.resolve(base) && /^astra-flow-synthetic-\w{6}$/.test(path.basename(profile)))
      fs.rmSync(profile,{recursive:true,force:true,maxRetries:5});
  });
  function call(method,params={}) { return new Promise((ok,bad)=>{
    const id=++n; waits.set(id,[ok,bad]); chrome.stdio[3].write(JSON.stringify({id,method,params,sessionId:sid})+'\0');
  }); }
  chrome.stdio[4].setEncoding('utf8').on('data',s=>{
    const messages=(buffer+s).split('\0');buffer=messages.pop();
    for (const entry of messages) {
      const m=JSON.parse(entry);
      if (m.method==='Runtime.exceptionThrown') errors.push(m.params.exceptionDetails.exception?.description||m.params.exceptionDetails.text);
      if (!waits.has(m.id)) continue;
      const [ok,bad]=waits.get(m.id); waits.delete(m.id); m.error?bad(Error(m.error.message)):ok(m.result);
    }
  });
  const expr=async expression=>{
    const r=await call('Runtime.evaluate',{expression,awaitPromise:true,returnByValue:true});
    if (r.exceptionDetails) throw Error(r.exceptionDetails.exception?.description||r.exceptionDetails.text);
    return r.result.value;
  };
  const frames=()=>expr('new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>r(true))))');
  const resize=async(width,height)=>{await call('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:false});await frames()};
  const patch=key=>async v=>{assert(await expr(`(() => {
    const value=${JSON.stringify(v)};const ok=__codexPrism.${key==='config'?'updateConfig':'updateTelemetry'}(value);
    Object.assign(flowTest.${key},value);flowTest.shim?.update(flowTest);return ok;
  })()`));await frames()};
  (async()=>{
    const {targetId}=await call('Target.createTarget',{url:'about:blank'});
    sid=(await call('Target.attachToTarget',{targetId,flatten:true})).sessionId;
    await call('Runtime.enable'); await call('Page.enable'); await call('Page.bringToFront');
    const url=require('node:url').pathToFileURL(path.join(__dirname,'astra-shell.html')).href;
    await call('Page.navigate',{url});
    for (let i=0;i<80;i++) {
      if (await expr(`location.href===${JSON.stringify(url)}&&document.readyState==='complete'`)) break;
      await new Promise(r=>setTimeout(r,25));
    }
    const threadId='0193c332-a245-7000-8000-000000000001';
    const b=require('../src/daemon/bundle.cjs'), config={...require('../src/config/schema.cjs').getDefaultConfig(),workspaceSkin:'astra',language:'zh-CN'};
    const telemetry={threadId,available:true,streaming:true,projects:[]};
    await expr(`window.rpc=[];window.__codexPrismRpc=s=>rpc.push(JSON.parse(s));window.flowTest=${JSON.stringify({config,telemetry})};true`);
    await expr(b.buildFullMountExpression(b.loadRuntimeAssets(config),config,telemetry));
    // Pre-integration check only. Once included, always use the shipped client and bundle.
    if (!b.RUNTIME_SCRIPT_ORDER.includes('astra-flow.js')) {
      const src=name=>fs.readFileSync(path.resolve(__dirname,'../src/runtime',name),'utf8');
      await expr(`document.querySelector('#codex-prism-style').textContent+=${JSON.stringify(src('astra-flow.css'))};
        ${src('astra-flow.js')}
        flowTest.shim=AstraFlow.mount({...flowTest,editor:()=>document.querySelector('[data-cx-prism-composer]'),select:__codexPrismSelectedThread});true`);
    }
    const result=await module.exports({expr,call,frames,resize,threadId,config:patch('config'),delta:patch('telemetry'),shot:async()=>{}});
    await expr('flowTest.shim?.destroy();flowTest.shim?.destroy()');
    assert(await expr(b.buildTeardownExpression()));assert(await expr(b.buildTeardownExpression()));
    assert(await expr(`!document.querySelector('[data-cx-prism-flow-ui],[data-cx-prism-flow-reading],[data-cx-prism-flow-folded]')&&!performance.getEntriesByType('resource').some(e=>/^https?:/.test(e.name))`));
    assert.deepEqual(errors,[]);console.log('Flow offline:',result,'+ double teardown, no http(s) resources, no renderer errors');
  })().catch(e=>{console.error(e,errors);process.exitCode=1}).finally(()=>{sid=undefined;void call('Browser.close')});
}
