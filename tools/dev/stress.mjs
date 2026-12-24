// What the page does when something else happens in the middle of a turn (docs/refactor-2026-12.md, stage 2: the lifecycle must not stick):
// a window resize, Z (fill), the drawer, a jump by the contents list, and another book opened in the middle of a jump. Each: the turn asked for,
// the interruption a moment after, then how long till the lifecycle is idle again (it must be about the turn's own time, not the watchdog's
// 30 s) and whether anything threw. A deck is turned the same way (deck.js). Also a slide deck taken in the study (book.js openDeck: its volume drawn
// from the pile or a case, its sheets laid on the desk) from a book and from a deck, and interrupted half way: Escape, another book asked for,
// a resize, reduced motion, the slide's picture not to be had. And what is done to an open book by lamplight, filmed: no flash (TELL=1: each one's figures; FILM=dir: the frames of one that flashed). After each: no sheets in the scene, no class of the study left, nothing on the move.
//   BASE=http://127.0.0.1:8766 node tools/dev/stress.mjs
// env: BOOK (id:page, a book read in the model), OTHER (id the book switch goes to), DECK (id:page), PORT (9337), LIMIT (ms a lifecycle may take to
// settle, 6000), ONLY (comma: names of the cases)
// A headless Chrome of its own, killed by pid after. Exit code 1 if a case stuck or threw.
import fs from 'node:fs';
import { spawn } from 'node:child_process';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const BASE = process.env.BASE || 'http://127.0.0.1:8766';
if (/:8765\b/.test(BASE)) { console.error('stress: not the user\'s 8765'); process.exit(2); }
const PORT = +(process.env.PORT || 9337), LIMIT = +(process.env.LIMIT || 6000);
const [BOOK, PAGE] = (process.env.BOOK || 'der-zauberberg-0be246:12').split(':');
const OTHER = process.env.OTHER || 'ad1-6b3666';
const DECK2 = process.env.DECK2 || '2021-0d640a-print';        // (a second deck, for the desk while the first is read)
const [DECK, DECKP] = (process.env.DECK || '1011-84a533-print:3').split(':');
const SHELVED = process.env.SHELVED || '1907-rudyard-kipling-kim-447355-print';   // (a book of the cases, its pages on this machine)
const ONLY = (process.env.ONLY || '').split(',').filter(Boolean);
const W = 1511, H = 900;
// (a browser left from a run broken off answers on the port in the new one's stead, its old pages still drawing: every case then ran in it)
if (await fetch(`http://127.0.0.1:${PORT}/json/version`).then(() => true, () => false)) { console.error(`stress: port ${PORT} is taken (a browser left over? lsof -nP -iTCP:${PORT})`); process.exit(2); }
const prof = fs.mkdtempSync(`${process.env.TMPDIR || '/tmp'}/stressprof.`);
const chrome = spawn('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', ['--headless=new', '--mute-audio', `--remote-debugging-port=${PORT}`,
  '--force-device-scale-factor=1', `--user-data-dir=${prof}`, '--no-first-run',
  '--disable-features=BackForwardCache',                  // (each case navigates away and back: the page left, its 2 GB of textures kept, swapped the machine to a halt)
  'about:blank'], { stdio: 'ignore' });
