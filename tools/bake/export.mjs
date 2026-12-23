// Walks the study's scene in a headless Chrome and writes what the light baker (bake.cpp) needs:
//   web/assets/bake/scene.bin  the static triangles, float32 x9 each, in ROOM MILLIMETRES (X right, Y toward
//                              the window, Z up, the desk top at Z = 0: chamber.js's, shelf.js's mm)
//   web/assets/bake/scene.txt  one line each: bounds, the window, the flames, the picture lamps, the key,
//                              and a table of meshes (first triangle, count, mean linear albedo)
// Static only: walls, wainscot, ceiling, floor, rug, desk, the window's reveal, sill and frame, the
// cases (the books of a shelf as one solid block of their mean height, depth and colour), pictures and
// their frames, crests, sconces. Left out: what moves on the desk, the open book, flames, shadow cards,
// glass, the outdoor pane (anything that does not write depth, or has no picture to take a colour from).
// Albedo of a mesh: the mean of its `map` in display values (alpha weighted) taken to linear (^2.2),
// times its tint.
// env: BASE (a test server, never the user's 8765), PORT (headless Chrome's debugging port, 9349),
//      OUT (web/assets/bake)
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const PORT = process.env.PORT || 9349;
const BASE = process.env.BASE || '';
const OUT = process.env.OUT || path.join(here, '../../web/assets/bake');
if (!BASE || /:8765(\/|$)/.test(BASE)) { console.error('export.mjs: set BASE to a test server (not the user\'s 8765)'); process.exit(2); }
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ---------------------------------------------------------------- in the page
async function pageExport() {
  const sh = window.__bkDbg.shelf(), THREE = window.__bkDbg.THREE, NOMAP = 8;
  if (sh?.chamber?.furnish) { await sh.chamber.furnish(); await new Promise((r) => setTimeout(r, 2500)); }   // (what stands about the room, its pictures too)
  if (!sh) throw new Error('no shelf');
  const S = sh.S, o0 = sh.mm(0, 0, 0);
  const res = performance.getEntriesByType('resource').map((e) => e.name);
  const urlOf = (re) => res.find((n) => re.test(n));
  const { ROOM } = await import(urlOf(/\/chamber\.js/));
  const { bulbsMm, BULB } = await import(urlOf(/\/furnish\.js/)), { ROSE } = await import(urlOf(/\/chamber\.js/));
  const { irrKey } = await import(new URL('./irradiance.js', location.href).href);
  // (books at rest have no meshes of their own: made, for their colours. Nothing is waited for after this: at the next picture they are let go)
  sh.full();
  // (every case, also one out of the picture and so not drawn: the third stood empty in the bake, a case of air with the lamps shining through)
  const bays = sh.grp.children[0].children.slice(0, sh.bays), rise = bays.map((g) => { g.updateWorldMatrix(true, false); return g.matrixWorld.elements.slice(12, 15); });
  for (const g of bays) g.visible = true;
  if (!sh.chamber.behind.visible) throw new Error('the back wall is away: someone is still coming in at the door');
  const toMM = (x, y, z) => [(x - o0.x) / S, (y - o0.y) / S, (z - o0.z) / S];
  const lin = (v) => Math.pow(v, 2.2);

  // mean of a texture's picture in display values, alpha weighted (halved down to a few pixels)
  const means = new Map();
  const meanOf = (tex) => {
    if (means.has(tex)) return means.get(tex);
    let r = null;
    try {
      let img = tex.image, w = img.width || img.videoWidth, h = img.height || img.videoHeight;
      if (img && w && h) {
        let c = document.createElement('canvas'); c.width = w; c.height = h;
        c.getContext('2d').drawImage(img, 0, 0);
        while (c.width > 8 || c.height > 8) {
          const d = document.createElement('canvas'); d.width = Math.max(1, c.width >> 1); d.height = Math.max(1, c.height >> 1);
          const x = d.getContext('2d'); x.imageSmoothingEnabled = true; x.imageSmoothingQuality = 'high';
          x.drawImage(c, 0, 0, d.width, d.height); c = d;
        }
        const a = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
        let sr = 0, sg = 0, sb = 0, sa = 0;
        for (let i = 0; i < a.length; i += 4) { const k = a[i + 3]; sr += a[i] * k; sg += a[i + 1] * k; sb += a[i + 2] * k; sa += k; }
        if (sa > 0) r = [sr / sa / 255, sg / sa / 255, sb / sa / 255];
      }
    } catch (e) { /* a tainted or lost picture: no colour */ }
    means.set(tex, r);
    return r;
  };
  const albedoOf = (mt) => {
    const u = mt.uniforms; if (!u?.map?.value) return null;
    const m = meanOf(u.map.value); if (!m) return null;
    const t = u.tint?.value; const k = t ? [t.x, t.y, t.z] : [1, 1, 1];
    return m.map((v, i) => Math.min(1, lin(v) * k[i]));
  };

  const itemGroups = new Set(sh.items.map((it) => it.g));
  const tris = [], table = [];                 // table: [first, count, r, g, b, tag]
  const stats = {};
  const skipped = {}, hidden = [];
  const skip = (why) => { skipped[why] = (skipped[why] || 0) + 1; };
  const v = new THREE.Vector3();
  const pushMesh = (m, tag) => {
    const mt = m.material;
    if (mt.depthWrite === false) return skip('nodepth');
    const al = albedoOf(mt); if (!al) return skip('nomap');
    if (!al.every(Number.isFinite)) return skip('nan:' + mt.type + ':' + JSON.stringify(mt.uniforms.tint?.value));
    m.updateWorldMatrix(true, false);
    const g = m.geometry, p = g.attributes.position, ix = g.index, n = ix ? ix.count : p.count;
    const first = tris.length / 9;
    const pt = [];
    for (let i = 0; i < p.count; i++) { v.fromBufferAttribute(p, i).applyMatrix4(m.matrixWorld); pt.push(toMM(v.x, v.y, v.z)); }
    let c = 0;
    for (let i = 0; i < n; i += 3) {
      const a = pt[ix ? ix.getX(i) : i], b = pt[ix ? ix.getX(i + 1) : i + 1], d = pt[ix ? ix.getX(i + 2) : i + 2];
      // (degenerate: a sliver of no area)
      const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], wx = d[0] - a[0], wy = d[1] - a[1], wz = d[2] - a[2];
      const cx = uy * wz - uz * wy, cy = uz * wx - ux * wz, cz = ux * wy - uy * wx;
      if (cx * cx + cy * cy + cz * cz < 1e-6) continue;
      // (the rose's picture, 2 mm under the ceiling: the probes in the ceiling's plane were shut in behind it, in the dark)
      if (Math.min(a[2], b[2], d[2]) > ROOM.ceil - 2.5 && Math.max(a[2], b[2], d[2]) < ROOM.ceil - .5) continue;
      // (the chandelier's cup and chain under the ceiling: smaller than the probes' cells, it made a great dark smear of its little shadow)
      if (Math.min(a[2], b[2], d[2]) > ROOM.ceil - 420 && Math.max(a[2], b[2], d[2]) < ROOM.ceil - 2.5 && Math.hypot(a[0] - ROSE[0], a[1] - ROSE[1]) < 90) continue;
      tris.push(...a, ...b, ...d); c++;
    }
    if (c) { table.push([first, c, al[0], al[1], al[2], tag]); stats[tag] = (stats[tag] || 0) + c; }
  };
  const walk = (o, tag, ok) => {
    if (o.visible === false) { hidden.push([tag, o.name || o.type, bbox(o)?.map(Math.round).join(' ')]); return skip('hidden'); }
    if (itemGroups.has(o) || o.userData.books) return;   // (the books are blocks below; userData.books: shelf.js's merged meshes of them)
    if (ok && !ok(o)) return;
    if (o.isMesh) pushMesh(o, tag); else for (const c of o.children) walk(c, tag, ok);
  };

  // --- what stands on the desk: its own things (the easel's portrait), not the room
  const D = ROOM.desk;
  const bbox = (o) => { o.updateWorldMatrix(true, true); const b = new THREE.Box3(); o.traverse((m) => { if (m.isMesh) { m.geometry.computeBoundingBox(); b.union(m.geometry.boundingBox.clone().applyMatrix4(m.matrixWorld)); } }); if (b.isEmpty()) return null; return [...toMM(b.min.x, b.min.y, b.min.z), ...toMM(b.max.x, b.max.y, b.max.z)]; };
  const onDesk = (o) => { const b = bbox(o); return b && b[2] > -5 && b[0] > D.x0 && b[3] < D.x1 && b[1] > D.y0 && b[4] < D.y1; };

  const [caseG, , chG] = sh.grp.children;
  // --- the room
  for (const c of chG.children) if (!c.userData.outside) walk(c, 'room', (o) => !onDesk(o));   // (the balcony is out of doors)
  // --- the cases (everything but the books, which are blocks below)
  for (const c of caseG.children) walk(c, 'case');

  // --- the lamps over the cases: the glow bars (a PlaneGeometry 250 x 30, the only ones)
  const lamps = [];
  caseG.traverse((m) => {
    if (!m.isMesh || m.geometry.type !== 'PlaneGeometry' || !m.material.uniforms?.k || m.geometry.attributes.position.count !== 4 || m.material.uniforms.map) return;   // (not the lock plates, planes too)
    m.updateWorldMatrix(true, false);
    const p = m.geometry.attributes.position, q = [];
    for (let i = 0; i < 4; i++) { v.fromBufferAttribute(p, i).applyMatrix4(m.matrixWorld); q.push(toMM(v.x, v.y, v.z)); }
    const cen = [0, 1, 2].map((k) => (q[0][k] + q[1][k] + q[2][k] + q[3][k]) / 4);
    const e1 = [0, 1, 2].map((k) => q[1][k] - q[0][k]), e2 = [0, 1, 2].map((k) => q[2][k] - q[0][k]);
    const l1 = Math.hypot(...e1), l2 = Math.hypot(...e2);
    const [lon, lenL, wid, sho] = l1 >= l2 ? [e1, l1, l2, e2] : [e2, l2, l1, e1];
    let nrm = [lon[1] * sho[2] - lon[2] * sho[1], lon[2] * sho[0] - lon[0] * sho[2], lon[0] * sho[1] - lon[1] * sho[0]];
    const nl = Math.hypot(...nrm); nrm = nrm.map((x) => x / nl);
    if (nrm[0] + nrm[2] > 0) nrm = nrm.map((x) => -x);           // (aimed down and out into the room: -X, -Z)
    lamps.push({ c: cen, a: lon.map((x) => x / lenL), n: nrm, len: lenL, wid });
  });

  // --- the books: one block for each run of them on a shelf
  const blocks = [];
  {
    const by = new Map();
    const bookBox = (it) => {
      // (its box in the world, as the shelf keeps it, also for those not dressed yet; its colour from its meshes by the
      // area of each toward the room, none yet for a book not dressed)
      it.g.updateWorldMatrix(true, true);
      const b = new THREE.Box3();
      let sr = 0, sg = 0, sb = 0, sa = 0;
      it.g.traverse((m) => {
        if (!m.isMesh) return;
        m.geometry.computeBoundingBox();
        const bb = m.geometry.boundingBox;
        if (bb.isEmpty()) return;
        b.union(bb.clone().applyMatrix4(m.matrixWorld));
        const al = albedoOf(m.material); if (!al || !al.every(Number.isFinite)) return;
        const sz = bb.getSize(new THREE.Vector3()).multiplyScalar(S), wgt = Math.max(sz.y * sz.z, 1);
        sr += al[0] * wgt; sg += al[1] * wgt; sb += al[2] * wgt; sa += wgt;
      });
      // (it.box is as if it stood in the first case, whichever it stands in: all the books were once baked into that one)
      const bx = it.box ? new THREE.Box3(new THREE.Vector3(...it.box.min), new THREE.Vector3(...it.box.max)).translate(new THREE.Vector3(...rise[it.bay || 0].map((q, k) => q - rise[0][k]))) : b;
      if (bx.isEmpty()) return null;
      const mn = toMM(bx.min.x, bx.min.y, bx.min.z), mx = toMM(bx.max.x, bx.max.y, bx.max.z);
      return { mn, mx, al: sa ? [sr / sa, sg / sa, sb / sa] : null };
    };
    for (const it of sh.items) {
      if (it.type !== 'book' || it.desk || it.gone || it.g.visible === false || !it.g.parent) continue;
      const k = it.bay + '|' + it.row;
      if (!by.has(k)) by.set(k, []);
      const bb = bookBox(it); if (bb) by.get(k).push(bb);
    }
    for (const [k, list] of by) {
      list.sort((a, b) => a.mn[1] - b.mn[1]);
      let run = [];
      const close = () => {
        if (!run.length) return;
        const n = run.length, mean = (f) => run.reduce((s, b) => s + f(b), 0) / n;
        const y0 = Math.min(...run.map((b) => b.mn[1])), y1 = Math.max(...run.map((b) => b.mx[1]));
        const x0 = mean((b) => b.mn[0]), x1 = mean((b) => b.mx[0]), z0 = mean((b) => b.mn[2]), z1 = z0 + mean((b) => b.mx[2] - b.mn[2]);
        const wsum = run.reduce((s, b) => s + (b.mx[1] - b.mn[1]), 0) || 1;
        const col = run.filter((b) => b.al), cw = col.reduce((s, b) => s + (b.mx[1] - b.mn[1]), 0);
        const al = cw ? [0, 1, 2].map((i) => col.reduce((s, b) => s + b.al[i] * (b.mx[1] - b.mn[1]), 0) / cw) : null;
        blocks.push({ k, n, box: [x0, y0, z0, x1, y1, z1], al });
        run = [];
      };
      // (a gap wider than an upright's is another column of the case)
      for (const b of list) { if (run.length && b.mn[1] - Math.max(...run.map((r) => r.mx[1])) > 14) close(); run.push(b); }
      close();
    }
    // (a run of books none of which is dressed yet takes the mean of the others)
    const known = blocks.filter((b) => b.al);
    if (blocks.length && !known.length) throw new Error('no book has a colour');
    const gm = [0, 1, 2].map((i) => known.reduce((s, b) => s + b.al[i], 0) / Math.max(known.length, 1));
    for (const bl of blocks) if (!bl.al) bl.al = gm;
    const first = tris.length / 9;
    for (const bl of blocks) {
      const [x0, y0, z0, x1, y1, z1] = bl.box, f = tris.length / 9;
      const P = [[x0, y0, z0], [x1, y0, z0], [x1, y1, z0], [x0, y1, z0], [x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]];
      for (const [a, b, c, d] of [[0, 1, 2, 3], [4, 5, 6, 7], [0, 1, 5, 4], [3, 2, 6, 7], [0, 3, 7, 4], [1, 2, 6, 5]]) tris.push(...P[a], ...P[b], ...P[c], ...P[a], ...P[c], ...P[d]);
      table.push([f, 12, bl.al[0], bl.al[1], bl.al[2], 'books']);
    }
    stats.books = tris.length / 9 - first;
  }

  // --- bounds, window, flames
  let b0 = [1e9, 1e9, 1e9], b1 = [-1e9, -1e9, -1e9];
  const room = tris; // (the room's own extent: the floor and ceiling quads, the walls by them)
  for (const [first, count, , , , tag] of table) {
    if (tag !== 'room') continue;
    for (let i = first * 9; i < (first + count) * 9; i += 3) for (let k = 0; k < 3; k++) { b0[k] = Math.min(b0[k], room[i + k]); b1[k] = Math.max(b1[k], room[i + k]); }
  }
  // (the window's reveal runs out of the wall, and the glass is at the back of it: not the room)
  b1[1] = Math.min(b1[1], ROOM.wall);
  const win = { x0: ROOM.win.x0, x1: ROOM.win.x1, z0: ROOM.win.z0, z1: ROOM.win.z1, y: ROOM.wall + ROOM.deep };
  // (the two flames: 10 mm over the tip of each wick, the thin unlit tube of a mesh of one `k` uniform in the room;
  // room.js's sconceLight has them at 742, inside the wax, where nothing would get out)
  let flames = [];
  for (const c of chG.children) {
    if (!c.isMesh || c.material.depthWrite === false || c.material.transparent) continue;
    const ks = Object.keys(c.material.uniforms || {});
    if (ks.length !== 1 || ks[0] !== 'k') continue;
    const b = bbox(c); if (!b || b[3] - b[0] > 8 || b[4] - b[1] > 8 || b[5] - b[2] > 20) continue;
    flames.push([(b[0] + b[3]) / 2, (b[1] + b[4]) / 2, b[5] + 10]);
  }
  if (flames.length !== 2) flames = ROOM.sconces.map((x) => [x, ROOM.wall - 66, 773]);
  // (and the chandelier's bulbs, each a part of a wall candle's strength)
  flames = [...flames.map((f) => [...f, 1]), ...bulbsMm(ROOM, ROSE).map((f) => [...f, BULB])];
  // (a thing with no picture is left out; many of them: their pictures were let go of, or have not come, and the room would be baked half empty)
  if ((skipped.nomap || 0) > NOMAP) throw new Error(`${skipped.nomap} meshes have no picture to take a colour from`);
  const key = irrKey(sh, ROOM);

  // --- out
  const f32 = new Float32Array(tris);
  let bin = '';
  const u8 = new Uint8Array(f32.buffer);
  for (let i = 0; i < u8.length; i += 0x8000) bin += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000));
  return {
    key, hidden, bounds: [...b0, ...b1], win, flames, flameR: 10, lamps, table, stats, skipped, nTri: tris.length / 9, blocks: blocks.length,
    cases: sh.bays, bin: btoa(bin),
  };
}

