import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { before, after, test } from 'node:test';
import { fulfillAsset } from './helpers/assets.mjs';
import { createAsciiScene } from '../lib/ascii-scene.js';

const require = createRequire(import.meta.url);
let chromium; try { ({ chromium } = require('playwright')); } catch {}
const browserTest = chromium ? test : test.skip;
const widget = await readFile(new URL('../public/widget.html', import.meta.url), 'utf8');
const source = await readFile(new URL('../bookmarklet.js', import.meta.url), 'utf8');
const ORIGIN = 'https://pagebot.example.test', KEY = 'pb_appearance_v1';
let browser;
before(async () => { if (chromium) browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || '/usr/bin/chromium', headless: true, args: ['--no-sandbox'] }); });
after(async () => { await browser?.close(); });

async function fixture(t, { width = 420, theme = 'winter', store = {}, reduced = false, dpr = 1, bookmark = 18 } = {}) {
  const context = await browser.newContext({ viewport: { width: Math.max(1000, width + 80), height: 900 }, deviceScaleFactor: dpr, reducedMotion: reduced ? 'reduce' : 'no-preference' });
  context.setDefaultTimeout(6000);
  const state = { errors: [], acts: [], requests: [], prefs: { theme, model: 'haiku', web: false, actions: true } };
  t.after(async () => { await context.close(); assert.deepEqual(state.errors, []); });
  await context.addInitScript(items => {
    if (location.hostname === 'pagebot.example.test' && !localStorage.getItem('test-seeded')) {
      localStorage.setItem('pb_token', 'test-session'); localStorage.setItem('test-seeded', '1');
      for (const [key, value] of Object.entries(items)) localStorage.setItem(key, value);
    }
    const real = window.fetch;
    window.fetch = (url, options) => {
      if (String(url) !== '/api/chat') return real(url, options);
      const enc = new TextEncoder();
      return Promise.resolve(new Response(new ReadableStream({ start(controller) {
        window.__push = value => controller.enqueue(enc.encode(JSON.stringify(value) + '\n'));
        window.__end = () => controller.close();
        options.signal.addEventListener('abort', () => { try { controller.close(); } catch {} });
      } }), { headers: { 'Content-Type': 'application/x-ndjson' } }));
    };
  }, store);
  const host = '<!doctype html><html><head><title>Test page</title></head><body style="background:white"><h1>Sample form</h1><label for="name">Name</label><input id="name"><button id="go" onclick="window.clicks=(window.clicks||0)+1">Continue</button></body></html>';
  await context.route('**/*', async route => {
    const req = route.request(), url = new URL(req.url()), json = value => route.fulfill({ contentType: 'application/json', body: JSON.stringify(value) });
    if (url.hostname === 'news.example.test') return route.fulfill({ contentType: 'text/html', body: host });
    if (url.pathname.startsWith('/assets/')) return fulfillAsset(route);
    if (url.pathname === '/widget') return route.fulfill({ contentType: 'text/html', body: widget });
    state.requests.push(url.pathname);
    if (url.pathname === '/api/boot') return json({ version: 18, authed: true, who: 'user', theme: state.prefs.theme, lockMinutes: 0, user: { id: 1, name: 'Reader', status: 'trusted', allowWeb: true, allowActions: true }, prefs: state.prefs, models: [{ key: 'haiku', label: 'Haiku' }], limits: { maxTokens: 2048, pageTokens: 5000, maxSearches: 3 } });
    if (url.pathname === '/api/prefs') { Object.assign(state.prefs, req.postDataJSON()); return json({ prefs: state.prefs, limits: { maxTokens: 2048 } }); }
    if (url.pathname === '/api/chat/act') { state.acts.push(req.postDataJSON()); return json({ ok: true }); }
    if (url.pathname === '/api/site-memory') return json({ memories: [] });
    if (url.pathname === '/api/commands') return json({ commands: [] });
    if (url.pathname === '/api/chats') return json({ chats: [], next: null });
    if (url.pathname === '/api/ping') return json({ ok: true });
    state.errors.push('Unexpected request: ' + url.pathname); return route.fulfill({ status: 404, body: '' });
  });
  const page = await context.newPage(); page.on('pageerror', e => state.errors.push(e.message));
  async function mount(p = page) {
    await p.goto('https://news.example.test/article');
    await p.evaluate(source.replaceAll('__ORIGIN__', ORIGIN).replaceAll('__VERSION__', String(bookmark)).replace(/\n\s*/g, ''));
    const frame = await p.locator('#__pagebot').elementHandle().then(h => h.contentFrame());
    await frame.locator('#q').waitFor({ state: 'visible' });
    await p.evaluate(w => { const P = window.__pb; P.w = w; P.h = 780; P.place(1); }, width);
    return frame;
  }
  const frame = await mount();
  const settings = async (f = frame) => { await f.locator('#setBtn').click(); if (await f.locator('#tab-appearance').isVisible()) await f.locator('#tab-appearance').click(); };
  const saved = (f = frame) => f.evaluate(k => JSON.parse(localStorage.getItem(k)), KEY);
  const push = value => frame.evaluate(v => window.__push(v), value);
  const act = async event => {
    await push({ t: 'act', wait: 20000, ...event });
    const until = Date.now() + 6000;
    while (!state.acts.some(x => x.id === event.id)) { if (Date.now() > until) throw new Error('Action did not finish: ' + event.id); await new Promise(r => setTimeout(r, 15)); }
    return state.acts.find(x => x.id === event.id);
  };
  const start = async () => { await frame.locator('#q').fill('Help with the form'); await frame.locator('#sendBtn').click(); await frame.waitForFunction(() => !!window.__push); };
  return { context, page, frame, state, settings, saved, push, act, start, mount };
}

