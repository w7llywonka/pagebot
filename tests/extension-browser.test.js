import { fulfillAsset } from './helpers/assets.mjs';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { after, before, test } from 'node:test';
import { createHash } from 'node:crypto';
import { createPageTools } from '../lib/extension-package.js';

// This managed Chromium forbids loading unpacked extensions by administrator policy. These tests
// run the actual packaged panel bridge and remote widget with a local broker fixture, plus the
// exact packaged DOM helpers in a real browser. Native chrome.* calls are covered by runtime tests;
// this suite does not claim to exercise the browser toolbar, side-panel API, or activeTab granting.
const require = createRequire(import.meta.url);
let chromium;
try { ({ chromium } = require('playwright')); } catch {}
const browserTest = chromium ? test : test.skip;
const root = new URL('../', import.meta.url);
const widget = await readFile(new URL('public/widget.html', root), 'utf8');
const tools = createPageTools(await readFile(new URL('bookmarklet.js', root), 'utf8'));
const files = Object.fromEntries(await Promise.all(['panel.html', 'panel.js', 'panel.css'].map(async name => [name, await readFile(new URL('extension/' + name, root), 'utf8')])));
const scripts = [...widget.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(m => `'sha256-${createHash('sha256').update(m[1]).digest('base64')}'`).join(' ');
const paragraph = 'A real article paragraph. ' + 'The complete argument is useful context. '.repeat(20) + 'ARTICLE_CONCLUSION';
const host = `<!doctype html><html><head><title>Reading fixture</title><style>body{margin:0;padding:20px;background:#e8f0e3;font:16px sans-serif}input{display:block;margin:12px 0}</style></head><body>
<h1>Reading fixture</h1><p id="article">${paragraph}</p><label for="email">Email</label><input id="email" value="before@example.test"><label for="password">Password</label><input id="password" type="password" value="private-password"><input id="file" type="file"><button id="continue">Continue</button></body></html>`;
const boot = {
  authed: true, who: 'user', version: 18, theme: 'winter', lockMinutes: 0, actionStepLimit: 120,
  user: { id: 1, name: 'Reader', status: 'trusted', allowWeb: true, allowActions: true, passcode: false },
  prefs: { theme: 'winter', model: 'haiku', web: false, actions: true, actionsAuto: false },
  limits: { maxTokens: 2048, pageTokens: 5000, maxSearches: 3 }, models: [{ key: 'haiku', label: 'Haiku' }],
};
let browser, server, origin;
before(async () => {
  server = createServer((req, res) => {
    const url = new URL(req.url, 'http://localhost');
    if (url.pathname === '/host') {
      res.setHeader('Content-Security-Policy', "default-src 'none'; script-src 'none'; style-src 'unsafe-inline'; frame-src 'none'; form-action 'none'");
      res.setHeader('Content-Type', 'text/html'); return res.end(host);
    }
    if (url.pathname === '/widget') {
      res.setHeader('Content-Security-Policy', `default-src 'self'; script-src ${scripts}; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; media-src 'self' blob:; connect-src 'self'; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors * chrome-extension:`);
      res.setHeader('Content-Type', 'text/html'); return res.end(widget);
    }
    if (url.pathname === '/config.js') { res.setHeader('Content-Type', 'text/javascript'); return res.end('globalThis.PAGEBOT_CONFIG=' + JSON.stringify({ origin, version: 18 }) + ';'); }
    const filename = url.pathname.slice(1);
    if (files[filename]) { res.setHeader('Content-Type', filename.endsWith('.js') ? 'text/javascript' : filename.endsWith('.css') ? 'text/css' : 'text/html'); return res.end(files[filename]); }
    res.statusCode = 404; res.end();
  }).listen(0, '127.0.0.1');
  await once(server, 'listening'); origin = `http://127.0.0.1:${server.address().port}`;
  if (chromium) browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || '/usr/bin/chromium', headless: true, args: ['--no-sandbox'] });
});
after(async () => { await browser?.close(); await new Promise(resolve => server.close(resolve)); });

