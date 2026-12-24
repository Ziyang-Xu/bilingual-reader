// The fixed-pose pixel guard (docs/refactor-2026-12.md): still frames of poses that a refactor must leave
// as they are, 1711x1020 at DPR 2, on a test server (never the user's 8765): the book open at rest, the leaf
// held at u = 0.25 / 0.5 / 0.75 (window.__leafHold, localStorage.bkProbe), a jump's riffle held at three points,
// the desk view and the shelf view; each with the lamp off (by day) and on (by night).
//   BASE=http://127.0.0.1:8766 node tools/dev/pixguard.mjs OUT_DIR      (then: python3 tools/dev/pixguard.py REF_DIR OUT_DIR)
// A headless Chrome of its own on PORT (default 9334), its own profile: killed by pid after. The frames are PNG;
// delete them when done. env: INIT (a script run before the page's own), BOOK (id:page, default der-zauberberg-0be246:12), W, H, DPR, LAMPS (off,on), ONLY (poses, comma: rest, hold, ends, edges, riffle, desk, shelf)
import fs from 'node:fs';
import { spawn } from 'node:child_process';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const BASE = process.env.BASE || 'http://127.0.0.1:8766';
if (/:8765\b/.test(BASE)) { console.error('pixguard: not the user\'s 8765'); process.exit(2); }
const OUT = process.argv[2]; if (!OUT) { console.error('usage: pixguard.mjs OUT_DIR'); process.exit(2); }
fs.mkdirSync(OUT, { recursive: true });
const PORT = +(process.env.PORT || 9334), W = +(process.env.W || 1711), H = +(process.env.H || 1020);
const [BOOK, PAGE] = (process.env.BOOK || 'der-zauberberg-0be246:12').split(':');
const LAMPS = (process.env.LAMPS || 'off,on').split(',');
const ONLY = (process.env.ONLY || '').split(',').filter(Boolean);
const prof = fs.mkdtempSync(`${process.env.TMPDIR || '/tmp'}/pixprof.`);
const chrome = spawn('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', ['--headless=new', '--mute-audio', `--remote-debugging-port=${PORT}`,
  `--force-device-scale-factor=${process.env.DPR || 2}`, `--user-data-dir=${prof}`, '--no-first-run', 'about:blank'], { stdio: 'ignore' });
const GUARD = `(() => { const f = window.fetch.bind(window); window.fetch = (input, init = {}) => { const url = typeof input === 'string' ? input : input.url;
  const method = (init.method || (typeof input === 'object' && input.method) || 'GET').toUpperCase();
  if (method !== 'GET' && method !== 'HEAD' && /(^|\\/)api\\//.test(url)) return Promise.resolve(new Response('{"ok":true,"id":"t"}', { status: 200, headers: { 'Content-Type': 'application/json' } }));
  return f(input, init); }; })();`;