// A real canvas with a controlled clock makes continuous motion and cursor independence reproducible.
async function motionFixture(t, theme, {copies=1, reactive=true, ambient=true, quiet=false} = {}) {
  const context = await browser.newContext({viewport:{width:440,height:800}}); t.after(() => context.close());
  const page = await context.newPage(); page.on('pageerror', e => { throw e; });
  await page.setContent('<!doctype html><html style="--bg:' + (theme === 'galaxy' ? '#15131e' : '#e8eff2') + '"><body style="margin:0"></body></html>');
  await page.evaluate(({factory,theme,copies,reactive,ambient,quiet}) => {
    window.__time = 1000; window.__queue = new Map(); let id = 0;
    window.requestAnimationFrame = cb => {const key=++id;__queue.set(key,cb);return key;};
    window.cancelAnimationFrame = key => __queue.delete(key);
    Object.defineProperty(performance,'now',{configurable:true,value:() => __time});
    window.__decoded = 0; const RealImage = Image;
    window.Image = function(...args) { const image=new RealImage(...args), decode=image.decode.bind(image);image.decode=async () => {await decode();__decoded++;};return image; };
    const image=document.createElement('canvas');image.width=120;image.height=180;
    const g=image.getContext('2d'), gradient=g.createLinearGradient(0,0,120,180);gradient.addColorStop(0,'#0d102b');gradient.addColorStop(.5,'#7f4fa6');gradient.addColorStop(1,'#bdd4e6');g.fillStyle=gradient;g.fillRect(0,0,120,180);g.fillStyle='#efe9ff';for(let i=0;i<24;i++)g.fillRect(i*19%120,i*31%180,2,2);
    const src=image.toDataURL(), make=(0,eval)('(' + factory + ')');
    window.__prefs={theme,kind:theme,src,detail:'fine',reactive,power:55,ambient};window.__quiet=quiet;window.__paused=false;window.__scenes=[];window.__canvases=[];window.__draws=[];window.__glyphs=[];
    for(let i=0;i<copies;i++) {
      const c=document.createElement('canvas');c.style.cssText='display:block;width:420px;height:640px';document.body.append(c);__canvases.push(c);__draws.push([]);__glyphs.push([]);
      const ctx=c.getContext('2d'), stroke=ctx.strokeText.bind(ctx);ctx.strokeText=(text,x,y) => {__draws[i].push({text,x,y,alpha:ctx.globalAlpha});return stroke(text,x,y);};
      const fill=ctx.fillText.bind(ctx);ctx.fillText=(text,x,y) => {if(ctx.font.startsWith('10px '))__glyphs[i].push({text,x,y});return fill(text,x,y);};
      __scenes.push(make(document,{canvas:c,settings:() => __prefs,quiet:() => __quiet,paused:() => __paused}));
    }
    window.__tick = dt => {__time+=dt;__draws.forEach(a => a.length=0);__glyphs.forEach(a => a.length=0);const callbacks=[...__queue.values()];__queue.clear();callbacks.forEach(cb => cb(__time));};
    window.__hash = i => {const c=__canvases[i],pixels=c.getContext('2d').getImageData(0,0,c.width,c.height).data;let h=2166136261;for(let n=0;n<pixels.length;n++)h=Math.imul(h^pixels[n],16777619);return h>>>0;};
  },{factory:createAsciiScene.toString(),theme,copies,reactive,ambient,quiet});
  await page.waitForFunction(n => __decoded === n,copies,{polling:10});
  await page.evaluate(() => __tick(60));
  await page.waitForFunction(() => __canvases.every(c => c.dataset.ready === 'true'),null,{polling:10});
  return {page, tick:dt => page.evaluate(dt => __tick(dt),dt), hash:(i=0) => page.evaluate(i => __hash(i),i)};
}

for (const width of [300, 390, 720]) browserTest(`phone appearance fits ${width}px with large type and fully colors each theme`, async t => {
  const f = await fixture(t, { width, reduced: true }); await f.settings();
  const colors = [];
  for (const theme of ['winter', 'galaxy']) {
    await f.frame.locator(`.sw[data-t=${theme}]`).click();
    await f.frame.locator('#textSize').selectOption('18');
    await f.frame.evaluate(async () => { await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))); await Promise.all(document.getAnimations().filter(a => a instanceof CSSTransition).map(a => a.finished.catch(() => {}))); });
    const actual = await f.frame.evaluate(() => {
      const q = s => getComputedStyle(document.querySelector(s));
      const pane = document.querySelector('#sbody');
      const header = document.querySelector('header');
      const targets = [...document.querySelectorAll('header button, #cat-appearance button, #cat-appearance select, #cat-appearance input[type=color]')].filter(e => e.getClientRects().length && !e.hidden && getComputedStyle(e).display !== 'none').map(e => ({id:e.id || e.className, w:e.getBoundingClientRect().width, h:e.getBoundingClientRect().height}));
      return { theme: document.documentElement.dataset.theme, header: q('header').backgroundColor, button: q('#sendBtn').backgroundColor, settings: q('#sheet').backgroundColor, card: q('#wallpaperSec .card').backgroundColor, blur: q('#asciiWall').filter, overflow: pane.scrollWidth - pane.clientWidth, headerOverflow:header.scrollWidth-header.clientWidth, small:targets.filter(r => r.w < 43.5 || r.h < 43.5) };
    });
    assert.equal(actual.theme, theme); assert.ok(actual.overflow <= 1, JSON.stringify(actual)); assert.equal(actual.blur, 'blur(0px)'); colors.push(actual);
    assert.ok(actual.headerOverflow <= 1, JSON.stringify(actual)); assert.deepEqual(actual.small, []);
  }
  for (const key of ['header', 'button', 'settings', 'card']) assert.notEqual(colors[0][key], colors[1][key], key + ' follows theme');
  assert.deepEqual(await f.frame.locator('.sw .nm').allTextContents(), ['Clear', 'Winter', 'Galaxy', 'Cat']);
});

