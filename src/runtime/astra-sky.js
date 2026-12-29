// Astra only. One transparent, non-interactive backing store per mounted plate.
(function (G) {
  'use strict';
  if (!G.__cxAstraSkin) return;
  const tau = Math.PI * 2;
  // [outer beacon, inner beacon, horizon, stars]. Explicit sRGB samples
  // avoid computed-style reads and keep light-day trails visible on paper.
  const original = [['#c5730e','#b42d27','#2b968c','#704329'], ['#ffc366','#ff7465','#82e1da','#fff3d6']];
  const tide = [['#3360af','#04766e','#277f9d','#244b66'], ['#80acff','#48e5bd','#77dbea','#dcfaff']];
  const amber = [['#b14038','#975300','#267d7c','#74422b'], ['#ff9381','#ffbd55','#7dd1c2','#fff1cc']];
  const samplesByPhase = new Map([
    ['rhine', ['#b56010','#a03b06','#58896c','#603d22']],
    ['stasis', ['#f59153','#ffcb74','#b8c093','#fff6d2']],
    ['monochrome', ['#484848','#212121','#919191','#343434']],
    ['cathode', ['#aaaaaa','#f1f1f1','#bbbbbb','#ffffff']],
  ]);
  const percent = (n, min) => Number.isFinite(n) ? Math.max(min, Math.min(200, n))/100 : 1;
  const orbits = [[638,164,5.7,34,0.36], [578,129,-16.6,-25,3.5]].map(([rx,ry,deg,period,start]) => ({
    rx, ry, c: Math.cos(deg*tau/360), s: Math.sin(deg*tau/360), rate: tau/period, start,
  }));
  // Sample the exact SVG ellipses, including their rotation before the nonuniform viewport scale.
  function point(o, a, w, h, path) {
    if (path === 'wave') return [(.5+.46*Math.cos(a))*w, (.5+o.s*.58+.19*Math.sin(2*a))*h];
    if (path === 'drift') return [(.5+.38*Math.sin(a)+.08*Math.sin(3*a))*w, (.5+.4*Math.cos(a+o.s*3))*h];
    const x = o.rx*Math.cos(a), y = o.ry*Math.sin(a);
    return [(725 + x*o.c - y*o.s)*w/1450, (410 + x*o.s + y*o.c)*h/840];
  }
  function halo(color) {
    const img = document.createElement('canvas');
    img.width = img.height = 192;
    const g = img.getContext('2d');
    if (!g) return null;
    const fade = g.createRadialGradient(96,96,0,96,96,96);
    fade.addColorStop(0,color); fade.addColorStop(.46,color+'74'); fade.addColorStop(1,color+'00');
    g.fillStyle = fade; g.fillRect(0,0,192,192);
    return img;
  }
  G.__cxAstraSkin.createSky = function (plate, surface) {
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext?.('2d',{alpha:true});
    if (!ctx || !G.ResizeObserver || !G.requestAnimationFrame) return null;
    canvas.className = 'ax-sky'; canvas.hidden = true;
    plate.appendChild(canvas);
    const reduce = G.matchMedia('(prefers-reduced-motion: reduce)');
    const contrast = G.matchMedia('(forced-colors: active)');
    let width = 0, height = 0, phase, ink, colors, halos;
    let allowed = false, disposed = false, running = false, raf = 0;
    let last = null, due = 0, seconds = 0, gain = 1, interval = 1000/30;
    let orbit = false, follow = false, ripple = false, painted = false;
    let pointer = null, pulses = [];
    let path, speed = 1, density = 1, elapsed = 0;
    const stars = Array.from({length:240}, (_,i) => ({
      x:(i*.618033989+.12)%1, y:(i*.414213562+.08)%1,
      speed:2.1+(i%7)*.66, size:.62+(i%5)*.21, offset:i*2.39,
    }));
    function glow(n,x,y,rx,ry,alpha) {
      if (!halos[n]) return;
      ctx.globalAlpha = alpha;
      ctx.drawImage(halos[n],x-rx,y-ry,rx*2,ry*2);
    }
    function circle(x,y,r) {
      ctx.beginPath(); ctx.arc(x,y,r,0,tau);
    }
    function background(t,w,h) {
      // Warm and cool luminous fronts travel independently across opposite horizons.
      glow(2,w*(.68+.26*Math.sin(t*.29)),h*(.04+.09*Math.sin(t*.43)),w*.47,h*.39,.19);
      glow(1,w*(.27+.23*Math.cos(t*.26)),h*(.91+.07*Math.cos(t*.38)),w*.41,h*.38,.15);
      glow(0,w*(.13+.15*Math.sin(t*.22)),h*(.38+.23*Math.cos(t*.31)),w*.28,h*.46,.095);
      ctx.fillStyle = ink;
      const count = Math.round(density*Math.min(120,Math.max(32,w*h/10500)));
      for (let i=0;i<count;i++) {
        const p=stars[i], cycle=t*p.speed*.38+p.offset;
        const x=(p.x*w+t*p.speed)%w, y=(p.y*h+Math.sin(cycle*.36)*6+h)%h;
        const light=.5+.5*Math.sin(cycle);
        ctx.globalAlpha=(.14+.63*light)*Math.min(1,x/16,(w-x)/16,y/16,(h-y)/16);
        const r=p.size*(.71+.35*light);
        circle(x,y,r);ctx.fill();
        if (i%9===0) {
          ctx.fillRect(x-.42,y-3*r,.84,6*r); ctx.fillRect(x-2*r,y-.4,4*r,.8);
        }
      }
      for (let i=0;i<2;i++) {
        const o=orbits[i], a=o.start+t*o.rate;
        ctx.strokeStyle=ctx.fillStyle=colors[i];
        const head=point(o,a,w,h,path);
        let [x,y]=head;
        for (let k=1;k<=14;k++) {
          const [u,v]=point(o,a-k*.014*Math.sign(o.rate),w,h,path);
          ctx.globalAlpha=.85*(1-k/15)**2; ctx.lineWidth=2.7-k*.11;
          ctx.beginPath(); ctx.moveTo(x,y); ctx.lineTo(u,v); ctx.stroke();
          x=u; y=v;
        }
        [x,y]=head;
        glow(i,x,y,25,25,.47); ctx.globalAlpha=.82; ctx.lineWidth=1;
        circle(x,y,8+1.5*Math.sin(3*t+i)); ctx.stroke();
        ctx.globalAlpha=1; circle(x,y,4); ctx.fill();
        ctx.fillStyle=phase==='starfield'?'#fff6cd':'#fff'; circle(x,y,2); ctx.fill();
      }
    }
    function draw() {
      ctx.clearRect(0,0,width,height);
      if (running && orbit) background(seconds,width,height);
      if (pointer) {
        const [x,y]=pointer;
        glow(2,x,y,136,136,.28); glow(0,x,y,38,38,.23);
      }
      if (pulses.length) pulses=pulses.filter(p=>elapsed-p.t<.94);
      painted=!!((running && orbit) || pointer || pulses.length);
      for (const p of pulses) {
        const k=(elapsed-p.t)/.94;
        for (let j=0;j<2;j++) {
          ctx.globalAlpha=(1-k)**2*.92; ctx.strokeStyle=colors[j?2:0];ctx.lineWidth=1.8-k;
          circle(p.x,p.y,4+(1-(1-k)**2)*(j?84:124));ctx.stroke();
        }
      }
    }
    function request() {
      if (running && !raf) raf=G.requestAnimationFrame(frame);
    }
    function frame(now) {
      raf=0;
      if (!running || !plate.isConnected || document.hidden) return reconcile();
      if (now+.6<due) return request();
      // Integrate speed changes; keep pointer responses on real time.
      const dt=last===null?0:Math.max(0,Math.min(120,now-last))/1000;
      elapsed+=dt;
      if (orbit) seconds+=dt*speed;
      last=now; due=due && now-due<interval ? due+interval : now+interval;
      draw();
      if (orbit || pulses.length) request();
      else last=null; // The backing store retains a stationary glow without a loop.
    }
    // Erase removed layers synchronously, even if there will be no next frame.
    function flush() {
      if (!running || (!orbit && !pulses.length)) {
        if (raf) G.cancelAnimationFrame(raf);
        last=null; due=raf=0;
      }
      if (painted || pointer || pulses.length) draw();
    }
    let moving=false, clicking=false;
    function listen(type,fn,on) {
      const capture=type!=='pointerleave';
      if (on) surface.addEventListener(type,fn,{capture,passive:true});
      else surface.removeEventListener(type,fn,capture);
    }
    function reconcile() {
      const active=!!(allowed && width && height && plate.isConnected && !disposed && !document.hidden && !reduce.matches && !contrast.matches);
      // Ripple-only never needs a movement listener or a layout read on hover.
      const move=active && follow, click=active && ripple;
      if (moving!==move) listen('pointermove',position,move);
      if (clicking!==click) listen('pointerdown',position,click);
      if ((moving || clicking)!==(move || click)) {
        listen('pointerleave',leave,move || click);
        listen('pointercancel',leave,move || click);
      }
      moving=move; clicking=click;
      if (active===running) return;
      running=active; canvas.hidden=!active;
      if (!active) { pointer=null; pulses=[]; flush(); }
      else if (orbit) request();
    }
    const observer = new G.ResizeObserver(([entry])=>{
      if (disposed) return;
      width=entry.contentRect.width; height=entry.contentRect.height;
      if (width && height) {
        const scale=Math.min(G.devicePixelRatio||1,1.5,Math.sqrt(2200000/(width*height)),4096/Math.max(width,height));
        canvas.width=Math.max(1,Math.floor(width*scale)); canvas.height=Math.max(1,Math.floor(height*scale));
        ctx.setTransform(canvas.width/width,0,0,canvas.height/height,0,0);
        due=0;
      } else canvas.width=0;
      painted=false;
      reconcile();
      if (pointer) request();
    });
    observer.observe(plate);
    function leave() {
      if (!pointer && !pulses.length) return;
      pointer=null; pulses=[]; flush();
    }
    function position(e) {
      const click=e.type==='pointerdown';
      if (!running || e.isPrimary===false || (click && e.button!==0)) return;
      const track=follow && e.pointerType!=='touch';
      if (!track && !(click && ripple)) return;
      if (e.target?.closest?.('#codex-prism-host,[role="dialog"],[role="menu"],[data-cx-prism-ignore]')) return leave();
      const r=plate.getBoundingClientRect();
      if (!r.width || !r.height) return leave();
      const x=(e.clientX-r.left)*width/r.width, y=(e.clientY-r.top)*height/r.height;
      if (x<0 || y<0 || x>width || y>height) return leave();
      if (track && (pointer?.[0]!==x || pointer[1]!==y)) {
        pointer=[x,y]; request();
      }
      if (click && ripple) {
        if (pulses.length===5) pulses.shift();
        pulses.push({x,y,t:elapsed}); request();
      }
    }
    for (const mq of [reduce,contrast]) mq.addEventListener('change',reconcile);
    return {
      sync(next,animate,cfg={}) {
        const palette=cfg.astraPalette==='tide'?tide:cfg.astraPalette==='amber'?amber:original;
        const samples=samplesByPhase.get(next) || palette[next==='starfield'?1:0];
        path=cfg.astraPath==='wave'||cfg.astraPath==='drift'?cfg.astraPath:'orbit';
        speed=percent(cfg.astraSpeed,25); density=percent(cfg.astraStars,0);
        const recolor=colors!==samples;
        if (recolor) {
          phase=next; colors=samples; ink=colors[3];
          halos=colors.slice(0,3).map(halo);
          due=0;
        }
        const strength=cfg.astraIntensity==='soft'?.42:cfg.astraIntensity==='vivid'?1:.79;
        if (strength!==gain || !canvas.style.opacity) { gain=strength; canvas.style.opacity=String(gain); }
        const nextInterval=1000/(cfg.astraFps==='15'?15:cfg.astraFps==='60'?60:30);
        if (interval!==nextInterval) { interval=nextInterval; due=0; }
        const previousOrbit=orbit;
        orbit=cfg.astraOrbit!=='off';
        follow=cfg.astraGlow==null ? orbit : cfg.astraGlow==='on';
        ripple=cfg.astraRipple==null ? orbit : cfg.astraRipple==='on';
        const removed=(previousOrbit && !orbit) || (!follow && pointer) || (!ripple && pulses.length);
        if (!follow) pointer=null;
        if (!ripple && pulses.length) pulses=[];
        allowed=!!animate && (orbit || follow || ripple);
        reconcile();
        if (!running) return;
        if (removed) flush();
        if (orbit || (recolor && pointer)) request();
      },
      destroy() {
        disposed=true;reconcile();observer.disconnect();
        for (const mq of [reduce,contrast]) mq.removeEventListener('change',reconcile);
        canvas.remove();canvas.width=canvas.height=0;
      },
    };
  };
})(globalThis);
