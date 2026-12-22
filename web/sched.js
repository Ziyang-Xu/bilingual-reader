// Sched: the one place that decides WHEN background work runs (docs/refactor-2026-12.md).
// A classic script exposing window.Sched, loaded before app.js and book.js (like paper.js).
//
// Background work is anything that is not an answer to what the reader just did: reading the next page ahead, laying a picture
// on the card, painting a parchment, building the shelf. Each of these hitched a frame when it fell in the wrong moment (a page
// turning, the half second after it landed, a book on the move, the reader's hand on the keys). They used to wait each by a rule of
// its own; here is the one rule:
//
//   quiet()   no hold, no input in the last 700 ms, the last turn landed 1200 ms or more ago, and no guard (below) says busy
//   later()   a job is run only when quiet, one at a time, each in an idle slice of its own (requestIdleCallback; setTimeout where
//             there is none); the quietest moments go to the lowest prio number; a job keyed like one still queued replaces it
//   soon()    for what the NEXT turn waits on and costs the thread next to nothing (asking the server for the next page's pictures and
//             data): run a moment after the landing (60 ms), no hold being in hand, whatever the reader's hand does. A reader who turns
//             again within a second of a landing must find them there (they were, behind a quiet of 1200 ms, not: a flat turn)
//   hold()    a source of busyness announces itself: 'turn', 'open', 'resize' ...; the returned release() ends it (a hold that is
//             never let go is dropped after maxMs, with a warning: a forgotten release must not stop the reader's background for good)
//   guard()   a source that cannot announce its end (book.js's camera moves, the shelf being browsed): asked, every 250 ms, and
//             only while a job waits
//   redraw()  the desk's whole redraws: every ask of a frame is one draw in the next animation frame, none sooner than `gap` ms after
//             the last of its key; force draws at once (the leaf's own frame)
//
// Input (pointer, key, wheel, touch) and the landing of a turn (the 'turn:idle' event, app.js) are noted here and nowhere else.
(() => {
  if (window.Sched) return;
  const IN_MS = 700, LAND_MS = 1200, SOON_MS = 60, GUARD_MS = 250, SLICE_MS = 2000;
  const now = () => performance.now();
  const holds = new Map();                  // token -> { tag, at, max }
  const guards = [];
  const queue = [];                         // { key, f, prio, group, seq, ready }
  let lastInput = -Infinity, landedAt = -Infinity, seq = 0, holdSeq = 0;
  let timer = 0, slice = 0, sliceKind = '', running = null;
  const st = { run: 0, notQuiet: 0, late: 0, overlapped: 0, queued: 0, dropped: 0, longest: { ms: 0, key: '' }, redraws: 0, forced: 0, byKey: {} };

  for (const e of ['pointermove', 'pointerdown', 'keydown', 'wheel', 'touchstart']) {
    addEventListener(e, () => { lastInput = now(); }, { passive: true, capture: true });
  }
  addEventListener('turn:idle', () => { landedAt = now(); pump(); });
  if (typeof document !== 'undefined') {
    document.addEventListener('visibilitychange', () => { if (!document.hidden) pump(); });
  }

  function live() {                         // (the holds not run out)
    const t = now();
    for (const [k, h] of holds) if (t - h.at > h.max) { console.warn(`Sched: hold '${h.tag}' not let go of in ${h.max} ms, dropped`); holds.delete(k); }
    return holds.size;
  }
  const guarded = () => guards.some((g) => { try { return !!g(); } catch { return false; } });
  function quiet() {
    const t = now();
    return !live() && t - lastInput >= IN_MS && t - landedAt >= LAND_MS && !guarded();
  }
  // ms till a job may run (0: now; Infinity: a hold is in hand, release() will look again)
  function waitOf(job) {
    if (live()) return Infinity;
    const t = now();
    if (job.soon) return Math.max(0, landedAt + SOON_MS - t);
    const w = Math.max(lastInput + IN_MS, landedAt + LAND_MS) - t;
    return w > 0 ? w : guarded() ? GUARD_MS : 0;
  }
  function hold(tag, maxMs = 60000) {
    const k = ++holdSeq;
    holds.set(k, { tag, at: now(), max: maxMs });
    return () => { if (holds.delete(k)) pump(); };
  }
  const guard = (f) => { guards.push(f); };

  const order = (a, b) => a.prio - b.prio || a.seq - b.seq;
  function later(f, o = {}) {
    const key = o.key ?? `anon:${++seq}`, prio = o.prio ?? 5;
    const ex = queue.find((j) => j.key === key);
    // (asked for again before it ran: the newer job's code, the earlier of the two times, and what the newer says of its group and its hurry)
    if (ex) { ex.f = f; ex.prio = Math.min(ex.prio, prio); ex.group = o.group ?? ex.group; ex.ready = Math.min(ex.ready, now() + (o.delay || 0)); ex.soon = ex.soon || !!o.soon; queue.sort(order); }
    else { queue.push({ key, f, prio, group: o.group ?? '', seq: ++seq, ready: now() + (o.delay || 0), soon: !!o.soon }); queue.sort(order); st.queued++; }
    pump();
  }
  const afterQuiet = (f, o = {}) => later(f, { ...o, prio: 0 });
  const soon = (f, o = {}) => later(f, { ...o, prio: 0, soon: true });
  function cancelSlice() {
    if (!slice) return;
    if (sliceKind === 'idle' && window.cancelIdleCallback) cancelIdleCallback(slice);
    else clearTimeout(slice);
    slice = 0; sliceKind = '';
  }
  function drop(group) {
    for (let i = queue.length - 1; i >= 0; i--) if (queue[i].group === group) { queue.splice(i, 1); st.dropped++; }
    if (!queue.length) { cancelSlice(); clearTimeout(timer); timer = 0; }
  }

  // one job at a time, each in an idle slice: look at the queue when something changes (a job asked for, a hold let go of, a
  // landing) and, otherwise, when the next of the waits it is held by is over
  function pump() {
    if (running) return;
    if (!queue.length) { cancelSlice(); clearTimeout(timer); timer = 0; return; }
    if (slice && sliceKind === 'soon') return;
    clearTimeout(timer); timer = 0;
    const t = now();
    if (live()) {                           // (release() pumps again; a hold never let go of is run out at its own time, and looked at then)
      cancelSlice();
      const left = Math.min(...[...holds.values()].map((h) => h.at + h.max - t));
      timer = setTimeout(() => { timer = 0; pump(); }, Math.max(16, left + 5));
      return;
    }
    let job = null, wait = Infinity;
    for (const j of queue) {
      const w = Math.max(j.ready - t, waitOf(j));
      if (w <= 0) { job = j; break; }
      wait = Math.min(wait, w);
    }
    if (job) {
      if (slice) {
        if (!job.soon) return;              // (an idle slice is already pending; go() will pick the highest-priority ready job)
        cancelSlice();                      // (preempt a pending idle slice so a soon job never waits behind SLICE_MS)
      }
      const go = () => {
        slice = 0; sliceKind = '';
        const t2 = now();
        let pick = null;
        for (const j of queue) {
          if (Math.max(j.ready - t2, waitOf(j)) <= 0) { pick = j; break; }
        }
        if (!pick) {
          if (queue.some((j) => j.ready <= t2 && waitOf(j) > 0)) st.late++;
          return pump();
        }
        run(pick);
      };
      // (what is soon costs the thread next to nothing and is waited for: not left to an idle slice, which a desk drawn at every frame does not give
      // for as long as SLICE_MS)
      if (job.soon) { sliceKind = 'soon'; slice = setTimeout(go, 0); }
      else if (window.requestIdleCallback) { sliceKind = 'idle'; slice = requestIdleCallback(go, { timeout: SLICE_MS }); }
      else { sliceKind = 'timeout'; slice = setTimeout(go, 50); }
      return;
    }
    cancelSlice();
    timer = setTimeout(() => { timer = 0; pump(); }, Math.max(16, wait));
  }
  function run(job) {
    const i = queue.indexOf(job);
    if (i < 0) return pump();               // (dropped meanwhile)
    if (waitOf(job) > 0) { st.late++; return pump(); }   // (the slice came later than the quiet did: looked at again, not run)
    if (!job.soon && !quiet()) st.notQuiet++;      // (a check on waitOf: never, but for a job that is soon)
    queue.splice(i, 1);
    running = job;
    const h0 = holdSeq, t0 = now();
    const fin = () => {
      const ms = now() - t0;
      const kind = job.key.replace(/[:\d].*$/, '') || job.key, b = (st.byKey[kind] ||= { n: 0, ms: 0 });
      st.run++; b.n++; b.ms += ms;
      if (ms > st.longest.ms) st.longest = { ms: +ms.toFixed(1), key: job.key };
      if (holdSeq !== h0) st.overlapped++;  // (a hold began while it ran: only a job that waits on something can be caught so)
      running = null;
      pump();
    };
    let r;
    try { r = job.f(); } catch (e) { console.warn('Sched job', job.key, e); }
    if (r && typeof r.then === 'function') r.then(fin, fin); else fin();
  }

  // the desk's redraws
  const pending = new Map(), last = new Map();
  let raf = 0;
  function frame() {
    raf = 0;
    for (const [key, p] of [...pending]) {
      if (now() - (last.get(key) ?? -Infinity) < p.gap) continue;
      pending.delete(key); last.set(key, now()); st.redraws++;
      try { p.fn(); } catch (e) { console.warn('Sched redraw', e); }
    }
    if (pending.size) raf = requestAnimationFrame(frame);
  }
  function redraw(fn, force = false, o = {}) {
    const key = o.key ?? fn;
    if (force) { pending.delete(key); last.set(key, now()); st.forced++; fn(); return; }
    pending.set(key, { fn, gap: o.gap || 0 });
    if (!raf) raf = requestAnimationFrame(frame);
  }

  function stats() {
    return { run: st.run, longest: { ...st.longest }, notQuiet: st.notQuiet, late: st.late, overlapped: st.overlapped, queued: st.queued, waiting: queue.length,
      dropped: st.dropped, redraws: st.redraws, forced: st.forced, byKey: JSON.parse(JSON.stringify(st.byKey)) };
  }
  window.Sched = { hold, quiet, later, afterQuiet, soon, drop, redraw, guard, stats };
})();
