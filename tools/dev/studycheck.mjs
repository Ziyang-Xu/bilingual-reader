// Fast visual + functional check harness for Bilingual Reader UI, Page Turns, Study, Watch, Notes, Desk & Map.
// Usage (via studycheck.sh): OUT=/tmp/studycheck SUITE=all node tools/dev/studycheck.mjs
import fs from 'node:fs';
import path from 'node:path';

const PORT = +(process.env.PORT || 9334);
const OUT = process.env.OUT || '/tmp/studycheck';
const BASE = process.env.BASE || 'http://127.0.0.1:8766';
const SUITE = (process.env.SUITE || 'all').split(',').map((s) => s.trim()).filter(Boolean);
const has = (k) => SUITE.includes('all') || SUITE.includes(k);
const W = +(process.env.W || 1500), H = +(process.env.H || 950);
const BOOK = process.env.BOOK || 'seymour-epub:60';
const [B0, P0] = BOOK.split(':');

fs.mkdirSync(OUT, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Read-only guard: never mutate user's real state/notes/shelves/map during automated tests
const GUARD = `(() => {
  const f = window.fetch.bind(window);
  window.__blocked = [];
  window.fetch = (input, init = {}) => {
    const url = typeof input === 'string' ? input : input.url;
    const method = (init.method || (typeof input === 'object' && input.method) || 'GET').toUpperCase();
    if (method !== 'GET' && method !== 'HEAD' && /(^|\\/)api\\//.test(url)) {
      window.__blocked.push(method + ' ' + url);
      return Promise.resolve(new Response(JSON.stringify({ ok: true, id: 'test-note-' + Date.now() }), {
        status: 200, headers: { 'Content-Type': 'application/json' },
      }));
    }
    return f(input, init);
  };
})();`;

const t = await (await fetch(`http://127.0.0.1:${PORT}/json/new?about:blank`, { method: 'PUT' })).json();
const ws = new WebSocket(t.webSocketDebuggerUrl);
let id = 0;
const pend = new Map();
const errors = [], warnings = [], infos = [];
const shots = [];

const send = (method, params = {}) => new Promise((r) => {
  pend.set(++id, r);
  ws.send(JSON.stringify({ id, method, params }));
});
ws.onmessage = (m) => {
  const d = JSON.parse(m.data);
  if (pend.has(d.id)) { pend.get(d.id)(d.result ?? { error: d.error }); pend.delete(d.id); }
  if (d.method === 'Runtime.consoleAPICalled' && d.params.type === 'error') {
    const txt = d.params.args.map((a) => a.value ?? a.description).join(' ');
    if (!txt.includes('favicon')) errors.push('console.error: ' + txt.slice(0, 300));
  }
  if (d.method === 'Runtime.exceptionThrown') {
    errors.push('EXC: ' + JSON.stringify(d.params.exceptionDetails).slice(0, 400));
  }
  if (d.method === 'Log.entryAdded' && d.params.entry.level === 'error') {
    if (!String(d.params.entry.url || '').includes('favicon')) {
      errors.push('LOG: ' + d.params.entry.text.slice(0, 300) + ' ' + (d.params.entry.url || ''));
    }
  }
};
await new Promise((r) => { ws.onopen = r; });
await send('Runtime.enable');
await send('Log.enable');
await send('Page.enable');
await send('Page.addScriptToEvaluateOnNewDocument', { source: GUARD });
await send('Emulation.setDeviceMetricsOverride', { width: W, height: H, deviceScaleFactor: 2, mobile: false });

const ev = async (expr) => {
  const r = await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true });
  if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
  return r.result?.value;
};
const VK = { ArrowLeft: 37, ArrowUp: 38, ArrowRight: 39, ArrowDown: 40, Escape: 27, Enter: 13, PageUp: 33, PageDown: 34 };
const key = async (k) => {
  for (const type of ['keyDown', 'keyUp']) {
    await send('Input.dispatchKeyEvent', {
      type, key: k,
      code: k.length === 1 ? 'Key' + k.toUpperCase() : k,
      windowsVirtualKeyCode: VK[k] ?? k.toUpperCase().charCodeAt(0),
      text: type === 'keyDown' && k.length === 1 ? k : undefined,
    });
  }
};
const mouse = (type, x, y, button = 'left') => send('Input.dispatchMouseEvent', {
  type, x, y, button: type === 'mouseMoved' ? 'none' : button, clickCount: type === 'mouseMoved' ? 0 : 1,
});
const click = async (x, y) => { await mouse('mouseMoved', x, y); await mouse('mousePressed', x, y); await mouse('mouseReleased', x, y); };

