// Shared by the widget and the bookmarklet. Run scripts/sync-cat-companion.mjs after editing.
export function createCatCompanion(doc, options) {
  var win = doc.defaultView, canvas = doc.createElement('canvas'), g = canvas.getContext('2d'), portrait = null;
  var cfg = { follow: true, react: true, calm: false, size: 1, visible: true }, raf = 0, idle = 0, last = 0, until = 0, mode = 'idle';
  var x = 20, y = 20, tx = 20, ty = 20, px = 80, py = 80, look = 0, gazeY = 0, alive = true, frames = 0;
  var w = 132, h = 120, started = false, pointerAt = 0;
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
    g.setTransform(dpr * cfg.size, 0, 0, dpr * cfg.size, 0, 0); g.clearRect(0, 0, 132, 120);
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
    w = 132 * cfg.size; h = 120 * cfg.size;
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
