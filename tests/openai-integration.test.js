import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { createServer } from 'node:http';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { randomBytes, createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import pg from 'pg';

// Real Pagebot servers and PostgreSQL, with OPENAI_API_KEY as the default model credential.
// The subprocess intercepts every provider request; no AI credits or real secrets are used.
const database = process.env.PAGEBOT_TEST_DATABASE_URL;
const schema = `pagebot_test_${randomBytes(8).toString('hex')}`;
const ADMIN = 'openai-test-admin-token-0123456789';
let db, adminDb, mock, origin, extendedOrigin, owner, user, userId, script;
const calls = [], apps = [];
const usage = { input_tokens: 100, input_tokens_details: { cached_tokens: 40 }, output_tokens: 15 };
const tool = (name, input) => ({ type: 'function_call', id: 'fc_' + calls.length, call_id: 'call_' + calls.length, name, arguments: JSON.stringify(input), status: 'completed' });
const text = value => ({ type: 'message', id: 'msg_' + calls.length, role: 'assistant', status: 'completed', content: [{ type: 'output_text', text: value, annotations: [] }] });
async function api(route, { token = owner, method = 'GET', body, admin = false, base = origin } = {}) {
  const r = await fetch(base + route, { method, headers: { ...(token && { Authorization: `Bearer ${token}` }), ...(admin && { 'x-admin-token': ADMIN }), ...(body && { 'Content-Type': 'application/json' }) }, ...(body && { body: JSON.stringify(body) }) });
  const raw = await r.text();
  return { status: r.status, data: r.headers.get('content-type')?.includes('ndjson') ? raw.trim().split('\n').filter(Boolean).map(JSON.parse) : JSON.parse(raw || '{}') };
}
async function chat(body, { token = owner, onAct, base = origin, signal } = {}) {
  const r = await fetch(base + '/api/chat', { method: 'POST', signal, headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ message: 'Help with this page.', ...body }) });
  if (!r.headers.get('content-type')?.includes('ndjson')) return { status: r.status, error: await r.json() };
  const events = [], decoder = new TextDecoder(); let buffer = '';
  try {
    for await (const chunk of r.body) {
      buffer += decoder.decode(chunk, { stream: true });
      for (let at; (at = buffer.indexOf('\n')) >= 0;) {
        const line = buffer.slice(0, at); buffer = buffer.slice(at + 1);
        if (!line) continue;
        const e = JSON.parse(line); events.push(e);
        if (e.t === 'act' && onAct) await onAct(e);
      }
    }
  } catch (error) {
    if (!signal?.aborted || error.name !== 'AbortError') throw error;
  }
  return { status: r.status, events, done: events.find(e => e.t === 'done'), error: events.find(e => e.t === 'err') };
}
async function session(id = null) {
  const token = randomBytes(24).toString('hex');
  await db.query('INSERT INTO sessions(token_hash,user_id) VALUES($1,$2)', [createHash('sha256').update(token).digest('hex'), id]);
  return token;
}

async function startApp(databaseUrl, actionMode, overrides = {}) {
  const portServer = createServer().listen(0, '127.0.0.1'); await once(portServer, 'listening');
  const port = portServer.address().port; await new Promise(r => portServer.close(r));
  const base = `http://127.0.0.1:${port}`;
  const app = spawn(process.execPath, ['--import', './tests/helpers/local-model.mjs', 'server.js'], {
    cwd: fileURLToPath(new URL('../', import.meta.url)), stdio: ['ignore', 'pipe', 'pipe'],
    env: { ...process.env, DATABASE_URL: databaseUrl, PGSSL: 'false', PORT: String(port), INITIAL_PASSWORD: '', ADMIN_TOKEN: ADMIN,
      ANTHROPIC_API_KEY: '', OPENROUTER_API_KEY: '', OPENAI_API_KEY: 'local-fixture-only', OPENAI_MODEL: '', OPENAI_TERRA_MODEL: '', EFFORT: 'low',
      PAGEBOT_MOCK_MODEL_ORIGIN: `http://127.0.0.1:${mock.address().port}`, PAGEBOT_PAGE_ACTION_MODE: actionMode,
      SYSTEM_PROMPT: 'Test helper.', TIMEZONE: 'UTC', ...overrides },
  });
  apps.push(app);
  let logs = '';
  app.stdout.on('data', c => { logs += c; }); app.stderr.on('data', c => { logs += c; });
  for (let i = 0; i < 100; i++) {
    if (app.exitCode != null) throw new Error(logs);
    try { if ((await fetch(base + '/health')).ok) return base; } catch {}
    await new Promise(r => setTimeout(r, 100));
  }
  assert.fail(logs);
}

