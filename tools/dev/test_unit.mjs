// Fast zero-browser Node unit tests for core math, physics, optics, solar, shelf & map algorithms.
// Run: node tools/dev/test_unit.mjs
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
let passed = 0;
async function test(name, fn) {
  await fn();
  passed++;
  console.log(`  ok - ${name}`);
}

console.log('Running JS unit tests...');

// 1. PageCurl foldAt & bundle physics
await test('PageCurl.foldAt monotonic, boundary-exact, smooth start & landing', () => {
  const code = fs.readFileSync(path.join(ROOT, 'web/pagecurl.js'), 'utf8');
  const ctx = { window: {}, document: {}, performance: { now: () => 0 }, devicePixelRatio: 2, localStorage: { getItem: () => null }, Math, Float32Array, Uint16Array, Int16Array, Uint8Array, Map, Set, Array, Object, Number, String };
  vm.runInNewContext(code + '\nthis.__PC = PageCurl;', ctx);
  const PC = ctx.__PC;
  const W = 700, H = 900;
  const f0 = PC.foldAt(0, W, H), f1 = PC.foldAt(1, W, H);
  assert.ok(Math.abs(f0[0] - W) < 1e-6, `foldAt(0).x should be W, got ${f0[0]}`);
  assert.ok(Math.abs(f1[0]) < 1e-6, `foldAt(1).x should be 0, got ${f1[0]}`);
  assert.ok(f0[2] < 1e-3 && f1[2] < 1e-3, `R at endpoints should be 0, got ${f0[2]}, ${f1[2]}`);
  let prevX = W + 1, maxDx = 0, startDx = 0, endDx = 0;
  const N = Math.round(PC.duration(1) / (1000 / 60));
  for (let i = 1; i <= N; i++) {
    const f = PC.foldAt(i / N, W, H);
    const dx = prevX - f[0];
    if (i === 1) startDx = dx;
    if (i === N) endDx = dx;
    assert.ok(f[0] <= prevX + 1e-6, `fold x must decrease monotonically at step ${i}`);
    assert.ok(f[2] >= -1e-6, `R must be non-negative`);
    if (i > 1) maxDx = Math.max(maxDx, dx);
    prevX = f[0];
  }
  assert.ok(startDx < 3.0, `gentle finger pick-up expected startDx < 3px, got ${startDx.toFixed(2)}`);
  assert.ok(endDx < 2.0, `air-cushion landing expected endDx < 2px, got ${endDx.toFixed(2)}`);
  assert.ok(maxDx < 15.5, `smooth trackable peak fold speed < 15.5px/frame, got ${maxDx.toFixed(2)}`);
  // Multi-leaf bundle geometry invariant check via PageCurl.measure
  const B = { N: 14, M: 14, tau: 0.4, tauR: 0.4 };
  for (const t of [0.15, 0.35, 0.5, 0.75, 0.92]) {
    const bt = PC.bundleAt(t, W, H, B);
    const m = PC.measure(t, W, H, B, bt);
    assert.ok(m.stretch < 0.3, `stretch ${m.stretch}% >= 0.3% at t=${t}`);
    assert.ok(m.gap === null || m.gap >= 0.5, `gap ${m.gap} < 0.5 at t=${t}`);
    assert.ok(m.stag <= 0.5, `stag ${m.stag} > 0.5 at t=${t}`);
    assert.equal(m.order, 0, `order violations at t=${t}`);
    assert.ok(m.below <= 0.05, `below ${m.below} > 0.05 at t=${t}`);
  }
  // Riffled leaves: from one stack to the other, the one that went first always ahead (never crossing)
  for (const n of [10, 40, 200]) {
    const F = { M: PC.riffleCount(n), dur: PC.duration(n) };
    assert.ok(PC.riffleAt(0, F).every((l) => l.at === 0 && l.end === 0), 'all lie where they were at t=0');
    assert.ok(PC.riffleAt(1, F).every((l) => l.u === 1 && Math.abs(l.at - Math.PI) < 1e-6 && Math.abs(l.end - Math.PI) < 1e-6), 'all landed at t=1');
    let was = PC.riffleAt(0, F);
    for (let i = 1; i <= 200; i++) {
      const now = PC.riffleAt(i / 200, F);
      now.forEach((l, j) => {
        assert.ok(l.at >= was[j].at - 1e-9 && l.end >= was[j].end - 1e-9, `leaf ${j} went back`);
        assert.ok(l.end <= l.at + 1e-9, `leaf ${j}: fore edge ahead of the spine`);
        if (j) assert.ok(now[j - 1].at >= l.at - 1e-9 && now[j - 1].end >= l.end - 1e-9, `leaf ${j} passed the one before`);
      });
      was = now;
    }
  }
});

// 2. Daytime module check
await test('daytime.js phase curve and light interpolation', async () => {
  globalThis.localStorage = { getItem: () => null, setItem: () => {} };
  const dt = await import(path.join(ROOT, 'web/daytime.js'));
  assert.equal(dt.phaseAt(new Date(2026, 5, 15, 12, 0)), 1);
  assert.equal(dt.phaseAt(new Date(2026, 5, 15, 2, 0)), 0);
  const dusk = dt.phaseAt(new Date(2026, 5, 15, 18, 36));
  assert.ok(dusk > 0.3 && dusk < 0.7, `dusk phase ${dusk}`);
  const mid = dt.along(0.5, 0, 0.5, 1);
  assert.ok(Math.abs(mid - 0.5) < 1e-6);
});

// 3. Optional future modules: solar, shelf layout, thin lens, map projections (auto-discovered as added!)
const optChecks = [
  ['web/solar.js', async (m) => {
    const noon = m.solarPosition(new Date(2026, 5, 21, 12, 0), 48.2, 16.37);
    assert.ok(noon.altitude > 50, `Summer solstice noon in Vienna should be >50°, got ${noon.altitude}`);
    const midnight = m.solarPosition(new Date(2026, 5, 21, 0, 0), 48.2, 16.37);
    assert.ok(midnight.altitude < 0, `Midnight sun should be below horizon, got ${midnight.altitude}`);
    const winter = m.solarPosition(new Date(2026, 11, 21, 12, 0), 48.2, 16.37);
    assert.ok(winter.altitude > 10 && winter.altitude < 25, `Winter solstice noon Vienna ~18°, got ${winter.altitude}`);
    const sunSummer = m.sunInRoom('day', 1, new Date(2026, 5, 21, 14, 45));
    const sunWinter = m.sunInRoom('day', 1, new Date(2026, 11, 21, 14, 30));
    const sunDusk = m.sunInRoom('dusk', 0.5, new Date(2026, 5, 21, 18, 25));
    assert.ok(sunSummer.intensity > 0.5 && sunSummer.dir[1] < 0 && sunSummer.dir[2] < 0, 'Daytime sun shines into room');
    assert.ok(sunWinter.altDeg < sunSummer.altDeg - 20, `Winter sun (${sunWinter.altDeg.toFixed(1)}°) should be much lower than summer (${sunSummer.altDeg.toFixed(1)}°)`);
    assert.ok(sunDusk.color[2] < sunSummer.color[2], 'Low dusk sunlight should be warmer than high summer sun');
    const sunNight = m.sunInRoom('night', 0, new Date(2026, 5, 21, 23, 0));
    assert.equal(sunNight.intensity, 0, 'Nighttime sun intensity must be 0');
    const winRect = { x0: -690, x1: 690, z0: 105, z1: 1205 };
    const hitNearWin = m.sunPatchHit([0, 950, 0], sunSummer, winRect, 1300);
    const hitWinterDesk = m.sunPatchHit([0, 200, 0], sunWinter, winRect, 1300);
    assert.ok(hitNearWin > 0.5, `Expected summer sunbeam near window (Y=950), got ${hitNearWin}`);
    assert.ok(hitWinterDesk > 0.5, `Expected winter afternoon sunbeam reaching deep across desk (Y=200), got ${hitWinterDesk}`);
  }],
  ['web/deskarrange.js', async (m) => {
    const bounds = { x0: -920, x1: 920, y0: -520, y1: 480 };
    const others = [{ id: 'candle', X: 420, Y: 335, radius: 66 }];
    // Attempt to drop directly on top of candle -> must separate cleanly without overlap
    const [x, y] = m.resolveDeskPos('watch', 420, 335, 58, others, bounds);
    assert.ok(Math.hypot(x - 420, y - 335) >= 58 + 66 + 10, `Watch and candle overlapped: dist=${Math.hypot(x - 420, y - 335).toFixed(1)}`);
    // Attempt to drop outside desk bounds -> must stay inside bounds
    const [bx, by] = m.resolveDeskPos('lens', 1500, 900, 58, others, bounds);
    assert.ok(bx <= bounds.x1 - 58 && by <= bounds.y1 - 58, `Out of bounds: [${bx}, ${by}]`);
    // A foot under where a book lies -> stood beside it, clear of it and of the open book
    const stack = [[154, 152, 445, 378]];
    const [cx, cy] = m.clearOf(420, 335, 40, stack, bounds);
    assert.ok(cx >= 485 || cx <= 114 || cy >= 418, `Candle left standing in a book: [${cx}, ${cy}]`);
    assert.deepEqual(m.clearOf(505, 345, 40, stack, bounds), [505, 345], 'The candle at home is clear of the largest stack');
    // Attempt to drop inside open book central keepout -> pushed cleanly outside
    const [kx, ky] = m.resolveDeskPos('lens', 0, -100, 58, others, bounds);
    assert.ok(Math.abs(kx) >= 290 || ky >= 100 || ky <= -310, `Not pushed out of open book keepout: [${kx}, ${ky}]`);
  }],
  ['web/magnifier.js', async () => {
    // Test pure thin-lens math directly via regex-extracted function in isolated VM
    const src = fs.readFileSync(path.join(ROOT, 'web/magnifier.js'), 'utf8');
    const match = src.match(/export function thinLens\([\s\S]*?\n\}/);
    assert.ok(match, 'thinLens function must exist in web/magnifier.js');
    const fnSrc = 'const FOCAL_MM=110,U_MIN=18,U_MAX=230,MAX=4.2,clamp=(v,a,b)=>Math.min(b,Math.max(a,v));\n'
      + match[0].replace(/^export /, '') + '\nthis.thinLens = thinLens;';
    const ctx = { Math };
    vm.runInNewContext(fnSrc, ctx);
    const virtual = ctx.thinLens(55, 110);
    assert.equal(virtual.inverted, false, 'u < f must form upright virtual image');
    assert.ok(virtual.mag > 1.8 && virtual.mag < 2.2, `u=f/2 should give ~2x mag, got ${virtual.mag}`);
    assert.ok(virtual.blur < 0.25, `Sweet spot u=55mm should be sharp, got blur=${virtual.blur}`);
    const nearF = ctx.thinLens(108, 110);
    assert.ok(nearF.blur > 0.7, `Near focal point should blur strongly, got blur=${nearF.blur}`);
    const realInv = ctx.thinLens(175, 110);
    assert.equal(realInv.inverted, true, 'u > f must form inverted real image');
    assert.equal(realInv.sign, -1, 'u > f sign must be -1');
  }],
  ['web/worldmap.js', async (m) => {
    if (!m.projectWinkel) return;
    const p0 = m.projectWinkel(0, 0);
    assert.ok(Math.abs(p0[0]) < 1e-5 && Math.abs(p0[1]) < 1e-5, 'Winkel(0,0) = (0,0)');
    const pVienna = m.projectWinkel(16.37, 48.2);
    assert.ok(Number.isFinite(pVienna[0]) && Number.isFinite(pVienna[1]));
    const pMerc = m.projectMercator(16.37, 48.2);
    assert.ok(Number.isFinite(pMerc[0]) && Number.isFinite(pMerc[1]));
    if (m.projectConic) {
      const pc = m.projectConic(16.37, 48.2, 16.37, 48.2);
      assert.ok(Math.abs(pc[0]) < 1e-4 && Math.abs(pc[1]) < 1e-4, 'Conic at center = (0,0)');
    }
    if (m.polityInfo) {
      assert.equal(m.polityInfo('United Provinces of the Río de la Plata', 1815).zh, '拉普拉塔联合省');
      assert.equal(m.polityInfo('British East India Company', 1815).zh, '英属东印度公司');
      assert.equal(m.polityInfo('Manchu Empire', 1815).zh, '大清帝国');
      assert.equal(m.polityInfo('Austro-Hungarian Empire', 1914).zh, '奥匈帝国');
    }
  }],
];

for (const [rel, fn] of optChecks) {
  const full = path.join(ROOT, rel);
  if (fs.existsSync(full)) {
    await test(`module ${rel}`, async () => fn(rel.endsWith('magnifier.js') ? null : await import(full)));
  }
}

