// What the page holds on the graphics card, by size: every texture, renderbuffer and buffer made and not deleted, with who made it (the first lines of
// the page's own code in the stack), and the footprint of Chrome's GPU process beside it.
//   BASE=http://127.0.0.1:8766 [DPR=2] [TOP=40] [BOOK=id:page] node tools/dev/gpumem.mjs
// Shown with the book open, then in the study. A headless Chrome of its own, killed after. Never the user's 8765.
import { spawn, execSync } from 'node:child_process'; import fs from 'node:fs';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const BASE = process.env.BASE || 'http://127.0.0.1:8766', PORT = +(process.env.PORT || 9351), DPR = +(process.env.DPR || 2), TOP = +(process.env.TOP || 40);
if (/:8765\b/.test(BASE)) { console.error('gpumem: not the user\'s 8765'); process.exit(2); }
const [BOOK, PAGE] = (process.env.BOOK || 'der-zauberberg-0be246:12').split(':');
const LEDGER = `(() => { const G = WebGL2RenderingContext.prototype, all = window.__gpu = new Map(), bound = new WeakMap(); let ctxN = 0; const ctxId = new WeakMap();
  const B = { [0x8058]: 4, [0x8C43]: 4, [0x881A]: 8, [0x8814]: 16, [0x822D]: 2, [0x822F]: 4, [0x8229]: 1, [0x822B]: 2, [0x8051]: 3, [0x8C41]: 3, [0x81A5]: 2, [0x81A6]: 4, [0x88F0]: 4, [0x8CAC]: 4, [0x8CAD]: 8, [0x8C3A]: 4, [0x822E]: 4, [0x8230]: 8, [0x1908]: 4, [0x1907]: 3, [0x1903]: 1 };
  const who = () => new Error().stack.split('\\n').slice(3).filter((l) => !/three|vendor/.test(l)).slice(0, 3).map((l) => (l.match(/at (?:async )?([\\w.$<>]+)? ?\\(?.*\\/([\\w-]+\\.js)[^:]*:(\\d+)/) || []).slice(1).join(' ')).join(' < ');
  const st = (gl) => { let s = bound.get(gl); if (!s) { bound.set(gl, s = {}); ctxId.set(gl, ++ctxN); } return s; };
  const wrap = (n, f) => { const o = G[n]; G[n] = function (...a) { const r = o.apply(this, a); try { f(this, st(this), a, r); } catch (e) {} return r; }; };
  const key = (t) => t >= 0x8515 && t <= 0x851A ? 0x8513 : t;
  wrap('activeTexture', (g, s, [u]) => { s.unit = u; });
  wrap('bindTexture', (g, s, [t, x]) => { s[(s.unit || 0x84C0) + ':' + t] = x; });
  const tex = (s, t) => s[(s.unit || 0x84C0) + ':' + key(t)];
  const put = (g, x, e) => { if (x) all.set(x, { ctx: ctxId.get(g), by: who(), ...e }); };
  const pyr = (w, h, d, n) => { let t = 0; for (let i = 0; i < n; i++) t += Math.max(1, w >> i) * Math.max(1, h >> i) * d; return t; };
  wrap('texStorage2D', (g, s, [t, n, f, w, h]) => put(g, tex(s, t), { k: 'tex', w, h, n, f, b: pyr(w, h, t === 0x8513 ? 6 : 1, n) * (B[f] || 4) }));
  wrap('texStorage3D', (g, s, [t, n, f, w, h, d]) => put(g, tex(s, t), { k: 'tex3', w, h, d, n, f, b: pyr(w, h, d, n) * (B[f] || 4) }));
  wrap('texImage2D', (g, s, a) => { if (a[1] !== 0) return; const f = a[2], src = a.length < 9 ? a[5] : null, w = src ? src.width : a[3], h = src ? src.height : a[4]; put(g, tex(s, a[0]), { k: 'texI', w, h, n: 1, f, b: w * h * (B[f] || 4) }); });
  wrap('compressedTexImage2D', (g, s, a) => { if (a[1] === 0) put(g, tex(s, a[0]), { k: 'texC', w: a[3], h: a[4], b: a[6]?.byteLength || 0 }); });
  wrap('generateMipmap', (g, s, [t]) => { const e = all.get(tex(s, t)); if (e && e.k === 'texI' && !e.m) { e.m = 1; e.b *= 4 / 3; } });
  wrap('bindRenderbuffer', (g, s, [, r]) => { s.rb = r; });
  wrap('renderbufferStorage', (g, s, [, f, w, h]) => put(g, s.rb, { k: 'rb', w, h, f, b: w * h * (B[f] || 4) }));
  wrap('renderbufferStorageMultisample', (g, s, [, n, f, w, h]) => put(g, s.rb, { k: 'rb x' + n, w, h, f, b: w * h * Math.max(1, n) * (B[f] || 4) }));
  wrap('bindBuffer', (g, s, [t, x]) => { s['b' + t] = x; });
  wrap('bufferData', (g, s, [t, d]) => put(g, s['b' + t], { k: 'buf', b: typeof d === 'number' ? d : d?.byteLength || 0 }));
  for (const n of ['deleteTexture', 'deleteRenderbuffer', 'deleteBuffer']) wrap(n, (g, s, [x]) => { all.delete(x); });
  window.__gpuSum = (top) => { const g = {}; let total = 0; const kinds = {}; for (const e of all.values()) { total += e.b; kinds[e.k] = (kinds[e.k] || 0) + e.b;
      const id = [e.ctx, e.k, e.w || '', e.h || '', e.d || '', 'n' + (e.n || 1), (e.f || 0).toString(16), e.by].join(' '); (g[id] ||= { c: 0, b: 0 }).c++; g[id].b += e.b; }
    return { total: total / 1048576, n: all.size, kinds: Object.fromEntries(Object.entries(kinds).map(([k, v]) => [k, Math.round(v / 1048576)])), canvases: ctxN,
      top: Object.entries(g).sort((a, b) => b[1].b - a[1].b).slice(0, top).map(([k, v]) => (v.b / 1048576).toFixed(1).padStart(7) + ' MB  x' + String(v.c).padEnd(3) + k) }; }; })();`;
