// Shared, event-driven ASCII scene. Raster references are sampled offscreen and never displayed.
export function createAsciiScene(doc, options) {
  const win = doc.defaultView, canvas = options.canvas, ctx = canvas.getContext('2d');
  const base = doc.createElement('canvas'), ink = base.getContext('2d'), sources = new Map();
  const chars = ' .,:;itfLCG08@', mono = 'ui-monospace,SFMono-Regular,Menlo,Consolas,monospace';
  let raf = 0, lastFrame = 0, dead = false, stamp = '', bitmap = null, source = '', renderedSource = '', cells = [], colors = [], point = null;
  let cw = 4, ch = 8, width = 0, height = 0, dpr = 1, effect = 0, loadedRevision = 0;
  const settings = () => options.settings();
  const paused = () => dead || doc.hidden || !!options.paused?.();
  const quiet = () => !!options.quiet?.() || options.still;
  const bound = (n, lo, hi) => Math.max(lo, Math.min(hi, n));
  const rgb = hex => /^#[\da-f]{6}$/i.test(hex) ? hex.slice(1).match(/../g).map(x => parseInt(x, 16)) : [30, 52, 68];
  const mix = (a, b, n) => 'rgb(' + a.map((x, i) => Math.round(x * (1 - n) + b[i] * n)).join(',') + ')';
  function request() { if (!raf && !paused()) raf = win.requestAnimationFrame(paint); }
  async function load(src) {
    if (sources.has(src)) return sources.get(src);
    const image = new win.Image(); image.src = src; await image.decode();
    const scale = Math.min(1, 640 / Math.max(image.naturalWidth, image.naturalHeight)), sample = doc.createElement('canvas');
    sample.width = Math.max(1, Math.round(image.naturalWidth * scale)); sample.height = Math.max(1, Math.round(image.naturalHeight * scale));
    const g = sample.getContext('2d', { willReadFrequently: true }); g.drawImage(image, 0, 0, sample.width, sample.height);
    const data = { width: sample.width, height: sample.height, pixels: g.getImageData(0, 0, sample.width, sample.height).data };
    if (sources.size >= 3) sources.delete(sources.keys().next().value);
    sources.set(src, data); return data;
  }
  function pixel(x, y) {
    const sx = bound(Math.round(x), 0, bitmap.width - 1), sy = bound(Math.round(y), 0, bitmap.height - 1), i = (sy * bitmap.width + sx) * 4, p = bitmap.pixels;
    return [.2126 * p[i] + .7152 * p[i + 1] + .0722 * p[i + 2], p[i + 3] / 255];
  }
  function rebuild(s) {
    width = Math.round(canvas.clientWidth); height = Math.round(canvas.clientHeight);
    if (width < 1 || height < 1) return false;
    dpr = Math.min(win.devicePixelRatio || 1, 2, Math.sqrt(2000000 / (width * height)));
    const cell = options.still ? 2.7 : {standard:5, fine:3.6, ultra:2.8}[s.detail] || 3.6;
    cw = Math.max(cell, width / 280); ch = cw * 1.9;
    const css = win.getComputedStyle(doc.documentElement), dark = s.theme === 'galaxy';
    const bg = rgb(options.still ? s.theme === 'galaxy' ? '#15131e' : s.theme === 'cat' ? '#eeebe6' : '#e8eff2' : css.getPropertyValue('--bg').trim());
    const color = rgb(s.theme === 'galaxy' ? '#d7b5ef' : s.theme === 'cat' ? '#17384c' : '#1d4860');
    const sig = [width, height, dpr, s.kind, s.detail, s.theme, bg.join(), color.join()].join('|');
    if (sig === stamp && renderedSource === source) return true;
    stamp = sig; renderedSource = source; canvas.dataset.art = s.kind; canvas.dataset.ready = String(!!bitmap);
    canvas.width = base.width = Math.max(1, Math.floor(width * dpr)); canvas.height = base.height = Math.max(1, Math.floor(height * dpr));
    ink.setTransform(dpr, 0, 0, dpr, 0, 0); ink.clearRect(0, 0, width, height);
    colors = Array.from({length:8}, (_, i) => mix(bg, color, .25 + i / 7 * .75));
    cells = [];
    if (!bitmap) return true;
    const cat = s.kind === 'cat', boxH = cat && !options.still ? Math.min(height * .43, 360) : height;
    const scale = cat ? Math.min(width * .86 / bitmap.width, boxH / bitmap.height) : Math.max(width / bitmap.width, height / bitmap.height);
    const ox = (width - bitmap.width * scale) / 2, oy = cat ? options.still ? (height - bitmap.height * scale) / 2 : 74 : (height - bitmap.height * scale) * .38;
    const cols = Math.ceil(width / cw), rows = Math.ceil(height / ch);
    for (let row = 0; row < rows; row++) {
      const line = [];
      for (let col = 0; col < cols; col++) {
        const x = col * cw, y = row * ch, sx = (x + cw / 2 - ox) / scale, sy = (y + ch / 2 - oy) / scale;
        if (sx < 0 || sy < 0 || sx >= bitmap.width || sy >= bitmap.height) { line.push(null); continue; }
        const [lum, alpha] = pixel(sx, sy);
        if (alpha < .25) { line.push(null); continue; }
        const edge = Math.min(1, (Math.abs(pixel(sx - 1, sy)[0] - pixel(sx + 1, sy)[0]) + Math.abs(pixel(sx, sy - 1)[0] - pixel(sx, sy + 1)[0])) / 180);
        const value = bound((dark ? (lum / 255) ** .53 * 1.5 : (1 - lum / 255) ** .75) + edge * .13, 0, 1) * alpha;
        const level = Math.min(chars.length - 1, Math.floor(value * chars.length));
        line.push(level ? {char:chars[level], tone:Math.min(7, Math.floor(value * 8)), x, y} : null);
      }
      cells.push(line);
    }
    ink.font = '500 ' + (cw / .6) + 'px ' + mono; ink.textBaseline = 'top';
    for (let tone = 0; tone < 8; tone++) {
      ink.fillStyle = colors[tone];
      for (let row = 0; row < cells.length; row++) ink.fillText(cells[row].map(c => c?.tone === tone ? c.char : ' ').join(''), 0, row * ch);
    }
    canvas.dataset.cols = String(cols); canvas.dataset.rows = String(rows);
    return true;
  }
  function paint(now) {
    raf = 0; if (paused()) return;
    if (lastFrame && now - lastFrame < 1000 / 30 && point) return request(); lastFrame = now;
    const s = settings();
    if (!rebuild(s)) return;
    ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.clearRect(0, 0, canvas.width, canvas.height); ctx.drawImage(base, 0, 0);
    effect = point && s.reactive && s.power > 0 && !quiet() ? Math.max(0, 1 - (now - point.time) / 720) : 0;
    canvas.dataset.reacting = String(!!effect); canvas.dataset.frames = String((+canvas.dataset.frames || 0) + 1);
    if (!effect || !bitmap) { point = null; return; }
    const radius = 94, power = s.power / 100, x = point.x, y = point.y;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.save(); ctx.beginPath(); ctx.arc(x, y, radius + ch, 0, Math.PI * 2); ctx.clip(); ctx.clearRect(x - radius - ch, y - radius - ch, radius * 2 + ch * 2, radius * 2 + ch * 2);
    ctx.font = '500 ' + (cw / .6) + 'px ' + mono; ctx.textBaseline = 'top';
    const elapsed = 1 - effect;
    for (let row = Math.max(0, Math.floor((y - radius - ch) / ch)); row < Math.min(cells.length, (y + radius + ch) / ch + 1); row++) {
      for (let col = Math.max(0, Math.floor((x - radius - cw) / cw)); col < Math.min(cells[row].length, (x + radius + cw) / cw + 1); col++) {
        const c = cells[row][col]; if (!c) continue;
        const dx = c.x - x, dy = c.y - y, distance = Math.hypot(dx, dy), falloff = Math.max(0, 1 - distance / radius);
        const ring = point.kind === 'click' ? Math.exp(-(((distance - elapsed * 110) / 15) ** 2)) : falloff;
        const push = Math.sin(effect * Math.PI / 2) * ring * power * 9;
        ctx.fillStyle = colors[Math.min(7, c.tone + Math.round(falloff * effect * 2))];
        ctx.fillText(c.char, c.x + dx / (distance || 1) * push, c.y + dy / (distance || 1) * push);
      }
    }
    ctx.restore(); request();
  }
  function pause() { win.cancelAnimationFrame(raf); raf = 0; point = null; effect = 0; canvas.dataset.reacting = 'false'; }
  function refresh() {
    if (dead) return;
    if (options.still && canvas.clientWidth < 1) return pause();
    const s = settings(), src = s.src || '';
    if (src !== source) {
      source = src; bitmap = null; stamp = ''; const revision = ++loadedRevision;
      if (src) load(src).then(data => { if (dead || revision !== loadedRevision) return; bitmap = data; stamp = ''; request(); }).catch(() => { if (!dead && revision === loadedRevision) options.error?.(); });
    }
    if (!s.reactive || quiet() || paused()) pause();
    request();
  }
  function react(clientX, clientY, kind = 'move') {
    const s = settings(); if (!s.reactive || !s.power || quiet() || paused() || !bitmap) return;
    const r = canvas.getBoundingClientRect(), x = clientX - r.left, y = clientY - r.top;
    if (x < -94 || y < -94 || x > width + 94 || y > height + 94) return;
    point = {x, y, kind, time:win.performance.now()}; request();
  }
  const move = e => react(e.clientX, e.clientY), click = e => react(e.clientX, e.clientY, 'click');
  const leave = () => { if (point) point.time = Math.min(point.time, win.performance.now() - 440); request(); };
  const visibility = () => doc.hidden ? pause() : refresh();
  if (!options.still) { doc.addEventListener('pointermove', move, {passive:true}); doc.addEventListener('click', click, {passive:true}); doc.addEventListener('pointerleave', leave); doc.addEventListener('pbmotion', refresh); doc.addEventListener('visibilitychange', visibility); }
  const observer = new win.ResizeObserver(() => { stamp = ''; refresh(); }); observer.observe(canvas);
  refresh();
  return {refresh, pause, react, destroy() {
    dead = true; pause(); observer.disconnect(); sources.clear();
    doc.removeEventListener('pointermove', move); doc.removeEventListener('click', click); doc.removeEventListener('pointerleave', leave); doc.removeEventListener('pbmotion', refresh); doc.removeEventListener('visibilitychange', visibility);
  }};
}
