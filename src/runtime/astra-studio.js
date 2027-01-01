// Ad Astra Studio • no I/O. Editing is local to the dialog; only Apply sends a delta.
(function (G) {
  'use strict';
  const phases = new Map([
    ['lunar', ['TRM-01', 'Lunar', '月穹', 'Warm ivory', false]],
    ['starfield', ['ORB-02', 'Starfield', '星野', 'Signal red', true]],
    ['rhine', ['RL-03', 'Rhine', '莱茵', 'Sepia paper', false]],
    ['stasis', ['ST-04', 'Stasis', '静止', 'Amber glow', true]],
    ['monochrome', ['PR-05', 'Monochrome', '黑白', 'Silver print', false]],
    ['cathode', ['FR-06', 'Cathode', '阴极', 'Phosphor', true]],
  ]);
  const hour = (n, fallback) => Number.isInteger(n) && n >= 0 && n < 24 ? n : fallback;
  const clock = h => String(h).padStart(2, '0') + ':00';
  function phase(cfg, baseDark, date) {
    if (cfg.astraSchedule === 'on') {
      const day = hour(cfg.astraDayHour, 7), night = hour(cfg.astraNightHour, 19);
      const h = (date || new Date()).getHours();
      if (day !== night && Number.isFinite(h)) {
        // Half-open arcs on a local 24-hour dial, including a day spanning midnight.
        const daytime = (h - day + 24) % 24 < (night - day + 24) % 24;
        const name = daytime ? cfg.astraDay : cfg.astraNight;
        return phases.has(name) ? name : daytime ? 'lunar' : 'starfield';
      }
    }
    return phases.has(cfg.astraPhase) ? cfg.astraPhase : baseDark ? 'starfield' : 'lunar';
  }
  const dark = (cfg, baseDark, date) => phases.get(phase(cfg, baseDark, date))[4];

  // One wall-clock check per minute while scheduled. Recompute on resume rather
  // than adding 24h, which would miss DST, clock adjustments and zone changes.
  function scheduler(config, resync, tryOpening) {
    let timer = 0, last;
    function refresh() {
      G.clearTimeout(timer);
      const cfg = config();
      if (cfg.astraSchedule !== 'on' || document.hidden) return;
      const now = new Date();
      last = phase(cfg, false, now);
      timer = G.setTimeout(check, 60000 - now.getSeconds()*1000 - now.getMilliseconds() + 20);
    }
    function check() {
      tryOpening();
      const cfg = config();
      if (cfg.astraSchedule === 'on' && phase(cfg, false) !== last) resync();
      refresh();
    }
    const events = [[G,'focus'],[G,'pageshow'],[document,'visibilitychange']];
    for (const [target, event] of events) target.addEventListener(event, check);
    return {refresh, destroy() {
      G.clearTimeout(timer);
      for (const [target, event] of events) target.removeEventListener(event, check);
    }};
  }

  const styles = `
  .ax-studio,.ax-intro{box-sizing:border-box;pointer-events:auto;position:fixed;inset:0;margin:auto;padding:0;overflow:hidden;max-width:none;max-height:none;border:1px solid var(--ax-sideBorder);border-radius:20px;color:var(--ax-ink);background:var(--ax-bg);box-shadow:0 25px 90px #06080d70;color-scheme:var(--ax-scheme);font:500 14px/1.45 var(--ax-label);-webkit-app-region:no-drag}
  :is(.ax-studio,.ax-intro)::backdrop{background:#070b147d;pointer-events:auto}
  .ax-studio{width:min(1000px,100vw - 32px);height:min(676px,100dvh - 32px);background:var(--ax-pop);box-shadow:var(--ax-press);border-radius:14px}
  .ax-studio[open]{display:grid;grid-template-rows:auto auto minmax(0,1fr) auto}
  .ax-studio :is(.as-head,.as-nav,.as-body,.as-foot),.ax-intro{--edge:var(--ax-sideBorder);--muted:var(--ax-ink2);--signal:var(--ax-accentStrong)}
  .ax-studio :where(.as-head,.as-nav,.as-body,.as-foot) *,.ax-intro *{box-sizing:border-box;min-width:0}
  .ax-studio [hidden]{display:none!important}
  .as-head,.as-foot,.as-nav,.as-field,.as-order,.as-key,.as-info{display:flex;align-items:center;gap:12px}
  .as-head,.as-foot,.as-nav{padding:0 26px}
  .as-head{height:74px;background:var(--ax-tri) 26px top / 105px 4px no-repeat}
  .as-head b{font:630 21px/1 var(--ax-display);letter-spacing:.01em}
  .as-head small,.as-info,.as-sim small,.as-kicker,.as-foot small{font:500 11px/1.4 var(--ax-mono);letter-spacing:.06em}
  .as-head small,.as-kicker{color:var(--signal)}
  .as-seal{display:block;position:relative;width:34px;height:34px;flex:none;border:1px solid var(--ax-ink);border-radius:50%;background:radial-gradient(circle,var(--signal) 0 17%,transparent 19%),repeating-conic-gradient(var(--ax-ink3) 0 3deg,transparent 3deg 30deg);box-shadow:inset 0 0 0 4px var(--ax-bg)}
  .as-seal:before{content:'';position:absolute;inset:7px;background:var(--ax-bg);border-radius:50%}
  .as-seal:after{content:'';position:absolute;inset:11px -6px;transform:rotate(-32deg);border:2px solid var(--signal);border-radius:50%}
  :is(.ax-studio,.ax-intro) :where(button,select,input){font:inherit;color:inherit;accent-color:var(--ax-accentStrong)}
  :is(.ax-studio,.ax-intro) :where(button,select){cursor:pointer;padding:7px 13px;background:var(--ax-elev);border:1px solid var(--ax-sideBorder);border-radius:9px;min-height:36px}
  :is(.ax-studio,.ax-intro) :where(button,select):not(:disabled):hover{border-color:var(--ax-accentStrong)}
  :is(.ax-studio,.ax-intro) :focus-visible{outline:2px solid var(--ax-focusRing);outline-offset:2px}
  .ax-studio :disabled{opacity:.6;cursor:not-allowed}
  .as-head button{margin-left:auto;font:22px/1 system-ui;width:36px;padding:0;background:transparent}
  .as-nav{gap:5px;border-bottom:1px solid var(--edge)}
  .as-nav button{background:none;border:none;border-radius:7px 7px 0 0;color:var(--muted);padding:9px 16px;font-weight:600}
  .as-nav button:hover{background:var(--ax-sideHover)}
  .as-nav button[aria-current]{color:var(--signal);background:var(--ax-accentSoft);box-shadow:inset 0 -3px currentColor}
  .as-body{display:grid;grid-template-columns:minmax(0,1.17fr) minmax(0,1fr);min-height:0}
  .as-controls,.ax-modules,.as-preview{overflow:auto;overscroll-behavior:contain;scrollbar-width:thin;scrollbar-color:var(--ax-ink3) transparent;padding:24px 26px;min-height:0}
  .ax-modules{grid-column:1/-1}
  .as-controls h2{font:620 22px/1.25 var(--ax-display);margin:4px 0 15px;text-wrap:balance}
  .as-controls p,.as-preview p{font-size:13px;color:var(--muted);line-height:1.6;margin:10px 0;overflow-wrap:anywhere}
  .as-cards{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:9px;margin-block:12px}
  .as-cards button{display:grid;grid-template-columns:auto 1fr auto;align-items:center;text-align:left;position:relative;padding:9px;column-gap:10px;font-size:14px}
  .as-cards button[aria-pressed=true]{border-color:var(--signal);box-shadow:inset 0 0 0 1px var(--signal)}
  .as-cards button[aria-pressed=true]:after{content:'✓';color:var(--signal);font-weight:700;grid-column:3;grid-row:1/3}
  .as-cards small{font:11px var(--ax-mono);color:var(--muted);grid-row:2;grid-column:2}
  .as-cards b{overflow-wrap:anywhere}
  .as-swatch{display:block;width:42px;height:42px;border-radius:7px;grid-row:span 2;border:1px solid #80808066;background:linear-gradient(115deg,transparent 48%,var(--ax-accentStrong) 49% 52%,transparent 53%),radial-gradient(circle at center,var(--ax-ochre) 15%,transparent 16% 42%,var(--ax-ink) 43% 45%,transparent 46%),var(--ax-bg)}
  .as-field{justify-content:space-between;min-height:47px;gap:9px;border-bottom:1px solid var(--ax-line);padding:5px 1px;font-weight:600}
  .as-controls:has([name=astraOrbit]){padding-block:14px}
  .as-controls:has([name=astraOrbit]) .as-field{min-height:42px;padding-block:3px}
  .as-field select{width:48%;font-weight:500;padding:5px 7px;text-overflow:ellipsis}
  .as-field input[type=checkbox]{appearance:auto;width:19px;height:19px;cursor:pointer}
  .as-field input[type=range]{flex:1;max-width:51%;margin-left:auto;cursor:pointer}
  .as-field output{min-width:5ch;font:13px var(--ax-mono);color:var(--signal);text-align:right}
  .as-order{margin-block:12px 4px;gap:10px}
  .as-order label{flex:1;display:grid;grid-template-columns:minmax(0,1fr);gap:4px;border:0}
  .as-order select{width:100%}
  .as-preview{display:flex;flex-direction:column;gap:14px;background:var(--ax-side);border-left:1px solid var(--edge);padding:20px}
  .as-info{justify-content:space-between;color:var(--muted);flex-wrap:wrap}
  .as-sim{position:relative;isolation:isolate;display:flex;flex-direction:column;justify-content:space-between;gap:18px;flex:1;min-height:240px;overflow:hidden;border-radius:15px;padding:20px;color:var(--ax-ink);border:1px solid #8885;background:radial-gradient(ellipse at 90% 15%,color-mix(in srgb,var(--ax-teal) 21%,transparent),transparent 55%),radial-gradient(ellipse at 10% 95%,color-mix(in srgb,var(--ax-ochre) 18%,transparent),transparent 57%),var(--ax-bg)}
  .as-sim:before,.as-sim:after{content:'';position:absolute;z-index:-2;inset:0;background:linear-gradient(#8882 1px,transparent 1px),linear-gradient(90deg,#8882 1px,transparent 1px);background-size:22px 22px}
  .as-sim:after{border-radius:50%;inset:12% 9% auto auto;width:42%;aspect-ratio:1;background:repeating-linear-gradient(transparent 0 3px,var(--ax-ink) 3px 4px),radial-gradient(circle at 80% 15%,var(--ax-ink),transparent 55%);opacity:.23;border:1px solid var(--ax-ink)}
  .as-sim svg{position:absolute;inset:0;width:100%;height:90%;z-index:-1;pointer-events:none}
  .as-beacon{stroke-dasharray:1 99;stroke-width:4;stroke-linecap:round;animation:ax-survey var(--period) linear infinite;display:none}
  .as-sim[data-live] .as-beacon{display:block}
  @keyframes ax-survey{to{stroke-dashoffset:-100}}
  .as-sim h3{font:620 clamp(21px,3.2vw,35px)/1.12 var(--ax-display);margin:4px 0;color:var(--ax-ink)}
  .as-sim small{color:var(--ax-accentStrong)}
  .as-info .as-expand{display:none}
  .as-preview .as-sim{flex:1 0 auto}
  .as-copy{display:grid;grid-template-columns:minmax(0,1fr);gap:.65em;border:1px solid #8886;border-radius:8px;padding:1em;font:var(--weight) var(--size)/var(--lh) var(--read);font-feature-settings:'tnum' 1,'ss01' 1;background:color-mix(in srgb,var(--ax-elev) var(--fill),transparent);overflow-wrap:anywhere}
  .as-copy h2{margin:0;font:650 1.25em/1.38 var(--ax-display);letter-spacing:.025em;padding:0 0 .32em .65em;border-bottom:1px solid #8886;background:linear-gradient(var(--ax-accentStrong),var(--ax-accentStrong)) left .18em/3px 1em no-repeat}
  .as-copy ol{margin:0;padding-inline-start:2em}.as-copy li+li{margin-top:.35em}
  .as-copy li::marker{color:var(--ax-accentStrong);font:650 1em var(--ax-label)}
  .as-copy code{font:500 .9333em var(--ax-mono);line-height:inherit;padding:1px 5px;border:1px solid #8886;border-radius:5px;background:color-mix(in srgb,var(--ax-ink) 6%,var(--ax-bg));box-decoration-break:clone}
  .as-copy a{color:var(--ax-accentStrong);text-decoration:underline;text-underline-offset:.2em;outline:2px solid currentColor;outline-offset:2px;border-radius:2px}
  .as-copy table{width:100%;table-layout:fixed;text-align:left;border-collapse:collapse;font:inherit;font-variant-numeric:tabular-nums}
  .as-copy :is(td,th){padding:.24em .6em;border-bottom:1px solid #8886}.as-copy th{font:650 .96em/1.5 var(--ax-label);background:color-mix(in srgb,var(--ax-ink) 6%,var(--ax-bg))}
  .as-copy tr>:last-child{text-align:right}
  .as-preview p{margin:0}
  .as-foot{min-height:68px;background:var(--ax-elev);border-top:1px solid var(--edge);justify-content:flex-end}
  .as-foot small{margin-right:auto;letter-spacing:0;color:var(--muted)}
  .as-foot .as-apply{background:var(--ax-rowActiveBg);color:var(--ax-rowActiveInk);font-weight:650;padding-inline:22px}
  .ax-intro[open]{display:grid;justify-items:center;align-content:safe center;width:100vw;height:100dvh;border:0;border-radius:0;text-align:center;padding:24px;overflow:auto;isolation:isolate;background:var(--ax-grid),var(--ax-bg);background-size:var(--ax-gridSize);animation:ax-arrive 1.9s ease both}
  .ax-intro::backdrop{background:transparent}
  .ax-intro::before{content:'';position:absolute;inset:0;margin:auto;width:72vw;height:38vmin;border:1px solid color-mix(in srgb,var(--signal) 42%,transparent);border-radius:50%;transform:rotate(-15deg);z-index:-1;background:radial-gradient(ellipse,var(--ax-bg) 30%,transparent 71%)}
  .ax-intro::after{content:'';position:absolute;inset:auto 0 0;height:4px;background:var(--ax-tri);transform-origin:left;animation:ax-sweep 1.62s ease-out both}
  .ax-intro small{font:600 11px var(--ax-mono);letter-spacing:.15em;color:var(--signal)}
  .ax-intro .as-seal{margin:0 auto 26px;animation:ax-rise 1.5s ease-out both}
  .ax-intro strong{display:block;font:620 clamp(30px,6vw,88px)/1.3 var(--ax-display);letter-spacing:.12em;text-indent:.12em}
  .ax-intro p{margin:8px 0 24px;letter-spacing:.25em}
  .ax-intro button{font:500 12px var(--ax-mono);border-radius:3px}
  @keyframes ax-arrive{0%,100%{opacity:0}12%,85%{opacity:1}}
  @keyframes ax-sweep{from{transform:scaleX(0)}to{transform:scaleX(1)}}
  @keyframes ax-rise{from{transform:rotate(-100deg) scale(.7)}to{transform:rotate(0) scale(1.1)}}
  @media (max-width:830px){.as-controls,.as-preview,.ax-modules{padding:15px}.as-cards button{padding:7px;column-gap:6px}.as-swatch{width:30px;height:34px}.as-head,.as-nav,.as-foot{padding-inline:15px}.as-cards b{font-size:13px}}
  @media (max-width:730px){
    .ax-studio{width:calc(100vw - 12px);height:calc(100dvh - 12px);border-radius:14px}
    .as-head{height:53px;gap:9px}.as-head b{font-size:17px}.as-head small,.as-preview p,.as-info>span{display:none}
    .as-nav{padding-inline:5px;gap:1px}.as-nav button{flex:1;font-size:12px;padding:6px 2px;overflow-wrap:anywhere}
    .as-body{display:flex;flex-direction:column}.as-preview{order:-1;flex:none;border:0;padding:6px;gap:5px}
    .as-info .as-expand{display:block;margin-inline:auto;font:600 12px var(--ax-label);min-height:28px;padding:3px 12px}
    .as-preview[data-expanded]{flex:1}.as-body:has(.as-preview[data-expanded]) .as-controls{display:none}
    .as-preview[data-expanded] .as-info{position:sticky;top:0;z-index:1}
    .as-sim{min-height:0;padding:9px 11px;gap:8px;border-radius:9px}
    .as-preview:not([data-expanded]) .as-sim{display:grid;grid-template-columns:36% minmax(0,1fr);align-items:center}
    .as-sim h3{font-size:clamp(13px,3.7vw,19px);overflow-wrap:anywhere}.as-sim small{font-size:10px;letter-spacing:0}
    .as-preview:not([data-expanded]) .as-copy{padding:4px 7px;max-height:4em;overflow:hidden;gap:.2em}
    .as-preview:not([data-expanded]) .as-copy :is(h2,table,li+li){display:none}
    .as-controls{padding:12px}.as-controls h2{font-size:18px;margin-bottom:8px}
    .as-foot{min-height:55px;gap:6px;padding-inline:9px}.as-foot button{padding-inline:9px;flex:none}.as-foot .as-apply{padding-inline:12px}
  }
  @media (max-width:420px){.as-cards{gap:6px}.as-cards button{padding:5px}.as-cards b{font-size:12px}.as-swatch{width:22px}.as-cards small{font-size:10px}.as-head .as-seal{display:none}}
  @media (max-height:450px){.as-head{height:42px}.as-foot{min-height:48px}}
  @media (max-height:450px) and (max-width:730px){.as-body{overflow:auto;overscroll-behavior:contain}.as-controls{overflow:visible;flex:none}}
  @media (forced-colors:active),(prefers-reduced-motion:reduce){.as-beacon,.ax-intro .as-seal{animation:none!important}}
  @media (forced-colors:active){.as-nav button[aria-current],.as-cards button[aria-pressed=true]{outline:2px solid Highlight;outline-offset:-3px}.as-sim svg,.as-sim:after{display:none}}
  @media (prefers-reduced-transparency:reduce),(prefers-contrast:more){.as-copy{background:var(--ax-elev)}}`;

  function el(tag, cls, text) {
    const node = document.createElement(tag);
    if (cls) node.className = cls;
    if (text !== undefined) node.textContent = text;
    return node;
  }
  function button(text, click, cls) {
    const b = el('button', cls, text);
    b.type = 'button'; b.onclick = click;
    return b;
  }
  function preview(parent, t) {
    const info = el('div','as-info'), state = el('span');
    const expandLabel=t('缩略预览 · 展开 1:1','Thumbnail · Expand 1:1');
    const expand=button(expandLabel,()=>{
      const full=parent.toggleAttribute('data-expanded');
      expand.setAttribute('aria-expanded',String(full));
      expand.textContent=full?t('收起预览','Collapse preview'):expandLabel;
      parent.scrollTop=0;
    },'as-expand');
    expand.setAttribute('aria-expanded','false');
    info.append(el('span','',t('模拟预览','SIMULATION')), state, expand);
    const panel = el('div','as-sim'), title = el('div'), code = el('small'), name = el('h3'), copy = el('div','as-copy');
    title.append(code, name);
    const steps=el('ol'), first=el('li'), second=el('li'), link=el('a','',t('观测记录','Survey log'));
    link.title=t('链接与键盘焦点示例','Example link with keyboard focus');
    first.append(t('检查轨迹文件 ','Check '),el('code','','orbit/track.ts'));
    second.append(t('校准完成，查看','Calibrated. See '),link);
    steps.append(first,second);
    const table=el('table');
    for(const [name,value,tag] of [[t('测站','Station'),'UTC','th'],[t('月面','Lunar'),'07:15','td'],[t('近地','Earth'),'19:30','td']]){
      const row=table.insertRow();row.append(el(tag,'',name),el(tag,'',value));
    }
    copy.append(el('h2','',t('轨道观测','Orbit survey')),steps,table);
    // A schematic SVG, never a second renderer or a clone of the user's transcript.
    const ns='http://www.w3.org/2000/svg', map=document.createElementNS(ns,'svg');
    map.setAttribute('viewBox','0 0 400 300'); map.setAttribute('preserveAspectRatio','none'); map.setAttribute('aria-hidden','true');
    function path(stroke, cls) {
      const p=document.createElementNS(ns,'path');
      p.setAttribute('stroke',stroke); p.setAttribute('fill','none'); p.setAttribute('pathLength','100');
      if (cls) p.setAttribute('class',cls);
      map.append(p); return p;
    }
    const stars=path('currentColor'), guide=path('var(--ax-accentStrong)'), beacon=path('var(--ax-accentStrong)','as-beacon');
    stars.setAttribute('stroke-linecap','round'); stars.setAttribute('stroke-width','1.7'); guide.setAttribute('opacity','.55');
    const dots=Array.from({length:110},(_,i)=>`M${(i*137+22)%400} ${(i*i*17+3*i+14)%300}h.01`);
    panel.append(map, title, copy);
    parent.append(info,panel,el('p','',t('预览使用示例文本，不会更改当前会话。','Only sample text is shown. Your workspace stays unchanged.')));
    return (cfg, key, live, time) => {
      const [id,label,zh,en] = phases.get(key);
      const variant = ['lunar','starfield'].includes(key) && ['amber','tide'].includes(cfg.astraPalette) ? '-'+cfg.astraPalette : '';
      panel.setAttribute('part','ax-'+key+variant); panel.dataset.phase=key;
      code.textContent=id+' / '+t(zh,en); name.textContent=label;
      state.textContent=(time==null?'':clock(time)+' · ')+ (live?t('动态','Live'):t('静态','Still'));
      panel.toggleAttribute('data-live',live);
      const density=cfg.astraDensity==='compact'?'compact':cfg.astraDensity==='relaxed'?'relaxed':'normal';
      const style=panel.style;
      style.setProperty('--lh',`var(--ax-lh-${density})`);
      style.setProperty('--size',`var(--ax-size-${density})`);
      style.setProperty('--weight',phases.get(key)[4]?'400':'450');
      style.setProperty('--read',cfg.astraFont==='system'?'var(--ax-font-system)':cfg.astraFont==='serif'?'var(--ax-font-serif)':'var(--ax-mono)');
      style.setProperty('--fill',cfg.astraGlass==='clear'?'81%':cfg.astraGlass==='soft'?'92%':'100%');
      style.setProperty('--period',1200/cfg.astraSpeed+'s');
      const route = cfg.astraPath==='wave'?'M15 141C15 11 385 271 385 141S15 271 15 141Z':cfg.astraPath==='drift'?'M58 137C64 2 340 2 350 136S38 276 58 137Z':'M21 190A183 47 -16 1 1 379 90A183 47 -16 1 1 21 190Z';
      guide.setAttribute('d',route); beacon.setAttribute('d',route);
      map.style.opacity=cfg.astraIntensity==='soft'?'.42':cfg.astraIntensity==='vivid'?'1':'.79';
      stars.setAttribute('d',cfg.astraOrbit==='on'?dots.slice(0,Math.round(cfg.astraStars*.55)).join(''):'');
    };
  }

  const openings=[
    ['穿过长夜，抵达群星。','Through the night, to the stars.'],
    ['星图之外，仍有航路。','Beyond the chart, a course remains.'],
    ['再向前一步，就是未知。','One step further into the unknown.'],
    ['今夜，向天空借一束光。','Tonight, borrow a little starlight.'],
    ['地平线不是终点。','The horizon is not the end.'],
    ['让第一行坐标，指向群星。','Let the first bearing point to the stars.'],
    ['倒数归零，孤星启程。','At zero, a lone star sets out.'],
    ['飞过云层，再回望故乡。','Above the clouds, look back at home.'],
    ['把未解的问题带上轨道。','Carry the question into orbit.'],
    ['天亮以前，再看一眼月亮。','One last look at the moon before dawn.']
  ];

  const allowsMotion = cfg => cfg.performanceMode!=='performance' && !['subtle','off'].includes(cfg.motionLevel);
  function pickOpening(prior) {
    const skipPrior=Number.isInteger(prior) && prior>=0 && prior<openings.length;
    const pick=Math.floor(Math.random()*(openings.length-(skipPrior?1:0)));
    return skipPrior && pick>=prior ? pick+1 : pick;
  }
  // The supervised launcher shares the schedule, settings and copy, not the DOM.
  if (typeof document==='undefined' && typeof module!=='undefined') {
    module.exports={dark,allowsMotion,pickOpening,openings};
    return;
  }

  function create({shadow,config,patch,lang,dismiss,resync,modules,baseDark,startup=true,openingIndex}) {
    let lastOpening;
    let dialog, intro, introTimer, disposed=false, first=startup, page='phase', edits={}, simHour, language;
    const sheet=el('style','',styles);
    shadow.append(sheet);
    const t=(zh,en)=>lang().startsWith('zh')?zh:en;
    const quiet=G.matchMedia('(prefers-reduced-motion: reduce), (forced-colors: active)');
    const motion=cfg=> !quiet.matches && allowsMotion(cfg);
    function skip() {
      G.clearTimeout(introTimer);
      if (intro) { intro.close(); intro.remove(); intro=null; }
    }
    function prologue(previewOnly=false) {
      if (intro || document.hidden || !motion(config()) || document.querySelector('dialog:modal')) return;
      intro=el('dialog','ax-intro'); intro.setAttribute('aria-label','Ad Astra');
      lastOpening=pickOpening(lastOpening ?? openingIndex?.());
      intro.append(el('i','as-seal'),el('small','','RHINE LAB  //  LONE TRAIL'),el('strong','','AD ASTRA'),el('p','',t(...openings[lastOpening])),button(t('跳过','Skip'),skip));
      intro.oncancel=e=>{e.preventDefault();skip()};
      intro.previewOnly=previewOnly;
      shadow.append(intro); intro.showModal(); introTimer=G.setTimeout(skip,1900);
      if (!previewOnly) openingIndex?.(lastOpening);
    }
    const isOpen=()=>Boolean(dialog?.open);
    let update;
    function close() {
      if (dialog) { dialog.close(); dialog.remove(); dialog=null; }
      edits={}; update=null;
    }
    const draft=()=>({...config(),...edits});
    function edit(key, value) {
      if (value===config()[key]) delete edits[key]; else edits[key]=value;
    }
    function selectPhase(value) {
      edit('astraPhase',value); edit('astraSchedule','off'); update();
    }
    function render() {
      language=lang(); dialog.lang=language;
      const pages=[['phase',t('相位','Phase')],['schedule',t('日程','Schedule')],['type',t('排印','Type')],['sky',t('星空','Sky')]];
      if (modules) pages.push(['modules',t('模块','Modules')]);
      if (!pages.some(([id])=>id===page)) page='phase';
      const head=el('div','as-head'), nav=el('nav','as-nav'), body=el('div','as-body'), foot=el('div','as-foot');
      const exit=button('×',close);
      exit.setAttribute('aria-label',t('关闭，不应用','Close without applying'));
      head.append(el('i','as-seal'),el('b','','Ad Astra Studio'),el('small','',t('孤星控制中心','CONTROL CENTER')),exit);
      nav.setAttribute('aria-label',t('设置类别','Settings categories'));
      for (const [id,text] of pages) {
        const b=button(text,()=>{if (page!==id) {page=id;render();}});
        b.dataset.page=id;
        if (id===page) b.setAttribute('aria-current','page');
        nav.append(b);
      }
      dialog.replaceChildren(head,nav,body,foot);
      if (dialog.open) nav.querySelector('[aria-current]').focus({preventScroll:true});
      if (page==='modules') {
        const container=el('div','ax-modules'); body.append(container); foot.hidden=true; update=null;
        modules(container); return;
      }
      const controls=el('div','as-controls'), sim=el('div','as-preview');
      body.append(controls,sim);
      const paint=preview(sim,t), fields=new Map(), buttons=new Map();
      const status=el('small'); status.setAttribute('role','status');
      const apply=button(t('应用','Apply'),()=>{
        const changes={...edits}; close(); patch(changes);
      },'as-apply');
      foot.append(status,button(t('取消','Cancel'),close),apply);
      function title(index, text) {
        controls.append(el('span','as-kicker',`0${index}  /  AD ASTRA`),el('h2','',text));
      }
      function note(text) {const n=el('p','',text); controls.append(n); return n;}
      function field(key,label,choices,container=controls) {
        const row=el('label','as-field'), input=el(Array.isArray(choices)?'select':'input');
        row.append(el('span','',label),input); container.append(row);
        if (Array.isArray(choices)) {
          for (const [value,text] of choices) input.add(new Option(text,String(value)));
        } else if (choices) {
          Object.assign(input,{type:'range',...choices}); row.append(el('output'));
        } else input.type='checkbox';
        input.name=key; fields.set(key,input);
        input.oninput=()=>{
          if (key==='preview') simHour=Number(input.value);
          else if (key==='astraPhase') return selectPhase(input.value);
          else edit(key,input.type==='checkbox'?(input.checked?'on':'off'):
            input.type==='range'||key.endsWith('Hour')?Number(input.value):input.value);
          update();
        };
        return input;
      }
      const options=Array.from(phases,([key,[,label,zh]])=>[key,t(zh+' · '+label,label)]);
      let hint;
      if (page==='phase') {
        title(1,t('选择工作区相位','Choose a workspace phase'));
        const mode=field('astraPhase',t('明暗与相位','Appearance'),[['auto',t('跟随明暗','Follow light / dark')],...options]);
        const scheduleLabel=new Option(t('按日程','Scheduled'),'scheduled');
        scheduleLabel.disabled=true; scheduleLabel.hidden=true; mode.add(scheduleLabel);
        const cards=el('div','as-cards'); controls.append(cards);
        for (const [key,[id,label,zh]] of phases) {
          const b=button('',()=>selectPhase(key)), swatch=el('i','as-swatch');
          swatch.setAttribute('part','ax-'+key); b.dataset.phase=key;
          b.append(swatch,el('b','',label),el('small','',t(zh+' / ','')+id));
          cards.append(b); buttons.set(key,b);
        }
        field('astraPalette',t('基础相位配色','Base palette'),[['original',t('原色','Original')],['tide',t('潮汐','Tide')],['amber',t('琥珀','Amber')]]);
        hint=note('');
      } else if (page==='schedule') {
        title(2,t('昼夜自动日程','Day & night schedule'));
        field('astraSchedule',t('按本地时间切换','Switch on local time'));
        const hours=Array.from({length:24},(_,h)=>[h,clock(h)]);
        for (const [key,label] of [['astraDay',t('日间','Day')],['astraNight',t('夜间','Night')]]) {
          const row=el('div','as-order'); controls.append(row);
          field(key+'Hour',label+t('开始',' starts'),hours,row); field(key,label+t('相位',' phase'),options,row);
        }
        field('preview',t('模拟时刻','Simulated time'),{min:0,max:23,step:1});
        hint=note('');
      } else if (page==='type') {
        title(3,t('阅读与界面','Reading & surfaces'));
        field('astraFont',t('正文字体','Body font'),[['astra',t('孤星等宽','Astra Mono')],['system',t('系统黑体','System sans')],['serif',t('衬线','Serif')]]);
        field('astraDensity',t('阅读密度','Reading density'),[['compact',t('紧凑','Compact')],['normal',t('标准','Standard')],['relaxed',t('舒展','Relaxed')]]);
        field('astraGlass',t('面板质感','Surface'),[['solid',t('实色','Solid')],['soft',t('柔光','Soft')],['clear',t('通透','Clear')]]);
        note(t('正文与输入框使用所选字体，密度仅改变正文。代码仍用等宽字体。','The conversation and composer share the selected font. Density changes only the conversation. Code stays monospace.'));
        field('astraIntro',t('启动时播放序幕','Play opening on startup'));
        const replay=button(t('预览开屏动画','Preview opening'),()=>prologue(true));
        replay.disabled=!motion(config()); controls.append(replay);
        note(t('可按 Esc 跳过。低动效、性能优先或强制颜色模式下不播放。','Press Esc to skip. Reduced motion, performance mode or forced colors skip the opening.'));
      } else {
        title(4,t('星空轨迹','Sky choreography'));
        field('astraOrbit',t('动态星空','Animated sky'));
        field('astraGlow',t('鼠标跟随光晕','Pointer glow'));
        field('astraRipple',t('鼠标点击波纹','Click ripples'));
        field('astraPath',t('信标轨迹','Beacon path'),[['orbit',t('双轨道','Orbits')],['wave',t('双曲波','Waves')],['drift',t('漂移','Drift')]]);
        field('astraSpeed',t('移动速度','Speed'),{min:25,max:200,step:1});
        field('astraStars',t('动态星点','Moving stars'),{min:0,max:200,step:1});
        field('astraIntensity',t('光效强度','Intensity'),[['soft',t('轻柔','Soft')],['normal',t('标准','Normal')],['vivid',t('鲜明','Vivid')]]);
        field('astraFps',t('帧率上限','Frame limit'),['15','30','60'].map(n=>[n,n+' FPS']));
        hint=note('');
      }
      update=()=>{
        const cfg=draft(), scheduled=cfg.astraSchedule==='on', invalid=scheduled && cfg.astraDayHour===cfg.astraNightHour;
        const simulating=page==='schedule' && scheduled;
        const key=phase(cfg,baseDark?.()??document.documentElement.dataset.cxPrismAstra==='starfield',simulating?{getHours:()=>simHour}:null);
        const live=motion(cfg) && cfg.astraOrbit==='on';
        const base=['lunar','starfield'].includes(key);
        for (const [k,input] of fields) {
          if (input.type==='checkbox') input.checked=cfg[k]==='on';
          else input.value=k==='preview'?simHour:k==='astraPhase'&&scheduled?'scheduled':cfg[k];
          if (input.type==='range') {
            const text=k==='preview'?clock(simHour):input.value+'%';
            input.nextElementSibling.textContent=text;
            input.setAttribute('aria-valuetext',text);
          }
          input.disabled=(k==='astraPalette'&&!base)||(k==='preview'&&!simulating);
        }
        for (const [id,b] of buttons) b.setAttribute('aria-pressed',String(!scheduled && cfg.astraPhase===id));
        if (page==='phase') hint.textContent=scheduled?t('当前按日程切换。手动选择相位或跟随明暗将关闭日程。','Schedule active. Choosing a phase or Follow turns it off.'):
          t('跟随明暗时使用 Lunar / Starfield。基础配色仅用于这两个相位。','Follow switches between Lunar and Starfield. Only these phases use the base palette.');
        if (page==='schedule') hint.textContent=invalid?t('请选择不同的切换时刻。','Choose different start times.'):
          t('日程优先于手动相位，可跨午夜。模拟时刻只影响预览。','Scheduling overrides manual phases and can cross midnight. The time slider only affects this preview.');
        if (page==='sky') hint.textContent=motion(cfg)?t('三项可独立开关。预览只演示星空轨迹，鼠标效果请在应用后体验。','Independent switches. Only the sky is previewed. Apply to try pointer effects.'):
          t('低动效、性能优先或强制颜色模式下保持静态。','Reduced motion, performance mode or forced colors keep the sky still.');
        const dirty=Object.keys(edits).length>0;
        status.textContent=invalid?t('日程时刻冲突','Schedule conflict'):dirty?t('尚未应用','Not applied'):t('当前设置','Current settings');
        apply.disabled=invalid||!dirty;
        paint(cfg,key,live,simulating?simHour:null);
      };
      update();
    }
    function open(next='phase') {
      if (disposed || !shadow.host.isConnected) return false;
      skip();
      if (!isOpen()) {
        dismiss?.(); simHour=new Date().getHours();
        dialog=el('dialog','ax-studio'); dialog.setAttribute('aria-label','Ad Astra Studio');
        dialog.oncancel=e=>{e.preventDefault();close()};
        dialog.onkeydown=e=>e.stopPropagation();
        dialog.onclick=e=>{
          if(e.target!==dialog)return;
          const r=dialog.getBoundingClientRect();
          if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)close();
        };
        shadow.append(dialog);
      }
      page=next; render();
      if (!dialog.open) {dialog.showModal();dialog.querySelector('[aria-current]').focus({preventScroll:true});}
      return true;
    }
    function tryOpening() {
      if (!first || disposed || !shadow.host.isConnected) return;
      // Electron can mount before the first window becomes visible.
      const enabled = !isOpen() && config().astraIntro==='on' && motion(config());
      if (enabled && document.hidden) return;
      first=false;
      if (enabled) prologue();
    }
    const schedule=scheduler(config,()=>{resync(); update?.();},tryOpening);
    function refresh() {
      if (disposed) return;
      schedule.refresh();
      tryOpening();
      if (intro && (!motion(config()) || (!intro.previewOnly && config().astraIntro!=='on'))) skip();
      if (isOpen() && language!==lang()) render(); else update?.();
    }
    quiet.addEventListener('change',refresh);
    return {open, close, isOpen, currentPage:()=>page, refresh, destroy() {
      if (disposed) return;
      disposed=true; quiet.removeEventListener('change',refresh); schedule.destroy(); skip(); close(); sheet.remove();
    }};
  }
  G.AstraStudio = Object.freeze({phase,dark,create});
})(globalThis);
