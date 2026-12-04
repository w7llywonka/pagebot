// Shared by the widget and the bookmarklet. Run scripts/sync-cat-companion.mjs after editing.
export function createCatCompanion(doc, options) {
  var win = doc.defaultView, canvas = doc.createElement('canvas'), stage = doc.createElement('canvas'), pen = canvas.getContext('2d'), g = stage.getContext('2d', {willReadFrequently:true}), portrait = null, artStamp = '';
  stage.width = 132; stage.height = 120;
  var cfg = { follow: true, react: true, calm: false, size: 1, visible: true }, raf = 0, idle = 0, last = 0, until = 0, mode = 'idle';
  var x = 20, y = 20, tx = 20, ty = 20, px = 80, py = 80, look = 0, gazeY = 0, alive = true, frames = 0;
  var w = 242, h = 220, started = false, pointerAt = 0;
  canvas.id = options.id || '__pagebot_cat'; canvas.setAttribute('aria-hidden', 'true');
  canvas.style.cssText = 'all:initial;position:fixed;left:0;top:0;pointer-events:none!important;z-index:2147483645;contain:layout style;';
  (options.mount || doc.documentElement).appendChild(canvas);
  function bound(n, a, b) { return Math.max(a, Math.min(Math.max(a, b), n)); }
  function bounds() {
    tx = bound(tx, 0, win.innerWidth - w); ty = bound(ty, 0, win.innerHeight - h);
    x = bound(x, 0, win.innerWidth - w); y = bound(y, 0, win.innerHeight - h);
  }
  function draw(now) {
    if (until && now >= until) { mode = 'idle'; until = 0; }
    frames++; canvas.dataset.frames = String(frames); canvas.dataset.state = mode;
    canvas.dataset.look = look.toFixed(2) + ',' + gazeY.toFixed(2);
    canvas.style.setProperty('transform', 'translate3d(' + Math.round(x) + 'px,' + Math.round(y) + 'px,0)', 'important');
    var dpr = Math.min(win.devicePixelRatio || 1, 2), hop = mode === 'pounce' || mode === 'happy' ? Math.sin(bound((until - now) / 650, 0, 1) * Math.PI) * (mode === 'happy' ? 3 : 8) : mode === 'scroll' ? 3 : 0;
    var signature = [Math.round(look * 7), Math.round(gazeY * 7), mode, Math.round(hop), mode === 'type' ? Math.round(Math.sin(now / 70) * 3) : 0, cfg.size].join('|');
    if (signature === artStamp) return;
    artStamp = signature;
    g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, 132, 120);
    if (!portrait) return;
    g.save(); g.translate(66, 118 - hop); g.rotate(cfg.calm ? 0 : look * .025); g.translate(-66, -118);
    g.drawImage(portrait, 6, 0, 120, 120);
    // Move the original eye detail within its iris. The fur and face remain the reference artwork.
    var blink = mode === 'blink' || mode === 'nap';
    for (var eye of [[56.2, 34.4, 4.2], [75.8, 32.3, 4]]) {
      var cx = eye[0], cy = eye[1], r = eye[2];
      g.save(); g.beginPath(); g.ellipse(cx, cy, r, r * .94, 0, 0, Math.PI * 2); g.clip();
      if (blink) {
        g.fillStyle = '#18212a'; g.fillRect(cx - r, cy - r, r * 2, r * 2);
        g.strokeStyle = '#4d5a63'; g.lineWidth = .55; g.beginPath(); g.moveTo(cx - r, cy); g.quadraticCurveTo(cx, cy + 1, cx + r, cy); g.stroke();
      } else {
        g.fillStyle = '#778f99'; g.fillRect(cx - r, cy - r, r * 2, r * 2);
        g.drawImage(portrait, (cx - 6 - r) / 120 * 96, (cy - r) / 120 * 96, r / 120 * 192, r / 120 * 192, cx - r + look * .9, cy - r + gazeY * .7, r * 2, r * 2);
      }
      g.restore();
    }
    if (mode === 'type') {
      var tap = Math.sin(now / 70) * 1.2;
      g.drawImage(portrait, 34.5, 84, 13.5, 10.5, 49, 105 + tap, 17, 13);
    }
    g.restore();
    // Only characters reach the visible canvas. The reference bitmap stays on the offscreen stage.
    var pixels = g.getImageData(0, 0, 132, 120).data, chars = ' .,:;-+=*#%@', inks = ['#17384b','#264b60','#3a6177','#52798e','#7397aa','#98b6c5','#bed6e1','#e2f0f5'], count = 0;
    pen.setTransform(dpr * cfg.size, 0, 0, dpr * cfg.size, 0, 0); pen.clearRect(0, 0, 242, 220);
    pen.font = '600 6.72px ui-monospace,SFMono-Regular,Menlo,Consolas,monospace'; pen.textBaseline = 'top';
    for (var row = 0; row < 36; row++) for (var col = 0; col < 60; col++) {
      var sx = Math.min(131, Math.floor((col + .5) * 132 / 60)), sy = Math.min(119, Math.floor((row + .5) * 120 / 36)), at = (sy * 132 + sx) * 4;
      if (pixels[at + 3] < 70) continue;
      var lum = (.2126 * pixels[at] + .7152 * pixels[at + 1] + .0722 * pixels[at + 2]) / 255;
      var weight = 1 - Math.min(.93, Math.pow(lum * 1.8, .7));
      pen.fillStyle = inks[Math.min(7, Math.floor(lum * 12))];
      pen.fillText(chars[Math.min(10, Math.max(1, Math.floor(weight * 11)))], col * 242 / 60, row * 220 / 36); count++;
    }
    // Larger character-built eyes retain the reference's expression at companion size.
    for (var face of [[103,63],[139,59]]) {
      var ex = face[0], ey = face[1]; pen.save(); pen.beginPath(); pen.ellipse(ex,ey,12,10,0,0,Math.PI*2); pen.clip(); pen.clearRect(ex-13,ey-11,26,22); pen.restore();
      pen.fillStyle = '#31566d'; pen.font = '600 7.5px ui-monospace,monospace';
      if (blink) pen.fillText('___',ex-7,ey-3);
      else {
        pen.fillText('.--.',ex-9,ey-11); pen.fillText('(',ex-14,ey-3); pen.fillText(')',ex+10,ey-3); pen.fillText("'--'",ex-9,ey+5);
        pen.fillStyle = '#102c40'; pen.font = '700 10px ui-monospace,monospace'; pen.fillText('@',ex-3+look*3,ey-5+gazeY*2);
      }
    }
    pen.fillStyle='#244a60';pen.font='600 7px ui-monospace,monospace';pen.fillText('v',118,79);pen.fillText('w',118,87);
    canvas.dataset.render = 'ascii'; canvas.dataset.glyphs = String(count);
  }
  function setArt(art) {
    if (!art || typeof art.pixels !== 'string' || art.pixels.length !== 49152 || !/^[A-Za-z0-9+/]+=*$/.test(art.pixels)) return;
    try {
      var raw = win.atob(art.pixels); if (raw.length !== 96 * 96 * 4) return;
      var pixels = new Uint8ClampedArray(raw.length); for (var i = 0; i < raw.length; i++) pixels[i] = raw.charCodeAt(i);
      portrait = doc.createElement('canvas'); portrait.width = portrait.height = 96;
      portrait.getContext('2d').putImageData(new win.ImageData(pixels, 96, 96), 0, 0); canvas.dataset.portrait = 'true';
    } catch { /* Invalid artwork leaves the companion hidden; it never executes content. */ }
  }
  function schedule() { if (alive && cfg.visible && !doc.hidden && !raf) raf = win.requestAnimationFrame(frame); }
  function frame(now) {
    raf = 0; if (!alive || !cfg.visible || doc.hidden) return;
    if (last && now - last < 1000 / 30) return schedule(); last = now;
    bounds();
    var moving = !cfg.calm && cfg.follow && Math.hypot(tx - x, ty - y) > .7;
    if (moving) { x += (tx - x) * .16; y += (ty - y) * .16; }
    if (now - pointerAt < 2000) { look = bound((px - x - w / 2) / 60, -1, 1); gazeY = bound((py - y - h / 2) / 60, -1, 1); }
    if (until && now >= until) { mode = 'idle'; until = 0; }
    draw(now);
    if (moving || until > now && !cfg.calm) schedule();
  }
  function blinkLater() {
    win.clearTimeout(idle);
    if (!alive || !cfg.visible || cfg.calm || !cfg.react || doc.hidden) return;
    idle = win.setTimeout(function () { look = Math.random() * 1.6 - .8; gazeY = Math.random() * .6 - .3; reaction('blink'); blinkLater(); }, 3200 + Math.random() * 2400);
  }
  function reaction(kind) {
    if (!cfg.react || cfg.calm || !cfg.visible || doc.hidden) return;
    mode = kind; until = win.performance.now() + (kind === 'blink' ? 150 : kind === 'type' ? 350 : 650); schedule();
  }
  function pointer(e) {
    if (!cfg.visible || doc.hidden) return;
    px = e.clientX; py = e.clientY; pointerAt = win.performance.now();
    look = bound((px - x - w / 2) / 100, -1, 1); gazeY = bound((py - y - h / 2) / 80, -1, 1);
    if (cfg.follow && !cfg.calm) {
      tx = px + (px > win.innerWidth - w - 42 ? -w - 32 : 32);
      ty = py + (py > win.innerHeight - h - 35 ? -h - 24 : 24); bounds();
    }
    if (cfg.calm) draw(win.performance.now()); else schedule();
  }
  function aim(e) { if (!e.isTrusted && e.target && e.target.getBoundingClientRect) { var r = e.target.getBoundingClientRect(); pointer({ clientX: r.left + r.width / 2, clientY: r.top + r.height / 2 }); } else pointer(e); }
  function click(e) { aim(e); reaction('pounce'); }
  function scroll() { reaction('scroll'); }
  function input(e) { if (!e.isTrusted && e.target && e.target.getBoundingClientRect) aim(e); reaction('type'); }
  function resize() { bounds(); draw(win.performance.now()); }
  function visibility() {
    win.cancelAnimationFrame(raf); raf = 0; win.clearTimeout(idle);
    if (!doc.hidden && cfg.visible) { draw(win.performance.now()); blinkLater(); }
  }
  function update(next) {
    if (next.art) setArt(next.art);
    for (var key of ['follow', 'react', 'calm', 'visible']) if (typeof next[key] === 'boolean') cfg[key] = next[key];
    if (next.size === .85 || next.size === 1 || next.size === 1.2) cfg.size = next.size;
    w = 242 * cfg.size; h = 220 * cfg.size; artStamp = '';
    var dpr = Math.min(win.devicePixelRatio || 1, 2); canvas.width = Math.ceil(w * dpr); canvas.height = Math.ceil(h * dpr); canvas.style.setProperty('width', w + 'px', 'important'); canvas.style.setProperty('height', h + 'px', 'important');
    canvas.style.setProperty('display', cfg.visible && portrait ? 'block' : 'none', 'important');
    canvas.dataset.visible = String(!!(cfg.visible && portrait));
    if (!started) { x = tx = Math.max(0, options.home ? (win.innerWidth - w) / 2 : win.innerWidth - w - 20); y = ty = Math.max(0, options.home ? 90 : win.innerHeight - h - 140); started = true; }
    if (cfg.calm || !cfg.react) { mode = 'idle'; until = 0; }
    bounds(); win.cancelAnimationFrame(raf); raf = 0;
    if (cfg.visible) { draw(win.performance.now()); blinkLater(); if (until && !cfg.calm) schedule(); } else win.clearTimeout(idle);
    if (next.mood) reaction(next.mood === 'working' ? 'type' : next.mood === 'done' ? 'happy' : 'blink');
  }
  doc.addEventListener('pointermove', pointer, { passive: true }); doc.addEventListener('click', click, { passive: true });
  doc.addEventListener('scroll', scroll, { passive: true, capture: true }); doc.addEventListener('input', input, { passive: true });
  doc.addEventListener('visibilitychange', visibility); win.addEventListener('resize', resize);
  update(options);
  return { update: update, element: canvas, react: reaction, destroy: function () {
    alive = false; win.cancelAnimationFrame(raf); win.clearTimeout(idle);  canvas.remove();
    doc.removeEventListener('pointermove', pointer); doc.removeEventListener('click', click); doc.removeEventListener('scroll', scroll, true); doc.removeEventListener('input', input);
    doc.removeEventListener('visibilitychange', visibility); win.removeEventListener('resize', resize);
  } };
}