async function shot(name, clip = null) {
  const params = { format: 'jpeg', quality: 90 };
  if (clip) params.clip = { ...clip, scale: 1 };
  const r = await send('Page.captureScreenshot', params);
  const p = path.join(OUT, `${name}.jpg`);
  fs.writeFileSync(p, Buffer.from(r.data, 'base64'));
  shots.push(name + '.jpg');
  return p;
}

async function waitIdle(max = 60000) {
  const t0 = Date.now(); let q = 0;
  await sleep(600);
  while (Date.now() - t0 < max) {
    const busy = await ev('!!(window.BookAnim && BookAnim.busy()) || !!(typeof S !== "undefined" && S.opening) || document.body.classList.contains("bk-hide") || !document.querySelector(".sheet:not(.blank)")');
    q = busy ? 0 : q + 1;
    if (q >= 6) return true;
    await sleep(100);
  }
  errors.push('waitIdle timeout');
  return false;
}

async function waitBrowsing(max = 30000) {
  const t0 = Date.now();
  while (Date.now() - t0 < max) {
    if (await ev('!!window.__bkState?.().browsing')) return true;
    await sleep(100);
  }
  errors.push('waitBrowsing timeout');
  return false;
}

async function waitSettled(max = 12000) {
  const t0 = Date.now();
  while (Date.now() - t0 < max) {
    if (await ev('!!window.__studyLook?.()?.settled')) return true;
    await sleep(100);
  }
  return false;
}

// Seed localStorage before loading the book
await send('Page.navigate', { url: `${BASE}/data/books.json` });
await sleep(300);
await ev(`localStorage.setItem('bkProbe','1'); localStorage.setItem('studySky','day'); localStorage.setItem('lamp', JSON.stringify({ on: false })); 1`);

await send('Page.navigate', { url: `${BASE}/#book=${B0}&page=${P0}` });
await waitIdle();
await sleep(500);

if (has('ui')) {
  // Reading view + pinned toolbar + marks + 版式 card
  await ev(`document.body.classList.add('bar-shown'); 1`);
  await sleep(300);
  // Hover a sentence and pin another to verify marks
  await ev(`(() => {
    const f = S.order.find((x) => S.zh.get(x)?.length);
    if (f) { S.hover = f; paint(); }
    return f || '';
  })()`);
  await sleep(150);
  await shot('ui_reading');
  // Open 版式 card
  await ev(`document.getElementById('viewBtn')?.click(); 1`);
  await sleep(250);
  await shot('ui_viewcard');
  await ev(`document.getElementById('viewBtn')?.click(); 1`);
  await sleep(200);
  infos.push('ui: captured reading + marks + viewcard');
}

