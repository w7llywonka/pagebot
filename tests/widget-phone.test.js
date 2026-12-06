import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { before, after, test } from 'node:test';
import { fulfillAsset } from './helpers/assets.mjs';
import { createAsciiScene } from '../lib/ascii-scene.js';
import { configuredModels } from '../lib/models.js';

const require = createRequire(import.meta.url);
let chromium; try { ({ chromium } = require('playwright')); } catch {}
const browserTest = chromium ? test : test.skip;
const widget = await readFile(new URL('../public/widget.html', import.meta.url), 'utf8');
const source = await readFile(new URL('../bookmarklet.js', import.meta.url), 'utf8');
const galaxyReference = 'data:image/jpeg;base64,' + (await readFile(new URL('../public/assets/wallpapers/m51.jpg', import.meta.url))).toString('base64');
const ORIGIN = 'https://pagebot.example.test', KEY = 'pb_appearance_v1';
const comparisonModels = [
  { key: 'openrouter', label: 'Muse Spark 1.3', tier: 'Budget', price: { input: 0.1, cachedInput: 0.002, output: 0.2, sampleUsd: 0.0014 } },
  { key: 'openai', label: 'GPT-6 Luna', tier: 'Light', automationScore: 12, price: { input: 0.1, cachedInput: 0.01, output: 0.5, sampleUsd: 0.002 } },
  { key: 'terra_light', label: 'GPT-6.1 Terra Light', tier: 'Smart', automationScore: 56.2, price: { input: 1, cachedInput: 0.05, output: 5, sampleUsd: 0.02 }, sampleLimit: '5–20%' },
  { key: 'terra_medium', label: 'GPT-6.1 Terra Medium', tier: 'Smarter', automationScore: 57.8, price: { input: 1, cachedInput: 0.05, output: 5, sampleUsd: 0.02 }, sampleLimit: '5–20%' },
  { key: 'sol_medium', label: 'GPT-6.1 Sol Medium', tier: 'Smartest', automationScore: 62.6, price: { input: 2, cachedInput: 0.1, output: 10, sampleUsd: 0.04 }, modelQuota: { pct: 25 } },
];
let browser;
before(async () => { if (chromium) browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || '/usr/bin/chromium', headless: true, args: ['--no-sandbox'] }); });
after(async () => { await browser?.close(); });