// (the page's own dice fixed, so that a pile of books or a crystal's start is the same on every run)
const SEED = `(() => { let a = 0x9e3779b9; Math.random = () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; })();`;
// (the watch tells the time by Date.now(): held at a minute of its own, else the two runs' hands differ by the minutes between them; the turns'
// 8 s watchdog slowed with trueTurnSlow, else a leaf held for a long shot is let go of)
const FIXED = `Date.now = () => 1766041715000;`;
const con = [];
try {
  for (let i = 0; i < 60; i++) { try { await fetch(`http://127.0.0.1:${PORT}/json/version`); break; } catch { await sleep(200); } }
  const target = await (await fetch(`http://127.0.0.1:${PORT}/json/new?about:blank`, { method: 'PUT' })).json();
  const ws = new WebSocket(target.webSocketDebuggerUrl);
  let id = 0; const pend = new Map();
  const send = (method, params = {}) => new Promise((r) => { pend.set(++id, r); ws.send(JSON.stringify({ id, method, params })); });
  ws.onmessage = (m) => { const d = JSON.parse(m.data);
    if (pend.has(d.id)) { pend.get(d.id)(d.result ?? { error: d.error }); pend.delete(d.id); return; }
    if (d.method === 'Runtime.exceptionThrown') con.push(`EXC ${(d.params.exceptionDetails.exception?.description || d.params.exceptionDetails.text).slice(0, 300)}`);
    if (d.method === 'Runtime.consoleAPICalled' && /error|warn/.test(d.params.type)) con.push(`${d.params.type} ${d.params.args.map((a) => a.value ?? a.description).join(' ').slice(0, 200)}`); };
  await new Promise((r) => { ws.onopen = r; });
  await send('Runtime.enable'); await send('Page.enable');
  await send('Page.addScriptToEvaluateOnNewDocument', { source: SEED + FIXED + GUARD + (process.env.INIT || '') });   // (INIT: a script run before the page's own, e.g. a knob of the page)
  const ev = async (e) => { const r = await send('Runtime.evaluate', { expression: e, awaitPromise: true, returnByValue: true }); if (r.exceptionDetails) { con.push(`eval ${r.exceptionDetails.exception?.description?.slice(0, 300)}`); return null; } return r.result?.value; };
  const busy = () => ev('!!(window.BookAnim && BookAnim.busy()) || !!(typeof S !== "undefined" && (S.opening || (S.turn && S.turn.state !== "idle"))) || document.body.classList.contains("bk-hide")');
  const idle = async (min = 600, max = 60000) => { const t0 = Date.now(); let q = 0; await sleep(min); while (Date.now() - t0 < max) { q = (await busy()) ? 0 : q + 1; if (q >= 5) return true; await sleep(100); } con.push('idle: TIMEOUT'); return false; };
  const VK = { ArrowLeft: 37, ArrowRight: 39, Escape: 27 };
  const key = async (k) => { for (const type of ['keyDown', 'keyUp']) await send('Input.dispatchKeyEvent', { type, key: k, code: k.length === 1 ? 'Key' + k.toUpperCase() : k, windowsVirtualKeyCode: VK[k] ?? k.toUpperCase().charCodeAt(0), text: type === 'keyDown' && k.length === 1 ? k : undefined }); };
  const shot = async (name) => { const r = await send('Page.captureScreenshot', { format: 'png' }); fs.writeFileSync(`${OUT}/${name}.png`, Buffer.from(r.data, 'base64')); console.log('shot', name); };
  const want = (n) => (ONLY.length ? ONLY.includes(n) : n !== 'ends' && n !== 'edges');         // (ends, edges: only when asked for)
  await send('Emulation.setDeviceMetricsOverride', { width: W, height: H, deviceScaleFactor: 0, mobile: false });
  for (const lamp of LAMPS) {
    const on = lamp === 'on';
    await send('Page.navigate', { url: `${BASE}/data/books.json` }); await sleep(300);
    await ev(`localStorage.clear(); localStorage.setItem('studySky','${on ? 'night' : 'day'}'); localStorage.setItem('lamp', JSON.stringify({on:${on}})); localStorage.setItem('bkProbe','1'); localStorage.setItem('trueTurnSlow','20'); 1`);
    await send('Page.navigate', { url: `${BASE}/#book=${BOOK}&page=${PAGE}` });
    await sleep(2500); await idle(3000, 120000); await sleep(2000);
    if (want('rest')) await shot(`${lamp}-rest`);
    // the leaf held (one turn forwards): its time set by hand
    if (want('hold')) {
      await ev('window.__leafHold = 0; 1'); await key('ArrowRight'); await sleep(2500);
      for (const u of [0.25, 0.5, 0.75]) { await ev(`window.__leafHold = ${u}; 1`); await sleep(500); await shot(`${lamp}-leaf-${String(u).replace('.', '')}`); }
      await ev('window.__leafHold = undefined; 1'); await idle(2500, 60000); await sleep(1500);
    }
    // the two ends of a turn: the leaf at its start (u = 0) against the page at rest, the leaf at its landing (u = 1) against the page come to, once the turn is
    // over (the gutter's band: the leaf's normals and the page's, tools/dev/gutterband.py)
    if (want('ends')) {
      await ev('window.__leafHold = 0; 1'); await key('ArrowRight'); await sleep(2500);
      await shot(`${lamp}-end-start`);
      await ev('window.__leafHold = 1; 1'); await sleep(700); await shot(`${lamp}-end-landed`);
      await ev('window.__leafHold = undefined; 1'); await idle(2500, 60000); await sleep(2000); await shot(`${lamp}-end-next`);
    }
    // the fore-edges through a turn (tools/dev/foreedge.py: the bookcheck's measure of the strips beside the pages, on frames of a leaf held at 0, .1 ... 1)
    if (want('edges')) {
      const rects = await ev(`JSON.stringify({ pages: [...document.querySelectorAll('#pagebox > .row:not(.turning) .sheet:not(.blank)'), ...document.querySelectorAll('#trans > .row:not(.turning) .sheet:not(.blank)')].map((e) => { const r = e.getBoundingClientRect(); return [r.left, r.top, r.right, r.bottom]; }),
        edges: [...document.querySelectorAll('#pagebox > .row:not(.turning) > .edges'), ...document.querySelectorAll('#trans > .row:not(.turning) > .edges')].map((e) => parseFloat(e.style.width) || 0) })`);
      fs.writeFileSync(`${OUT}/${lamp}-rects.json`, rects);
      await shot(`${lamp}-edge-rest`);
      await ev('window.__leafHold = 0; 1'); await key('ArrowRight'); await sleep(2500);
      for (let k = 0; k <= 10; k++) { await ev(`window.__leafHold = ${k / 10}; 1`); await sleep(450); await shot(`${lamp}-edge-${String(k).padStart(2, '0')}`); }
      await ev('window.__leafHold = undefined; 1'); await idle(2500, 60000); await sleep(2000); await shot(`${lamp}-edge-next`);
    }
    // a jump: the riffle held at three points
    if (want('riffle')) {
      await ev('window.__leafHold = 0; 1');
      await ev(`(() => { const s = document.getElementById('page'); s.value = String(S.ui + 14); s.dispatchEvent(new Event('change')); return 1; })()`);
      await sleep(3500);
      for (const u of [0.2, 0.5, 0.8]) { await ev(`window.__leafHold = ${u}; 1`); await sleep(500); await shot(`${lamp}-riffle-${String(u).replace('.', '')}`); }
      await ev('window.__leafHold = undefined; 1'); await idle(3000, 60000); await sleep(1500);
    }
    // the study: the desk, then the cases
    if (want('desk') || want('shelf')) {
      // (the study sways by itself a little, whatever the camera was left at: the frames of it are taken with the page asked for reduced motion, which stills the sway)
      await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
      await key('s');
      for (let t = 0; t < 600; t++) { if (await ev('!!window.__bkState?.().browsing')) break; await sleep(100); }
      const looked = async () => { for (let t = 0; t < 120; t++) { await sleep(100); if (await ev('!!window.__studyLook?.()?.settled')) return; } };
      await looked(); await sleep(1500);
      if (want('desk')) { await ev('document.querySelector(\'.sh-places [data-i="1"]\')?.click(); 1'); await sleep(300); await looked(); await sleep(1500); await shot(`${lamp}-desk`); }
      if (want('shelf')) { await ev('document.querySelector(\'.sh-places [data-i="2"]\')?.click(); 1'); await sleep(300); await looked(); await sleep(1500); await shot(`${lamp}-shelf`); }
      await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'no-preference' }] });
    }
  }
  console.log('console:', con.length ? '\n' + con.join('\n') : 'clean');
  ws.close();
} finally {
  chrome.kill(); await sleep(800);
  try { chrome.kill('SIGKILL'); } catch {}
  fs.rmSync(prof, { recursive: true, force: true });
}
