// The scene's consistency probe (docs/physics.md, step 0), run by consistency.sh. Plays the camera's
// moves with localStorage.bkTrace = '1' (book.js trace(): every frame drawn, its camera matrices and where
// known points land) and measures, per scene:
//   rayErr    how far the eye the crystals trace from (camPos) is from the rays of the camera's own
//             matrices: 0 for one pinhole; a blend of a perspective and an orthographic projection is none
//   ortho     (old traces: frames with the crystals' view rays blended towards straight down; gone, ISSUE-41 step 4)
//   flat      frames in which the book is drawn with its perspective partly or wholly undone (flatK), and
//             how far that puts its page corners from where the one camera has them (px)
//   dom       at hand-over, the book's page corners against the reader's pages (px)
//   path      the camera's path as it is seen: 18 fixed points of the room on the window, frame after frame:
//             their speed (px / ms) and the largest kink (a change of speed between neighbouring frames)
// env: PORT, OUT, BASE, W, H, BOOK (id:page), ONLY, TRUECAM=1 (the one-camera mode of book.js, localStorage.trueCam), TRUEBOOK=1 (the book drawn on the 3D paper, localStorage.trueBook), TRUETURN=1 (and its leaf simulated in the model, localStorage.trueTurn)
import fs from 'node:fs';
import { analyse } from './consistency_lib.mjs';

const PORT = process.env.PORT || 9334, OUT = process.env.OUT || 'out';
const BASE = process.env.BASE || 'http://127.0.0.1:8766';
const W = +(process.env.W || 1440), H = +(process.env.H || 900);
const [BOOK, PAGE] = (process.env.BOOK || 'der-zauberberg-0be246:40').split(':');
const ONLY = (process.env.ONLY || '').split(',').filter(Boolean);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const GUARD = `(() => { const f = window.fetch.bind(window);
  window.fetch = (input, init = {}) => { const url = typeof input === 'string' ? input : input.url;
    const method = (init.method || (typeof input === 'object' && input.method) || 'GET').toUpperCase();
    if (method !== 'GET' && method !== 'HEAD' && /(^|\\/)api\\//.test(url)) return Promise.resolve(new Response('{"ok":true,"id":"t"}', { status: 200, headers: { 'Content-Type': 'application/json' } }));
    return f(input, init); }; })();`;

if (process.argv[2] === '--reanalyse') {              // (traces kept in a directory, analysed again: no browser)
  const dir = process.argv[3], res = [];
  for (const f of fs.readdirSync(dir).filter((n) => /^trace-.*\.json$/.test(n)).sort()) res.push(analyse(f.slice(6, -5), JSON.parse(fs.readFileSync(`${dir}/${f}`)), W, H));
  console.log(report(res, '(reanalysed)'));
  process.exit(0);
}
const target = await (await fetch(`http://127.0.0.1:${PORT}/json/new?about:blank`, { method: 'PUT' })).json();
const ws = new WebSocket(target.webSocketDebuggerUrl);
let id = 0;
const pend = new Map(), con = [];
const send = (method, params = {}) => new Promise((r) => { pend.set(++id, r); ws.send(JSON.stringify({ id, method, params })); });
ws.onmessage = (m) => {
  const d = JSON.parse(m.data);
  if (pend.has(d.id)) { pend.get(d.id)(d.result ?? { error: d.error }); pend.delete(d.id); return; }
  if (d.method === 'Runtime.exceptionThrown') con.push(`EXC ${(d.params.exceptionDetails.exception?.description || d.params.exceptionDetails.text).slice(0, 300)}`);
};
await new Promise((r) => { ws.onopen = r; });
await send('Runtime.enable'); await send('Page.enable');
await send('Page.addScriptToEvaluateOnNewDocument', { source: GUARD });
const ev = async (e) => { const r = await send('Runtime.evaluate', { expression: e, awaitPromise: true, returnByValue: true }); if (r.exceptionDetails) { con.push(`eval ${r.exceptionDetails.exception?.description?.slice(0, 300)}`); return null; } return r.result?.value; };
const VK = { ArrowLeft: 37, ArrowRight: 39, Escape: 27 };
const key = async (k) => { for (const type of ['keyDown', 'keyUp']) await send('Input.dispatchKeyEvent', { type, key: k, code: k.length === 1 ? 'Key' + k.toUpperCase() : k, windowsVirtualKeyCode: VK[k] ?? k.toUpperCase().charCodeAt(0), text: type === 'keyDown' && k.length === 1 ? k : undefined }); };
const busy = () => ev('!!(window.BookAnim && BookAnim.busy()) || !!(typeof S !== "undefined" && (S.opening || S.turn.state !== "idle")) || document.body.classList.contains("bk-hide")');
const idle = async (min = 600, max = 60000) => { const t0 = Date.now(); let q = 0; await sleep(min); while (Date.now() - t0 < max) { q = (await busy()) ? 0 : q + 1; if (q >= 5) return true; await sleep(100); } return false; };
const browsing = async (max = 60000) => { const t0 = Date.now(); while (Date.now() - t0 < max) { if (await ev('!!window.__bkState?.().browsing')) return true; await sleep(100); } return false; };
const looked = async () => { for (let t = 0; t < 150; t++) { await sleep(100); if (await ev('!!window.__studyLook?.()?.settled')) return; } };

