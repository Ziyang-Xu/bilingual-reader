// Every movement of the reader, from the page being opened, recorded one after another: launch,
// turns, drawer, settings, lamp, reading glass, watch, crystals, marks, zoom, resize, then the
// study (camera up, looking about, sky, lamp, catalogue, cases, taking books, desk reset, back).
// Writes into $OUT: f*.jpg, times.json, acts.json (scenario name, start, end), console.txt.
// tour.py then makes a contact sheet of each and looks for frames that flash. Run by tour.sh.
// env: BASE, PORT, W, H, BOOK (id:page), DECK (id:page, the slide deck the last scenes open), ONLY (comma list of scenario names)
import fs from 'node:fs';

const PORT = process.env.PORT || 9333, OUT = process.env.OUT || 'out';
const BASE = process.env.BASE || 'http://127.0.0.1:8766';
const W = +(process.env.W || 1512), H = +(process.env.H || 900);
const [BOOK, PAGE] = (process.env.BOOK || 'ad1-6b3666:21').split(':');
const ONLY = (process.env.ONLY || '').split(',').filter(Boolean);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// (nothing the tour does is written back: every write answered in the page)
const GUARD = `(() => { const f = window.fetch.bind(window);
  window.fetch = (input, init = {}) => { const url = typeof input === 'string' ? input : input.url;
    const method = (init.method || (typeof input === 'object' && input.method) || 'GET').toUpperCase();
    if (method !== 'GET' && method !== 'HEAD' && /(^|\\/)api\\//.test(url)) return Promise.resolve(new Response('{"ok":true,"id":"t"}', { status: 200, headers: { 'Content-Type': 'application/json' } }));
    return f(input, init); }; })();`;

const target = await (await fetch(`http://127.0.0.1:${PORT}/json/new?about:blank`, { method: 'PUT' })).json();
const ws = new WebSocket(target.webSocketDebuggerUrl);
let id = 0, n = 0;
const pend = new Map(), times = [], acts = [], con = [];
const send = (method, params = {}) => new Promise((r) => { pend.set(++id, r); ws.send(JSON.stringify({ id, method, params })); });
let now = 'start';
ws.onmessage = (m) => {
  const d = JSON.parse(m.data);
  if (pend.has(d.id)) { pend.get(d.id)(d.result ?? { error: d.error }); pend.delete(d.id); return; }
  if (d.method === 'Page.screencastFrame') {
    const f = `f${String(n++).padStart(5, '0')}.jpg`;
    times.push([f, d.params.metadata.timestamp]);
    fs.writeFileSync(`${OUT}/${f}`, Buffer.from(d.params.data, 'base64'));
    send('Page.screencastFrameAck', { sessionId: d.params.sessionId });
  }
  if (d.method === 'Runtime.exceptionThrown') con.push(`[${now}] EXC ${(d.params.exceptionDetails.exception?.description || d.params.exceptionDetails.text).slice(0, 400)}`);
  if (d.method === 'Runtime.consoleAPICalled' && /error|warn/.test(d.params.type)) con.push(`[${now}] ${d.params.type} ${d.params.args.map((a) => a.value ?? a.description).join(' ').slice(0, 300)}`);
  // (the browser's own complaints: a WebGL upload refused, a file not found)
  if (d.method === 'Log.entryAdded' && /error|warning/.test(d.params.entry.level)) con.push(`[${now}] log ${d.params.entry.text.slice(0, 300)} ${d.params.entry.url || ''}`);
};
await new Promise((r) => { ws.onopen = r; });
await send('Runtime.enable'); await send('Log.enable'); await send('Page.enable');
await send('Page.addScriptToEvaluateOnNewDocument', { source: GUARD });
const ev = async (e) => { const r = await send('Runtime.evaluate', { expression: e, awaitPromise: true, returnByValue: true }); if (r.exceptionDetails) { con.push(`[${now}] eval ${r.exceptionDetails.exception?.description?.slice(0, 300)}`); return null; } return r.result?.value; };
const size = (w, h) => send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 0, mobile: false });
const mouse = (type, x, y, extra = {}) => send('Input.dispatchMouseEvent', { type, x, y, button: type === 'mouseMoved' || type === 'mouseWheel' ? 'none' : 'left', clickCount: type === 'mouseMoved' ? 0 : 1, ...extra });
const click = async (x, y) => { await mouse('mouseMoved', x, y); await mouse('mousePressed', x, y); await mouse('mouseReleased', x, y); };
const drag = async (a, b, ms = 700) => {
  await mouse('mouseMoved', ...a); await mouse('mousePressed', ...a);
  for (let k = 1; k <= 20; k++) { await mouse('mouseMoved', a[0] + (b[0] - a[0]) * k / 20, a[1] + (b[1] - a[1]) * k / 20, { button: 'left', buttons: 1 }); await sleep(ms / 20); }
  await mouse('mouseReleased', ...b);
};
const VK = { ArrowLeft: 37, ArrowUp: 38, ArrowRight: 39, ArrowDown: 40, Escape: 27, Enter: 13 };
const key = async (k) => { for (const type of ['keyDown', 'keyUp']) await send('Input.dispatchKeyEvent', { type, key: k, code: k.length === 1 ? 'Key' + k.toUpperCase() : k, windowsVirtualKeyCode: VK[k] ?? k.toUpperCase().charCodeAt(0), text: type === 'keyDown' && k.length === 1 ? k : undefined }); };
const el = (sel) => ev(`document.querySelector(${JSON.stringify(sel)})?.click(); 1`);
const centre = (sel, i = 0) => ev(`(() => { const e = document.querySelectorAll(${JSON.stringify(sel)})[${i}]; if (!e || e.hidden) return null; const r = e.getBoundingClientRect(); return r.width ? [r.x + r.width / 2, r.y + r.height / 2] : null; })()`);
const busy = () => ev('!!(window.BookAnim && BookAnim.busy()) || !!(typeof S !== "undefined" && (S.opening || S.turn.state !== "idle")) || document.body.classList.contains("bk-hide")');
const idle = async (min = 600, max = 60000) => { const t0 = Date.now(); let quiet = 0; await sleep(min); while (Date.now() - t0 < max) { quiet = (await busy()) ? 0 : quiet + 1; if (quiet >= 5) return true; await sleep(100); } con.push(`[${now}] TIMEOUT`); return false; };
const browsing = async (max = 60000) => { const t0 = Date.now(); while (Date.now() - t0 < max) { if (await ev('!!window.__bkState?.().browsing')) return true; await sleep(100); } con.push(`[${now}] study not reached`); return false; };
const looked = async () => { for (let t = 0; t < 120; t++) { await sleep(100); if (await ev('!!window.__studyLook?.()?.settled')) return; } };

