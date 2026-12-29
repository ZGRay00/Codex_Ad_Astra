// R15 · lexical module of astra-flow.js. Inserted only when enabled.
    function picture(img) {
      if (!img.complete || !img.naturalWidth || !img.naturalHeight || img.closest('pre,code,[role="presentation"],[data-avatar],[data-icon]')) return null;
      const r = img.getBoundingClientRect();
      if (r.width < 64 || r.height < 48 || r.bottom <= 0 || r.right <= 0 || r.top >= innerHeight || r.left >= innerWidth) return null;
      const owner = img.closest(interactive) || img.closest('picture') || img;
      if (owner === img.closest(turn) || owner.parentElement?.closest(interactive) || !owner.closest(turn)) return null;
      return owner;
    }
    function inspectImage(n,area,existing) {
      const code = false;
        const owner = picture(n);
        if (!owner) return removeTool(n);
        if (existing && existing.node.previousElementSibling === owner) return;
        removeTool(n);
        const b = mark(button('image',tr('预览与标注','Preview & mark'),() => {
          if (b.isConnected && view.has(n) && !busy() && !covered() && inTurn(n) && picture(n) === owner) openImage(n);
        }));
        owner.after(b); tools.set(n,{code,node:b,area});
    }
    listen(document,'load',e => { if (state.images && view.has(e.target)) { dirty.add(e.target); schedule(); } });

    // Snapshot an already decoded element, never assign a source or retry via
    // the network. A tainted canvas remains viewable but is never exported.
    const urls = new Map();
    function release(url) { clearTimeout(urls.get(url)); urls.delete(url); G.URL.revokeObjectURL(url); }
    function closeImage() {
      if (!preview) return;
      const {dialog,base,canvas,sizing} = preview; preview = null;
      sizing.disconnect(); dialog.close(); dialog.remove(); base.width = canvas.width = 0;
    }
    function openImage(img) {
      const dialog = mark(element('dialog','preview')), head = element('div','head'), stage = element('div','stage');
      const title = element('strong',null,tr('图片标注','Mark up image')), status = element('div','status');
      dialog.setAttribute('aria-label',title.textContent); status.setAttribute('role','status');
      const quit = button('quit',tr('关闭','Close'),closeImage);
      const base = element('canvas'), canvas = element('canvas','canvas');
      const w = img.naturalWidth, h = img.naturalHeight;
      const scale = Math.min(1,4096/w,4096/h,Math.sqrt(6000000/(w*h)));
      canvas.width = base.width = Math.max(1,Math.round(w*scale));
      canvas.height = base.height = Math.max(1,Math.round(h*scale));
      const bg = base.getContext('2d'), pen = canvas.getContext('2d');
      if (!bg || !pen) return;
      let exportable = true;
      try { bg.drawImage(img,0,0,base.width,base.height); bg.getImageData(0,0,1,1); }
      catch { exportable = false; }
      const currentPreview = preview = {img,src:img.currentSrc,dialog,base,canvas};
      const strokes = [], colors = ['#ff423d','#09bbed','#f9c526'];
      let stroke, points = 0, color = 0, zoom = 1;
      const weight = Math.max(2,Math.max(canvas.width,canvas.height)/260);
      function segment(a,b,ink) {
        pen.lineCap = 'round'; pen.lineWidth = weight; pen.strokeStyle = ink;
        pen.beginPath(); pen.moveTo(...a); pen.lineTo(...b); pen.stroke();
      }
      function paint() {
        pen.clearRect(0,0,canvas.width,canvas.height); pen.drawImage(base,0,0);
        points = 0;
        for (const s of strokes) for (const [i,p] of s.path.entries()) {
          segment(s.path[i-1] || p,p,s.ink); points++;
        }
      }
      function draw(e) {
        if (!stroke || e.pointerId !== stroke.pointer) return;
        if (points >= 16000) { status.textContent = tr('标注已达上限，请撤销或清空。','Limit reached. Undo or clear.'); return; }
        const r = canvas.getBoundingClientRect();
        const p = [(e.clientX-r.left)*canvas.width/r.width,(e.clientY-r.top)*canvas.height/r.height];
        segment(stroke.path.at(-1) || p,p,stroke.ink); stroke.path.push(p); points++;
      }
      canvas.addEventListener('pointerdown',e => {
        if (e.button || stroke || !e.isPrimary) return;
        if (strokes.length >= 100) { status.textContent = tr('已达 100 笔上限。','100 strokes reached.'); return; }
        canvas.setPointerCapture(e.pointerId); stroke = {pointer:e.pointerId,ink:colors[color],path:[]}; strokes.push(stroke); draw(e);
      });
      canvas.addEventListener('pointermove',draw);
      for (const type of ['pointerup','pointercancel','lostpointercapture']) canvas.addEventListener(type,e => {
        if (stroke?.pointer === e.pointerId) stroke = null;
      });
      const undo = button('undo',tr('撤销','Undo'),() => { stroke = null; strokes.pop(); paint(); });
      const clear = button('erase',tr('清空','Clear'),() => { stroke = null; strokes.length=0; paint(); });
      const ink = button('ink','',() => { color = (color+1)%colors.length; inkLabel(); });
      function inkLabel() {
        ink.style.setProperty('--flow-ink',colors[color]);
        ink.textContent = tr(['红笔','蓝笔','黄笔'][color],['Red','Blue','Yellow'][color]);
        ink.title = tr('切换画笔颜色','Change pen colour');
      }
      const fit = button('zoom','',() => { zoom = zoom === 4 ? 1 : zoom*2; size(); });
      function size() {
        const width = Math.min(stage.clientWidth-4,(stage.clientHeight-4)*canvas.width/canvas.height);
        canvas.style.width = Math.max(1,width*zoom)+'px'; fit.textContent = zoom === 4 ? tr('适应','Fit') : (zoom*2)+'×';
      }
      const save = button('save',tr('下载 PNG 副本','Save PNG copy'),() => {
        if (currentPreview !== preview || !exportable || !img.isConnected || img.currentSrc !== currentPreview.src) return;
        save.disabled = true;
        try {
          canvas.toBlob(blob => {
            if (currentPreview !== preview) return;
            save.disabled = false;
            if (!blob) { status.textContent = tr('无法导出图片','Export failed'); return; }
            const link = element('a'), url = G.URL.createObjectURL(blob);
            urls.set(url,setTimeout(() => release(url),30000));
            link.href = url; link.download = 'astra-annotated.png'; link.click();
            status.textContent = tr('已请求下载。若无响应，可能被宿主拦截。','Download requested. Your host may block it.');
          },'image/png');
        } catch { save.disabled = false; status.textContent = tr('无法导出图片','Export failed'); }
      });
      save.disabled = !exportable;
      status.textContent = exportable ? `${canvas.width} × ${canvas.height} · ` + (scale < 1 ? tr('已缩小 · ','Scaled · ') : '') +
        tr('拖动标注，原图不变。关闭后丢弃。','Drag to draw. Original unchanged. Close to discard.') :
        tr('来源受限，仅预览，不可导出。','Source restricted. Preview only; export disabled.');
      inkLabel(); paint(); head.append(title,fit,ink,undo,clear,save,quit); stage.append(canvas); dialog.append(head,stage,status);
      const sizing = new ResizeObserver(size); sizing.observe(stage); currentPreview.sizing = sizing;
      dialog.addEventListener('close',() => { sizing.disconnect(); if (preview === currentPreview) closeImage(); });
      document.body.append(dialog); dialog.showModal(); size();
    }