// ---------------------------------------------------------------- the browser
const target = await (await fetch(`http://127.0.0.1:${PORT}/json/new?about:blank`, { method: 'PUT' })).json();
const ws = new WebSocket(target.webSocketDebuggerUrl);
let id = 0;
const pend = new Map(), con = [];
const send = (method, params = {}) => new Promise((r) => { pend.set(++id, r); ws.send(JSON.stringify({ id, method, params })); });
ws.onmessage = (m) => {
  const d = JSON.parse(m.data);
  if (pend.has(d.id)) { pend.get(d.id)(d.result ?? { error: d.error }); pend.delete(d.id); return; }
  if (d.method === 'Runtime.exceptionThrown') con.push('EXC ' + (d.params.exceptionDetails.exception?.description || d.params.exceptionDetails.text).slice(0, 300));
};
await new Promise((r) => { ws.onopen = r; });
await send('Runtime.enable'); await send('Page.enable');
// (nothing the page does is written back)
await send('Page.addScriptToEvaluateOnNewDocument', { source: `(() => { window.__keepPictures = true; const f = window.fetch.bind(window); window.fetch = (input, init = {}) => { const url = typeof input === 'string' ? input : input.url; const method = (init.method || (typeof input === 'object' && input.method) || 'GET').toUpperCase(); if (method !== 'GET' && method !== 'HEAD' && /(^|\\/)api\\//.test(url)) return Promise.resolve(new Response('{"ok":true,"id":"t"}', { status: 200, headers: { 'Content-Type': 'application/json' } })); return f(input, init); }; })();` });
await send('Emulation.setDeviceMetricsOverride', { width: 1512, height: 900, deviceScaleFactor: 1, mobile: false });
const ev = async (e) => { const r = await send('Runtime.evaluate', { expression: e, awaitPromise: true, returnByValue: true }); if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description?.slice(0, 600) || r.exceptionDetails.text); return r.result?.value; };
await send('Page.navigate', { url: `${BASE}/data/books.json` }); await sleep(400);
await ev(`localStorage.clear(); localStorage.setItem('studySky', 'day'); 1`);
await send('Page.navigate', { url: `${BASE}/#book=${process.env.BOOK || 'ad1-6b3666:21'}&page=${(process.env.BOOK || ':21').split(':')[1]}` });
for (let t = 0; t < 600; t++) { await sleep(100); if (await ev('!!(window.__bkDbg?.shelf?.()?.items?.length)').catch(() => false)) break; if (t === 599) throw new Error('the study never came up'); }
// (the shelf is made again as the book loads: wait till one stands for 3 s)
for (let t = 0; t < 10; t++) { await ev('window.__s0 = __bkDbg.shelf(); 1'); await sleep(3000); if (await ev('!!__s0 && __bkDbg.shelf() === __s0')) break; }
// (and till one has come in at the door and sat down)
for (let t = 0, q = 0; q < 8; t++) { await sleep(150); q = await ev('!!(window.BookAnim?.busy() || __bkState().busy || S.opening)') ? 0 : q + 1; if (t > 400) throw new Error('the book never came to rest'); }
let r;
try { r = await ev(`(${pageExport})()`); } finally { await fetch(`http://127.0.0.1:${PORT}/json/close/${target.id}`).catch(() => {}); ws.close(); }
if (con.length) console.error(con.join('\n'));