async function scene(name, play, after = 700) {
  if (ONLY.length && !ONLY.includes(name)) return;
  now = name;
  const t0 = Date.now() / 1000;
  console.log('tour', name);
  try { await play(); } catch (e) { con.push(`[${name}] script ${e.message}`); }
  await sleep(after);
  acts.push([name, t0, Date.now() / 1000]);
}

await size(W, H);
await send('Page.navigate', { url: `${BASE}/data/books.json` });
await sleep(400);
await ev(`localStorage.clear(); localStorage.setItem('studySky', 'day'); ${process.env.TRUEBOOK === '1' ? "localStorage.setItem('trueBook', '1');" : process.env.TRUEBOOK === '0' ? "localStorage.setItem('trueBook','0');" : ''} ${process.env.TRUETURN === '1' ? "localStorage.setItem('trueTurn', '1');" : process.env.TRUETURN === '0' ? "localStorage.setItem('trueTurn','0');" : ''} 1`);
await send('Page.startScreencast', { format: 'jpeg', quality: 80, everyNthFrame: 1, maxWidth: 1008, maxHeight: 1008 });

now = 'launch';
{ // (always: the rest starts from it)
  const t0 = Date.now() / 1000;
  await send('Page.navigate', { url: `${BASE}/#book=${BOOK}&page=${PAGE}` });
  await sleep(2000); await idle(5000, 120000); await sleep(4000);
  acts.push(['launch', t0, Date.now() / 1000]);
}
const reading = async () => { if (await ev('!!window.__bkState?.().browsing')) { await key('Escape'); await idle(1500); } };