async function fixture(t, { width = 420, theme = 'winter', store = {}, reduced = false, dpr = 1, bookmark = 18, terra = false, compare = false, solLocked = false } = {}) {
  const context = await browser.newContext({ viewport: { width: Math.max(1000, width + 80), height: 900 }, deviceScaleFactor: dpr, reducedMotion: reduced ? 'reduce' : 'no-preference' });
  context.setDefaultTimeout(6000);
  const state = { errors: [], acts: [], requests: [], solLocked, prefs: { theme, model: terra || compare ? 'terra_light' : 'haiku', web: false, actions: true } };
  const models = compare ? comparisonModels : terra ? Object.entries(configuredModels()).filter(([key]) => key.startsWith('terra_')).map(([key, m]) => ({ key, label: m.label })) : [{ key: 'haiku', label: 'Haiku' }];
  t.after(async () => { await context.close(); assert.deepEqual(state.errors, []); });
  await context.addInitScript(items => {
    if (location.hostname === 'pagebot.example.test' && !localStorage.getItem('test-seeded')) {
      localStorage.setItem('pb_token', 'test-session'); localStorage.setItem('test-seeded', '1');
      for (const [key, value] of Object.entries(items)) localStorage.setItem(key, value);
    }
    const real = window.fetch;
    window.fetch = (url, options) => {
      if (String(url) !== '/api/chat') return real(url, options);
      window.__chatBody=JSON.parse(options.body);
      const rejected = window.__chatRejection;
      if (rejected) {
        window.__chatRejection = null;
        return Promise.resolve(new Response(JSON.stringify(rejected.body), { status: rejected.status, headers: { 'Content-Type': 'application/json' } }));
      }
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
    if (url.pathname === '/api/boot') return json({ version: 23, authed: true, who: 'user', theme: state.prefs.theme, lockMinutes: 0, user: { id: 1, name: 'Reader', status: 'trusted', allowWeb: true, allowActions: true }, prefs: state.prefs, models: models.map(m => m.key === 'sol_medium' ? { ...m, locked: state.solLocked } : m), ...(compare && { quota: { pct: 15 } }), limits: { maxTokens: 2048, pageTokens: 5000, maxSearches: 3 } });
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
  await page.evaluate(({factory,theme,copies,reactive,ambient,quiet,reference}) => {
    window.__time = 1000; window.__queue = new Map(); let id = 0;
    window.requestAnimationFrame = cb => {const key=++id;__queue.set(key,cb);return key;};
    window.cancelAnimationFrame = key => __queue.delete(key);
    Object.defineProperty(performance,'now',{configurable:true,value:() => __time});
    window.__decoded = 0; const RealImage = Image;
    window.Image = function(...args) { const image=new RealImage(...args), decode=image.decode.bind(image);image.decode=async () => {await decode();__decoded++;};return image; };
    const image=document.createElement('canvas');image.width=120;image.height=180;
    const g=image.getContext('2d'), gradient=g.createLinearGradient(0,0,120,180);gradient.addColorStop(0,'#0d102b');gradient.addColorStop(.5,'#7f4fa6');gradient.addColorStop(1,'#bdd4e6');g.fillStyle=gradient;g.fillRect(0,0,120,180);g.fillStyle='#efe9ff';for(let i=0;i<24;i++)g.fillRect(i*19%120,i*31%180,2,2);
    const src=reference || image.toDataURL(), make=(0,eval)('(' + factory + ')');
    window.__prefs={theme,kind:theme,src,detail:'fine',reactive,power:55,ambient};window.__quiet=quiet;window.__paused=false;window.__scenes=[];window.__canvases=[];window.__draws=[];window.__glyphs=[];
    for(let i=0;i<copies;i++) {
      const c=document.createElement('canvas');c.style.cssText='display:block;width:420px;height:640px';document.body.append(c);__canvases.push(c);__draws.push([]);__glyphs.push([]);
      const ctx=c.getContext('2d'), stroke=ctx.strokeText.bind(ctx);ctx.strokeText=(text,x,y) => {__draws[i].push({text,x,y,alpha:ctx.globalAlpha});return stroke(text,x,y);};
      const fill=ctx.fillText.bind(ctx);ctx.fillText=(text,x,y) => {if(ctx.font.startsWith('10px '))__glyphs[i].push({text,x,y});return fill(text,x,y);};
      __scenes.push(make(document,{canvas:c,settings:() => __prefs,quiet:() => __quiet,paused:() => __paused}));
    }
    window.__tick = dt => {__time+=dt;__draws.forEach(a => a.length=0);__glyphs.forEach(a => a.length=0);const callbacks=[...__queue.values()];__queue.clear();callbacks.forEach(cb => cb(__time));};
    window.__hash = i => {const c=__canvases[i],pixels=c.getContext('2d').getImageData(0,0,c.width,c.height).data;let h=2166136261;for(let n=0;n<pixels.length;n++)h=Math.imul(h^pixels[n],16777619);return h>>>0;};
  },{factory:createAsciiScene.toString(),theme,copies,reactive,ambient,quiet,reference:theme === 'galaxy' ? galaxyReference : null});
  await page.waitForFunction(n => __decoded === n,copies,{polling:10});
  await page.evaluate(() => __tick(60));
  await page.waitForFunction(() => __canvases.every(c => c.dataset.ready === 'true'),null,{polling:10});
  return {page, tick:dt => page.evaluate(dt => __tick(dt),dt), hash:(i=0) => page.evaluate(i => __hash(i),i)};
}

for (const width of [300, 390, 720]) browserTest(`phone appearance fits ${width}px with large type and fully colors each theme`, async t => {
  const f = await fixture(t, { width, reduced: true }); await f.settings();
  const colors = [];
  for (const theme of ['winter', 'galaxy', 'portrait']) {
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


browserTest('ASCII detail and animation controls persist; reduced motion and overlays stop effects', async t => {
  const f = await fixture(t,{theme:'galaxy'}); await f.settings();
  assert.equal(await f.frame.locator('#galaxyCredit').isVisible(),true);
  assert.equal(await f.frame.locator('#galaxyCredit a').first().getAttribute('href'),'https://esahubble.org/images/heic0506a/');
  await f.frame.locator('#wallpaperPreset').selectOption('nebula');
  assert.equal(await f.frame.locator('#galaxyCredit').isVisible(),false);
  await f.frame.locator('#wallpaperPreset').selectOption('theme');
  await f.frame.locator('#artDetail').selectOption('ultra');
  await f.frame.locator('#artMotion').click();
  assert.equal(await f.frame.locator('#artPower').isDisabled(), true);
  const frame = await f.mount();
  await frame.waitForFunction(() => document.querySelector('#asciiWall').dataset.ready === 'true');
  const a = await f.saved(frame); assert.equal(a.detail,'ultra');assert.equal(a.ambient,false);
  const ultra = +(await frame.locator('#asciiWall').getAttribute('data-cols'));
  await frame.evaluate(() => document.dispatchEvent(new PointerEvent('pointermove',{clientX:100,clientY:160,bubbles:true})));
  await frame.waitForTimeout(80); assert.equal(await frame.locator('#asciiWall').getAttribute('data-reacting'),'false');
  await f.settings(frame); await frame.locator('#artDetail').selectOption('standard'); await frame.locator('#artMotion').click();
  await frame.locator('#shDone').click();
  await frame.waitForFunction(cols => +document.querySelector('#asciiWall').dataset.cols < cols, ultra);
  await frame.evaluate(() => document.dispatchEvent(new PointerEvent('pointermove',{clientX:100,clientY:160,bubbles:true})));
  await frame.locator('#asciiWall[data-motion=galaxy]').waitFor();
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

browserTest('the stationary Cat tracks real cursors in the app and host page, saves eye controls, and preserves minimizing', async t => {
  const f=await fixture(t,{theme:'portrait',bookmark:23,store:{[KEY]:JSON.stringify({blink:false})}});
  const portrait=f.frame.locator('#asciiPortrait');
  await f.frame.waitForFunction(()=>document.querySelector('#asciiPortrait').dataset.ready==='true');
  await f.page.waitForFunction(()=>__pb.eyeOn===true);
  await f.page.mouse.move(3,40);
  await f.frame.waitForFunction(()=>+document.querySelector('#asciiPortrait').dataset.gaze.split(',')[0]<-.9);
  const box=await f.page.locator('#__pagebot').boundingBox();
  await f.page.mouse.move(box.x+box.width-6,box.y+250);
  await f.frame.waitForFunction(()=>+document.querySelector('#asciiPortrait').dataset.gaze.split(',')[0]>.9);
  assert.equal(await portrait.getAttribute('data-body'),'stationary');
  assert.equal(await f.page.locator('#__pagebot_cat').count(),0,'the roaming companion is never created');
  await f.settings();await f.page.waitForFunction(()=>!__pb.eyeOn);
  assert.equal(await f.frame.locator('#portraitEyes').isVisible(),true);
  assert.equal(await f.frame.locator('#artReactive').isVisible(),false);
  await f.frame.locator('#portraitEyes').focus();await f.frame.locator('#portraitEyes').press('Space');
  await f.frame.locator('#portraitBlink').click();
  let saved=await f.saved();assert.equal(saved.eyes,false);assert.equal(saved.blink,true);
  await f.frame.locator('#portraitBlink').click();await f.frame.locator('#shDone').click();
  const frame=await f.mount();await frame.waitForFunction(()=>document.querySelector('#asciiPortrait').dataset.ready==='true');
  saved=await f.saved(frame);assert.equal(saved.eyes,false);assert.equal(saved.blink,false);
  await frame.waitForFunction(()=>document.querySelector('#asciiPortrait').dataset.gaze==='0.000,0.000');
  assert.equal(await f.page.evaluate(()=>__pb.eyeOn),false);
  await f.settings(frame);await frame.locator('#portraitEyes').click();await frame.locator('#portraitBlink').click();await frame.locator('#shDone').click();
  await f.page.waitForFunction(()=>__pb.eyeOn===true);
  await frame.locator('#minBtn').click();await frame.locator('#pet').waitFor({state:'visible'});
  await f.page.waitForFunction(()=>__pb.min===1&&!__pb.eyeOn);
  const at=await frame.locator('#asciiPortrait').getAttribute('data-frames');await frame.waitForTimeout(120);
  assert.equal(await frame.locator('#asciiPortrait').getAttribute('data-frames'),at);
  await frame.locator('#pet').click();await f.page.waitForFunction(()=>!__pb.min&&__pb.eyeOn===true);
  await f.settings(frame);await frame.locator('#appearanceReset').click();
  saved=await f.saved(frame);assert.equal(saved.eyes,true);assert.equal(saved.blink,true);
  assert.equal(await frame.locator('html').getAttribute('data-theme'),'winter');
});

browserTest('the Cat portrait stays visible in floating and full-page layouts without covering reading or input',async t=>{
  const f=await fixture(t,{width:720,theme:'portrait',bookmark:23,reduced:true});
  await f.frame.waitForFunction(()=>document.querySelector('#asciiPortrait').dataset.ready==='true');
  const floating=await f.frame.locator('#asciiPortrait').evaluate(c=>{const b=JSON.parse(c.dataset.bounds);return {bottom:b.y+b.size,w:c.clientWidth,cols:+c.dataset.cols,visible:!c.hidden};});
  assert.equal(floating.visible,true);assert.ok(floating.cols>90);assert.ok(floating.bottom<500);
  await f.page.setViewportSize({width:1440,height:1000});await f.frame.locator('#expandBtn').click();
  await f.page.waitForFunction(()=>__pb.expanded===1&&document.querySelector('#__pagebot').clientWidth===innerWidth);
  await f.frame.waitForFunction(()=>document.querySelector('#asciiPortrait').clientWidth<innerWidth*.6);
  const wide=await f.frame.evaluate(()=>{const c=document.querySelector('#asciiPortrait'),r=c.getBoundingClientRect(),q=document.querySelector('.box').getBoundingClientRect(),b=JSON.parse(c.dataset.bounds);return {art:r.right,input:q.left,pixels:c.width*c.height,body:b,overflow:document.documentElement.scrollWidth-innerWidth};});
  assert.ok(wide.art<wide.input,JSON.stringify(wide));assert.ok(wide.pixels<=2000000);assert.ok(wide.overflow<=1);
  assert.equal(await f.frame.locator('#asciiPortrait').getAttribute('data-animating'),'false');
  if(process.env.PAGEBOT_CAPTURE_PREVIEWS==='1')await f.page.screenshot({path:new URL('../docs/previews/cat-full-page.png',import.meta.url).pathname});
});

browserTest('older bookmarks receive ASCII locally without the previous raster cat or an unavailable full-page control', async t => {
  const f = await fixture(t,{theme:'cat',bookmark:17}); await f.frame.locator('#q').click();
  assert.equal(await f.frame.locator('html').getAttribute('data-theme'),'winter');
  assert.equal(await f.frame.locator('#catCompanion').count(),0);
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
    const c=__canvases[0], g=c.getContext('2d'), p=g.getImageData(174,153,72,60).data;
    let x=0,y=0,n=0;for(let i=0;i<p.length;i+=4)if(p[i]>248 && p[i+1]>240 && p[i+2]>210 && p[i+3]>155){const at=i/4;x+=at%72;y+=Math.floor(at/72);n++;}
    return {nucleus:{x:x/n+174,y:y/n+153,pixels:n},stars:__glyphs[0].filter(s=>s.text==='+'),kind:c.dataset.galaxy,count:+c.dataset.orbits};
  });
  const before=await snapshot();assert.equal(before.kind,'disc');assert.ok(before.count>=32 && before.count<=96);assert.ok(before.nucleus.pixels>20,JSON.stringify(before.nucleus));assert.ok(before.stars.length>=3);
  for(let i=0;i<50;i++)await f.tick(60);
  const after=await snapshot();assert.equal(after.stars.length,before.stars.length);
  assert.ok(Math.hypot(after.stars[0].x-before.stars[0].x,after.stars[0].y-before.stars[0].y)>20,'the arm cluster travels visibly around the nucleus');
  assert.ok(Math.hypot(after.nucleus.x-before.nucleus.x,after.nucleus.y-before.nucleus.y)<4,'the bright nucleus stays in place');
  await f.page.evaluate(() => {__prefs.ambient=false;__scenes[0].refresh();__tick(60);});
  const frozen=await f.hash();for(let i=0;i<5;i++)await f.tick(60);
  assert.equal(await f.hash(),frozen);assert.equal(await f.page.evaluate(() => __queue.size),0);
});

browserTest('Galaxy keeps visible rotating arcs without four evenly spaced arms',async t=>{
  const f=await motionFixture(t,'galaxy');
  const inspect=()=>f.page.evaluate(()=>{
    const c=__canvases[0],p=c.getContext('2d').getImageData(0,0,c.width,c.height).data;
    const radius=Math.min(c.width*.455,c.height*.55*.60),cx=c.width/2,cy=c.height*.55*.52,co=Math.cos(.32),si=Math.sin(.32);
    const rings=[.47,.55,.64].map(inner=>({inner,sum:0,c2:0,s2:0,c4:0,s4:0,bins:Array(36).fill(0)}));
    for(let y=0;y<c.height;y++)for(let x=0;x<c.width;x++){
      const dx=x-cx,dy=y-cy,u=(dx*co+dy*si)/radius,v=(-dx*si+dy*co)/(radius*.74),r=Math.hypot(u,v);
      const ring=rings.find(b=>r>=b.inner&&r<b.inner+.065);if(!ring)continue;
      const i=(y*c.width+x)*4,light=(p[i]+p[i+1]+p[i+2])*p[i+3]/255,angle=Math.atan2(v,u);
      ring.sum+=light;ring.c2+=light*Math.cos(angle*2);ring.s2+=light*Math.sin(angle*2);
      ring.c4+=light*Math.cos(angle*4);ring.s4+=light*Math.sin(angle*4);
      ring.bins[Math.min(35,Math.floor((angle+Math.PI)/(Math.PI*2)*36))]+=light;
    }
    return {rings:rings.map(({c2,s2,c4,s4,sum,bins})=>({two:Math.hypot(c2,s2)/sum,four:Math.hypot(c4,s4)/sum,coverage:bins.filter(n=>n>sum/36*.3).length})),cols:+c.dataset.cols,inside:__glyphs[0].every(s=>s.x>=6&&s.y>=6&&s.x<c.width-6&&s.y<c.height-6)};
  });
  for(let phase=0;phase<3;phase++) {
    const result=await inspect();
    assert.ok(result.cols>=190,JSON.stringify(result));
    for(const ring of result.rings) {
      // Narrow, high-contrast paired arms can have a fourth harmonic. A fourfold pattern lacks the stronger twofold signal.
      assert.ok(ring.four < .18 || ring.two > ring.four * 1.25, JSON.stringify(result));
      assert.ok(ring.coverage >= 20, JSON.stringify(result));
    }
    assert.equal(result.inside,true);
    if(phase<2)for(let frame=0;frame<45;frame++)await f.tick(60);
  }
});

browserTest('retired Cat preferences cannot revive its theme or companion, while the minimized Cat pet remains usable',async t=>{
  const f=await fixture(t,{theme:'cat',store:{pb_theme:'cat',pb_companion:'cat',[KEY]:JSON.stringify({wallpaper:'cat',catVisible:true,catSize:1.2,font:'serif'})}});
  assert.equal(await f.frame.locator('html').getAttribute('data-theme'),'winter');
  assert.equal(await f.frame.locator('#catCompanion').count(),0);assert.equal(await f.page.locator('#__pagebot_cat').count(),0);
  await f.settings();assert.equal(await f.frame.locator('.sw[data-t=cat],#catThemeSec,#wallpaperPreset option[value=cat]').count(),0);
  assert.equal(await f.frame.locator('#fontChoice').inputValue(),'serif');await f.frame.locator('#fontChoice').selectOption('humanist');
  const saved=await f.saved();assert.equal(saved.wallpaper,'theme');for(const key of ['catVisible','catFollow','catReact','catSize'])assert.equal(key in saved,false);
  assert.deepEqual(await f.frame.locator('#companionSeg button').allInnerTexts(),['Red panda','Cat','Fox','Frog']);
  await f.frame.locator('#shDone').click();await f.frame.locator('#minBtn').click();await f.frame.locator('#pet').waitFor({state:'visible'});
  assert.equal(await f.frame.evaluate(()=>localStorage.getItem('pb_companion')),'cat');await f.frame.locator('#pet').click();await f.frame.locator('#q').waitFor({state:'visible'});
});

browserTest('Terra Light and Medium replace Claude in the picker, persist and send the selected preset',async t=>{
  const f=await fixture(t,{terra:true});await f.frame.locator('#modelBtn').click();
  assert.deepEqual(await f.frame.locator('#modelMenu .mt').evaluateAll(nodes=>nodes.map(e=>e.childNodes[0].textContent)),['Light','Medium']);
  await f.frame.getByRole('menuitemradio',{name:/Medium/}).click();assert.equal(f.state.prefs.model,'terra_medium');
  const frame=await f.mount();assert.equal(await frame.locator('#modelName').innerText(),'Medium');
  await frame.locator('#q').fill('Use the selected preset');await frame.locator('#sendBtn').click();await frame.waitForFunction(()=>!!window.__push);
  assert.equal(await frame.evaluate(()=>__chatBody.model),'terra_medium');
});

browserTest('the model comparison ranks scored choices and fits a 300px-wide panel', async t => {
  const f = await fixture(t, { compare: true, width: 300, reduced: true });
  await f.frame.waitForFunction(() => innerWidth === 300);
  await f.frame.locator('#modelBtn').click();
  const menu = f.frame.locator('#modelMenu');
  const rows = menu.getByRole('menuitemradio');
  assert.equal(await rows.count(), 5);
  for (const [index, expected] of [
    [/Smartest/, /GPT-6\.1 Sol Medium/, /62\.6%/, /\$2\.00 in/, /\$0\.10 cached/, /\$10\.00 out/, /\$0\.04 example/, /25% of Sol’s daily limit used/],
    [/Smarter/, /GPT-6\.1 Terra Medium/, /57\.8%/, /\$1\.00 in/, /\$0\.05 cached/, /\$5\.00 out/, /\$0\.02 example/, /5–20% of daily limit/],
    [/Smart/, /GPT-6\.1 Terra Light/, /56\.2%/, /\$0\.02 example/, /5–20% of daily limit/],
    [/Light/, /GPT-6 Luna/, /12%/, /\$0\.002 example/],
    [/Budget/, /Muse Spark 1\.3/, /Unranked/, /Page actions unavailable/, /\$0\.0014 example/],
  ].entries()) {
    const text = await rows.nth(index).innerText();
    for (const pattern of expected) assert.match(text, pattern);
  }
  assert.equal(await rows.nth(2).getAttribute('aria-checked'), 'true');
  assert.equal(await rows.nth(0).getAttribute('aria-checked'), 'false');
  assert.match(await menu.getByRole('menuitem', { name: 'AutomationBench-AA' }).getAttribute('href'), /^https:\/\/artificialanalysis\.ai\//);
  assert.match(await menu.innerText(), /Prices are per million tokens.*10k uncached input and 2k output tokens without tools/);
  const geometry = await menu.evaluate(el => {
    const box = el.getBoundingClientRect();
    return { left: box.left, right: box.right, viewport: innerWidth, overflow: el.scrollWidth - el.clientWidth };
  });
  assert.ok(geometry.left >= -1 && geometry.right <= geometry.viewport + 1 && geometry.overflow <= 1, JSON.stringify(geometry));

  await Promise.all([
    f.page.waitForResponse(response => new URL(response.url()).pathname === '/api/prefs' && response.ok()),
    rows.nth(1).click(),
  ]);
  assert.equal(f.state.prefs.model, 'terra_medium');
  const frame = await f.mount();
  await frame.locator('#modelBtn').click();
  const selected = frame.locator('#modelMenu [aria-checked=true]');
  assert.match(await selected.innerText(), /Smarter[\s\S]*GPT-6\.1 Terra Medium/);
  await frame.locator('#modelBtn').click();
  await frame.locator('#q').fill('Use the selected model');
  await frame.locator('#sendBtn').click();
  await frame.waitForFunction(() => typeof window.__push === 'function');
  assert.equal(await frame.evaluate(() => window.__chatBody.model), 'terra_medium');
});

browserTest('Sol access and its own limit leave other models available', async t => {
  const f = await fixture(t, { compare: true, solLocked: true, reduced: true });
  await f.frame.locator('#modelBtn').click();
  const locked = f.frame.getByRole('menuitemradio', { name: /GPT-6\.1 Sol Medium/ });
  assert.equal(await locked.isDisabled(), true);
  assert.match(await locked.innerText(), /Ask the owner/);

  f.state.solLocked = false;
  const frame = await f.mount();
  const pick = () => frame.locator('#modelBtn').click();
  const sol = frame.getByRole('menuitemradio', { name: /GPT-6\.1 Sol Medium/ });
  const send = frame.getByRole('button', { name: 'Send', exact: true });
  await pick();
  assert.equal(await sol.isEnabled(), true);
  await Promise.all([
    f.page.waitForResponse(response => new URL(response.url()).pathname === '/api/prefs' && response.ok()),
    sol.click(),
  ]);
  await frame.locator('#q').fill('Use Sol while it’s available');
  await send.click();
  await frame.waitForFunction(() => window.__chatBody?.model === 'sol_medium' && typeof window.__push === 'function');
  await frame.evaluate(() => {
    window.__push({ t: 'd', v: 'A Sol answer.' });
    window.__push({ t: 'done', model: 'GPT-6.1 Sol Medium', modelQuota: { pct: 80 }, quota: { pct: 20 }, usage: { pct: 5 }, conversationId: 10 });
    window.__end();
  });
  await frame.locator('.meta').filter({ hasText: '80% of Sol’s daily limit used' }).waitFor();
  await pick();
  assert.match(await sol.innerText(), /80% of Sol’s daily limit used/);
  await pick();

  const draft = 'Carry this question to another model';
  await frame.evaluate(() => {
    window.__chatRejection = { status: 429, body: { error: 'Sol’s daily limit is used up. Choose another model.', modelQuota: { pct: 100 } } };
  });
  await frame.locator('#q').fill(draft);
  await send.click();
  await frame.locator('.note').filter({ hasText: 'Sol’s daily limit is used up' }).waitFor();
  assert.equal(await frame.locator('#q').inputValue(), draft);
  assert.equal(await frame.locator('#limitCard').isHidden(), true);
  assert.match(await frame.locator('#quotaText').textContent(), /^20% of today’s limit used$/);
  await pick();
  assert.match(await sol.innerText(), /Sol’s daily limit used up/);
  await Promise.all([
    f.page.waitForResponse(response => new URL(response.url()).pathname === '/api/prefs' && response.ok()),
    frame.getByRole('menuitemradio', { name: /GPT-6 Luna/ }).click(),
  ]);
  await send.click();
  await frame.waitForFunction(text => window.__chatBody?.model === 'openai' && window.__chatBody.message === text, draft);
  await frame.evaluate(() => {
    window.__push({ t: 'd', v: 'Luna answered the preserved question.' });
    window.__push({ t: 'done', model: 'GPT-6 Luna', conversationId: 10 });
    window.__end();
  });
  await frame.getByText('Luna answered the preserved question.', { exact: true }).waitFor();
  await pick();
  assert.match(await sol.innerText(), /Sol’s daily limit used up/);

  // A model-specific reply explicitly clears the meter when the owner removes the cap.
  await Promise.all([
    f.page.waitForResponse(response => new URL(response.url()).pathname === '/api/prefs' && response.ok()),
    sol.click(),
  ]);
  await frame.locator('#q').fill('Try Sol after the owner clears the limit');
  await send.click();
  await frame.waitForFunction(() => window.__chatBody?.model === 'sol_medium' && typeof window.__push === 'function');
  await frame.evaluate(() => {
    window.__push({ t: 'd', v: 'Sol answered without a separate limit.' });
    window.__push({ t: 'done', model: 'GPT-6.1 Sol Medium', modelQuota: null, conversationId: 10 });
    window.__end();
  });
  await frame.getByText('Sol answered without a separate limit.', { exact: true }).waitFor();
  await pick();
  assert.doesNotMatch(await sol.innerText(), /Sol’s daily limit/);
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
