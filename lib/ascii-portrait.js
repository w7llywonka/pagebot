// The supplied Santa-cat reference, rendered only as colored ASCII. The body never animates.
export function createAsciiPortrait(doc, options) {
  const win = doc.defaultView, canvas = options.canvas, ctx = canvas.getContext('2d');
  const base = doc.createElement('canvas'), ink = base.getContext('2d');
  const mono = 'ui-monospace,SFMono-Regular,Menlo,Consolas,monospace';
  // Eye geometry is normalized to the supplied 736-square illustration, not a generic cat face.
  const eyes = [{x:.395,y:.550,rx:.099,ry:.106}, {x:.646,y:.555,rx:.092,ry:.100}];
  const clamp = (n, a, b) => Math.max(a, Math.min(b, n));
  let image = null, pixels = null, source = '', revision = 0, dead = false;
  let width = 0, height = 0, dpr = 1, size = 0, ox = 0, oy = 0, cw = 3, ch = 5;
  let stamp = '', raf = 0, timer = 0, last = 0, blinkStart = -1;
  let gaze = {x:0,y:0}, target = {x:0,y:0}, eyeCells = [];
  const prefs = () => options.settings();
  const paused = () => dead || doc.hidden || !!options.paused?.() || !prefs().src;
  const quiet = () => !!options.still || !!options.quiet?.();
  const tracking = () => prefs().eyes !== false && !quiet();
  const blinking = () => prefs().blink !== false && !quiet();
  const now = () => win.performance.now();
  function cancel() {
    win.cancelAnimationFrame(raf); win.clearTimeout(timer); raf = timer = 0;
    last = 0; blinkStart = -1;
    canvas.dataset.animating = 'false';
  }
  function request() { if (!raf && !paused()) raf = win.requestAnimationFrame(paint); }
  function armBlink() {
    win.clearTimeout(timer); timer = 0;
    if (!blinking() || paused()) return;
    timer = win.setTimeout(() => { timer = 0; if (!paused() && blinking()) { blinkStart = now(); request(); } }, 4000 + Math.random() * 2400);
  }
  function color(r, g, b) {
    // Keep the reference's actual reds, creams, charcoal and blue tones.
    return `rgb(${Math.round(r)},${Math.round(g)},${Math.round(b)})`;
  }
  function sample(x, y) {
    const px = clamp(Math.round(x * image.naturalWidth), 0, image.naturalWidth - 1);
    const py = clamp(Math.round(y * image.naturalHeight), 0, image.naturalHeight - 1);
    const p = (py * image.naturalWidth + px) * 4;
    return [pixels[p], pixels[p + 1], pixels[p + 2]];
  }
  function glyph(rgb, col, row) {
    const lum = rgb[0] * .2126 + rgb[1] * .7152 + rgb[2] * .0722;
    // Dense ASCII preserves the flat cartoon silhouette; lighter marks retain fabric and stripe texture.
    const ramp = lum < 90 ? '@M#W' : lum < 160 ? '#M8&' : '@8%#', n = (col * 13 + row * 7) % ramp.length;
    return ramp[n];
  }
  function rebuild() {
    const s = prefs(); width = Math.round(canvas.clientWidth); height = Math.round(canvas.clientHeight);
    if (!width || !height || !image) return false;
    dpr = Math.min(win.devicePixelRatio || 1, 2, Math.sqrt(2000000 / (width * height)));
    const expanded = doc.body?.classList.contains('expanded');
    const key = [width,height,dpr,s.detail,expanded,source].join('|');
    if (key === stamp) return true;
    stamp = key;
    canvas.width = base.width = Math.max(1, Math.floor(width * dpr));
    canvas.height = base.height = Math.max(1, Math.floor(height * dpr));
    ink.setTransform(dpr,0,0,dpr,0,0);
    ink.fillStyle = '#b4e4f3'; ink.fillRect(0,0,width,height);
    const header = parseFloat(win.getComputedStyle(doc.documentElement).getPropertyValue('--hd')) || 60;
    size = options.still ? Math.min(width,height) : expanded ? Math.min(width * .96,height * .88) : Math.min(width * .94,height * .37);
    ox = (width - size) / 2; oy = options.still || expanded ? (height - size) / 2 : header + 8;
    cw = Math.max(({standard:3.6,fine:2,ultra:1.5})[s.detail] || 2, size / 220); ch = cw * 1.3;
    const cols = Math.ceil(size / cw), rows = Math.ceil(size / ch);
    const font = `900 ${cw / .50}px ${mono}`;
    ink.font = font; ink.textBaseline = 'middle'; ink.textAlign = 'center';
    eyeCells = [];
    for (let row = 0; row < rows; row++) for (let col = 0; col < cols; col++) {
      const u = (col + .5) * cw / size, v = (row + .5) * ch / size;
      if (u >= 1 || v >= 1) continue;
      const rgb = sample(u,v), char = glyph(rgb,col,row), x = ox + u * size, y = oy + v * size;
      ink.fillStyle = ink.strokeStyle = color(...rgb); ink.lineWidth = cw * .22; ink.strokeText(char,x,y); ink.fillText(char,x,y);
      for (let i = 0; i < eyes.length; i++) {
        const e = eyes[i], ex = (u - e.x) / e.rx, ey = (v - e.y) / e.ry;
        if (Math.abs(ex)<=1+cw*3/(e.rx*size) && Math.abs(ey)<=1+ch*3/(e.ry*size)) eyeCells.push({x,y,u,v,char,rgb,eye:i,ex,ey});
      }
    }
    ctx.setTransform(dpr,0,0,dpr,0,0); ctx.font = font; ctx.textBaseline = 'middle'; ctx.textAlign = 'center'; ctx.lineWidth = cw * .22;
    canvas.dataset.ready = 'true'; canvas.dataset.cols = String(cols); canvas.dataset.rows = String(rows);
    canvas.dataset.body = 'stationary'; canvas.dataset.format = 'colored-ascii';
    canvas.dataset.bounds = JSON.stringify({x:ox,y:oy,size,eyes:eyes.map(e => ({x:ox+e.x*size,y:oy+e.y*size,rx:e.rx*size+cw,ry:e.ry*size+ch}))});
    return true;
  }
  function drawEyes(closure) {
    // Copy the unchanged character cache. Every animated glyph is confined to the two eye masks.
    ctx.clearRect(0,0,width,height); ctx.drawImage(base,0,0,width,height);
    if (closure || gaze.x || gaze.y) for (let i=0;i<eyes.length;i++) {
      const e=eyes[i],x=ox+(e.x-e.rx)*size-cw,y=oy+(e.y-e.ry)*size-ch,w=e.rx*size*2+cw*2,h=e.ry*size*2+ch*2;
      ctx.save();ctx.beginPath();ctx.rect(x,y,w,h);ctx.clip();ctx.fillStyle='#b4e4f3';ctx.fillRect(x,y,w,h);
      for (const c of eyeCells) {
        if (c.eye!==i) continue;
        // A source-colored mask includes the cream rim and the blue-black eye, leaving the fur alone.
        const eyePixel = c.ex*c.ex+c.ey*c.ey<=1.04 && (c.rgb[0] > 150 && c.rgb[1] > 145 || c.rgb[2] - c.rgb[0] > 7 && c.rgb[1] - c.rgb[0] > 4);
        let rgb = c.rgb;
        if (eyePixel && closure > 0 && Math.abs(c.ey) > 1 - closure * 1.12) {
          rgb = closure > .85 && Math.abs(c.ey - .08 * (1-c.ex*c.ex)) < .10 ? [21,30,35] : [47,46,46];
        }
        else if (eyePixel && c.rgb[0] < 150 && (gaze.x || gaze.y)) {
          // Translate the reference's own pupil and catchlight inside its irregular cream outline.
          rgb = sample(c.u-gaze.x*e.rx*.22,c.v-gaze.y*e.ry*.18);
          if (!(rgb[2]-rgb[0]>7 && rgb[1]-rgb[0]>4) && rgb[0]<150) rgb=[245,235,216];
        }
        // Repaint the eye neighborhood in original glyph order so overlapping characters stay continuous.
        ctx.fillStyle = ctx.strokeStyle = color(...rgb); ctx.strokeText(c.char,c.x,c.y); ctx.fillText(c.char,c.x,c.y);
      }
      ctx.restore();
    }
    canvas.dataset.gaze = `${gaze.x.toFixed(3)},${gaze.y.toFixed(3)}`;
    canvas.dataset.blink = closure > .85 ? 'closed' : closure > 0 ? 'blinking' : 'open';
    canvas.dataset.frames = String((+canvas.dataset.frames || 0) + 1);
  }
  function paint(time) {
    raf = 0;
    if (paused() || !rebuild()) { cancel(); return; }
    const dt = last ? Math.min(.05,(time-last)/1000) : 1/30;
    if (last && time-last < 1000/30) { request(); return; }
    last = time;
    if (!tracking()) target = {x:0,y:0};
    const blend = quiet() ? 1 : 1 - Math.exp(-dt * 22);
    gaze.x += (target.x-gaze.x)*blend; gaze.y += (target.y-gaze.y)*blend;
    if (Math.abs(gaze.x-target.x)<.003) gaze.x=target.x;
    if (Math.abs(gaze.y-target.y)<.003) gaze.y=target.y;
    let closure = 0;
    if (!blinking()) blinkStart = -1;
    if (blinkStart >= 0) {
      const elapsed = time - blinkStart;
      if (elapsed >= 220) { blinkStart = -1; armBlink(); }
      else closure = elapsed < 85 ? elapsed/85 : elapsed < 120 ? 1 : (220-elapsed)/100;
    }
    drawEyes(clamp(closure,0,1));
    const active = gaze.x !== target.x || gaze.y !== target.y || blinkStart >= 0;
    canvas.dataset.animating = String(active);
    if (active) request(); else if (!timer && blinking()) armBlink();
  }
  function point(x,y) {
    if (!tracking() || paused() || !image) return;
    const r = canvas.getBoundingClientRect(), ex = r.left+ox+size*.52, ey = r.top+oy+size*.55;
    target = {x:clamp((x-ex)/Math.max(size*.6,1),-1,1), y:clamp((y-ey)/Math.max(size*.65,1),-1,1)};
    request();
  }
  const move = e => { if (e.pointerType !== 'touch') point(e.clientX,e.clientY); };
  const leave = () => { target={x:0,y:0}; if (image) request(); };
  async function refresh() {
    if (dead) return;
    const s = prefs();
    if (paused()) { cancel(); return; }
    if (s.src !== source) {
      source = s.src; const ticket = ++revision; image = pixels = null; stamp = ''; cancel(); canvas.dataset.ready = 'false';
      const picture = new win.Image(); picture.src = source;
      try {
        await picture.decode();
        if (dead || ticket !== revision || prefs().src !== source) return;
        const sampleCanvas = doc.createElement('canvas'); sampleCanvas.width=picture.naturalWidth; sampleCanvas.height=picture.naturalHeight;
        const g=sampleCanvas.getContext('2d',{willReadFrequently:true}); g.drawImage(picture,0,0);
        pixels=g.getImageData(0,0,sampleCanvas.width,sampleCanvas.height).data; image=picture;
      } catch { if (ticket === revision && !dead) options.error?.(); return; }
    }
    if (!blinking()) { win.clearTimeout(timer); timer=0; blinkStart=-1; }
    if (quiet()) gaze=target={x:0,y:0};
    request();
  }
  const resize = new win.ResizeObserver(() => refresh()); resize.observe(canvas);
  const visibility = () => doc.hidden ? cancel() : refresh();
  doc.addEventListener('visibilitychange',visibility);
  if (!options.still) { doc.addEventListener('pointermove',move,{passive:true}); doc.addEventListener('pointerleave',leave,{passive:true}); }
  refresh();
  return {refresh,pause:cancel,point,destroy() {dead=true;revision++;cancel();resize.disconnect();doc.removeEventListener('visibilitychange',visibility);doc.removeEventListener('pointermove',move);doc.removeEventListener('pointerleave',leave);}};
}