browserTest('wallpaper, font, size, accent and surface preferences survive a fresh frame', async t => {
  const f = await fixture(t); await f.settings();
  await f.frame.locator('.sw[data-t=galaxy]').click();
  await f.frame.locator('#wallpaperPreset').selectOption('nebula');
  await f.frame.locator('#fontChoice').selectOption('humanist'); await f.frame.locator('#textSize').selectOption('18');
  for (const [id, value] of [['wallpaperDim', '57'], ['wallpaperBlur', '9'], ['surfaceTransparency', '12'], ['accentColor', '#ffe066']]) await f.frame.locator('#' + id).evaluate((e, v) => { e.value = v; e.dispatchEvent(new Event('input', { bubbles: true })); }, value);
  const before = await f.saved(); const frame = await f.mount();
  assert.deepEqual(await f.saved(frame), before);
  assert.equal(await frame.evaluate(() => document.documentElement.dataset.theme), 'galaxy');
  const look = await frame.evaluate(() => { const s = getComputedStyle(document.documentElement); return { font: s.getPropertyValue('--font'), blur: s.getPropertyValue('--wall-blur'), accent: s.getPropertyValue('--accent'), wallpaper: s.getPropertyValue('--custom-wall'), scale: +s.getPropertyValue('--text-scale') }; });
  assert.match(look.font, /Verdana/); assert.equal(look.blur, '9px'); assert.equal(look.accent, '#ffe066'); assert.equal(await frame.locator('html').getAttribute('data-wallpaper'), 'nebula'); assert.ok(look.scale > 1.28);
  await f.settings(frame); await frame.locator('#accentReset').click();
  assert.equal((await f.saved(frame)).accent, '');
});

browserTest('custom wallpaper is decoded, bounded and saved locally; removing it restores the theme', async t => {
  const f = await fixture(t); await f.settings();
  const encoded = await f.frame.evaluate(() => { const c=document.createElement('canvas'); c.width=c.height=24; const g=c.getContext('2d'); g.fillStyle='#fff'; g.fillRect(0,0,24,12); return c.toDataURL('image/png').split(',')[1]; });
  const choosing = f.page.waitForEvent('filechooser'); await f.frame.locator('#wallpaperUpload').click();
  await (await choosing).setFiles({name:'custom.png',mimeType:'image/png',buffer:Buffer.from(encoded,'base64')});
  await f.frame.locator('#wallpaperStatus').filter({ hasText: 'Your ASCII reference is saved' }).waitFor();
  const before = await f.saved(); assert.equal(before.wallpaper, 'custom'); assert.match(before.image, /^data:image\/jpeg;base64,/); assert.ok(before.image.length <= 1200000);
  assert.ok(!f.state.requests.some(p => /wallpaper|upload/.test(p)), 'picture never leaves the browser');
  const frame = await f.mount(); assert.equal((await f.saved(frame)).image, before.image); await f.settings(frame);
  await frame.locator('#wallpaperRemove').click(); assert.equal((await f.saved(frame)).image, null); assert.equal((await f.saved(frame)).wallpaper, 'theme');
});

