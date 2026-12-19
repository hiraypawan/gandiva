// Multi-strategy signaling transport for the online duel.
//
// Trystero 0.27's default entry only ships the Nostr strategy; when those public
// relays are slow or blocked the room never forms ("host/join does not work").
// Here every client joins the SAME room code over three independent strategies at
// once — Nostr (WebSocket relays), MQTT (public brokers) and BitTorrent (WebTorrent
// trackers) — and this module presents them as ONE virtual 1:1 peer:
//
//   * discovery: the first strategy that finds the opponent raises a single
//     virtual `onPeerJoin`; the opponent stays "present" while ANY strategy is
//     connected (a 1.2 s grace hides a channel blip that another strategy covers)
//   * messages: every action payload is enclosed in { __astra_i, d } and sent
//     over all connected channels; duplicates arriving on a second channel are
//     dropped by sequence number
//   * failures: a strategy whose relays are unreachable is skipped silently, the
//     others keep working; room-full / fatal errors are translated to status text
//
// The bundle is only downloaded when the player actually clicks PLAY ONLINE
// (duel.js is a dynamic import).

const STRATEGIES = [
  { name: 'nostr', label: 'Nostr relays', load: () => import('@trystero-p2p/nostr') },
  { name: 'mqtt', label: 'MQTT brokers', load: () => import('@trystero-p2p/mqtt') },
  { name: 'torrent', label: 'BitTorrent trackers', load: () => import('@trystero-p2p/torrent') },
];

const JOIN_GRACE_MS = 1200;    // peer lost one channel but may still hold another
const READY_TIMEOUT_MS = 12000; // max wait for the first strategy to be ready
const SEEN_MAX = 512;          // duplicate-detection window per action

export const STRATEGY_LABELS = STRATEGIES.map(s => s.label);

/**
 * Join `code` over every available signaling strategy and return a virtual Room
 * (subset of the Trystero Room API): makeAction, onPeerJoin, onPeerLeave,
 * onError, ready, leave, plus getConnectedStrategies() / allSettled.
 */
