// What the page does when something else happens in the middle of a turn (docs/refactor-2026-12.md, stage 2: the lifecycle must not stick):
// a window resize, Z (fill), the drawer, a jump by the contents list, and another book opened in the middle of a jump. Each: the turn asked for,
// the interruption a moment after, then how long till the lifecycle is idle again (it must be about the turn's own time, not the watchdog's
// 30 s) and whether anything threw. A deck is turned the same way (deck.js). Also a slide deck taken in the study (book.js openDeck: its volume drawn
// from the pile or a case, its sheets laid on the desk) from a book and from a deck, and interrupted half way: Escape, another book asked for,
// a resize, reduced motion, the slide's picture not to be had. After each: no sheets in the scene, no class of the study left, nothing on the move.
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
const chrome = spawn('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', ['--headless=new', `--remote-debugging-port=${PORT}`,
  '--force-device-scale-factor=1', `--user-data-dir=${prof}`, '--no-first-run',
  '--disable-features=BackForwardCache',                  // (each case navigates away and back: the page left, its 2 GB of textures kept, swapped the machine to a halt)
  'about:blank'], { stdio: 'ignore' });
for (const s of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(s, () => { chrome.kill('SIGKILL'); fs.rmSync(prof, { recursive: true, force: true }); process.exit(1); });
const GUARD = `(() => { const f = window.fetch.bind(window); window.fetch = (input, init = {}) => { const url = typeof input === 'string' ? input : input.url;
  const method = (init.method || (typeof input === 'object' && input.method) || 'GET').toUpperCase();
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
  ws.onmessage = (m) => { const d = JSON.parse(m.data);
    if (pend.has(d.id)) { pend.get(d.id)(d.result ?? { error: d.error }); pend.delete(d.id); return; }
    if (d.method === 'Runtime.exceptionThrown') con.push(`EXC ${(d.params.exceptionDetails.exception?.description || d.params.exceptionDetails.text).slice(0, 240)}`);
    if (d.method === 'Runtime.consoleAPICalled' && /error|warn/.test(d.params.type)) con.push(`${d.params.type} ${d.params.args.map((a) => a.value ?? a.description).join(' ').slice(0, 200)}`); };
  await new Promise((r) => { ws.onopen = r; });
  await send('Runtime.enable'); await send('Page.enable');
  await send('Page.addScriptToEvaluateOnNewDocument', { source: GUARD });
  const ev = async (e) => { const r = await send('Runtime.evaluate', { expression: e, awaitPromise: true, returnByValue: true }); return r.result?.value ?? r.exceptionDetails?.exception?.description; };
  const size = (w, h) => send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 0, mobile: false });
  const key = async (k, vk) => { for (const type of ['keyDown', 'keyUp']) await send('Input.dispatchKeyEvent', { type, key: k, code: k.length === 1 ? 'Key' + k.toUpperCase() : k, windowsVirtualKeyCode: vk }); };
  const open = async (book, page, away) => {
    await size(W, H);
    await send('Page.navigate', { url: `${BASE}/data/books.json` }); await sleep(300);
    await ev(`localStorage.clear(); localStorage.setItem('studySky','day'); localStorage.setItem('deskPile', ${JSON.stringify(JSON.stringify({ max: 8, list: [DECK, OTHER, DECK2].map((id) => ({ id, s: 0 })) }))}); ${away ? `localStorage.setItem('stressAway', '${away}');` : ''} 1`);
    await send('Page.navigate', { url: `${BASE}/#book=${book}&page=${page}` });
    await sleep(9000);
    // (the opening itself over too: on a busy machine it lasts longer than those 9 s, and a key pressed meanwhile does nothing)
    for (let i = 0; i < 150 && (await ev('S.turn.state !== "idle" || S.opening || !!window.BookAnim?.busy()')) !== false; i++) await sleep(200);
  };
  // (up into the study: a case that never got there tests nothing)
  const up = async () => {
    await key('s', 83);
    for (let i = 0; i < 150 && !(await ev('!!window.__bkState?.().browsing')); i++) await sleep(100);
    if (!(await ev('!!window.__bkState?.().browsing'))) throw new Error('the study did not open');
  };
  // the lifecycle's state, and what is left over of the turn
  const state = () => ev(`JSON.stringify({ st: S.turn.state, pend: S.turn.pend.size, turning: document.querySelectorAll(".row.turning").length, id: S.book.id, ui: S.ui, units: S.units.length, quiet: Sched.quiet(),
    held: !!window.__bkDbg?.shelf()?.items.some((i) => i.way?.hand), sheets: !!window.__bkState?.().sheets, busy: !!window.__bkState?.().busy, browsing: !!window.__bkState?.().browsing,
    left: ['bk-hide', 'shelf-going', 'shelf', 'bk-wait'].filter((c) => document.body.classList.contains(c)) })`);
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
  const reduced = (on) => send('Emulation.setEmulatedMedia', { media: '', features: on ? [{ name: 'prefers-reduced-motion', value: 'reduce' }] : [] });
  const settle = async () => {
    const t0 = Date.now();
    while (Date.now() - t0 < 40000) { const s = JSON.parse(await state()); if (s.st === 'idle') return Date.now() - t0; await sleep(50); }
    return Infinity;
  };
  const cases = {
    'resize-mid-turn': { book: [BOOK, PAGE], go: () => key('ArrowRight', 39), then: () => size(1180, 760), after: () => size(W, H) },
    // (at other moments of the turn: while its pictures are waited for, its pages laid out, its leaf in the air)
    'resize-mid-turn-500': { book: [BOOK, PAGE], go: () => key('ArrowRight', 39), wait: 500, then: () => size(1180, 760), after: () => size(W, H) },
    'resize-mid-turn-900': { book: [BOOK, PAGE], go: () => key('ArrowRight', 39), wait: 900, then: () => size(1180, 760), after: () => size(W, H) },
    'resize-mid-turn-1300': { book: [BOOK, PAGE], go: () => key('ArrowRight', 39), wait: 1300, then: () => size(1180, 760), after: () => size(W, H) },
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
    if (s.sheets) why.push('sheets left in the scene');
    if (s.held) why.push('a book left in the hand');
    if (s.left.length) why.push(`classes left: ${s.left.join(' ')}`);
    if (s.busy || s.browsing) why.push(`still on the move: busy ${s.busy}, browsing ${s.browsing}`);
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
