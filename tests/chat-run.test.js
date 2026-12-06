import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { setTimeout as delay } from 'node:timers/promises';
import { test } from 'node:test';
import { createChatRun } from '../lib/chat-run.js';

class Response extends EventEmitter {
  frames = [];
  writeHead(status, headers) { this.status = status; this.headers = headers; this.headersSent = true; }
  flushHeaders() { this.flushed = true; }
  write(line) { assert.ok(!this.destroyed && !this.writableEnded); this.frames.push(JSON.parse(line)); }
  end() { this.writableEnded = true; this.emit('close'); }
  disconnect() { this.destroyed = true; this.emit('close'); }
}

function fixture(options = {}) {
  const lifecycle = [];
  const run = createChatRun({ id: 'run', owner: 'session', onCancel: () => lifecycle.push('cancel'), onExpire: () => lifecycle.push('expire'), ...options });
  return { run, lifecycle };
}

test('chat transport rotates and replays only unseen numbered events', async () => {
  const { run, lifecycle } = fixture({ rotationMs: 15, reconnectMs: 1_000 });
  const first = new Response();
  assert.equal(run.attach(first), true);
  assert.equal(first.status, 200);
  assert.equal(first.headers['Content-Type'], 'application/x-ndjson; charset=utf-8');
  assert.equal(first.flushed, true);
  run.emit({ t: 'd', v: 'First' });
  run.emit({ t: 'k' });
  await delay(40);
  assert.equal(first.writableEnded, true);
  assert.equal(first.listenerCount('close'), 0);
  assert.deepEqual(first.frames, [{ t: 'd', v: 'First', seq: 1 }, { t: 'k' }]);
  assert.deepEqual(lifecycle, []);

  run.emit({ t: 'act', id: 'approval' });
  const second = new Response();
  assert.equal(run.attach(second, 1), true);
  const newest = new Response();
  assert.equal(run.attach(newest, 2), true);
  assert.equal(second.writableEnded, true);
  assert.deepEqual(second.frames, [{ t: 'act', id: 'approval', seq: 2 }]);

  run.emit({ t: 'done' });
  run.finish();
  assert.equal(newest.writableEnded, true);
  assert.deepEqual(newest.frames, [{ t: 'done', seq: 3 }]);
  const replay = new Response();
  assert.equal(run.attach(replay, 1), true);
  assert.equal(replay.writableEnded, true);
  assert.deepEqual(replay.frames, [{ t: 'action-expired', seq: 2 }, { t: 'done', seq: 3 }]);
});

test('network disconnect cancels only after the reconnect window expires', async () => {
  const { run, lifecycle } = fixture({ reconnectMs: 20 });
  const response = new Response();
  run.attach(response);
  response.disconnect();
  assert.equal(run.canAttach(0), true);
  assert.deepEqual(lifecycle, []);
  await delay(45);
  assert.deepEqual(lifecycle, ['cancel', 'expire']);
  assert.equal(run.canAttach(0), false);
  assert.equal(run.attach(new Response()), false);
  run.stop();
  run.finish();
  assert.deepEqual(lifecycle, ['cancel', 'expire']);
});

test('explicit stop cancels once and the worker can still publish a terminal event', async () => {
  const { run, lifecycle } = fixture({ reconnectMs: 20 });
  const response = new Response();
  run.attach(response);
  run.emit({ t: 'act', id: 'approval' });
  run.stop();
  run.stop();
  assert.deepEqual(lifecycle, ['cancel']);
  const stopping = new Response();
  assert.equal(run.attach(stopping), true);
  assert.deepEqual(stopping.frames, [{ t: 'action-expired', seq: 1 }]);
  run.emit({ t: 'stopped' });
  run.finish();
  const terminal = new Response();
  assert.equal(run.attach(terminal, 1), true);
  assert.deepEqual(terminal.frames, [{ t: 'stopped', seq: 2 }]);
  await delay(45);
  assert.deepEqual(lifecycle, ['cancel', 'expire']);
});

test('replay consumes unavailable actions’ cursors without sending their input again', async () => {
  const { run } = fixture({ isActionPending: id => id !== 'completed' });
  const first = new Response();
  run.attach(first);
  const expired = { t: 'act', id: 'old', input: { value: 'old input' }, expiresAt: Date.now() + 15 };
  const pending = { t: 'act', id: 'new', input: { value: 'new input' }, expiresAt: Date.now() + 60_000 };
  const completed = { ...pending, id: 'completed' };
  run.emit(expired);
  run.emit(pending);
  run.emit(completed);
  assert.deepEqual(first.frames, [{ ...expired, seq: 1 }, { ...pending, seq: 2 }, { ...completed, seq: 3 }]);
  first.disconnect();
  await delay(35);
  const replay = new Response();
  assert.equal(run.attach(replay), true);
  assert.deepEqual(replay.frames, [{ t: 'action-expired', seq: 1 }, { ...pending, seq: 2 }, { t: 'action-expired', seq: 3 }]);
  run.finish();
});

test('reconnect rejects cursors whose events fell out of the bounded log', () => {
  const { run } = fixture();
  run.emit({ t: 'd', v: 'z'.repeat(3 * 1024 * 1024) });
  run.emit({ t: 'd', v: 'z'.repeat(2 * 1024 * 1024) });
  const expiredCursor = new Response();
  assert.equal(run.attach(expiredCursor, 0), false);
  assert.equal(expiredCursor.headersSent, undefined);
  assert.equal(run.canAttach(1), true);
  assert.equal(run.canAttach(3), false);
  assert.equal(run.canAttach(0.5), false);
  run.emit({ t: 'd', v: 'z'.repeat(5 * 1024 * 1024) });
  assert.equal(run.canAttach(2), false);
  assert.equal(run.canAttach(3), true);
  run.finish();
});
