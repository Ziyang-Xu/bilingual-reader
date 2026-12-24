// The globe gone up to (地球仪, globe.js): turned by hand, and the places the open book speaks of brought before one, one after the other in the
// order it does, each ringed in red ink; beside it a slip of paper with its name, where it lies and the sentence. The places: api/places
// (places.py). window.__placesTest stands in for them in tests.
import { pose, poseAt, pointOf, placeAt } from './globe.js?v=1798115315';
import { hold, letGoOf } from './held.js?v=1798115315';

const DOWN = 38, STIR = 5;                               // (degrees: from how high one looks at it; px: less is a click, not a turn of the hand)
const KINDS = { country: '国家', region: '地区', city: '城市', town: '村镇', river: '河流', lake: '湖', sea: '海洋', mountain: '山', island: '岛', strait: '海峡', desert: '沙漠', continent: '大洲' };

// ------------------------------------------------------------------ the pure part
// a book's mentions in the order it makes them: [{ i (of the place), page, sid, form }], one after another of the same place on a page told once
const inOrder = (a, b) => { const p = String(a).match(/\d+/g) || [], q = String(b).match(/\d+/g) || []; for (let k = 0; k < Math.max(p.length, q.length); k++) { const d = (p[k] || 0) - (q[k] || 0); if (d) return d; } return 0; };   // (of sentences, by the numbers in their names)
export function stations(places) {
  const all = places.flatMap((p, i) => p.at.map(([page, sid, form]) => ({ i, page, sid, form })));
  all.sort((a, b) => a.page - b.page || inOrder(a.sid, b.sid) || a.i - b.i);
  return all.filter((s, k) => !k || s.i !== all[k - 1].i || s.page !== all[k - 1].page);
}
// the first of them on the open pages, or the next after, or the last before
export function first(list, pages) {
  const a = Math.min(...pages), k = list.findIndex((s) => s.page >= a);
  return k < 0 ? list.length - 1 : k;
}
// the next mention of a place after station k, round to its first
export function next(list, i, k) {
  const n = list.length;
  for (let j = 1; j <= n; j++) { const q = (k + j) % n; if (list[q].i === i) return q; }
  return -1;
}
export function whereabouts(lat, lon) {
  const one = (v, a, b) => { const m = Math.round(Math.abs(v) * 60); return `${v < 0 ? b : a} ${Math.floor(m / 60)}°${String(m % 60).padStart(2, '0')}′`; };
  return `${one(lat, '北纬', '南纬')} · ${one(lon, '东经', '西经')}`;
}
// a sentence about the word it is told for, cut to n signs
export function about(text, form, n = 170) {
  const t = String(text || ''), at = Math.max(0, t.indexOf(form));
  if (t.length <= n) return [t.slice(0, at), t.indexOf(form) < 0 ? '' : form, t.indexOf(form) < 0 ? t : t.slice(at + form.length)];
  let a = Math.max(0, Math.round(at - n * .4)), b = Math.min(t.length, a + n);
  if (a > 0) a = t.indexOf(' ', a) >= 0 && t.indexOf(' ', a) < at ? t.indexOf(' ', a) + 1 : a;
  if (b < t.length) b = t.lastIndexOf(' ', b) > at + form.length ? t.lastIndexOf(' ', b) : b;
  return [(a > 0 ? '… ' : '') + t.slice(a, at), form, t.slice(at + form.length, b) + (b < t.length ? ' …' : '')];
}

// ------------------------------------------------------------------ what is asked of the server, kept while the page is open
const asked = new Map(), leaves = new Map();
function placesOf(id) {
  if (window.__placesTest) return Promise.resolve(window.__placesTest);
  if (!asked.has(id)) asked.set(id, fetch(`api/places?book=${encodeURIComponent(id)}`).then((r) => { if (!r.ok) throw new Error(r.status); return r.json(); }).then((d) => d.places || []).catch(() => { asked.delete(id); return null; }));
  return asked.get(id);
}
function sentence(id, page, sid) {
  const key = `${id}/${page}`;
  if (!leaves.has(key)) {
    if (leaves.size > 40) leaves.delete(leaves.keys().next().value);
    leaves.set(key, fetch(`data/${id}/p${String(page).padStart(3, '0')}.json`).then((r) => (r.ok ? r.json() : null)).catch(() => null));
  }
  return leaves.get(key).then((d) => (d?.paras || []).flat().find((s) => s.id === sid) || null);
}