await send('Emulation.setDeviceMetricsOverride', { width: W, height: H, deviceScaleFactor: 0, mobile: false });
await send('Page.navigate', { url: `${BASE}/data/books.json` }); await sleep(300);
await ev(`localStorage.clear(); localStorage.setItem('studySky', 'day'); localStorage.setItem('bkTrace', '1'); ${process.env.TRUECAM === '1' ? "localStorage.setItem('trueCam', '1');" : ''} ${process.env.TRUEBOOK === '1' ? "localStorage.setItem('trueBook', '1');" : process.env.TRUEBOOK === '0' ? "localStorage.setItem('trueBook','0');" : ''} ${process.env.TRUETURN === '1' ? "localStorage.setItem('trueTurn', '1');" : process.env.TRUETURN === '0' ? "localStorage.setItem('trueTurn','0');" : ''} 1`);


function report(results, what) {
  const L = [`consistency probe ${new Date().toISOString()}  ${what}  (GPU time is unreliable while an OCR job runs: only geometry counts)`, ''];
  for (const r of results) {
    L.push(`## ${r.name}  (${r.frames} frames, ${r.seconds}s)`);
    if (r.note) { L.push('  ' + r.note, ''); continue; }
    L.push(`  pinhole       perspective frames: max distance of crystals' eye from the camera's rays ${r.rayErr} px; frames square over the book (parallel rays) ${r.ortho1}`);
    L.push(`  book flat     frames with flatK > 0: ${r.flatFrames} (blended: ${r.flatMid})   page corners drawn vs by the one camera: max ${r.bookFlatVsTrue} px  (while blended: ${r.bookFlatVsTrueMid} px)`);
    L.push(`  book vs DOM   ${r.domN} samples at hand-over: page-top box of the book as drawn against the reader's pages, max ${r.domMax} px  ${r.domAt}`);
    if (r.hitMax) L.push(`  true book     the reader's (invisible) pages against the model, where a click lands: max ${r.hitMax} px (the layer is not seen: not a seam)`);
    L.push(`  camera path   18 fixed points seen: speed max ${r.speedMax} px/ms (median ${r.speedMed}), largest kink ${r.kink} (at ${r.kinkAt}); eye distance D ${r.D[0]}..${r.D[1]}; ${r.lightFrames} light-taking frames (square, never shown) left out`);
    L.push('');
  }
  return L.join('\n');
}
const results = [];
async function scene(name, play) {
  if (ONLY.length && !ONLY.includes(name)) return;
  console.log('consistency', name);
  await ev('window.__bkTrace.length = 0; 1');
  try { await play(); } catch (e) { con.push(`[${name}] ${e.message}`); }
  const tr = await ev('JSON.stringify(window.__bkTrace)');
  const frames = JSON.parse(tr || '[]');
  fs.mkdirSync(OUT, { recursive: true });
  fs.writeFileSync(`${OUT}/trace-${name}.json`, JSON.stringify(frames));
  results.push(analyse(name, frames));
}

// open the book at the hash (the launch: the book comes off the shelf / desk, opens, the camera comes
// down over it and hands over to the reader)
await ev('1');
await send('Page.navigate', { url: `${BASE}/#book=${BOOK}&page=${PAGE}` });
await sleep(800);
await ev('window.__bkTrace.length = 0; 1');
await scene('launch', async () => { await sleep(2500); await idle(5000, 120000); await sleep(2500); });
await scene('study-up', async () => { await key('s'); await browsing(); await looked(); await sleep(1200); });
await scene('study-down', async () => { await key('Escape'); await idle(2000, 60000); await sleep(1500); });
await scene('turn', async () => { await key('ArrowRight'); await idle(1200, 30000); await sleep(800); await key('ArrowLeft'); await idle(1200, 30000); await sleep(800); });
await scene('shelf-go', async () => {
  await key('s'); await browsing(); await looked();
  for (const i of [1, 2, 0]) { await ev(`document.querySelector('.sh-places [data-i="${i}"]')?.click(); 1`); await sleep(300); await looked(); await sleep(700); }
  await key('Escape'); await idle(2000, 60000); await sleep(1500);
});

fs.writeFileSync(`${OUT}/consistency.json`, JSON.stringify(results, null, 1));
const text = report(results, `${W}x${H}  ${BOOK}:${PAGE}  trueCam ${process.env.TRUECAM === '1' ? 'on' : 'off'}  trueBook ${process.env.TRUEBOOK === '1' ? 'on' : 'off'}`);
fs.writeFileSync(`${OUT}/report.txt`, text + (con.length ? '\nconsole:\n' + con.join('\n') : '\nconsole: clean') + '\n');
console.log(text);
ws.close();
