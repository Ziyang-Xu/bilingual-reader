// Frame times of the reader while it is used (docs/refactor-2026-12.md): 10 key turns (forwards, then back), 2 jumps, 1 book
// taken from the shelf; every requestAnimationFrame interval recorded, each turn's window (from its key to 2.2 s after) told
// apart, and Sched.stats() (web/sched.js: jobs run, the longest, jobs run while not quiet: must be 0) read at the end.
//   BASE=http://127.0.0.1:8766 node tools/dev/perf.mjs [OUT.json]
// env: BOOK (id:page), W, H (1711x1020), DPR (2), LAMP=1 (the desk lamp lit, by night), GAP (ms of reading between turns, 3500), PORT (9335), PROBE=1 (the marks of each turn's start)
// A headless Chrome of its own, killed by pid after. The GPU is looked at before and after (ioreg): if another process holds it
// (the translation, an OCR run, a game) the frame times are not the reader's; the number is printed next to them.
import fs from 'node:fs';
import { spawn, execSync } from 'node:child_process';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const BASE = process.env.BASE || 'http://127.0.0.1:8766';
if (/:8765\b/.test(BASE)) { console.error('perf: not the user\'s 8765'); process.exit(2); }
const PORT = +(process.env.PORT || 9335), W = +(process.env.W || 1711), H = +(process.env.H || 1020), GAP = +(process.env.GAP || 3500);
const [BOOK, PAGE] = (process.env.BOOK || 'der-zauberberg-0be246:12').split(':');
const LAMP = process.env.LAMP === '1';
const gpu = () => { try { return +execSync('ioreg -r -d 1 -c IOAccelerator', { encoding: 'utf8' }).match(/"Device Utilization %"=(\d+)/)[1]; } catch { return -1; } };
const gpu0 = gpu();
const prof = fs.mkdtempSync(`${process.env.TMPDIR || '/tmp'}/perfprof.`);
const chrome = spawn('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', ['--headless=new', '--mute-audio', `--remote-debugging-port=${PORT}`,
  `--force-device-scale-factor=${process.env.DPR || 2}`, `--user-data-dir=${prof}`, '--no-first-run', 'about:blank'], { stdio: 'ignore' });
const GUARD = `(() => { const f = window.fetch.bind(window); window.fetch = (input, init = {}) => { const url = typeof input === 'string' ? input : input.url;
  const method = (init.method || (typeof input === 'object' && input.method) || 'GET').toUpperCase();
  if (method !== 'GET' && method !== 'HEAD' && /(^|\\/)api\\//.test(url)) return Promise.resolve(new Response('{"ok":true,"id":"t"}', { status: 200, headers: { 'Content-Type': 'application/json' } }));
  return f(input, init); }; })();`;
// the page's own recorder: every animation frame's time, the marks of the script, the lifecycle events when there are some
const REC = `(() => { const fr = window.__fr = [], marks = window.__marks = [], evs = window.__evs = [];
  const tick = (t) => { fr.push(+t.toFixed(2)); requestAnimationFrame(tick); }; requestAnimationFrame(tick);
  window.__mark = (name) => marks.push([name, +performance.now().toFixed(2)]);
  for (const s of ['preparing', 'flying', 'landing', 'idle']) addEventListener('turn:' + s, (e) => evs.push([s, +performance.now().toFixed(2)]));
  window.__errs = []; })();`;