// the desk set out round the open book (deskplan.js), at the sizes of the books in hand
await test('DeskPlan: true proportion, fill, room for the watch and the stars', () => {
  const ctx = { window: {}, Math, Object };
  vm.runInNewContext(fs.readFileSync(path.join(ROOT, 'web/deskplan.js'), 'utf8'), ctx);
  const D = ctx.window.DeskPlan;
  const A5 = { w: 148, h: 210, edge: .06 }, GUIDE = { w: 216, h: 276, edge: .09 };
  const plan = (page, o = {}) => D.plan({ W: 1500, H: 950, page, watch: { side: 'left', at: null }, ...o });
  const inWindow = (p, page, W = 1500, H = 950) => {           // the open book whole in the window
    const sq = page.h / 96, bw = 2 * (page.w * (1 + page.edge) + sq) * p.s, bh = (page.h + 2 * sq) * p.s;
    assert.ok(p.spine - bw / 2 >= -1 && p.spine + bw / 2 <= W + 1, `book across: ${p.spine} ${bw}`);
    assert.ok(p.cy - bh / 2 >= -1 && p.cy + bh / 2 <= H + 1, `book down: ${p.cy} ${bh}`);
    return bw;
  };
  const a5 = plan(A5), guide = plan(GUIDE);
  inWindow(a5, A5); inWindow(guide, GUIDE);
  assert.ok(Math.abs(a5.s / guide.s - 1) < .005, `true proportion: one scale for the desk, whatever the book (${a5.s} ${guide.s})`);
  const barred = [plan(A5, { top: 49 }).s, plan(GUIDE, { top: 49 }).s];
  assert.ok(Math.abs(barred[0] / barred[1] - 1) < .005, `the same with the toolbar over the head (${barred})`);
  assert.equal(a5.column, D.WATCH.w);
  assert.ok(a5.seen.crystal0 && a5.seen.crystal1, 'a small book leaves room for both stars');
  assert.ok(a5.watch[0] < -(A5.w * 1.06), 'the watch beside the book, not on it');
  const filled = plan(A5, { fill: true });
  inWindow(filled, A5);
  assert.ok(filled.s > a5.s * 1.1, 'fill: drawn larger');
  assert.equal(filled.column, D.WATCH.w, 'fill: the watch keeps its room');
  assert.equal(plan(A5, { W: 800, H: 950 }).column, 0, 'a narrow window: no column for the watch');
  assert.ok(plan(GUIDE, { W: 1100, across: 1500 }).column > 0, 'the drawer open: the watch keeps its place');
  // the drawer open: the desk as it lay, only moved aside; the book as large as it was where there is room for it, always whole beside the drawer
  for (const side of ['left', 'right']) for (const fill of [false, true]) for (const page of [A5, GUIDE]) {
    for (const [W, H] of [[1000, 700], [1280, 720], [1512, 860], [1728, 1000], [2560, 1400], [900, 900]]) {
      const all = { H, page, fill, watch: { side, at: null }, across: W, rest: 0 }, shut = D.plan({ ...all, W }), w = W - Math.min(400, W * .4), p = D.plan({ ...all, W: w, top: 50 });
      const at = `${W}x${H} ${page.w} fill=${fill} ${side}`, bw = inWindow(p, page, w, H), sq = page.h / 96, bh = page.h + 2 * sq;
      assert.deepEqual([p.stars, p.watch], [shut.stars, shut.watch], `${at}: what lies on the desk stays where it lay`);
      assert.ok(p.s <= shut.s && (p.s === shut.s || bw >= w - 16 || bh * p.s >= H - 50 - 16), `${at}: no smaller than it has to be (${shut.s.toFixed(2)} -> ${p.s.toFixed(2)})`);
      assert.ok(p.cy - bh * p.s / 2 >= 50, `${at}: clear of the toolbar`);
      if (p.s === shut.s && shut.spine + bw / 2 + page.h * .174 * p.s < w - 8) assert.equal(p.spine, shut.spine, `${at}: not moved without need`);
    }
  }
  // a star set down by hand stays there, unless that is under the book or out of sight
  const [x, y] = a5.stars.crystal0;
  assert.deepEqual([...plan(A5, { moved: { crystal0: [x - 3, y + 4] } }).stars.crystal0], [x - 3, y + 4], 'a star set down by hand stays there');
  const under = plan(A5, { moved: { crystal0: [10, 20] } }).stars.crystal0;
  assert.ok(Math.abs(under[0]) > A5.w || Math.abs(under[1]) > A5.h / 2, `a star never under the book: ${under}`);
  // whatever the window and book, part of each star in sight, clear of the book
  for (const [W, H] of [[1280, 720], [1440, 780], [1512, 860], [1728, 1000]]) {
    for (const page of [A5, GUIDE]) {
      for (const fill of [false, true]) {
        const p = D.plan({ W, H, page, fill, watch: { side: 'left', at: null } });
        for (const c of D.STARS) {
          const [sx, sy] = p.stars[c.id], [x0, y0, x1, y1] = p.keep.win, book = p.keep.rects[0];
          const share = Math.max(0, Math.min(x1, sx + c.r) - Math.max(x0, sx - c.r)) * Math.max(0, Math.min(y1, sy + c.r) - Math.max(y0, sy - c.r)) / (4 * c.r * c.r);
          const gap = Math.hypot(sx - Math.max(book[0], Math.min(book[2], sx)), sy - Math.max(book[1], Math.min(book[3], sy)));
          assert.ok(!p.seen[c.id] || (share >= .15 && gap >= c.r * .9), `${W}x${H} ${page.w} fill=${fill} ${c.id}: share ${share.toFixed(2)} gap ${gap.toFixed(0)}`);
          if (!fill) assert.ok(p.seen[c.id], `${W}x${H} ${page.w}: ${c.id} in sight`);
        }
      }
    }
  }
  // a slide deck (a landscape sheet, one): every window the watch has room in, both stars wholly in sight, each as far out as the eye over the sheet draws it
  // (its own height: the one nearer the desk is drawn out less), clear of the sheet and its pile, the sheet in the window's middle, no HOME far out
  for (const page of [{ w: 254, h: 142.9, deck: true }, { w: 338.7, h: 190.5, deck: true }]) {
    for (const [W, H] of [[1280, 720], [1280, 800], [1440, 780], [1711, 1020], [2560, 1440]]) {
      const p = D.plan({ W, H, page, watch: { side: 'left', at: null } }), eyeD = page.h * D.EYE;
      assert.ok(Math.abs(p.cy - H / 2) <= 1, `${W}x${H}: the sheet in the window's middle`);
      D.STARS.forEach((c, i) => {
        const [sx, sy] = p.stars[c.id], f = eyeD / (eyeD - c.z), [x0, y0, x1, y1] = p.keep.wins[i], sheet = p.keep.rects[0];
        assert.ok(p.seen[c.id], `${W}x${H} ${page.w}: ${c.id} in sight`);
        assert.ok(sx - c.r >= x0 - 1e-6 && sx + c.r <= x1 + 1e-6 && sy - c.r >= y0 - 1e-6 && sy + c.r <= y1 + 1e-6, `${W}x${H} ${page.w}: ${c.id} wholly in the window, drawn ${f.toFixed(3)} times as far out`);
        assert.ok(Math.hypot(sx - Math.max(sheet[0], Math.min(sheet[2], sx)), sy - Math.max(sheet[1], Math.min(sheet[3], sy))) >= c.r * .9, `${W}x${H} ${page.w}: ${c.id} clear of the sheet`);
        assert.ok(Math.abs(sx) <= Math.abs(D.HOME[c.id][0]) + 2, `${W}x${H}: ${c.id} not beyond the mat's far end (its home): ${sx}`);
      });
      assert.ok(p.s * page.w <= W && p.s * page.h <= H, `${W}x${H}: the sheet in the window`);
    }
  }
  // a narrow window (no room for the watch and the stars beside it): the sheet and its pile, not the sheet, in the window's middle, none of it out of the window
  for (const side of ['left', 'right']) for (const [W, H] of [[900, 800], [760, 900], [980, 700]]) {
    const page = { w: 254, h: 142.9, deck: true }, p = D.plan({ W, H, page, watch: { side, at: null } }), l = page.w / 2 + D.PILE * page.w, r = page.w / 2 + D.THICK;
    const x0 = p.spine - l * p.s, x1 = p.spine + r * p.s;                // (the pile always on the sheet's left)
    assert.ok(x0 >= -1 && x1 <= W + 1, `${W}x${H} watch ${side}: the sheet and its pile in the window: ${x0.toFixed(0)}..${x1.toFixed(0)}`);
  }
  const right = D.plan({ W: 1500, H: 950, page: A5, watch: { side: 'right', at: null } });
  assert.ok(right.watch[0] > A5.w && right.spine < a5.spine, 'the watch to the right: the layout turned about');
});

