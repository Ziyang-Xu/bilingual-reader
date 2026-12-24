// Plays the whole book scenario in a headless Chrome (port $PORT) and records every frame:
// open a book (carried in, set down, cover opened, bookmark laid aside, camera down), turn pages,
// open the library drawer, switch books from it, close the drawer.
// Writes into $OUT: f*.jpg, times.json (frame -> wall time), acts.json (scenario steps),
// probe.json (book.js's per-frame measurements, localStorage.bkProbe), console.txt
import fs from 'fs';
const PORT = process.env.PORT || 9333, OUT = process.env.OUT || 'out';
const BASE = process.env.BASE || 'http://127.0.0.1:8766';
const BOOKS = (process.env.BOOKS || 'seymour-pdf:124,ad16-e48b71:20,seymour-epub:60').split(',').map((s) => s.split(':'));
const W = +(process.env.W || 1500), H = +(process.env.H || 950);
fs.mkdirSync(OUT, { recursive: true });
for (const f of fs.readdirSync(OUT)) fs.rmSync(`${OUT}/${f}`, { recursive: true, force: true });

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const [b0, p0] = BOOKS[0];
// The tests read the user's own server: nothing they do is written back to it (reading progress,
// bookmarks, notes, the reading heartbeat, the model's pause) — every write answered in the page.
const GUARD = `(() => {
  const f = window.fetch.bind(window);
  window.__blocked = [];
  window.fetch = (input, init = {}) => {
    const url = typeof input === 'string' ? input : input.url;
    const method = (init.method || (typeof input === 'object' && input.method) || 'GET').toUpperCase();
    // (a book of the cloud asked for: let through to a test server, which works on notes of its own; else it is taken up unread)
    const asks = location.port !== '8765' && /api\\/prepare/.test(url);
    if (!asks && method !== 'GET' && method !== 'HEAD' && /(^|\\/)api\\//.test(url)) {
      window.__blocked.push(method + ' ' + url);
      return Promise.resolve(new Response('{}', { status: 200, headers: { 'Content-Type': 'application/json' } }));
    }
    return f(input, init);
  };
})();`;
// Pinched in on the trackpad (the browser's own zoom, its visual viewport) and held: what is then on
// the window (zoom.png) against the same part of the window before (unzoomed.png), enlarged: parts
// left undrawn, or drawn from something else, differ (drawn afresh at that scale instead, the same
// parts were left out of it too). In a tab of its own,
// not recorded, the book just opened in a browser just started, before the scenario (recorded frame
// by frame, or after it, the window was drawn whole even where, as a reader opens it, it was blank)
if (!process.env.NOPINCH) {
  const t2 = await (await fetch(`http://127.0.0.1:${PORT}/json/new?about:blank`, { method: 'PUT' })).json();
  const w2 = new WebSocket(t2.webSocketDebuggerUrl);
  let i2 = 0; const p2 = new Map();
  const send2 = (method, params = {}) => new Promise((r) => { p2.set(++i2, r); w2.send(JSON.stringify({ id: i2, method, params })); });
  w2.onmessage = (m) => { const d = JSON.parse(m.data); if (p2.has(d.id)) { p2.get(d.id)(d.result ?? { error: d.error }); p2.delete(d.id); } };
  await new Promise((r) => { w2.onopen = r; });
  await send2('Page.enable'); await send2('Runtime.enable');
  await send2('Page.addScriptToEvaluateOnNewDocument', { source: GUARD });
  const ev2 = async (e) => { const r = await send2('Runtime.evaluate', { expression: e, awaitPromise: true, returnByValue: true }); return r.result?.value; };
  async function stable(clip) {
    let prev = null, b = null, same = 0; const t0 = Date.now();
    while (Date.now() - t0 < 20000) {
      await sleep(400);
      const r = await send2('Page.captureScreenshot', clip ? { format: 'png', clip } : { format: 'png' });
      b = Buffer.from(r.data, 'base64');
      if (prev && prev.equals(b)) { if (++same >= 2) break; } else same = 0;
      prev = b;
    }
    return b;
  }
  await send2('Emulation.setDeviceMetricsOverride', { width: W, height: H, deviceScaleFactor: 0, mobile: false });
  await send2('Page.navigate', { url: `${BASE}/#book=${b0}&page=${p0}` });
  await sleep(3000);
  // wait until the book has finished opening (not only a single poll: init may not have set bk-hide yet)
  for (let i = 0, q = 0; i < 900; i++) {
    const busy = await ev2('!!(window.BookAnim && BookAnim.busy()) || document.body.classList.contains("bk-hide") || !document.querySelector(".sheet:not(.blank)")');
    q = busy ? 0 : q + 1;
    if (q >= 6) break;
    await sleep(100);
  }
  await sleep(2500);
  fs.writeFileSync(`${OUT}/unzoomed.png`, await stable());
  if (process.env.PRE) await ev2(process.env.PRE);   // (a test of the test: the page put back as it was)
  // (on the bare velvet over the book: begun on the watch, as where a narrow book lets it lie further in, it is a tap that turns the watch over)
  await send2('Input.synthesizePinchGesture', { x: W * .5, y: H * .2, scaleFactor: 2.5, relativeSpeed: 300, gestureSourceType: 'touch' });
  await sleep(2000);
  fs.writeFileSync(`${OUT}/zoom.png`, await stable());
  const vv = JSON.parse(await ev2('JSON.stringify({ x: visualViewport.pageLeft, y: visualViewport.pageTop, w: visualViewport.width, h: visualViewport.height, s: visualViewport.scale })'));
  await send2('Emulation.resetPageScaleFactor'); await sleep(500);
  fs.writeFileSync(`${OUT}/pinch.json`, JSON.stringify(vv));
  console.log('pinch', JSON.stringify(vv));
  w2.close(); await fetch(`http://127.0.0.1:${PORT}/json/close/${t2.id}`); await sleep(500);
}
const t = await (await fetch(`http://127.0.0.1:${PORT}/json/new?about:blank`, { method: 'PUT' })).json();
const ws = new WebSocket(t.webSocketDebuggerUrl);
let id = 0; const pend = new Map();
const send = (method, params = {}) => new Promise((r) => { pend.set(++id, r); ws.send(JSON.stringify({ id, method, params })); });
const con = [], times = [], acts = [];
let n = 0;
ws.onmessage = (m) => {
  const d = JSON.parse(m.data);
  if (pend.has(d.id)) { pend.get(d.id)(d.result ?? { error: d.error }); pend.delete(d.id); }
  if (d.method === 'Runtime.consoleAPICalled') con.push(`${Date.now() / 1000} console.${d.params.type} ${d.params.args.map((a) => a.value ?? a.description).join(' ').slice(0, 400)}`);
  if (d.method === 'Runtime.exceptionThrown') con.push(`${Date.now() / 1000} EXC ${JSON.stringify(d.params.exceptionDetails).slice(0, 800)}`);
  if (d.method === 'Log.entryAdded' && d.params.entry.level === 'error') con.push(`${Date.now() / 1000} LOG ${d.params.entry.text.slice(0, 400)} ${d.params.entry.url || ''}`);
  if (d.method === 'Page.screencastFrame') {
    const f = `f${String(n++).padStart(5, '0')}.jpg`;
    times.push([f, d.params.metadata.timestamp]);
    fs.writeFileSync(`${OUT}/${f}`, Buffer.from(d.params.data, 'base64'));
    send('Page.screencastFrameAck', { sessionId: d.params.sessionId });
  }
};
await new Promise((r) => { ws.onopen = r; });
await send('Runtime.enable'); await send('Log.enable'); await send('Page.enable');
await send('Page.addScriptToEvaluateOnNewDocument', { source: GUARD });
const ev = async (e) => { const r = await send('Runtime.evaluate', { expression: e, awaitPromise: true, returnByValue: true }); return r.result?.value ?? r.exceptionDetails?.exception?.description; };
const act = (name) => { acts.push([name, Date.now() / 1000]); console.log('act', name); };
// the book's play over: BookAnim idle for a while (and at least `min` ms after it was started)
async function idle(min = 2500, max = 90000) {
  const t0 = Date.now(); let quiet = 0;
  await sleep(min);
  while (Date.now() - t0 < max) {
    const busy = await ev('!!(window.BookAnim && BookAnim.busy()) || !!(typeof S !== "undefined" && S.opening) || document.body.classList.contains("bk-hide")');
    quiet = busy ? 0 : quiet + 1;
    if (quiet >= 6) return true;
    await sleep(100);
  }
  act('TIMEOUT'); return false;
}
const VK = { ArrowLeft: 37, ArrowUp: 38, ArrowRight: 39, ArrowDown: 40, Escape: 27, Enter: 13 };
const key = async (k) => {
  for (const type of ['keyDown', 'keyUp']) await send('Input.dispatchKeyEvent', { type, key: k, code: k.length === 1 ? 'Key' + k.toUpperCase() : k, windowsVirtualKeyCode: VK[k] ?? k.toUpperCase().charCodeAt(0), text: type === 'keyDown' && k.length === 1 ? k : undefined });
};

