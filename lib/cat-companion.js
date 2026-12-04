// Shared by the widget and the bookmarklet. Run scripts/sync-cat-companion.mjs after editing.
export function createCatCompanion(doc, options) {
  var win = doc.defaultView, canvas = doc.createElement('canvas'), g = canvas.getContext('2d');
  var cfg = { follow: true, react: true, calm: false, size: 1, visible: true }, raf = 0, idle = 0, last = 0, until = 0, mode = 'idle';
  var x = 20, y = 20, tx = 20, ty = 20, px = 80, py = 80, look = 0, gazeY = 0, alive = true, frames = 0;
  var w = 132, h = 120, started = false, pointerAt = 0;
  canvas.id = options.id || '__pagebot_cat'; canvas.setAttribute('aria-hidden', 'true');
  canvas.style.cssText = 'all:initial;position:fixed;left:0;top:0;pointer-events:none!important;z-index:2147483645;filter:drop-shadow(0 2px 2px #07111b);contain:layout style;';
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
    var dpr = Math.min(win.devicePixelRatio || 1, 2), hop = mode === 'pounce' ? Math.sin(bound((until - now) / 650, 0, 1) * Math.PI) * 8 : mode === 'scroll' ? 3 : 0;
    g.setTransform(dpr * cfg.size, 0, 0, dpr * cfg.size, 0, 0); g.clearRect(0, 0, 132, 120);
    g.font = '8px ui-monospace,SFMono-Regular,Menlo,monospace'; g.textBaseline = 'top';
    var blink = mode === 'blink' || mode === 'nap', paw = mode === 'type' || mode === 'pounce', row, col, a, b, head, ear, body, tail, eye, pupil, ink, glyph, cx, cy;
    for (row = 0; row < 17; row++) for (col = 0; col < 23; col++) {
      a = col - 11; b = row - 6;
      head = a * a / 64 + b * b / 15 < 1;
      ear = row >= 1 && row <= 5 && (col >= 3 && col <= 7 - (5 - row) * .6 || col <= 19 && col >= 15 + (5 - row) * .6);
      body = a * a / 43 + (row - 11) * (row - 11) / 25 < 1;
      tail = row >= 12 && row < 16 && col > 16 && ((col - 18) * (col - 18) + (row - 14) * (row - 14) < 16);
      if (!head && !ear && !body && !tail) continue;
      glyph = (row + col) % 3 === 0 ? '#' : '@'; ink = '#182b3a';
      if (head && a * a / 64 + b * b / 15 > .72 || ear && (col === 3 || col === 19) || body && a * a / 43 + (row - 11) * (row - 11) / 25 > .7) { ink = '#5d7e96'; glyph = ':'; }
      for (eye = 0; eye < 2; eye++) {
        cx = eye ? 15 : 7; cy = 6;
        if ((col - cx) * (col - cx) / 7 + (row - cy) * (row - cy) / 3 < 1) {
          if (blink) { glyph = row === 6 ? '-' : ' '; ink = '#b9def5'; }
          else {
            ink = '#8fbad5'; glyph = '@';
            pupil = (col - cx - look * 1.2) * (col - cx - look * 1.2) / 1.8 + (row - cy - gazeY * .6) * (row - cy - gazeY * .6) / 2.6 < 1;
            if (pupil) { ink = '#07111b'; glyph = '@'; }
            if (col === cx - 1 && row === 5) { ink = '#f1fbff'; glyph = '*'; }
          }
        }
      }
      if (row === 9 && col === 11) { ink = '#9bb5c9'; glyph = 'v'; }
      if (row === 10 && col >= 10 && col <= 12) { ink = '#8ea9bf'; glyph = col === 11 ? 'w' : '-'; }
      if (row === 15 && (col === 7 || col === 15)) { ink = '#7794aa'; glyph = paw ? '^' : '_'; }
      g.fillStyle = ink; g.fillText(glyph, col * 5.6, row * 6.1 + 8 - hop);
    }
    g.fillStyle = '#8aa6bd';
    g.fillText('---', 0, 48 - hop); g.fillText('---', 111, 48 - hop);
    if (mode === 'happy') { g.fillStyle = '#cce9fa'; g.fillText('*', 13, 8); g.fillText('+', 114, 19); }
  }
  function schedule() { if (alive && cfg.visible && !doc.hidden && !raf) raf = win.requestAnimationFrame(frame); }
  function frame(now) {
    raf = 0; if (!alive || !cfg.visible || doc.hidden) return;
    if (last && now - last < 30) return schedule(); last = now;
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
    for (var key of ['follow', 'react', 'calm', 'visible']) if (typeof next[key] === 'boolean') cfg[key] = next[key];
    if (next.size === .85 || next.size === 1 || next.size === 1.2) cfg.size = next.size;
    w = 132 * cfg.size; h = 120 * cfg.size;
    var dpr = Math.min(win.devicePixelRatio || 1, 2); canvas.width = Math.ceil(w * dpr); canvas.height = Math.ceil(h * dpr); canvas.style.setProperty('width', w + 'px', 'important'); canvas.style.setProperty('height', h + 'px', 'important');
    canvas.style.setProperty('display', cfg.visible ? 'block' : 'none', 'important');
    if (!started) { x = tx = Math.max(0, win.innerWidth - w - 20); y = ty = Math.max(0, win.innerHeight - h - 140); started = true; }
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
