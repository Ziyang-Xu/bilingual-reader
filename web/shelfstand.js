// How the books of a bay stand in the room it has over. That room was all left at its right-hand end, and there one book
// leant into it, in every bay of every case and at much the same angle: a wall set out by a machine. So part of it is let
// in between the books, a hair more here and less there, as they were put back; and the rest is taken up as on any
// shelf in use, each bay in its own way (the same way at every visit; not that of the bay beside it or above): one to a
// few books leaning on the upright; or back on those that stand; or, where a set ends within the bay, its last ones on
// the next set or the first of the next on it; or two of these, each with less of the room; or none, and all upright.
//   Books that lean together lie face to face at one angle, on their lower corners, their boards touching (each
// takes T / cos a of the shelf), the end one's head on what it leans on: at its top corner there, or, taller than its
// neighbour, over the neighbour's own. it.lean: that angle (rad, + to the right, about the lower corner on
// that side). What lies flat or in stacks stays as it is, and the books before it.
const LEANMAX = .3, HAIR = .8, AIRY = 2.3, SET = 3;        // (rad; mm: let in between two, at most; and when none lean; a gap wider parts two sets)
const colIn = (cols, x) => { for (let i = cols.length - 1; i > 0; i--) if (x >= cols[i].x0 - 1) return i; return 0; };
// (books ms leaning at angle a, the last of them against something Hn high: how far from it that one's foot stands)
function reach(ms, Hn, a) {
  let on = 0, back = 0;
  for (let i = ms.length - 1; i >= 0; i--) { on = Math.max(on, Math.min(ms[i].H * Math.sin(a), Hn * Math.tan(a)) - back); back += ms[i].T / Math.cos(a); }
  return on;
}
// (the angle at which they take `room` mm of the shelf)
function leanIn(ms, Hn, room) {
  const takes = (a) => reach(ms, Hn, a) + ms.reduce((t, m, i) => t + (i ? m.T / Math.cos(a) : m.T * Math.cos(a)), 0);
  if (takes(LEANMAX) <= room) return LEANMAX;
  let lo = 0, hi = LEANMAX;
  for (let i = 0; i < 24; i++) { const a = (lo + hi) / 2; if (takes(a) < room) lo = a; else hi = a; }
  return lo;
}
// cases as shelf.js plans them ({ rows: [{ items: [{ x, m: { T, H }, type, flat, e }], labels }], cols: [{ x0, w }] }): each
// book's x and lean set anew, the names on the shelf's edge moved with the books they name; gives the bays' ways
export function settle(cases, rng, hash) {
  const ways = [];
  cases.forEach((c, k) => c.rows.forEach((r, ri) => {
    const was = new Map(r.items.map((it) => [it, it.x]));
    for (const [col, { x0, w }] of c.cols.entries()) {
      const here = r.items.filter((it) => colIn(c.cols, was.get(it)) === col);
      let from = here.length;
      while (from > 0 && here[from - 1].type === 'book' && !here[from - 1].flat) from--;
      const run = here.slice(from), n = run.length;
      if (!n) continue;
      const rnd = rng(hash(`stood|${run[0].e.title}|${run[n - 1].e.title}|${k}.${ri}.${col}`)), pick = (a, b) => a + rnd() * (b - a);
      const end = x0 + w - 1, gaps = run.map((it, i) => (i ? it.x - run[i - 1].x - run[i - 1].m.T : 0));
      let over = end - run[n - 1].x - run[n - 1].m.T;
      if (over < 6) continue;
      // (more than one group can lean into: two share it, or, a bay not nearly full, they lean back on each other, not on its end)
      const most1 = .28 * Math.min(...run.map((it) => it.m.H)), wide = over > most1, bare = over > 2 * most1;
      // (a group: of the books from i on, going `step`, about a hand's breadth at most, leaning to `dir`; none so much taller
      // than the one against what they lean on as to be there before it, that one then held up by nothing)
      const few = (i, step, most, dir) => {
        const want = pick(14, 70); let m = 0, t = 0;
        while (m < most && (!m || t + run[i + m * step].m.T <= want)) { t += run[i + m * step].m.T; m++; }
        for (;; m--) {
          const a = step > 0 ? i : i - m + 1, ms = run.slice(a, a + m).map((it) => it.m);
          if (dir < 0) ms.reverse();
          let past = 0;
          if (m < 2 || ms.every((_, j) => { const q = ms[m - 1 - j], ok = !j || (q.H - ms[m - 1].H) * LEANMAX < past; past += q.T; return ok; })) return [a, m, dir];
        }
      };
      // (where a set ends within the bay, enough of them on either side)
      const ends = []; for (let i = 3; i < n - 3; i++) if (gaps[i] > SET && Math.min(run[i].m.H, run[i - 1].m.H) > .72 * Math.max(run[i].m.H, run[i - 1].m.H)) ends.push(i);
      const cut = ends.length ? ends[Math.floor(rnd() * ends.length)] : 0;
      const not = [ways[`${k}.${ri}.${col - 1}`], ways[`${k}.${ri - 1}.${col}`]], loose = over - 5 <= AIRY * (n - 1);
      const odds = Object.entries({ right: 3, left: n > 3 ? 3 : 0, midright: cut ? 2.4 : 0, midleft: cut ? 2.4 : 0, both: cut && over > 34 ? 2 : 0, upright: loose ? 2.4 : 0 })
        .map(([way, p]) => [way, wide ? p * (bare || !cut ? way === 'left' : way === 'both') : not.includes(way) ? p * .1 : p]);
      let at = rnd() * odds.reduce((a, [, p]) => a + p, 0), way = odds.find(([, p]) => (at -= p) < 0)?.[0];
      if (!way) continue;                                 // (one book or two alone in it: they stand)
      ways[`${k}.${ri}.${col}`] = way;
      // the groups that lean: [first, how many, which way]
      const groups = [];
      if (way === 'midright' || (way === 'both' && rnd() < .5)) groups.push(few(cut - 1, -1, Math.min(4, cut - 1), 1));
      else if (way === 'midleft' || way === 'both') groups.push(few(cut, 1, Math.min(4, n - cut - 1), -1));
      if (way === 'right') groups.push(few(n - 1, -1, Math.min(4, n), 1));
      if (way === 'left') groups.push(few(n - 1, -1, Math.min(4, n - 2), -1));
      if (way === 'both') {
        const free = n - 1 - groups[0][0] - groups[0][1];
        if (free > 0) groups.push(few(n - 1, -1, Math.min(3, free), rnd() < .5 ? 1 : -1));
      }
      const leant = run.map(() => null);
      groups.forEach((g) => { for (let i = 0; i < g[1]; i++) leant[g[0] + i] = g; });
      // (what is let in between those that stand)
      const joints = []; for (let i = 1; i < n; i++) if (!(leant[i] && leant[i] === leant[i - 1])) joints.push(i);
      const rest = groups.length && groups[groups.length - 1][2] > 0 && leant[n - 1] ? 0 : pick(1, 4);   // (left bare by the upright, unless they lean on it)
      over -= rest;
      const most = way === 'upright' ? AIRY : HAIR, let_ = way === 'upright' ? over : Math.min(over * pick(.1, .5), HAIR * .6 * joints.length);
      const ws = joints.map(() => .15 + rnd() ** 2), sum = ws.reduce((a, b) => a + b, 0);
      joints.forEach((i, j) => { const e = Math.min(most, let_ * ws[j] / sum); gaps[i] += e; over -= e; });
      // (each group its part of what is left)
      const u = groups.length > 1 ? (wide ? .5 : pick(.35, .65)) : 1, parts = [u, 1 - u];
      let x = run[0].x;
      for (let i = 0; i < n;) {
        const g = leant[i];
        if (!g) { x += gaps[i]; run[i].x = x; x += run[i].m.T; i++; continue; }
        const [a0, m, dir] = g, list = run.slice(a0, a0 + m), before = run[a0 - 1], next = run[a0 + m];
        let room = list.reduce((a, it) => a + it.m.T, 0) + over * parts[groups.indexOf(g)];
        for (let j = a0; j < a0 + m; j++) room += gaps[j];
        if (next) { room += gaps[a0 + m]; gaps[a0 + m] = 0; }
        // (in the order that has the one against what they lean on last)
        if (dir < 0) list.reverse();
        const ms = list.map((it) => it.m), Hn = dir < 0 ? before.m.H : next ? next.m.H : 1e4;
        const a = Math.min(leanIn(ms, Hn, room), bare ? pick(.09, .2) : 1);
        let foot = reach(ms, Hn, a);
        for (let j = m - 1; j >= 0; j--) {
          list[j].x = dir > 0 ? x + room - foot - ms[j].T : x + foot;
          list[j].lean = dir * a; foot += ms[j].T / Math.cos(a);
        }
        x += room; i = a0 + m;
      }
    }
    // (the folders' names on the shelf's edge, with the first book of each)
    for (const l of r.labels) { const it = r.items.find((q) => was.get(q) >= l.x - .01); if (it) l.x += it.x - was.get(it); }
  }));
  return ways;
}