if (has('watch')) {
  // (the watch is part of the desk itself, drawn by the reader's scene: asked where it lies)
  const wbox = await ev(`(() => {
    const st = window.DeskWatch?.state?.();
    const sheets = [...document.querySelectorAll('.sheet:not(.blank)')].map((s) => s.getBoundingClientRect());
    const leftEdge = sheets.length ? Math.round(Math.min(...sheets.map((x) => x.left))) : 0;
    const rightEdge = sheets.length ? Math.round(Math.max(...sheets.map((x) => x.right))) : 0;
    return {
      watch: st ? { shown: st.shown, side: st.side, x: Math.round(st.pose.x), y: Math.round(st.pose.y), pxPerMm: +st.pose.s.toFixed(2) } : null,
      book: { leftEdge, rightEdge, marginLeft: leftEdge, marginRight: Math.round(innerWidth - rightEdge) },
    };
  })()`);
  infos.push('watch-reading-layout: ' + JSON.stringify(wbox));
  if (!wbox?.watch?.shown) errors.push('watch: strapped watch not visible beside open book');
  await shot('watch_reading_front');
  await ev(`window.DeskWatch?.flip?.(); 1`);
  await sleep(1350);
  await shot('watch_reading_flipped');
  await ev(`window.DeskWatch?.flip?.(); 1`);
  await sleep(1300);
  infos.push('watch: captured reading-side strapped Lange 1815 front + in-place flipped Calibre L051.1');
}

if (has('turn')) {
  // Measure frame-by-frame page turn metrics + capture evenly spaced frames
  await ev(`document.body.classList.remove('bar-shown'); 1`);
  await sleep(200);
  // (pagecurl.js is the fallback's, loaded when a turn asks for it: not in the model's turn; the measure below is of its fold)
  await ev(`typeof PageCurl !== 'undefined' || new Promise((res, rej) => { const el = document.createElement('script'); el.src = 'pagecurl.js'; el.onload = () => res(1); el.onerror = rej; document.head.append(el); })`);
  const turnInfo = await ev(`(async () => {
    const samples = [];
    const orig = PageCurl.foldAt;
    const tStart = performance.now();
    // sample actual curl times while a turn runs
    let done = false;
    const p = turnTo(S.ui + 1).then(() => { done = true; });
    await p;
    return { ui: S.ui, curlLog: (window.__curlLog || []).slice(-6), turnLog: (window.__turnLog || []).slice(-2), ms: Math.round(performance.now() - tStart) };
  })()`);
  infos.push('turn: ' + JSON.stringify(turnInfo));
  // Capture frozen mid-turn frames via window.__curlT if supported
  await ev(`window.__curlT = 0.08; 1`);
  // Let's sample foldAt velocity profile analytically in-page
  const vel = await ev(`(() => {
    const W = 700, H = 900, dur = PageCurl.duration(1) / 1000;
    const dt = 1 / 60, N = Math.round(dur / dt);
    let maxFoldPx = 0, maxEdgePx = 0, startFoldPx = 0, endFoldPx = 0;
    let prev = PageCurl.foldAt(0, W, H);
    for (let i = 1; i <= N; i++) {
      const f = PageCurl.foldAt(i / N, W, H);
      const dx = Math.abs(prev[0] - f[0]);
      if (i === 1) startFoldPx = dx;
      if (i === N) endFoldPx = dx;
      if (dx > maxFoldPx) maxFoldPx = dx;
      maxEdgePx = Math.max(maxEdgePx, dx * 2);
      prev = f;
    }
    return { durMs: Math.round(dur * 1000), startFoldPx: +startFoldPx.toFixed(2), maxFoldPx: +maxFoldPx.toFixed(2), maxEdgePx: +maxEdgePx.toFixed(2), endFoldPx: +endFoldPx.toFixed(2) };
  })()`);
  await ev(`delete window.__curlT; 1`);
  infos.push('turn-velocity: ' + JSON.stringify(vel));
  await shot('turn_after');
}