// 9. The leaf that turns, as geometry (web/leaf.js: the section carried along the spine; no three.js, no DOM). Two books: a thick stack both sides
// (the gutter dipping 120 px), and a thick right stack with a thin left. Pages as the model has them: columns from the spine out
const leafBooks = (W = 450) => {
  const n = 240, mk = (z) => Array.from({ length: n + 1 }, (_, i) => ({ xp: W * i / n, z: z(W * i / n), d: i / n, r: [0, 0, 1] }));
  const thick = (x) => 30 + Math.min(1, x / 50) * 120, thin = (x) => 30 + Math.min(1, x / 50) * 6;
  return { 'thick both': [mk(thick), mk(thick)], 'thick right, thin left': [mk(thick), mk(thin)] };
};
const leafRun = (L, cs, ce, f, o = {}) => {
  const H = 640, ny = 8, pick = L.pickColumns(cs, 120), sec = L.leafSection(pick, cs, ce), nxs = pick.length - 1, rs = sec.rs;
  const run = (u, j = 0, side = 1) => { const out = new Float64Array((nxs + 1) * (ny + 1) * 3), lift = L.paintLeaf(sec, u, j, out, { nxs, ny, side, rs, H, eye: null }); return { out, lift }; };
  return f({ sec, nxs, ny, rs, H, run, pick });
};
await test('leaf.js: the leaf does not stretch (its segments keep their lengths, as the page it comes to has them there), 1e-4', async () => {
  const L = await import(path.join(ROOT, 'web/leaf.js'));
  for (const [name, [cs, ce]] of Object.entries(leafBooks())) leafRun(L, cs, ce, ({ sec, nxs, ny, rs, run }) => {
    let worst = 0, shortest = 0, n = 0;
    for (let k = 1; k < 200; k++) {
      const u = k / 200, { out } = run(u);
      for (let jj = 0; jj <= ny; jj++) {
        const uj = Math.min(1, Math.max(0, u + 0.05 * (2 * jj / ny - 1) * Math.sin(Math.PI * u)));
        for (let i = 0; i < nxs; i++) {
          const a = (jj * (nxs + 1) + i) * 3, b = a + 3, len = Math.hypot(out[b] - out[a], out[b + 2] - out[a + 2]);
          const want = sec.Ls[i] + (sec.LB[i] - sec.Ls[i]) * L.leafTurned(uj, rs[i]), e = len / want - 1;
          // (a segment the floor holds up is not the paper's: its end is clamped, the 0.2 px a leaf is held over the page it lies on; and from 0.8
          // the leaf is taken up to the page it comes to, which can only shorten a chord)
          const fl = (x) => L.lerpAt(x >= 0 ? cs : ce, 'xp', Math.abs(x), 'z') + 0.2 + L.leafLift(u, 0);
          if (out[a + 2] <= fl(out[a]) + 1e-9 || out[b + 2] <= fl(out[b]) + 1e-9) continue;
          n++; worst = Math.max(worst, e); if (u <= 0.8) shortest = Math.max(shortest, Math.abs(e));
        }
      }
    }
    assert.ok(n > 1000, `${name}: segments looked at ${n}`);
    assert.ok(worst < 1e-4, `${name}: no segment longer than its length: ${worst.toExponential(2)}`);
    assert.ok(shortest < 1e-4, `${name}: before it is taken up to the page, each as long as it is: ${shortest.toExponential(2)}`);
  });
});
await test('leaf.js: never under the page it is over (the one it leaves, the one it comes to), points and chords', async () => {
  const L = await import(path.join(ROOT, 'web/leaf.js'));
  for (const [name, [cs, ce]] of Object.entries(leafBooks())) leafRun(L, cs, ce, ({ nxs, ny, run }) => {
    let pen = 0;
    for (let k = 1; k < 200; k++) {
      const u = k / 200, { out } = run(u), up = L.leafLift(u, 0), fl = (x) => L.lerpAt(x >= 0 ? cs : ce, 'xp', Math.abs(x), 'z');
      for (let jj = 0; jj <= ny; jj++) for (let i = 0; i <= nxs; i++) {
        const p = (jj * (nxs + 1) + i) * 3;
        pen = Math.max(pen, fl(out[p]) - (out[p + 2] - up));
        if (i < nxs) { const q = p + 3, mx = (out[p] + out[q]) / 2; pen = Math.max(pen, fl(mx) - ((out[p + 2] + out[q + 2]) / 2 - up)); }
      }
    }
    assert.ok(pen < 1e-6, `${name}: into a floor by ${pen.toExponential(2)} px`);
  });
});
await test('leaf.js: it starts as the page it leaves lies and lands as the page it comes to lies (1e-6), turned either way', async () => {
  const L = await import(path.join(ROOT, 'web/leaf.js'));
  for (const [name, [cs, ce]] of Object.entries(leafBooks())) leafRun(L, cs, ce, ({ sec, nxs, ny, run }) => {
    for (const side of [1, -1]) for (const j of [0, 2]) {
      const a = run(0, j, side).out, b = run(1, j, side).out;
      let e0 = 0, e1 = 0;
      for (let jj = 0; jj <= ny; jj++) for (let i = 0; i <= nxs; i++) {
        const p = (jj * (nxs + 1) + i) * 3;
        e0 = Math.max(e0, Math.abs(a[p] - side * sec.cols[i].xp), Math.abs(a[p + 2] - (sec.cols[i].z + L.leafLift(0, j))), Math.abs(a[p + 1] + 640 * jj / ny));
        e1 = Math.max(e1, Math.abs(b[p] - side * sec.tx[i]), Math.abs(b[p + 2] - (sec.tz[i] + L.leafLift(1, j))), Math.abs(b[p + 1] + 640 * jj / ny));
      }
      assert.ok(e0 < 1e-6, `${name} side ${side} leaf ${j}: at the start ${e0.toExponential(2)}`);
      assert.ok(e1 < 1e-6, `${name} side ${side} leaf ${j}: at the landing ${e1.toExponential(2)}`);
    }
    // (the landing is the page's own: its columns, by where on the page each is, in the mirror)
    for (let i = 0; i <= nxs; i++) assert.ok(Math.abs(sec.tx[i] + L.lerpAt(ce, 'd', sec.cols[i].d, 'xp')) < 1e-9 && Math.abs(sec.tz[i] - L.lerpAt(ce, 'd', sec.cols[i].d, 'z')) < 1e-9);
  });
  // the stacks of a jump: the first leaf leaves the stack as it is, the last lands on the new spread's page, a few tenths of a mm higher or lower by dz
  const [cs, ce] = Object.values(leafBooks())[0], cs2 = cs.map((c) => ({ ...c, z: c.z + 9 })), ce2 = ce.map((c) => ({ ...c, z: c.z + 9 })), st = L.leafStacks(cs, cs2, ce, ce2, 2);
  assert.equal(st.startOf(0), cs);
  assert.ok(st.endOf(1).every((c, i) => Math.abs(c.z - (ce2[i].z + 2)) < 1e-12 && c.xp === ce2[i].xp));
  assert.ok(Math.abs(st.endOf(0.5)[100].z - (ce[100].z + 5.5)) < 1e-9, 'half way between the stack as it is and as it will be');
});
await test('leaf.js: the leading edge only goes on (the free edge never goes back out from the spine, the leaf only turns over); the part by the spine never turns back', async () => {
  const L = await import(path.join(ROOT, 'web/leaf.js'));
  for (const [name, [cs, ce]] of Object.entries(leafBooks())) leafRun(L, cs, ce, ({ nxs, run }) => {
    let tip = 1e9, back = 0, ang = -1e9, angBack = 0, turned = -1, turnedBack = 0;
    for (let k = 0; k <= 1000; k++) {
      const u = k / 1000, { out } = run(u);
      back = Math.max(back, out[nxs * 3] - tip); tip = out[nxs * 3];
      const a = Math.atan2(out[nxs * 3 + 2] - out[2], out[nxs * 3] - out[0]), a2 = a < 0 ? a + 2 * Math.PI : a;
      angBack = Math.max(angBack, ang - a2); ang = a2;
      const t = L.leafTurned(u, 0); turnedBack = Math.max(turnedBack, turned - t); turned = t;
    }
    assert.ok(back < 1e-3, `${name}: the free edge goes back out by ${back.toExponential(2)} px`);
    assert.ok(angBack < 1e-6, `${name}: the leaf's chord turns back by ${angBack.toExponential(2)} rad`);
    assert.equal(turnedBack, 0, `${name}: the part by the spine turns back`);
  });
  // (the free edge is held back by the air as the leaf comes down: its own turn goes back a few hundredths for a moment, and no more)
  let peak = 0, dd = 0;
  for (let k = 0; k <= 4000; k++) { const t = L.leafTurned(k / 4000, 1); peak = Math.max(peak, t); dd = Math.max(dd, peak - t); }
  assert.ok(dd > 0 && dd < 0.05, `the edge held back by the air: ${dd}`);
  assert.ok(Math.abs(L.leafTurned(0, 1)) < 1e-12 && Math.abs(L.leafTurned(1, 1) - 1) < 1e-12 && L.leafTurned(1, 0) === 1);
});
await test('leaf.js: a jump plays up to six leaves, one after another (the first first, the last landing last, in about the time of one); fewer on a slow card', async () => {
  const L = await import(path.join(ROOT, 'web/leaf.js'));
  assert.deepEqual([1, 2, 6, 7, 14, 400].map((n) => L.leafPlan(n).K), [1, 2, 6, 6, 6, 6]);
  assert.deepEqual([0, 50, 80, 120].map((ms) => L.leafCap(ms)), [6, 6, 3, 2]);
  assert.equal(L.leafPlan(14, L.leafCap(120)).K, 2);
  for (const n of [1, 2, 6, 14]) {
    const plan = L.leafPlan(n), { K, D, stag } = plan;
    let last = -1;
    for (let k = 0; k <= 400; k++) {
      const t = k / 400 * (D + 0.1), us = Array.from({ length: K }, (_, j) => L.leafU(t, j, plan));
      for (let j = 1; j < K; j++) assert.ok(us[j - 1] >= us[j] - 1e-12, `n ${n}: leaf ${j - 1} goes before leaf ${j} (t ${t})`);
      assert.ok(us.every((u) => u >= 0 && u <= 1));
      if (us.every((u) => u === 1) && last < 0) last = t;
    }
    assert.ok(last > 0 && last <= D + 0.02, `n ${n}: all down by ${last} (D ${D})`);
    assert.ok(D < 1.1 && D >= L.LEAF_DUR - 0.2, `the time of one leaf, about: ${D}`);
    if (K > 1) assert.ok(Math.abs(L.leafU(stag * 0.5, 1, plan)) === 0 && L.leafU(stag * 3, 1, plan) > 0, 'the next leaf starts stag after');
    // the sheets of the n turned: the first the page read, the last the one before the page come to, between them in order
    const sh = Array.from({ length: K }, (_, j) => L.sheetOf(j, K, n));
    assert.equal(sh[0], 0); if (K > 1) assert.equal(sh[K - 1], n - 1);
    assert.deepEqual([...sh].sort((a, b) => a - b), sh);
    // (on the stack they leave, the first lies on top; on the one they come to, the last)
    assert.ok(K < 2 || (L.leafLift(0, 1) < L.leafLift(0, 0) && L.leafLift(1, 1) > L.leafLift(1, 0)));
  }
  // held at a point of the turn (the tests of the browser): every leaf as far along as that part of all their time
  const plan = L.leafPlan(14);
  assert.equal(L.leafU(0, 0, plan, 0), 0); assert.equal(L.leafU(0, 5, plan, 1), 1); assert.ok(L.leafU(0, 0, plan, 0.5) > L.leafU(0, 5, plan, 0.5));
});
await test('leaf.js: curvature is zero for a surface that bends one way, large for a bowl', async () => {
  const L = await import(path.join(ROOT, 'web/leaf.js'));
  const nx = 12, ny = 6, mk = (f) => { const P = new Float64Array((nx + 1) * (ny + 1) * 3); for (let j = 0; j <= ny; j++) for (let i = 0; i <= nx; i++) { const a = (j * (nx + 1) + i) * 3, [x, y, z] = f(i, j); P[a] = x; P[a + 1] = y; P[a + 2] = z; } return { nx, ny, P, idx: (i, j) => j * (nx + 1) + i }; };
  const cyl = mk((i, j) => [Math.sin(i / 6), -j, 1 - Math.cos(i / 6)]), bowl = mk((i, j) => [i, j, 0.1 * ((i - 6) ** 2 + (j - 3) ** 2)]);
  assert.ok(L.curvature(cyl) < 1e-9, `a cylinder: ${L.curvature(cyl)}`);
  assert.ok(L.curvature(bowl) > 1e-2, `a bowl: ${L.curvature(bowl)}`);
});

await test('leaf.js: degenerate input gives no NaN (a flat page, two stacks of different numbers of columns, a step of no width, no rows, an eye level with the leaf)', async () => {
  const L = await import(path.join(ROOT, 'web/leaf.js'));
  const fin = (out) => Array.from(out).every(Number.isFinite);
  // a page with no length (all columns at one point): the section's rs stays 0
  const flat = Array.from({ length: 5 }, (_, i) => ({ xp: 0, z: 30, d: i / 4, r: [0, 0, 1] }));
  const sec0 = L.leafSection([0, 1, 2, 3, 4], flat, flat);
  assert.ok(sec0.rs.every(Number.isFinite), 'rs of a section of no length');
  const out0 = new Float64Array(5 * 4 * 3), nxs0 = 4, ny0 = 3;
  L.paintLeaf(sec0, 0.5, 0, out0, { nxs: nxs0, ny: ny0, side: 1, rs: sec0.rs, H: 100, eye: null });
  assert.ok(fin(out0), 'a leaf of no length');
  // a step as wide as a point
  assert.equal(L.smq(0.5, 0.5, 0.4), 0); assert.equal(L.smq(0.5, 0.5, 0.6), 1); assert.ok(Number.isFinite(L.smq(0.5, 0.5, 0.5)));
  // no rows (ny 0) is one row
  const { 'thick both': [cs, ce] } = leafBooks(); const pick = L.pickColumns(cs, 20), sec = L.leafSection(pick, cs, ce), nxs = pick.length - 1;
  const out = new Float64Array((nxs + 1) * 2 * 3);
  L.paintLeaf(sec, 0.5, 0, out, { nxs, ny: 0, side: 1, rs: sec.rs, H: 100, eye: null });
  assert.ok(fin(out), 'ny = 0');
  // the eye at the leaf's own depth
  assert.ok(L.eyePull({ x: 0, y: 0, z: 10 }, 5, 5, 10 + 3, 3).every(Number.isFinite), 'eye level with the lifted leaf');
  // stacks of different numbers of columns: read off at each other's columns, no throw, no NaN, and ends exactly (f = 0 and f = 1)
  const coarse = ce.filter((_, i) => i % 4 === 0), st = L.leafStacks(cs, coarse, ce, coarse, 5);
  for (const f of [0, 0.3, 0.7, 1]) for (const c of [...st.startOf(f), ...st.endOf(f)]) assert.ok(Number.isFinite(c.xp) && Number.isFinite(c.z), `column at ${f}`);
  assert.ok(st.startOf(0.5).length === cs.length, 'the stack the leaves leave keeps its columns');
  assert.deepEqual(L.leafStacks(cs, [], ce, [], 5).startOf(0.5).length, cs.length);
});

// 11. The paper's caliper by the book's size (web/paper.js, one for the open book, the reader's page edges and the bookcase)
await test('Paper: a tenth of a mm a leaf to 300 pages, thinner by the log to 0.045 at 1500, never under 0.035; the block grows with the pages, less than in step', () => {
  const ctx = { window: {}, Math };
  vm.runInNewContext(fs.readFileSync(path.join(ROOT, 'web/paper.js'), 'utf8') + '\nthis.__P = window.Paper;', ctx);
  const P = ctx.__P;
  for (const n of [1, 80, 300]) assert.equal(P.leaf(n), 0.1, `leaf at ${n}`);
  assert.ok(Math.abs(P.leaf(1500) - 0.045) < 1e-9, `leaf at 1500: ${P.leaf(1500)}`);
  assert.ok(P.leaf(1e6) >= 0.035 - 1e-12 && P.leaf(1e6) <= 0.035 + 1e-12, `floor: ${P.leaf(1e6)}`);
  let was = Infinity, block = 0;
  for (let n = 100; n <= 4000; n += 50) {
    const l = P.leaf(n), b = P.block(n);
    assert.ok(l <= was + 1e-12, `a leaf never thicker for a longer book (${n})`);
    assert.ok(b >= block - 1e-12, `a longer book never thinner (${n})`);
    was = l; block = b;
  }
  // (Der Zauberberg, 1225 pages: about 30 mm, not the 61 of a tenth of a mm a leaf throughout)
  assert.ok(P.block(1225) > 27 && P.block(1225) < 33, `block at 1225 pages: ${P.block(1225)}`);
  assert.ok(P.block(80) === 4 && Math.abs(P.block(300) - 15) < 1e-9, 'short books as before');
  assert.ok(P.block(1739) < 40, `a Pléiade volume is no thicker than a hand: ${P.block(1739)}`);
});