await scene('turn-next', async () => { await key('ArrowRight'); await idle(1200); });
await scene('turn-back', async () => { await key('ArrowLeft'); await idle(1200); });
await scene('turn-jump', async () => { await ev(`(() => { const s = document.getElementById('page'); s.value = String(S.ui + 8); s.dispatchEvent(new Event('change')); return 1; })()`); await idle(2000); });
await scene('drawer-open', async () => { await el('#btnToc'); await sleep(1800); });
await scene('drawer-close', async () => { await el('#dClose'); await sleep(1800); });
await scene('view-card', async () => { await mouse('mouseMoved', W / 2, 3); await sleep(700); await el('#viewBtn'); await sleep(900); await el('#viewBtn'); await mouse('mouseMoved', 40, H - 40); await sleep(900); });
await scene('fill', async () => { await key('z'); await sleep(2200); await key('z'); await sleep(2000); });
await scene('theme', async () => { for (let i = 0; i < 3; i++) { await key('d'); await sleep(1300); } });
// (the flat layouts, and back to the book: 'single' is the default, the rest needs the book)
await scene('layout-lr', async () => { await el('#layoutSeg [data-v="lr"]'); await idle(1500); await el('#layoutSeg [data-v="single"]'); await idle(2500); });
await scene('layout-tb', async () => { await el('#layoutSeg [data-v="tb"]'); await idle(1500); await el('#layoutSeg [data-v="single"]'); await idle(2500); });
await scene('lamp', async () => { await el('#lampBtn'); await sleep(2000); await el('#lampBtn'); await sleep(1600); await ev('document.getElementById("lampPop") && (document.getElementById("lampPop").hidden = true); 1'); });
await scene('glass', async () => {
  const w = await ev('(() => { const p = window.DeskWatch?.state?.()?.pose; return p ? [p.x, p.y] : [300, 500]; })()');
  await mouse('mouseMoved', ...w); await ev(`window.Glass.take(${w[0]}, ${w[1]}, 2.2); 1`); await sleep(1200);
  for (const to of [await centre('.star-hit'), [W * .62, H * .45], [W * .62, H * .7]]) {
    if (!to) continue;
    for (let k = 1; k <= 6; k++) { await ev(`window.Glass.move(${w[0] + (to[0] - w[0]) * k / 6}, ${w[1] + (to[1] - w[1]) * k / 6}); 1`); await sleep(90); }
    await sleep(900); w[0] = to[0]; w[1] = to[1];
  }
  await ev('window.Glass.put(); 1'); await sleep(900);
});
await scene('watch-flip', async () => { const p = await centre('.watch-hit'); if (!p) { con.push('[watch-flip] no watch in sight'); return; } await click(...p); await sleep(2000); await click(...p); await sleep(2000); });
await scene('watch-drag', async () => { const p = await centre('.watch-hit'); if (!p) return; await drag(p, [W - 120, p[1]]); await sleep(1800); const q = await centre('.watch-hit'); if (q) await drag(q, [120, q[1]]); await sleep(1800); });
await scene('star-spin', async () => { const p = await centre('.star-hit'); if (!p) { con.push('[star-spin] no crystal in sight'); return; } await click(...p); await sleep(2500); });
await scene('star-drag', async () => { const p = await centre('.star-hit'); if (!p) return; await drag(p, [p[0] + 160, p[1] - 260], 1200); await sleep(900); const q = await centre('.star-hit'); if (q) await drag(q, p, 900); await sleep(1200); });
await scene('bookmark', async () => { await key('b'); await sleep(1200); await key('b'); await sleep(1200); });
await scene('sentence', async () => { const p = await centre('.sheet.verso .sent', 3) || await centre('.sent', 3) || [W * .38, H * .45]; await mouse('mouseMoved', ...p); await sleep(700); await click(...p); await sleep(1200); await key('Escape'); await sleep(700); });
await scene('pinch', async () => { const p = [W * .6, H * .5]; for (let i = 0; i < 6; i++) { await mouse('mouseWheel', ...p, { deltaX: 0, deltaY: -40, modifiers: 1 + 2 }); await sleep(60); } await sleep(1200); await key('0'); await sleep(1200); });
await scene('resize', async () => { await size(1180, 760); await idle(2000); await size(W, H); await idle(2000); });

