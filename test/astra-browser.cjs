// Standalone offline smoke. A fresh Chrome profile with a private anonymous pipe;
// no TCP debugging port, attached desktop, daemon, Codex directory or API.
const {spawn}=require('node:child_process'),fs=require('node:fs'),path=require('node:path'),{pathToFileURL}=require('node:url');
const assert=require('node:assert/strict');
const b=require('../src/daemon/bundle.cjs');
const {getDefaultConfig}=require('../src/config/schema.cjs');
const profile=fs.mkdtempSync(path.join(require('node:os').tmpdir(),'astra-isolated-'));
const folder=path.resolve(process.argv[2]||path.join(profile,'results'));fs.mkdirSync(folder,{recursive:true});
const chrome=spawn(process.env.CHROME_BIN||'C:/Program Files/Google/Chrome/Application/chrome.exe',['--headless=new','--disable-background-networking','--disable-extensions','--no-first-run','--no-default-browser-check','--disable-sync','--disable-component-update','--remote-debugging-pipe','--user-data-dir='+profile,'about:blank'],{stdio:['ignore','ignore','ignore','pipe','pipe']});
let serial=0,buffer='',sessionId,waits=new Map();const errors=[];
chrome.stdio[4].setEncoding('utf8').on('data',s=>{const chunks=(buffer+s).split('\0');buffer=chunks.pop();for(const c of chunks){const msg=JSON.parse(c);if(msg.method==='Runtime.exceptionThrown')errors.push(msg.params.exceptionDetails.exception?.description||msg.params.exceptionDetails.text);if(waits.has(msg.id)){let [ok,bad]=waits.get(msg.id);waits.delete(msg.id);msg.error?bad(Error(msg.error.message)):ok(msg.result)}}});
function call(method,params={},sid=sessionId){return new Promise((resolve,reject)=>{const id=++serial;waits.set(id,[resolve,reject]);chrome.stdio[3].write(JSON.stringify({method,params,sessionId:sid,id})+'\0')})}
const expr=async expression=>{const res=await call('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true});if(res.exceptionDetails)throw Error(res.exceptionDetails.exception?.description||res.exceptionDetails.text);return res.result.value};
const watchdog=setTimeout(()=>{chrome.kill();process.exitCode=1;console.error('render timeout')},120000);chrome.on('exit',(code)=>{clearTimeout(watchdog);if(code!==0)process.exitCode=1});
const frames=()=>expr('document.fonts.ready.then(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>r(true)))))');
const resize=async (width,height)=>{await call('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:false});await frames()};
async function shot(name){const {data}=await call('Page.captureScreenshot',{format:'png'});fs.writeFileSync(path.join(folder,name+'.png'),Buffer.from(data,'base64'))}
const cfg={...getDefaultConfig(),language:'zh-CN',workspaceSkin:'astra'};
const threadId='0193c332-a245-7000-8000-000000000001';
const mission={threadId,turnId:'turn-1',goal:{objective:'跨过 UTC 零点时，回放时间和卫星轨迹都保持连续。',status:'active'},plan:['定位采样逻辑和跨日分支','统一按 5 秒间隔采样','回放跨日轨迹，检查零点前后的位置','核对结果并整理变更'].map((step,i)=>({step,status:i<2?'completed':i===2?'inProgress':'pending'}))};
const tel={threadId,mission,available:true,streaming:true,contextWindow:200000,contextTokens:36000,cachedTokens:32400,fillRatio:0.18,sessionTotalTokens:186240,primaryUsedPct:13,secondaryUsedPct:38,projects:[]};
const state=`(()=>{const q=s=>document.querySelector(s),host=q('#codex-prism-host'),sh=s=>host.shadowRoot.querySelector(s),m=q('.ax-mission'),meter=sh('.vial-box'),rail=host.getBoundingClientRect(),root=q('.ComposerLayoutRoot').getBoundingClientRect(),stop=q('.run').getBoundingClientRect();return {width:innerWidth,height:innerHeight,phase:document.documentElement.dataset.cxPrismAstra,plate:document.querySelectorAll('.cx-prism-astra-plate').length,open:m?.open??null,steps:m?.querySelector('strong')?.textContent,gap:m?root.top-m.getBoundingClientRect().bottom:null,rail:[rail.width,rail.height],vial:sh('.ax-vial')?.offsetWidth,clear:rail.top>=stop.bottom&&rail.bottom<=root.bottom&&root.bottom<=innerHeight,overflows:[document.body,q('.bottom'),q('main'),m,m?.querySelector('summary'),q('.ComposerLayoutRoot'),host,sh('.capsule'),meter,...(m?.querySelectorAll('li,.ax-objective')||[])].filter(x=>x&&x.clientWidth&&x.scrollWidth>x.clientWidth+1).map(x=>[x.className||x.tagName,x.clientWidth,x.scrollWidth]),usage:meter.innerText,fonts:[...document.fonts].map(x=>x.family+' '+x.status),resources:performance.getEntriesByType('resource').filter(e=>/^https?:/.test(e.name)).length}})()`;
const report=[];
(async()=>{
 const {targetId}=await call('Target.createTarget',{url:'about:blank'});({sessionId}=await call('Target.attachToTarget',{targetId,flatten:true}));await call('Page.enable');await call('Runtime.enable');await call('Page.bringToFront');
 const url=pathToFileURL(path.resolve(__dirname,'astra-shell.html')).href;await call('Page.navigate',{url});
 for(let i=0;i<100;i++){if(await expr(`location.href===${JSON.stringify(url)} && document.readyState==='complete' && !!document.querySelector('.ProseMirror')`))break;await new Promise(r=>setTimeout(r,30))}
 await resize(1680,960);await expr(`window.rpc=[];window.__codexPrismRpc=s=>rpc.push(JSON.parse(s));window.sh=s=>document.querySelector('#codex-prism-host').shadowRoot.querySelector(s);true`);
 const mount=(config,data)=>expr(b.buildFullMountExpression(b.loadRuntimeAssets(config),config,data));
 const delta=async patch=>{assert.equal(await expr(b.buildTelemetryDeltaExpression({threadId,...patch})),true);await frames()};
 const config=async patch=>{assert.equal(await expr(b.buildConfigDeltaExpression(patch)),true);await frames()};
 // Exercise the real incremental file reader and renderer together, not just injected UI data.
 const dir=path.join(profile,'fixture','sessions');fs.mkdirSync(dir,{recursive:true});
 const file=path.join(dir,'rollout-demo-'+threadId+'.jsonl');
 const {createWindowReader}=require('../src/telemetry/window-reader.cjs');const read=createWindowReader(dir);
 const append=(...rows)=>fs.appendFileSync(file,rows.map(r=>JSON.stringify(r)+'\n').join(''));
 const start=turn_id=>({type:'event_msg',payload:{type:'task_started',turn_id}});
 const record={type:'response_item',payload:{type:'function_call',name:'update_plan',call_id:'test',arguments:JSON.stringify({plan:mission.plan.map(p=>({...p,status:p.status==='inProgress'?'in_progress':p.status}))})}};
 const ack={type:'response_item',payload:{type:'function_call_output',call_id:'test',output:'Plan updated'}};
 append({type:'session_meta',payload:{id:threadId}},start('fixture-turn'),record,ack);
 const debug=await mount(cfg,{...await read(threadId),threadId});assert(debug.mounted);assert.equal(await expr('__codexPrism.getDebugState().version'),require('../package.json').version);assert.equal(await expr('__codexPrism.version'),require('../package.json').version);assert(!JSON.stringify(debug).includes('采样'));await frames();
 assert.equal((await expr(state)).steps,'2/4');assert.equal(await expr(`document.querySelector('.ax-objective').hidden`),true);
 append(start('turn-1'));await delta(await read(threadId));assert.equal((await expr(state)).open,null);
 append(record);assert.equal((await read(threadId)).mission,null);
 append(ack,{method:'thread/goal/updated',params:{threadId,turnId:'turn-1',goal:{threadId,...mission.goal}}});
 const parsed=await read(threadId);assert.deepEqual(parsed.mission,mission);await delta({...tel,mission:parsed.mission});assert(await expr(`document.querySelector('.ax-objective').innerText.includes('UTC')`));
 assert(await expr(`!window.__cxDualMascotRig&&!window.__cxRippleHost&&!window.__cxRippleCore&&!!window.__cxSmoothCaret&&!!window.__cxVialCore&&!window.__CODEX_PRISM_INIT_TELEMETRY__`));
 // The monitor gains a text label at 710px. Measure real hit targets, not just
 // the capsule's scrollWidth (the vial can overlap a sibling without changing it).
 const railCheck=async (data,lang)=>{
   await config({language:lang});await delta(data);
   const rows=await expr(`(()=>{
     const host=document.getElementById('codex-prism-host'),old=host.style.width;
     const vial=sh('.ax-vial'),deck=sh('.deck-trigger'),cap=sh('.ax-cap-trigger'),meter=sh('.vial-box');
     deck.setAttribute('data-unread','');cap.setAttribute('data-alert','');
     const rect=n=>n.getBoundingClientRect(),hit=n=>{const r=rect(n);return n.contains(host.shadowRoot.elementFromPoint(r.x+r.width/2,r.y+r.height/2))};
     const rows=[];
     for(const width of [180,221,280,390,430,431,540,575,576,615,650,651,680,681,702,709,710,711,720,728,736,748,760,800,880,736]){
       host.style.width=width+'px';
       const bottle=rect(vial),button=rect(meter),gap=rect(deck).left-bottle.right;
       rows.push({width,gap,inside:bottle.right<=button.right&&bottle.left>=button.left&&bottle.width>=14,
         separate:rect(sh('.ax-context b')).right<=bottle.left,hit:hit(vial)&&hit(deck),
         label:meter.title,visible:rect(sh('.ax-total')).top>=button.top&&rect(sh('.ax-total')).bottom<=button.bottom&&sh('.ax-total').offsetWidth>0});
     }
     host.style.width=old;deck.removeAttribute('data-unread');cap.removeAttribute('data-alert');return rows;
   })()`);
   const bad=rows.filter(r=>r.gap<7||!r.inside||!r.separate||!r.hit);
   assert.deepEqual(bad,[],JSON.stringify(bad.slice(0,2)));
   assert(rows.every(r=>r.label.includes('tok'))&&rows.at(-2).visible);
   return Math.min(...rows.map(r=>r.gap));
 };
 // Synthetic native return states: do not change an active or absent launcher.
 assert(await expr(`(()=>{
   const btn=document.createElement('button');btn.dataset.skydiveLauncher='';btn.setAttribute('aria-expanded','false');
   const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');svg.dataset.returning='true';
   const [logo,arrow,stop]=['g','path','path'].map(name=>{const el=document.createElementNS(svg.namespaceURI,name);el.setAttribute('opacity','0');svg.append(el);return el});
   btn.append(svg);document.body.append(btn);
   try {
     const opacity=()=>getComputedStyle(logo).opacity;
     if(opacity()!=='0')throw Error('too early '+opacity());
     const a=logo.getAnimations().find(x=>x.animationName==='ax-skydive-restore');
     if(!a||a.effect.getTiming().delay!==3000)throw Error('not scheduled '+getComputedStyle(logo).animation+' '+btn.outerHTML);
     a.currentTime=3500;if(opacity()!=='1')throw Error('not restored '+JSON.stringify([opacity(),a.effect.getComputedTiming(),getComputedStyle(logo).animation,a.effect.getKeyframes()]));
     stop.setAttribute('opacity','1');if(opacity()!=='0')throw Error('covered stop');
     stop.setAttribute('opacity','0');arrow.setAttribute('opacity','1');if(opacity()!=='0')throw Error('covered arrow');
     arrow.setAttribute('opacity','0');svg.dataset.returning='false';return !logo.getAnimations().length&&opacity()==='0';
   } finally {btn.remove()}
 })()`),'Skydive return animation fallback must be delayed and reversible');
 const example={...tel,contextTokens:162000,cachedTokens:162000,sessionTotalTokens:517250000,primaryUsedPct:null,secondaryUsedPct:77};
 const heavy={...example,primaryUsedPct:0,secondaryUsedPct:0,quotaStale:true,sessionTotalTokens:123456789123};
 console.log('minimum vial clearance:',await railCheck(example,'zh-CN'),await railCheck(heavy,'zh-CN'),await railCheck(heavy,'en'));
 await config({language:'zh-CN'});await delta({...example,quotaStale:false});
 await expr(`sh('.deck-trigger').setAttribute('data-unread','');sh('.ax-cap-trigger').setAttribute('data-alert','');true`);
 await shot('hud-517M');await delta({...tel,quotaStale:false});
 await expr(`sh('.deck-trigger').removeAttribute('data-unread');sh('.ax-cap-trigger').removeAttribute('data-alert');true`);
 // Exercise graph changes via the full mount used by the daemon. Sky and deck
  // also test local pre-broadcast deltas, separately from the graph tests.
  const switchConfig=async patch=>{
    const before=await expr('__codexPrism.getConfig()'), next={...before,...patch};
    if(b.loadRuntimeAssets(before).hash===b.loadRuntimeAssets(next).hash)return config(patch);
    const current=await expr('window.__codexPrismSelectedThread()');
    assert((await mount(next,{...tel,threadId:current,mission:null})).mounted);await frames();
  };
  const helpers={expr,call,resize,delta,config:switchConfig,frames,shot,folder,threadId,mission,mount,cfg,tel};
 console.log('studio:',await require('./astra-studio.cjs')(helpers));
 await require('./astra-modules.cjs')(helpers).then(r=>console.log('modules:',r));
 console.log('flow:',await require('./astra-flow.cjs')(helpers));await delta({...tel,turnState:null,capsule:null});
 console.log('reading:',await require('./astra-ux.cjs')(helpers));
 console.log('capsule:',await require('./astra-capsule.cjs')(helpers));await delta({...tel,turnState:null,capsule:null});
 await require('./astra-sky.cjs')({expr,call,config,frames,shot,folder});
 await require('./astra-deck.cjs')({expr,call,config,frames,shot,folder,resize,delta,threadId,mission});
 await delta(tel); // workbench tests deliberately navigated away; replay the current snapshot.
 const crew={...mission,turnId:'crew',goal:null,agents:[{activity:'spawnAgent',status:'running'},{activity:'wait',status:'completed'}],plan:mission.plan.map((v,i)=>i===3?{...v,status:'inProgress'}:v)};
 const timing={turnId:'crew',status:'inProgress',live:true,confirmed:true,startedAtMs:Date.now()-63000,freshUntilMs:Date.now()+45000};
 await delta({mission:crew,turnState:timing});
 assert(await expr(`document.querySelector('.ax-percent').textContent==='50%'&&document.querySelector('.ax-elapsed').textContent.startsWith('00:01:')&&document.querySelector('.ax-stats').textContent.includes('并行')&&document.querySelectorAll('.ax-agents li').length===2`));
 for(const [w,h] of [[986,780],[340,520]]){await resize(w,h); const cur=await expr(state);assert.deepEqual(cur.overflows,[]);assert(cur.clear);assert(await expr(`(()=>{const area=document.querySelector('.ax-body').getBoundingClientRect(),step=document.querySelector('li.ax-inProgress').getBoundingClientRect();return step.top>=area.top-1&&step.bottom<=area.bottom+1})()`));await shot('crew-'+w);}
 await config({themeOverride:'dark'});await resize(986,780);
 await delta({mission:{...crew,plan:[],agents:[{activity:'wait',status:'errored'}]},turnState:{...timing,status:'failed',durationMs:71000}});
 assert(await expr(`document.querySelector('.ax-phase').innerText.includes('失败')&&document.querySelector('.ax-elapsed').innerText==='00:01:11'&&!document.querySelector('.ax-mission').innerText.includes('0/0')`));await shot('crew-failed');
 await delta({...tel,turnState:null});
 for(const [phase,themeOverride] of [['lunar','light'],['starfield','dark']]){
  await config({themeOverride});
  for(const mode of ['active','done','none']){
   const data=mode==='none'?null:mode==='active'?mission:{...mission,goal:null,plan:mission.plan.map(p=>({...p,status:'completed'}))};
   await delta({mission:data});
   for(const [w,h] of [[1680,960],[1280,800],[986,780],[900,780],[760,720],[640,780],[420,640],[340,520]]){
    await resize(w,h);const cur=await expr(state);report.push({mode,...cur});
    if((mode==='active'&&[1680,986,640,340].includes(w))||(mode!=='active'&&w===986))await shot(phase+'-'+mode+'-'+w);
    if(cur.phase!==phase||cur.open!==(mode==='none'?null:mode==='active')||cur.steps!==(mode==='none'?undefined:mode==='done'?'4/4':'2/4')||cur.plate!==1||!cur.clear||cur.gap<0||cur.overflows.length||cur.resources||cur.vial<12||!cur.usage.includes('82%')){console.error('layout',mode,cur);process.exitCode=1}
    if(cur.open!==null){await expr(`document.querySelector('summary').focus()`);for(const type of ['keyDown','keyUp'])await call('Input.dispatchKeyEvent',{type,key:'Enter',code:'Enter',text:type==='keyDown'?'\r':'',windowsVirtualKeyCode:13});assert.equal(await expr(`document.querySelector('details').open`),!cur.open);await expr(`document.querySelector('summary').click();document.querySelector('summary').blur()`)}
   }
  }
 }
 // A real task_started/user_message pair, without a goal database or a plan.
 await config({language:'zh-CN',themeOverride:'light'});await resize(986,780);
 const began=Date.now()-83000;
 append({method:'thread/goal/cleared',params:{threadId,turnId:'turn-1'}},
   {type:'event_msg',payload:{type:'task_complete',turn_id:'turn-1'}},
   {...start('ordinary'),timestamp:new Date(began).toISOString()},
   {type:'event_msg',timestamp:new Date(began+500).toISOString(),payload:{type:'user_message',message:'检查卫星跨日回放，修复零点时轨迹跳变的问题，并验证不同窗口宽度下的显示。'}});
 const noPlan=await read(threadId,true),live=noPlan.turnState;
 assert.equal(noPlan.mission,null);assert(live.request.excerpt.startsWith('检查卫星'));
 await delta({...tel,...noPlan});
 const reqCheck=`(()=>{const card=document.querySelector('.ax-mission');return card.open && card.querySelector('summary b').textContent==='本轮请求' && card.querySelector('.ax-objective').textContent.startsWith('检查卫星') && card.querySelector('strong').innerText==='进行中' && /^00:01:/.test(card.querySelector('.ax-elapsed').innerText) && !card.querySelector('.ax-track').offsetWidth && !card.innerText.includes('%') && !card.innerText.includes('0/0') && !JSON.stringify([__codexPrism.getDebugState(),__codexPrism.getTelemetry(),window.rpc]).includes('检查卫星')})()`;
 assert(await expr(reqCheck));await shot('request-live');
 for(const width of [340,640,986]){await resize(width,780);const check=await expr(state);assert(check.clear&&!check.overflows.length&&check.gap>=0)}
 await delta({turnState:{...live,freshUntilMs:Date.now()+400}});
 await expr(`new Promise(r=>setTimeout(()=>r(true),500))`);
 assert(await expr(`document.querySelector('.ax-mission strong').innerText==='等待更新'&&document.querySelector('.ax-elapsed').hidden`));
 await delta({turnState:live});assert(await expr(reqCheck));
 await delta({mission:{threadId,turnId:'ordinary',plan:[],agents:[{activity:'wait',status:'running'}]}});
 assert(await expr(`document.querySelector('.ax-agents li')&&document.querySelector('.ax-objective').innerText.includes('检查卫星')`));
 await delta({mission:null,turnState:{...live,request:{...live.request,excerpt:'<img src=x>'}}});assert(await expr(`!document.querySelector('.ax-objective img')`));
 for(const key of ['turnId','threadId']){await delta({turnState:{...live,request:{...live.request,[key]:'other'}}});assert.equal((await expr(state)).open,null)}
 for(const [status,label] of [['failed','本轮失败'],['interrupted','本轮中止'],['completed','本轮结束']]){
   await delta({turnState:{...live,status,durationMs:74000}});const card=await expr(state);assert.equal(card.open,false);assert.equal(card.steps,label);
   assert.equal(await expr(`document.querySelector('.ax-elapsed').textContent`),'00:01:14');
 }
 await delta({turnState:live});await delta({mission:{...mission,turnId:'ordinary'}});
 assert.equal((await expr(state)).steps,'2/4');assert(await expr(`!document.querySelector('.ax-mission').textContent.includes('检查卫星')`));
 await delta({...tel,turnState:null});console.log('request: live, widths, expiry, renewal, crew, DOM, identity, endings, plan OK');
 const db=new (require('node:sqlite').DatabaseSync)(path.join(dir,'..','goals_1.sqlite'));
 db.exec('CREATE TABLE thread_goals(thread_id TEXT PRIMARY KEY,goal_id TEXT,objective TEXT,status TEXT)');
 db.prepare('INSERT INTO thread_goals VALUES (?,?,?,?)').run(threadId,'g1','回放跨日轨迹，确认零点前后的位置连续。','active');
 append(start('no-plan'));const standalone=(await read(threadId,true)).mission;
 assert.equal(standalone.goalId,'g1');assert.deepEqual(standalone.plan,[]);db.close();
 for(const [w,lang] of [[340,'en'],[340,'auto'],[986,'zh-CN']]){
  await resize(w,780);await config({language:lang});await delta({mission:standalone});
  assert(await expr(`document.querySelector('.ax-mission').open&&!document.querySelector('.ax-track').offsetWidth&&!document.querySelector('.ax-mission ol').offsetHeight&&!document.querySelector('.ax-mission').textContent.includes('0/0')&&!JSON.stringify(__codexPrism.getDebugState()).includes('回放跨日轨迹')`));
  assert(await expr(`document.querySelector('.ax-mission b').textContent==='${lang==='en'?'Goal':'当前目标'}'&&sh('.ax-context').innerText.includes('${lang==='en'?'Context left':'上下文剩余'}')&&sh('.ax-vial').title.includes('18%')&&document.querySelector('summary strong').classList.contains('ax-active')`));
  assert.deepEqual((await expr(state)).overflows,[]);
  await shot('goal-'+w+(lang==='en'?'-en':''));
  await delta({mission:{...standalone,goal:{objective:'<img src=test>'+('x'.repeat(500)),status:'budgetLimited'}}});
  assert(await expr(`!document.querySelector('.ax-objective img')&&document.querySelector('.ax-body').scrollWidth<=document.querySelector('.ax-body').clientWidth&&document.querySelector('.ax-mission strong').textContent==='${lang==='en'?'Budget limited':'预算受限'}'`));
  await delta({mission:{...standalone,goal:{...standalone.goal,status:'complete'}}});assert.equal((await expr(state)).open,false);
  await delta({mission:null});assert.equal((await expr(state)).open,null);
 }
 await resize(986,780);await delta({mission});
 assert(await expr(`document.querySelector('.ax-track').offsetWidth>0&&document.querySelector('.ax-mission ol').offsetHeight>0`));
 await config({themeOverride:'auto'});assert.equal((await expr(state)).phase,'lunar');
 await expr(`document.documentElement.dataset.theme='dark'`);await frames();assert.equal((await expr(state)).phase,'starfield');
 await config({themeOverride:'dark'});await expr(`document.documentElement.dataset.theme='light'`);await frames();
 assert(await expr(`document.querySelector('.cx-prism-astra-plate').hasAttribute('data-ax-motion')`));
 await config({performanceMode:'performance'});assert(!await expr(`document.querySelector('.cx-prism-astra-plate').hasAttribute('data-ax-motion')`));
 await config({performanceMode:'balanced',language:'en'});assert(await expr(`document.querySelector('summary').textContent.includes('Tasks')`));
 for(const w of [960,986,1024,1160,640,420,340]){await resize(w,720);const s=await expr(state);assert.deepEqual(s.overflows,[],JSON.stringify(s))}
 await resize(986,780);await config({language:'zh-CN'});
 await expr(`(()=>{const ed=document.querySelector('.ProseMirror');ed.focus();getSelection().collapse(ed.firstChild,2);return true})()`);await frames();await frames();
 assert(await expr(`document.querySelector('.ProseMirror').hasAttribute('data-cx-prism-smooth-caret')&&document.querySelector('.cx-prism-smooth-caret').offsetHeight>0`));
 await config({smoothCaret:'off'});assert(!await expr(`document.querySelector('.ProseMirror').hasAttribute('data-cx-prism-smooth-caret')`));await config({smoothCaret:'on'});
 await expr(`window.oldRail=document.querySelector('#codex-prism-host');document.querySelector('.run').type='submit';document.querySelector('.run').textContent='↑'`);await frames();
 assert(await expr(`oldRail.isConnected&&oldRail===document.querySelector('#codex-prism-host')&&document.querySelector('.ProseMirror').innerText==='和 Codex 一起工作'`));
 await expr(`document.querySelector('.run').type='button';document.querySelector('.run').textContent='■';document.querySelector('summary').click();document.querySelector('summary').blur()`);await delta({mission:{...mission,goal:null}});assert.equal((await expr(state)).open,false);
 await expr(`document.querySelector('#row').setAttribute('data-app-action-sidebar-thread-id','local:0193c332-a245-7000-8000-000000000002')`);await frames();assert.equal((await expr(state)).open,null);assert.equal(await expr(b.buildTelemetryDeltaExpression(tel)),false);
 await expr(`document.querySelector('#row').setAttribute('data-app-action-sidebar-thread-id','local:${threadId}')`);await frames();await delta(tel);assert.equal((await expr(state)).open,false);
 await delta({mission:{...mission,turnId:'turn-2',plan:Array.from({length:64},(_,i)=>({step:'<img src=x onerror=alert(1)>'+('长'.repeat(120)),status:i===48?'inProgress':'pending'}))}});
 assert(await expr(`!document.querySelector('.ax-mission img')&&document.querySelector('.ax-body').scrollTop>0&&document.querySelector('.ax-mission').open`));
 await config({astraMission:'off'});assert.equal((await expr(state)).open,null);await config({astraMission:'on',astraOrbit:'off'});await delta(tel);
 await expr(`sh('.vial-box').click()`);await frames();assert(await expr(`sh('.usage').matches(':popover-open')&&!!sh('canvas')`));await shot('usage');
 await expr(`__codexPrism.openStudio()`);await frames();await expr(`Promise.all(sh('.drawer').getAnimations().map(a=>a.finished)).then(()=>true)`);await shot('studio');assert(await expr(`!/(吉祥物|剧场|涟漪|背景样式)/.test(sh('.drawer').textContent)&&sh('.drawer').textContent.includes('孤星')`));
 for(const [label,index,key,value] of [['动态星空',0,'astraOrbit','on'],['鼠标跟随光晕',1,'astraGlow','off'],['鼠标点击波纹',1,'astraRipple','off'],['光效强度',2,'astraIntensity','vivid'],['帧率上限',0,'astraFps','15']]) {
  await expr(`sh('[aria-label="${label}"]').children[${index}].click()`);await frames();
  assert.equal(await expr(`rpc.at(-1).patch.${key}`),value);assert.equal(await expr(`__codexPrism.getConfig().${key}`),value);
 }
 assert(await expr('!sky.c.hidden && sky.c.style.opacity==="1"'));await config({astraIntensity:'normal',astraFps:'30'});
 const panelLayout=`(()=>{const d=sh('.drawer:not(.usage)'),r=d.getBoundingClientRect();return {horizontal:d.scrollWidth-d.clientWidth,vertical:d.scrollHeight-d.clientHeight,visible:r.top>=0&&r.right<=innerWidth&&r.bottom<=innerHeight,remaining:d.scrollHeight-d.clientHeight-d.scrollTop}})()`;
 const contrast=`(()=>{const d=sh('.drawer:not(.usage)');const ctx=document.createElement('canvas').getContext('2d',{willReadFrequently:true});const lum=s=>{ctx.clearRect(0,0,1,1);ctx.fillStyle=s;ctx.fillRect(0,0,1,1);const rgba=ctx.getImageData(0,0,1,1).data;if(rgba[3]!==255)throw Error('expected opaque '+s);return [...rgba].slice(0,3).map(v=>v/255).reduce((a,v,i)=>a+[.2126,.7152,.0722][i]*(v<=.04045?v/12.92:((v+.055)/1.055)**2.4),0)};return ['.seg-btn[aria-pressed=false]','.credits','.seg-btn[aria-pressed=true]'].map(sel=>{const e=d.querySelector(sel);const bg=e.matches('[aria-pressed=true]')?e:e.parentElement;const l=lum(getComputedStyle(e).color),b=lum(getComputedStyle(bg).backgroundColor);return (Math.max(l,b)+.05)/(Math.min(l,b)+.05)})})()`;
 const aa={dark:await expr(contrast)};assert(await expr(`sh('.sec[title]').title.includes('性能优先')&&sh('.sec[title] .sec-lbl').textContent==='动态星空'`));
 const settled=()=>expr(`Promise.all(sh('.drawer').getAnimations({subtree:true}).map(a=>a.finished)).then(()=>true)`);
 await config({themeOverride:'light'});await settled();aa.light=await expr(contrast);assert(Object.values(aa).flat().every(x=>x>=4.5&&x<=21),JSON.stringify(aa));fs.writeFileSync(path.join(folder,'contrast.json'),JSON.stringify(aa));await shot('studio-light');await config({themeOverride:'dark'});await settled();
 const regular=await expr(panelLayout);assert.equal(regular.vertical,0,JSON.stringify(regular));assert.equal(regular.horizontal,0);assert(regular.visible);
 const release={auto:true,checked:Date.now(),available:{tag:'v1.1.0',delta:true,tools:true,notes:'增量更新测试 · 仅为界面演示'}};
 await delta({prismRelease:release});
 assert(await expr(`sh('[aria-controls="prism-studio"]').hasAttribute('data-update')`));
 await expr(`sh('.prism-release').open=true`);await frames();
 assert.equal(await expr(`sh('.prism-release a').href`),`https://github.com/ZGRay00/Codex_Ad_Astra/releases/download/v1.1.0/Prism-Astra-v${require('../package.json').version}-to-v1.1.0-delta.zip`);
 await shot('release-preview');
 for (const op of ['check','auto','frequent','ignore']) {
   const sent=await expr(`sh('.prism-release [data-op="${op}"]').click();rpc.at(-1)`);
   assert.equal(sent.action,'release');assert.equal(sent.op,op);
   if(op==='ignore')assert.equal(sent.tag,'v1.1.0');
 }
 await delta({prismRelease:{...release,ignored:true,available:{tag:'v1.1.0',full:true,notes:'<img src=x> '+ 'z'.repeat(500)}}});
 assert(await expr(`!sh('.prism-release img') && !sh('[data-update]') && sh('.prism-release a').href.endsWith('v1.1.0-update.zip')`));
 await resize(340,520);assert.equal((await expr(panelLayout)).horizontal,0);
 await delta({prismRelease:{...release,custom:true}});
 assert(await expr(`sh('.prism-release').querySelectorAll('a').length===1 && sh('.prism-release a').href.endsWith('/tag/v1.1.0')`));
 await delta({prismRelease:null});await expr(`sh('.prism-release').open=false`);await resize(986,780);
 assert.deepEqual(await expr(`Array.from(sh('.credits').querySelectorAll('a'),a=>a.pathname)`),['/WSdzy/codex-prism','/RMvdesi/obsidian-prism','/Apollyonin/astra-theme-antigravity']);
 await resize(340,520);const small=await expr(panelLayout);assert.equal(small.horizontal,0);assert(small.visible);assert(small.vertical>0);await shot('studio-small');
 await expr(`sh('.credits summary').click();sh('.drawer:not(.usage)').scrollTop=10000`);await frames();assert(await expr(`sh('.credits details').open && sh('.credits').innerText.includes('CREDITS.md')`));assert.equal((await expr(panelLayout)).horizontal,0);assert((await expr(panelLayout)).remaining<2);await shot('studio-bottom');
 await resize(986,780);await expr(`sh('.drawer:not(.usage)').scrollTop=0`);
 await expr(`[...sh('.drawer').querySelectorAll('.seg-btn')].find(b=>b.textContent==='Prism').click()`);assert.equal(await expr(`rpc.at(-1).patch.workspaceSkin`),'classic');
 await mount({...cfg,workspaceSkin:'classic',mascot:'off',rippleMode:'off'},{...tel,mission:null});await frames();assert(await expr(`__codexPrism.isStudioOpen()&&!document.querySelector('.ax-mission,.cx-prism-astra-plate,[data-cx-prism-astra]')&&!window.__cxAstraSkin&&!window.__cxDualMascotRig`));
 await mount(cfg,tel);await frames();assert(await expr(`__codexPrism.isStudioOpen()&&document.querySelectorAll('.ax-mission').length===1&&!window.__cxDualMascotRig`));
 assert.equal(await expr(b.buildTeardownExpression()),true);await frames();assert(await expr(`!document.querySelector('#codex-prism-host,#codex-prism-style,.ax-mission,.cx-prism-astra-plate,[data-cx-prism]')&&!window.__codexPrism&&!window.__cxAstraDock&&document.documentElement.dataset.theme==='light'`));
 await mount(cfg,tel);await expr(`__codexPrism.openStudio()`);await frames();
 assert.equal(await expr(`sh('.drawer:not(.usage)').querySelectorAll('.seg-btn:disabled').length`),4);
 assert.equal(await expr(b.buildTeardownExpression()),true);
 // Run the shipped guard with a synthetic app URL over the real offline DOM.
 const {contract}=require('../src/compat/guard.cjs');
 const gate=`((location)=>(${contract})(true))({href:'app://-/index.html'})`;
 assert.equal(await expr(`(${contract})(true)`),'OUTSIDE_HOST');
 assert.equal(await expr(gate),'READY');
 await expr(`document.querySelector('.ComposerLayoutFooter').className='changed-footer'`);
 assert.equal(await expr(gate),'NO_ACTIONS');
 await expr(`document.querySelector('.changed-footer').className='ComposerLayoutFooter'`);
 assert.equal(await expr(gate),'READY');
 await expr(`window.realTimer=setTimeout;window.realClock=Date.now;window.now=Date.now();Date.now=()=>window.now;window.setTimeout=(fn,ms,...args)=>{if(ms===90000||ms===80000){window.fireLease=fn;window.delay=ms;return 9999999}return realTimer(fn,ms,...args)};true`);
 const ackMount=await expr(b.buildFullMountExpression(b.loadRuntimeAssets(cfg),cfg,tel,true));
 assert.deepEqual(ackMount,{mounted:true,styleMounted:true});
 assert.equal(await expr(`window.now+=80000;__codexPrism.keepAlive();window.now+=10000;fireLease();window.delay`),80000);
 assert(await expr(`!!window.__codexPrism&&!!document.querySelector('#codex-prism-host')`));
 await expr(`window.now+=80000;fireLease();window.setTimeout=realTimer;Date.now=realClock;true`);await frames();
 assert(await expr(`!window.__codexPrism && !document.querySelector('#codex-prism-host,.cx-prism-astra-plate,.ax-mission,#codex-prism-style')`));
 await mount(cfg,tel);await frames();assert(await expr(`document.querySelectorAll('#codex-prism-host').length===1&&document.querySelectorAll('.cx-prism-astra-plate').length===1`));
 // Exercise the real renderer and shadow tree. Only the test URL is synthetic.
 const {inspectExpression}=require('../src/compat/guard.cjs');
 const inspect=daemon=>expr(`((location)=>${inspectExpression(b.loadRuntimeAssets(cfg),daemon)})({href:'app://-/index.html'})`);
 await expr(`window.clientBefore=__codexPrism;window.railBefore=document.querySelector('#codex-prism-host');window.mainBefore=document.querySelector('main');window.draftBefore=document.querySelector('.ProseMirror').textContent;true`);
 for(const attr of ['inert','aria-hidden','inert','aria-hidden']){
   await expr(`mainBefore.setAttribute('${attr}','true');window.preview=document.createElement('div');preview.setAttribute('role','dialog');preview.textContent='preview';document.body.append(preview);true`);
   const waiting=await inspect(true);assert.equal(waiting.code,'WAIT_COMPOSER');assert(waiting.retain&&waiting.covered&&!('id' in waiting));
   await expr(`preview.remove();new Promise(r=>setTimeout(()=>r(true),150))`);
   await expr(`mainBefore.removeAttribute('${attr}');new Promise(r=>setTimeout(()=>r(true),160))`);
   assert(await expr(`railBefore.parentElement===document.querySelector('.ComposerLayoutRoot')&&!!document.querySelector('canvas.ax-sky')`));
   assert((await inspect(true)).healthy);
 }
 await expr(`window.nextEditor=document.querySelector('.ClippedBody').cloneNode(true);document.querySelector('.ComposerLayoutRoot').append(nextEditor);true`);
 assert.equal((await inspect(true)).code,'AMBIGUOUS_COMPOSER');
 await expr(`nextEditor.remove();const old=document.querySelector('.ComposerLayoutRoot');const fresh=document.createElement('div');fresh.className='ComposerLayoutRoot';fresh.append(old.querySelector('.ClippedBody').cloneNode(true));old.replaceWith(fresh);window.dispatchEvent(new Event('blur'));document.documentElement.removeAttribute('data-cx-prism-astra');document.querySelector('.cx-prism-astra-plate')?.remove();true`);
 assert.equal((await inspect(false)).healthy,false);assert(!await expr('railBefore.isConnected'));
 assert((await inspect(true)).healthy);
 assert(await expr(`clientBefore===__codexPrism&&railBefore.parentElement===document.querySelector('.ComposerLayoutRoot')&&document.querySelectorAll('#codex-prism-host').length===1&&document.querySelectorAll('canvas.ax-sky').length===1&&!!document.documentElement.dataset.cxPrismAstra&&document.querySelector('.ProseMirror').textContent===draftBefore`));
 await expr(`window.dispatchEvent(new Event('focus'));document.querySelector('.cx-prism-astra-plate').remove();true`);
 assert((await inspect(true)).healthy);assert.equal(await expr(`document.querySelectorAll('canvas.ax-sky').length`),1);
 // A search result can replace the selected thread before its overlay releases the editor.
 const destination='0193c332-a245-7000-8000-000000000002';
 await expr(`mainBefore.inert=true;preview.replaceChildren(document.querySelector('.ClippedBody').cloneNode(true));const box=document.createElement('div');box.className='ComposerLayoutRoot';box.append(preview.firstChild);preview.append(box);document.body.append(preview);document.querySelector('#row').setAttribute('data-app-action-sidebar-thread-id','local:${destination}');true`);
 assert.equal((await inspect(true)).code,'WAIT_COMPOSER');
 await expr(`new Promise(r=>setTimeout(()=>r(true),150))`);
 assert(await expr(`!preview.contains(railBefore)&&!document.querySelector('.ax-mission')`));
 await expr(`preview.remove();mainBefore.inert=false;true`);await frames();
 const afterSearch=await inspect(true);assert(afterSearch.healthy&&afterSearch.id===destination);
 assert.equal(await expr(b.buildTelemetryDeltaExpression(tel)),false);
 assert.equal(await expr(b.buildTelemetryDeltaExpression({...tel,threadId:destination,mission:null})),true);
 assert(await expr(`clientBefore===__codexPrism&&railBefore.isConnected&&!document.querySelector('.ax-mission')&&document.querySelectorAll('canvas.ax-sky').length===1`));
 console.log('Preview x4, duplicate editor, background replacement, lost plate, search jump: same client + rail, draft intact, stale data rejected');
 assert(await expr(b.buildTeardownExpression()));console.log('R10: guard, expiry, recovery passed');
 await resize(1536,940);
 await expr(`document.querySelector('#row').remove();const home=document.querySelector('main section'); home.removeAttribute('data-app-action-timeline-scroll');home.replaceChildren();home.style.cssText='display:grid;align-content:end;text-align:center;padding-bottom:48px;font-size:26px';home.textContent='你想让我们在 orbit-lab 中构建什么？';true`);
 const days={};
 for(let i=0;i<95;i++){
   const date=new Date();date.setDate(date.getDate()-i);
   const tokens=(i*79%113)**2*740;
   if(tokens)days[date.toLocaleDateString('sv-SE')]={sessions:1,messages:42,tokens,input:tokens,cached:tokens*.92,models:{'gpt-6.3-astra':tokens}};
 }
 const introConfig={...cfg,astraIntro:'on'};
 // A launcher-owned startup and subsequent focus must not play a second intro.
 assert((await expr(b.buildFullMountExpression(b.loadRuntimeAssets(introConfig),introConfig,{threadId:null},true,true))).mounted);
 await frames();await expr(`window.dispatchEvent(new Event('focus'));true`);await frames();
 assert(await expr(`!sh('.ax-intro') && !!sh('.vial-box')`));
 assert(await expr(b.buildTeardownExpression()));
 await mount(introConfig,{threadId:null,projects:[{id:'demo',label:'orbit-lab',days}],secondaryUsedPct:79,quotaStale:true});
 await frames();assert(await expr(`!!sh('.ax-intro')?.open`));
 await expr(`sh('.ax-intro').getAnimations({subtree:true}).forEach(a=>{a.pause();a.currentTime=1150});true`);
 await shot('rhine-intro');await expr(`sh('.ax-intro button').click();true`);await frames();
 assert(await expr(`sh('.ax-week').innerText.includes('◷') && document.querySelector('.ax-rhine-imprint').offsetWidth>0`));
 await delta({threadId:null,secondaryUsedPct:7,quotaStale:false});
 assert(await expr(`sh('.ax-week').innerText.includes('93%') && !sh('.ax-week').innerText.includes('◷')`));
 await resize(1536,1040);
 await expr(`const logo=document.createElement('div');logo.textContent='❯_';logo.style.cssText='font:22px/44px monospace;border:2px solid;border-radius:40%;width:48px;margin:0 auto 22px;opacity:.35';home.prepend(logo);home.style.paddingBottom='80px';true`);
 await frames();
 assert(await expr(`document.querySelector('.ax-survey').offsetWidth>0 && document.querySelector('.ax-epigraph').getBoundingClientRect().bottom < logo.getBoundingClientRect().top`));
 await shot('rhine-home');
 await expr(`document.querySelector('.ProseMirror').style.paddingTop='180px';true`);await frames();
 assert(await expr(`!document.querySelector('.ax-mast').offsetWidth`));
 await expr(`document.querySelector('.ProseMirror').style.paddingTop='';true`);await frames();
 assert(await expr(`document.querySelector('.ax-survey').offsetWidth>0`));
 await expr(`__codexPrism.openAstraStudio('type');true`);await frames();await frames();
 const saved=await expr(`localStorage.getItem('codex-prism.astra.openingIndex')`);
 assert.match(saved,/^[0-9]$/);
 let previous='';
 for(let i=0;i<8;i++) {
   const line=await expr(`[...sh('.ax-studio').querySelectorAll('button')].find(b=>b.textContent==='预览开屏动画').click();sh('.ax-intro p').textContent`);
   assert(line && line!==previous);previous=line;
   await expr(`sh('.ax-intro button').click();true`);
 }
 assert.equal(await expr(`localStorage.getItem('codex-prism.astra.openingIndex')`),saved);
 await expr(`sh('.ax-studio').dispatchEvent(new Event('cancel',{cancelable:true}));true`);await frames();
 for(const [width,height] of [[1000,1020],[1450,970],[1280,930],[1200,860],[920,800]]) {
   await resize(width,height);
   assert(await expr(`['survey','mast','command','epigraph'].every(k=>{const e=document.querySelector('.ax-'+k);return !e.offsetWidth || (e.scrollWidth<=e.clientWidth+1 && e.getBoundingClientRect().bottom<logo.getBoundingClientRect().top)})`),`${width}x${height}`);
 }
 await resize(1536,940);
 await delta({threadId:null,prismRelease:release});
 assert(await expr(`document.querySelector('.cx-prism-release-banner').offsetWidth>0`));
 assert(await expr(`document.querySelector('.cx-prism-release-banner').click();sh('.drawer').matches(':popover-open') && sh('.prism-release').open`));
 await delta({threadId:null,prismRelease:{...release,ignored:true}});
 assert(await expr(`document.querySelector('.cx-prism-release-banner').hidden`));
 await resize(480,700);
 assert(await expr(`!document.querySelector('.ax-rhine-imprint').offsetWidth && document.querySelector('.ComposerLayoutRoot').getBoundingClientRect().bottom<=innerHeight`));
 await require('./astra-dot.cjs')({expr,config,frames,shot});
 assert(await expr(b.buildTeardownExpression()));
 assert.deepEqual(errors,[]);fs.writeFileSync(path.join(folder,'layouts.json'),JSON.stringify(report,null,2));console.log('layouts:',report.length,'keyboard:',report.filter(r=>r.open!==null).length,'lifecycle: passed');
})().catch(e=>{console.error(e,errors);process.exitCode=1}).finally(()=>{sessionId=undefined;void call('Browser.close')});
