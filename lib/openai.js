import { EventEmitter } from 'node:events';
import { Agent } from 'undici';

// Adapt Responses providers to PageBot's text, tool and usage events. Page actions still run
// through pageActs and the bookmarklet's permission checks.
const URL = 'https://api.openai.com/v1/responses';
const ROUTER_URL = 'https://openrouter.ai/api/v1/responses';
// Responses can think without sending data past Undici's defaults. The progress timer below owns the deadline.
const dispatcher = new Agent({ headersTimeout: 0, bodyTimeout: 0 });
const error = (message, status, router = false) => Object.assign(new Error(message), { [router ? 'router' : 'openai']: true, status });
const interrupted = router => error('The model connection was interrupted before the answer finished. Try again.', undefined, router);
const ref = { type: 'object', properties: { type: { const: 'ref' }, ref: { type: 'string' } }, required: ['type', 'ref'], additionalProperties: false };
const point = { type: 'object', properties: { type: { const: 'coordinate' }, x: { type: 'number' }, y: { type: 'number' } }, required: ['type', 'x', 'y'], additionalProperties: false };
const target = { anyOf: [ref, point] };
const browser = {
  screenshot: ['See the current page as an image. The user may need to share the tab first.', {}],
  zoom: ['See part of the latest screenshot. region is [x0,y0,x1,y1] in screenshot pixels.', { region: { type: 'array', items: { type: 'number' }, minItems: 4, maxItems: 4 } }],
  read_page: ['Read the page tree and element refs, including open shadow roots and same-origin frames.', { filter: { enum: ['all', 'interactive'] }, depth: { type: 'integer', minimum: 1, maximum: 50 }, ref: { type: 'string' } }],
  find: ['Find elements on the page by a short description; returns refs for other tools.', { query: { type: 'string', maxLength: 300 } }],
  get_page_text: ['Read the current page text.', {}],
  scroll: ['Scroll at a point in the latest screenshot.', { target: point, scroll_direction: { enum: ['up', 'down', 'left', 'right'] }, scroll_amount: { type: 'integer', minimum: 1, maximum: 10 } }],
  scroll_to: ['Scroll an element ref into view.', { target: ref }],
  hover: ['Hover over an element ref or screenshot coordinate.', { target }],
  mouse_move: ['Move the pointer to a screenshot coordinate.', { target: point }],
  wait: ['Wait for the page to update, up to 30 seconds.', { duration: { type: 'number', minimum: 0, maximum: 30 } }],
  left_click: ['Click an element ref or a point in pixels of the latest full page screenshot. Prefer refs for named controls. Open custom dropdowns and click their options after inspecting the menu. Normal click approvals apply.', { target }],
  form_input: ['Fill a field, pick an option from a native dropdown by its label or value, or set a checkbox. Use the element ref. Normal edit approvals apply and protected fields are blocked.', { target: ref, value: { type: ['string', 'number', 'boolean'] } }],
};
const required = { zoom: ['region'], find: ['query'], scroll: ['target', 'scroll_direction'], scroll_to: ['target'], hover: ['target'], mouse_move: ['target'], wait: ['duration'], left_click: ['target'], form_input: ['target', 'value'] };
const browserTools = Object.entries(browser).map(([name, [description, properties]]) => ({
  type: 'function', name, description, strict: false,
  parameters: { type: 'object', properties, required: required[name] || [], additionalProperties: false },
}));

export const PAGE_ACTION_BATCH_TOOLS = new Set(['find', 'read_page', 'get_page_text', 'form_input']);
export const PAGE_ACTION_BATCH_MAX = 6;
export const PAGE_ACTION_BATCH = {
  name: 'browser_batch',
  description: 'Run 2–6 page actions in one model round. Use independent edits to distinct, known field refs followed by optional verification reads, or group targeted reads. Each edit uses normal approvals. Execution stops at the first skip or error.',
  input_schema: {
    type: 'object', properties: { actions: { type: 'array', minItems: 2, maxItems: PAGE_ACTION_BATCH_MAX, items: {
      anyOf: browserTools.filter(t => PAGE_ACTION_BATCH_TOOLS.has(t.name)).map(t => ({
        type: 'object', properties: { name: { type: 'string', enum: [t.name] }, input: t.parameters },
        required: ['name', 'input'], additionalProperties: false,
      })),
    } } }, required: ['actions'], additionalProperties: false,
  },
};