{ const bad = r.table.filter((t) => t.slice(2, 5).some((x) => !Number.isFinite(x))); if (bad.length) console.error('non-finite albedo', bad.length, JSON.stringify(bad.slice(0, 5))); }
fs.mkdirSync(OUT, { recursive: true });
fs.writeFileSync(path.join(OUT, 'scene.bin'), Buffer.from(r.bin, 'base64'));
const f = (a) => a.map((x) => +x.toFixed(3)).join(' ');
const L = [];
L.push(`key ${r.key}`);
L.push(`cases ${r.cases}`);
L.push(`bounds ${f(r.bounds)}`);
L.push(`win ${f([r.win.x0, r.win.x1, r.win.z0, r.win.z1, r.win.y])}`);
for (const p of r.flames) L.push(`flame ${f(p.slice(0, 3))} ${r.flameR} ${p[3]}`);
for (const l of r.lamps) L.push(`lamp ${f(l.c)} ${f(l.a)} ${f(l.n)} ${f([l.len, l.wid])}`);
L.push(`tris ${r.nTri}`);
L.push(`meshes ${r.table.length}`);
for (const [first, count, a, b, c, tag] of r.table) L.push(`m ${first} ${count} ${a.toFixed(5)} ${b.toFixed(5)} ${c.toFixed(5)} ${tag}`);
fs.writeFileSync(path.join(OUT, 'scene.txt'), L.join('\n') + '\n');
console.log(`export: ${r.nTri} triangles (${JSON.stringify(r.stats)}), ${r.blocks} book blocks from the shelves, ${r.lamps.length} lamps, ${r.flames.length} flames, key ${r.key}`);
console.log(`bounds ${f(r.bounds)} window ${JSON.stringify(r.win)} skipped ${JSON.stringify(r.skipped)}`);
for (const h of r.hidden) console.log('not drawn, left out:', h.join(' '));
process.exit(0);