before(async () => {
  if (!database) return;
  adminDb = new pg.Pool({ connectionString: database }); await adminDb.query(`CREATE SCHEMA ${schema}`);
  const url = new URL(database); url.searchParams.set('options', `-csearch_path=${schema}`);
  db = new pg.Pool({ connectionString: url.href });
  mock = createServer(async (req, res) => {
    const chunks = []; for await (const chunk of req) chunks.push(chunk);
    const raw = Buffer.concat(chunks), body = JSON.parse(raw);
    calls.push({ body, bytes: raw.length, url: req.url, auth: req.headers.authorization });
    const spec = script?.(body) || {};
    if (spec.status) { res.writeHead(spec.status, { 'Content-Type': 'application/json' }); return res.end(JSON.stringify({ error: { message: 'Fixture error' } })); }
    res.writeHead(200, { 'Content-Type': 'text/event-stream' });
    if (req.url === '/router') {
      res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: 'A regular Muse answer.' }, finish_reason: 'stop' }], usage: { prompt_tokens: 65, completion_tokens: 11, cost: 0.0003 } })}\n\n`);
      return res.end('data: [DONE]\n\n');
    }
    const output = spec.output || [text('A Luna answer.')];
    const send = e => res.write(`event: ${e.type}\ndata: ${JSON.stringify(e)}\n\n`);
    send({ type: 'response.created', response: { id: 'resp_' + calls.length, model: body.model, status: 'in_progress', output: [] } });
    for (const [index, item] of output.entries()) {
      send({ type: 'response.output_item.added', output_index: index, item: item.type === 'message' ? { ...item, content: [] } : item });
      if (item.type === 'message') for (const [i, part] of item.content.entries()) {
        send({ type: 'response.content_part.added', output_index: index, content_index: i, part: { ...part, text: '' } });
        const sendText = delta => send({ type: 'response.output_text.delta', output_index: index, content_index: i, delta });
        if (spec.pauseAfterText) {
          const { length, until } = spec.pauseAfterText;
          sendText(part.text.slice(0, length));
          await until;
          sendText(part.text.slice(length));
        } else sendText(part.text);
      }
      send({ type: 'response.output_item.done', output_index: index, item });
    }
    if (spec.untilCompletion) await spec.untilCompletion;
    if (!spec.cut) send({ type: 'response.completed', response: { id: 'resp_' + calls.length, model: body.model, status: 'completed', output, usage:spec.usage || usage } });
    res.end();
  }).listen(0, '127.0.0.1'); await once(mock, 'listening');
  origin = await startApp(url.href, 'legacy');
  extendedOrigin = await startApp(url.href);
  userId = Number((await db.query("INSERT INTO users(username,password_hash,status,allow_sonnet) VALUES('luna-user','x','trusted',false) RETURNING id")).rows[0].id);
  owner = await session(); user = await session(userId);
});
after(async () => {
  await Promise.all(apps.filter(app => app.exitCode == null).map(async app => { app.kill(); await once(app, 'exit'); }));
  if (mock) await new Promise(r => mock.close(r));
  await db?.end(); if (adminDb) { await adminDb.query(`DROP SCHEMA IF EXISTS ${schema} CASCADE`); await adminDb.end(); }
});

test('OpenAI end-to-end integration', { skip: !database && 'Set PAGEBOT_TEST_DATABASE_URL to run PostgreSQL integration tests.' }, async t => {
  t.afterEach(() => { script = null; });
  await t.test('Terra presets replace Claude preferences without exposing the key', async () => {
    const boot = (await api('/api/boot')).data;
    assert.deepEqual(boot.models.filter(model => model.key !== 'sol_medium').map(({ key, label }) => ({ key, label })), [
      { key: 'terra_light', label: 'GPT-6.1 Terra Light' },
      { key: 'terra_medium', label: 'GPT-6.1 Terra Medium' },
      { key: 'openai', label: 'GPT-6 Luna' },
    ]);
    assert.equal(boot.prefs.model, 'terra_light');
    assert.ok(!JSON.stringify(boot).includes('local-fixture-only'));
    await api('/api/prefs', { method: 'POST', body: { model: 'openai' } });
    assert.equal((await api('/api/boot')).data.prefs.model, 'openai');
    await db.query("UPDATE settings SET value=$1 WHERE key='prefs'", [JSON.stringify({ model: 'haiku' })]);
    assert.equal((await api('/api/boot')).data.prefs.model, 'terra_light');
    assert.equal((await api('/api/boot', { token: user })).data.prefs.model, 'terra_light');
    assert.equal((await chat({ model: 'haiku' })).done.model, 'GPT-6.1 Terra Light');
    assert.deepEqual(calls.at(-1).body.reasoning,{effort:'low'});
    assert.equal(calls.at(-1).url, '/openai');
    assert.equal(calls.at(-1).auth, 'Bearer local-fixture-only');
  });
  await t.test('model picker metadata shows public rates and only a bucket for the member’s sample share', async () => {
    const { data: boot } = await api('/api/boot');
    const otherModels = boot.models.filter(model => model.key !== 'sol_medium');
    const terraPrice = { input: 1, cachedInput: 0.05, output: 5, sampleUsd: 0.02 };
    assert.deepEqual(otherModels, [
      { key: 'terra_light', label: 'GPT-6.1 Terra Light', tier: 'Smart', automationScore: 56.2, price: terraPrice },
      { key: 'terra_medium', label: 'GPT-6.1 Terra Medium', tier: 'Smarter', automationScore: 57.8, price: terraPrice },
      { key: 'openai', label: 'GPT-6 Luna', tier: 'Light', automationScore: 12, price: { input: 0.10, cachedInput: 0.01, output: 0.50, sampleUsd: 0.002 } },
    ]);
    const { rows: [sampleUser] } = await db.query(`INSERT INTO users(username,password_hash,status,limit_kind,limit_value,allow_sonnet)
      VALUES('sample-user','x','trusted','usd',0.08,false) RETURNING id`);
    const token = await session(Number(sampleUser.id));
    const { data: member } = await api('/api/boot', { token });
    assert.deepEqual(member.quota, { pct: 0 });
    assert.ok(!('limitValue' in member.user) && !('limitKind' in member.user));
    assert.deepEqual(member.models.filter(model => model.key !== 'sol_medium'), [
      { ...otherModels[0], locked: false, sampleLimit: '20–50%' },
      { ...otherModels[1], locked: true, sampleLimit: '20–50%' },
      { ...otherModels[2], locked: false, sampleLimit: '1–5%' },
    ]);
  });
  await t.test('picker reports exact Muse pricing and leaves custom Terra overrides unranked', async () => {
    const base = await startApp(db.options.connectionString, undefined, {
      OPENROUTER_API_KEY: 'local-router-fixture-only', OPENROUTER_MODEL: '', OPENAI_TERRA_MODEL: 'gpt-6.1-terra-fixture', EFFORT: 'high',
    });
    const { data: boot } = await api('/api/boot', { base });
    assert.deepEqual(boot.models.filter(model => model.key.startsWith('terra_')), [
      { key: 'terra_light', label: 'GPT-6.1 Terra Light' }, { key: 'terra_medium', label: 'GPT-6.1 Terra Medium' },
    ]);
    assert.equal(boot.models.find(model => model.key === 'openai').automationScore, 47.8);
    assert.deepEqual(boot.models.find(model => model.key === 'openrouter'), {
      key: 'openrouter', label: 'Muse Spark 1.3', tier: 'Budget', pageActions: true, price: { input: 0.10, cachedInput: 0.002, output: 0.20, sampleUsd: 0.0014 },
    });
    assert.ok(!JSON.stringify(boot).includes('local-router-fixture-only'));
  });
  await t.test('Muse uses high reasoning for Responses page actions and regular Chat Completions', async () => {
    const base = await startApp(db.options.connectionString, undefined, {
      OPENAI_API_KEY: '', OPENROUTER_API_KEY: 'local-router-fixture-only', OPENROUTER_MODEL: '', EFFORT: 'max',
    });
    const model = 'meta/muse-spark-1.3-contributor';
    const start = calls.length, costs = [0.0042, 0.0051, 0, 0.0074];
    const target = { type: 'ref', ref: 'ref_9' };
    const initialImage = 'data:image/png;base64,aQ==', capturedImage = 'data:image/png;base64,bQ==';
    const reasoning = { type: 'reasoning', id: 'rs_muse', summary: [], encrypted_content: 'fixture-opaque' };
    const search = { type: 'web_search_call', id: 'ws_muse', status: 'completed', action: { type: 'search', query: 'Sample form' } };
    script = () => {
      const step = calls.length - start - 1;
      const output = [
        () => [reasoning, search, tool('find', { query: 'Sample label' })],
        () => [tool('form_input', { target, value: 'Updated sample' })],
        () => [tool('screenshot', {})],
        () => [text('Updated and checked the sample.')],
      ][step]?.();
      return { output, usage: { ...usage, cost: costs[step] } };
    };
    const result = await chat({ model: 'openrouter', actions: true, web: true, image: initialImage }, {
      base,
      onAct: async event => {
        const page = event.name === 'screenshot' ? { image: capturedImage, w: 10, h: 12 }
          : event.name === 'form_input' ? { role: 'textbox', label: 'Sample label', value: event.input.value }
          : { text: 'Sample label [ref_9]' };
        const posted = await api('/api/chat/act', { base, method: 'POST', body: { id: event.id, result: page } });
        assert.equal(posted.status, 200);
      },
    });
    assert.equal(result.done?.model, 'Muse Spark 1.3', JSON.stringify(result));
    assert.deepEqual(result.events.filter(e => e.t === 'act').map(e => [e.name, e.ask]), [
      ['find', false], ['form_input', true], ['screenshot', false],
    ]);
    assert.equal(result.done.searches, 1);
    assert.equal(result.done.usage.in, 400);
    assert.equal(result.done.usage.out, 60);
    assert.ok(Math.abs(result.done.usage.usd - 0.0167) < 1e-9);
    const requests = calls.slice(start);
    assert.equal(requests.length, 4);
    assert.ok(requests.every(r => r.url === '/router-responses' && r.auth === 'Bearer local-router-fixture-only' &&
      r.body.model === model && r.body.reasoning.effort === 'high'));
    assert.ok(requests[0].body.tools.some(t => t.name === 'browser_batch'));
    assert.ok(requests[0].body.input.some(item => item.content?.some(part => part.image_url === initialImage)));
    assert.equal(requests[1].body.max_tool_calls, requests[0].body.max_tool_calls - 1);
    assert.deepEqual(requests[1].body.input.find(item => item.type === 'reasoning'), reasoning);
    assert.match(requests[1].body.input.at(-1).output[0].text, /ref_9/);
    assert.match(requests[2].body.input.at(-1).output[0].text, /Updated sample/);
    assert.deepEqual(requests[3].body.input.at(-1).output[1], { type: 'input_image', image_url: capturedImage });
    for (const r of requests.slice(1)) {
      const output = r.body.input.at(-1), call = r.body.input.at(-2);
      assert.equal(output.type, 'function_call_output');
      assert.equal(output.call_id, call.call_id);
    }
    const { rows: [saved] } = await db.query(`SELECT cost_usd, steps FROM messages WHERE conversation_id=$1 AND role='assistant'`,
      [result.done.conversationId]);
    assert.equal(Number(saved.cost_usd), 0.0167);
    assert.deepEqual(JSON.parse(saved.steps).map(step => step.tool), ['find', 'form_input', 'screenshot']);

    script = null;
    const regular = await chat({ model: 'openrouter', image: initialImage }, { base });
    assert.equal(regular.done?.model, 'Muse Spark 1.3');
    assert.equal(regular.done.usage.usd, 0.0003);
    assert.equal(calls.at(-1).url, '/router');
    assert.equal(calls.at(-1).body.reasoning.effort, 'high');
    assert.equal(calls.at(-1).body.messages.at(-1).content[0].image_url.url, initialImage);
  });
  await t.test('Luna and custom OpenRouter IDs use the configured global reasoning effort', async () => {
    const model = 'meta/custom-router-fixture';
    const base = await startApp(db.options.connectionString, undefined, {
      OPENROUTER_API_KEY: 'local-router-fixture-only', OPENROUTER_MODEL: model, EFFORT: 'medium',
    });
    const regular = await chat({ model: 'openrouter' }, { base });
    assert.ok(regular.done, JSON.stringify(regular));
    const request = calls.at(-1);
    assert.equal(request.url, '/router');
    assert.equal(request.body.model, model);
    assert.equal(request.body.reasoning.effort, 'medium');
    const luna = await chat({ model: 'openai' }, { base });
    assert.equal(luna.done?.model, 'GPT-6 Luna', JSON.stringify(luna));
    assert.equal(calls.at(-1).body.reasoning.effort, 'medium');
  });
  await t.test('Sol requires a grant and its daily caps apply independently of other models', async () => {
    const { rows: [member] } = await db.query("INSERT INTO users(username,password_hash,status) VALUES('sol-user','x','trusted') RETURNING id");
    const token = await session(Number(member.id));
    const base = extendedOrigin;
    const model = 'sol_medium';
    const pickerRow = async () => (await api('/api/boot', { base, token })).data.models.find(entry => entry.key === model);
    const configure = async body => {
      const response = await api(`/api/admin/users/${member.id}`, { base, admin: true, method: 'POST', body });
      assert.equal(response.status, 200, JSON.stringify(response.data));
    };
    let start = calls.length;
    const locked = await pickerRow();
    assert.equal(locked.locked, true);
    assert.equal(locked.tier, 'Smartest');
    assert.equal(locked.automationScore, 62.6);
    assert.deepEqual(locked.price, { input: 2, cachedInput: 0.10, output: 10, sampleUsd: 0.04 });
    assert.equal((await chat({ model }, { base, token })).status, 403);
    assert.equal(calls.length, start);

    await configure({ allowSol: true, solLimitKind: 'tokens', solLimitValue: 10_000, limitKind: 'tokens', limitValue: 30_000 });
    const unlocked = await pickerRow();
    assert.equal(unlocked.locked, false);
    assert.deepEqual(unlocked.modelQuota, { pct: 0 });
    script = () => ({ usage: { input_tokens: 10_000, output_tokens: 10 } });
    assert.equal((await chat({ model: 'terra_light' }, { base, token })).done?.model, 'GPT-6.1 Terra Light');
    start = calls.length;
    script = () => calls.length === start + 1 ? {
      output: [tool('find', { query: 'Sample labels' })],
      usage: { input_tokens: 3_000, input_tokens_details: { cached_tokens: 1_000 }, output_tokens: 100 },
    } : {
      output: [text('Found them.')],
      usage: { input_tokens: 6_800, input_tokens_details: { cached_tokens: 1_500 }, output_tokens: 100 },
    };
    const ran = await chat({ model, actions: true }, {
      base, token,
      onAct: async e => assert.equal((await api('/api/chat/act', { base, token, method: 'POST', body: {
        id: e.id, result: { text: 'Sample labels [ref_1]' },
      } })).status, 200),
    });
    assert.equal(ran.done?.model, unlocked.label, JSON.stringify(ran));
    assert.deepEqual(ran.done.modelQuota, { pct: 100 });
    assert.deepEqual(calls.slice(start).map(({ body }) => [body.model, body.reasoning.effort]), [
      ['gpt-6.1-sol', 'medium'], ['gpt-6.1-sol', 'medium'],
    ]);
    const { rows: [saved] } = await db.query(`SELECT model, input_tokens, output_tokens, cost_usd FROM messages
      WHERE conversation_id=$1 AND role='assistant'`, [ran.done.conversationId]);
    assert.deepEqual(saved, { model: 'gpt-6.1-sol', input_tokens: 9_800, output_tokens: 200, cost_usd: '0.016850' });
    const accounts = (await api('/api/admin/users', { base, admin: true })).data.users;
    const account = accounts.find(account => account.id === Number(member.id));
    assert.equal(account.allowSol, true);
    assert.equal(account.solLimitKind, 'tokens');
    assert.equal(account.solLimitValue, 10_000);
    assert.deepEqual(account.solToday, { tokens: 10_000, usd: 0.01685 });

    script = null;
    start = calls.length;
    const tokenCap = await chat({ model }, { base, token });
    assert.equal(tokenCap.status, 429);
    assert.deepEqual(tokenCap.error.modelQuota, { pct: 100 });
    assert.deepEqual((await pickerRow()).modelQuota, { pct: 100 });
    assert.equal(calls.length, start);
    await configure({ solLimitKind: 'usd', solLimitValue: 0.01 });
    const dollarCap = await chat({ model }, { base, token });
    assert.equal(dollarCap.status, 429);
    assert.deepEqual(dollarCap.error.modelQuota, { pct: 100 });
    assert.equal(calls.length, start);
    assert.equal((await chat({ model: 'terra_light' }, { base, token })).done?.model, 'GPT-6.1 Terra Light');

    await configure({ solLimitKind: 'tokens', solLimitValue: 20_000, limitKind: 'none' });
    start = calls.length;
    script = () => ({
      output: [tool('form_input', { target: { type: 'ref', ref: 'ref_1' }, value: 'Changed label' })],
      usage: { input_tokens: 7_000, output_tokens: 100 },
    });
    const limitedAction = await chat({ model, actions: true }, {
      base, token,
      onAct: e => api('/api/chat/act', { base, token, method: 'POST', body: { id: e.id, denied: true } }),
    });
    assert.ok(limitedAction.done, JSON.stringify(limitedAction));
    assert.ok(limitedAction.events.every(event => event.t !== 'act'));
    assert.equal(calls.length, start + 1);

    script = null;
    await configure({ solLimitKind: 'none' });
    assert.equal((await chat({ model }, { base, token })).done?.modelQuota, null);
    await configure({ allowSol: false });
    assert.equal((await pickerRow()).locked, true);
    assert.equal((await chat({ model }, { base, token })).status, 403);

    await configure({ allowSol: true, limitKind: 'tokens', limitValue: 10_000 });
    start = calls.length;
    assert.equal((await chat({ model }, { base, token })).status, 429);
    assert.equal((await chat({ model: 'terra_light' }, { base, token })).status, 429);
    assert.equal(calls.length, start);
  });
  await t.test('Terra Medium sends medium effort and respects the migrated account permission',async()=>{
    await api('/api/prefs',{method:'POST',body:{model:'terra_medium'}});
    assert.equal((await api('/api/boot')).data.prefs.model,'terra_medium');
    assert.equal((await chat({model:'terra_medium'})).done.model,'GPT-6.1 Terra Medium');
    assert.equal(calls.at(-1).body.model,'gpt-6.1-terra');assert.equal(calls.at(-1).body.reasoning.effort,'medium');
    const boot=(await api('/api/boot',{token:user})).data;
    assert.equal(boot.models.find(m=>m.key==='terra_medium').locked,true);
    assert.equal((await chat({model:'terra_medium'},{token:user})).done.model,'GPT-6.1 Terra Light');
    assert.equal(calls.at(-1).body.reasoning.effort,'low');
    await api('/api/prefs',{method:'POST',body:{model:'terra_light'}});
  });
  await t.test('Terra cached tokens and long-context costs use the published rates',async()=>{
    for(const model of ['terra_light','terra_medium']){
      const r=await chat({model});assert.ok(r.done);assert.equal(r.done.fallback,false);
      const row=(await db.query("SELECT cost_usd FROM messages WHERE conversation_id=$1 AND role='assistant'",[r.done.conversationId])).rows[0];assert.equal(Number(row.cost_usd),.000137);
    }
    script=()=>({usage:{input_tokens:300000,input_tokens_details:{cached_tokens:50000},output_tokens:100}});
    const r=await chat({model:'terra_medium'});
    const row=(await db.query("SELECT cost_usd FROM messages WHERE conversation_id=$1 AND role='assistant'",[r.done.conversationId])).rows[0];assert.equal(Number(row.cost_usd),.50575);
  });
  await t.test('page text, selected text, annotated screenshot, site memory and history reach OpenAI', async () => {
    await api('/api/site-memory', { method: 'PUT', body: { site: 'example.com', instructions: 'Use short explanations.' } });
    const first = await chat({ page: { url: 'https://example.com/page', title: 'A page', text: 'Important page content.' }, selection: 'A highlighted passage.',
      image: 'data:image/png;base64,aGVsbG8=', annotated: true, model: 'openai' });
    assert.equal(first.done.model, 'GPT-6 Luna');
    const body = calls.at(-1).body;
    assert.match(body.instructions, /Use short explanations/);
    assert.match(JSON.stringify(body.input), /Important page content/);
    assert.match(JSON.stringify(body.input), /highlighted_text/);
    assert.match(JSON.stringify(body.input), /annotated_screenshot/);
    assert.ok(body.input.at(-1).content.some(b => b.type === 'input_image'));
    await chat({ conversationId: first.done.conversationId, message: 'Tell me more.' });
    assert.match(JSON.stringify(calls.at(-1).body.input), /Important page content/);
    assert.match(JSON.stringify(calls.at(-1).body.input), /no longer available/);
    assert.ok(!JSON.stringify(calls.at(-1).body.input).includes('aGVsbG8='));
    assert.ok((await api(`/api/chats/${first.done.conversationId}`)).data.messages.some(m => m.model === 'GPT-6 Luna'));
  });
  await t.test('PDF upload and follow-ups work without an Anthropic credential', async () => {
    const upload = await fetch(origin + '/api/pdf?name=notes.pdf', { method: 'POST', headers: { Authorization: `Bearer ${owner}`, 'Content-Type': 'application/pdf' },
      body: '%PDF-1.4\n1 0 obj <</Type /Page>> endobj\n%%EOF' });
    assert.equal(upload.status, 200); const pdf = await upload.json();
    const first = await chat({ pdf: pdf.id, model: 'openai' });
    assert.ok(first.done, JSON.stringify(first));
    assert.ok(calls.at(-1).body.input.at(-1).content.some(b => b.type === 'input_file' && b.filename === 'notes.pdf'));
    await chat({ conversationId: first.done.conversationId, message: 'More about the PDF.' });
    assert.ok(calls.at(-1).body.input.some(m => Array.isArray(m.content) && m.content.some(b => b.type === 'input_file')));
  });
  await t.test('web search uses OpenAI tools and keeps sources and search usage in the answer', async () => {
    const answer = text('See [the source](https://example.com/source).');
    answer.content[0].annotations = [{ type: 'url_citation', url: 'https://example.com/source', title: 'The source', start_index: 4, end_index: 42 }];
    script = () => ({ output: [{ type: 'web_search_call', id: 'ws_1', status: 'completed', action: { type: 'search', query: 'Current information' } }, answer] });
    const result = await chat({ model: 'openai', web: true });
    assert.equal(result.done.searches, 1);
    assert.deepEqual(result.done.sources, [{ url: 'https://example.com/source', title: 'The source' }]);
    assert.equal(calls.at(-1).body.tools[0].type, 'web_search');
    assert.equal(calls.at(-1).body.max_tool_calls, 3);
  });
  await t.test('a goal needs a question and regular chat still answers once', async () => {
    const reserved = await api('/api/commands', { method: 'PUT', body: { name: '/goal', prompt: 'Sample shortcut' } });
    assert.equal(reserved.status, 400);
    assert.match(reserved.data.error, /built-in command/i);
    const start = calls.length;
    const missing = await chat({ goal: true, message: ' \n ', page: { title: 'Sample table', text: 'Label and total' } });
    assert.equal(missing.status, 400);
    assert.equal(calls.length, start);

    script = () => ({ output: [text('The table has a label and a total.')] });
    const regular = await chat({ message: 'What is in this table?' });
    assert.ok(regular.done, JSON.stringify(regular));
    assert.equal(regular.done.goalStatus, undefined);
    assert.equal(calls.length, start + 1);
    assert.ok((calls.at(-1).body.tools || []).every(entry => !['report_goal', 'verify_goal'].includes(entry.name)));
  });
  await t.test('a goal continues after a plain reply and needs an independent completion check', async () => {
    const start = calls.length, question = 'Read the sample table and verify the total on its last row.';
    const unverified = 'There is a total somewhere in the table.';
    const feedback = 'Read the last row before calling the goal complete.';
    const verified = 'The last row shows Total 8.';
    const turns = [
      () => text('I can look at the table.'),
      () => tool('report_goal', { status: 'complete', summary: 'Reviewed the table.', evidence: unverified }),
      () => tool('verify_goal', { complete: false, feedback }),
      () => tool('find', { query: 'Total' }),
      () => tool('report_goal', { status: 'complete', summary: 'Verified that the total is 8.', evidence: verified }),
      () => tool('verify_goal', { complete: true, feedback: 'The last row was checked.' }),
    ];
    script = () => {
      const turn = turns[calls.length - start - 1];
      return turn ? { output: [turn()] } : { status: 422 };
    };
    const result = await chat({ message: question, goal: true, actions: true }, {
      base: extendedOrigin,
      onAct: async e => {
        assert.equal(e.name, 'find');
        const posted = await api('/api/chat/act', { base: extendedOrigin, method: 'POST', body: {
          id: e.id, result: { text: verified },
        } });
        assert.equal(posted.status, 200);
      },
    });
    assert.ok(result.done, JSON.stringify(result));
    assert.equal(result.done.goalStatus, 'complete');
    assert.deepEqual(result.events.filter(e => e.t === 'act').map(e => e.name), ['find']);
    assert.equal(result.events.filter(e => e.t === 'done').length, 1);
    assert.equal(result.done.usage.in, 600);
    assert.equal(result.done.usage.out, 90);
    assert.equal(Math.round(result.done.usage.usd * 1e6), 822);

    const requests = calls.slice(start);
    assert.equal(requests.length, turns.length);
    for (const i of [0, 1, 3, 4]) {
      assert.ok(requests[i].body.tools.some(entry => entry.name === 'report_goal'));
      assert.ok(requests[i].body.tools.every(entry => entry.name !== 'verify_goal'));
    }
    for (const [i, evidence] of [[2, unverified], [5, verified]]) {
      assert.deepEqual(requests[i].body.tools.map(entry => entry.name), ['verify_goal']);
      assert.ok(JSON.stringify(requests[i].body).includes(question));
      assert.ok(JSON.stringify(requests[i].body).includes(evidence));
    }
    assert.ok(JSON.stringify(requests[3].body).includes(feedback));
    assert.ok(JSON.stringify(requests[4].body.input).includes(verified));
    const { status, data } = await api(`/api/chats/${result.done.conversationId}`, { base: extendedOrigin });
    assert.equal(status, 200);
    assert.equal(data.messages.find(message => message.role === 'user').goal, true);
    assert.equal(data.messages.find(message => message.role === 'assistant').goalStatus, 'complete');
  });
  await t.test('a blocked goal explains what it needs and can continue in the same conversation', async () => {
    const start = calls.length, blocker = 'Please supply the missing total.', message = 'Check the total and report it.';
    script = () => ({ output: [tool('report_goal', { status: 'blocked', summary: blocker, evidence: 'The total field is blank.' })] });
    const result = await chat({ goal: true, message }, { base: extendedOrigin });
    assert.ok(result.done, JSON.stringify(result));
    assert.equal(result.done.goalStatus, 'incomplete');
    assert.ok(result.events.filter(e => e.t === 'd').map(e => e.v).join('').includes(blocker));
    assert.equal(calls.length, start + 1);

    const { conversationId } = result.done;
    script = () => ({ output: [calls.length === start + 2
      ? tool('report_goal', { status: 'complete', summary: 'The total is 8.', evidence: 'The user supplied the updated table.' })
      : tool('verify_goal', { complete: true, feedback: 'The updated table supplies the total.' })] });
    const continued = await chat({ goal: true, message, conversationId, page: { url: 'https://example.test/table', text: 'Total: 8' } }, { base: extendedOrigin });
    assert.equal(continued.done?.goalStatus, 'complete', JSON.stringify(continued));
    assert.equal(continued.done.conversationId, conversationId);
    assert.equal(calls.length, start + 3);
    assert.ok(JSON.stringify(calls[start + 1].body.input).includes(blocker));
  });
  await t.test('a goal cannot verify a browser edit until it freshly observes the result', async () => {
    const start = calls.length, target = { type: 'ref', ref: 'ref_2' }, value = 'Updated label';
    const observed = `textbox "Sample label" [${target.ref}] value="${value}"`;
    const turns = [
      () => tool('form_input', { target, value }),
      () => tool('report_goal', { status: 'complete', summary: 'Updated the label.', evidence: 'The edit returned success.' }),
      () => tool('read_page', { ref: target.ref }),
      () => tool('report_goal', { status: 'complete', summary: 'Updated and checked the label.', evidence: observed }),
      () => tool('verify_goal', { complete: true, feedback: 'The fresh read shows the requested label.' }),
    ];
    script = () => {
      const turn = turns[calls.length - start - 1];
      return turn ? { output: [turn()] } : { status: 422 };
    };
    let field = 'Original label';
    const result = await chat({ goal: true, actions: true, message: 'Update the sample label, then check the result.' }, {
      base: extendedOrigin,
      onAct: async e => {
        if (e.name === 'form_input') field = e.input.value;
        const observation = e.name === 'form_input' ? { value: field }
          : { text: `textbox "Sample label" [${target.ref}] value="${field}"` };
        assert.equal((await api('/api/chat/act', { base: extendedOrigin, method: 'POST', body: {
          id: e.id, result: observation,
        } })).status, 200);
      },
    });
    assert.equal(result.done?.goalStatus, 'complete', JSON.stringify(result));
    assert.deepEqual(result.events.filter(e => e.t === 'act').map(({ name, ask }) => [name, ask]), [['form_input', true], ['read_page', false]]);
    const requests = calls.slice(start).map(request => request.body);
    assert.equal(requests.length, turns.length);
    assert.ok(requests[2].tools.every(entry => entry.name !== 'verify_goal'));
    assert.match(JSON.stringify(requests[2].input), /Read the current page to check what changed/);
    assert.deepEqual(requests[4].tools.map(entry => entry.name), ['verify_goal']);
    assert.ok(requests[4].input.some(item => item.type === 'function_call_output' && item.output.some(part => part.text === observed)));
  });
  await t.test('a goal can make progress past the ordinary model-round limit', async () => {
    const start = calls.length;
    script = () => {
      const round = calls.length - start;
      if (round <= 49) return { output: [tool('report_goal', { status: 'continue', summary: `Completed section ${round}.`, evidence: `Section ${round} is checked.` })] };
      if (round === 50) return { output: [tool('report_goal', { status: 'complete', summary: 'All sections checked.', evidence: 'The 49 sections are accounted for.' })] };
      return { output: [tool('verify_goal', { complete: true, feedback: 'All sections were checked.' })] };
    };
    const result = await chat({ goal: true, message: 'Check all 49 sections of the sample list.' });
    assert.equal(result.done?.goalStatus, 'complete', JSON.stringify(result));
    assert.equal(calls.length, start + 51);
    assert.ok(result.events.some(e => e.t === 'note' && e.v === 'Completed section 49.'));
  });
  await t.test('long browser goals stop resending older page text and screenshots while preserving the current evidence', async t => {
    const start = calls.length, objective = 'Review the sample sections and check the latest table total.';
    const oldMarker = 'Early observation tail: archived labels only.';
    const oldPage = Array.from({ length: 180 }, (_, i) => `Archived row ${i + 1} contains its label and a subtotal.\n`).join('') + oldMarker;
    const newestPage = 'The current table has Total 8 in its last row.';
    const oldScreenshot = `data:image/png;base64,${Buffer.from('early screenshot fixture ' + 'f'.repeat(48_000)).toString('base64')}`;
    const newestScreenshot = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
    const turns = [
      () => tool('read_page', {}),
      () => tool('screenshot', {}),
      ...Array.from({ length: 8 }, (_, i) => () => tool('report_goal', { status: 'continue', summary: `Reviewed sample section ${i + 1}.`, evidence: `Section ${i + 1} was accounted for.` })),
      () => tool('screenshot', {}),
      () => tool('read_page', {}),
      () => tool('report_goal', { status: 'complete', summary: 'Reviewed the sample sections and verified the total is 8.', evidence: newestPage }),
      () => tool('verify_goal', { complete: true, feedback: 'The latest table shows the total.' }),
    ];
    script = () => {
      const turn = turns[calls.length - start - 1];
      return turn ? { output: [turn()] } : { status: 422 };
    };
    let captures = 0, reads = 0;
    const result = await chat({ goal: true, actions: true, message: objective }, {
      base: extendedOrigin,
      onAct: async e => {
        const result = e.name === 'screenshot' ? { image: ++captures === 1 ? oldScreenshot : newestScreenshot, w: 800, h: 600 }
          : { text: ++reads === 1 ? oldPage : newestPage };
        assert.equal((await api('/api/chat/act', { base: extendedOrigin, method: 'POST', body: { id: e.id, result } })).status, 200);
      },
    });
    assert.equal(result.done?.goalStatus, 'complete', JSON.stringify(result));
    const requests = calls.slice(start);
    assert.equal(requests.length, turns.length);
    const early = JSON.stringify(requests[2].body.input), late = JSON.stringify(requests.at(-2).body.input);
    assert.ok(early.includes(oldMarker));
    assert.ok(early.includes(oldScreenshot));
    assert.ok(!late.includes(oldMarker));
    assert.ok(!late.includes(oldScreenshot));
    assert.ok(late.includes(newestPage));
    assert.ok(late.includes(newestScreenshot));
    assert.ok(requests.at(-2).bytes < requests[2].bytes * 0.5, `Expected a smaller late request: ${requests[2].bytes} → ${requests.at(-2).bytes}`);
    t.diagnostic(`Goal request bytes after the first two observations and after ten more rounds: ${requests[2].bytes} → ${requests.at(-2).bytes}.`);
    for (const { body } of requests) {
      assert.ok(JSON.stringify(body.input).includes(objective));
      const precedingCalls = new Set();
      for (const item of body.input) {
        if (item.type === 'function_call') precedingCalls.add(item.call_id);
        if (item.type === 'function_call_output') assert.ok(precedingCalls.has(item.call_id), `Unpaired tool output ${item.call_id}`);
      }
    }
  });
  await t.test('a goal cannot claim completion when its quota prevents verification', async () => {
    const { rows: [goalUser] } = await db.query(`INSERT INTO users(username,password_hash,status,limit_kind,limit_value)
      VALUES('goal-budget-user','x','trusted','tokens',10000) RETURNING id`);
    const token = await session(Number(goalUser.id)), start = calls.length;
    script = () => ({
      output: [tool('report_goal', { status: 'complete', summary: 'Verified the table.', evidence: 'The total is 8.' })],
      usage: { input_tokens: 9_800, output_tokens: 100 },
    });
    const result = await chat({ goal: true, message: 'Verify the total.' }, { base: extendedOrigin, token });
    assert.ok(result.done, JSON.stringify(result));
    assert.equal(result.done.goalStatus, 'incomplete');
    assert.equal(result.done.usage.pct, 99);
    assert.equal(calls.length, start + 1);
  });
  await t.test('a Muse goal with browser actions off retries a transient provider failure', async () => {
    const base = await startApp(db.options.connectionString, undefined, {
      OPENAI_API_KEY: '', OPENROUTER_API_KEY: 'local-router-fixture-only', OPENROUTER_MODEL: '',
    });
    const start = calls.length;
    script = () => {
      if (calls.length === start + 1) return { status: 503 };
      return { output: [calls.length === start + 2
        ? tool('report_goal', { status: 'complete', summary: 'Prepared a two-item packing list.', evidence: 'Water and a notebook are listed.' })
        : tool('verify_goal', { complete: true, feedback: 'The list has two items.' })] };
    };
    const result = await chat({ model: 'openrouter', goal: true, message: 'Prepare a two-item packing list.', actions: false }, { base });
    assert.equal(result.done?.goalStatus, 'complete', JSON.stringify(result));
    assert.equal(result.done.model, 'Muse Spark 1.3');
    assert.ok(result.events.every(e => e.t !== 'act'));
    const requests = calls.slice(start);
    assert.ok(requests.every(request => request.url === '/router-responses'));
    assert.deepEqual(requests.map(({ body }) => body.tools.map(entry => entry.name)), [['report_goal'], ['report_goal'], ['verify_goal']]);
    assert.deepEqual(requests.map(({ body }) => body.reasoning.effort), ['high', 'high', 'low']);
  });
  await t.test('browser steps reuse approval checks and return text/images with the original reasoning and call ids', async () => {
    const start = calls.length;
    script = () => ({ output: calls.length === start + 1 ? [{ type: 'reasoning', id: 'rs_1', summary: [], encrypted_content: 'opaque' }, tool('read_page', {})]
      : calls.length === start + 2 ? [tool('left_click', { target: { type: 'ref', ref: 'ref_1' } })]
      : calls.length === start + 3 ? [tool('screenshot', {})] : [text('Done.')] });
    const result = await chat({ actions: true }, { onAct: async e => {
      assert.equal(e.ask, e.name === 'left_click');
      const r = await api('/api/chat/act', { method: 'POST', body: { id: e.id,
        result: e.name === 'screenshot' ? { image: 'data:image/png;base64,aGVsbG8=', w: 800, h: 600 } : e.name === 'read_page' ? { text: '[ref_1] button "More"' } : {}, note: 'Verified a step' } });
      assert.equal(r.status, 200);
    } });
    assert.ok(result.done, JSON.stringify(result));
    assert.equal(result.events.filter(e => e.t === 'act').length, 3);
    assert.equal(calls[start + 1].body.input.find(x => x.type === 'reasoning').encrypted_content, 'opaque');
    assert.equal(calls[start + 1].body.input.at(-1).type, 'function_call_output');
    assert.equal(calls.at(-1).body.input.at(-1).output[1].type, 'input_image');
    const saved = (await db.query("SELECT steps FROM messages WHERE conversation_id=$1 AND role='assistant'", [result.done.conversationId])).rows[0];
    assert.equal(JSON.parse(saved.steps).length, 3);
  });
  await t.test('coordinate clicks require a successful screenshot and keep normal approval and ref actions', async () => {
    const start = calls.length;
    const point = { type: 'coordinate', x: 799.8, y: 599.7 };
    const checkedPoint = { type: 'coordinate', x: 799, y: 599 };
    const dropdown = { type: 'ref', ref: 'ref_5' }, option = { type: 'ref', ref: 'ref_6' };
    const image = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
    const turns = [
      () => tool('left_click', { target: point }),
      () => tool('screenshot', {}),
      () => tool('left_click', { target: point }),
      () => tool('screenshot', {}),
      () => tool('left_click', { target: { ...point, x: 800 } }),
      () => tool('left_click', { target: point }),
      () => tool('form_input', { target: dropdown, value: 'Option B' }),
      () => tool('left_click', { target: option }),
      () => text('Checked the dropdowns.'),
    ];
    script = () => {
      const turn = turns[calls.length - start - 1];
      return turn ? { output: [turn()] } : { status: 422 };
    };
    let captures = 0;
    const result = await chat({ actions: true, image, message: 'Open the control and select Option B in the sample dropdowns.' }, {
      base: extendedOrigin,
      onAct: async e => {
        let result;
        if (e.name === 'screenshot') result = { image: ++captures === 1 ? 'bad screenshot' : image, w: 800, h: 600 };
        else if (e.name === 'form_input') result = { role: 'combobox', label: 'Native dropdown', value: e.input.value };
        else result = { role: e.input.target.type === 'coordinate' ? 'button' : 'option', label: 'Option B' };
        const submitted = await api('/api/chat/act', { base: extendedOrigin, method: 'POST', body: { id: e.id, result } });
        assert.equal(submitted.status, 200);
      },
    });
    assert.ok(result.done, JSON.stringify(result));
    assert.deepEqual(result.events.filter(e => e.t === 'act').map(({ name, input, ask }) => [name, input, ask]), [
      ['screenshot', {}, false], ['screenshot', {}, false], ['left_click', { target: checkedPoint }, true],
      ['form_input', { target: dropdown, value: 'Option B' }, true], ['left_click', { target: option }, true],
    ]);
    const requests = calls.slice(start).map(request => request.body);
    assert.equal(requests.length, turns.length);
    const clickSchema = JSON.stringify(requests[0].tools.find(entry => entry.name === 'left_click').parameters);
    assert.match(clickSchema, /coordinate/);
    assert.match(clickSchema, /ref/);
    const responseText = i => requests[i].input.at(-1).output[0].text;
    assert.match(responseText(1), /screenshot first/i);
    assert.match(responseText(2), /screenshot didn’t come through/i);
    assert.match(responseText(3), /screenshot first/i);
    assert.match(responseText(5), /outside the screenshot/i);
    assert.match(responseText(6), /clicked.*799.*599/i);
    assert.match(responseText(7), /set.*Option B/i);
    assert.match(responseText(8), /clicked.*Option B/i);
  });
  await t.test('resuming a rotated chat keeps the pending browser action and completes the same run once', async () => {
    const base = await startApp(db.options.connectionString, undefined, { PAGEBOT_TEST_CHAT_ROTATION_MS: '350' });
    const otherSession = await session();
    async function prepare(message) {
      const start = calls.length;
      script = () => ({ output: calls.length === start + 1 ? [tool('form_input', {
        target: { type: 'ref', ref: 'ref_1' }, value: 'Updated label',
      })] : [text('Verified the edit.')] });
      const first = await chat({ resumable: true, actions: true, message }, { base });
      assert.equal(first.status, 200);
      assert.equal(first.done, undefined);
      assert.equal(first.error, undefined);
      assert.equal(calls.length, start + 1);
      const announced = first.events.find(event => event.t === 'id');
      const [action] = first.events.filter(event => event.t === 'act');
      assert.ok(announced?.runId);
      assert.equal(announced.seq, 1);
      assert.equal(action?.seq, 2);
      assert.equal(action.ask, true);
      const path = `/api/chat/runs/${announced.runId}`;
      return { start, action, path, resumePath: `${path}?after=${action.seq}`, conversationId: announced.conversationId };
    }

    const run = await prepare('Edit the sample label and keep going after the stream rotates.');
    assert.equal((await api(run.resumePath, { base, token: otherSession })).status, 404);
    assert.equal((await api(`${run.path}?after=50`, { base })).status, 409);
    const resumed = api(run.resumePath, { base });
    const answer = { id: run.action.id, result: { value: 'Updated label' }, note: 'Edited the sample label' };
    assert.equal((await api('/api/chat/act', { base, token: otherSession, method: 'POST', body: answer })).status, 404);
    assert.equal((await api('/api/chat/act', { base, method: 'POST', body: answer })).status, 200);
    const result = await resumed;
    assert.equal(result.status, 200);
    assert.deepEqual(result.data.map(event => [event.t, event.seq]), [['d', 3], ['done', 4]]);
    assert.equal(result.data[0].v, 'Verified the edit.');
    assert.equal(result.data[1].conversationId, run.conversationId);
    assert.equal(calls.length, run.start + 2);
    assert.equal((await api('/api/chat/act', { base, method: 'POST', body: answer })).status, 404);
    assert.deepEqual((await api(`${run.path}?after=4`, { base })).data, []);
    const { rows: [saved] } = await db.query(`SELECT steps FROM messages WHERE conversation_id=$1 AND role='assistant'`, [run.conversationId]);
    assert.deepEqual(JSON.parse(saved.steps), [{ tool: 'form_input', text: 'Edited the sample label', outcome: 'done' }]);

    const stopped = await prepare('Ask for the sample label edit and wait for Stop.');
    const stopPath = `${stopped.path}/stop`;
    assert.equal((await api(stopPath, { base, token: otherSession, method: 'POST' })).status, 404);
    assert.equal((await api(stopPath, { base, method: 'POST' })).status, 200);
    const ended = await api(stopped.resumePath, { base });
    assert.equal(ended.status, 200);
    assert.ok(ended.data.every(event => event.t !== 'act' && event.t !== 'done'));
    assert.equal(calls.length, stopped.start + 1);
    assert.equal((await api('/api/chat/act', { base, method: 'POST', body: { ...answer, id: stopped.action.id } })).status, 404);
    const { rows: [incomplete] } = await db.query(`SELECT incomplete FROM messages WHERE conversation_id=$1 AND role='assistant'`, [stopped.conversationId]);
    assert.equal(incomplete?.incomplete, true);
  });
  await t.test('a busy passcode session renews while awaiting the page and stops after revocation', async () => {
    const base = await startApp(db.options.connectionString, undefined, { PAGEBOT_TEST_CHAT_LEASE_MS: '20' });
    const { rows: [member] } = await db.query(`INSERT INTO users(username,password_hash,status,passcode_hash,lock_minutes)
      VALUES('chat-lease-user','x','trusted','fixture-passcode',1) RETURNING id`);
    const token = await session(Number(member.id));
    const tokenHash = createHash('sha256').update(token).digest('hex');
    let start = calls.length;
    script = () => ({ output: calls.length === start + 1 ? [tool('find', { query: 'Sample label' })] : [text('Found it.')] });
    const renewed = await chat({ resumable: true, actions: true }, {
      base, token,
      onAct: async e => {
        const { rows: [aged] } = await db.query(`UPDATE sessions SET last_used=now()-interval '55 seconds'
          WHERE token_hash=$1 RETURNING last_used`, [tokenHash]);
        let newer = false;
        for (let i = 0; i < 100; i++) {
          const { rows: [fresh] } = await db.query('SELECT last_used FROM sessions WHERE token_hash=$1', [tokenHash]);
          if (fresh.last_used > aged.last_used) { newer = true; break; }
          await new Promise(resolve => setTimeout(resolve, 15));
        }
        assert.equal(newer, true, 'The server should renew the idle session before the browser replies');
        const post = await api('/api/chat/act', { base, token, method: 'POST', body: { id: e.id, result: { text: 'Sample label' } } });
        assert.equal(post.status, 200);
      },
    });
    assert.ok(renewed.done, JSON.stringify(renewed));
    assert.equal(calls.length, start + 2);

    start = calls.length;
    const revoked = await chat({ resumable: true, actions: true }, {
      base, token, signal: AbortSignal.timeout(3_500),
      onAct: () => db.query('DELETE FROM sessions WHERE token_hash=$1', [tokenHash]),
    });
    assert.equal(revoked.events.filter(event => event.t === 'act').length, 1);
    assert.equal(revoked.done, undefined);
    assert.equal(calls.length, start + 1);
    const { conversationId } = revoked.events.find(event => event.t === 'id');
    const { rows: [result] } = await db.query(`SELECT incomplete FROM messages WHERE conversation_id=$1 AND role='assistant'`, [conversationId]);
    assert.equal(result?.incomplete, true);
  });
  await t.test('admin live chats show partial text and cumulative usage while keeping attached context private', async () => {
    const base = extendedOrigin, path = '/api/admin/live-chats';
    for (const token of [user, owner, null]) assert.equal((await api(path, { base, token })).status, 401);

    const { rows: [member] } = await db.query("INSERT INTO users(username,password_hash,status) VALUES('live-user','x','trusted') RETURNING id");
    const token = await session(Number(member.id));
    const filename = 'live-attachment-fixture.pdf', pdfText = 'Live document body fixture';
    const pdf = `%PDF-1.4\n1 0 obj <</Type /Page>> endobj\n% ${pdfText}\n%%EOF`;
    const upload = await fetch(`${base}/api/pdf?name=${filename}`, {
      method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/pdf' }, body: pdf,
    });
    assert.equal(upload.status, 200);
    const { id: pdfId } = await upload.json();
    const page = { url: 'https://live-fixture.example/path', title: 'Live page title fixture', text: 'Live page text fixture' };
    const selection = 'Live highlighted selection fixture';
    const image = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
    const toolText = 'Live tool output fixture', toolNote = 'Live action note fixture';
    const context = [...Object.values(page), selection, image.split(',')[1], filename, Buffer.from(pdf).toString('base64'), toolText];
    const question = 'Can you summarize the sample paragraph?';
    const partial = 'The paragraph describes ', reply = partial + 'the example workflow.';
    const start = calls.length;
    let finishFind, resume;
    const untilCompletion = new Promise(resolve => { finishFind = resolve; });
    const until = new Promise(resolve => { resume = resolve; });
    script = () => calls.length === start + 1 ? { output: [tool('find', { query: 'sample paragraph' })], untilCompletion }
      : { output: [text(reply)], pauseAfterText: { length: partial.length, until },
        usage: { input_tokens: 200, input_tokens_details: { cached_tokens: 80 }, output_tokens: 25 } };

    const liveChat = async () => {
      const response = await api(path, { base, token: null, admin: true });
      assert.equal(response.status, 200, JSON.stringify(response.data));
      const safePayload = JSON.stringify(response.data);
      for (const fixture of [...context, pdfText, toolNote]) {
        assert.ok(!safePayload.includes(fixture), `Admin live chats exposed ${fixture}`);
      }
      return response.data.chats.find(entry => entry.question === question);
    };
    const pending = chat({ message: question, page, selection, image, pdf: pdfId, actions: true }, {
      base, token,
      onAct: async e => {
        assert.equal(e.name, 'find');
        const working = await liveChat();
        assert.equal(working.status, 'working');
        assert.deepEqual(working.usage, { tokens: 115, usd: 0.000137 });
        const action = await api('/api/chat/act', { base, token, method: 'POST', body: {
          id: e.id, result: { text: toolText }, note: toolNote,
        } });
        assert.equal(action.status, 200);
      },
    });
    let active, result;
    try {
      let thinking;
      for (let i = 0; i < 100; i++) {
        thinking = await liveChat();
        if (thinking?.status === 'thinking' && calls.length > start) break;
        await new Promise(resolve => setTimeout(resolve, 30));
      }
      assert.equal(thinking?.status, 'thinking');
      assert.equal(calls.length, start + 1);
      assert.equal(thinking.usage, undefined);
      finishFind();

      for (let i = 0; i < 100; i++) {
        active = await liveChat();
        if (active?.status === 'replying' && active.reply === partial) break;
        await new Promise(resolve => setTimeout(resolve, 30));
      }
      assert.equal(active?.status, 'replying');
      assert.equal(active.reply, partial);
      assert.equal(active.name, 'live-user');
      assert.deepEqual(active.usage, { tokens: 115, usd: 0.000137 });
      assert.ok(active.id);
      assert.ok(new Date(active.updatedAt) >= new Date(active.startedAt));
    } finally {
      finishFind();
      resume();
      result = await pending;
    }

    assert.ok(result.done, JSON.stringify(result));
    assert.deepEqual(result.done.usage, {});
    const finished = await liveChat();
    assert.equal(finished.id, active.id);
    assert.equal(finished.model, result.done.model);
    assert.equal(finished.status, 'complete');
    assert.equal(finished.reply, reply);
    assert.equal(finished.usage.tokens, 340);
    assert.equal(Math.round(finished.usage.usd * 1e6), 386);
    assert.deepEqual(Object.keys(finished.usage).sort(), ['tokens', 'usd']);
    assert.deepEqual(Object.keys(finished).sort(), ['id', 'model', 'name', 'question', 'reply', 'startedAt', 'status', 'updatedAt', 'usage']);
    const input = JSON.stringify(calls[start + 1].body.input);
    for (const fixture of context) assert.ok(input.includes(fixture), fixture);
  });
  await t.test('batching reaches the same page state with fewer Responses requests and bytes', async t => {
    const inspect = { name: 'read_page', input: { filter: 'interactive' } };
    const groups = [[inspect]];
    for (let section = 0; section < 3; section++) {
      const edits = Array.from({ length: 3 }, (_, offset) => {
        const field = section * 3 + offset + 1;
        return { name: 'form_input', input: { target: { type: 'ref', ref: `ref_${field}` }, value: `Label ${field}` } };
      });
      groups.push([...edits, inspect]);
    }
    groups.push([{ name: 'left_click', input: { target: { type: 'ref', ref: 'ref_10' } } }]);
    const expected = groups.flat();
    async function run(base, batched) {
      const turns = batched ? groups : expected.map(action => [action]);
      const start = calls.length, fields = new Map(), snapshots = [];
      let applied;
      script = () => {
        const group = turns[calls.length - start - 1];
        if (!group) return { output: [text('Updated the labels.')] };
        return { output: [group.length > 1 ? tool('browser_batch', { actions: group }) : tool(group[0].name, group[0].input)] };
      };
      const result = await chat({ actions: true, message: 'Fill in the nine labels, verify each section, and click Apply.' }, {
        base,
        onAct: async e => {
          assert.equal(e.ask, e.name !== 'read_page');
          let result;
          if (e.name === 'form_input') {
            fields.set(e.input.target.ref, e.input.value);
            result = { role: 'textbox', value: e.input.value };
          } else if (e.name === 'left_click') {
            assert.equal(e.input.target.ref, 'ref_10');
            applied = [...fields];
            result = { role: 'button', label: 'Apply' };
          } else {
            snapshots.push([...fields]);
            const labels = Array.from({ length: 9 }, (_, i) => `textbox [ref_${i + 1}] value="${fields.get(`ref_${i + 1}`) || ''}"`);
            labels.push('button "Apply" [ref_10]');
            result = { text: labels.join('\n') + '\n' + 'Fixture instructions for the fields above.\n'.repeat(160) };
          }
          assert.equal((await api('/api/chat/act', { base, method: 'POST', body: { id: e.id, result } })).status, 200);
        },
      });
      assert.ok(result.done, JSON.stringify(result));
      assert.deepEqual(result.events.filter(e => e.t === 'act').map(({ name, input }) => ({ name, input })),
        expected.map(action => action.name === 'read_page' ? { ...action, input: { ...action.input, depth: 15 } } : action));
      const requests = calls.slice(start);
      assert.equal(requests[0].body.tools.some(entry => entry.name === 'browser_batch'), batched);
      return { requests, bytes: requests.reduce((total, call) => total + call.bytes, 0), snapshots, applied };
    }
    const legacy = await run(origin, false), extended = await run(extendedOrigin, true);
    assert.deepEqual(extended.snapshots, legacy.snapshots);
    assert.deepEqual(extended.snapshots.map(snapshot => snapshot.length), [0, 3, 6, 9]);
    assert.deepEqual(extended.applied, legacy.applied);
    assert.deepEqual(extended.applied, extended.snapshots.at(-1));
    assert.equal(legacy.requests.length, 15);
    assert.equal(extended.requests.length, 6);
    assert.ok(extended.bytes < legacy.bytes * 0.8, `Expected materially fewer request bytes: ${legacy.bytes} → ${extended.bytes}`);
    t.diagnostic(`Same ${expected.length} page actions: ${legacy.requests.length} → ${extended.requests.length} Responses requests, ${legacy.bytes} → ${extended.bytes} total request bytes.`);
  });
  await t.test('extended tasks store 120 actions while the legacy cap remains 40', async () => {
    async function run(base, maximum, groupSize) {
      const boot = await api('/api/boot', { base });
      assert.equal(boot.data.actionStepLimit, maximum);
      const start = calls.length;
      let dispatched = 0;
      script = body => {
        if (body.tool_choice === 'none') return { output: [text('Reached the page action limit.')] };
        // Put the extended cap in the middle of a batch and verify no step after it reaches the client.
        const size = groupSize > 1 && dispatched === 114 ? 5 : groupSize;
        const actions = Array.from({ length: size }, () => ({ name: 'find', input: { query: `Section ${++dispatched}` } }));
        return { output: [size === 1 ? tool('find', actions[0].input) : tool('browser_batch', { actions })] };
      };
      const result = await chat({ actions: true, message: 'Inspect each section of this fixture.' }, {
        base,
        onAct: async e => assert.equal((await api('/api/chat/act', { base, method: 'POST', body: { id: e.id, result: { text: e.input.query } } })).status, 200),
      });
      assert.ok(result.done, JSON.stringify(result));
      assert.equal(calls.at(-1).body.tool_choice, 'none');
      assert.deepEqual(result.events.filter(e => e.t === 'act').map(e => e.input.query), Array.from({ length: maximum }, (_, i) => `Section ${i + 1}`));
      const saved = (await db.query("SELECT steps FROM messages WHERE conversation_id=$1 AND role='assistant'", [result.done.conversationId])).rows[0];
      assert.equal(JSON.parse(saved.steps).length, maximum);
      // The legacy server should also show earlier extended answers after an operator switches modes.
      const history = await api(`/api/chats/${result.done.conversationId}`, { base: origin });
      assert.equal(history.status, 200);
      assert.equal(history.data.messages.find(message => message.role === 'assistant').steps.length, maximum);
      return calls.length - start;
    }
    assert.equal(await run(origin, 40, 1), 41);
    assert.equal(await run(extendedOrigin, 120, 6), 22);
  });
  await t.test('extended mode sends smaller observations for oversized page outputs', async () => {
    const actions = [
      { name: 'read_page', input: {} }, { name: 'find', input: { query: 'Labels' } }, { name: 'get_page_text', input: {} },
    ];
    const largeText = 'Z'.repeat(60_000);
    for (const [base, lengths] of [[origin, [50_000, 50_000, 20_000]], [extendedOrigin, [900, 12_000, 12_000]]]) {
      const start = calls.length;
      script = () => {
        const action = actions[calls.length - start - 1];
        return { output: [action ? tool(action.name, action.input) : text('Read the page.')] };
      };
      const result = await chat({ actions: true }, {
        base,
        onAct: async e => assert.equal((await api('/api/chat/act', { base, method: 'POST', body: {
          id: e.id, result: { text: largeText, url: 'https://example.test/form', title: 'Labels' },
        } })).status, 200),
      });
      assert.ok(result.done, JSON.stringify(result));
      assert.equal(calls.length, start + 4);
      const observations = calls.at(-1).body.input.filter(item => item.type === 'function_call_output').map(item => item.output[0].text);
      assert.deepEqual(observations.map(observation => /Z+/.exec(observation)[0].length), lengths);
      assert.match(observations[2], /URL: https:\/\/example\.test\/form\nTitle: Labels/);
      if (base === extendedOrigin) {
        assert.match(observations[0], /\[Earlier observation shortened\./);
        assert.ok(observations.slice(1).every(observation => /\[Page output truncated\..*targeted/.test(observation)));
      } else {
        assert.ok(observations.slice(0, 2).every(observation => /\[Cut off at 50,000 characters\./.test(observation)));
        assert.ok(observations[2].endsWith('Z'.repeat(20_000)));
      }
    }
  });
  await t.test('a large batch result can exhaust continuation room before another edit', async () => {
    const { rows: [budgetUser] } = await db.query("INSERT INTO users(username,password_hash,status,limit_kind,limit_value) VALUES('budget-user','x','trusted','tokens',10000) RETURNING id");
    const token = await session(Number(budgetUser.id));
    const start = calls.length;
    script = () => calls.length === start + 1 ? {
      output: [tool('browser_batch', { actions: [{ name: 'find', input: { query: 'Labels' } }, { name: 'read_page', input: {} }] })],
      usage: { input_tokens: 2_500, output_tokens: 100 },
    } : { output: [tool('form_input', { target: { type: 'ref', ref: 'ref_1' }, value: 'New label' })] };
    const result = await chat({ actions: true }, {
      base: extendedOrigin,
      token,
      onAct: async e => {
        assert.equal(e.ask, false);
        assert.equal((await api('/api/chat/act', { base: extendedOrigin, token, method: 'POST', body: {
          id: e.id, result: { text: 'Z'.repeat(20_000) },
        } })).status, 200);
      },
    });
    assert.ok(result.done, JSON.stringify(result));
    assert.deepEqual(result.events.filter(e => e.t === 'act').map(e => e.name), ['find', 'read_page']);
    assert.equal(calls.length, start + 1);
    assert.match(result.events.filter(e => e.t === 'd').map(e => e.v).join(''), /another step would go past today’s limit/);
    assert.equal(result.done.usage.pct, 26);
  });
  await t.test('a declined or failed edit stops the batch and a declined edit cannot be replayed', async () => {
    for (const failure of [{ denied: true }, { result: { error: 'That field is no longer on the page.' } }]) {
      const start = calls.length, actions = Array.from({ length: 3 }, (_, i) => ({
        name: 'form_input', input: { target: { type: 'ref', ref: `ref_${i + 1}` }, value: `Label ${i + 1}` },
      }));
      script = () => ({ output: calls.length === start + 1 ? [tool('browser_batch', { actions })]
        : failure.denied && calls.length === start + 2 ? [tool('form_input', { ...actions[1].input, target: { type: 'ref', ref: 'ref_02' } })]
        : [text('Stopped updating the fields.')] });
      const result = await chat({ actions: true }, {
        base: extendedOrigin,
        onAct: async e => {
          assert.equal(e.ask, true);
          const answer = e.input.target.ref === 'ref_1' ? { result: { value: e.input.value } } : failure;
          assert.equal((await api('/api/chat/act', { base: extendedOrigin, method: 'POST', body: { id: e.id, ...answer } })).status, 200);
        },
      });
      assert.ok(result.done, JSON.stringify(result));
      assert.deepEqual(result.events.filter(e => e.t === 'act').map(e => e.input.target.ref), ['ref_1', 'ref_2']);
      const outputs = calls[start + 1].body.input.filter(item => item.type === 'function_call_output');
      assert.equal(outputs.length, 1);
      assert.equal(outputs[0].call_id, `call_${start + 1}`);
      const results = JSON.parse(outputs[0].output[0].text);
      assert.deepEqual(results.map(entry => entry.status), ['done', 'failed', 'not_run']);
      assert.match(results[0].text, /Label 1/);
      assert.match(results[1].text, failure.denied ? /user skipped/i : /no longer on the page/i);
      assert.match(results[2].text, /Not executed/i);
      if (failure.denied) {
        const replay = calls[start + 2].body.input.at(-1);
        assert.equal(replay.call_id, `call_${start + 2}`);
        assert.match(replay.output[0].text, /user skipped/i);
      }
    }
  });
  await t.test('stopping during batch approval preserves earlier edits and clears the pending action', async () => {
    const start = calls.length, controller = new AbortController();
    const question = 'Update the sample labels before I stop the task.';
    const actions = Array.from({ length: 3 }, (_, i) => ({
      name: 'form_input', input: { target: { type: 'ref', ref: `ref_${i + 1}` }, value: `Label ${i + 1}` },
    }));
    script = () => ({ output: calls.length === start + 1 ? [tool('browser_batch', { actions })] : [text('Unexpected continuation.')] });
    const result = await chat({ actions: true, message: question }, {
      base: extendedOrigin,
      signal: controller.signal,
      onAct: async e => {
        assert.equal(e.ask, true);
        if (e.input.target.ref === 'ref_2') {
          controller.abort();
          return;
        }
        const reply = await api('/api/chat/act', { base: extendedOrigin, method: 'POST', body: {
          id: e.id, note: 'Edited Label 1', result: { value: e.input.value },
        } });
        assert.equal(reply.status, 200);
      },
    });
    const dispatched = result.events.filter(e => e.t === 'act');
    assert.deepEqual(dispatched.map(e => e.input.target.ref), ['ref_1', 'ref_2']);
    assert.equal(result.done, undefined);
    const { conversationId } = result.events.find(e => e.t === 'id');
    let saved, stopped;
    for (let i = 0; i < 100; i++) {
      saved = (await db.query("SELECT incomplete, steps FROM messages WHERE conversation_id=$1 AND role='assistant'", [conversationId])).rows[0];
      if (saved) {
        const live = await api('/api/admin/live-chats', { base: extendedOrigin, token: null, admin: true });
        assert.equal(live.status, 200);
        stopped = live.data.chats.find(entry => entry.question === question);
        if (stopped?.status === 'stopped') break;
      }
      await new Promise(resolve => setTimeout(resolve, 30));
    }
    assert.ok(saved?.incomplete, 'The stopped answer should be saved as incomplete');
    assert.equal(stopped?.status, 'stopped');
    assert.deepEqual(JSON.parse(saved.steps), [
      { tool: 'form_input', text: 'Edited Label 1', outcome: 'done' },
      { tool: 'form_input', text: 'Set a field', outcome: 'failed' },
    ]);
    const late = await api('/api/chat/act', { base: extendedOrigin, method: 'POST', body: { id: dispatched[1].id, result: { value: 'Label 2' } } });
    assert.equal(late.status, 404);
    assert.equal(calls.length, start + 1);
  });
  await t.test('the server checks batch tools, unique fields, and edit order before dispatch', async () => {
    const target = { type: 'ref', ref: 'ref_1' };
    const edit = { name: 'form_input', input: { target, value: 'First label' } };
    const invalidBatches = [
      [edit, { ...edit, input: { target, value: 'Other label' } }],
      [edit, { name: 'left_click', input: { target } }],
      [{ name: 'read_page', input: {} }, edit],
    ];
    for (const actions of invalidBatches) {
      const start = calls.length;
      script = () => ({ output: calls.length === start + 1 ? [tool('browser_batch', { actions })] : [text('Nothing was changed.')] });
      const result = await chat({ actions: true }, {
        base: extendedOrigin,
        onAct: e => api('/api/chat/act', { base: extendedOrigin, method: 'POST', body: { id: e.id, denied: true } }),
      });
      assert.ok(result.done, JSON.stringify(result));
      assert.ok(result.events.every(e => e.t !== 'act'));
      const rejected = calls.at(-1).body.input.at(-1);
      assert.equal(rejected.call_id, `call_${start + 1}`);
      assert.match(rejected.output[0].text, /supported actions with valid inputs/i);
    }
  });
  await t.test('the web-search allowance is shared across page-action rounds', async () => {
    const start = calls.length;
    script = () => ({ output: calls.length === start + 1 ? [1, 2, 3].map(n => ({ type: 'web_search_call', id: 'ws_' + n, status: 'completed', action: { type: 'search', query: 'A query' } }))
      .concat(tool('read_page', {})) : [text('Finished searching.')] });
    const result = await chat({ actions: true, web: true }, { onAct: e => api('/api/chat/act', { method: 'POST', body: { id: e.id, result: { text: 'Page content' } } }) });
    assert.equal(result.done.searches, 3);
    assert.equal(calls[start].body.max_tool_calls, 3);
    assert.ok(calls[start + 1].body.tools.every(t => t.type !== 'web_search'));
    assert.ok(!('max_tool_calls' in calls[start + 1].body));
  });
  await t.test('account permissions, percentages, cached-token pricing and admin model breakdowns stay correct', async () => {
    await db.query('UPDATE users SET allow_actions=false, limit_kind=$1, limit_value=100000 WHERE id=$2', ['tokens', userId]);
    const result = await chat({ model: 'openai', actions: true }, { token: user });
    assert.ok(result.done, JSON.stringify(result));
    assert.equal(result.done.model, 'GPT-6 Luna');
    assert.equal(result.done.usage.pct, 0.12);
    assert.ok(!('in' in result.done.usage) && !('usd' in result.done.usage));
    assert.ok(!calls.at(-1).body.tools);
    const saved = (await db.query("SELECT input_tokens, output_tokens, cost_usd FROM messages WHERE conversation_id=$1 AND role='assistant'", [result.done.conversationId])).rows[0];
    assert.equal(saved.input_tokens, 100); assert.equal(saved.output_tokens, 15);
    assert.equal(Number(saved.cost_usd), 0.000014); // database stores dollars to six decimal places
    const headers = { admin: true };
    const stats = (await api('/api/admin/usage', headers)).data;
    assert.ok(stats.days.some(d => d.openai > 0 && d.openaiUsd > 0));
    const activity = (await api('/api/admin/activity?model=openai', headers)).data;
    assert.ok(activity.rows.length && activity.rows.every(r => r.family === 'openai'));
  });
  await t.test('invalid-key errors name OPENAI_API_KEY and interrupted answers retain their text and usage', async () => {
    script = () => ({ status: 401 });
    const bad = await chat({ model: 'openai' }); assert.match(bad.error.v, /OPENAI_API_KEY/);
    script = () => ({ cut: true, output: [text('Partial Luna answer.')] });
    const result = await chat({ model: 'openai' }); assert.match(result.error.v, /interrupted/);
    const saved = (await db.query("SELECT content, incomplete, input_tokens FROM messages WHERE conversation_id=$1 AND role='assistant'", [result.events[0].conversationId])).rows[0];
    assert.equal(saved.content, 'Partial Luna answer.'); assert.equal(saved.incomplete, true); assert.ok(saved.input_tokens > 0);
  });
});