export function joinMultiRoom(baseCfg, code, opts = {}) {
  const rooms = [];                 // { name, label, room, ready, peers:Set, offs:[], actionUnsubs:Map }
  const joinHandlers = new Set();
  const leaveHandlers = new Set();
  const errorHandlers = new Set();
  const actions = new Map();       // namespace -> { seq, seen:Set, handlers:Set, senders:[] }
  let opponentPresent = false;
  let leaveTimer = 0;
  let readyResolved = false;

  const virtual = {
    peerId: 'opp',
    closed: false,
    getConnectedStrategies: () => rooms.filter(r => r.peers.size > 0).map(r => r.name),
    getReadyStrategies: () => rooms.filter(r => r.ready).map(r => r.name),
  };

  const totalPeers = () => rooms.reduce((n, r) => n + r.peers.size, 0);
  const emit = (set, arg) => { for (const h of [...set]) { try { h(arg); } catch { /* listener error */ } } };

  const emitJoin = () => {
    if (opponentPresent || virtual.closed) return;
    opponentPresent = true;
    clearTimeout(leaveTimer); leaveTimer = 0;
    emit(joinHandlers, { peerId: 'opp', userId: 'opp', roles: [] });
  };
  const scheduleLeave = () => {
    if (!opponentPresent || leaveTimer) return;
    leaveTimer = setTimeout(() => {
      leaveTimer = 0;
      if (virtual.closed || totalPeers() > 0) return;
      opponentPresent = false;
      emit(leaveHandlers, { peerId: 'opp', userId: 'opp' });
    }, JOIN_GRACE_MS);
  };
  const handleError = (err) => {
    if (virtual.closed) return;
    const c = err?.code;
    if (c === 'room-full' || c === 'banned') emit(errorHandlers, { ...err, code: c === 'banned' ? 'room-full' : c });
    // relay-failed / peer-connect-failed on ONE strategy is not fatal: the other
    // strategies may still connect. The lobby reports "no opponent" separately.
  };

  const deliver = (rec, msg, ctx) => {
    if (virtual.closed) return;
    let seq = null, payload = msg;
    if (msg && typeof msg === 'object' && !Array.isArray(msg) && typeof msg.__astra_i === 'number' && 'd' in msg) {
      seq = msg.__astra_i; payload = msg.d;
    }
    if (seq !== null) {
      if (rec.seen.has(seq)) return;       // arrived on a second strategy channel
      rec.seen.add(seq);
      if (rec.seen.size > SEEN_MAX) { const first = rec.seen.values().next().value; rec.seen.delete(first); }
    }
    const outCtx = { ...ctx, peerId: 'opp', userId: 'opp' };
    for (const h of [...rec.handlers]) { try { h(payload, outCtx); } catch { /* listener error */ } }
  };

  const attachAction = (r, namespace) => {
    const rec = actions.get(namespace);
    if (!rec || !r.room || r.actionUnsubs.has(namespace)) return;
    try {
      const act = r.room.makeAction(namespace);
      r.actionUnsubs.set(namespace, act.onMessage((msg, ctx) => deliver(rec, msg, ctx)));
      rec.senders.push((env) => act.send(env));
    } catch { /* strategy does not support actions */ }
  };

  // Join every strategy in parallel. A strategy that fails (missing chunk, blocked
  // relays, room full) never blocks the others.
  const starts = STRATEGIES.map(async (s) => {
    const rec = { name: s.name, label: s.label, room: null, ready: false, peers: new Set(), offs: [], actionUnsubs: new Map() };
    rooms.push(rec);
    if (virtual.closed) return;
    let mod;
    try { mod = await s.load(); } catch { return; }
    const cfg = { ...baseCfg };
    const relayUrls = opts.relays?.[s.name];
    if (Array.isArray(relayUrls) && relayUrls.length) cfg.relayConfig = { ...(cfg.relayConfig || {}), urls: relayUrls };
    let room;
    try { room = mod.joinRoom(cfg, code); } catch { return; }
    rec.room = room;
    try {
      rec.offs.push(room.onPeerJoin(({ peerId }) => {
        if (virtual.closed) return;
        rec.peers.add(peerId);
        emitJoin();
      }, { replay: true }));
      rec.offs.push(room.onPeerLeave(({ peerId }) => {
        rec.peers.delete(peerId);
        if (totalPeers() === 0) scheduleLeave();
      }));
      rec.offs.push(room.onError(handleError));
    } catch { /* listener wiring failed for this strategy */ }
    try {
      const ready = room.ready;
      if (ready && typeof ready.then === 'function') await ready;
      if (virtual.closed) return;
      rec.ready = true;
      for (const namespace of actions.keys()) attachAction(rec, namespace);
    } catch {
      rec.ready = false;
    }
  });

  virtual.makeAction = (namespace) => {
    let rec = actions.get(namespace);
    if (!rec) {
      rec = { seq: 0, seen: new Set(), handlers: new Set(), senders: [] };
      actions.set(namespace, rec);
      for (const r of rooms) attachAction(r, namespace);
    }
    return {
      send: (data) => {
        if (virtual.closed) return Promise.resolve();
        const envelope = { __astra_i: ++rec.seq, d: data };
        // broadcast over every connected strategy channel: built-in failover
        return Promise.all(rec.senders.map(fn => Promise.resolve().then(() => fn(envelope)).catch(() => {})))
          .then(() => undefined);
      },
      onMessage: (handler) => {
        rec.handlers.add(handler);
        return () => rec.handlers.delete(handler);
      },
    };
  };

  virtual.onPeerJoin = (handler, options) => {
    joinHandlers.add(handler);
    if (options?.replay && opponentPresent) {
      setTimeout(() => { if (opponentPresent && !virtual.closed) { try { handler({ peerId: 'opp', userId: 'opp', roles: [] }); } catch { /* */ } } }, 0);
    }
    return () => joinHandlers.delete(handler);
  };
  virtual.onPeerLeave = (handler) => { leaveHandlers.add(handler); return () => leaveHandlers.delete(handler); };
  virtual.onError = (handler) => { errorHandlers.add(handler); return () => errorHandlers.delete(handler); };

  virtual.leave = async () => {
    if (virtual.closed) return;
    virtual.closed = true;
    clearTimeout(leaveTimer);
    for (const r of rooms) {
      for (const off of r.offs) { try { off?.(); } catch { /* */ } }
      for (const off of r.actionUnsubs.values()) { try { off?.(); } catch { /* */ } }
      r.offs.length = 0; r.actionUnsubs.clear(); r.peers.clear();
      try { await r.room?.leave?.(); } catch { /* */ }
    }
    joinHandlers.clear(); leaveHandlers.clear(); errorHandlers.clear();
    for (const rec of actions.values()) { rec.handlers.clear(); rec.senders.length = 0; }
  };

  virtual.ready = new Promise((resolve) => {
    const done = () => { if (!readyResolved) { readyResolved = true; resolve(); } };
    const check = setInterval(() => {
      if (virtual.closed || rooms.some(r => r.ready)) { clearInterval(check); clearTimeout(tmo); done(); }
    }, 50);
    const tmo = setTimeout(() => { clearInterval(check); done(); }, opts.readyTimeout ?? READY_TIMEOUT_MS);
  });
  virtual.allSettled = Promise.allSettled(starts);
  return virtual;
}