async function fixture(t, { theme = 'winter', reduced = true } = {}) {
  const context = await browser.newContext({ viewport: { width: 1000, height: 900 }, reducedMotion: reduced ? 'reduce' : 'no-preference' });
  context.setDefaultTimeout(6000);
  const state = { calls: [], acts: [], requests: [], errors: [], connected: true, prefs: { ...boot.prefs, theme } };
  t.after(async () => { await context.close(); assert.deepEqual(state.errors, []); });
  const page = await context.newPage(); await page.goto(origin + '/host'); await page.evaluate(tools);
  await context.exposeBinding('__pagebotBroker', async (_source, message) => {
    state.calls.push(message);
    if (JSON.stringify(message.payload || {}).length > 60000) return {error: 'That page request is too large.'};
    if (!state.connected) return { error: 'The active tab changed. Return to the connected tab.' };
    const data = message.payload || {};
    if (message.type === 'status') return { tab: { id: 7, url: origin + '/host', title: 'Reading fixture' } };
    if (message.type === 'selection') return { selection: 'Selected from the context menu' };
    if (message.type === 'capture') return { dataUrl: 'data:image/jpeg;base64,' + (await page.screenshot({ type: 'jpeg', quality: 85 })).toString('base64') };
    return page.evaluate(({ type, data }) => {
      const helper = globalThis.__pagebotExtensionTools;
      if (type === 'page') return { page: { url: location.href, title: document.title, text: data.max <= 1 ? '' : helper.text().slice(0, data.max || 20000) }, selection: '' };
      if (type === 'tool') return helper.tool(data.name, data.input || {});
      if (type === 'act') return helper.act(data);
      if (type === 'find') return { found: !!helper.find(data.text) };
      throw new Error('Unexpected broker operation: ' + type);
    }, { type: message.type, data });
  });
  await context.addInitScript(() => {
    if (location.pathname === '/panel.html') globalThis.chrome = { runtime: { sendMessage: message => globalThis.__pagebotBroker(message) } };
    if (location.pathname !== '/widget') return;
    localStorage.setItem('pb_token', 'test-session');
    const fetchReal = window.fetch;
    window.fetch = (input, options) => {
      if (String(input) !== '/api/chat') return fetchReal(input, options);
      window.__chatBody = JSON.parse(options.body);
      window.__chatStarted = performance.now();
      const encoder = new TextEncoder();
      return Promise.resolve(new Response(new ReadableStream({ start(controller) {
        window.__push = event => controller.enqueue(encoder.encode(JSON.stringify(event) + '\n'));
        window.__end = () => controller.close();
        options.signal.addEventListener('abort', () => controller.error(options.signal.reason), { once: true });
      } }), { headers: { 'Content-Type': 'application/x-ndjson' } }));
    };
    window.__displayPickerCalls = 0;
    if (navigator.mediaDevices) navigator.mediaDevices.getDisplayMedia = async () => { window.__displayPickerCalls++; throw new Error('The extension must use its native capture bridge.'); };
  });
  await context.route('**/assets/**', fulfillAsset);
  await context.route('**/api/**', async route => {
    const request = route.request(), path = new URL(request.url()).pathname;
    state.requests.push({ path, body: request.postDataJSON() });
    const json = value => route.fulfill({ contentType: 'application/json', body: JSON.stringify(value) });
    if (path === '/api/boot') return json({ ...boot, theme, prefs: state.prefs });
    if (path === '/api/prefs') { Object.assign(state.prefs, request.postDataJSON()); return json({ prefs: state.prefs, limits: boot.limits }); }
    if (path === '/api/chat/act') { state.acts.push(request.postDataJSON()); return json({ ok: true }); }
    if (path === '/api/site-memory') return json({ memories: [], maxSites: 100, maxInstructions: 4000 });
    if (path === '/api/commands') return json({ commands: [] });
    if (path === '/api/chats') return json({ chats: [], next: null });
    if (path === '/api/ping' || path === '/api/logout') return json({ ok: true });
    state.errors.push('Unexpected request ' + path); return json({ error: path });
  });
  const panel = await context.newPage(); panel.on('pageerror', e => state.errors.push('panel: ' + e.message));
  await panel.goto(origin + '/panel.html?tab=7');
  await panel.locator('#context').filter({ hasText: '127.0.0.1' }).waitFor();
  const frame = panel.frames().find(frame => frame.url().includes('/widget'));
  assert.ok(frame, 'the actual packaged panel embeds the widget');
  frame.on('pageerror', e => state.errors.push('widget: ' + e.message));
  await frame.locator('#boot').waitFor({ state: 'detached' }); await frame.locator('#q').waitFor({ state: 'visible' });
  const push = event => frame.evaluate(value => window.__push(value), event);
  const waitForAct = async id => {
    const deadline = Date.now() + 6000;
    while (!state.acts.some(item => item.id === id)) {
      if (Date.now() > deadline) assert.fail('The widget did not return page action ' + id);
      await new Promise(resolve => setTimeout(resolve, 15));
    }
    return state.acts.find(item => item.id === id);
  };
  return { context, page, panel, frame, state, push, waitForAct };
}