for (const s of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(s, () => { chrome.kill('SIGKILL'); fs.rmSync(prof, { recursive: true, force: true }); process.exit(1); });
const GUARD = `(() => { const f = window.fetch.bind(window); window.fetch = (input, init = {}) => { const url = typeof input === 'string' ? input : input.url;
  const method = (init.method || (typeof input === 'object' && input.method) || 'GET').toUpperCase();
  if (method === 'POST' && /api\\/cards$/.test(url)) return Promise.resolve(new Response(JSON.stringify({ card: { ...JSON.parse(init.body), id: 't', box: 1, due: '2099-01-01', asked: [] }, new: true })));
  if (method !== 'GET' && method !== 'HEAD' && /(^|\\/)api\\//.test(url)) return Promise.resolve(new Response('{"ok":true,"id":"t"}', { status: 200, headers: { 'Content-Type': 'application/json' } }));
  // (the server away for a moment, as when it starts itself again: from, till, in ms of the page's life; or till __away)
  const [from, till] = (localStorage.getItem('stressAway') || '').split(',').map(Number), now = performance.now();
  if (now > from && now < till || now < (window.__away || 0)) { window.__lost = (window.__lost || 0) + 1; return Promise.reject(new TypeError('Failed to fetch')); }
  return f(input, init); }; })();`;
let con = [], bad = 0;
try {
  for (let i = 0; i < 60; i++) { try { await fetch(`http://127.0.0.1:${PORT}/json/version`); break; } catch { await sleep(200); } }
  const target = await (await fetch(`http://127.0.0.1:${PORT}/json/new?about:blank`, { method: 'PUT' })).json();
  const ws = new WebSocket(target.webSocketDebuggerUrl);
  let id = 0; const pend = new Map();
  const send = (method, params = {}) => new Promise((r) => { pend.set(++id, r); ws.send(JSON.stringify({ id, method, params })); });
  let film = null;                                       // (the frames as the browser shows them, while filmed)
  ws.onmessage = (m) => { const d = JSON.parse(m.data);
    if (d.method === 'Page.screencastFrame') { film?.push([d.params.metadata.timestamp, d.params.data]); send('Page.screencastFrameAck', { sessionId: d.params.sessionId }); return; }
    if (pend.has(d.id)) { pend.get(d.id)(d.result ?? { error: d.error }); pend.delete(d.id); return; }
    if (d.method === 'Runtime.exceptionThrown') con.push(`EXC ${(d.params.exceptionDetails.exception?.description || d.params.exceptionDetails.text).slice(0, 240)}`);
    if (d.method === 'Runtime.consoleAPICalled' && /error|warn/.test(d.params.type)) con.push(`${d.params.type} ${d.params.args.map((a) => a.value ?? a.description).join(' ').slice(0, 200)}`); };
  await new Promise((r) => { ws.onopen = r; });
  await send('Runtime.enable'); await send('Page.enable');
  await send('Page.addScriptToEvaluateOnNewDocument', { source: GUARD });
  const ev = async (e) => { const r = await send('Runtime.evaluate', { expression: e, awaitPromise: true, returnByValue: true }); return r.result?.value ?? r.exceptionDetails?.exception?.description; };
  const size = (w, h) => send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 0, mobile: false });
  const key = async (k, vk) => { for (const type of ['keyDown', 'keyUp']) await send('Input.dispatchKeyEvent', { type, key: k, code: k.length === 1 ? 'Key' + k.toUpperCase() : k, windowsVirtualKeyCode: vk }); };
  const open = async (book, page, away, sky = 'day') => {
    await size(W, H);
    await send('Page.navigate', { url: `${BASE}/data/books.json` }); await sleep(300);
    await ev(`localStorage.clear(); localStorage.setItem('studySky','${sky}'); localStorage.setItem('deskPile', ${JSON.stringify(JSON.stringify({ max: 8, list: [DECK, OTHER, DECK2].map((id) => ({ id, s: 0 })) }))}); ${away ? `localStorage.setItem('stressAway', '${away}');` : ''} 1`);
    await send('Page.navigate', { url: `${BASE}/#book=${book}&page=${page}` });
    await sleep(9000);
    // (the opening itself over too: on a busy machine it lasts longer than those 9 s, and a key pressed meanwhile does nothing)
    for (let i = 0; i < 150 && (await ev('S.turn.state !== "idle" || S.opening || !!window.BookAnim?.busy()')) !== false; i++) await sleep(200);
  };
  // (a voice for the reading aloud that says nothing: seven tenths of a second of silence, whatever is asked for)
  const mute = () => ev(`(() => { const rate = 8000, n = .7 * rate, b = new DataView(new ArrayBuffer(44 + n)), str = (o, t) => [...t].forEach((c, i) => b.setUint8(o + i, c.charCodeAt(0)));
        str(0, 'RIFF'); b.setUint32(4, 36 + n, true); str(8, 'WAVEfmt '); b.setUint32(16, 16, true); b.setUint16(20, 1, true); b.setUint16(22, 1, true); b.setUint32(24, rate, true);
        b.setUint32(28, rate, true); b.setUint16(32, 1, true); b.setUint16(34, 8, true); str(36, 'data'); b.setUint32(40, n, true); for (let i = 0; i < n; i++) b.setUint8(44 + i, 128);
        const f = window.fetch; window.fetch = (u, o) => (/api\\/speak/.test(u) ? Promise.resolve(new Response(b.buffer.slice(0), { status: 200 })) : f(u, o)); })()`);
  // (up into the study: a case that never got there tests nothing)
  const up = async () => {
    await key('s', 83);
    for (let i = 0; i < 150 && !(await ev('!!window.__bkState?.().browsing')); i++) await sleep(100);
    if (!(await ev('!!window.__bkState?.().browsing'))) throw new Error('the study did not open');
  };
  // (and there: the camera come to rest, what stands on the desk answering keys and presses; a busy machine takes longer than any fixed wait)
  const arrived = async () => { await up(); for (let i = 0; i < 200 && (await ev('!!window.__bkState().busy || !__bkDbg.shelf()?.holds?.length')); i++) await sleep(100); await sleep(700); };
  // the lifecycle's state, and what is left over of the turn
  const state = () => ev(`JSON.stringify({ st: S.turn.state, pend: S.turn.pend.size, turning: document.querySelectorAll(".row.turning").length, id: S.book.id, ui: S.ui, units: S.units.length, quiet: Sched.quiet(),
    held: !!window.__bkDbg?.shelf()?.items.some((i) => i.way?.hand), sheets: !!window.__bkState?.().sheets, busy: !!window.__bkState?.().busy, stage: window.__bkState?.().stage, browsing: !!window.__bkState?.().browsing,
    bits: [...document.querySelectorAll('.curl, .row .sheet')].filter((e) => e.matches('.curl') || e.style.clipPath || /^matrix/.test(e.style.transform) || (e.closest('.row.pair') && e.parentElement.children.length !== 2)).length,
    left: ['bk-hide', 'shelf-going', 'shelf', 'bk-wait'].filter((c) => document.body.classList.contains(c)) })`);
  // (the tissue, laid or not as it should be, and nothing of it still on its way)
  const laidRight = async (on) => { const t = await ev(`(() => { const t = __bkDbg.tissue; return [t.on(), t.moving(), t.at(), !!PREFS.tissue, document.body.classList.contains('tissue'), t.inAir()].join(); })()`), want = [on, false, on ? 1 : 0, on, on, false].join();
    if (t !== want) { bad++; console.log(`FAIL tissue: ${t}, not ${want}`); } };
  // (the study: opened from what is read, a deck of the pile or of a case picked out of what lies in it, and asked for)
  const picked = { id: null };
  const study = (where, ms = 0) => async () => {
    await up();
    for (let i = 0; i < 120 && !(await ev('!!window.__studyLook?.()?.settled')); i++) await sleep(100);
    picked.id = await ev(`(() => { const d = new Set(S.books.filter((b) => b.deck && b.pages.length).map((b) => b.id));
      const it = (window.__shelfItems?.() || []).filter((i) => d.has(i.id) && !i.gone && i.id !== S.book.id);
      return (it.find((i) => ${where === 'pile' ? 'i.desk >= 0' : 'i.desk < 0'}) || {}).id || null; })()`);
    if (!picked.id) throw new Error(`no deck on the ${where}`);
    await ev(`openBook(${JSON.stringify(picked.id)}); 1`);
  };
  // (a deck put away for the book id: each frame looked at, whether its sheets are there and its volume in the hand)
  const putAway = (id) => ev(`(() => { const w = window.__put = { on: 0, bare: null }; let had = false;
    const look = () => { const s = window.__bkState(), held = window.__bkDbg.shelf()?.items.some((i) => i.e.id === ${JSON.stringify(DECK)} && i.way?.hand);
      if (s.sheets) { w.on++; had = true; } else if (had) { had = false; w.bare = !held; }
      if (!w.end) requestAnimationFrame(look); };
    look(); openBook(${JSON.stringify(id)}, 1); return 1; })()`);
  const wentUnder = async (id) => {
    const w = JSON.parse(await ev('(() => { window.__put.end = 1; return JSON.stringify(window.__put); })()'));
    const lies = await ev(`window.__bkDbg.shelf().items.find((i) => i.e.id === ${JSON.stringify(DECK)}).desk?.rack || false`);
    if (!w.on || w.bare !== false || !lies) { console.log(`     put away for ${id}: sheets seen ${w.on} frames, gone bare ${w.bare}, in the slide ${lies}`); con.push('error: the deck was not put away in its volume'); }
  };
  const reduced = (on) => send('Emulation.setEmulatedMedia', { media: '', features: on ? [{ name: 'prefers-reduced-motion', value: 'reduce' }] : [] });
  const settle = async () => {
    const t0 = Date.now();
    while (Date.now() - t0 < 40000) { const s = JSON.parse(await state()); if (s.st === 'idle') return Date.now() - t0; await sleep(50); }
    return Infinity;
  };
  // what is done, filmed in real time: how far the window's brightness (its mean, 0..255) went out of what it was before and is after: a white flash, a
  // black one. (A drawer opened by lamplight once showed the bare white pages for a quarter of a second, and no still, nor any look at the state, told)
  const flash = async (go, ms) => {
    film = [];
    await send('Page.startScreencast', { format: 'jpeg', quality: 60, everyNthFrame: 1, maxWidth: 480, maxHeight: 300 });
    await sleep(150);
    await go(); await sleep(ms);
    await send('Page.stopScreencast');
    const frames = film.sort((a, b) => a[0] - b[0]); film = null;
    const mean = JSON.parse(await ev(`(async (l) => { const x = new OffscreenCanvas(16, 10).getContext('2d', { willReadFrequently: true }), out = [];
      for (const b of l) { const im = await createImageBitmap(await (await fetch('data:image/jpeg;base64,' + b)).blob(), { resizeWidth: 16, resizeHeight: 10, resizeQuality: 'high' });
        x.drawImage(im, 0, 0); im.close(); const d = x.getImageData(0, 0, 16, 10).data; let s = 0; for (let i = 0; i < d.length; i += 4) s += .299 * d[i] + .587 * d[i + 1] + .114 * d[i + 2]; out.push(s / 160); }
      return JSON.stringify(out); })(${JSON.stringify(frames.map((f) => f[1]))})`));
    const lo = Math.min(mean[0], mean.at(-1)), hi = Math.max(mean[0], mean.at(-1));
    const f = { up: 0, down: 0, upAt: 0, downAt: 0, n: mean.length, lo, hi, frames };
    mean.forEach((v, i) => { const t = Math.round((frames[i][0] - frames[0][0]) * 1000);
      if (v - hi > f.up) { f.up = v - hi; f.upAt = t; }
      if (lo - v > f.down) { f.down = lo - v; f.downAt = t; } });
    return f;
  };
  const pressed = (sel) => () => ev(`document.querySelector(${JSON.stringify(sel)}).click(); 1`);
  // [what, how long it takes, how much brighter than either end it may be, how much darker: a leaf in the air shows the window more paper or less, one
  // arrangement of the pages goes over into another through the table's dark, nothing else goes out of its ends]
  const LOOKS = {
    turn: [() => key('ArrowRight', 39), 2500, 20, 20], 'turn back': [() => key('ArrowLeft', 37), 2500, 20, 20],
    drawer: [() => ev('openDrawer("toc"); 1'), 1800, 5, 5], 'drawer shut': [() => ev('closeDrawer(); 1'), 1800, 5, 5],
    fill: [() => key('z', 90), 2200, 5, 5], 'fill off': [() => key('z', 90), 2200, 5, 5],
    'bar pinned': [pressed('#barPin'), 1500, 5, 5], 'bar let go': [pressed('#barPin'), 1500, 5, 5],
    'two spreads': [pressed('#layoutSeg button[data-v="lr"]'), 2500, 5, 90], 'spread on': [() => key('ArrowRight', 39), 2500, 20, 20], 'spread back': [() => key('ArrowLeft', 37), 2500, 20, 20],
    'as a list': [pressed('#modeSeg button[data-v="list"]'), 2500, 5, 90], 'on the page': [pressed('#modeSeg button[data-v="layout"]'), 2500, 5, 90],
    'one above the other': [pressed('#layoutSeg button[data-v="tb"]'), 2500, 5, 90], 'one book': [pressed('#layoutSeg button[data-v="single"]'), 2500, 5, 90],
    'traditional characters': [pressed('#hant'), 1800, 5, 5], 'simplified ones': [pressed('#hant'), 1800, 5, 5],
    'lamp out': [pressed('#lampOn'), 1500, 5, 5], 'lamp lit': [pressed('#lampOn'), 1500, 5, 5],
    'paper dimmed': [() => key('d', 68), 1500, 5, 5], 'paper black': [() => key('d', 68), 1500, 5, 5], 'paper light': [() => key('d', 68), 1500, 5, 5],
    // (a deck's sheet carried over the pile: two white sheets side by side on the way)
    // (up to the study and back to what is read: nothing on the way brighter than both)
    'to the study': [() => key('s', 83), 5000, 5, 90], 'back from it': [() => key('Escape', 27), 5000, 5, 90],
    'slide on': [() => key('ArrowRight', 39), 2500, 36, 20], 'slide back': [() => key('ArrowLeft', 37), 2500, 36, 20],
  };
  const noFlash = (w, h, names = Object.keys(LOOKS).filter((n) => !/^slide|study|back from/.test(n))) => async () => {
    if (w !== W) { await size(w, h); await sleep(3500); }
    for (let i = 0; i < 60 && !(await ev('document.body.classList.contains("bk-true")')); i++) await sleep(100);
    const bad_ = [];
    for (const n of names) {
      const [go, ms, up, down] = LOOKS[n], f = await flash(go, ms), ends = `${f.lo.toFixed(1)}..${f.hi.toFixed(1)}`;
      if (process.env.TELL) console.log(`     ${n}: ${ends}, +${f.up.toFixed(1)} at ${f.upAt} ms, -${f.down.toFixed(1)} at ${f.downAt} ms, ${f.n} frames`);
      if (process.env.FILM && (f.up > up || f.down > down)) {   // (what was seen, frame by frame)
        const d = `${process.env.FILM}/${n.replace(/ /g, '-')}-${w}-${Date.now() % 1e6}`;
        fs.mkdirSync(d, { recursive: true });
        f.frames.forEach(([t, b], i) => fs.writeFileSync(`${d}/${String(i).padStart(3, '0')}-${Math.round((t - f.frames[0][0]) * 1000)}.jpg`, Buffer.from(b, 'base64')));
      }
      if (f.up > up) bad_.push(`${n}: ${f.up.toFixed(0)} brighter than ${ends} at ${f.upAt} ms`);
      if (f.down > down) bad_.push(`${n}: ${f.down.toFixed(0)} darker than ${ends} at ${f.downAt} ms`);
      await sleep(400);
    }
    if (bad_.length) throw new Error('a flash: ' + bad_.join('; '));
  };
  const cases = {
    // (by lamplight, where a page without its light is a flash; in a window too narrow for the book and the drawer as well)
    'no-flash': { book: [BOOK, PAGE, '', 'night'], go: noFlash(W, H), then: () => {} },
    'no-flash-narrow': { book: [BOOK, PAGE, '', 'night'], go: noFlash(1000, 700, ['drawer', 'drawer shut', 'fill', 'fill off', 'turn']), then: () => {}, after: () => size(W, H) },
    'no-flash-deck': { book: [DECK, DECKP, '', 'night'], go: noFlash(W, H, ['drawer', 'drawer shut', 'slide on', 'slide back', 'to the study', 'back from it']), then: () => {} },
    'resize-mid-turn': { book: [BOOK, PAGE], go: () => key('ArrowRight', 39), then: () => size(1180, 760), after: () => size(W, H) },
    // (at other moments of the turn: while its pictures are waited for, its pages laid out, its leaf in the air)
    'resize-mid-turn-500': { book: [BOOK, PAGE], go: () => key('ArrowRight', 39), wait: 500, then: () => size(1180, 760), after: () => size(W, H) },
    'resize-mid-turn-900': { book: [BOOK, PAGE], go: () => key('ArrowRight', 39), wait: 900, then: () => size(1180, 760), after: () => size(W, H) },
    'resize-mid-turn-1300': { book: [BOOK, PAGE], go: () => key('ArrowRight', 39), wait: 1300, then: () => size(1180, 760), after: () => size(W, H) },
    // (the list beside the page: scrolled, the sentence in the middle and its translation stay level; one picked out in the list stays in sight)
    'list-level': { book: [BOOK, PAGE], go: async () => {
      await size(1300, 600); await sleep(2500); await pressed('#modeSeg button[data-v="list"]')(); await sleep(2500); await settle();
      const off = await ev(`(async () => { const L = document.getElementById('left'), wait = (ms) => new Promise((r) => setTimeout(r, ms)), out = [], r = L.scrollHeight - L.clientHeight;
        if (r < 60) return 'the page does not scroll';
        for (const t of [.3, .6, 1]) { L.scrollTop = r * t; await wait(400);
          const line = t * L.clientHeight, at = [...S.zh.keys()].map((f) => listAt(f)).filter(Boolean).map(([a, b]) => [a - L.scrollTop, b - document.getElementById('right').scrollTop]);
          const [a, b] = at.reduce((m, v) => (Math.abs(v[0] - line) < Math.abs(m[0] - line) ? v : m)); if (Math.abs(a - b) > 60 && Math.abs(a - line) < 160) out.push('at ' + t + ' ' + Math.round(a) + ' beside ' + Math.round(b)); }
        const f = [...S.zh.keys()].find((g) => { const y = listAt(g)?.[1] - document.getElementById('right').scrollTop; return y > 80 && y < 400; });
        pin(f, 'page'); await wait(1200);
        const y = listAt(f)[1] - document.getElementById('right').scrollTop; if (!(y > 0 && y < 560)) out.push('the one picked out went to ' + Math.round(y));
        return out.join('; '); })()`);
      if (off) throw new Error(off); }, then: () => {}, after: () => size(W, H) },
    // (two spreads: the leaf's back is the next left page itself; turned on and back before it is down, every page is to be whole and in its place)
    'spreads-turned-mid-turn': { book: [BOOK, PAGE], go: async () => { await pressed('#layoutSeg button[data-v="lr"]')(); await sleep(2500); await settle(); await key('ArrowRight', 39); }, wait: 700,
      then: async () => { for (const [k, c] of [['ArrowRight', 39], ['ArrowLeft', 37], ['ArrowLeft', 37], ['ArrowRight', 39], ['ArrowLeft', 37]]) { await key(k, c); await sleep(420); } } },
    'fill-mid-turn': { book: [BOOK, PAGE], go: () => key('ArrowRight', 39), then: () => key('z', 90), after: () => key('z', 90) },
    'drawer-mid-turn': { book: [BOOK, PAGE], go: () => key('ArrowRight', 39), then: () => ev('openDrawer("toc"); 1'), after: () => ev('closeDrawer?.(); 1') },
    'contents-jump-mid-turn': { book: [BOOK, PAGE], go: () => key('ArrowRight', 39), then: () => ev('go(S.book.id, S.units[Math.min(S.units.length - 1, S.ui + 20)][0], null); 1') },
    'jump-then-other-book': { book: [BOOK, PAGE], go: () => ev('turnTo(Math.min(S.units.length - 1, S.ui + 15)); 1'), wait: 500, then: () => ev(`openBook(${JSON.stringify(OTHER)}, 1); 1`), expect: OTHER },
    // (a book of the second case, and of the third, asked for from the reader: brought from where it stands; book.js tells if it leaps)
    ...Object.fromEntries((process.env.FAR || '1907-rudyard-kipling-kim-447355-print').split(',').map((id, i) => [`book-of-a-far-case${i || ''}`, { book: [BOOK, PAGE],
      go: () => ev(`openBook(${JSON.stringify(id)}, 1); 1`), wait: 500, then: () => {}, expect: id }])),
    'deck-resize-mid-turn': { book: [DECK, DECKP], go: () => key('ArrowRight', 39), wait: 150, then: () => size(1180, 760), after: () => size(W, H) },
    'deck-resize-mid-turn-40': { book: [DECK, DECKP], go: () => key('ArrowRight', 39), wait: 40, then: () => size(1180, 760), after: () => size(W, H) },
    'deck-resize-mid-turn-300': { book: [DECK, DECKP], go: () => key('ArrowRight', 39), wait: 300, then: () => size(1180, 760), after: () => size(W, H) },
    'deck-contents-jump-mid-turn': { book: [DECK, DECKP], go: () => key('ArrowRight', 39), wait: 150, then: () => ev('go(S.book.id, S.units[S.units.length - 1][0], null); 1') },
    'deck-other-book': { book: [DECK, DECKP], go: () => key('ArrowRight', 39), wait: 200, then: () => ev(`openBook(${JSON.stringify(OTHER)}, 1); 1`), expect: OTHER },
    // (a deck put away for a book of the pile, of a case, from the reader and from the study: its sheets go under its volume, not of themselves, and
    // that into the slide; another asked for, or the window changed, half way)
    'deck-put-away': { book: [DECK, DECKP], go: () => putAway(OTHER), wait: 200, then: () => {}, after: () => wentUnder(OTHER), expect: OTHER },
    'deck-put-away-case': { book: [DECK, DECKP], go: () => putAway(SHELVED), wait: 200, then: () => {}, after: () => wentUnder(SHELVED), expect: SHELVED },
    'deck-put-away-study': { book: [DECK, DECKP], go: async () => { await up(); await putAway(OTHER); }, wait: 200, then: () => {}, after: () => wentUnder(OTHER), expect: OTHER },
    'deck-put-away-study-case': { book: [DECK, DECKP], go: async () => { await up(); await putAway(SHELVED); }, wait: 200, then: () => {}, after: () => wentUnder(SHELVED), expect: SHELVED },
    'deck-put-away-other-mid': { book: [DECK, DECKP], go: () => putAway(OTHER), wait: 1100, then: () => ev(`openBook(${JSON.stringify(SHELVED)}, 1); 1`), expect: SHELVED },
    'deck-put-away-other-late': { book: [DECK, DECKP], go: () => putAway(OTHER), wait: 2100, then: () => ev(`openBook(${JSON.stringify(SHELVED)}, 1); 1`), expect: SHELVED },
    'deck-put-away-resize-mid': { book: [DECK, DECKP], go: () => putAway(OTHER), wait: 1300, then: () => size(1180, 760), after: () => size(W, H), expect: OTHER },
    // (one drawn out of the slide and open since: it stands there no more, and shown again it is in its case)
    'slide-place-forgotten': { book: [BOOK, PAGE], go: async () => {
      const at = await ev(`(() => { const s = window.__bkDbg.shelf(), it = s.items.find((i) => i.e.id === ${JSON.stringify(DECK)}); if (!it?.desk) return 'the deck is not on the desk';
        s.slide(it, it.m.D + 12); s.setDesk([], { animate: true, keep: it.e.id }); s.hide(it.e.id); s.setDesk([]); s.hide(it.e.id, false);
        const at = it.desk ? 'still in the slide' : ''; s.setDesk(Desk.list()); return at; })()`);
      if (at) throw new Error(at);
    }, wait: 200, then: () => {} },
    // (a deck taken in the study)
    'study-deck-pile': { book: [BOOK, PAGE], go: study('pile'), wait: 200, then: () => {}, expect: () => picked.id },
    'study-deck-case': { book: [BOOK, PAGE], go: study('case'), wait: 200, then: () => {}, expect: () => picked.id },
    'study-deck-from-deck-pile': { book: [DECK, DECKP], go: study('pile'), wait: 200, then: () => {}, expect: () => picked.id },
    'study-deck-from-deck-case': { book: [DECK, DECKP], go: study('case'), wait: 200, then: () => {}, expect: () => picked.id },
    'study-deck-escape-mid': { book: [BOOK, PAGE], go: study('pile'), wait: 6500, then: () => key('Escape', 27), expect: () => picked.id },
    'study-deck-case-escape-mid': { book: [BOOK, PAGE], go: study('case'), wait: 8600, then: () => key('Escape', 27), expect: () => picked.id },
    'study-deck-other-mid': { book: [BOOK, PAGE], go: study('pile'), wait: 6500, then: () => ev(`openBook(${JSON.stringify(OTHER)}, 1); 1`), expect: OTHER },
    'study-deck-case-other-mid': { book: [DECK, DECKP], go: study('case'), wait: 3500, then: () => ev(`openBook(${JSON.stringify(OTHER)}, 1); 1`), expect: OTHER },
    'study-deck-resize-mid': { book: [BOOK, PAGE], go: study('pile'), wait: 6500, then: () => size(1180, 760), after: () => size(W, H), expect: () => picked.id },
    'study-deck-case-resize-mid': { book: [BOOK, PAGE], go: study('case'), wait: 8600, then: () => size(1180, 760), after: () => size(W, H), expect: () => picked.id },
    'study-deck-from-deck-resize-mid': { book: [DECK, DECKP], go: study('case'), wait: 3500, then: () => size(1180, 760), after: () => size(W, H), expect: () => picked.id },
    'study-deck-reduced-motion': { book: [BOOK, PAGE], go: async () => { await reduced(true); await study('pile')(); }, wait: 200, then: () => {}, after: () => reduced(false), expect: () => picked.id },
    // (a book taken from a case while another lies open: brought along in the hand, book.js bringAlong. Asked for another, the window changed,
    // hurried: as it is drawn out, on its way down, laid down while the other is put away, lying there while its pages are set)
    ...Object.fromEntries([['', 200], ['-other-600', 600, 'other'], ['-other-2500', 2500, 'other'], ['-other-4600', 4600, 'other'], ['-other-6000', 6000, 'other'],
      ['-resize-600', 600, 'size'], ['-resize-2500', 2500, 'size'], ['-resize-4600', 4600, 'size'], ['-resize-5800', 5800, 'size'], ['-escape-2500', 2500, 'esc'],
    ].map(([n, wait, what]) => [`study-book${n}`, { book: [BOOK, PAGE], go: async () => {
      await up();
      if (!(await ev(`BookAnim.choose(${JSON.stringify(SHELVED)})`))) throw new Error('the book is not on the shelf');
      for (let i = 0; i < 200 && (await ev('!!window.__bkState?.().browsing')); i++) await sleep(50);
    }, wait, then: () => (what === 'other' ? ev(`openBook(${JSON.stringify(OTHER)}, 1); 1`) : what === 'size' ? size(1180, 760) : what === 'esc' ? key('Escape', 27) : 0),
      after: () => size(W, H), expect: what === 'other' ? OTHER : SHELVED }])),
    // (one walks back from the desk through the study: the frame drawn on the way is the picture one would stand still before, nothing of the frames
    // before it dragged along. The town out of the window once was, drawn as it stands from the desk and laid over itself as if it did not move)
    'walked-through': { book: [BOOK, PAGE], go: async () => {
      await send('Emulation.setDeviceMetricsOverride', { width: W, height: H, deviceScaleFactor: 2, mobile: false }); await sleep(1500);
      await up(); await sleep(2500); await ev(`document.querySelector('.sh-places button[data-i="-1"]').click(); 1`); await sleep(1500);
      for (let i = 0; i < 100 && !(await ev('!!window.__studyLook?.()?.settled')); i++) await sleep(100);
      const off = await ev(`(() => { const D = __bkDbg, gl = D.R().gl, src = gl.domElement, raf = window.requestAnimationFrame, N = 50; let far = 0;
        window.requestAnimationFrame = () => 0;
        window.__eyeAt = (st, org) => { const eye = st.eye.clone(); eye.y += far / org.w; return { ...st, eye }; };
        const town = () => { const c = document.createElement('canvas'); c.width = src.width >> 2; c.height = src.height >> 2; const x = c.getContext('2d', { willReadFrequently: true });
          x.imageSmoothingQuality = 'high'; x.drawImage(src, 0, 0, c.width, c.height); return x.getImageData(c.width * .42 | 0, c.height * .47 | 0, c.width * .13 | 0, c.height * .05 | 0).data; };
        for (let i = 0; i <= N; i++) { far = (1 - i / N) * 1100; D.frame(); }
        const on = town(); for (let i = 0; i < 40; i++) D.frame(); const at = town();
        window.__eyeAt = null; window.requestAnimationFrame = raf;
        let d = 0, m = 0, q = 0; for (let i = 0; i < at.length; i++) { d += Math.abs(on[i] - at[i]); m += at[i]; q += at[i] * at[i]; }
        const n = at.length; return JSON.stringify([d / n * 4 / 3, Math.sqrt(q / n - (m / n) ** 2)]); })()`);
      const [d, rich] = JSON.parse(off); if (process.env.TELL) console.log(`     walked-through: off by ${d.toFixed(1)} (a picture that varies by ${rich.toFixed(0)})`);
      if (rich < 15) throw new Error(`nothing to see out of the window (${rich.toFixed(1)})`);
      if (d > 6) throw new Error(`the town out of the window dragged along: off by ${d.toFixed(1)}`);
      await key('Escape', 27);
    }, wait: 3000, then: () => {}, after: () => size(W, H) },
    // (the field glass on the balcony: raised, put down on its way up, the window changed while one looks through it, another book asked for then;
    // and the study left with it at the eyes)
    ...Object.fromEntries([['', 2600, () => {}], ['-back-300', 300, () => key('Escape', 27)], ['-back-900', 900, () => key('Escape', 27)], ['-resize', 2600, () => size(1180, 760)], ['-leave-700', 700, () => {}], ['-other', 2600, 'other']]
      .map(([n, wait, what]) => [`study-glass${n}`, { book: [BOOK, PAGE], go: async () => {
        const look = async () => JSON.parse(await ev('JSON.stringify((({ view, lifted, settled }) => ({ view, lifted, settled, black: !document.querySelector(".sh-cups").hidden }))(__studyLook()))'));
        const rest = async (v) => { for (let i = 0; i < 100; i++) { const l = await look(); if (l.settled && l.view === v) return l; await sleep(100); } throw new Error(`never at ${v}: ${JSON.stringify(await look())}`); };
        const press = (sel) => ev(`document.querySelector(${JSON.stringify(sel)}).click(); 1`);
        await up(); await rest('desk'); await press('.sh-places button[data-i="-2"]'); await rest('balcony');
        await key('Enter', 13); await sleep(wait);
        const up_ = await look(); if (wait > 2000 && !(up_.view === 'glass' && up_.lifted === 1 && up_.black)) throw new Error(`not looked through: ${JSON.stringify(up_)}`);
        if (what === 'other') { await ev(`openBook(${JSON.stringify(OTHER)}, 1); 1`); return; }
        await what();
        if (/back/.test(n)) { const l = await rest('balcony'); await sleep(200); if ((await look()).black || l.lifted) throw new Error('its black left over'); }
        if (/resize/.test(n)) { await sleep(2500); const l = await rest('glass'); if (l.lifted !== 1 || !l.black) throw new Error(`lost with the window's size: ${JSON.stringify(l)}`); }
        await press('.sh-back');
        for (let i = 0; i < 200 && (await ev('!!window.__bkState?.().browsing')); i++) await sleep(50);
      }, wait: 200, then: () => {}, after: () => size(W, H), expect: what === 'other' ? OTHER : BOOK }])),
    // (the server away for a moment, web/patient.js: while the page loads, and a book then taken in the study; and in the middle of a change of books)
    'server-away-loading': { book: [BOOK, PAGE, '700,3200'], go: async () => {
      if (!(await ev('window.__lost'))) throw new Error('nothing was asked for while the server was away');
      await up();
      if (!(await ev(`BookAnim.choose(${JSON.stringify(SHELVED)})`))) throw new Error('the book is not on the shelf');
    }, wait: 3000, then: () => {}, expect: SHELVED, whole: true },
    'server-away-changing': { book: [BOOK, PAGE], go: () => ev(`window.__away = performance.now() + 5000; openBook(${JSON.stringify(OTHER)}, 1); 1`), wait: 5000,
      then: async () => { if (!(await ev('window.__lost'))) throw new Error('nothing was asked for while the server was away'); }, expect: OTHER, whole: true },
    // (the tissue over the translation: pointed at, a sentence is pressed down and no other; something else done while the sheet is still in the air, it is
    // as asked for in the end, and no sheet left hanging)
    'tissue-pressed': { book: [BOOK, PAGE], go: () => key('v', 86), wait: 1600, then: async () => {
      const [f, x, y] = await ev(`(() => { const f = [...S.zh.keys()].find((k) => S.zh.get(k)[0].textContent.length > 20), r = S.zh.get(f)[0].getClientRects()[0]; return [f, r.left + r.width / 2, r.top + r.height / 2]; })()`);
      await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y }); await sleep(600);
      const got = await ev(`(() => { const p = __bkDbg.tissue.pressed(); return [Tissue.on(), Tissue.held().size, Tissue.held().has(${JSON.stringify(f)}), p, document.querySelectorAll('.sent.pressed').length > 0].join(); })()`);
      if (got !== 'true,1,true,1,true') { bad++; console.log(`FAIL tissue-pressed: ${got}`); } }, after: () => laidRight(true) },
    'tissue-lifted-mid-lay': { book: [BOOK, PAGE], go: () => key('v', 86), wait: 420, then: () => key('v', 86), after: () => laidRight(false) },
    'tissue-turn-mid-lay': { book: [BOOK, PAGE], go: () => key('v', 86), wait: 420, then: () => key('ArrowRight', 39), after: () => laidRight(true) },
    'tissue-laid-mid-turn': { book: [BOOK, PAGE], go: () => key('ArrowRight', 39), wait: 500, then: () => key('v', 86), after: () => laidRight(true) },
    'tissue-other-book-mid-lay': { book: [BOOK, PAGE], go: () => key('v', 86), wait: 420, then: () => ev(`openBook(${JSON.stringify(OTHER)}, 1); 1`), after: () => laidRight(true), expect: OTHER },
    'tissue-study-mid-lay': { book: [BOOK, PAGE], go: () => key('v', 86), wait: 420, then: async () => { await key('s', 83); await sleep(4200); await key('Escape', 27); }, after: () => laidRight(true) },
    // (a word of a sentence picked out written on a card, and it put away; the study gone to with one still open)
    'word-card': { book: [BOOK, PAGE], go: async () => {
      const f = await ev('[...S.zh.keys()].find((k) => (S.sent.get(k)?.en || "").length > 40)'); await ev(`pin(${JSON.stringify(f)}); 1`); await sleep(300); await key('w', 87); await sleep(700);
      const got = await ev(`(async () => { const c = document.getElementById('wordCard'), r = c.getBoundingClientRect(), b = c.querySelector('button.wc-w'); if (c.hidden || !b || r.top < 0 || r.bottom > innerHeight || r.right > innerWidth) return 'not on the desk ' + JSON.stringify(r);
        b.click(); c.querySelector('.wc-zh').value = 'x'; c.querySelector('[data-a=keep]').click(); await new Promise((r) => setTimeout(r, 500)); const k = Cards.list().find((x) => x.id === 't'); return [k?.w === b.textContent, k?.zh, c.classList.contains('kept')].join(); })()`);
      if (got !== 'true,x,true') throw new Error(got); await sleep(2400); if (!(await ev('document.getElementById("wordCard").hidden'))) throw new Error('the card stays');
      await key('w', 87); }, wait: 300, then: async () => { await key('s', 83); await sleep(4200); if (await ev('Cards.open()')) { bad++; console.log('FAIL word-card: still there in the study'); } await key('Escape', 27); } },
    // (the postcard: written, turned over and back half way, a name put on it, its picture; the word card put away for it; a page turned under it; off to the study with it up)
    'postcard': { book: [BOOK, PAGE], go: async () => {
      const f = await ev('[...S.zh.keys()].find((k) => (S.sent.get(k)?.en || "").length > 40)'), card = () => ev(`JSON.stringify({ open: Postcard.open(), side: Postcard.state().side, a: Math.round(Postcard.state().angle) })`).then(JSON.parse), want = (what, ok, got) => { if (!ok) throw new Error(`${what}: ${JSON.stringify(got)}`); };
      await ev(`pin(${JSON.stringify(f)}); 1`); await sleep(300); await key('w', 87); await sleep(500); await key('k', 75); await sleep(1500);
      let c = await card(); want('up, the word card away', c.open && c.side === 0 && !(await ev('Cards.open()')), c);
      await ev('Postcard.turn(); 1'); await sleep(300); await ev('Postcard.turn(); 1'); await sleep(250); await ev('Postcard.turn(); 1'); await sleep(1100); c = await card(); want('its face up', c.side === 1 && c.a === 180, c);
      const pic = await ev(`(() => { const i = document.querySelector('#postCard .pc-to'), dark = () => { const x = Postcard.picture().getContext('2d').getImageData(262, 410, 900, 56).data; let n = 0; for (let k = 0; k < x.length; k += 4) if (x[k] < 120) n++; return n; }; const a = dark(); i.value = 'Hans Castorp'; i.dispatchEvent(new Event('input')); return [a, dark(), Postcard.picture().width]; })()`);
      want('a clean line, then a name on it', pic[0] < 400 && pic[1] > pic[0] + 1500 && pic[2] === 1464, pic);
      await key('ArrowRight', 39); await sleep(250); want('away as the page turns', !(await ev('Postcard.open()')), 0); await sleep(1600);
      await ev(`pin([...S.zh.keys()].find((k) => (S.sent.get(k)?.en || "").length > 40)); 1`); await key('k', 75); await sleep(900); }, wait: 0,
    then: async () => { await key('s', 83); await sleep(4200); if (await ev('Postcard.open()')) { bad++; console.log('FAIL postcard: still there in the study'); } await key('Escape', 27); } },
    // (read aloud, each sentence .7 s of silence: from the head of the page; held, the page turned by hand while held, let go; from a picked sentence;
    // over the page's end; on into the study and through a page's end there, and back at the book it is opened where the voice is; another book: it stops)
    'read-aloud': { book: [BOOK, PAGE], go: async () => {
      await mute();
      const st = async () => JSON.parse(await ev('JSON.stringify({ ...Phonograph.state(), said: S.said || null, open: S.ui, blue: document.querySelectorAll(".marks .blue path").length })'));
      const until = async (what, f, ms = 9000) => { const t0 = Date.now(); let q; do { q = await st(); if (f(q)) return q; await sleep(100); } while (Date.now() - t0 < ms); bad++; console.log(`FAIL read-aloud ${what}: ${JSON.stringify(q)}`); return q; };
      await key('l', 76); const a = await until('the second sentence, underlined', (q) => q.i === 1 && q.said === q.f && q.blue > 0);
      await key('l', 76); const h = await st(); await sleep(1500); await until('held', (q) => q.state === 'held' && q.i === h.i, 300);
      await key('ArrowRight', 39); await sleep(2500); await until('held at the next page', (q) => q.state === 'held' && q.ui === a.ui + 1 && q.i === 0);
      await key('l', 76); await until('goes on there', (q) => q.state === 'on' && q.i >= 1);
      await ev('pin(S.order.at(-1)); 1'); await key('l', 76); await until('from the picked one', (q) => q.i === q.n - 1 && q.said === q.f);
      await until('over the page', (q) => q.ui === a.ui + 2 && q.open === q.ui && q.said === q.f && q.blue > 0);
      await key('s', 83); await sleep(3500); await ev('Phonograph.jump(500); 1'); await until('on in the study', (q) => q.ui === a.ui + 3 && q.open === a.ui + 2 && q.state === 'on');
      await key('Escape', 27); await sleep(3500); await until('the book opened at it', (q) => q.open === q.ui && q.said === q.f && q.blue > 0, 12000);
      await key('Escape', 27); await until('stopped', (q) => q.state === 'off' && !q.said && !q.blue, 600); }, wait: 300, then: async () => {} },
    // (the gramophone in the corner: pressed on its horn, the record goes round; pressed again, it comes to rest; another book, another label)
    'gramophone': { book: [BOOK, PAGE], go: async () => {
      await mute(); await arrived();
      const G = '__bkDbg.shelf().chamber.gramophone', q = async () => JSON.parse(await ev(`JSON.stringify({ a: ${G}.angle(), label: ${G}.label(), title: S.book.title, ...Phonograph.state() })`));
      const want = (what, ok, got) => { if (!ok) throw new Error(`${what}: ${JSON.stringify(got)}`); };
      // (the middle of its horn's mouth, in the window)
      const at = JSON.parse(await ev(`(() => { const [x, y, w] = __bkDbg.shelf().seen(700, 820, 250); return JSON.stringify([x / w, y / w]); })()`));
      const press = async () => { await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: at[0], y: at[1] }); for (const type of ['mousePressed', 'mouseReleased']) await send('Input.dispatchMouseEvent', { type, x: at[0], y: at[1], button: 'left', clickCount: 1 }); };
      let a = await q(); want('at rest, its label the open book', a.label === a.title && a.state === 'off', a);
      await press(); for (let i = 0; i < 60 && !(await q()).speed; i++) await sleep(100);
      a = await q(); await sleep(900); let b = await q(); want('going round', a.state === 'on' && a.a !== b.a, [a, b]);
      await press(); await sleep(900); a = await q(); await sleep(500); b = await q(); want('come to rest', b.state === 'held' && a.a === b.a, [a, b]);
      await key('Escape', 27); await sleep(3000); }, wait: 300, then: async () => {} },
    // (the box of cards: opened, shut half way, opened; a card asked, answered, the box shut with the next one up; a compartment looked through, a card
    // taken out; gone back to reading with a card in the air. The cards are the test's own, nothing asked of the server)
    'word-box': { book: [BOOK, PAGE], go: async () => {
      await ev(`(() => { let list = [1, 1, 2, 5, 1].map((box, i) => ({ id: 'c' + i, w: 'Wort' + i, lemma: 'Wort' + i, zh: 'x', de: 'Ein Wort' + i + ' steht da.', tr: 'y', book: S.book.id, page: 7, box, due: i < 4 ? '2026-01-01' : '2026-02-01', added: '2026-01-01', asked: [] })), today = '2026-01-02';
        const said = () => document.dispatchEvent(new CustomEvent('cardschange'));
        Object.assign(Cards, { list: () => list, today: () => today, load: async () => list, due: () => list.filter((c) => c.due <= today),
          answer: async (id, ok) => { const c = list.find((x) => x.id === id); c.box = ok ? Math.min(6, c.box + 1) : 1; c.due = '2026-02-02'; said(); return c; }, drop: async (id) => { list = list.filter((c) => c.id !== id); said(); return true; } }); return 1; })()`);
      await arrived();
      const box = '__bkDbg.shelf().holds.find((h) => h.id === "cards")', tell = async () => JSON.parse(await ev(`JSON.stringify(${box}.probe())`)), want = async (what, f) => { const q = await tell(); if (!f(q)) throw new Error(`${what}: ${JSON.stringify(q).slice(0, 260)}`); };
      await ev(`${box}.open(); 1`); await sleep(450); await ev(`${box}.close(); 1`); await sleep(1800); await want('shut half way', (q) => q.p === 0 && !q.air);
      await ev(`${box}.open(); 1`); await sleep(3600); await want('the first asked', (q) => q.reading?.id === 'c0' && q.reading.u === 1 && q.queue === 3);
      await key('ArrowRight', 39); await sleep(700); await want('turned, not answered', (q) => q.reading?.turn === 1 && !q.went.asked);
      await key('ArrowRight', 39); await sleep(2600); await want('known; the second up', (q) => q.reading?.id === 'c1' && q.counts.join() === '1,2,0,0,1,0' && q.went.known === 1);
      await key('Escape', 27); await sleep(2800); await want('shut with a card up', (q) => q.p === 0 && !q.air && q.counts.join() === '2,2,0,0,1,0');
      if (await ev('__bkDbg.shelf().view()') !== 'desk') throw new Error('not back at the desk');
      await ev(`${box}.open(); 1`); await sleep(3400); await ev(`${box}.look(4, 0); 1`); await sleep(1700); await want('looked through', (q) => q.leaf?.i === 4 && q.reading?.id === 'c3' && !q.reading.asking && q.air === 1);
      await ev(`${box}.dropped(); 1`); await sleep(1100); await want('taken out', (q) => !q.reading && q.counts.join() === '2,2,0,0,0,0');
      await ev(`${box}.look(0, 1); 1`); await sleep(400); }, wait: 0, then: async () => { await key('s', 83); await sleep(3500); } },
    // (the reading diary: opened, called off half way, opened, a week turned back; the box of cards opened over it and it again; the window changed with it
    // open; back to reading with it open. The days are the test's own)
    'reading-diary': { book: [BOOK, PAGE], go: async () => {
      await ev(`window.__diaryTest = { today: '2026-12-24', days: { '2026-12-08': { [S.book.id]: { s: 900, p: [3, 4], from: '10:00', to: '10:20' } }, '2026-12-23': { [S.book.id]: { s: 2520, p: [7, 8], from: '20:12', to: '21:03' } } } }; Cards.load = async () => []; 1`);
      await arrived();
      const it = (id) => `__bkDbg.shelf().holds.find((h) => h.id === "${id}")`, tell = async (id = 'diary') => JSON.parse(await ev(`JSON.stringify(${it(id)}.probe())`)), want = async (what, f, id) => { const q = await tell(id); if (!f(q)) throw new Error(`${what}: ${JSON.stringify(q).slice(0, 260)}`); };
      const open_ = (id) => ev(`${it(id)}.open(); 1`);
      await open_('diary'); await sleep(500); await key('Escape', 27); await sleep(1700); await want('called off half way', (q) => q.p === 0);
      await open_('diary'); await sleep(2600); await want('open', (q) => q.p === 1); await key('ArrowLeft', 37); await sleep(1100); await want('the week before', (q) => q.week === '2026-12-14' && !q.turning);
      await key('ArrowRight', 39); await sleep(1100); await key('ArrowRight', 39); await sleep(900); await want('no week to come', (q) => q.week === '2026-12-21');
      await open_('cards'); await sleep(2600); await want('put back as the box was opened', (q) => q.p === 0); await want('the box open', (q) => q.p === 1, 'cards');
      await open_('diary'); await sleep(2600); await want('the box shut as it was opened', (q) => q.p === 0, 'cards'); await size(1180, 760); await sleep(4500); await want('open still in another window', (q) => q.p === 1 && q.want === 1); }, wait: 0,
    then: async () => { await key('s', 83); await sleep(3500); }, after: () => size(W, H) },
    // (the commonplace book: opened where one last wrote, gone to the index and back into it, put away by the diary, open in another window; an entry gone to)
    'commonplace': { book: [BOOK, PAGE], go: async () => {
      const { notes } = await import('./notes_sample.mjs');
      await ev(`window.__notesTest = ${JSON.stringify([...notes, { id: 'own', book: BOOK, page: +PAGE + 2, anchors: [{ page: +PAGE + 2, sid: '', en: 'Zuletzt geschrieben.', zh: '最后写的。' }], text: '', tags: ['Zeit'], created: '2026-12-23T21:00:00', updated: '' }])}; window.__diaryTest = { today: '2026-12-24', days: {} }; 1`);
      await arrived();
      const it = (id) => `__bkDbg.shelf().holds.find((h) => h.id === "${id}")`, tell = async (id = 'commonplace') => JSON.parse(await ev(`JSON.stringify(${it(id)}.probe())`)), want = async (what, f, id) => { const q = await tell(id); if (!f(q)) throw new Error(`${what}: ${JSON.stringify(q).slice(0, 300)}`); return q; };
      const open_ = (id) => ev(`${it(id)}.open(); 1`);
      await open_('commonplace'); await sleep(500); await key('Escape', 27); await sleep(1700); await want('called off half way', (q) => q.p === 0);
      await open_('commonplace'); await sleep(2800); const q0 = await want('open where one last wrote', (q) => q.p === 1 && q.spread > 0);
      await key('ArrowLeft', 37); await sleep(1200); await want('a leaf back', (q) => q.spread === q0.spread - 1 && !q.turning);
      await key('Home', 36); await sleep(1800); await want('the index', (q) => q.spread === 0 && !q.turning);
      await open_('diary'); await sleep(2800); await want('put back as the diary was opened', (q) => q.p === 0); await want('the diary open', (q) => q.p === 1, 'diary');
      await open_('commonplace'); await sleep(2800); await size(1180, 760); await sleep(4500); await want('open still in another window', (q) => q.p === 1 && q.want === 1); }, wait: 0,
    then: async () => { await key('s', 83); await sleep(3500); }, after: () => size(W, H) },
    // (the sandglasses: turned from the reader and told of, seen running in the study, let run down there, turned over again and left at once)
    'sandglass': { book: [BOOK, PAGE], go: async () => {
      const said = () => ev(`document.getElementById('sayLine')?.textContent || ''`), glass = async () => JSON.parse(await ev(`JSON.stringify(__bkDbg.shelf().holds.find((h) => h.id === 'glasses').probe())`));
      const want = (what, ok, got) => { if (!ok) throw new Error(`${what}: ${JSON.stringify(got)}`); };
      await ev(`Hourglass.set({ at: 0 }); 1`); await key('h', 72); want('turned from the reader', /翻过来/.test(await said()), await said());
      await ev(`Hourglass.set({ at: Date.now() - 899400 }); 1`); await sleep(1200); want('the quarter said', /一刻钟到了/.test(await said()), await said());
      await arrived(); let q = await glass(); want('the first run out, the last three quarters full', q.at[1][0] < -1e3 && q.at[7][0] > 20 && q.way === 1, q);
      await ev(`Hourglass.press(); 1`); await sleep(2200); q = await glass(); want('let run down', q.ran === null && q.at[7][0] < -1e3, q);
      await ev(`Hourglass.press(); 1`); await sleep(700); q = await glass(); want('on its way over', q.way > .2 && q.way < .8 && q.up > 5, q);
      await size(1180, 760); await sleep(3500); q = await glass(); want('set down in another window', q.way === 1 && q.turn === 0 && q.ran > 0 && q.ran < 9, q);
      await ev(`Hourglass.press(); 1`); await sleep(1800); await ev(`Hourglass.press(); 1`); await sleep(300); }, wait: 0,
    then: async () => { await key('s', 83); await sleep(3500); }, after: () => size(W, H) },
    // (the wax seal: pressed and broken in on by a key, a resize, the study; taken off and pressed again at once; no record is written to the server)
    'seal': { book: [BOOK, PAGE], go: async () => {
      await ev(`window.__finishedTest = { books: {} }; 1`);
      const q = async () => JSON.parse(await ev(`JSON.stringify({ busy: Sealed.busy(), has: Sealed.has(S.book.id), seals: document.querySelectorAll('.row:not(.turning) svg.marks g.seal image').length, loose: !!document.getElementById('sealTaken'), ui: S.ui })`));
      const want = async (what, f) => { let s; for (let i = 0; i < 100; i++) { s = await q(); if (f(s)) return s; await sleep(150); } throw new Error(`${what}: ${JSON.stringify(s)}`); };
      const e = () => key('e', 69);
      const from = (await q()).ui;
      await e(); await want('under way', (s) => s.busy); await sleep(1500); await key('ArrowRight', 39); await want('a key: there at once, the page not turned', (s) => !s.busy && s.has && s.seals === 1 && s.ui === from);
      await key('ArrowRight', 39); await want('turned on', (s) => s.ui === from + 1 && s.seals === 0); await sleep(2500);
      await key('ArrowLeft', 37); await want('turned back, the seal there', (s) => s.ui === from && s.seals === 1); await sleep(2500);
      await e(); await sleep(400); await e(); await sleep(300); await size(1180, 760); await want('taken off as the window changed', (s) => !s.busy && !s.has && s.seals === 0 && !s.loose); for (let i = 0; i < 150 && !(await ev('BookAnim.seal.can()')); i++) await sleep(150);
      await sleep(1000); await e(); await want('under way again', (s) => s.busy); await sleep(2000); await ev('Sealed.settle(); 1'); await want('settled', (s) => !s.busy && s.has && s.seals === 1);
      await e(); await sleep(400); await e(); await sleep(150); await e(); await want('pressed again as it was taken off: the first taken off whole', (s) => !s.busy && !s.has && !s.loose);
      await sleep(800); await e(); await want('under way a third time', (s) => s.busy); await sleep(900); await key('s', 83); await want('a key in the air only puts it there', (s) => !s.busy && s.has); await arrived(); }, wait: 0,
    then: async () => { await key('s', 83); await sleep(3500); if ((await ev('Sealed.busy()')) !== false) throw new Error('seal still in the air'); }, after: () => size(W, H) },
    // (the globe: gone up to by its key, stepped over quicker than it turns, seized on its way, left half way and come back to, another window; its sentence opened)
    'globe': { book: [BOOK, PAGE], go: async () => {
      const at = (page, k, form) => [page, `c1.p${k}.s1`, form];
      await ev(`window.__placesTest = ${JSON.stringify([
        { id: 'a', name: 'Davos', zh: '达沃斯', kind: 'city', lat: 46.8, lon: 9.83, n: 2, at: [at(PAGE, 1, 'Davos'), at(PAGE + 1, 1, 'Davos')] }, { id: 'b', name: 'Hamburg', zh: '汉堡', kind: 'city', lat: 53.55, lon: 9.99, n: 1, at: [at(PAGE, 2, 'Hamburg')] },
        { id: 'c', name: 'Java', zh: '爪哇', kind: 'island', lat: -7.5, lon: 110, n: 1, at: [at(PAGE + 1, 2, 'Java')] }, { id: 'd', name: 'Buenos Aires', zh: '布宜诺斯艾利斯', kind: 'city', lat: -34.6, lon: -58.4, n: 1, at: [at(PAGE + 1, 3, 'Buenos Aires')] }])}; 1`);
      const q = async () => JSON.parse(await ev(`JSON.stringify(__bkDbg.shelf().holds.find((h) => h.id === 'globe').probe())`));
      const want = async (what, f) => { let s; for (let i = 0; i < 80; i++) { s = await q(); if (f(s)) return s; await sleep(150); } throw new Error(`${what}: ${JSON.stringify(s)}`); };
      const rest = (s) => s.view === 'globe' && !s.busy && s.pin?.k === 1 && !s.pin.out && s.ink === 1, mouse = (type, x, y, o = {}) => send('Input.dispatchMouseEvent', { type, x, y, button: 'left', buttons: type === 'mouseReleased' ? 0 : 1, clickCount: 1, ...o });
      await arrived(); await key('g', 71); await want('gone up to, the pin in', (s) => rest(s) && s.n === 5 && s.k === 0 && s.slip);
      for (let i = 0; i < 3; i++) { await key('ArrowRight', 39); await sleep(180); } await want('three on at once', (s) => rest(s) && s.k === 3);
      await key('ArrowRight', 39); await sleep(300); await mouse('mousePressed', W * .33, H * .55); for (let i = 1; i < 9; i++) { await mouse('mouseMoved', W * .33 + i * 12, H * .55); await sleep(16); } await mouse('mouseReleased', W * .33 + 96, H * .55);
      await want('seized on its way, let go', (s) => rest(s) && s.k === 4);
      await key('ArrowLeft', 37); await sleep(250); await key('Escape', 27); await want('left half way', (s) => !s.on && s.view === 'desk' && !s.slip);
      await sleep(400); await key('g', 71); await sleep(500); await key('g', 71); await sleep(300); await key('g', 71); await want('come, gone and come again', (s) => rest(s) && s.on && s.slip);
      await size(1180, 760); await sleep(4500); await want('there still in another window', (s) => s.on && s.view === 'globe' && s.slip && s.pin?.k === 1);
      await key('Home', 36); await want('back to the open page', (s) => rest(s) && s.k === 0); }, wait: 0,
    then: async () => { await key('Enter', 13); await sleep(3500); if ((await ev('S.units[S.ui].includes(' + PAGE + ')')) !== true) throw new Error('not at the sentence\'s page'); }, after: () => size(W, H) },
    // (the slide's picture not to be had: its volume put back, the old fade)
    'study-deck-no-picture': { book: [BOOK, PAGE], go: async () => {
      await send('Network.enable');
      await up();
      for (let i = 0; i < 120 && !(await ev('!!window.__studyLook?.()?.settled')); i++) await sleep(100);
      picked.id = await ev(`(() => { const d = new Set(S.books.filter((b) => b.deck && b.pages.length).map((b) => b.id));
        return ((window.__shelfItems?.() || []).find((i) => d.has(i.id) && i.desk >= 0 && !i.gone) || {}).id || null; })()`);
      if (!picked.id) throw new Error('no deck on the pile');
      await send('Network.setBlockedURLs', { urls: [`*api/page?book=${picked.id}*`] });
      await ev(`openBook(${JSON.stringify(picked.id)}); 1`);
    }, wait: 200, then: () => {}, after: () => send('Network.setBlockedURLs', { urls: [] }), expect: () => picked.id },
  };
  for (const [name, c] of Object.entries(cases)) {
    if (ONLY.length && !ONLY.includes(name)) continue;
    con = [];
    await open(...c.book);
    await ev('window.__t0 = performance.now(); 1');
    try { await c.go(); } catch (e) { bad++; console.log(`FAIL ${name}: ${e.message}`); await c.after?.(); continue; }
    await sleep(c.wait ?? 120);
    await c.then();
    const took = await settle();
    await sleep(1500);                                   // (the book switch and its animations out of the way before the end state is read)
    for (let i = 0; i < 100 && (await ev('!!(window.BookAnim && BookAnim.busy()) || S.opening || !!opening')); i++) await sleep(200);
    const s = JSON.parse(await state());
    await c.after?.();
    await sleep(800);
    const why = [];
    if (took > LIMIT) why.push(`lifecycle took ${took === Infinity ? '> 40 s' : took + ' ms'} to idle`);
    if (con.some((l) => /for too long, put down/.test(l))) why.push('the turn never ended of itself: its watchdog put it down');
    if (s.pend || s.turning) why.push(`left over: pend ${s.pend}, rows turning ${s.turning}`);
    const want = typeof c.expect === 'function' ? c.expect() : c.expect;
    if (want && s.id !== want) why.push(`book is ${s.id}, not ${want}`);
    if (s.bits) why.push(`${s.bits} pages not whole or not in their place`);
    if (s.sheets) why.push('sheets left in the scene');
    if (s.held) why.push('a book left in the hand');
    if (s.left.length) why.push(`classes left: ${s.left.join(' ')}`);
    if (s.busy || s.browsing) why.push(`still on the move: busy ${s.busy}${s.stage ? ` at ${s.stage}` : ''}, browsing ${s.browsing}`);
    if (c.whole && con.some((l) => /Failed to fetch/.test(l))) why.push(`gone without: ${con.find((l) => /Failed to fetch/.test(l)).slice(0, 80)}`);
    if (s.ui >= s.units) why.push(`page ${s.ui} of ${s.units}`);
    const errs = con.filter((l) => /^EXC|^error/.test(l));
    if (errs.length) why.push(`${errs.length} errors: ${errs[0]}`);
    if (why.length) bad++;
    console.log(`${why.length ? 'FAIL' : 'ok  '} ${name}: idle after ${took === Infinity ? '>40 s' : took + ' ms'}, ${s.id} ui ${s.ui}/${s.units}${why.length ? ' | ' + why.join('; ') : ''}`);
    if (con.length && !errs.length) console.log(`     (${con.length} warnings: ${con[0].slice(0, 120)})`);
  }
  ws.close();
} finally { chrome.kill(); await sleep(500); try { chrome.kill('SIGKILL'); } catch {} fs.rmSync(prof, { recursive: true, force: true }); }
process.exit(bad ? 1 : 0);