const SRC = `(() => { const L = window.__src = []; const by = () => new Error().stack.split('\\n').slice(3).filter((l) => !/three/.test(l)).slice(0, 2).map((l) => (l.match(/at (?:async )?(?:new )?([\\w.$<>]+)? ?\\(?.*\\/([\\w-]+\\.js)[^:]*:(\\d+)/) || []).slice(1).join(' ')).join(' < ');
 const add = (o, k) => { L.push({ r: new WeakRef(o), k, by: by() }); };
 const gc = HTMLCanvasElement.prototype.getContext; HTMLCanvasElement.prototype.getContext = function (t, a) { if (!this.__h) { this.__h = 1; add(this, 'canvas ' + t + (a?.willReadFrequently ? ' cpu' : '')); } return gc.call(this, t, a); };
 const oc = OffscreenCanvas.prototype.getContext; OffscreenCanvas.prototype.getContext = function (t, a) { if (!this.__h) { this.__h = 1; add(this, 'offscreen ' + t + (a?.willReadFrequently ? ' cpu' : '')); } return oc.call(this, t, a); };
 const cb = window.createImageBitmap; window.createImageBitmap = async function (...a) { const w = by(); const b = await cb.apply(this, a); L.push({ r: new WeakRef(b), k: 'bitmap', by: w }); return b; };
 const I = window.Image; window.Image = function (...a) { const i = new I(...a); add(i, 'img'); return i; }; window.Image.prototype = I.prototype;
 const ce = Document.prototype.createElementNS; Document.prototype.createElementNS = function (n, t) { const e = ce.call(this, n, t); if (t === 'img') add(e, 'img'); return e; };
 window.__srcSum = () => { gc_(); const g = {}; const tot = {}; for (const e of L) { const o = e.r.deref(); if (!o) continue; const w = o.naturalWidth || o.width, h = o.naturalHeight || o.height; if (!w || !h) continue; const b = w * h * 4; tot[e.k] = (tot[e.k] || 0) + b; const id = [e.k, w, h, e.by].join(' '); (g[id] ||= { c: 0, b: 0 }).c++; g[id].b += b; }
  return Object.entries(tot).map(([k, v]) => k + ': ' + Math.round(v / 1048576) + ' MB').concat(Object.entries(g).sort((a, b) => b[1].b - a[1].b).slice(0, 60).map(([k, v]) => (v.b / 1048576).toFixed(1).padStart(7) + ' MB  x' + String(v.c).padEnd(3) + k)); };
 const gc_ = () => { try { window.gc(); } catch {} }; })();`;