browserTest('the packaged panel uses the stationary Cat palette and eye controls without starting the roaming companion',async t=>{
  const f=await fixture(t,{theme:'portrait',reduced:false});
  await f.frame.waitForFunction(()=>document.querySelector('#asciiPortrait').dataset.ready==='true');
  await f.panel.waitForFunction(()=>document.documentElement.dataset.theme==='portrait');
  assert.equal(await f.panel.evaluate(()=>getComputedStyle(document.documentElement).getPropertyValue('--accent').trim()),'#870b31');
  await f.panel.mouse.move(3,3);
  await f.frame.waitForFunction(()=>+document.querySelector('#asciiPortrait').dataset.gaze.split(',')[0]<0);
  const frameBox=await f.panel.locator('#chat').boundingBox();await f.panel.mouse.move(frameBox.x+frameBox.width-10,frameBox.y+200);
  await f.frame.waitForFunction(()=>+document.querySelector('#asciiPortrait').dataset.gaze.split(',')[0]>0);
  assert.equal(await f.frame.locator('#asciiPortrait').getAttribute('data-body'),'stationary');
  assert.equal(await f.page.locator('#__pagebot_cat').count(),0);
  await f.frame.locator('#setBtn').click();await f.frame.locator('#tab-appearance').click();
  await f.frame.locator('#portraitEyes').click();await f.frame.locator('#portraitBlink').click();
  assert.equal(await f.frame.evaluate(()=>JSON.parse(localStorage.getItem('pb_appearance_v1')).eyes),false);
  await f.frame.locator('#shDone').click();
  await f.frame.waitForFunction(()=>document.querySelector('#asciiPortrait').dataset.gaze==='0.000,0.000');
});

browserTest('packaged page tools preserve long text and protected fields in a strict-CSP real document', async t => {
  const context = await browser.newContext({ viewport: { width: 1000, height: 900 } }); t.after(() => context.close());
  const page = await context.newPage(); await page.goto(origin + '/host');
  // DevTools evaluates the packaged helper; this validates DOM behavior, not extension installation permission.
  await page.evaluate(tools);
  const result = await page.evaluate(() => ({ text: __pagebotExtensionTools.text(), tree: __pagebotExtensionTools.tool('read_page', {}) }));
  assert.match(result.text, /ARTICLE_CONCLUSION/); assert.doesNotMatch(result.text, /private-password/);
  assert.doesNotMatch(result.tree.text, /private-password/);
  const email = /textbox "Email" \[(ref_\d+)\]/.exec(result.tree.text)[1];
  const password = /textbox "Password" \[(ref_\d+)\]/.exec(result.tree.text)[1];
  const fill = await page.evaluate(ref => __pagebotExtensionTools.act({ name: 'fill', input: { ref: +ref.slice(4), text: 'reader@example.test' } }), email);
  assert.equal(fill.value, 'reader@example.test');
  const denied = await page.evaluate(ref => __pagebotExtensionTools.act({ name: 'fill', input: { ref: +ref.slice(4), text: 'changed' } }), password);
  assert.equal(denied.no, 'password'); assert.equal(await page.locator('#password').inputValue(), 'private-password');
});