browserTest('invalid uploads, damaged preferences and unavailable storage leave a usable interface', async t => {
  const f = await fixture(t, { store: { [KEY]: '{broken' } }); await f.settings();
  await f.frame.locator('#wallpaperFile').setInputFiles({ name: 'unsafe.svg', mimeType: 'image/svg+xml', buffer: Buffer.from('<svg/>') });
  assert.match(await f.frame.locator('#wallpaperStatus').innerText(), /JPEG, PNG or WebP/);
  await f.frame.locator('#wallpaperFile').setInputFiles({ name: 'bad.png', mimeType: 'image/png', buffer: Buffer.from('not an image') });
  await f.frame.locator('#wallpaperStatus').filter({ hasText: 'Couldn’t open' }).waitFor();
  await f.frame.evaluate(k => { const original = Storage.prototype.setItem; Storage.prototype.setItem = function(key, value) { if (key === k) throw new DOMException('Full', 'QuotaExceededError'); return original.call(this, key, value); }; }, KEY);
  await f.frame.locator('#fontChoice').selectOption('serif');
  assert.match(await f.frame.locator('#wallpaperStatus').innerText(), /Couldn’t save/);
  assert.match(await f.frame.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--font')), /Inter/);
  assert.equal(await f.frame.locator('#q').count(), 1);
});

browserTest('reset restores appearance and companions while preserving session and conversation', async t => {
  const f = await fixture(t, { store: { pb_companion: 'frog', pb_roam: 'off', pb_mini: 'pill', pb_density: 'compact', pb_motion: 'less' } });
  await f.start(); await f.push({ t: 'd', v: 'Keep this conversation.' }); await f.push({ t: 'done', conversationId: 3, model: 'haiku', usage: { in: 2, out: 3 }, stop: 'end_turn' });
  await f.frame.locator('.msg.bot .meta').waitFor(); await f.settings();
  await f.frame.locator('#fontChoice').selectOption('serif'); await f.frame.locator('#artDetail').selectOption('ultra');
  await f.frame.locator('#appearanceReset').click();
  const a = await f.saved(); assert.equal(a.font, 'inter'); assert.equal(a.blur, 0); assert.equal(a.detail, 'fine'); assert.equal('cursor' in a, false); assert.equal(a.image, null);
  assert.equal(await f.frame.evaluate(() => localStorage.getItem('pb_token')), 'test-session'); assert.equal(await f.frame.evaluate(() => localStorage.getItem('pb_companion')), null);
  await f.frame.locator('#shDone').click(); assert.match(await f.frame.locator('.msg.bot').innerText(), /Keep this conversation/);
});

browserTest('approved page edits, clicks and streaming still work without an action-cursor overlay', async t => {
  const f = await fixture(t, { reduced: true }); await f.start();
  await f.push({ t: 'd', v: 'Reading your form…' });
  await f.frame.locator('.msg.bot').filter({hasText:'Reading your form'}).waitFor();
  assert.equal(await f.frame.locator('#botCursor').count(),0);
  const read = await f.act({ id: 'read', name: 'read_page', input: {}, ask: false });
  const name = /textbox "Name" \[(ref_\d+)\]/.exec(read.result.text)[1], go = /button "Continue" \[(ref_\d+)\]/.exec(read.result.text)[1];
  await f.push({ t: 'act', id: 'fill', name: 'form_input', input: { target: { ref: name }, value: 'Reader' }, ask: true, wait: 20000 });
  await f.frame.locator('.acard').waitFor(); assert.equal(await f.page.locator('#name').inputValue(), '');
  await f.frame.getByRole('button', { name: 'Allow', exact: true }).click();
  await f.page.waitForFunction(() => document.querySelector('#name').value === 'Reader');
  assert.equal(await f.frame.locator('#botCursor').count(),0);
  await f.push({ t: 'act', id: 'click', name: 'left_click', input: { target: { ref: go } }, ask: true, wait: 20000 });
  await f.frame.locator('.acard').waitFor(); assert.equal(await f.page.evaluate(() => window.clicks || 0), 0);
  await f.frame.getByRole('button', { name: 'Allow', exact: true }).click();
  await f.page.waitForFunction(() => window.clicks === 1); assert.equal(await f.frame.locator('#botCursor').count(), 0);
  await f.frame.locator('#minBtn').click(); assert.equal(await f.frame.locator('#botCursor').count(), 0);
  assert.equal(await f.frame.locator('#pet').isVisible(), true); await f.frame.locator('#pet').click();
  await f.push({ t: 'd', v: ' Finished.' }); await f.push({ t: 'done', conversationId: 5, model: 'haiku', usage: { in: 2, out: 3 }, stop: 'end_turn' });
  await f.frame.locator('.msg.bot .meta').waitFor(); assert.equal(await f.frame.locator('#botCursor').count(), 0);
});

browserTest('legacy cursor preferences cannot restore the removed overlay or its settings', async t => {
  const f = await fixture(t,{store:{[KEY]:JSON.stringify({cursor:true,cursorStyle:'glove',cursorSpeed:'gentle',font:'serif',reactive:true})}}); await f.settings();
  assert.equal(await f.frame.locator('#cursorTog,#cursorStyle,#cursorSpeed,#botCursor').count(),0);
  assert.equal(await f.frame.locator('#fontChoice').inputValue(),'serif');
  await f.frame.locator('#fontChoice').selectOption('humanist');
  const saved = await f.saved();for(const key of ['cursor','cursorStyle','cursorSpeed'])assert.equal(key in saved,false);
  assert.equal(saved.reactive,true);await f.frame.locator('#shDone').click();
  await f.start(); await f.push({ t: 'd', v: 'No animated cursor.' });
  await f.frame.waitForTimeout(100); assert.equal(await f.frame.locator('#botCursor').count(), 0);
});

browserTest('floating conversations visibly retain the wallpaper while message and input text have solid backings', async t => {
  const f = await fixture(t,{reduced:true});await f.start();
  await f.push({t:'d',v:'The artwork stays visible around this message.'});
  await f.push({t:'done',conversationId:9,model:'haiku',usage:{in:2,out:8},stop:'end_turn'});
  await f.frame.locator('.msg.bot .meta').waitFor();
  await f.frame.waitForFunction(() => document.querySelector('#asciiWall').dataset.ready === 'true');
  const bounds = await f.frame.evaluate(() => {
    const c=document.createElement('canvas');c.width=c.height=1;const g=c.getContext('2d');
    const alpha = e => {g.clearRect(0,0,1,1);g.fillStyle=getComputedStyle(e).backgroundColor;g.fillRect(0,0,1,1);return g.getImageData(0,0,1,1).data[3]/255;};
    return {log:alpha(document.querySelector('#log')),composer:alpha(document.querySelector('#composer')),bot:alpha(document.querySelector('.msg.bot')),user:alpha(document.querySelector('.msg.user')),input:alpha(document.querySelector('.box')),top:Math.ceil(document.querySelector('.msg.bot').getBoundingClientRect().bottom+16),bottom:Math.floor(document.querySelector('#composer').getBoundingClientRect().top-16)};
  });
  assert.equal(bounds.log,0);assert.equal(bounds.composer,0);for(const key of ['bot','user','input'])assert.ok(bounds[key]>=.88,key);
  assert.ok(bounds.bottom-bounds.top>50,'there is a visible conversation gap');
  const normal=await f.frame.locator('body').screenshot();
  if(process.env.PAGEBOT_CAPTURE_PREVIEWS==='1') await f.frame.locator('body').screenshot({path:new URL('../docs/previews/floating-chat.png',import.meta.url).pathname});
  await f.frame.evaluate(() => document.querySelector('#wallpaper').style.visibility='hidden');
  const plain=await f.frame.locator('body').screenshot();
  await f.frame.evaluate(() => document.querySelector('#wallpaper').style.removeProperty('visibility'));
  const visible=await f.frame.evaluate(async ({normal,plain,top,bottom}) => {
    const pixels=async bytes => {const image=await createImageBitmap(new Blob([new Uint8Array(bytes)],{type:'image/png'}));const c=document.createElement('canvas');c.width=image.width;c.height=image.height;const g=c.getContext('2d');g.drawImage(image,0,0);return {data:g.getImageData(0,0,c.width,c.height).data,width:c.width};};
    const a=await pixels(normal),b=await pixels(plain);let changed=0,total=0;
    for(let y=top;y<bottom;y++)for(let x=20;x<a.width-20;x++){const i=(y*a.width+x)*4;total++;if(Math.abs(a.data[i]-b.data[i])+Math.abs(a.data[i+1]-b.data[i+1])+Math.abs(a.data[i+2]-b.data[i+2])>24)changed++;}
    return changed/total;
  },{normal:Array.from(normal),plain:Array.from(plain),top:bounds.top,bottom:bounds.bottom});
  assert.ok(visible>.15,'the wallpaper visibly changes the gap pixels: '+visible);
});

browserTest('fine ASCII reacts to the pointer and clicks, settles while idle, and pauses when minimized', async t => {
  const f = await fixture(t, {theme:'cat',store:{[KEY]:JSON.stringify({wallpaper:'winter',catVisible:false})}});
  await f.frame.waitForFunction(() => document.querySelector('#asciiWall').dataset.ready === 'true');
  const hash = () => f.frame.locator('#asciiWall').evaluate(c => { const p=c.getContext('2d').getImageData(0,0,c.width,c.height).data;let sum=0;for(let i=0;i<p.length;i++)sum=(sum+p[i])>>>0;return sum; });
  const before = await hash();
  await f.frame.evaluate(() => document.dispatchEvent(new PointerEvent('pointermove', { clientX: 90, clientY: 140, bubbles: true })));
  await f.frame.locator('#asciiWall[data-reacting=true]').waitFor();
  assert.notEqual(await hash(), before, 'actual character pixels move');
  await f.frame.locator('#asciiWall[data-reacting=false]').waitFor();
  const frames = await f.frame.locator('#asciiWall').getAttribute('data-frames'); await f.frame.waitForTimeout(150);
  assert.equal(await f.frame.locator('#asciiWall').getAttribute('data-frames'), frames, 'no idle redraw loop');
  await f.frame.evaluate(() => document.dispatchEvent(new MouseEvent('click', {clientX:120,clientY:150,bubbles:true})));
  await f.frame.locator('#asciiWall[data-reacting=true]').waitFor();
  await f.frame.locator('#minBtn').click();
  assert.equal(await f.frame.locator('#wallpaper').isVisible(), false);
  assert.equal(await f.frame.locator('#asciiWall').getAttribute('data-reacting'), 'false');
  await f.frame.locator('#pet').click();
  assert.equal(await f.frame.locator('#asciiWall').isVisible(), true);
});

browserTest('ASCII preferences follow other open panels and a plain background clears the art', async t => {
  const f = await fixture(t, { reduced: true });
  const second = await f.context.newPage(), frame = await f.mount(second);
  await f.settings(); await f.frame.locator('#wallpaperPreset').selectOption('nebula');
  await frame.waitForFunction(() => document.documentElement.dataset.wallpaper === 'nebula' && document.querySelector('#asciiWall').dataset.art === 'nebula' && document.querySelector('#asciiWall').dataset.ready === 'true');
  assert.equal((await f.saved(frame)).wallpaper, 'nebula');
  await f.frame.locator('#wallpaperPreset').selectOption('none');
  await frame.waitForFunction(() => document.querySelector('#asciiWall').dataset.art === 'none');
});

browserTest('unrecoverable legacy uploads fall back to the reference scene without losing other preferences', async t => {
  const old = {wallpaper: 'custom', art: {cols: 16, lines: ['################']}, font: 'serif', size: 18, cursor: false};
  const f = await fixture(t, {store: {[KEY]: JSON.stringify(old)}}); await f.settings();
  assert.equal(await f.frame.locator('#wallpaperPreset').inputValue(), 'theme');
  assert.equal(await f.frame.locator('#fontChoice').inputValue(), 'serif');
  assert.equal(await f.frame.locator('#cursorTog').count(), 0);
  await f.frame.locator('#wallpaperPreset').selectOption('winter');
  assert.equal((await f.saved()).image, null); assert.equal('art' in await f.saved(), false);
});

browserTest('Clear keeps its transparent background while the picker previews the actual ASCII scenes', async t => {
  const f = await fixture(t, { theme: 'clear' }); await f.settings();
  assert.equal(await f.frame.locator('#wallpaper').isVisible(), false);
  await f.frame.waitForFunction(() => {
    const canvas = document.querySelector('.sw[data-t=winter] canvas');
    return canvas.dataset.ready === 'true' && canvas.width > 100;
  });
});

browserTest('Cat follows and looks at the cursor on the actual page, then reacts without intercepting controls', async t => {
  const f = await fixture(t, { theme: 'cat' });
  await f.page.mouse.move(70, 130);
  await f.page.locator('#__pagebot_cat').waitFor({ state: 'visible' });
  assert.equal(await f.page.locator('#__pagebot_cat').getAttribute('data-portrait'), 'true');
  assert.equal(await f.page.locator('#__pagebot_cat').getAttribute('data-render'), 'ascii');
  assert.ok(+(await f.page.locator('#__pagebot_cat').getAttribute('data-glyphs')) > 500);
  await f.page.mouse.move(71, 131);
  await f.page.waitForFunction(() => document.querySelector('#__pagebot_cat').getBoundingClientRect().x < 200);
  const first = await f.page.locator('#__pagebot_cat').boundingBox();
  await f.page.mouse.move(330, 250);
  await f.page.waitForFunction(x => document.querySelector('#__pagebot_cat').getBoundingClientRect().x > x + 30, first.x);
  const look = await f.page.locator('#__pagebot_cat').getAttribute('data-look');
  await f.page.mouse.move(20, 30);
  await f.page.waitForFunction(v => document.querySelector('#__pagebot_cat').dataset.look !== v, look);
  assert.equal(await f.page.locator('#__pagebot_cat').evaluate(e => getComputedStyle(e).pointerEvents), 'none');
  await f.page.locator('#go').click();
  await f.page.locator('#__pagebot_cat[data-state=pounce]').waitFor();
  assert.equal(await f.page.evaluate(() => window.clicks), 1, 'the real page button still receives the click');
  await f.page.locator('#name').fill('Hello cat');
  await f.page.locator('#__pagebot_cat[data-state=type]').waitFor();
  await f.page.evaluate(() => document.dispatchEvent(new Event('scroll')));
  await f.page.locator('#__pagebot_cat[data-state=scroll]').waitFor();
  await f.frame.locator('#q').click();
  await f.frame.locator('#catCompanion').waitFor({ state: 'visible' });
  await f.page.locator('#__pagebot_cat').waitFor({ state: 'hidden' });
});

browserTest('Cat motion controls persist, reduced motion stays put, and switching themes removes its listeners and overlay', async t => {
  const f = await fixture(t, { theme: 'cat', reduced: true });
  await f.page.mouse.move(130, 160); await f.page.locator('#__pagebot_cat').waitFor({ state: 'visible' });
  const at = await f.page.locator('#__pagebot_cat').evaluate(e => e.style.transform);
  await f.page.mouse.move(380, 340); await f.page.waitForTimeout(100);
  assert.equal(await f.page.locator('#__pagebot_cat').evaluate(e => e.style.transform), at);
  const frames = await f.page.locator('#__pagebot_cat').getAttribute('data-frames');
  await f.page.waitForTimeout(200);
  assert.equal(await f.page.locator('#__pagebot_cat').getAttribute('data-frames'), frames, 'no idle animation loop in reduced motion');
  await f.settings(); await f.frame.locator('#catFollow').click(); await f.frame.locator('#catReact').click(); await f.frame.locator('#catSize').selectOption('0.85');
  const saved = await f.saved(); assert.equal(saved.catFollow, false); assert.equal(saved.catReact, false); assert.equal(saved.catSize, .85);
  await f.frame.locator('.sw[data-t=winter]').click();
  await f.page.locator('#__pagebot_cat').waitFor({ state: 'detached' }); assert.equal(await f.frame.locator('#catCompanion').count(), 0);
  await f.frame.locator('.sw[data-t=cat]').click(); await f.frame.locator('#catVisible').click();
  assert.equal(await f.frame.locator('#catCompanion').count(), 0);
  const frame = await f.mount(); assert.equal((await f.saved(frame)).catVisible, false);
});

browserTest('Cat is paused while the original minimized pet is active and after the bookmarklet closes', async t => {
  const f = await fixture(t, { theme: 'cat' });
  await f.frame.locator('#q').click(); await f.frame.locator('#catCompanion').waitFor({ state: 'visible' });
  await f.frame.locator('#minBtn').click();
  assert.equal(await f.frame.locator('#pet').isVisible(), true);
  assert.equal(await f.frame.locator('#catCompanion').count(), 0);
  await f.page.locator('#__pagebot_cat').waitFor({ state: 'detached' });
  await f.frame.locator('#pet').click(); await f.frame.locator('#q').waitFor({ state: 'visible' });
  await f.frame.locator('#closeBtn').click();
  await f.page.locator('#__pagebot_cat').waitFor({ state: 'detached' });
  assert.equal(await f.frame.locator('#catCompanion').count(), 0);
});

browserTest('ASCII detail, strength and pause controls persist; reduced motion and overlays stop effects', async t => {
  const f = await fixture(t,{theme:'cat',store:{[KEY]:JSON.stringify({wallpaper:'winter',catVisible:false})}}); await f.settings();
  await f.frame.locator('#artDetail').selectOption('ultra');
  await f.frame.locator('#artPower').evaluate(e => {e.value='80';e.dispatchEvent(new Event('input',{bubbles:true}));});
  await f.frame.locator('#artReactive').click();
  assert.equal(await f.frame.locator('#artPower').isDisabled(), true);
  const frame = await f.mount();
  await frame.waitForFunction(() => document.querySelector('#asciiWall').dataset.ready === 'true');
  const a = await f.saved(frame); assert.equal(a.detail,'ultra');assert.equal(a.power,80);assert.equal(a.reactive,false);
  const ultra = +(await frame.locator('#asciiWall').getAttribute('data-cols'));
  await frame.evaluate(() => document.dispatchEvent(new PointerEvent('pointermove',{clientX:100,clientY:160,bubbles:true})));
  await frame.waitForTimeout(80); assert.equal(await frame.locator('#asciiWall').getAttribute('data-reacting'),'false');
  await f.settings(frame); await frame.locator('#artDetail').selectOption('standard'); await frame.locator('#artReactive').click();
  await frame.locator('#shDone').click();
  await frame.waitForFunction(cols => +document.querySelector('#asciiWall').dataset.cols < cols, ultra);
  await frame.evaluate(() => document.dispatchEvent(new PointerEvent('pointermove',{clientX:100,clientY:160,bubbles:true})));
  await frame.locator('#asciiWall[data-reacting=true]').waitFor();
  await f.settings(frame); await frame.locator('#asciiWall[data-reacting=false]').waitFor({state:'attached'});
  const at = await frame.locator('#asciiWall').getAttribute('data-frames'); await frame.waitForTimeout(100);
  assert.equal(await frame.locator('#asciiWall').getAttribute('data-frames'),at);
  const reduced = await fixture(t,{reduced:true});
  await reduced.frame.waitForFunction(() => document.querySelector('#asciiWall').dataset.ready === 'true');
  await reduced.frame.evaluate(() => document.dispatchEvent(new PointerEvent('pointermove',{clientX:100,clientY:160,bubbles:true})));
  assert.equal(await reduced.frame.locator('#asciiWall').getAttribute('data-reacting'),'false');
});

browserTest('full-page view preserves floating size, persists, minimizes, and stays separate from screenshot selection', async t => {
  const f = await fixture(t,{width:720}); await f.page.setViewportSize({width:1440,height:1000});
  const original = await f.page.locator('#__pagebot').boundingBox();
  await f.frame.locator('#expandBtn').click();
  await f.page.waitForFunction(() => window.__pb.expanded === 1 && document.querySelector('#__pagebot').clientWidth === innerWidth);
  assert.equal(await f.frame.evaluate(() => localStorage.getItem('pb_expanded')),'1');
  const full = await f.page.locator('#__pagebot').boundingBox(); assert.equal(full.x,0);assert.equal(full.y,0);assert.equal(full.width,1440);assert.equal(full.height,1000);
  const layout = await f.frame.evaluate(() => ({art:document.querySelector('#wallpaper').getBoundingClientRect().right,input:document.querySelector('.box').getBoundingClientRect().left,overflow:document.documentElement.scrollWidth-innerWidth}));
  assert.ok(layout.art < layout.input && layout.art > 600, JSON.stringify(layout));assert.ok(layout.overflow <= 1);
  await f.frame.waitForFunction(() => document.querySelector('#asciiWall').dataset.ready === 'true');
  assert.ok(await f.frame.locator('#asciiWall').evaluate(c => c.width * c.height <= 2000000));
  if (process.env.PAGEBOT_CAPTURE_PREVIEWS === '1') await f.page.screenshot({path:new URL('../docs/previews/full-page.png',import.meta.url).pathname});
  await f.frame.locator('#minBtn').click(); await f.frame.locator('#pet').waitFor({state:'visible'});
  await f.page.waitForFunction(() => window.__pb.min === 1 && document.querySelector('#__pagebot').getBoundingClientRect().width < 400);
  assert.ok((await f.page.locator('#__pagebot').boundingBox()).width < 400);
  await f.frame.locator('#pet').click();
  await f.page.waitForFunction(() => document.querySelector('#__pagebot').clientWidth === innerWidth);
  await f.frame.evaluate(() => parent.postMessage({type:'full',on:true},'*'));
  await f.page.waitForFunction(() => window.__pb.full === 1);
  await f.frame.evaluate(() => {parent.postMessage({type:'full',on:false},'*');parent.postMessage({type:'show'},'*');});
  await f.page.waitForFunction(() => window.__pb.full === 0 && window.__pb.expanded === 1 && document.querySelector('#__pagebot').style.visibility === 'visible');
  const frame = await f.mount(); await frame.locator('body.expanded').waitFor({state:'attached'});
  await f.page.waitForFunction(() => document.querySelector('#__pagebot').clientWidth === innerWidth);
  await frame.locator('#expandBtn').click();
  await f.page.waitForFunction(w => Math.abs(document.querySelector('#__pagebot').getBoundingClientRect().width-w) < 1, original.width);
  assert.equal(await frame.evaluate(() => localStorage.getItem('pb_expanded')),null);
  assert.equal(await frame.locator('#expandBtn').getAttribute('aria-pressed'),'false');
  await f.settings(frame); await frame.locator('#expandTog').click(); await frame.locator('#dockTog').click();
  await f.page.waitForFunction(() => window.__pb.expanded === 0 && window.__pb.dock === 1);
});

browserTest('older bookmarks receive ASCII locally without the previous raster cat or an unavailable full-page control', async t => {
  const f = await fixture(t,{theme:'cat',bookmark:17}); await f.frame.locator('#q').click();
  await f.frame.locator('#catCompanion[data-render=ascii]').waitFor({state:'visible'});
  assert.equal(await f.page.locator('#__pagebot_cat').count(),0);
  assert.equal(await f.frame.locator('#expandBtn').isVisible(),false);
  await f.settings();assert.equal(await f.frame.locator('#expandRow').isVisible(),false);
});

for (const theme of ['winter','galaxy']) browserTest(`high-density wide ${theme} scenes stay within the backing-store and character budgets`, async t => {
  const f = await fixture(t,{width:1800,dpr:3,theme});
  await f.frame.waitForFunction(() => document.querySelector('#asciiWall').dataset.ready === 'true');
  const result = await f.frame.locator('#asciiWall').evaluate(c => ({pixels:c.width*c.height, cols:+c.dataset.cols}));
  assert.ok(result.pixels <= 2000000,JSON.stringify(result)); assert.ok(result.cols <= 280,JSON.stringify(result));
});

browserTest('Galaxy moves autonomously and pointer or programmatic click input cannot alter its rendering', async t => {
  const f=await motionFixture(t,'galaxy',{copies:2});
  assert.equal(await f.hash(0),await f.hash(1));const before=await f.hash();
  await f.page.evaluate(() => {
    document.dispatchEvent(new PointerEvent('pointermove',{clientX:120,clientY:180,bubbles:true}));
    document.dispatchEvent(new MouseEvent('click',{clientX:150,clientY:200,bubbles:true}));
    __scenes[0].react(130,170,'click');
    for(let i=0;i<12;i++)__tick(60);
  });
  assert.notEqual(await f.hash(),before,'the actual cloud/star pixels change without more input');
  assert.equal(await f.hash(0),await f.hash(1),'targeted input cannot perturb the autonomous scene');
  assert.deepEqual(await f.page.evaluate(() => __canvases.map(c => [c.dataset.motion,c.dataset.reacting])),[['galaxy','false'],['galaxy','false']]);
});

browserTest('Galaxy has a steady bright nucleus and star clusters that visibly orbit instead of sliding the image', async t => {
  const f=await motionFixture(t,'galaxy');
  const snapshot = () => f.page.evaluate(() => {
    const c=__canvases[0], g=c.getContext('2d'), p=g.getImageData(174,200,72,60).data;
    let x=0,y=0,n=0;for(let i=0;i<p.length;i+=4)if(p[i]>225 && p[i+1]>225 && p[i+2]>225 && p[i+3]>100){const at=i/4;x+=at%72;y+=Math.floor(at/72);n++;}
    return {nucleus:{x:x/n+174,y:y/n+200,pixels:n},stars:__glyphs[0].filter(s=>s.text==='+'),kind:c.dataset.galaxy,count:+c.dataset.orbits};
  });
  const before=await snapshot();assert.equal(before.kind,'spiral');assert.ok(before.count>=32 && before.count<=96);assert.ok(before.nucleus.pixels>20);assert.ok(before.stars.length>=3);
  for(let i=0;i<50;i++)await f.tick(60);
  const after=await snapshot();assert.equal(after.stars.length,before.stars.length);
  assert.ok(Math.hypot(after.stars[0].x-before.stars[0].x,after.stars[0].y-before.stars[0].y)>20,'the arm cluster travels visibly around the nucleus');
  assert.ok(Math.hypot(after.nucleus.x-before.nucleus.x,after.nucleus.y-before.nucleus.y)<4,'the bright nucleus stays in place');
  await f.page.evaluate(() => {__prefs.ambient=false;__scenes[0].refresh();__tick(60);});
  const frozen=await f.hash();for(let i=0;i<5;i++)await f.tick(60);
  assert.equal(await f.hash(),frozen);assert.equal(await f.page.evaluate(() => __queue.size),0);
});

browserTest('Galaxy preserves an uploaded picture composition rather than replacing it with the spiral', async t => {
  const f=await motionFixture(t,'galaxy');
  const cornerInk=()=>f.page.evaluate(()=>{const p=__canvases[0].getContext('2d').getImageData(24,24,64,64).data;let sum=0;for(let i=3;i<p.length;i+=4)sum+=p[i];return sum;});
  const spiralInk=await cornerInk();
  await f.page.evaluate(()=>{__prefs.kind='custom';__scenes[0].refresh();__tick(60);});
  assert.equal(await f.page.evaluate(()=>__canvases[0].dataset.galaxy),'reference');
  assert.equal(await f.page.evaluate(()=>+__canvases[0].dataset.orbits),0);
  assert.ok(await cornerInk()>spiralInk+10000,'the uploaded art still fills its original rectangular scene');
});

browserTest('Winter snow falls into a stationary cursor and visibly dissolves instead of displacing the forest', async t => {
  const f=await motionFixture(t,'winter');
  const result=await f.page.evaluate(() => {
    __tick(60);const f=__draws[0].find(p => p.y>30 && p.y<300 && p.x>40 && p.x<380);if(!f)throw new Error('No visible flake');
    const cursor={x:f.x,y:f.y+100}, before=+__canvases[0].dataset.melted;
    document.dispatchEvent(new PointerEvent('pointermove',{clientX:cursor.x,clientY:cursor.y,bubbles:true}));
    let dissolved=false;
    for(let i=0;i<90;i++) {__tick(60);if(__draws[0].some(p => p.text==='.' && p.alpha<.6 && Math.hypot(p.x-cursor.x,p.y-cursor.y)<34))dissolved=true;}
    return {before,melted:+__canvases[0].dataset.melted,dissolved,snow:+__canvases[0].dataset.snow,motion:__canvases[0].dataset.motion};
  });
  assert.ok(result.melted>result.before,JSON.stringify(result));assert.equal(result.dissolved,true,'a flake shrinks to a fading ASCII dot');assert.equal(result.motion,'snow');assert.ok(result.snow<=96);
});

browserTest('snow can fall without cursor melting and scene animation can be paused without a redraw loop', async t => {
  const f=await motionFixture(t,'winter',{reactive:false});const before=await f.hash();
  await f.page.evaluate(() => {document.dispatchEvent(new PointerEvent('pointermove',{clientX:160,clientY:200,bubbles:true}));for(let i=0;i<20;i++)__tick(60);});
  assert.notEqual(await f.hash(),before);assert.equal(await f.page.evaluate(() => +__canvases[0].dataset.melted),0);
  await f.page.evaluate(() => {__prefs.ambient=false;__scenes[0].refresh();__tick(60);});
  const frozen=await f.hash(), frames=await f.page.evaluate(() => __canvases[0].dataset.frames);
  for(let i=0;i<5;i++)await f.tick(60);
  assert.equal(await f.hash(),frozen);assert.equal(await f.page.evaluate(() => __canvases[0].dataset.frames),frames);assert.equal(await f.page.evaluate(() => __queue.size),0);
});

browserTest('ambient weather obeys reduced motion, visibility pausing and renderer cleanup', async t => {
  const f=await motionFixture(t,'galaxy',{quiet:true});const still=await f.hash();await f.tick(1000);assert.equal(await f.hash(),still);
  await f.page.evaluate(() => {__quiet=false;__scenes[0].refresh();__tick(60);__tick(60);});assert.notEqual(await f.hash(),still);
  await f.page.evaluate(() => {__paused=true;__scenes[0].refresh();});const at=await f.hash();await f.tick(1000);assert.equal(await f.hash(),at);assert.equal(await f.page.evaluate(() => __queue.size),0);
  await f.page.evaluate(() => {__paused=false;__scenes[0].refresh();__tick(60);__tick(60);__scenes[0].destroy();});
  await f.page.evaluate(() => document.dispatchEvent(new PointerEvent('pointermove',{clientX:120,clientY:150,bubbles:true})));assert.equal(await f.page.evaluate(() => __queue.size),0);
});

browserTest('weather controls persist and Galaxy cursor controls remain off and unavailable', async t => {
  const f=await fixture(t);await f.frame.locator('#asciiWall[data-motion=snow]').waitFor();await f.settings();
  assert.equal(await f.frame.locator('#artMotionLbl').innerText(),'Animate snowfall');assert.equal(await f.frame.locator('#artReactiveLbl').innerText(),'Melt snow at the cursor');
  await f.frame.locator('#artMotion').click();const frame=await f.mount();await frame.locator('#asciiWall[data-ready=true]').waitFor({state:'attached'});assert.equal((await f.saved(frame)).ambient,false);assert.equal(await frame.locator('#asciiWall').getAttribute('data-motion'),'still');
  await f.settings(frame);await frame.locator('.sw[data-t=galaxy]').click();
  assert.equal(await frame.locator('#artReactive').isDisabled(),true);assert.equal(await frame.locator('#artReactive').getAttribute('aria-checked'),'false');assert.equal(await frame.locator('#artPower').isDisabled(),true);
  await frame.locator('#artMotion').click();await frame.locator('#shDone').click();await frame.locator('#asciiWall[data-motion=galaxy]').waitFor();
  await frame.locator('#minBtn').click();assert.equal(await frame.locator('#asciiWall').getAttribute('data-motion'),'still');
  await frame.locator('#pet').click();await frame.locator('#asciiWall[data-motion=galaxy]').waitFor();
});