function content(block) {
  if (block.type === 'text') return { type: 'input_text', text: block.text };
  if (block.type === 'image') return { type: 'input_image', image_url: `data:${block.source.media_type};base64,${block.source.data}` };
  if (block.type === 'document' && block.source.media_type === 'application/pdf')
    return { type: 'input_file', filename: block.title || 'document.pdf', file_data: `data:application/pdf;base64,${block.source.data}` };
  throw error(`Unsupported OpenAI input: ${block.type}`);
}

export function responseInput(messages) {
  return messages.flatMap(m => {
    // Keep function calls and encrypted reasoning exactly as returned for the next page-action round.
    if (m.openaiOutput) return m.openaiOutput;
    if (typeof m.content === 'string') return [{ role: m.role, content: m.content }];
    const items = [], blocks = [];
    for (const b of m.content) {
      if (b.type === 'tool_result') items.push({ type: 'function_call_output', call_id: b.tool_use_id, output: b.content.map(content) });
      else blocks.push(content(b));
    }
    if (blocks.length) items.push({ role: m.role, content: blocks });
    return items;
  });
}

export function responseParams(params, { router = false } = {}) {
  const searches = params.tools?.find(t => t.name === 'web_search');
  const tools = (params.tools || []).flatMap(t => t.type?.startsWith('browser_toolset_') ? browserTools
    : t.name === 'web_search' ? [router
      ? { type: 'openrouter:web_search', parameters: { max_uses: t.max_uses } }
      : { type: 'web_search', search_context_size: 'low' }]
    : [{ type: 'function', name: t.name, description: t.description, parameters: t.input_schema, strict: false }]);
  const closing = params.tool_choice?.type === 'none';
  const muse = router && params.model === 'meta/muse-spark-1.3-contributor';
  // Contributor supports up to xhigh and Meta supports only auto tool choice.
  // https://dev.meta.ai/docs/muse-spark and https://dev.meta.ai/docs/tool-calling
  const effort = muse && params.output_config.effort === 'max' ? 'xhigh' : params.output_config.effort;
  const instructions = muse && closing
    ? params.system + '\n\nThe page-action limit has been reached. Finish with a text reply using the available results and make no more tool calls.'
    : params.system;
  return {
    model: params.model, instructions, input: responseInput(params.messages),
    max_output_tokens: params.max_tokens, reasoning: { effort },
    store: false, stream: true, include: ['reasoning.encrypted_content'],
    ...(tools.length && { tools, parallel_tool_calls: false }),
    ...(searches && { max_tool_calls: searches.max_uses }),
    ...(closing && !muse && { tool_choice: 'none' }),
  };
}

function message(response, promptTokens, router) {
  const output = response.output || [], blocks = [];
  let searches = 0, refused = false;
  for (const item of output) {
    if (!item) continue;
    if (item.type === 'function_call') {
      let input;
      try { input = JSON.parse(item.arguments); } catch { throw error('The model returned unreadable page-action arguments. Try again.', undefined, router); }
      blocks.push({ type: 'tool_use', id: item.call_id, name: item.name, input, ...(Object.hasOwn(browser, item.name) && { toolset_name: 'browser' }) });
    } else if (item.type === 'web_search_call' && item.status === 'completed' && item.action?.type === 'search') {
      searches++;
      blocks.push({ type: 'web_search_tool_result', content: [] });
    } else if (item.type === 'message') for (const part of item.content || []) {
      if (part.type === 'refusal') { refused = true; blocks.push({ type: 'text', text: part.refusal }); }
      if (part.type === 'output_text') blocks.push({ type: 'text', text: part.text, citations: (part.annotations || [])
        .filter(a => a.type === 'url_citation').map(a => ({ type: 'web_search_result_location', url: a.url, title: a.title })) });
    }
  }
  const u = response.usage, cached = u?.input_tokens_details?.cached_tokens || 0;
  const stop = response.status === 'incomplete' ? response.incomplete_details?.reason === 'content_filter' ? 'refusal' : 'max_tokens'
    : refused ? 'refusal' : blocks.some(b => b.type === 'tool_use') ? 'tool_use' : 'end_turn';
  return {
    model: response.model, content: blocks, openaiOutput: output,
    stop_reason: ['completed', 'incomplete'].includes(response.status) ? stop : null,
    usageComplete: !!u,
    usage: { input_tokens: u ? Math.max(0, u.input_tokens - cached) : promptTokens,
      cache_read_input_tokens: cached, output_tokens: u?.output_tokens || 0, server_tool_use: { web_search_requests: searches },
      ...(router && Number.isFinite(u?.cost) && { cost: u.cost }) },
  };
}

