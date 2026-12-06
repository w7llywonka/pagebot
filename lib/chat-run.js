const REPLAY_BYTES = 4 * 1024 * 1024;
const HEADERS = {
  'Content-Type': 'application/x-ndjson; charset=utf-8',
  'Cache-Control': 'no-store, no-transform',
  'X-Accel-Buffering': 'no',
};

// The model and pending page action belong to the run. Each response is just
// a temporary connection to its ordered event log.
export function createChatRun({ id, owner, onCancel, onExpire, isActionPending = () => true, rotationMs = 600_000, reconnectMs = 90_000 }) {
  const replay = new Map();
  let seq = 0, bytes = 0, transport = null, expiry;
  let finished = false, stopped = false, expired = false;

  function detach(end) {
    if (!transport) return;
    const { res, close, timer } = transport;
    transport = null;
    clearTimeout(timer);
    res.off('close', close);
    if (end && !res.destroyed && !res.writableEnded) res.end();
  }

  function cancel() {
    if (stopped || finished) return;
    stopped = true;
    onCancel();
  }

  function expire() {
    expired = true;
    detach(true);
    replay.clear();
    bytes = 0;
    try { cancel(); } finally { onExpire(); }
  }

  function scheduleExpiry() {
    clearTimeout(expiry);
    expiry = setTimeout(expire, reconnectMs);
    expiry.unref();
  }

  function canAttach(after = 0) {
    const first = replay.keys().next().value ?? seq + 1;
    return !expired && Number.isSafeInteger(after) && after >= first - 1 && after <= seq;
  }

  function attach(res, after = 0) {
    if (!canAttach(after) || res.headersSent || res.destroyed || res.writableEnded) return false;
    detach(true);
    if (!finished && !stopped) clearTimeout(expiry);
    res.writeHead(200, HEADERS);
    res.flushHeaders();
    if (!finished) {
      const lost = end => {
        if (transport?.res !== res) return;
        detach(end);
        if (!stopped) scheduleExpiry();
      };
      const close = () => lost(false);
      const timer = setTimeout(() => lost(true), rotationMs);
      timer.unref();
      transport = { res, close, timer };
      res.once('close', close);
    }
    const now = Date.now();
    for (const [n, frame] of replay) {
      if (n <= after) continue;
      // A reconnect can arrive too late to act on the page. Keep the cursor
      // contiguous without giving the browser the old action to execute.
      const unavailable = frame.action && (finished || stopped || frame.action.expiresAt <= now || !isActionPending(frame.action.id));
      res.write(unavailable ? JSON.stringify({ t: 'action-expired', seq: n }) + '\n' : frame.line);
    }
    if (finished) res.end();
    return true;
  }

  function emit(event) {
    if (finished || expired) return;
    const keepalive = event.t === 'k';
    const line = JSON.stringify(keepalive ? event : { ...event, seq: ++seq }) + '\n';
    if (!keepalive) {
      const size = Buffer.byteLength(line);
      // If a frame is too large to keep by itself, older frames can't support
      // a complete replay either. The next attachment must have seen this one.
      while (replay.size && bytes + size > REPLAY_BYTES) {
        const first = replay.keys().next().value;
        bytes -= replay.get(first).size;
        replay.delete(first);
      }
      if (size <= REPLAY_BYTES) {
        const action = event.t === 'act' ? { id: event.id, expiresAt: Number.isFinite(event.expiresAt) ? event.expiresAt : Infinity } : null;
        replay.set(seq, { line, size, action });
        bytes += size;
      }
    }
    const res = transport?.res;
    if (res && !res.destroyed && !res.writableEnded) res.write(line);
  }

  function finish() {
    if (finished || expired) return;
    finished = true;
    detach(true);
    scheduleExpiry();
  }

  function stop() {
    if (finished || stopped || expired) return;
    scheduleExpiry();
    cancel();
  }

  scheduleExpiry();
  return { id, owner, canAttach, attach, emit, finish, stop };
}