await scene('study-open', async () => { await key('s'); await browsing(); await looked(); await sleep(1200); });
await scene('study-look', async () => {
  for (const [x, y] of [[100, 200], [W - 100, 220], [W - 100, H - 150], [100, H - 150], [W / 2, H / 2]]) { for (let k = 0; k < 3; k++) { await mouse('mouseMoved', x + k, y); await sleep(250); } }
  for (let i = 0; i < 6; i++) { await mouse('mouseWheel', W / 2, H * .62, { deltaX: 0, deltaY: -90 }); await sleep(120); }
  await sleep(1200);
  for (let i = 0; i < 6; i++) { await mouse('mouseWheel', W / 2, H * .62, { deltaX: 0, deltaY: 90 }); await sleep(120); }
  await sleep(1500);
});
await scene('study-watch', async () => { await el('.sh-places [data-i="1"]'); await sleep(300); await looked(); await ev('window.DeskWatch.flip(); 1'); await sleep(2000); await ev('window.DeskWatch.flip(); 1'); await sleep(2000); });
await scene('study-sky', async () => { for (const s of ['dusk', 'night']) { await el(`.sh-sky button[data-sky="${s}"]`); await sleep(2500); } });
await scene('study-night-lamp', async () => { await el('#lampBtn'); await sleep(2500); await el('#lampBtn'); await sleep(2000); await el('.sh-sky button[data-sky="day"]'); await sleep(2000); await ev('document.getElementById("lampPop") && (document.getElementById("lampPop").hidden = true); 1'); });
await scene('catalogue', async () => { await key('c'); await sleep(1500); await key('Escape'); await sleep(1200); });
// (from the desk across to the cases, whatever was looked at before)
await scene('room-go', async () => { for (const i of [-1, 3, -1, 1]) { await el(`.sh-places [data-i="${i}"]`); await sleep(300); await looked(); await sleep(900); } });
await scene('shelf-go', async () => { for (const i of [1, 2]) { await el(`.sh-places [data-i="${i}"]`); await sleep(300); await looked(); await sleep(900); } });
await scene('shelf-take', async () => {
  const items = JSON.parse(await ev('JSON.stringify(window.__shelfItems?.() || [])') || '[]');
  const it = items.filter((i) => i.type === 'book' && !i.gone && i.desk < 0 && !i.bay && i.id && i.id !== BOOK)[3];
  if (!it) { con.push('[shelf-take] no book'); return; }
  await mouse('mouseMoved', it.x, it.y); await sleep(700); await click(it.x, it.y); await idle(3000, 120000); await sleep(1200);
});
await scene('study-again', async () => { await key('s'); await browsing(); await looked(); await sleep(900); });
await scene('pile-take', async () => {
  const items = JSON.parse(await ev('JSON.stringify(window.__shelfItems?.() || [])') || '[]');
  const it = items.filter((i) => i.desk >= 0 && !i.gone && i.id)[0];
  if (!it) { con.push('[pile-take] no book on the desk'); return; }
  await mouse('mouseMoved', it.x, it.y); await sleep(700); await click(it.x, it.y); await idle(3000, 120000); await sleep(1200);
});
await scene('desk-reset', async () => { await reading(); await key('s'); await browsing(); await looked(); await el('.sh-reset-desk'); await sleep(2500); });
await scene('study-leave', async () => { await key('Escape'); await idle(2000); await sleep(1500); });