// (a book whose file has changed since has another id, and is not in the catalogue: said at once. Not found half way, it left the study open over all that came after)
const known = await fetch(`${BASE}/api/library`).then((r) => r.json()).then((l) => new Set(l.books.map((b) => b.id)), () => null);
const gone = known ? BOOKS.map(([b]) => b).filter((b) => !known.has(b)) : [];
if (gone.length) { console.error(`bookcheck: not in the library: ${gone.join(', ')} (set BOOKS)`); ws.close(); process.exit(2); }
await send('Emulation.setDeviceMetricsOverride', { width: W, height: H, deviceScaleFactor: 0, mobile: false });
await send('Page.navigate', { url: `${BASE}/data/books.json` });
await sleep(400);
await ev(`localStorage.setItem('bkProbe','1'); localStorage.setItem('studySky','${process.env.SKY || 'day'}'); localStorage.setItem('bkSlow','${process.env.SLOW || 1}'); ${process.env.TTSLOW ? `localStorage.setItem('trueTurnSlow','${process.env.TTSLOW}');` : ''} localStorage.setItem('lamp', JSON.stringify({ on: ${process.env.LAMP === '1'} })); ${process.env.TRUEBOOK === '1' ? "localStorage.setItem('trueBook','1');" : process.env.TRUEBOOK === '0' ? "localStorage.setItem('trueBook','0');" : ''} ${process.env.TRUETURN === '1' ? "localStorage.setItem('trueTurn','1');" : process.env.TRUETURN === '0' ? "localStorage.setItem('trueTurn','0');" : ''} 1`);
await send('Page.startScreencast', { format: 'jpeg', quality: 82, everyNthFrame: 1 });
act('load');
await send('Page.navigate', { url: `${BASE}/#book=${b0}&page=${p0}` });
await sleep(1500);
await idle(3000, 120000); act('opened'); await sleep(800);
// a turn over: none in hand (app.js turnTo: waiting for its pictures, or the leaf in the air)
async function turned(max = 90000) {
  const t0 = Date.now();
  await sleep(300);
  while (Date.now() - t0 < max) { if (await ev('S.turn.state === "idle"')) return true; await sleep(100); }
  act('TIMEOUT'); return false;
}
const ONLY = process.env.ONLY || '';
if (ONLY !== 'shelf' && ONLY !== 'drawer' && ONLY !== 'switch') {
if (ONLY !== 'jumps') {
for (const [i, k] of ['ArrowRight', 'ArrowRight', 'ArrowLeft'].entries()) { act(`turn${i + 1}`); await key(k); await turned(); await sleep(600); }
// pressed again and again while a turn is in hand: only the first is taken
act('mash'); for (let i = 0; i < 4; i++) { await key('ArrowRight'); await sleep(70); }
await turned(); await sleep(600);
}
// the page list: the leaves between turned over together, forwards and back
for (const [name, d] of [['jumpFwd', +(process.env.JUMP || 14)], ['jumpBack', -(process.env.JUMPB || 6)]]) {
  act(name);
  await ev(`(() => { const s = document.getElementById('page'); s.value = String(Math.max(0, Math.min(S.units.length - 1, S.ui + (${d})))); s.dispatchEvent(new Event('change')); return 1; })()`);
  await turned(); await sleep(600);
}
}
// (ONLY=turns: no library, no switching: the turns alone; ONLY=jumps: the two jumps alone; ONLY=shelf: the bookcase alone;
// ONLY=switch: the other books chosen in the study's catalogue alone; ONLY=drawer: open the book and the library drawer's open/close resize alone)
if (!ONLY || ONLY === 'drawer') {
act('drawerOpen');
await ev(`document.getElementById('btnToc').click(); 1`);
await sleep(2200);
act('drawerClose');
await ev(`document.getElementById('dClose').click(); 1`);
await sleep(2200);
}
if (!ONLY || ONLY === 'switch') {
const order = [...BOOKS.slice(1), BOOKS[0]];
for (const [i, [b]] of order.entries()) {
  // (from the study, chosen in its catalogue)
  act(`study${i + 1}`);
  await key('s');
  for (let t = 0; t < 300 && !(await ev('!!window.__bkState?.().browsing')); t++) await sleep(100);
  await sleep(600);
  await key('c'); await sleep(900);
  await ev(`document.querySelectorAll('#libTree details').forEach((d) => d.open = true); 1`);
  await sleep(200);
  act(`switch${i + 1}:${b}`);
  const r = await ev(`(() => { const e = document.querySelector('#libTree .lbook.open[data-id="${b}"]'); if (!e) return 'missing'; e.scrollIntoView({ block: 'center' }); e.click(); return 'ok'; })()`);
  if (r !== 'ok') { act(`ERR-switch-${b}-${r}`); continue; }
  await idle(2500, 120000); await sleep(800);
}
}
// the bookcase: looked at (the camera lifted to it), the pointer over its books, the keys, a book
// taken from it, back to the desk by the empty place and by Esc, a book chosen in the list (put back
// and taken from the case), a key pressed to hurry the camera
if (ONLY !== 'turns' && ONLY !== 'drawer' && ONLY !== 'jumps' && ONLY !== 'switch') {
  const bk = () => ev('JSON.stringify(window.__bkState ? __bkState() : null)').then((s) => JSON.parse(s || 'null'));
  const mouse = (type, x, y) => send('Input.dispatchMouseEvent', { type, x, y, button: type === 'mouseMoved' ? 'none' : 'left', clickCount: 1 });
  const click = async (x, y) => { await mouse('mouseMoved', x, y); await mouse('mousePressed', x, y); await mouse('mouseReleased', x, y); };
  async function browsing(max = 90000) {
    const t0 = Date.now();
    while (Date.now() - t0 < max) { const s = await bk(); if (s?.browsing) return true; await sleep(100); }
    act('ERR-shelf-not-reached'); return false;
  }
  const items = () => ev('JSON.stringify(window.__shelfItems() || [])').then((s) => JSON.parse(s || '[]'));
  // (a place in the study turned to, by its name along the foot: 0 the fire, 1 the desk, 2.. the cases)
  const place = async (i) => {
    act(`place:${i}`);
    await ev(`document.querySelector('.sh-places [data-i="${i}"]')?.click(); 1`);
    for (let t = 0; t < 120; t++) { await sleep(100); if (await ev('!!window.__studyLook?.()?.settled')) break; }
    await sleep(300);
  };
  const placeOf = (it) => (it.desk >= 0 ? 1 : 2 + (it.bay || 0));
  const reading = () => ev('S.book.id');
  const openShelf = async (how) => {
    act(`shelfOpen:${how}`);
    if (how === 'button') await ev(`document.getElementById('btnShelf').click(); 1`); else await key('s');
    await browsing(); await sleep(900);
  };
  await openShelf('key');
  await place(2);
  const IT = await items();
  const bound = IT.filter((i) => i.type === 'book' && !i.gone && i.desk < 0 && !i.bay && i.id), bundles = IT.filter((i) => i.type === 'bundle' && !i.bay);
  act('shelfHover');
  for (const i of [bound[0], bound[Math.floor(bound.length / 2)], bundles[0]].filter(Boolean)) { await mouse('mouseMoved', i.x, i.y); await sleep(550); }
  await mouse('mouseMoved', 20, 600); await sleep(500);
  act('shelfKeys');
  for (const k of ['ArrowRight', 'ArrowRight', 'ArrowRight', 'ArrowDown', 'ArrowRight', 'ArrowUp', 'ArrowLeft']) { await key(k); await sleep(330); }
  // (one that is on this machine: a stub of the cloud waits for the provider, and is not what is looked at here)
  let want = null;
  const shelved = [...bound.slice(1), ...IT.filter((i) => i.type === 'book' && !i.gone && i.desk < 0 && i.bay && i.id)].map((i) => i.id);
  for (const id of [BOOKS[1]?.[0], ...shelved]) {
    if (!shelved.includes(id)) continue;
    if (await ev(`fetch('api/prepare?id=${encodeURIComponent(id)}').then((r) => r.json()).then((a) => a.status === 'ready', () => true)`)) { want = id; break; }
  }
  if (!want) throw new Error('no book of the bookcase is on this machine (all of them stubs of the cloud): nothing to take down');
  await place(placeOf((await items()).find((i) => i.id === want)));
  const item = (await items()).find((i) => i.id === want);
  act(`shelfTake:${want}`);
  await click(item.x, item.y);
  await idle(2500, 120000); await sleep(800);
  if ((await reading()) !== want) act(`ERR-shelfTake-got-${await reading()}`);
  await openShelf('button');
  // (back to it by a click on it, lying open on the desk)
  act('shelfGone');
  const [ox, oy] = await ev('window.__studyLook().open');
  await click(ox, oy);
  await idle(1500, 60000); await sleep(600);
  await openShelf('key');
  act('shelfEsc'); await key('Escape'); await idle(1500, 60000); await sleep(600);
  const other = BOOKS.find(([b]) => b !== want)?.[0] || BOOKS[0][0];
  // (the list in the toolbar, the pointer on it as a reader's would be)
  await mouse('mouseMoved', W / 2, 4); await sleep(900);
  act(`select:${other}`);
  await ev(`openBook(${JSON.stringify(other)}); 1`);
  await idle(2500, 120000); await sleep(800);
  if ((await reading()) !== other) act(`ERR-select-got-${await reading()}`);
  // the camera hurried: a key while it moves (the rest of the move skipped)
  await mouse('mouseMoved', 20, 600); await sleep(1200);
  act('shelfSkip');
  await key('s'); await sleep(500); act('skip:up'); await key('Escape'); await browsing(5000); await sleep(400);
  await key('Escape'); await sleep(500); act('skip:back'); await key('Escape'); await idle(1500, 60000); await sleep(600);
}
act('end');
await send('Page.stopScreencast');
await sleep(300);
const probe = await ev('JSON.stringify(window.__bkLog || [])');
fs.writeFileSync(`${OUT}/probe.json`, probe || '[]');
fs.writeFileSync(`${OUT}/vt.json`, (await ev('JSON.stringify(window.__vtLog || [])')) || '[]');
fs.writeFileSync(`${OUT}/turns.json`, (await ev('JSON.stringify({ turns: window.__turnLog || [], curl: window.__curlLog || [], strips: window.__stripLog || [], dom: window.__domLog || [] })')) || '{}');
// (the screencast hands frames over now and then out of their order: put back in the order taken)
times.sort((a, b) => a[1] - b[1]);
fs.writeFileSync(`${OUT}/times.json`, JSON.stringify(times));
fs.writeFileSync(`${OUT}/acts.json`, JSON.stringify(acts));
fs.writeFileSync(`${OUT}/console.txt`, con.join('\n'));
console.log('frames', n, 'probe', (JSON.parse(probe || '[]')).length, 'writes held back', await ev('(window.__blocked || []).length'));

process.exit(0);