// 12. Sched: priority-inversion preemption, hold expiry wakeup, dedup, drop, visibilitychange, redraw coalescing
await test('Sched: soon() preempts pending requestIdleCallback, hold expiry wakes queue, dynamic prio & redraw coalescing', () => {
  let t = 5000, nextId = 1;
  const timers = new Map(), idles = new Map(), rafs = new Map();
  const listeners = new Map(), docListeners = new Map(), warns = [];
  const doc = { hidden: false, addEventListener: (e, fn) => { (docListeners.get(e) || docListeners.set(e, []).get(e)).push(fn); } };
  const addEv = (e, fn) => { (listeners.get(e) || listeners.set(e, []).get(e)).push(fn); };
  const fireEv = (e) => { for (const fn of listeners.get(e) || []) fn(); };
  const fireDoc = (e) => { for (const fn of docListeners.get(e) || []) fn(); };
  const setTO = (fn, ms = 0) => { const id = nextId++; timers.set(id, { at: t + Math.max(0, ms), fn }); return id; };
  const clrTO = (id) => { timers.delete(id); };
  const reqIdle = (fn, o = {}) => { const id = nextId++; idles.set(id, { at: t + (o.timeout || 2000), fn }); return id; };
  const canIdle = (id) => { idles.delete(id); };
  const reqRaf = (fn) => { const id = nextId++; rafs.set(id, fn); return id; };
  const stepTo = (target) => {
    while (true) {
      let best = null;
      for (const [id, x] of timers) if (x.at <= target && (!best || x.at < best.at)) best = { kind: 't', id, ...x };
      for (const [id, x] of idles) if (x.at <= target && (!best || x.at < best.at)) best = { kind: 'i', id, ...x };
      if (!best) break;
      t = best.at;
      if (best.kind === 't') timers.delete(best.id); else idles.delete(best.id);
      best.fn();
    }
    t = target;
  };
  const win = { requestIdleCallback: reqIdle, cancelIdleCallback: canIdle };
  const ctx = {
    window: win, document: doc, performance: { now: () => t },
    addEventListener: addEv, setTimeout: setTO, clearTimeout: clrTO,
    requestIdleCallback: reqIdle, cancelIdleCallback: canIdle, requestAnimationFrame: reqRaf,
    console: { warn: (...a) => warns.push(a.join(' ')) },
    Map, Set, Array, Object, Math, Number, String, JSON,
  };
  vm.runInNewContext(fs.readFileSync(path.join(ROOT, 'web/sched.js'), 'utf8'), ctx);
  const S = win.Sched;

  // (a) soon() preempts a pending requestIdleCallback slice instead of waiting up to 2000 ms
  assert.equal(S.quiet(), true, 'initially quiet at t=5000');
  const order = [];
  S.later(() => order.push('low'), { key: 'low', prio: 5, group: 'bg' });
  assert.equal(idles.size, 1, 'idle slice scheduled for low-prio job');
  S.soon(() => order.push('soon'), { key: 'next' });
  assert.equal(idles.size, 0, 'pending idle slice cancelled when soon() arrives');
  stepTo(t + 1);
  assert.deepEqual(order, ['soon'], 'soon() ran immediately without waiting 2000 ms behind idle slice');
  stepTo(t + 2000);
  assert.deepEqual(order, ['soon', 'low'], 'low-prio job runs in subsequent idle slice');

  // (b) turn:idle + soon() while idle slice is pending: cancels stale idle slice, runs soon at +60 ms, low after +1200 ms
  order.length = 0;
  S.later(() => order.push('low2'), { key: 'low2', prio: 5 });
  assert.equal(idles.size, 1);
  t += 10;
  fireEv('turn:idle');
  S.soon(() => order.push('soon2'), { key: 'next2' });
  assert.equal(idles.size, 0, 'stale idle slice cancelled after turn:idle broke quiet');
  stepTo(t + 59);
  assert.deepEqual(order, [], 'soon2 waits for SOON_MS=60');
  stepTo(t + 2);
  assert.deepEqual(order, ['soon2'], 'soon2 runs right after SOON_MS=60');
  stepTo(t + 1100);
  assert.deepEqual(order, ['soon2'], 'low2 still waits for LAND_MS=1200');
  stepTo(t + 2100);
  assert.deepEqual(order, ['soon2', 'low2'], 'low2 runs once quiet returns');

  // (c) dynamic priority pick: higher-prio job arriving while idle slice is pending runs first
  order.length = 0;
  S.later(() => order.push('p5'), { key: 'p5', prio: 5 });
  S.afterQuiet(() => order.push('p0'), { key: 'p0' });
  assert.equal(idles.size, 1, 'still one idle slice');
  stepTo(t + 2000);
  assert.deepEqual(order, ['p0'], 'p0 preempted p5 when idle slice fired');
  stepTo(t + 2000);
  assert.deepEqual(order, ['p0', 'p5']);

  // (d) hold expiry wakes waiting jobs and logs warning; drop(group) clears pending idle slice
  order.length = 0;
  S.hold('stuck', 100);
  assert.equal(S.quiet(), false);
  S.soon(() => order.push('afterHold'), { key: 'ah' });
  stepTo(t + 90);
  assert.deepEqual(order, []);
  stepTo(t + 30);
  assert.deepEqual(order, ['afterHold'], 'expired hold released and woke queue');
  assert.ok(warns.some((w) => w.includes('stuck')), 'expired hold emitted warning');
  S.later(() => order.push('dropMe'), { key: 'dm', group: 'g1' });
  assert.equal(idles.size, 1);
  S.drop('g1');
  assert.equal(idles.size, 0, 'drop() emptying queue cancelled pending idle slice');

  // (e) redraw coalescing + gap throttling + force
  let draws = 0;
  const drawFn = () => { draws++; };
  S.redraw(drawFn, false, { key: 'd', gap: 50 });
  S.redraw(drawFn, false, { key: 'd', gap: 50 });
  assert.equal(rafs.size, 1, 'two redraw asks coalesced into one rAF');
  for (const [id, fn] of [...rafs]) { rafs.delete(id); fn(); }
  assert.equal(draws, 1);
  t += 10;
  S.redraw(drawFn, false, { key: 'd', gap: 50 });
  for (const [id, fn] of [...rafs]) { rafs.delete(id); fn(); }
  assert.equal(draws, 1, 'throttled within gap=50ms');
  t += 50;
  for (const [id, fn] of [...rafs]) { rafs.delete(id); fn(); }
  assert.equal(draws, 2, 'drawn once gap elapsed');
  S.redraw(drawFn, true, { key: 'd', gap: 50 });
  assert.equal(draws, 3, 'force redraw runs immediately');
  assert.equal(S.stats().notQuiet, 0, 'no non-soon job ever ran outside quiet');

  // (f) visibilitychange resumes pump when tab becomes visible
  doc.hidden = false;
  fireDoc('visibilitychange');
  assert.equal(S.stats().notQuiet, 0);
});

// 13. Parchment: deterministic hash/paper/edgeColor and bit-exact pure-JS indexed PNG encoder (mask 'l' & mirrored 'r')
await test('Parchment: pure-JS indexed PNG mask decodes via zlib bit-exact to canvas alpha for left & mirrored right', async () => {
  const blobs = [];
  function makeCanvas() {
    const cv = {
      width: 0, height: 0, _rgba: null,
      getContext() {
        return {
          createImageData: (w, h) => ({ width: w, height: h, data: new Uint8ClampedArray(w * h * 4) }),
          putImageData: (img) => { cv._rgba = new Uint8ClampedArray(img.data); },
          translate() {}, scale() {},
          drawImage(src) {
            if (!src._rgba) return;
            const w = cv.width, h = cv.height, out = new Uint8ClampedArray(w * h * 4);
            for (let y = 0; y < h; y++) {
              for (let x = 0; x < w; x++) {
                const s = (y * w + (w - 1 - x)) * 4, d = (y * w + x) * 4;
                out[d] = src._rgba[s]; out[d + 1] = src._rgba[s + 1]; out[d + 2] = src._rgba[s + 2]; out[d + 3] = src._rgba[s + 3];
              }
            }
            cv._rgba = out;
          },
        };
      },
    };
    return cv;
  }
  class FakeBlob {
    constructor(parts, opts) { this.bytes = Buffer.concat(parts.map((p) => Buffer.from(p.buffer, p.byteOffset, p.byteLength))); this.type = opts?.type || ''; }
  }
  class FakeImage { decode() { return Promise.resolve(); } }
  const ctx = {
    document: { createElement: () => makeCanvas(), querySelector: () => null },
    Blob: FakeBlob,
    URL: { createObjectURL: (b) => { blobs.push(b); return `blob:${blobs.length}`; }, revokeObjectURL: () => {} },
    Image: FakeImage,
    Math, Map, Set, Array, Object, Number, String, Promise,
    Uint8Array, Uint8ClampedArray, Uint32Array, Int32Array, Float32Array, Float64Array,
  };
  vm.runInNewContext(fs.readFileSync(path.join(ROOT, 'web/parchment.js'), 'utf8') + '\nthis.__P = Parchment;', ctx);
  const P = ctx.__P;

  assert.equal(P.hash('hello'), P.hash('hello'));
  assert.notEqual(P.hash('hello'), P.hash('world'));
  const seed = P.seedOf({ paras: [[{ en: 'In the beginning was the word.' }]] }, 7, 0);
  const pCol = P.paper(seed), eCol = P.edgeColor(seed);
  assert.equal(pCol.length, 3);
  assert.ok(pCol.every((c) => c >= 0 && c <= 255) && eCol.rgb.every((c) => c >= 0 && c <= 255));

  // Verify CRC-32 & zlib-inflated pixels of both 'l' and mirrored 'r' PNG blobs
  const crcTbl = new Uint32Array(256);
  for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1); crcTbl[n] = c >>> 0; }
  const crc32 = (buf) => { let c = 0xffffffff; for (let i = 0; i < buf.length; i++) c = crcTbl[(c ^ buf[i]) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
  function decodeIndexedPng(buf) {
    assert.deepEqual([...buf.subarray(0, 8)], [137, 80, 78, 71, 13, 10, 26, 10], 'PNG signature');
    let p = 8, W = 0, H = 0, idat = null, hasPlte = false, hasTrns = false, hasIend = false;
    while (p < buf.length) {
      const len = buf.readUInt32BE(p);
      const type = buf.toString('ascii', p + 4, p + 8);
      const data = buf.subarray(p + 8, p + 8 + len);
      const gotCrc = buf.readUInt32BE(p + 8 + len);
      assert.equal(gotCrc, crc32(buf.subarray(p + 4, p + 8 + len)), `CRC-32 valid for ${type}`);
      if (type === 'IHDR') { W = data.readUInt32BE(0); H = data.readUInt32BE(4); assert.equal(data[8], 8); assert.equal(data[9], 3); }
      else if (type === 'PLTE') { assert.equal(len, 768); assert.ok(data.every((v) => v === 255)); hasPlte = true; }
      else if (type === 'tRNS') { assert.equal(len, 256); for (let i = 0; i < 256; i++) assert.equal(data[i], i); hasTrns = true; }
      else if (type === 'IDAT') { idat = data; }
      else if (type === 'IEND') { assert.equal(len, 0); hasIend = true; }
      p += 12 + len;
    }
    assert.ok(hasPlte && hasTrns && idat && hasIend, 'all required PNG chunks present');
    const raw = zlib.inflateSync(idat);
    assert.equal(raw.length, H * (W + 1), 'inflated scanline byte count');
    const alpha = new Uint8Array(W * H);
    for (let y = 0; y < H; y++) {
      assert.equal(raw[y * (W + 1)], 0, 'filter byte None');
      alpha.set(raw.subarray(y * (W + 1) + 1, (y + 1) * (W + 1)), y * W);
    }
    return { W, H, alpha };
  }

  await P.mask(seed, 1.4, 'l');
  await P.mask(seed, 1.4, 'r');
  assert.equal(blobs.length, 2);
  const left = decodeIndexedPng(blobs[0].bytes);
  const right = decodeIndexedPng(blobs[1].bytes);
  const leftPic = P.maskPic(seed, 1.4, 'l');
  assert.equal(left.W, 480);
  assert.equal(left.H, Math.round(480 * 1.4));
  // Every single pixel of left PNG equals canvas alpha, and right PNG is exact horizontal mirror of left
  for (let y = 0; y < left.H; y++) {
    for (let x = 0; x < left.W; x++) {
      const i = y * left.W + x;
      assert.equal(left.alpha[i], leftPic._rgba[i * 4 + 3], `left pixel mismatch at (${x},${y})`);
      assert.equal(right.alpha[i], left.alpha[y * left.W + (left.W - 1 - x)], `right mirror mismatch at (${x},${y})`);
    }
  }
  // Spine edge stays straight/opaque (x=0 on 'l', x=W-1 on 'r'), outer corner is worn (<255)
  assert.equal(left.alpha[Math.floor(left.H / 2) * left.W + 0], 255, 'left spine opaque');
  assert.equal(right.alpha[Math.floor(right.H / 2) * right.W + (right.W - 1)], 255, 'right spine opaque');
  assert.ok(left.alpha[left.W - 1] < 255, 'outer top-right corner worn');
  assert.ok(right.alpha[0] < 255, 'mirrored outer top-left corner worn');
});