// (a slide deck, from the study's case: one loose sheet on the desk, turned onto a pile; then back to the book)
const [DECK, DECKP] = (process.env.DECK || '1011-84a533-print:3').split(':');
await scene('deck-open', async () => {
  await key('s'); await browsing(); await looked();
  await ev(`openBook(${JSON.stringify(DECK)}, ${+DECKP}); 1`); await idle(3000, 120000); await sleep(1500);
});
await scene('deck-next', async () => { await key('ArrowRight'); await idle(1200); });
await scene('deck-back', async () => { await key('ArrowLeft'); await idle(1200); });
await scene('deck-jump', async () => { await ev(`(() => { const s = document.getElementById('page'); s.value = String(S.ui + 6); s.dispatchEvent(new Event('change')); return 1; })()`); await idle(2000); });
await scene('deck-sentence', async () => { const p = await centre('.hlrect', 0); if (!p) { con.push('[deck-sentence] no sentence'); return; } await mouse('mouseMoved', ...p); await sleep(700); await click(...p); await sleep(1200); await key('Escape'); await sleep(600); });
await scene('deck-fill', async () => { await key('z'); await sleep(2200); await key('z'); await sleep(2000); });
// (the study from a deck and back: the camera up from the desk the slide lies on, and down to it again)
await scene('deck-glass', async () => {
  const [x0, y0] = [W * .55, H * .4]; await mouse('mouseMoved', x0, y0); await ev(`window.Glass.take(${x0}, ${y0}, 2.2); 1`); await sleep(1400);
  for (let k = 1; k <= 8; k++) { await ev(`window.Glass.move(${x0 - W * .23 * k / 8}, ${y0 + H * .2 * k / 8}); 1`); await sleep(110); }
  await sleep(1200); await ev('window.Glass.put(); 1'); await sleep(900);
});
await scene('deck-theme', async () => { for (let k = 0; k < 3; k++) { await key('d'); await sleep(900); } });
await scene('deck-study', async () => { await key('s'); await browsing(); await looked(); await sleep(1200); });
await scene('deck-study-leave', async () => { await key('Escape'); await idle(2000); await sleep(1500); });
// (another book taken from the desk's pile while the slide lies there: the slide goes as the book comes)
await scene('deck-study-take', async () => {
  await key('s'); await browsing(); await looked();
  const it = JSON.parse(await ev('JSON.stringify(window.__shelfItems?.() || [])') || '[]').filter((i) => i.desk >= 0 && !i.gone && i.id)[0];
  if (!it) { con.push('[deck-study-take] no book on the desk'); return; }
  await mouse('mouseMoved', it.x, it.y); await sleep(700); await click(it.x, it.y); await idle(3000, 60000); await sleep(1200);
});
await scene('deck-close', async () => { await ev(`openBook(${JSON.stringify(BOOK)}, ${+PAGE}); 1`); await idle(3000, 120000); await sleep(1500); });
// (a deck taken in the study as a book is: its volume drawn from the pile or a case, carried down and set over its sheets, slid off, the camera landing on them.
// From a book, and from a deck; each time a deck of the pile and one of a case)
const decksAt = async (where) => JSON.parse(await ev(`JSON.stringify((() => { const d = new Set(S.books.filter((b) => b.deck && b.pages.length).map((b) => b.id));
  return (window.__shelfItems?.() || []).filter((i) => d.has(i.id) && !i.gone && i.id !== S.book.id && (${where === 'pile' ? 'i.desk >= 0' : 'i.desk < 0'})); })())`) || '[]');
const study = async () => { await key('s'); await browsing(); await looked(); await sleep(800); };
const takeDeck = async (where, name) => {
  await study();
  const it = (await decksAt(where))[0];
  if (!it) { con.push(`[${name}] no deck on the ${where}`); return; }
  if (where === 'pile') { await mouse('mouseMoved', it.x, it.y); await sleep(700); await click(it.x, it.y); }
  else await ev(`window.BookAnim.choose(${JSON.stringify(it.id)}); 1`);
  await idle(3000, 120000); await sleep(1500);
};
await scene('deck-pile', async () => takeDeck('pile', 'deck-pile'));
await scene('deck-deck-case', async () => takeDeck('case', 'deck-deck-case'));
await scene('deck-deck-pile', async () => takeDeck('pile', 'deck-deck-pile'));
await scene('deck-close-2', async () => { await ev(`openBook(${JSON.stringify(BOOK)}, ${+PAGE}); 1`); await idle(3000, 120000); await sleep(1500); });
await scene('deck-case', async () => takeDeck('case', 'deck-case'));
await scene('deck-close-3', async () => { await ev(`openBook(${JSON.stringify(BOOK)}, ${+PAGE}); 1`); await idle(3000, 120000); await sleep(1500); });

await send('Page.stopScreencast');
await sleep(300);
times.sort((a, b) => a[1] - b[1]);
fs.writeFileSync(`${OUT}/times.json`, JSON.stringify(times));
fs.writeFileSync(`${OUT}/acts.json`, JSON.stringify(acts));
fs.writeFileSync(`${OUT}/console.txt`, con.join('\n'));
console.log('frames', n, 'scenarios', acts.length, 'console lines', con.length);
process.exit(0);