browserTest('packaged visual clicks review the hit control and refuse stale, changed, or protected targets', async t => {
  const context = await browser.newContext({ viewport: { width: 1000, height: 900 } });
  t.after(() => context.close());
  const page = await context.newPage();
  await page.goto(origin + '/host');
  await page.evaluate(tools);
  const observed = await page.evaluate(() => {
    document.body.insertAdjacentHTML('beforeend', `
      <button id="menu" type="button" aria-haspopup="listbox" aria-label="Choose a color">
        <svg width="24" height="20"><rect id="menu-icon" width="24" height="20"></rect></svg>
      </button>
      <div role="listbox" id="options" hidden><div role="option" id="purple" tabindex="0">Purple</div></div>
      <canvas id="drawing" aria-label="Drawing" width="160" height="70"></canvas>
      <a id="dest" href="https://other.example.test/path">Next page</a>
      <a id="shadow-dest" href="https://other.example.test/shadow"><span id="shadow-link-host"></span></a>
      <label for="file" style="display:block"><span id="file-label" role="button">Choose a file</span></label>
      <iframe id="foreign" sandbox srcdoc="<button>Inside a restricted frame</button>" title="Restricted content" style="display:block;height:40px"></iframe>`);
    const helper = globalThis.__pagebotExtensionTools;
    const byId = id => document.getElementById(id);
    const menu = byId('menu'), options = byId('options'), purple = byId('purple'), drawing = byId('drawing'), link = byId('dest');
    const clicks = [];
    menu.addEventListener('click', e => { clicks.push(e.target.id); options.hidden = false; });
    purple.addEventListener('click', () => { purple.setAttribute('aria-selected', 'true'); });
    drawing.addEventListener('click', e => { clicks.push([e.clientX, e.clientY]); });
    link.addEventListener('click', e => { e.preventDefault(); clicks.push('navigation'); });
    const shadow = byId('shadow-link-host').attachShadow({ mode: 'open' });
    shadow.innerHTML = '<span role="button">Shadow control</span>';
    const target = node => {
      const rect = node.getBoundingClientRect();
      return { point: { x: Math.ceil(rect.left) + 4, y: Math.ceil(rect.top) + 4 }, view: helper.tool('view', { visual: true }) };
    };
    const act = (input, extra) => helper.act({ name: 'click', input, ...extra });

    const button = target(byId('menu-icon')), review = act(button, { dry: 1 });
    const missing = act(button);
    const opened = act({ ...button, review: review.review });
    const choice = target(purple), reviewedChoice = act(choice, { dry: 1 });
    act({ ...choice, review: reviewedChoice.review });

    const picture = target(drawing), reviewedPicture = act(picture, { dry: 1 });
    act({ ...picture, review: reviewedPicture.review });
    const mismatchedPoint = act({ ...picture, point: { ...picture.point, x: picture.point.x + 1 }, review: reviewedPicture.review });
    const outdated = act({ ...picture, view: { ...picture.view, sx: picture.view.sx + 1 } }, { dry: 1 });
    const expired = act({ ...picture, review: reviewedPicture.review, expiresAt: Date.now() - 1 });
    const protectedLabel = act(target(byId('file-label')), { dry: 1 });
    const restrictedFrame = act(target(byId('foreign')), { dry: 1 });

    const navigation = target(link), reviewedNavigation = act(navigation, { dry: 1 });
    const needsApproval = act({ ...navigation, review: reviewedNavigation.review });
    link.textContent = 'Changed destination';
    const changed = act({ ...navigation, review: reviewedNavigation.review }, { sure: reviewedNavigation.nav });
    const shadowLink = target(shadow.firstElementChild), reviewedShadow = act(shadowLink, { dry: 1 });
    const shadowNeedsApproval = act({ ...shadowLink, review: reviewedShadow.review });
    return { review, missing, opened, reviewedChoice, selected: purple.getAttribute('aria-selected'), clicks, picture: picture.point,
      mismatchedPoint, outdated, expired, protectedLabel, restrictedFrame, needsApproval, shadowNeedsApproval, changed };
  });
  assert.equal(observed.review.label, 'Choose a color');
  assert.ok(Number.isSafeInteger(observed.review.ref));
  assert.deepEqual(observed.missing, { no: 'changed' });
  assert.equal(observed.opened.ref, observed.review.ref);
  assert.equal(observed.reviewedChoice.role, 'option');
  assert.equal(observed.reviewedChoice.label, 'Purple');
  assert.equal(observed.selected, 'true');
  assert.deepEqual(observed.clicks, ['menu-icon', [observed.picture.x, observed.picture.y]]);
  assert.deepEqual(observed.mismatchedPoint, { no: 'changed' });
  assert.deepEqual(observed.outdated, { no: 'stale' });
  assert.deepEqual(observed.expired, { no: 'expired' });
  assert.deepEqual(observed.protectedLabel, { no: 'file' });
  assert.deepEqual(observed.restrictedFrame, { no: 'point' });
  assert.deepEqual(observed.needsApproval, { no: 'nav', nav: 'https://other.example.test/path' });
  assert.deepEqual(observed.shadowNeedsApproval, { no: 'nav', nav: 'https://other.example.test/shadow' });
  assert.deepEqual(observed.changed, { no: 'changed' });
});