await test('Sane.text sets no talk of the model in a book, keeps a translation that only looks like it', () => {
  const ctx = { window: {} };
  vm.runInNewContext(fs.readFileSync(path.join(ROOT, 'web/sane.js'), 'utf8'), ctx);
  const { text, page } = ctx.window.Sane;
  for (const [en, zh, want] of [
    ['Gra', '很抱歉，您提供的文本只有“Gra”。 请提供完整的英文文本，我将尽力为您提供准确流畅的中文翻译', ''],
    ['dson', '(Please provide the English text you would like me to translate. I am ready when you are.)', ''],
    ['Les', 'Les enjeux économiques sont cruciaux pour l’avenir de l’entreprise.', ''],
    ['Always watch what the ducks do with the feed that you give them.', '务必留意鸭子如何食用您提供的饲料。', '务必留意鸭子如何食用您提供的饲料。'],
    ['In your letter always include information on local climate and tree species.', '也请提供当地树种、土壤类型以及其他重要因素的详细信息。', '也请提供当地树种、土壤类型以及其他重要因素的详细信息。'],
    ['is equal to: 0.5 × pi × radius2 (pi=3,14).', '面积等于 0.5 ×请提供需要翻译的希腊语文本× 半径² (请提供需要翻译的希腊语文本=3.14)。', '面积等于 0.5 ×π× 半径² (π=3.14)。'],
    ['Folates (μg)', '叶酸 (请提供需要翻译的希腊语文本g)', '叶酸 (μg)'],
    ['Cactus spp.', '仙人掌属 (xiān rén zhǎng shǔ)', '仙人掌属'],
    ['? the level of the wage', '以下是翻译：关于服务人员的工资水平。', '关于服务人员的工资水平。'],
    ['MARE DE . . . . . . . . . . . . . . . . . . . . ', `人工湿地：${'.'.repeat(32000)}`, `人工湿地：${'.'.repeat(40)}`],
    ['CHAPTER THREE', '尽量利用热床。', '第三章'],
  ]) assert.equal(text(zh, en), want, en);
  const list = page({ paras: [[{ id: 's12', en: 'Brought on by: ?', zh: '由以下因素引起：？', rects: [[.12, .1, .5, .02], [.1, .13, .016, .025]] }, { id: 's13', en: 'Putting the sow in a pen.', zh: '将母猪安置在猪舍内。', rects: [[.13, .13, .7, .02]] }]] }).paras[0];
  assert.equal(list.map((x) => `${x.id} ${x.en} ${x.zh} ${x.rects.length}`).join('|'), 's12 Brought on by: 由以下因素引起： 1|s12b ?  1|s13 Putting the sow in a pen. 将母猪安置在猪舍内。 1', 'the bullet goes with the item it stands before');
  const { items } = ctx.window.Sane, arrows = (t) => t.replace(/\n\u27a2 /g, ' > ');
  assert.equal(arrows(items('您需要：* 一个锅* 一个温度计', 'You will need: ? a pan ? a thermometer')), '您需要： > 一个锅 > 一个温度计');
  assert.equal(arrows(items('尿失禁、腹泻；昏迷和死亡', 'fuites d’urine, diarrhée ? coma et mort')), '尿失禁、腹泻； > 昏迷和死亡', 'as many semicolons as items');
  assert.equal(items('仅仅是一个村庄吗？还是多个村庄？', 'Un village exclusivement ? ? plusieurs villages ?'), '仅仅是一个村庄吗？还是多个村庄？', 'questions are no list');
  const own = { external: true, paras: [[{ en: 'Les', zh: '请提供需要翻译的英文文本' }]] };
  assert.equal(page(own).paras[0][0].zh, '请提供需要翻译的英文文本', 'a page translated by a person is left as it is');
});

await test('Tables.page finds a table\'s cells again and shares the translation out among them', () => {
  const ctx = { window: {}, fetch: async () => ({ ok: false }) };
  vm.runInNewContext(fs.readFileSync(path.join(ROOT, 'web/tables.js'), 'utf8'), ctx);
  const T = ctx.window.Tables;
  T.words({ asia: ['亚洲'], africa: ['非洲'], crop: ['作物'] });
  // a page of 400 x 560: three columns of small type, the figures of two of them one sentence with the head of the last; prose under it
  const h = .0125, em = h * 1.4, wide = (t) => T.wide(t) / 1000 * em, box = (t, x, y) => [x, y, wide(t), h], line = (k) => .2 + k * .02;
  const words = ['Crop', 'maize', 'rice', 'beans', 'wheat'], one = ['1.5', '12,5', '3.0', '144.7'], two = ['41', '7', '100', '9'];
  const prose = (y) => ({ id: `p${y}`, en: 'The yields given in the table are those of a good year, with rain enough and seed that was sound when it was sown.', zh: '表中的产量是好年景的产量，雨水充足，种子在播种时完好。', rects: [[.1, y, .78, .0175], [.1, y + .023, .5, .0175]] });
  const page = () => ({ kind: 'pdf', width: 400, height: 560, paras: [
    words.map((t, k) => ({ id: `a${k}`, en: t, zh: ['作物', '玉米', '水稻', '豆类', '小麦'][k], rects: [box(t, .12, line(k))], ...(k ? { nl: 1 } : { b: 1 }) })),
    [{ id: 'b0', en: 'Yield (t)', zh: '产量（吨） 1.5 12.5 3.0 144.7', rects: [box('Yield (t)', .4, line(0))], b: 1 },
      { id: 'b1', en: `${one.join(' ')} Loss ${two.join(' ')}`, zh: '损失 41 7 100 9', rects: [...one.map((t, k) => box(t, .4, line(k + 1))), box('Loss', .65, line(0)), ...two.map((t, k) => box(t, .65, line(k + 1)))] }],
    [prose(.4)], [prose(.5)]] });
  const d = T.page(page()), cells = d.paras.flat().filter((s) => s.cell);
  assert.equal(cells.length, 15, 'fifteen cells');
  assert.equal(cells.filter((s) => s.id.startsWith('b')).map((s) => s.zh).join('|'), '产量（吨）|1.5|12.5|3.0|144.7|损失|41|7|100|9', 'each figure in its own, the heads with their columns');
  assert.equal(cells.filter((s) => s.id.startsWith('b1')).map((s) => s.id).slice(0, 3).join(' '), 'b1 b1x1 b1x2', 'the first keeps the sentence\'s id');
  assert.ok(d.paras[2][0].cell === undefined && d.paras[3][0].cell === undefined, 'prose is no table');
  // who has which words: known by the glossary; by a comma; not at all
  const far = (n) => Array.from({ length: n }, () => [9, 0]);
  assert.equal(T.share('亚洲小型树木', ['Asia', 'small tree'], far(2)).cells.map((c) => c[2]).join('|'), '亚洲|小型树木');
  assert.equal(T.share('印度洋沿岸，灌木', ['Coast of the Indian ocean', 'shrub'], far(2)).cells.map((c) => c[2]).join('|'), '印度洋沿岸|灌木');
  assert.equal(T.share('无法识别', ['Livestock', 'Vegetables', 'Fruit trees', 'Cereals'], far(4)), null, 'nothing is made up');
  // the words of a long sentence told by the widths of its lines
  assert.deepEqual([...T.pieces({ en: 'loose soil heavy clay', rects: [box('loose soil', .1, .1), box('heavy clay', .1, .12)] })], ['loose soil', 'heavy clay']);
  assert.equal(T.page({ ...page(), external: true }).tables, undefined, 'a page translated by a person is left as it is');
});

