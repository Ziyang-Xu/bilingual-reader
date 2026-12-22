// Frame times of every change of view, one after another, at the window size and density the reader is
// used at: for each, the frames the page drew (rAF stamps), the long ones, and what the browser says
// held a frame up (long animation frames, with their scripts). Run by jank.sh; no pictures are kept.
// env: BASE, PORT, W, H, DPR, BOOK (id:page), SKY (day|dusk|night), LAMP (0|1), OUT (json), ONLY (scenes), INIT (script run before the page's own)
// (a long frame with no script behind it is the GPU's: the main thread waiting on a full command buffer)
import fs from 'node:fs';

const PORT = process.env.PORT || 9333, BASE = process.env.BASE || 'http://127.0.0.1:8766';
const W = +(process.env.W || 1711), H = +(process.env.H || 1020), DPR = +(process.env.DPR || 2);
const [BOOK, PAGE] = (process.env.BOOK || 'seymour-epub:11').split(':');
const ONLY = (process.env.ONLY || '').split(',').filter(Boolean);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const GUARD = `(() => { const f = window.fetch.bind(window); window.fetch = (input, init = {}) => { const url = typeof input === 'string' ? input : input.url;
  const method = (init.method || (typeof input === 'object' && input.method) || 'GET').toUpperCase();
  if (method !== 'GET' && method !== 'HEAD' && /(^|\\/)api\\//.test(url)) return Promise.resolve(new Response('{"ok":true,"id":"t"}', { status: 200, headers: { 'Content-Type': 'application/json' } }));
  return f(input, init); }; })();`;
const target = await (await fetch(`http://127.0.0.1:${PORT}/json/new?about:blank`, { method: 'PUT' })).json();
const ws = new WebSocket(target.webSocketDebuggerUrl);
let id = 0; const pend = new Map();
ws.onmessage = (m) => { const d = JSON.parse(m.data); if (pend.has(d.id)) { pend.get(d.id)(d.result ?? { error: d.error }); pend.delete(d.id); } };
const send = (method, params = {}) => new Promise((r) => { pend.set(++id, r); ws.send(JSON.stringify({ id, method, params })); });
await new Promise((r) => { ws.onopen = r; });
const ev = async (e) => { const r = await send('Runtime.evaluate', { expression: e, awaitPromise: true, returnByValue: true }); if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text); return r.result?.value; };
const VK = { ArrowLeft: 37, ArrowRight: 39, Escape: 27 };
const key = async (k) => { for (const type of ['keyDown', 'keyUp']) await send('Input.dispatchKeyEvent', { type, key: k, code: k.length === 1 ? 'Key' + k.toUpperCase() : k, windowsVirtualKeyCode: VK[k] ?? k.toUpperCase().charCodeAt(0), text: type === 'keyDown' && k.length === 1 ? k : undefined }); };
await send('Runtime.enable'); await send('Page.enable');
await send('Page.addScriptToEvaluateOnNewDocument', { source: GUARD });
if (process.env.INIT) await send('Page.addScriptToEvaluateOnNewDocument', { source: process.env.INIT });   // (e.g. INIT='globalThis.__loPx = 6': a knob set before the page's own scripts run)
await send('Emulation.setDeviceMetricsOverride', { width: W, height: H, deviceScaleFactor: DPR, mobile: false });
await send('Page.navigate', { url: `${BASE}/data/books.json` }); await sleep(300);
await ev(`localStorage.clear(); localStorage.setItem('studySky', ${JSON.stringify(process.env.SKY || 'night')}); localStorage.setItem('lamp', JSON.stringify({ on: ${process.env.LAMP !== '0'} })); 1`);
await send('Page.navigate', { url: `${BASE}/#book=${BOOK}&page=${PAGE}` }); await sleep(3500);
await ev(`(() => { window.__fr = []; window.__loaf = [];
  const loop = (ts) => { window.__fr.push(ts); requestAnimationFrame(loop); }; requestAnimationFrame(loop);
  try { new PerformanceObserver((l) => { for (const e of l.getEntries()) window.__loaf.push({ s: e.startTime, d: e.duration, r: e.renderStart, sc: (e.scripts || []).map((x) => ({ d: x.duration, f: x.sourceFunctionName || x.invoker, u: (x.sourceURL || '').split('/').pop().split('?')[0], l: x.sourceCharPosition })).slice(0, 3) }); }).observe({ type: 'long-animation-frame', buffered: true }); } catch (e) {}
  return 1; })()`);
const results = [];
async function scene(name, act, wait) {
  if (ONLY.length && !ONLY.includes(name)) return;
  await sleep(600);
  const t0 = await ev('performance.now()');
  await act(); await sleep(wait);
  const t1 = await ev('performance.now()');
  const r = await ev(`(() => { const f = window.__fr.filter((x) => x >= ${t0} && x <= ${t1}); const dt = []; for (let i = 1; i < f.length; i++) dt.push(f[i] - f[i - 1]);
    const lo = window.__loaf.filter((e) => e.s + e.d >= ${t0} && e.s <= ${t1}).sort((a, b) => b.d - a.d).slice(0, 3);
    const s = [...dt].sort((a, b) => a - b); return { n: f.length, med: s[s.length >> 1] || 0, p95: s[Math.floor(s.length * .95)] || 0, max: s[s.length - 1] || 0,
      over33: dt.filter((d) => d > 33.5).length, over50: dt.filter((d) => d > 50).length, over100: dt.filter((d) => d > 100).length,
      worst: dt.map((d, i) => [Math.round(f[i] - ${t0}), Math.round(d)]).filter((a) => a[1] > 50).slice(0, 8),
      loaf: lo.map((e) => ({ at: Math.round(e.s - ${t0}), dur: Math.round(e.d), render: Math.round(e.r - e.s), scripts: e.sc })) }; })()`);
  results.push({ name, ...r });
  console.log(`${name.padEnd(14)} n=${String(r.n).padStart(3)} med ${r.med.toFixed(1)} p95 ${r.p95.toFixed(1)} max ${r.max.toFixed(0).padStart(4)}  >33:${r.over33} >50:${r.over50} >100:${r.over100}  ${JSON.stringify(r.worst)}`);
}
const open = () => ev('window.BookAnim.openShelf(); 1'), leave = () => ev('window.BookAnim.leaveShelf(); 1');
const place = (re) => () => ev(`[...document.querySelectorAll('.sh-places button')].find((b) => ${re}.test(b.textContent))?.click(); 1`);
await scene('read→study', open, 3300);
await scene('study→read', leave, 3300);
await scene('read→study 2', open, 3300);
await scene('desk→shelf', place('/书架/'), 3000);
await scene('shelf→desk', place('/书桌/'), 3000);
await scene('desk→shelf 2', place('/书架/'), 3000);
await scene('shelf→read', leave, 3300);
await scene('fill on', () => key('z'), 2800);
await scene('fill off', () => key('z'), 2800);
await scene('turn →', () => key('ArrowRight'), 1600);
await scene('turn ←', () => key('ArrowLeft'), 1600);
await scene('read→study 3', open, 3300);
await scene('lamp', () => key('l'), 1500);
await scene('sky', () => ev(`document.querySelector('.sh-sky button[data-sky="day"]')?.click(); 1`), 2500);
await scene('study→read 2', leave, 3300);
if (process.env.OUT) fs.writeFileSync(process.env.OUT, JSON.stringify(results, null, 1));
ws.close(); await fetch(`http://127.0.0.1:${PORT}/json/close/${target.id}`).catch(() => {});