browserTest('packaged panel and extension widget use page context and screenshot bridge without a screen picker', async t => {
  const f = await fixture(t, { theme: 'clear' });
  assert.equal(await f.frame.locator('#minBtn').isVisible(), false);
  assert.equal(await f.frame.locator('#dockBtn').isVisible(), false);
  assert.equal(await f.frame.evaluate(() => document.documentElement.dataset.theme), 'winter', 'browser side panels use an opaque theme');
  await f.frame.locator('#q').fill('Explain this page.'); await f.frame.locator('#sendBtn').click();
  await f.frame.waitForFunction(() => !!window.__push);
  assert.match(await f.frame.evaluate(() => window.__chatBody.page.text), /ARTICLE_CONCLUSION/);
  await f.push({ t: 'd', v: 'I can read the page.' }); await f.push({ t: 'done', conversationId: 7, model: 'haiku', usage: { in: 20, out: 8 }, stop: 'end_turn' });
  await f.frame.locator('.msg.bot .meta').waitFor();
  await f.frame.locator('#addBtn').click(); await f.frame.locator('#shotBtn').click();
  await f.frame.locator('#att img').waitFor({ state: 'visible' });
  assert.equal(await f.frame.evaluate(() => window.__displayPickerCalls), 0);
  assert.ok(f.state.calls.some(call => call.type === 'capture'));
  const data = await f.frame.locator('#att img').getAttribute('src'); assert.match(data, /^data:image\/jpeg;base64,/);
  await f.panel.evaluate(() => window.postMessage({ type: 'extensionCapture', id: 9876 }, '*'));
  await f.frame.evaluate(() => new Promise(resolve => requestAnimationFrame(resolve)));
  assert.equal(f.state.calls.filter(call => call.type === 'capture').length, 1, 'messages from the panel itself cannot impersonate the iframe');
  f.state.connected = false;
  await f.frame.locator('#addBtn').click(); await f.frame.locator('#shotBtn').click();
  await f.panel.locator('#notice').filter({ hasText: 'active tab changed' }).waitFor();
  assert.match(await f.panel.locator('#notice').innerText(), /active tab changed/);
});

browserTest('retired Cat preferences fall back to Winter in the packaged extension without a roaming cat', async t => {
  const f = await fixture(t, {theme:'cat'});
  assert.equal(await f.frame.locator('html').getAttribute('data-theme'),'winter');
  assert.equal(await f.panel.locator('html').getAttribute('data-theme'),'winter');
  assert.equal(await f.frame.locator('#catCompanion').count(),0);
  assert.equal(await f.page.locator('#__pagebot_cat').count(),0);
  assert.ok(!f.state.calls.some(c=>c.payload?.name==='cat' && c.payload.input?.on));
});

browserTest('extension widget keeps field approvals and protected-field refusal before page edits', async t => {
  const f = await fixture(t);
  await f.frame.locator('#q').fill('Help with this form.'); await f.frame.locator('#sendBtn').click(); await f.frame.waitForFunction(() => !!window.__push);
  await f.push({ t: 'act', id: 'read', name: 'read_page', input: {}, ask: false, wait: 20000 });
  const tree = (await f.waitForAct('read')).result.text;
  const email = /textbox "Email" \[(ref_\d+)\]/.exec(tree)[1], password = /textbox "Password" \[(ref_\d+)\]/.exec(tree)[1];
  await f.push({ t: 'act', id: 'fill', name: 'form_input', input: { target: { ref: email }, value: 'approved@example.test' }, ask: true, wait: 20000 });
  await f.frame.locator('.acard').waitFor();
  assert.equal(await f.page.locator('#email').inputValue(), 'before@example.test');
  await f.frame.getByRole('button', { name: 'Allow', exact: true }).click();
  await f.waitForAct('fill');
  assert.equal(await f.page.locator('#email').inputValue(), 'approved@example.test');
  await f.push({ t: 'act', id: 'private', name: 'form_input', input: { target: { ref: password }, value: 'do not write' }, ask: true, wait: 20000 });
  const refused = await f.waitForAct('private');
  assert.match(refused.result.error, /password|protected/i);
  assert.equal(await f.page.locator('#password').inputValue(), 'private-password');
  assert.equal(await f.frame.locator('.acard').count(), 0);
  await f.push({ t: 'd', v: 'Updated only the approved field.' }); await f.push({ t: 'done', conversationId: 7, model: 'haiku', usage: { in: 20, out: 8 }, stop: 'end_turn' });
});