await test('settle: a bay\'s books stand, lean and lie on one another, none in another, each on the shelf, no two bays beside each other alike', async () => {
  const { settle } = await import(path.join(ROOT, 'web/shelfstand.js'));
  const hash = (s) => { let h = 2166136261; for (const c of s) h = Math.imul(h ^ c.charCodeAt(0), 16777619); return h >>> 0; };
  const rng = (a) => () => { a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
  const made = (seed, fill) => {
    const r = rng(seed), cols = [{ x0: 0, w: 446 }, { x0: 468, w: 744 }, { x0: 1234, w: 446 }];
    return Array.from({ length: 3 }, (_, k) => ({ cols, rows: Array.from({ length: 4 }, (_, ri) => {
      const items = [], labels = [];
      for (const { x0, w } of cols) {
        let x = x0 + 12, set = 0;
        for (let n = 0; ; n++) {
          const begins = !n || r() < .12, T = 5 + r() * 28, H = 190 + r() * 90, gap = n ? (begins ? 5 : .6) : 0;
          if (x + gap + T > x0 + w * fill) break;
          x += gap; if (begins) labels.push({ x, text: `${k}${ri}${++set}` });
          items.push({ x, m: { T, H, D: 160 }, type: 'book', e: { title: `${seed}|${k}|${ri}|${x.toFixed(2)}` }, names: begins ? labels[labels.length - 1] : null }); x += T;
        }
      }
      return { items, labels };
    }) }));
  };
  const corners = (it) => {
    const { T, H } = it.m, a = it.lean || 0, f = a > 0 ? T : 0;
    return [[0, 0], [T, 0], [T, H], [0, H]].map(([x, z]) => [it.x + f + (x - f) * Math.cos(a) + z * Math.sin(a), z * Math.cos(a) - (x - f) * Math.sin(a)]);
  };
  // (how far apart two boxes are, below nought if one is in the other)
  const apart = (A, B) => Math.max(...[[A, B], [B, A]].flatMap(([P, Q]) => P.map(([x1, z1], i) => {
    const [x2, z2] = P[(i + 1) % 4], L = Math.hypot(x2 - x1, z2 - z1), at = ([x, z]) => (x * (z2 - z1) - z * (x2 - x1)) / L;
    return Math.min(...Q.map(at)) - Math.max(...P.map(at));
  })));
  const seen = new Set(); let alike = 0, bays = 0;
  for (const [seed, fill] of [[1, .94], [2, .9], [3, .97], [4, .85], [5, .5]]) {
    const cs = made(seed, fill), again = made(seed, fill), ways = settle(cs, rng, hash);
    settle(again, rng, hash);
    cs.forEach((c, k) => c.rows.forEach((r, ri) => c.cols.forEach(({ x0, w }, col) => {
      const here = r.items.filter((it) => it.x >= x0 - 1 && it.x < x0 + w);
      here.forEach((it, i) => {
        const P = corners(it);
        assert.ok(P.every(([x, z]) => x > x0 + 5 && x < x0 + w - .5 && z > -1e-6), `book out of its bay: ${k}.${ri}.${col} ${JSON.stringify(P)}`);
        assert.ok(Math.abs(it.lean || 0) <= .3 + 1e-9);
        if (i) assert.ok(apart(corners(here[i - 1]), P) > -1e-6, `one book in another: ${k}.${ri}.${col}, ${apart(corners(here[i - 1]), P)}`);
        // (what leans has something to lean on)
        const to = it.lean > 0 ? here[i + 1] : it.lean < 0 ? here[i - 1] : null;
        if (it.lean) assert.ok((to ? apart(P, corners(to)) : x0 + w - Math.max(...P.map((p) => p[0]))) < 1.1, `leans on air: ${k}.${ri}.${col}`);
        if (it.names) assert.ok(Math.abs(it.names.x - it.x) < 1e-6, 'a name not with its book');
      });
      const way = ways[`${k}.${ri}.${col}`]; seen.add(way);
      if (fill < .8) return;                              // (not nearly full: all of them back on each other)
      bays++; if (col && way === ways[`${k}.${ri}.${col - 1}`]) alike++;
    })));
    assert.deepEqual(again.map((c) => c.rows.map((r) => r.items.map((it) => it.x))), cs.map((c) => c.rows.map((r) => r.items.map((it) => it.x))), 'not the same at every visit');
  }
  assert.ok(seen.size >= 6, `only ${[...seen]}`);
  assert.ok(alike < bays * .16, `${alike} of ${bays} as the bay beside`);
});

await test('BookNames.read: a file\'s name read as the book it is; a title that is one is left alone', () => {
  const ctx = {}; vm.runInNewContext(fs.readFileSync(path.join(ROOT, 'web/booknames.js'), 'utf8') + '\nthis.__B = BookNames;', ctx);
  const said = (t, f) => { const r = ctx.__B.read(t, f); return r && [r.name, r.note].join(' | '); };
  const all = [
    ['20159.点校本二十四史精装版.宋史.一四.卷一八七至一九八.志[元]脱脱等撰.中华书局2013', '宋史 第十四册 | 卷一八七至一九八，志，[元] 脱脱等撰，中华书局 2013'],
    ['01004.点校本二十四史精装版.史记.四.卷二三至卷三〇书[汉]司马迁撰.中华书局2013', '史记 第四册 | 卷二三至三〇，书，[汉] 司马迁撰，中华书局 2013'],
    ['04037.点校本二十四史精装版.三国志.三.卷二一至三〇.魏书.三[晋]陈寿撰[宋]裴松之注.中华书局2013', '三国志 第三册 | 卷二一至三〇，魏书三，[晋] 陈寿撰，[宋] 裴松之注，中华书局 2013'],
    ['17126.点校本二十四史精装版.新唐书.一〇.卷七三下至七四下.表[宋]欧阳修.宋祁撰.中华书局2013', '新唐书 第十册 | 卷七三下至七四下，表，[宋] 欧阳修、宋祁撰，中华书局 2013'],
    ['19145.点校本二十四史精装版.新五代史.三.卷五八至七四.考.世家.附录[宋]欧阳修撰.徐无党注.中华书局2013', '新五代史 第三册 | 卷五八至七四，考、世家、附录，[宋] 欧阳修撰，徐无党注，中华书局 2013'],
    ['00剑桥中国上古(先秦)史英文版：The.Cambridge.History.of.Ancient.China', '剑桥中国上古史（先秦） | 英文版'],
    ['11剑桥中国晚清史英文版.Vol.11：Late.Ch\'ing, 2.180', '剑桥中国晚清史 | 英文版，第 11 卷'],
    ['第3条至第5条pdf', '第3条至第5条 | '],
    ['Die Österreichisch-ungarische Monarchie in Wort und Bild — Band 07: Steiermark (1890)', '奥匈君主国图文志 第七卷：施泰尔马克 | Band 7: Steiermark (1890)'],
  ];
  for (const [t, want] of all) assert.equal(said(t), want);
  assert.equal(said('Die Österreichisch-ungarische Monarchie in Wort und Bild', 'band-21-6e0e2a-print'), '奥匈君主国图文志 第二十一卷：匈牙利五下 | Die Österreichisch-ungarische Monarchie in Wort und Bild, Band 21');
  assert.equal(said('À la recherche du temps perdu II (Marcel Proust)'), '追忆似水年华（第二卷） | À la recherche du temps perdu, tome II, Marcel Proust');
  for (const t of ['Der Zauberberg', 'The Skin Game (A Tragi-Comedy)', '专利审查指南', '2021年新专利法', 'Pig keeping in the tropics (PDF)', '', null]) assert.equal(said(t), null);
  assert.equal(ctx.__B.source('1907_Rudyard_Kipling_Actions_and_reactions_pg2381.epub'), '古登堡计划，第 2381 号');
  assert.equal(ctx.__B.source('Band_03.pdf'), 'Band_03.pdf');
});

await test('patient fetch: what is read is asked for again when nobody answers; an answer, a call off, a POST are not', async () => {
  const run = async (fails, what, how, err = () => new TypeError('Failed to fetch')) => {
    let n = 0;
    const ctx = { URL, TypeError, Promise, location: { href: 'http://127.0.0.1:8766/', origin: 'http://127.0.0.1:8766' }, setTimeout: (f) => setTimeout(f, 0) };
    ctx.window = { fetch: async () => { if (n++ < fails) throw err(); return { ok: true, n }; } };
    vm.runInNewContext(fs.readFileSync(path.join(ROOT, 'web/patient.js'), 'utf8'), ctx);
    try { return [(await ctx.window.fetch(what, how)).ok, n]; } catch (e) { return [e.name, n]; }
  };
  assert.deepEqual(await run(0, 'data/books.json'), [true, 1]);
  assert.deepEqual(await run(3, 'data/books.json', { cache: 'no-cache' }), [true, 4]);
  assert.deepEqual(await run(2, '/api/state', { method: 'PUT', body: '{}' }), [true, 3]);
  assert.deepEqual(await run(99, 'data/books.json'), ['TypeError', 6]);             // (not for ever)
  assert.deepEqual(await run(1, '/api/notes', { method: 'POST', body: '{}' }), ['TypeError', 1]);
  assert.deepEqual(await run(1, 'https://example.org/x'), ['TypeError', 1]);
  assert.deepEqual(await run(1, 'x', {}, () => Object.assign(new Error('off'), { name: 'AbortError' })), ['AbortError', 1]);
});

await test('word cards: a sentence taken apart into words, a word freed of its article, the day it is asked, a long sentence cut about its word', () => {
  const ctx = { document: { getElementById: () => null }, location: { search: '?face=1,1' }, S: { books: [] } };
  ctx.window = ctx;
  vm.runInNewContext(fs.readFileSync(path.join(ROOT, 'web/cards.js'), 'utf8'), ctx);
  const C = ctx.Cards, words = (t) => C.wordsOf(t).filter((x) => x.word).map((x) => x.t).join('|');
  for (const t of ['»Tag, du, nun steige nur aus«; und', "L'eau d’une source, aujourd'hui.", '', '…', 'Österreichisch-ungarische 1914']) assert.equal(C.wordsOf(t).map((x) => x.t).join(''), t);
  assert.equal(words('»Tag, du, nun steige nur aus«; und'), 'Tag|du|nun|steige|nur|aus|und');
  assert.equal(words('Österreichisch-ungarische 1914 naïve'), 'Österreichisch-ungarische|naïve');
  assert.deepEqual(["l'eau", 'd’une', "aujourd'hui", "qu'il", 'Wagen', "Hans'", "lui"].map(C.bare), ['eau', 'une', "aujourd'hui", 'il', 'Wagen', 'Hans', 'lui']);
  assert.deepEqual([['2026-12-24', '2026-12-24'], ['2026-12-20', '2026-12-24'], ['2027-01-01', '2026-12-31'], ['2027-01-02', '2026-12-31'], ['2027-01-08', '2027-01-01'], ['2027-05-01', '2027-01-01']].map(([a, b]) => C.when(a, b)),
    ['今天', '今天', '明天', '后天', '7 天后', '4 个月后']);
  const long = `${'Er ging nach Hause, und es war spät. '.repeat(8)}Dann aber, ganz plötzlich, vernahm er eine Stimme.`;
  assert.equal(C.excerpt('kurz und gut', 'gut'), 'kurz und gut');
  const cut = C.excerpt(long, 'vernahm');
  assert.ok(cut.startsWith('… ') && cut.indexOf('vernahm') > 0 && cut.indexOf('vernahm') < 120 && long.endsWith(cut.slice(2)), cut);
  assert.equal(C.excerpt(long, 'ging'), long);
});

await test('card box: where a card goes once it is asked, how many stand where, what the paper in its lid says; lines broken; the outline of a shadow', async () => {
  const B = await import(path.join(ROOT, 'web/cardbox.js')), { hull } = await import(path.join(ROOT, 'web/solidshadow.js'));
  assert.deepEqual([[1, true], [5, true], [6, true], [4, false]].map(([b, ok]) => B.nextBox(b, ok)), [2, 6, 6, 1]);
  const cards = [[1, '2026-12-20'], [1, '2026-12-30'], [3, '2026-12-27'], [6, '9999-12-31'], [9, '9999-12-31']].map(([box, due], i) => ({ id: i, box, due }));
  assert.deepEqual(B.stand(cards).map((l) => l.length), [2, 0, 1, 0, 0, 2]);
  assert.equal(B.nextDay(cards, '2026-12-24'), '2026-12-27'); assert.equal(B.nextDay(cards.slice(3), '2026-12-24'), null);
  assert.equal(B.wentText({ asked: 0, known: 0, left: 0, next: null, all: 0 })[0], '匣里还没有卡片');
  assert.deepEqual(B.wentText({ asked: 0, known: 0, left: 3, next: null, all: 9 }), ['今天该问 3 张', '']);
  assert.deepEqual(B.wentText({ asked: 3, known: 2, left: 0, next: '2026-12-27', all: 9 }), ['今天问了 3 张，记得 2 张', '下一次 12 月 27 日']);
  assert.deepEqual(B.wentText({ asked: 1, known: 1, left: 0, next: null, all: 1 })[1], '都记熟了');
  const by = (t) => t.length;
  assert.deepEqual(B.breakLines('Ein einfacher junger Mensch reiste im Hochsommer von Hamburg', 20, by, 3), ['Ein einfacher junger', 'Mensch reiste im', 'Hochsommer von …']);
  assert.deepEqual(B.breakLines('一个单纯的青年人，在盛夏时节出发。', 8, by, 9), ['一个单纯的青年人，', '在盛夏时节出发。']);   // (no line begun with a comma)
  assert.deepEqual(B.breakLines('', 8, by, 3), ['']);
  assert.deepEqual(hull([[0, 0], [2, 0], [2, 2], [0, 2], [1, 1], [1, 0]]), [[0, 0], [2, 0], [2, 2], [0, 2]]);
});

await test('phonograph: the language of a page and of a sentence in it, and what of a page is read aloud', () => {
  const ctx = {}; ctx.window = ctx;
  new Function('window', 'document', fs.readFileSync(path.join(ROOT, 'web/phonograph.js'), 'utf8'))(ctx, undefined);
  const P = ctx.Phonograph;
  const of = { de: 'Ein einfacher junger Mensch reiste im Hochsommer von Hamburg nach Davos-Platz.', fr: 'Longtemps, je me suis couché de bonne heure.',
    en: 'It was the best of times, it was the worst of times.', it: 'Nel mezzo del cammin di nostra vita mi ritrovai per una selva oscura, che la diritta via era smarrita.',
    es: 'En un lugar de la Mancha, de cuyo nombre no quiero acordarme, no ha mucho tiempo que vivía un hidalgo.', zh: '车在一个小站停了下来，那是达沃斯村（Davos）。',
    ja: '国境の長いトンネルを抜けると雪国であった。', ru: 'Все счастливые семьи похожи друг на друга.' };
  for (const [k, t] of Object.entries(of)) assert.equal(P.langOf(t), k, t);
  assert.equal(P.langOf('1914 – 1918'), null);
  assert.equal(P.langOf('Nein.', 'de'), 'de');                                                   // (too short to tell: the page's)
  assert.equal(P.langOf('Die Zeit ist um.', 'en'), 'de');
  assert.equal(P.langOf('Die Zeit', 'en'), 'en');                                                 // (not plain enough to change the voice for)
  assert.equal(P.langOf('Il ne faut pas que vous partiez sans nous, dit-elle, et je le sais.', 'en'), 'fr');
  const list = P.listOf([[{ id: 'a', en: 'Eins.', zh: '一。' }, { id: 'b', en: '* * *', zh: '' }, { id: 'c', en: 'Zwei.' }], [{ id: 'd', en: '—' }], [{ id: 'e', en: 'Drei.', zh: '三。' }]], (id) => `7:${id}`);
  assert.deepEqual(list.map((q) => [q.f, q.zh]), [['7:a', '一。'], ['7:c', ''], ['7:e', '三。']]);
  assert.ok(list[0].rest < list[1].rest && list[1].rest === list[2].rest);                       // (a longer quiet after a paragraph)
});

await test('postcard: the date as written, a file\'s name, lines broken and what may not be parted, the size chosen, what is written when both are too long', () => {
  const ctx = {}; ctx.window = ctx;
  new Function('window', fs.readFileSync(path.join(ROOT, 'web/postcard.js'), 'utf8'))(ctx);
  const P = ctx.Postcard, t = (name, f) => { try { f(); } catch (x) { x.message = `${name}: ${x.message}`; throw x; } };
  const measure = (t, font) => { const px = +/(\d+)px/.exec(font)[1]; return [...t].reduce((w, c) => w + (/[\u2e80-\u9fff\uff00-\uff60]/.test(c) ? px : px * .45), 0); };
  const lines = (t, w) => P.breakLines(t, w, (s) => measure(s, '10px x'));
  const date = new Date(2026, 11, 24);

  t('date as written', () => {
    assert.equal(P.dateLabel(new Date(1869, 9, 1)), '1. X. 1869');
    assert.equal(P.dateLabel(date), '24. XII. 2026');
    assert.equal(P.dateLabel(new Date(2027, 3, 4)), '4. IV. 2027');
  });
  t('file name without what cannot be in one', () => {
    assert.equal(P.cleanName('a/b\\c:d*e?f"g<h>i|j'), 'a b c d e f g h i j');
    assert.equal(P.cleanName('  ..魔山. \n'), '魔山');
    assert.equal(P.cleanName('///'), '通信卡');
    assert.equal([...P.cleanName('长'.repeat(200))].length, 80);
    assert.equal(P.fileName('À la recherche: I', 12), 'À la recherche I-第12页.png');
  });
  t('lines no wider than asked, nothing lost', () => {
    const de = 'Hans Castorp vernahm es, und er hörte „die Stimme“ des Onkels: Donaudampfschifffahrtsgesellschaftskapitänsmützenhalterung.';
    for (const w of [60, 100, 200]) {
      const got = lines(de, w);
      assert.ok(got.every((l) => measure(l, '10px x') <= w), `${w}: ${got}`);
      assert.equal(got.join('').replace(/[\s-]/g, ''), de.replace(/[\s-]/g, ''));
    }
  });
  t('no line starts with a closing mark or ends with an opening one', () => {
    const zh = '他说：“我们走吧。”然后，他就走了（没有回头），《魔山》里写着这一句；还有……别的。';
    for (let w = 30; w <= 150; w += 5) for (const l of lines(zh, w)) {
      assert.ok(!/^[，。！？；：、”’）》…]/.test(l), `${w}: starts ${l}`);
      assert.ok(!/[“‘（《]$/.test(l), `${w}: ends ${l}`);
    }
    assert.equal(lines(zh, 500).join(''), zh);
  });
  t('German quotes and French spaced marks stay with their words', () => {
    assert.deepEqual(P.atoms('„Ja“, sagte er').map((a) => a.t), ['„Ja“,', 'sagte', 'er']);
    assert.deepEqual(P.atoms('Il dit : « Oui ! » puis').map((a) => a.t), ['Il', 'dit\u00a0:', '« Oui\u00a0!\u00a0»', 'puis']);
  });
  t('a short sentence large, a longer one smaller, too long for both: one', () => {
    const box = { w: 1272, h: 690 };
    const short = P.fit(['Es ist gut.', '很好。'], box, measure), long = P.fit(['ein langes Wort und '.repeat(20), '很长的句子'.repeat(20)], box, measure);
    assert.equal(short.size, 76);
    assert.ok(long.size < 76 && long.size >= 36, `${long.size}`);
    assert.ok(long.h <= box.h);
    assert.equal(P.fit(['wort '.repeat(1000)], box, measure), null);
  });
  t('layout: which is written', () => {
    const d = (en, zh) => ({ en, zh, name: '魔山', page: 7, date });
    assert.equal(P.layout(d('Es ist gut.', '很好。'), '', measure).mode, 'both');
    const big = P.layout(d('ein langes Wort und '.repeat(50), '很长的句子很长的句子'.repeat(25)), '', measure);
    assert.deepEqual([big.fits.both, big.mode, big.cut], [false, 'en', false]);
    assert.equal(P.layout(d('ein langes Wort und '.repeat(50), '很长的句子很长的句子'.repeat(25)), 'zh', measure).mode, 'zh');
    const huge = P.layout(d('ein langes Wort und '.repeat(400), ''), '', measure);
    assert.ok(huge.cut && huge.texts.some((t) => t.t.endsWith('……')));
    assert.equal(P.layout(d('Es ist gut.', ''), 'both', measure).mode, 'en');
    const last = P.layout(d('a', 'b'), '', measure).texts;
    assert.equal(last[0].t, '24. XII. 2026');
    assert.equal(last.at(-1).t, '——《魔山》第 7 页');
    assert.ok(P.layout({ ...d('a', 'b'), name: '很长的书名'.repeat(20) }, '', measure).texts.at(-1).t.includes('…》第 7 页'));
  });
});
await test('sandglasses: what has run and what is up, the quarters, let run down, how the sand lies, the frame clear of the desk', async () => {
  const H = await import(path.join(ROOT, 'web/hourglass.js')), at = 1e12, near = (a, b, e, m) => assert.ok(Math.abs(a - b) <= e, `${m}: ${a}, not ${b}`);
  assert.equal(H.ran({ at: 0, cut: 0 }, at), Infinity);
  assert.equal(H.ran({ at, cut: 0 }, at + 90e3), 90);
  assert.equal(H.ran({ at, cut: 0 }, at - 500), 0);                 // (still in the hand)
  assert.equal(H.ran({ at, cut: 0 }, at + 3600e3), Infinity);
  const cut = { at, cut: at + 600e3 };                              // (let run down: from where it was, to nothing)
  assert.equal(H.ran(cut, at + 600e3), 600); assert.ok(H.ran(cut, at + 601e3) > 600); assert.equal(H.ran(cut, at + 602e3), Infinity);
  assert.deepEqual([0, 1, 2, 3].map((i) => H.above(i, 900)), [0, .5, 1 - 1 / 3, .75]);
  assert.equal(H.nextMark({ at, cut: 0 }, at + 1), at + 900e3); assert.equal(H.nextMark({ at, cut: 0 }, at + 900e3), at + 1800e3);
  assert.equal(H.nextMark({ at, cut: 0 }, at + 3600e3), null); assert.equal(H.nextMark(cut, at + 600500), null);
  assert.deepEqual([1, 2, 4].map((q) => H.markText({ at }, at + q * 900e3)), ['一刻钟到了', '半小时到了', '一小时到了，沙漏完了']);
  assert.equal(H.tellText({ at, cut: 0 }, at + 12 * 60e3), '坐了 12 分钟，再过 3 分钟到一刻钟');
  assert.equal(H.tellText({ at, cut: 0 }, at + 44 * 60e3 + 30e3), '坐了 44 分钟，再过 1 分钟到三刻钟');
  // the bulb: narrow at the neck, widest past its middle, no waves in it
  near(H.wide(0), 1.5, .01, 'the neck'); assert.ok(H.wide(40) > 17.5 && H.wide(40) < 18.2);
  for (let h = 0; h < 39; h += .5) assert.ok(H.wide(h + .5) >= H.wide(h) - .02, `narrower at ${h}`);
  // more sand stands higher; as much lies under the face as there is, upright, upside down, on its side
  const up = H.heights([0, 0, 1], .52), flat = H.heights([0, 1, 0], 0);
  let was = -1e9; for (let s = .01; s <= 1; s += .03) { const d = H.levelOf(up, s); assert.ok(d >= was, 'fallen'); was = d; }
  near(H.levelOf(flat, .5), 0, .6, 'half full on its side: level with its axis');
  assert.ok(H.levelOf(up, 0) < -1e3); near(H.levelOf(up, .0039), H.levelOf(up, .0041), .3, 'the last grains');
  near(H.levelOf(H.heights([0, 0, -1], 0, true), .6), H.levelOf(H.heights([0, 0, -1], 0), .6), 1, 'few points or all');
  // the frame, carried over: never through the desk (its half height 76, half depth 27)
  for (let p = 0; p <= 1; p += .01) { const { up: u, turn } = H.carried(p); assert.ok(76 + u - 76 * Math.abs(Math.cos(turn)) - 27 * Math.abs(Math.sin(turn)) > -.05, `into the desk at ${p.toFixed(2)}`); }
  near(H.carried(1).turn, Math.PI, 1e-9, 'half round');
});
await test('reading diary: weeks over a month and a year, lines of a day, the month, days running, what its tip says', async () => {
  const D = await import(path.join(ROOT, 'web/diary.js')), t = (name, f) => { try { f(); } catch (x) { x.message = `${name}: ${x.message}`; throw x; } };
  const e = (s, p, from) => ({ s, p, from, to: from });
  const say = (id, x) => ({ name: id, range: D.pageRange(x.p.length ? Math.min(...x.p) : null, x.p.length ? Math.max(...x.p) : null), page: x.p.at(-1) });
  t('weeks across a month and a year', () => {
    assert.equal(D.weekStart('2026-12-24'), '2026-12-21');
    assert.equal(D.weekStart('2026-12-21'), '2026-12-21');
    assert.equal(D.weekStart('2027-01-03'), '2026-12-28');
    assert.equal(D.weekStart('2026-11-01'), '2026-10-26');
    assert.equal(D.addDays('2026-12-31', 1), '2027-01-01');
    assert.equal(D.addDays('2028-02-28', 1), '2028-02-29');
    assert.equal(D.addDays('2026-03-29', 1), '2026-03-30');      // (summer time: no day lost)
    assert.equal(D.weekNo('2026-12-28'), 53);
    assert.equal(D.weekNo('2027-01-04'), 1);
    const rows = D.weekRows({}, '2026-12-28', say);
    assert.deepEqual(rows.map((r) => `${r.month}/${r.day}`), ['12/28', '12/29', '12/30', '12/31', '1/1', '1/2', '1/3']);
    assert.ok(rows.every((r) => !r.lines.length));
  });
  t('today: before four it is still yesterday', () => {
    assert.equal(D.today(new Date(2026, 11, 24, 3, 59)), '2026-12-23');
    assert.equal(D.today(new Date(2026, 11, 24, 4, 1)), '2026-12-24');
  });
  t('lengths and pages', () => {
    assert.equal(D.duration(2520), '42 分');
    assert.equal(D.duration(3 * 3600 + 12 * 60), '3 小时 12 分');
    assert.equal(D.duration(12 * 3600 + 10), '12 小时');
    assert.equal(D.duration(3599), '1 小时');
    assert.equal(D.pageRange(31, 38), '第 31—38 页');
    assert.equal(D.pageRange(31, 31), '第 31 页');
    assert.equal(D.pageRange(null, null), '');
  });
  t('a day: its books in order, more than three', () => {
    const books = { c: e(600, [1], '21:00'), a: e(120, [5, 6], '08:00'), b: e(300, [2], '12:00'), d: e(90, [], '22:00'), x: e(10, [9], '07:00') };
    const lines = D.dayLines(books, say);
    assert.deepEqual(lines.map((l) => l.id || l.more), ['a', 'b', '另有两本']);
    assert.equal(lines[0].range, '第 5—6 页');
    assert.equal(lines[0].time, '2 分');
    delete books.d;
    assert.deepEqual(D.dayLines(books, say).map((l) => l.id), ['a', 'b', 'c']);
    assert.deepEqual(D.dayLines(undefined, say), []);
  });
  const days = { '2026-11-29': { a: e(3600, [1], '10:00') }, '2026-11-30': { a: e(1800, [2], '10:00') }, '2026-12-01': { a: e(900, [3], '10:00') },
    '2026-12-21': { a: e(1200, [4], '10:00') }, '2026-12-22': { a: e(2400, [5], '10:00') }, '2026-12-23': { a: e(600, [6], '10:00'), b: e(600, [1], '11:00') }, '2026-12-10': { a: e(5, [1], '09:00') } };
  t('the month: lines against the longest day', () => {
    const m = D.monthDays(days, '2026-12');
    assert.equal(m.lead, 1);                                  // (December 2026 begins on a Tuesday)
    assert.equal(m.days.length, 31);
    assert.equal(m.days[21].frac, 1);
    assert.equal(m.days[20].frac, .5);
    assert.equal(m.days[9].frac, 0);                          // (five seconds: not read)
    assert.equal(D.monthDays({}, '2026-02').days.length, 28);
    assert.ok(D.monthDays({}, '2026-02').days.every((x) => x.frac === 0));
  });
  t('days running, today not yet read', () => {
    assert.equal(D.streak(days, '2026-12-23'), 3);
    assert.equal(D.streak(days, '2026-12-24'), 3);
    assert.equal(D.streak(days, '2026-12-25'), 0);
    assert.equal(D.streak(days, '2026-12-01'), 3);            // (across the months)
    assert.equal(D.streak({}, '2026-12-24'), 0);
  });
  t('the three lines', () => {
    assert.deepEqual(D.summary(days, '2026-12-21', '2026-12-24'), ['本周 3 天，共 1 小时 20 分', '本月 4 天，共 1 小时 35 分', '连着读了 3 天']);
    assert.deepEqual(D.summary(days, '2026-12-14', '2026-12-24'), ['这一周 0 天', '本月 4 天，共 1 小时 35 分', '周日没有读']);
    assert.deepEqual(D.summary(days, '2026-11-23', '2026-12-24'), ['这一周 1 天，共 1 小时', '11 月 2 天，共 1 小时 30 分', '到周日连着读了 1 天']);
    assert.deepEqual(D.summary({}, '2026-12-28', '2027-01-01'), ['本周 0 天', '本月 0 天', '还没有连着读']);
    assert.equal(D.monthOf('2026-12-28', '2027-01-01'), '2027-01');
  });
  t('the tip', () => {
    assert.equal(D.tipText(days, '2026-12-22'), '阅读日记 · 今天读了 40 分钟');
    assert.equal(D.tipText(days, '2026-12-24'), '阅读日记 · 今天还没读');
  });
  t('turning: not to the future, not before the first entry', () => {
    assert.equal(D.canTurn(days, '2026-12-21', '2026-12-24', 1), false);
    assert.equal(D.canTurn(days, '2026-12-14', '2026-12-24', 1), true);
    assert.equal(D.canTurn(days, '2026-11-30', '2026-12-24', -1), true);
    assert.equal(D.canTurn(days, '2026-11-23', '2026-12-24', -1), false);
    assert.equal(D.canTurn({}, '2026-12-21', '2026-12-24', -1), false);
    assert.equal(D.roman(2026), 'MMXXVI');
  });
});

// 29. The gramophone: what its record's label says
await test('gramophone: the title on the label', async () => {
  const { labelLines } = await import(path.join(ROOT, 'web/gramophone.js'));
  assert.deepEqual(labelLines('Der Zauberberg'), ['Der Zauberberg']);
  assert.deepEqual(labelLines('Die Welt von Gestern: Erinnerungen eines Europäers'), ['Die Welt von', 'Gestern']);
  assert.deepEqual(labelLines('Seymour: An Introduction (1959)'), ['Seymour']);
  assert.deepEqual(labelLines('文明的进程（修订本）'), ['文明的进程']);
  assert.deepEqual(labelLines('追忆逝水年华在少女们身旁的时候'), ['追忆逝水年华在少女', '们身旁的时候']);
  assert.deepEqual(labelLines(''), ['']);
  const long = labelLines('A History of the Habsburg Empire in Its Last Hundred and Fifty Years and After');
  assert.equal(long.length, 3); assert.ok(long.every((l) => l.length <= 15) && long[2].endsWith('…'), JSON.stringify(long));
});

// 30. The commonplace book: its order, its lines, what stands on which page, the index
await test('commonplace book: the notes in their order, broken into lines and pages, the index by subject and by book', async () => {
  const { order, ranges, wrap, dated, tipText, entryLines, layout, spreadOf, hitPage, LINES, MEASURE, UNSORTED } = await import(path.join(ROOT, 'web/commonplace.js'));
  const { notes } = await import('./notes_sample.mjs'), t = (name, f) => { try { f(); } catch (x) { x.message = `${name}: ${x.message}`; throw x; } };
  const CJK = /[⺀-鿿豈-﫿＀-｠　-〿]/;
  const width = (s) => [...s].reduce((a, c) => a + (CJK.test(c) ? 4.1 : 2.1), 0);     // (a made-up ruler)
  const meta = (x) => ({ name: x.book.split('-')[0], page: x.page });
  const note = (i, over = {}) => ({ id: `n${i}`, book: 'a-1', page: i + 1, anchors: [{ page: i + 1, sid: `s${i}`, en: 'Lorem ipsum dolor sit amet', zh: '一二三四五' }], text: '', tags: [], created: `2026-01-${String(i % 28 + 1).padStart(2, '0')}T10:00:00`, ...over });

  t('the order of an index: letters, then pinyin, the unsorted last', () => {
    assert.deepEqual(['时间', UNSORTED, 'mémoire', '爱', 'Zeit', 'amour', '死亡'].sort(order), ['amour', 'mémoire', 'Zeit', '爱', '时间', '死亡', UNSORTED].sort(order));
    assert.deepEqual(['时间', UNSORTED, 'Zeit', '爱', 'amour', '死亡'].sort(order), ['amour', 'Zeit', '爱', '时间', '死亡', UNSORTED]);
  });
  t('page numbers drawn together', () => {
    assert.deepEqual(ranges([5, 3, 4, 9, 9, 11, 12]).map((r) => r.text), ['3–5', '9', '11', '12']);
    assert.deepEqual(ranges([]), []);
  });
  t('a date as written', () => { assert.equal(dated('2026-12-24T20:12:00'), '24. XII. 2026'); assert.equal(dated(''), ''); });
  t('lines: none too wide, words kept whole, no stop at a line\'s head', () => {
    const en = 'the quick brown fox jumps over the lazy dog and then some more of it '.repeat(5);
    const L = wrap(en, 60, width);
    assert.ok(L.length > 3 && L.every((l) => width(l) <= 60));
    assert.equal(L.join(' '), en.trim());
    const zh = wrap('我们看见的从来只是时间的背面，而时间的正面，我们是看不见的。'.repeat(4), 33, width);
    assert.ok(zh.every((l) => width(l) <= 33 && !/^[，。]/.test(l)), JSON.stringify(zh));
    assert.equal(zh.join(''), '我们看见的从来只是时间的背面，而时间的正面，我们是看不见的。'.repeat(4));
    assert.ok(wrap('Donaudampfschifffahrtsgesellschaftskapitän', 20, width).every((l) => width(l) <= 20));
    assert.deepEqual(wrap('', 20, width), []);
  });
  t('an entry: original, translation, one\'s own words, whence', () => {
    const L = entryLines(note(0, { text: '记下' }), { name: '魔山', page: 7 }, width);
    assert.deepEqual(L.map((l) => l.kind), ['en', 'zh', 'note', 'foot']);
    assert.equal(L.at(-1).t, '《魔山》第 7 页 · 1. I. 2026');
    const zh = entryLines(note(0, { anchors: [{ en: '学而时习之', zh: '学而时习之' }] }), { name: '论语', page: 1 }, width);
    assert.deepEqual(zh.map((l) => l.kind), ['own', 'foot']);
  });
  t('no notes: one empty opening', () => {
    const b = layout([], meta, width);
    assert.deepEqual([b.pages.map((p) => p.kind), b.home], [['empty', 'blank'], 0]);
  });
  t('sixty notes laid out: in order of date, every line once, no page too full', () => {
    const b = layout(notes, meta, width), body = b.pages.filter((p) => p.kind === 'body');
    assert.equal(b.pages.length % 2, 0); assert.equal(b.front % 2, 0);
    assert.ok(body.every((p, i) => p.no === i + 1 && p.rows.length && p.rows.every((r) => r.k >= 0 && r.k < LINES)));
    for (const p of body) assert.equal(new Set(p.rows.map((r) => r.k)).size, p.rows.length, 'two lines on one rule');
    const rows = body.flatMap((p) => p.rows);
    assert.ok(rows.every((r, i) => !i || r.n >= rows[i - 1].n), 'dates out of order');
    const sorted = [...notes].sort((a, c) => a.created.localeCompare(c.created));
    sorted.forEach((x, i) => assert.equal(rows.filter((r) => r.n === i).length, entryLines(x, meta(x), width).length, `note ${i}`));
    // (where it is from never alone at a page's head)
    assert.ok(body.every((p) => !(p.rows[0].kind === 'foot' && p.rows[0].k === 0)));
    assert.ok(body.some((p, i) => i && p.spans[0].n === body[i - 1].spans.at(-1).n), 'none runs over a page');
    assert.equal(b.home, spreadOf(b, b.starts.at(-1)));
  });
  t('the index: every subject and book, its pages right, clickable', () => {
    const b = layout(notes, meta, width), body = b.pages.filter((p) => p.kind === 'body');
    const rows = (title) => b.pages.filter((p) => p.kind === 'index' && p.title === title).flatMap((p) => p.rows);
    const topics = rows('题目').filter((r) => r.name);
    assert.equal(topics.length, new Set(notes.flatMap((x) => x.tags)).size + 1);
    assert.equal(topics.at(-1).name, UNSORTED);
    assert.equal(rows('书目').filter((r) => r.name).length, new Set(notes.map((x) => x.book)).size);
    const sorted = [...notes].sort((a, c) => a.created.localeCompare(c.created));
    const tag = topics[0].name, want = new Set(body.filter((p) => p.spans.some((s) => sorted[s.n].tags.includes(tag))).map((p) => p.no));
    const got = new Set();
    let on = false;
    for (const r of rows('题目')) {
      if (r.name) on = r.name === tag;
      if (on) for (const x of r.nums) { const [a, z] = x.text.split('–').map(Number); for (let q = a; q <= (z || a); q++) got.add(q); }
    }
    assert.deepEqual([...got], [...want]);
    const page = b.pages[0], r = page.rows[0], x = r.nums[0];
    assert.deepEqual(hitPage(page, 0, 34 + x.x + .5, 22 + r.k * 7 - 2), { to: x.page });
    assert.ok(r.nums.every((q) => q.x + q.w <= MEASURE + 4));
  });
  t('a click on an entry', () => {
    const b = layout([note(0)], meta, width), p = b.pages.find((q) => q.kind === 'body');
    const h = hitPage(p, 0, 60, 22 - 2);
    assert.equal(h.entry.sid, 's0'); assert.equal(h.entry.book, 'a-1');
    assert.equal(hitPage(p, 0, 60, 190), null);
  });
  t('the tip', () => assert.equal(tipText([note(0, { tags: ['a', 'b'] }), note(1, { tags: ['a'] })]), '摘抄本 · 2 条，2 个题目'));
});

// 31. The wax seal: its dates, where it goes on a page, when the last page speaks, what a second press does
await test('seal: the date in words, its place on the page clear of the print, the last page and the second press', () => {
  const ctx = { window: {} };
  vm.runInNewContext(fs.readFileSync(path.join(ROOT, 'web/seal.js'), 'utf8'), ctx);
  const P = ctx.window.Sealed, plain = (v) => JSON.parse(JSON.stringify(v));
  {                                                       // dates
    assert.equal(P.dateLabel('2026-12-24T11:18'), '24. XII. 2026');
    assert.equal(P.dateSaid('2027-01-05T00:00'), '2027 年 1 月 5 日');
    assert.deepEqual(plain(P.words('2026-12-24', true)), ['读毕', '24. XII. 2026']);
    assert.deepEqual(plain(P.words('2026-12-24', false)), ['Ausgelesen,', '24. XII. 2026']);
    assert.equal(P.isChinese('红楼梦 第一回'), true);
    assert.equal(P.isChinese('Der Zauberberg'), false);
  }
  const W = 400, H = 600, size = 100;
  const rects = (list) => (x0, y0, x1, y1) => list.reduce((a, [l, t, r, b]) => a + Math.max(0, Math.min(r, x1) - Math.max(l, x0)) * Math.max(0, Math.min(b, y1) - Math.max(t, y0)), 0) / ((x1 - x0) * (y1 - y0));
  {                                                       // blank page: the outer lower corner, either side
    const r = P.findSpot({ W, H, size, tw: 55, side: 1, inked: () => 0 }), v = P.findSpot({ W, H, size, tw: 55, side: 0, inked: () => 0 });
    assert.ok(r.blank && r.x > W - 70 && r.y > H - 70);
    assert.ok(v.blank && v.x < 70 && v.y > H - 70);
  }
  {                                                       // text above, the foot clear: below the text, on it nowhere
    const ink = rects([[30, 30, 370, 460]]), s = P.findSpot({ W, H, size, tw: 55, side: 1, inked: ink });
    assert.ok(s.blank && s.y - size / 2 >= 459);
  }
  {                                                       // corner taken: another blank place
    const ink = rects([[30, 30, 370, 350], [220, 450, 400, 600]]), s = P.findSpot({ W, H, size, side: 1, inked: ink });
    assert.ok(s.blank && ink(s.x - 50, s.y - 50, s.x + 50, s.y + 50) <= .004);
  }
  {                                                       // no room: low on the foot, over the least
    const full = P.findSpot({ W, H, size, side: 1, inked: () => .2 });
    assert.equal(full.blank, false);
    assert.ok(full.x > W - 70 && full.y > H - size / 2 && full.y + size * .47 <= H + .01);
    const half = P.findSpot({ W, H, size, side: 1, inked: rects([[200, 0, 400, 600], [0, 0, 200, 520]]) });
    assert.ok(!half.blank && half.x < 200);
  }
  {                                                       // words stay on the page
    for (const x of [60, 340]) {
      const w = P.placeWords({ W, H, x, y: 540, size, tw: 90, th: 18 }), left = w.end ? w.x - 90 : w.x;
      assert.ok(left >= 0 && left + 90 <= W && w.y > 0 && w.y < H);
      assert.equal(w.end, x > W / 2);
  }
  }
  {                                                       // the last page speaks once, after 4 s seen
    const st = { book: null, since: null, said: false }, at = (o, t) => P.remind(st, { book: 'a', last: true, sealed: false, seen: true, ...o }, t);
    assert.equal(at({}, 0), false); assert.equal(at({}, 3900), false); assert.equal(at({}, 4100), true); assert.equal(at({}, 9000), false);
    assert.equal(at({ last: false }, 9500), false); assert.equal(at({}, 20000), false);       // (once an opening)
    assert.equal(at({ book: 'b' }, 30000), false); assert.equal(at({ book: 'b' }, 35000), true);
    const s2 = { book: null, since: null, said: false };
    assert.equal(P.remind(s2, { book: 'c', last: true, sealed: true, seen: true }, 0), false);
    assert.equal(P.remind(s2, { book: 'c', last: true, sealed: true, seen: true }, 9000), false);
  }
  {                                                       // two presses
    const st = { book: null, at: 0 };
    assert.equal(P.again(st, 'a', 1000), 'say');
    assert.equal(P.again(st, 'a', 1000 + P.ARM - 1), 'lift');
    assert.equal(P.again(st, 'a', 20000), 'say');
    assert.equal(P.again(st, 'a', 20000 + P.ARM + 1), 'say');
    assert.equal(P.again(st, 'b', 20000 + P.ARM + 2), 'say');
  }
});

// 32. The globe: any place of it brought before the eye, and back from a point of it to the place
await test('globe: a place brought to face the reader, and found again from its point', async () => {
  const { pose, pointOf, placeAt } = await import(path.join(ROOT, 'web/globe.js'));
  const down = 38, eye = [0, Math.sin(down * Math.PI / 180), Math.cos(down * Math.PI / 180)], dot = (p) => p[0] * eye[0] + p[1] * eye[1] + p[2] * eye[2];
  for (const [lat, lon] of [[48.2, 16.4], [46.8, 9.8], [30, 31.2], [0, -60], [-33.9, 151.2], [39.9, 116.4], [60, 30], [-10, -179]]) {
    const q = pose(lat, lon, down), p = pointOf(lat, lon, q);
    assert.ok(Math.abs(Math.hypot(...p) - 1) < 1e-9);
    assert.ok(dot(p) > .7, `${lat}, ${lon}: ${dot(p)}`);
    const b = placeAt(p.map((v) => v * 3), q);
    assert.ok(Math.abs(b.lat - lat) < 1e-6 && Math.abs(((b.lon - lon + 540) % 360) - 180) < 1e-6, `${lat}, ${lon} -> ${b.lat}, ${b.lon}`);
    assert.ok(q.lean >= 20 && q.lean <= 180);
  }
});

// 33. The places a book speaks of, one after the other as it does
await test('atlas: the mentions of places in the order of the text, and the words about them', async () => {
  const { stations, first, next, whereabouts, about } = await import(path.join(ROOT, 'web/atlas.js'));
  const places = [{ name: 'A', at: [[3, 'c02.p003.s01', 'A'], [7, 'c02.p009.s04', 'A'], [7, 'c02.p009.s05', 'A']] }, { name: 'B', at: [[7, 'c02.p009.s03', 'B'], [7, 'c02.p010.s01', 'B'], [12, 'c02.p100.s01', 'B']] }];
  const l = stations(places);
  assert.deepEqual(l.map((s) => [places[s.i].name, s.page, s.sid]), [['A', 3, 'c02.p003.s01'], ['B', 7, 'c02.p009.s03'], ['A', 7, 'c02.p009.s04'], ['B', 7, 'c02.p010.s01'], ['B', 12, 'c02.p100.s01']]);
  assert.deepEqual([first(l, [1]), first(l, [7]), first(l, [8, 9]), first(l, [90, 91])], [0, 1, 4, 4]);
  assert.deepEqual([next(l, 0, 0), next(l, 0, 2), next(l, 1, 4)], [2, 0, 1]);
  assert.equal(whereabouts(-33.85, 151.2), '南纬 33°51′ · 东经 151°12′');
  const long = 'wort '.repeat(80) + 'Davos ' + 'wort '.repeat(80), [a, b, c] = about(long, 'Davos');
  assert.ok(b === 'Davos' && (a + b + c).length < 180 && a.startsWith('… ') && c.endsWith(' …'));
  assert.deepEqual(about('In Davos war es kalt.', 'Davos'), ['In ', 'Davos', ' war es kalt.']);
});

console.log(`ALL ${passed} JS unit tests passed.`);