const prof = fs.mkdtempSync(`${process.env.TMPDIR || '/tmp'}/gpumem.`);
const ch = spawn('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', ['--headless=new', '--mute-audio', `--remote-debugging-port=${PORT}`, `--force-device-scale-factor=${DPR}`, `--user-data-dir=${prof}`, '--no-first-run', '--js-flags=--expose-gc', 'about:blank'], { stdio: 'ignore' });
const foot = () => { try { const rows = (execSync('ps -axo pid,ppid,command') + '').split('\n').filter((l) => l.trim().split(/\s+/)[1] === String(ch.pid));
  const one = (re) => { const l = rows.filter((x) => re.test(x)); return l.map((x) => (execSync(`footprint -p ${x.trim().split(/\s+/)[0]} 2>/dev/null`) + '').match(/phys_footprint: ([\d.]+ \wB)/)?.[1]).join(' + '); };
  return `gpu process ${one(/type=gpu-process/)}, renderers ${one(/type=renderer/)}`; } catch (e) { return String(e).slice(0, 80); } };
try {
  for (let i = 0; i < 60; i++) { try { await fetch(`http://127.0.0.1:${PORT}/json/version`); break; } catch { await sleep(200); } }
  const t = await (await fetch(`http://127.0.0.1:${PORT}/json/new?about:blank`, { method: 'PUT' })).json(), ws = new WebSocket(t.webSocketDebuggerUrl); let id = 0; const pend = new Map();
  const send = (method, params = {}) => new Promise((r) => { pend.set(++id, r); ws.send(JSON.stringify({ id, method, params })); });
  ws.onmessage = (m) => { const d = JSON.parse(m.data); if (pend.has(d.id)) { pend.get(d.id)(d.result); pend.delete(d.id); } };
  await new Promise((r) => { ws.onopen = r; });
  const ev = async (e) => (await send('Runtime.evaluate', { expression: e, awaitPromise: true, returnByValue: true }))?.result?.value;
  await send('Page.enable'); await send('Page.addScriptToEvaluateOnNewDocument', { source: LEDGER + SRC });
  await send('Emulation.setDeviceMetricsOverride', { width: 1512, height: 900, deviceScaleFactor: 0, mobile: false });
  const say = async (n, top) => { const s = await ev(`window.__gpuSum(${top})`); console.log(`\n== ${n}: ${Math.round(s.total)} MB in ${s.n} (${JSON.stringify(s.kinds)}), ${s.canvases} contexts | ${foot()}`); for (const l of s.top) console.log(l); };
  await send('Page.navigate', { url: `${BASE}/#book=${BOOK}&page=${PAGE}` }); await sleep(12000); await say('book open', 0);
  for (const type of ['keyDown', 'keyUp']) await send('Input.dispatchKeyEvent', { type, key: 's', code: 'KeyS', windowsVirtualKeyCode: 83 });
  await sleep(9000); await say('study', TOP);
  await ev('gc()'); await sleep(500); console.log('\n== the pictures they were made from, still held'); for (const l of await ev('window.__srcSum()')) console.log(l);
  ws.close();
} finally { ch.kill('SIGKILL'); await sleep(400); fs.rmSync(prof, { recursive: true, force: true }); }