// SSE frames may cross chunks, contain multibyte text, or end without a trailing newline.
async function* events(body, onProgress) {
  const decoder = new TextDecoder();
  let buffer = '', data = [];
  function line(s) {
    if (!s) { const payload = data.join('\n'); data = []; return payload || null; }
    if (s.startsWith('data:')) data.push(s.slice(5).replace(/^ /, ''));
    return null;
  }
  function* consume(final = false) {
    for (;;) {
      const i = buffer.search(/[\r\n]/);
      if (i < 0 || (!final && i === buffer.length - 1 && buffer[i] === '\r')) break;
      const s = buffer.slice(0, i), n = buffer[i] === '\r' && buffer[i + 1] === '\n' ? 2 : 1;
      buffer = buffer.slice(i + n);
      const p = line(s); if (p) yield p;
    }
    if (final) { if (buffer) line(buffer); buffer = ''; const p = line(''); if (p) yield p; }
  }
  for await (const chunk of body) {
    onProgress();
    buffer += decoder.decode(chunk, { stream: true });
    yield* consume();
  }
  buffer += decoder.decode(); yield* consume(true);
}

export function createOpenAI({ apiKey, fetch: fetchAPI = globalThis.fetch, router = false, url = router ? ROUTER_URL : URL, idleMs = 1_200_000 }) {
  return { stream(params, { promptTokens = 0 } = {}) {
    const emitter = new EventEmitter(), controller = new AbortController();
    let pending;
    emitter.abort = () => controller.abort();
    emitter.currentMessage = null;
    emitter.finalMessage = () => pending ||= (async () => {
      let response = { model: params.model, output: [], status: 'in_progress' };
      let idleTimer;
      const progress = () => {
        clearTimeout(idleTimer);
        idleTimer = setTimeout(() => controller.abort(error('The model stopped sending data for too long. Try again.', undefined, router)), idleMs);
      };
      try {
        progress();
        const r = await fetchAPI(url, {
          method: 'POST', signal: controller.signal, dispatcher,
          headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json', ...(router && { 'X-Title': 'pagebot' }) },
          body: JSON.stringify(responseParams(params, { router })),
        });
        progress();
        if (!r.ok) {
          const b = await r.json().catch(() => null);
          throw error(b?.error?.message || `${router ? 'OpenRouter' : 'OpenAI'} error ${r.status}`, r.status, router);
        }
        if (!r.body) throw interrupted(router);
        emitter.currentMessage = message(response, promptTokens, router);
        for await (const payload of events(r.body, progress)) {
          let ev;
          try { ev = JSON.parse(payload); } catch { throw error('The model provider sent an unreadable response. Try again.', undefined, router); }
          if (ev.response) response = { ...response, ...ev.response };
          if (ev.type === 'response.output_item.added' || ev.type === 'response.output_item.done') response.output[ev.output_index] = ev.item;
          if (ev.type === 'response.content_part.added') response.output[ev.output_index].content[ev.content_index] = ev.part;
          if (ev.type === 'response.output_text.delta' || ev.type === 'response.refusal.delta') {
            const part = response.output[ev.output_index].content[ev.content_index], field = ev.type === 'response.refusal.delta' ? 'refusal' : 'text';
            part[field] = (part[field] || '') + ev.delta;
            emitter.emit('text', ev.delta);
          }
          if (ev.type === 'response.web_search_call.in_progress') emitter.emit('streamEvent', { type: 'content_block_start', content_block: { type: 'server_tool_use', name: 'web_search' } });
          // Function arguments can be incomplete while streaming; parse them only when the response finishes.
          const snapshot = { ...response, output: response.output.filter(x => x && x.type !== 'function_call') };
          emitter.currentMessage = message(snapshot, promptTokens, router);
          if (ev.type === 'error' || ev.type === 'response.failed') throw error(ev.message || response.error?.message || 'The model provider could not finish this answer.', ev.status, router);
          if (ev.type === 'response.completed' || ev.type === 'response.incomplete') {
            const final = message(response, promptTokens, router);
            emitter.currentMessage = final;
            for (const b of final.content) emitter.emit('contentBlock', b);
            return final;
          }
        }
        throw interrupted(router);
      } catch (e) {
        if (controller.signal.aborted) throw controller.signal.reason;
        if (e.name === 'AbortError' || e.openai || e.router) throw e;
        throw Object.assign(interrupted(router), { cause: e });
      } finally { clearTimeout(idleTimer); }
    })();
    return emitter;
  } };
}
