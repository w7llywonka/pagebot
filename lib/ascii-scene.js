// Shared ASCII scene. Cached reference art, bounded theme motion and optional cursor effects.
export function createAsciiScene(doc, options) {
  const win = doc.defaultView, canvas = options.canvas, ctx = canvas.getContext('2d');
  const base = doc.createElement('canvas'), ink = base.getContext('2d'), sources = new Map();
  const chars = ' .,:;itfLCG08@', mono = 'ui-monospace,SFMono-Regular,Menlo,Consolas,monospace';
  let raf = 0, lastFrame = 0, dead = false, stamp = '', bitmap = null, source = '', renderedSource = '', cells = [], colors = [], point = null;
  let cw = 4, ch = 8, width = 0, height = 0, dpr = 1, effect = 0, loadedRevision = 0;
  let phase = 0, cursor = null, snow = [], weatherSize = '', motionTheme = '', melted = 0, seed = 0x504247;
  let galaxyRows = [], orbitStars = [], skyStars = [], disc = null;
  let photoBitmap = null, photo = null;
  const settings = () => options.settings();
  const paused = () => dead || doc.hidden || !!options.paused?.();
  const quiet = () => !!options.quiet?.() || options.still;
  const bound = (n, lo, hi) => Math.max(lo, Math.min(hi, n));
  const rgb = hex => /^#[\da-f]{6}$/i.test(hex) ? hex.slice(1).match(/../g).map(x => parseInt(x, 16)) : [30, 52, 68];
  const mix = (a, b, n) => 'rgb(' + a.map((x, i) => Math.round(x * (1 - n) + b[i] * n)).join(',') + ')';
  const random = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296);
  const animated = s => !!bitmap && !!s.src && s.ambient !== false && !quiet() && (s.theme === 'winter' || s.theme === 'galaxy');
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
    const galaxyDisc = s.theme === 'galaxy' && s.kind === 'galaxy';
    const cell = options.still ? galaxyDisc ? 1.8 : 2.7 : (galaxyDisc ? {standard:3.6, fine:2.1, ultra:1.5} : {standard:5, fine:3.6, ultra:2.8})[s.detail] || 3.6;
    cw = Math.max(cell, width / 280); ch = cw * (galaxyDisc ? 1.38 : 1.9);
    const css = win.getComputedStyle(doc.documentElement), dark = s.theme === 'galaxy';
    const bg = rgb(options.still ? s.theme === 'galaxy' ? '#15131e' : s.theme === 'cat' ? '#eeebe6' : '#e8eff2' : css.getPropertyValue('--bg').trim());
    const color = rgb(s.theme === 'galaxy' ? '#d7b5ef' : s.theme === 'cat' ? '#17384c' : '#1d4860');
    const sig = [width, height, dpr, s.kind, s.detail, s.theme, bg.join(), color.join()].join('|');
    if (sig === stamp && renderedSource === source) return true;
    stamp = sig; renderedSource = source; canvas.dataset.art = s.kind; canvas.dataset.ready = String(!!bitmap);
    canvas.width = base.width = Math.max(1, Math.floor(width * dpr)); canvas.height = base.height = Math.max(1, Math.floor(height * dpr));
    ink.setTransform(dpr, 0, 0, dpr, 0, 0); ink.clearRect(0, 0, width, height);
    colors = Array.from({length:8}, (_, i) => mix(bg, color, .25 + i / 7 * .75));
    cells = []; galaxyRows = []; orbitStars = []; skyStars = []; disc = null;
    canvas.dataset.galaxy = 'reference'; canvas.dataset.orbits = '0';
    if (!bitmap) return true;
    const cols = Math.min(280, Math.ceil(width / cw)), rows = Math.ceil(height / ch);
    canvas.dataset.cols = String(cols); canvas.dataset.rows = String(rows);
    if (galaxyDisc) {
      buildGalaxy(cols, rows); return true;
    }
    const cat = s.kind === 'cat', boxH = cat && !options.still ? Math.min(height * .43, 360) : height;
    const scale = cat ? Math.min(width * .86 / bitmap.width, boxH / bitmap.height) : Math.max(width / bitmap.width, height / bitmap.height);
    const ox = (width - bitmap.width * scale) / 2, oy = cat ? options.still ? (height - bitmap.height * scale) / 2 : 74 : (height - bitmap.height * scale) * .38;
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
    return true;
  }
  function buildGalaxy(cols, rows) {
    // Project the photograph's irregular bands onto an inclined disk. Animate the samples in its plane.
    const artHeight = options.still || doc.body?.classList.contains('expanded') ? height : height * .55;
    disc = {x:width * .5, y:artHeight * .52, radius:Math.min(width * .455, artHeight * .60), cos:Math.cos(.42), sin:Math.sin(.42), flatten:.61};
    colors = ['#30354b','#515773','#747aaa','#969acc','#b3bbdf','#d1d9f1','#efe4d3','#fff7df'];
    if (photoBitmap !== bitmap) {
      photoBitmap = bitmap; photo = new Uint8Array(128 * 512);
      for (let ring = 0; ring < 128; ring++) {
        const r = (ring + .5) / 128 * 1.1;
        for (let a = 0; a < 512; a++) {
          const angle = a / 512 * Math.PI * 2;
          // The source nucleus is just below center. Align it before sampling to keep it in place.
          const x = bitmap.width * (.5 + Math.cos(angle) * r * .47);
          const y = bitmap.height * (.512 + Math.sin(angle) * r * .46);
          const [lum, alpha] = pixel(x, y);
          const offset = (bound(Math.round(y), 0, bitmap.height - 1) * bitmap.width + bound(Math.round(x), 0, bitmap.width - 1)) * 4;
          const blue = Math.max(0, bitmap.pixels[offset+2] - bitmap.pixels[offset]) / 255;
          // Local contrast brings out short dust lanes and knots at the scale of an ASCII character.
          const nearby = (pixel(x-5,y)[0] + pixel(x+5,y)[0] + pixel(x,y-5)[0] + pixel(x,y+5)[0]) / 4;
          const intensity = bound(Math.max(0, (lum - 13) / 242) ** .79 * 1.07 + blue * .55 + (lum-nearby) / 220, 0, 1);
          photo[ring * 512 + a] = Math.round(intensity * alpha * 255);
        }
      }
    }
    for (let row = 0; row < rows; row++) {
      const samples = [], shift = row % 2 ? cw * .5 : 0;
      for (let col = 0; col < cols; col++) {
        const dx = (col + .5) * cw + shift - disc.x, dy = (row + .5) * ch - disc.y;
        const u = (dx * disc.cos + dy * disc.sin) / disc.radius, v = (-dx * disc.sin + dy * disc.cos) / (disc.radius * disc.flatten);
        const r = Math.hypot(u, v); if (r > 1.1) continue;
        const edge = bound((1.1 - r) / .34, 0, 1);
        const grain = Math.sin(col * 12.9898 + row * 78.233) * 43758.5453;
        samples.push({col, ring:Math.min(127,Math.floor(r / 1.1 * 128)) * 512,
          angle:Math.atan2(v, u) / (Math.PI * 2), edge:edge * edge * (3 - 2 * edge),
          grain:(grain - Math.floor(grain) - .5) * .07,
          core:.18 * Math.exp(-r * r / .012), shear:Math.max(0, 1-r) ** 2});
      }
      if (samples.length) {
        const start = samples[0].col, length = samples[samples.length-1].col - start + 1;
        galaxyRows.push({x:shift + start * cw, y:row * ch, start, samples, first:new Uint16Array(8), last:new Int16Array(8), lines:Array.from({length:8}, () => Array(length).fill(' '))});
      }
    }
    orbitStars = Array.from({length:options.still ? 20 : bound(Math.round(disc.radius / cw), 32, 96)}, (_, i) => {
      const r = .30 + ((i * .61803398875 + .17) % 1) * .67;
      return {r, angle:i * 2.399963 + Math.sin(i * 7.13) * .32, shear:(1-r) ** 2, char:i % 11 === 0 ? '+' : i % 5 === 0 ? '*' : '.'};
    });
    skyStars = Array.from({length:Math.min(180, Math.max(48, Math.round(width * height / 4500)))}, (_, i) => ({x:(i * 83.731 + i * i * 9.43) % width, y:(i * 53.777) % height}));
    canvas.dataset.galaxy = 'disc'; canvas.dataset.orbits = String(orbitStars.length);
  }
  function drawDisc(g, time) {
    g.setTransform(dpr, 0, 0, dpr, 0, 0); g.textBaseline = 'top';
    g.font = '800 ' + (cw / .6) + 'px ' + mono;
    const spin = time * .19, shear = Math.sin(time * .20) * .36, galaxyChars = ' .,:+*x#%@';
    for (const row of galaxyRows) {
      row.lines.forEach(line => line.fill(' '));
      row.first.fill(65535); row.last.fill(-1);
      for (const c of row.samples) {
        const turns = c.angle - (spin + shear * c.shear) / (Math.PI * 2);
        const sample = (turns - Math.floor(turns)) * 512, a = Math.floor(sample), blend = sample - a;
        const texture = (photo[c.ring + a] * (1-blend) + photo[c.ring + ((a+1) & 511)] * blend) / 255;
        const value = bound((texture + c.core + c.grain) * c.edge, 0, 1);
        const level = Math.min(galaxyChars.length - 1, Math.floor(value * galaxyChars.length));
        if (level) {
          const tone = Math.min(7, Math.floor(value * 8)), col = c.col - row.start;
          row.lines[tone][col] = galaxyChars[level];
          if (col < row.first[tone]) row.first[tone] = col;
          row.last[tone] = col;
        }
      }
    }
    for (let tone = 0; tone < 8; tone++) {
      g.fillStyle = colors[tone];
      for (const row of galaxyRows) {
        const a = row.first[tone], b = row.last[tone];
        if (b >= a) g.fillText(row.lines[tone].slice(a,b+1).join(''), row.x + a * cw, row.y);
      }
    }
    // Upright star glyphs follow the same motion as the disk texture.
    g.font = (options.still ? '5px ' : '10px ') + mono;
    for (let i = 0; i < orbitStars.length; i++) {
      const s = orbitStars[i], angle = s.angle + spin + shear * s.shear, u = Math.cos(angle) * s.r * disc.radius, v = Math.sin(angle) * s.r * disc.radius * disc.flatten;
      g.globalAlpha = .48 + Math.sin(time * .65 + i * 2.3) * .14; g.fillStyle = i % 5 === 0 ? '#bfdaff' : colors[5];
      g.fillText(s.char, disc.x + u * disc.cos - v * disc.sin, disc.y + u * disc.sin + v * disc.cos);
    }
    g.font = (options.still ? '5px ' : '8px ') + mono; g.fillStyle = colors[3];
    for (let i = 0; i < skyStars.length; i++) { const s = skyStars[i]; g.globalAlpha = .18 + (Math.sin(time * .3 + i) + 1) * .08; g.fillText('.', s.x, s.y); }
    g.globalAlpha = 1;
  }
  function galaxy() {
    // Uploaded and alternate artwork keeps its original composition and gentle drift.
    const dx = Math.sin(phase * .09) * 16, dy = Math.cos(phase * .07) * 10;
    ctx.drawImage(base, (dx - 24) * dpr, (dy - 24) * dpr, canvas.width + 48 * dpr, canvas.height + 48 * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.fillStyle = '#d3b6ec'; ctx.font = '9px ' + mono; ctx.textBaseline = 'top';
    const count = Math.min(40, Math.max(12, Math.round(width * height / 24000)));
    for (let i = 0; i < count; i++) {
      ctx.globalAlpha = .25 + (Math.sin(phase * .3 + i) + 1) * .13;
      ctx.fillText(i % 7 ? '.' : '+', (i * 83.731 + i * i * 9.43) % width + Math.sin(phase * .035 + i) * 2, (i * 53.777) % height + Math.cos(phase * .025 + i) * 2);
    }
    ctx.globalAlpha = 1;
  }
  function flake(initial) {
    const depth = .35 + random() * .65;
    return {x:random() * width, y:initial ? random() * height : -12 - random() * 35, speed:14 + depth * 24, depth, wobble:random() * Math.PI * 2, char:'.+*'[Math.floor(random() * 3)], melt:0};
  }
  function snowfall(now, dt, moving, s) {
    const size = width + 'x' + height;
    if (size !== weatherSize) { weatherSize = size; snow = Array.from({length:Math.min(96, Math.max(24, Math.round(width * height / 14000)))}, () => flake(true)); }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.textBaseline = 'top';
    ctx.strokeStyle = '#54788e'; ctx.fillStyle = '#eff9ff'; ctx.lineWidth = .65;
    const radius = 12 + (s.power || 0) * .35;
    const target = moving && s.reactive && s.power > 0 ? cursor : null;
    const bot = moving && s.reactive && s.power > 0 && point && now - point.time < 720 ? point : null;
    let reacting = false;
    for (let i = 0; i < snow.length; i++) {
      const f = snow[i];
      if (moving) {
        f.x += Math.sin(phase * .32 + f.wobble) * dt * 6; f.y += f.speed * dt;
        if (f.x < -12) f.x = width + 8; if (f.x > width + 12) f.x = -8;
        if (f.y > height + 12) { snow[i] = flake(false); continue; }
        if (!f.melt && (target && Math.hypot(f.x - target.x, f.y - target.y) < radius || bot && Math.hypot(f.x - bot.x, f.y - bot.y) < radius)) { f.melt = .001; melted++; }
        if (f.melt) { f.melt += dt; reacting = true; }
        if (f.melt > .28) { snow[i] = flake(false); continue; }
      }
      ctx.globalAlpha = (.55 + f.depth * .45) * (f.melt ? Math.max(0, 1 - f.melt / .28) : 1);
      ctx.font = (7 + f.depth * 4) + 'px ' + mono;
      const char = f.melt > .1 ? '.' : f.char;
      ctx.strokeText(char, f.x, f.y); ctx.fillText(char, f.x, f.y);
    }
    ctx.globalAlpha = 1; canvas.dataset.snow = String(snow.length); canvas.dataset.melted = String(melted);
    if (point && now - point.time >= 720) point = null;
    return reacting && moving;
  }
  function pointerEffect(now, s) {
    effect = point && s.reactive && s.power > 0 && !quiet() ? Math.max(0, 1 - (now - point.time) / 720) : 0;
    if (!effect || !bitmap) { point = null; return false; }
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
    ctx.restore(); return true;
  }
  function paint(now) {
    raf = 0; if (paused()) return;
    const s = settings(), moving = animated(s);
    if (lastFrame && now - lastFrame < 1000 / (s.theme === 'galaxy' ? 24 : 30) && (moving || point)) return request();
    const dt = lastFrame ? bound((now - lastFrame) / 1000, 0, .06) : 0; lastFrame = now;
    if ((!stamp || renderedSource !== source) && !rebuild(s)) return;
    if (moving) phase += dt;
    ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.clearRect(0, 0, canvas.width, canvas.height);
    let reacting = false;
    if (disc) { point = cursor = null; drawDisc(ctx, phase); }
    else if (bitmap && s.theme === 'galaxy' && !options.still) { point = cursor = null; galaxy(); }
    else {
      ctx.drawImage(base, 0, 0);
      if (bitmap && s.theme === 'winter' && !options.still) reacting = snowfall(now, moving ? dt : 0, moving, s);
      else reacting = pointerEffect(now, s);
    }
    canvas.dataset.motion = moving ? s.theme === 'galaxy' ? 'galaxy' : 'snow' : 'still';
    canvas.dataset.reacting = String(reacting); canvas.dataset.frames = String((+canvas.dataset.frames || 0) + 1);
    if (moving || reacting) request();
  }
  function pause() { win.cancelAnimationFrame(raf); raf = 0; lastFrame = 0; point = cursor = null; effect = 0; canvas.dataset.reacting = 'false'; canvas.dataset.motion = 'still'; }
  function refresh() {
    if (dead) return;
    if (options.still && canvas.clientWidth < 1) return pause();
    const s = settings(), src = s.src || '';
    stamp = '';
    if (s.theme !== motionTheme) { motionTheme = s.theme; point = cursor = null; snow = []; weatherSize = ''; phase = melted = 0; canvas.dataset.snow = '0'; canvas.dataset.melted = '0'; }
    if (src !== source) {
      source = src; bitmap = null; stamp = ''; const revision = ++loadedRevision;
      if (src) load(src).then(data => { if (dead || revision !== loadedRevision) return; bitmap = data; stamp = ''; request(); }).catch(() => { if (!dead && revision === loadedRevision) options.error?.(); });
    }
    if (!s.reactive || s.ambient === false || !s.src || quiet() || paused()) pause();
    request();
  }
  function react(clientX, clientY, kind = 'move') {
    const s = settings(); if (s.theme === 'galaxy' || !s.reactive || !s.power || quiet() || paused() || !bitmap) return;
    const r = canvas.getBoundingClientRect(), x = clientX - r.left, y = clientY - r.top;
    if (x < -94 || y < -94 || x > width + 94 || y > height + 94) return;
    if (s.theme === 'winter' && !animated(s)) return;
    const p = {x, y, kind:kind === 'click' || kind === 'tap' ? 'click' : 'move', time:win.performance.now()};
    if (s.theme === 'winter' && (kind === 'pointer' || kind === 'tap')) cursor = p; else point = p;
    request();
  }
  const move = e => react(e.clientX, e.clientY, 'pointer'), click = e => react(e.clientX, e.clientY, 'tap');
  const leave = () => { cursor = null; if (point) point.time = Math.min(point.time, win.performance.now() - 440); request(); };
  const visibility = () => doc.hidden ? pause() : refresh();
  if (!options.still) { doc.addEventListener('pointermove', move, {passive:true}); doc.addEventListener('click', click, {passive:true}); doc.addEventListener('pointerleave', leave); win.addEventListener('blur', leave); doc.addEventListener('pbmotion', refresh); doc.addEventListener('visibilitychange', visibility); }
  const observer = new win.ResizeObserver(() => { stamp = ''; refresh(); }); observer.observe(canvas);
  refresh();
  return {refresh, pause, react, destroy() {
    dead = true; pause(); observer.disconnect(); sources.clear();
    doc.removeEventListener('pointermove', move); doc.removeEventListener('click', click); doc.removeEventListener('pointerleave', leave); win.removeEventListener('blur', leave); doc.removeEventListener('pbmotion', refresh); doc.removeEventListener('visibilitychange', visibility);
  }};
}