if (has('study')) {
  await key('s');
  await waitBrowsing();
  await sleep(700);
  // Day view (desk) + crisp close-up of 3D strapped watch dial
  await ev(`document.querySelector('.sh-sky [data-sky="day"]')?.click(); 1`);
  await sleep(2400);
  await shot('study_desk_day');
  await shot('study_desk_parrot_crop', { x: 115, y: 505, width: 245, height: 300 });
  await shot('study_desk_watch_front_crop', { x: 140, y: 720, width: 250, height: 220 });
  await shot('study_desk_candle_frame_day_crop', { x: 960, y: 550, width: 420, height: 310 });

  // Desk watch in-place 3D flip (ISSUE-01: no centered modal) + close-up of live Calibre L051.1 movement
  const flipped = await ev(`window.BookAnim?.flipDeskWatch?.() ?? null`);
  await sleep(1350);
  await shot('study_desk_watch_flipped');
  await shot('study_desk_watch_back_crop', { x: 140, y: 720, width: 250, height: 220 });
  infos.push('desk-watch-flip: ' + JSON.stringify(flipped));
  // Flip back to dial
  await ev(`window.BookAnim?.flipDeskWatch?.(); 1`);
  await sleep(1300);

  // Desk magnifier physical lift off desk (ISSUE-03)
  const lensPos = await ev(`window.BookAnim?.lensScreenPos?.() ?? null`);
  await ev(`window.Magnifier?.toggle?.(); 1`);
  await sleep(550);
  await shot('study_desk_magnifier');
  await ev(`window.Magnifier?.toggle?.(); 1`);
  await sleep(450);
  infos.push('desk-magnifier-origin: ' + JSON.stringify(lensPos));

  // Night view + lamp on (ISSUE-09: wall sconces illuminating Karl/Zita + refined candles)
  await ev(`document.querySelector('.sh-sky [data-sky="night"]')?.click(); window.Lamp?.set?.({ on: true }); 1`);
  await sleep(2600);
  await shot('study_desk_night_lamp');
  await shot('study_desk_candle_frame_night_crop', { x: 960, y: 550, width: 420, height: 310 });
  await shot('study_desk_watch_night_crop', { x: 140, y: 720, width: 250, height: 220 });

  // Right wall: bookcase AT NIGHT (ISSUE-09 bookcase cornice lights + ISSUE-10 no ladder)
  await ev(`document.querySelector('.sh-places [data-i="2"]')?.click(); 1`);
  await waitSettled();
  await sleep(600);
  await shot('study_shelf_night');

  // Back to day, lamp off -> bookcase day + category zoom button (ISSUE-10)
  await ev(`document.querySelector('.sh-sky [data-sky="day"]')?.click(); window.Lamp?.set?.({ on: false }); 1`);
  await sleep(2200);
  await shot('study_shelf');

  const zoomInfo = await ev(`(() => {
    const btns = [...document.querySelectorAll('.sh-cats button')];
    const target = btns[1] || btns[0];
    if (target) target.click();
    return { count: btns.length, labels: btns.map((b) => b.textContent.trim()), clicked: target?.textContent.trim() || '' };
  })()`);
  await sleep(850);
  await shot('study_shelf_zoom');
  infos.push('shelf-zoom: ' + JSON.stringify(zoomInfo));
  if (!zoomInfo || zoomInfo.count < 2) errors.push('shelf: expected category/row zoom buttons in .sh-cats');
  // Return to full bookcase overview
  await ev(`document.querySelector('.sh-cats button')?.click(); 1`);
  await sleep(650);

  // (the map is a plug-in of its own, off unless asked for: localStorage studyMap = '1')
  if (has('map') && await ev(`!!document.querySelector('.sh-places [data-i="0"]')`)) {
    // Left wall: 19th-century historical world map (§7.3)
    await ev(`document.querySelector('.sh-places [data-i="0"]')?.click(); 1`);
    await waitSettled();
    await sleep(900);
    await shot('study_leftwall');
    // Switch year to 1914 + enter Country Mode on Austria-Hungary + overlay 1815 borders
    await ev(`(async () => { await window.WorldMap?.setYear?.(1914); })()`);
    await sleep(550);
    const entered = await ev(`window.WorldMap?.enterCountryByName?.('Austria') || false`);
    await sleep(300);
    await ev(`(async () => { await window.WorldMap?.setCompare?.(1815, 'overlay'); })()`);
    await sleep(400);
    const mst = await ev(`window.WorldMap?.state?.()`);
    infos.push(`map: entered=${entered} state=${JSON.stringify(mst)}`);
    if (!entered || !mst?.countryMode) errors.push('map: failed to enter Country Mode on Austria-Hungary');
    await shot('map_country_compare');
    await ev(`(async () => { await window.WorldMap?.setYear?.(1815); })()`);
    await sleep(200);
  }

  // Return to desk, check on-desk transparent handwritten note spread (ISSUE-04)
  await ev(`document.querySelector('.sh-places [data-i="1"]')?.click(); 1`);
  await waitSettled();
  await sleep(400);
  await ev(`window.NotePaper?.spread?.(''); 1`);
  await sleep(2400);                                    // (the eye leans over, the sheets dealt out)
  await shot('notes_spread');
  const laid = await ev(`({ view: window.__studyLook?.()?.view, sheets: [...document.querySelectorAll('#noteSpread .nsp-sheet')].filter((e) => e.style.transform.startsWith('matrix3d')).length })`);
  infos.push('notes-on-desk: ' + JSON.stringify(laid));
  if (laid?.view !== 'notes' || !laid.sheets) errors.push('notes: sheets not laid on the desk');
  await ev(`window.NotePaper?.closeSpread?.(); 1`);
  await sleep(1600);
  if (await ev(`!document.getElementById('noteSpread').hidden || window.__studyLook?.()?.view !== 'desk'`)) errors.push('notes: spread not put away');

  if (has('shimmer')) {
    // Measure frame timing AND quantitative high-frequency luminance flicker on window frame & far desk edge during head lean (ISSUE-07)
    const sh = await ev(`(async () => {
      const c = document.querySelector('.bk-scene');
      if (!c) return null;
      const dts = []; let last = performance.now();
      const samples = [];
      const probe = document.createElement('canvas');
      probe.width = 160; probe.height = 100;
      const pctx = probe.getContext('2d', { willReadFrequently: true });
      for (let i = 0; i < 16; i++) {
        const x = innerWidth * (0.28 + 0.44 * i / 15), y = innerHeight * 0.46;
        c.dispatchEvent(new PointerEvent('pointermove', { clientX: x, clientY: y, pointerType: 'mouse', bubbles: true }));
        await new Promise((r) => requestAnimationFrame(r));
        const now = performance.now(); dts.push(now - last); last = now;
        try {
          pctx.drawImage(c, 0, 0, 160, 100);
          // Band 1: upper window gold frame strip (y 1..8, x 44..116); Band 2: far desk border strip (y 72..78, x 52..108)
          const bWin = pctx.getImageData(44, 1, 72, 7).data;
          const bDesk = pctx.getImageData(52, 72, 56, 6).data;
          const avg = (arr) => { let s = 0; for (let k = 0; k < arr.length; k += 4) s += 0.3 * arr[k] + 0.59 * arr[k + 1] + 0.11 * arr[k + 2]; return s / (arr.length / 4); };
          samples.push([avg(bWin), avg(bDesk)]);
        } catch {}
      }
      dts.sort((a, b) => a - b);
      let winJitter = 0, deskJitter = 0;
      for (let i = 1; i + 1 < samples.length; i++) {
        // Second-difference measures actual alternating shimmer/flicker (cancels smooth parallax pan!)
        winJitter = Math.max(winJitter, Math.abs(samples[i][0] - 0.5 * (samples[i - 1][0] + samples[i + 1][0])));
        deskJitter = Math.max(deskJitter, Math.abs(samples[i][1] - 0.5 * (samples[i - 1][1] + samples[i + 1][1])));
      }
      return {
        medianMs: +dts[dts.length >> 1].toFixed(1),
        p90Ms: +dts[Math.floor(dts.length * 0.9)].toFixed(1),
        winShimmerLuma: +winJitter.toFixed(2),
        deskFarShimmerLuma: +deskJitter.toFixed(2),
      };
    })()`);
    infos.push('shimmer-metrics: ' + JSON.stringify(sh));
    if (sh && (sh.winShimmerLuma > 3.5 || sh.deskFarShimmerLuma > 3.5)) {
      warnings.push('shimmer: elevated high-frequency luminance jitter ' + JSON.stringify(sh));
    }
    // patches blinking anywhere as the head sways (ISSUE-12: portrait shadows, frames, books, the
    // bird): frames drawn at evenly spaced views a quarter mm apart (the far things moving about a
    // device px a step), 8x8 device-px means, their second difference (without mixing about 3 / 14)
    await sleep(600);
    const sw = await ev(`(async () => {
      const gl = window.__studyPose?.(0, 0);
      if (!gl) return null;
      const W = gl.drawingBufferWidth, H = gl.drawingBufferHeight, B = 8, bw = W / B | 0, bh = H / B | 0;
      const buf = new Uint8Array(W * H * 4), M = [0, 1, 2].map(() => new Float32Array(bw * bh)), peak = new Float32Array(bw * bh);
      let big = 0, n = 0;
      for (let i = 0; i < 21; i++) {
        window.__studyPose((i - 10) / 4, 0);
        gl.bindFramebuffer(gl.FRAMEBUFFER, null);
        gl.readPixels(0, 0, W, H, gl.RGBA, gl.UNSIGNED_BYTE, buf);
        const m = M[i % 3]; m.fill(0);
        for (let y = 0; y < bh * B; y++) { const r = (y / B | 0) * bw; for (let x = 0; x < bw * B; x++) { const q = (y * W + x) * 4; m[r + (x / B | 0)] += buf[q] * .3 + buf[q + 1] * .59 + buf[q + 2] * .11; } }
        for (let k = 0; k < m.length; k++) m[k] /= B * B;
        if (i >= 2) { const a = M[(i - 2) % 3], b = M[(i - 1) % 3]; for (let k = 0; k < m.length; k++) { const d = Math.abs(m[k] - 2 * b[k] + a[k]); if (d > 6) big++; if (d > peak[k]) peak[k] = d; } n++; }
      }
      window.__studyPose(0, 0);
      const s = Array.from(peak).sort((u, v) => u - v);
      return { blinkPerK: +(big / (n * bw * bh) * 1000).toFixed(2), p999: +s[Math.floor(s.length * .999)].toFixed(1) };
    })()`);
    infos.push('sway-blink: ' + JSON.stringify(sw));
    if (!sw) errors.push('sway-blink: no frames');
    else if (sw.blinkPerK > 0.8 || sw.p999 > 9) warnings.push('sway-blink: patches blinking as the view sways ' + JSON.stringify(sw));
  }

  await key('Escape');
  await waitIdle();
}

const blocked = await ev('(window.__blocked || []).length');
const report = [
  '# Study & UI Check Report',
  '',
  `- Suite: \`${SUITE.join(',')}\``,
  `- Book: \`${BOOK}\``,
  `- Blocked API writes: ${blocked}`,
  `- Screenshots: ${shots.join(', ') || 'none'}`,
  '',
  '## Errors',
  ...(errors.length ? errors.map((e) => `- ${e}`) : ['- None']),
  '',
  '## Warnings',
  ...(warnings.length ? warnings.map((w) => `- ${w}`) : ['- None']),
  '',
  '## Info',
  ...(infos.length ? infos.map((i) => `- ${i}`) : ['- None']),
  '',
].join('\n');

fs.writeFileSync(path.join(OUT, 'report.md'), report);
console.log(report);

ws.close();
await fetch(`http://127.0.0.1:${PORT}/json/close/${t.id}`).catch(() => {});
process.exit(errors.length ? 1 : 0);