// kit: shelf.js's { host, view(), go(view, instant) }; globe: chamber.globe
export function makeAtlas(kit, globe) {
  const { host } = kit;
  let on = false, places = null, list = [], k = -1, book = null, busy = null;     // (busy: the ball on its way to a place { from, to, t, long })
  let ink = 1, roll = null, grab = null;                  // (ink: how far the last ring is drawn; roll: turning on by itself, degrees a second)
  let slip = null;
  let pin = null;                                          // (the flag for the place looked at: { p, k: how far in, out: drawn out first })

  // ---------------------------------------------------------------- the slip of paper
  const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
  function paper() {
    if (slip) return slip;
    slip = el('aside'); slip.id = 'placeSlip'; slip.className = 'below'; slip.hidden = true;
    slip.innerHTML = `<div class="ps-head"><span class="ps-name"></span><span class="ps-kind"></span></div><div class="ps-zh"></div><div class="ps-lies"></div>
      <p class="ps-said"></p><p class="ps-tr"></p>
      <div class="ps-foot"><button data-a="back" title="上一处（←）">‹</button><span class="ps-count"></span><button data-a="on" title="下一处（→）">›</button><button data-a="go" title="翻到这一句（Enter）"></button></div>`;
    document.body.append(slip);
    slip.addEventListener('click', (e) => {
      const a = e.target.closest('[data-a]')?.dataset.a; e.target.closest('button')?.blur();
      if (a === 'back') step_(-1); else if (a === 'on') step_(1); else if (a === 'go') away();
    });
    return slip;
  }
  const part = (c) => paper().querySelector(`.ps-${c}`);
  function write() {
    const s = list[k], p = s && places[s.i];
    slip.classList.toggle('bare', !p);
    if (!p) {
      part('name').textContent = places === null ? '地球仪' : '没有地名'; part('kind').textContent = '';
      part('zh').textContent = places === null ? '这本书的地名还没有取到' : '这本书里没有找到地名'; part('lies').textContent = '按住球面可以转动';
      part('said').textContent = part('tr').textContent = part('count').textContent = '';
      return;
    }
    part('name').textContent = p.name; part('kind').textContent = KINDS[p.kind] || ''; part('zh').textContent = p.zh && p.zh !== p.name ? p.zh : '';
    part('lies').textContent = whereabouts(p.lat, p.lon);
    const mine = list.reduce((a, q, j) => a + (q.i === s.i && j <= k ? 1 : 0), 0), all = list.filter((q) => q.i === s.i).length;
    part('count').textContent = all > 1 ? `第 ${mine} / ${all} 次提到` : '只提到一次';
    slip.querySelector('[data-a=go]').textContent = `第 ${s.page} 页`;
    part('said').replaceChildren(); part('tr').textContent = '';
    sentence(book, s.page, s.sid).then((q) => {
      if (list[k] !== s || !q) return;
      const [a, b, c] = about(q.en, s.form);
      part('said').replaceChildren(document.createTextNode(a), el('b', '', b), document.createTextNode(c)); part('said').lang = S.book?.lang || '';
      part('tr').textContent = q.zh && q.zh !== q.en ? about(q.zh, p.zh || '\u0000', 90).join('') : '';
    });
  }
  function show() { paper().style.setProperty('--lit', host.day().toFixed(2)); if (!slip.hidden && !slip.classList.contains('below')) return; slip.hidden = false; slip.getBoundingClientRect(); slip.classList.remove('below'); }
  function hide() { const s = slip; if (!s) return; s.classList.add('below'); setTimeout(() => { if (s.classList.contains('below')) s.hidden = true; }, 600); }

  // ---------------------------------------------------------------- the places on the ball
  const dots = () => { const m = new Map(); for (const s of list) m.set(s.i, (m.get(s.i) || 0) + 1); return [...m].map(([i, n]) => ({ lat: places[i].lat, lon: places[i].lon, n })); };
  function mark() {
    const s = list[k];
    if (!s) { globe.mark([], []); return; }
    const ringed = [...new Set(list.filter((q) => q.page === s.page && q.i !== s.i).map((q) => q.i))].slice(0, 12), as = (i) => ({ lat: places[i].lat, lon: places[i].lon });
    globe.mark(dots(), [...ringed, s.i].map(as));
  }
  const reduce = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
  // station j brought before one's eyes, then ringed
  function to(j, still = false) {
    k = j; roll = null;
    mark(); write();
    const p = list[k] && places[list[k].i];
    if (!p) return;
    const a = globe.pose(), b = pose(p.lat, p.lon, DOWN), way = ((b.spin - a.spin + 540) % 360 + 360) % 360 - 180;
    if (still || reduce()) { globe.set(b); busy = null; ink = 1; globe.draw(1); globe.flag({ ...p, pose: b }); globe.stick(1); pin = { p, k: 1 }; host.wake(); return; }
    pin = pin?.k > 0 ? { p, pose: b, k: pin.k, out: true } : { p, pose: b, k: 0 };
    const far = Math.hypot(way, b.lean - a.lean);
    busy = { from: a, to: { lean: b.lean, spin: a.spin + way }, t: 0, long: Math.min(2.1, .55 + far / 75) };
    ink = far < 2 ? .0 : -.02; globe.draw(0); host.wake();
  }
  function step_(d) { if (list.length) to((k + d + list.length) % list.length); }
  async function fill(still) {
    const id = S.book?.id; if (!id) { places = null; list = []; k = -1; write(); return; }
    if (book === id && list.length) { const at = first(list, S.units[S.ui] || [1]); if (at !== k || still) to(at, still); else write(); return; }
    book = id; places = null; list = []; k = -1;
    part('name').textContent = '…'; slip.classList.add('bare');
    const got = await placesOf(id);
    if (book !== id) return;
    places = got; list = got ? stations(got) : [];
    if (!on) { if (list.length) { k = first(list, S.units[S.ui] || [1]); mark(); globe.draw(1); } return; }
    if (list.length) to(first(list, S.units[S.ui] || [1]), still); else { mark(); write(); }
  }

  // ---------------------------------------------------------------- gone up to, and left
  function open(still = false) {
    if (on) return;
    on = true; hold(api); kit.go('globe', still === true);
    show(); fill(still === true);
    host.wake();
  }
  function close() {
    if (!on) return;
    on = false; letGoOf(api); grab = null;
    hide();
    if (kit.view() === 'globe') kit.go('desk');
    host.wake();
  }
  function away() { const s = list[k]; if (!s) return; const id = book; close(); host.openAt(id, s.page, s.sid); }

  const at = (x, y) => { const [o, d] = host.ray(x, y); return globe.touch({ origin: o, direction: d }); };
  // the place marked nearest under a point of the window, within 4 mm on the ball
  function under(x, y) {
    if (!list.length) return -1;
    const q = at(x, y); if (!q.on) return -1;
    let best = -1, least = 4.2 / globe.round;
    const now = globe.pose();
    for (const i of new Set(list.map((s) => s.i))) { const p = pointOf(places[i].lat, places[i].lon, now), d = Math.hypot(p[0] - q.t[0], p[1] - q.t[1], p[2] - q.t[2]); if (d < least) { least = d; best = i; } }
    return best;
  }
  const api = {
    id: 'globe', g: null,
    need: () => false, wanted: () => on, load() {}, dispose() { slip?.remove(); slip = null; }, open, close,
    tip: () => '地球仪（走近看：这本书里的地方）',
    owns: (e) => !!e.closest?.('#placeSlip'),
    state: () => ({ on, k, book, places, list, pose: globe.pose() }),
    probe: () => ({ on, k, n: list.length, page: list[k]?.page ?? null, busy: !!busy, pin: pin && { k: pin.k, out: !!pin.out }, ink, view: kit.view(), slip: !!slip && !slip.hidden && !slip.classList.contains('below'), pose: globe.pose() }),
    restore(s) {
      ({ book, places, list, k } = s); globe.set(s.pose);
      if (list.length) { mark(); globe.draw(1); const p = places[list[k].i]; globe.flag({ ...p, pose: s.pose }); globe.stick(1); pin = { p, k: 1 }; }
      if (s.on) { on = true; hold(api); kit.go('globe', true); paper(); slip.hidden = false; slip.classList.remove('below'); write(); }
    },
    // the ball under the hand: the place touched stays under the finger
    down(e) {
      const q = at(e.clientX, e.clientY);
      if (!q.on) return false;
      const now = globe.pose(); busy = null; roll = null;
      if (ink < 1) { ink = 1; globe.draw(1); }
      grab = { ...placeAt(q.t, now), x: e.clientX, y: e.clientY, moved: false, spin: now.spin, when: e.timeStamp, fast: 0 };
      return true;
    },
    drag(e) {
      if (!grab) return;
      if (!grab.moved && Math.hypot(e.clientX - grab.x, e.clientY - grab.y) < STIR) return;
      grab.moved = true;
      const was = globe.pose(), n = poseAt(grab.lat, grab.lon, at(e.clientX, e.clientY).t, was), dt = Math.max(8, e.timeStamp - grab.when) / 1000;
      globe.set(n); grab.when = e.timeStamp;
      const by = ((n.spin - was.spin + 540) % 360 + 360) % 360 - 180;
      grab.fast = grab.fast * .6 + by / dt * .4;
      host.el().classList.add('grip'); host.wake();
    },
    up(e) {
      host.el().classList.remove('grip');
      if (!grab) return;
      if (grab.moved) { this.after = performance.now(); if (e.timeStamp - grab.when < 70 && Math.abs(grab.fast) > 12 && !reduce()) roll = Math.max(-260, Math.min(260, grab.fast)); }
      grab = null; host.wake();
    },
    click(x, y) {
      if (performance.now() - (this.after || -1e9) < 80) return;                              // (the end of a turn of the hand)
      const i = under(x, y);
      if (i >= 0) { to(next(list, i, k)); return; }
      if (!at(x, y).on) close();
    },
    hover(x, y) {
      const q = at(x, y), i = under(x, y);
      return i >= 0 ? { tip: `${places[i].name}${places[i].zh && places[i].zh !== places[i].name ? ` · ${places[i].zh}` : ''}（提到 ${list.filter((s) => s.i === i).length} 次）`, over: true } : q.on ? { tip: '按住转动', over: true } : { tip: '回到书桌（Esc）' };
    },
    wheel(e) {
      const m = e.deltaMode ? 30 : 1, now = globe.pose(); busy = null; roll = null;
      if (ink < 1) { ink = 1; globe.draw(1); }
      globe.set({ lean: Math.max(4, Math.min(150, now.lean + e.deltaY * m * .09)), spin: now.spin - e.deltaX * m * .16 }); host.wake();
    },
    key(e) {
      const key = e.key;
      if (key === 'Escape' || /^[gG]$/.test(key)) close();
      else if (key === 'ArrowRight' || key === 'ArrowDown' || key === ' ') step_(1);
      else if (key === 'ArrowLeft' || key === 'ArrowUp') step_(-1);
      else if (key === 'Home') { if (list.length) to(first(list, S.units[S.ui] || [1])); }
      else if (key === 'Enter') away();
      else return !/^[fFlLsScC]$/.test(key);
      return true;
    },
    step(dt) {
      let on_ = false;
      if (on && kit.view() !== 'globe') { on = false; letGoOf(api); hide(); }                  // (gone to look elsewhere)
      if (busy) {
        busy.t = Math.min(1, busy.t + dt / busy.long);
        const t = busy.t, e = t * t * t * (10 + t * (6 * t - 15));
        globe.set({ lean: busy.from.lean + (busy.to.lean - busy.from.lean) * e, spin: busy.from.spin + (busy.to.spin - busy.from.spin) * e });
        if (t >= 1) busy = null;
        on_ = true;
      } else if (roll !== null) {
        const now = globe.pose();
        globe.set({ lean: now.lean, spin: now.spin + roll * dt }); roll *= Math.exp(-dt / .55);
        if (Math.abs(roll) < 1.5) roll = null;
        on_ = true;
      }
      if (pin && (pin.out || pin.k < 1)) {
        if (pin.out) { pin.k = Math.max(0, pin.k - dt / .42); globe.stick(pin.k); if (!pin.k) pin.out = false; }
        else if (!busy) {
          // (as the ball stands now: it may have been taken hold of on the way; its place turned out of sight, it is simply there)
          if (!pin.k) { const q = globe.pose(); globe.flag({ ...pin.p, pose: q }); if (pointOf(pin.p.lat, pin.p.lon, q)[2] < .25) pin.k = 1; }
          pin.k = Math.min(1, pin.k + dt / .62); globe.stick(pin.k < 1 ? 1 - Math.pow(1 - pin.k, 2.2) : 1);
        }
        on_ = true;
      }
      if (ink < 1 && !busy) { ink = Math.min(1, ink + dt / .8); globe.draw(Math.max(0, ink)); on_ = true; }
      return on_;
    },
    settled() { if (on && !busy) globe.sharpen(host.upload); },
  };
  return api;
}