const con = [];
let out = null;
try {
  for (let i = 0; i < 60; i++) { try { await fetch(`http://127.0.0.1:${PORT}/json/version`); break; } catch { await sleep(200); } }
  const target = await (await fetch(`http://127.0.0.1:${PORT}/json/new?about:blank`, { method: 'PUT' })).json();
  const ws = new WebSocket(target.webSocketDebuggerUrl);
  let id = 0; const pend = new Map();
  const send = (method, params = {}) => new Promise((r) => { pend.set(++id, r); ws.send(JSON.stringify({ id, method, params })); });
  ws.onmessage = (m) => { const d = JSON.parse(m.data);
    if (pend.has(d.id)) { pend.get(d.id)(d.result ?? { error: d.error }); pend.delete(d.id); return; }
    if (d.method === 'Runtime.exceptionThrown') con.push(`EXC ${(d.params.exceptionDetails.exception?.description || d.params.exceptionDetails.text).slice(0, 300)}`);
    if (d.method === 'Runtime.consoleAPICalled' && /error|warn/.test(d.params.type)) con.push(`${d.params.type} ${d.params.args.map((a) => a.value ?? a.description).join(' ').slice(0, 200)}`);
    if (d.method === 'Log.entryAdded' && /error|warning/.test(d.params.entry.level)) con.push(`log ${d.params.entry.text.slice(0, 300)}`); };
  await new Promise((r) => { ws.onopen = r; });
  await send('Runtime.enable'); await send('Page.enable'); await send('Log.enable');
  await send('Page.addScriptToEvaluateOnNewDocument', { source: GUARD + REC });
  const ev = async (e) => { const r = await send('Runtime.evaluate', { expression: e, awaitPromise: true, returnByValue: true }); if (r.exceptionDetails) { con.push(`eval ${r.exceptionDetails.exception?.description?.slice(0, 300)}`); return null; } return r.result?.value; };
  const busy = () => ev('!!(window.BookAnim && BookAnim.busy()) || !!(typeof S !== "undefined" && (S.opening || S.turn.state !== "idle")) || document.body.classList.contains("bk-hide")');
  const idle = async (min = 600, max = 60000) => { const t0 = Date.now(); let q = 0; await sleep(min); while (Date.now() - t0 < max) { q = (await busy()) ? 0 : q + 1; if (q >= 5) return true; await sleep(100); } con.push('idle: TIMEOUT'); return false; };
  const VK = { ArrowLeft: 37, ArrowRight: 39, Escape: 27 };
  const key = async (k) => { for (const type of ['keyDown', 'keyUp']) await send('Input.dispatchKeyEvent', { type, key: k, code: k.length === 1 ? 'Key' + k.toUpperCase() : k, windowsVirtualKeyCode: VK[k] ?? k.toUpperCase().charCodeAt(0), text: type === 'keyDown' && k.length === 1 ? k : undefined }); };
  const mark = (n) => ev(`window.__mark(${JSON.stringify(n)}); 1`);
  await send('Emulation.setDeviceMetricsOverride', { width: W, height: H, deviceScaleFactor: 0, mobile: false });
  await send('Page.navigate', { url: `${BASE}/data/books.json` }); await sleep(300);
  await ev(`localStorage.clear(); localStorage.setItem('studySky','${LAMP ? 'night' : 'day'}'); localStorage.setItem('lamp', JSON.stringify({on:${LAMP}})); ${process.env.PROBE === '1' ? "localStorage.setItem('bkProbe', '1');" : ''} 1`);
  await send('Page.navigate', { url: `${BASE}/#book=${BOOK}&page=${PAGE}` });
  await sleep(2500); await idle(3000, 120000); await sleep(3000);
  const profs = {};                                       // (PROBE=1: the marks of trueTurn's own start, ms from its first line, book.js __ttProf)
  const windows = [];                                      // [name, from, to] on the page's clock
  const turn = async (name, f) => {
    await mark(name + ':start'); await f(); await sleep(2200); await idle(300, 30000); await mark(name + ':end');
    if (process.env.PROBE === '1') profs[name] = JSON.parse(await ev('JSON.stringify(window.__ttProf || {})'));
    await sleep(GAP);                                      // (the reader reads: the idle work of the page has its time)
  };
  for (let i = 0; i < 10; i++) await turn(`key${i}${i < 5 ? 'F' : 'B'}`, () => key(i < 5 ? 'ArrowRight' : 'ArrowLeft'));
  for (const [n, d] of [['jumpF', 14], ['jumpB', -14]]) {
    await turn(n, () => ev(`(() => { const s = document.getElementById('page'); s.value = String(S.ui + (${d})); s.dispatchEvent(new Event('change')); return 1; })()`));
  }
  // a book taken from the shelf
  await mark('shelf:start');
  await key('s');
  for (let t = 0; t < 600; t++) { if (await ev('!!window.__bkState?.().browsing')) break; await sleep(100); }
  const looked = async () => { for (let t = 0; t < 120; t++) { await sleep(100); if (await ev('!!window.__studyLook?.()?.settled')) return; } };
  await looked(); await sleep(800);
  await ev('document.querySelector(\'.sh-places [data-i="2"]\')?.click(); 1'); await sleep(300); await looked(); await sleep(900);
  const items = JSON.parse(await ev('JSON.stringify(window.__shelfItems?.() || [])') || '[]');
  const it = items.filter((i) => i.type === 'book' && !i.gone && i.desk < 0 && !i.bay && i.id && i.id !== BOOK)[3];
  if (it) {
    const mouse = (type, x, y) => send('Input.dispatchMouseEvent', { type, x, y, button: type === 'mouseMoved' ? 'none' : 'left', clickCount: type === 'mouseMoved' ? 0 : 1 });
    await mouse('mouseMoved', it.x, it.y); await sleep(700); await mouse('mouseMoved', it.x, it.y); await mouse('mousePressed', it.x, it.y); await mouse('mouseReleased', it.x, it.y);
    await idle(3000, 120000); await sleep(1500);
  } else con.push('shelf-take: no book found');
  await mark('shelf:end');
  await sleep(1500);
  const data = JSON.parse(await ev('JSON.stringify({ fr: window.__fr, marks: window.__marks, evs: window.__evs, sched: window.Sched?.stats?.() ?? null, curl: typeof PageCurl !== "undefined", curlRes: performance.getEntriesByType("resource").some((e) => /pagecurl\\.js/.test(e.name)) })'));
  // the windows: a turn's from its key to 2.2 s after (marks name:start .. name:end)
  const stat = (a) => { if (!a.length) return null; const s = [...a].sort((x, y) => x - y), q = (p) => s[Math.min(s.length - 1, Math.floor(p * s.length))]; return { n: a.length, med: +q(.5).toFixed(1), p95: +q(.95).toFixed(1), max: +s[s.length - 1].toFixed(1), over34: a.filter((v) => v > 34).length, over50: a.filter((v) => v > 50).length }; };
  const dts = data.fr.slice(1).map((t, i) => ({ t, dt: t - data.fr[i] }));
  const phases = {};
  const names = [...new Set(data.marks.map((m) => m[0].split(':')[0]))];
  for (const n of names) {
    const a = data.marks.find((m) => m[0] === n + ':start')?.[1], b = data.marks.find((m) => m[0] === n + ':end')?.[1];
    if (a == null || b == null) continue;
    phases[n] = { from: a, to: b, ...stat(dts.filter((d) => d.t >= a && d.t <= b).map((d) => d.dt)), worst: dts.filter((d) => d.t >= a && d.t <= b && d.dt > 34).map((d) => ({ at: +(d.t - a).toFixed(0), dt: +d.dt.toFixed(1) })) };
  }
  const turnDts = dts.filter((d) => Object.entries(phases).some(([n, p]) => n !== 'shelf' && d.t >= p.from && d.t <= p.to)).map((d) => d.dt);
  const shelfDts = dts.filter((d) => phases.shelf && d.t >= phases.shelf.from && d.t <= phases.shelf.to).map((d) => d.dt);
  out = { when: new Date().toISOString(), lamp: LAMP, size: [W, H], gpuBefore: gpu0, gpuAfter: gpu(), turns: stat(turnDts), shelf: stat(shelfDts), phases, sched: data.sched, pagecurl: { loaded: data.curl, fetched: data.curlRes }, profs, evs: data.evs.length, console: con };
  console.log(`GPU utilisation before ${gpu0}% after ${out.gpuAfter}% (the reader's own numbers only if it was low)   lamp ${LAMP ? 'on' : 'off'}   ${W}x${H} DPR ${process.env.DPR || 2}`);
  console.log('all turn windows', JSON.stringify(out.turns));
  console.log('shelf-take window', JSON.stringify(out.shelf));
  for (const [n, p] of Object.entries(phases)) console.log(n.padEnd(8), `n ${p.n} med ${p.med} p95 ${p.p95} max ${p.max}  >34: ${p.over34}  >50: ${p.over50}`, p.worst.length ? ' at ' + p.worst.map((w) => `${w.at}ms:${w.dt}`).join(' ') : '');
  if (process.env.PROBE === '1') for (const [n, p] of Object.entries(profs)) console.log('start of', n.padEnd(7), JSON.stringify(p));
  console.log('Sched.stats()', JSON.stringify(data.sched));
  console.log('pagecurl.js loaded:', data.curl, ' fetched:', data.curlRes);
  console.log('lifecycle events seen', data.evs.length);
  console.log('console:', con.length ? '\n' + con.join('\n') : 'clean');
  if (process.argv[2]) fs.writeFileSync(process.argv[2], JSON.stringify(out, null, 1));
  ws.close();
} finally {
  chrome.kill(); await sleep(800);
  try { chrome.kill('SIGKILL'); } catch {}
  fs.rmSync(prof, { recursive: true, force: true });
}