browserTest('successive page actions preserve approvals and Stop cancels a pending edit', async t => {
  const f = await fixture(t);
  assert.equal(await f.frame.locator('#actLimitText').textContent(), 'Up to 120 steps per question.');
  await f.page.locator('#continue').evaluate(button => {
    button.addEventListener('click', () => { button.textContent = 'Continued'; });
  });
  await f.frame.locator('#q').fill('Fill the email and press Continue.');
  await f.frame.locator('#sendBtn').click();
  await f.frame.waitForFunction(() => typeof window.__push === 'function');
  await f.push({ t: 'id', conversationId: 7 });
  await f.push({ t: 'act', id: 'read', name: 'read_page', input: {}, ask: false, wait: 20000 });
  const tree = (await f.waitForAct('read')).result.text;
  const email = { type: 'ref', ref: /textbox "Email" \[(ref_\d+)\]/.exec(tree)[1] };
  const button = { type: 'ref', ref: /button "Continue" \[(ref_\d+)\]/.exec(tree)[1] };
  const card = f.frame.locator('.acard');
  const allow = f.frame.getByRole('button', { name: 'Allow', exact: true });
  await f.push({ t: 'act', id: 'fill', name: 'form_input', input: { target: email, value: 'saved@example.test' }, ask: true, wait: 20000 });
  await card.filter({ hasText: 'saved@example.test' }).waitFor();
  assert.equal(await f.page.locator('#email').inputValue(), 'before@example.test');
  await allow.click();
  assert.equal((await f.waitForAct('fill')).result.value, 'saved@example.test');
  await f.push({ t: 'act', id: 'click', name: 'left_click', input: { target: button }, ask: true, wait: 20000 });
  await card.filter({ hasText: 'Click' }).waitFor();
  assert.equal(await f.page.locator('#continue').innerText(), 'Continue');
  await allow.click();
  await f.waitForAct('click');
  await f.push({ t: 'act', id: 'verify', name: 'read_page', input: { ref: button.ref }, ask: false, wait: 20000 });
  assert.match((await f.waitForAct('verify')).result.text, /Continued/);

  await f.push({ t: 'act', id: 'pending', name: 'form_input', input: { target: email, value: 'unsaved@example.test' }, ask: true, wait: 20000 });
  await card.filter({ hasText: 'unsaved@example.test' }).waitFor();
  // Stop ignores clicks for the first 400 ms to protect against a double-click on Send.
  await f.frame.waitForFunction(() => performance.now() - window.__chatStarted > 400);
  await f.frame.getByRole('button', { name: 'Stop', exact: true }).click();
  await f.frame.locator('.msg.bot .stp', { hasText: 'Stopped' }).waitFor();
  assert.equal(await card.count(), 0);
  assert.equal(await f.page.locator('#email').inputValue(), 'saved@example.test');
  assert.deepEqual(f.state.acts.map(act => act.id), ['read', 'fill', 'click', 'verify']);
});

browserTest('lost page access preserves the question and never silently sends a page-based request without context', async t => {
  const f = await fixture(t); f.state.connected = false;
  await f.frame.locator('#q').fill('Help me understand this page.'); await f.frame.locator('#sendBtn').click();
  await f.frame.locator('.note').filter({hasText: 'Turn off Page'}).waitFor();
  assert.equal(await f.frame.locator('#q').inputValue(), 'Help me understand this page.');
  assert.equal(f.state.requests.filter(r => r.path === '/api/chat').length, 0);
  await f.frame.locator('#pagePill').click();
  await f.frame.locator('#q').fill('Help me think through an idea.'); await f.frame.locator('#sendBtn').click();
  await f.frame.waitForFunction(() => !!window.__push);
  assert.equal(await f.frame.evaluate(() => window.__chatBody.page), null);
  await f.push({ t: 'd', v: 'What idea would you like to explore?' });
  await f.push({ t: 'done', conversationId: 8, model: 'haiku', usage: { in: 20, out: 8 }, stop: 'end_turn' });
});
