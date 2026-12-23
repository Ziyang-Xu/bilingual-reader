// What it is outside the study's window: by the clock ('auto'), or held at day, dusk or night.
// phase: 0 night, .5 dawn and dusk (the sun low), 1 full day; changed over a couple of seconds, the
// light in the room with it.
export const MODES = ['auto', 'day', 'dusk', 'night'];
const KEY = 'studySky';
let mode = (() => { try { const v = localStorage.getItem(KEY); return MODES.includes(v) ? v : 'auto'; } catch { return 'auto'; } })();
export const skyMode = () => mode;
export function setSkyMode(m) {
  if (!MODES.includes(m) || m === mode) return;
  mode = m;
  try { localStorage.setItem(KEY, m); } catch { /* private window */ }
}
// by the hour of the day (any season: dawn about six, dusk about seven)
export function phaseAt(date = new Date()) {
  const h = date.getHours() + date.getMinutes() / 60;
  const key = [[0, 0], [5.4, 0], [6.5, .5], [8.2, 1], [16.8, 1], [18.6, .5], [20.1, 0], [24, 0]];
  for (let i = 1; i < key.length; i++) {
    if (h > key[i][0]) continue;
    const [a, pa] = key[i - 1], [b, pb] = key[i];
    return pa + (pb - pa) * (h - a) / (b - a || 1);
  }
  return 0;
}
const wanted = () => (mode === 'day' ? 1 : mode === 'dusk' ? .5 : mode === 'night' ? 0 : phaseAt());
let now = null, last = 0;
// the phase now, moving toward what is wanted (instant: set there; also when the study has not been
// drawn for a while: it comes up as it is now, no change run through as you look)
export function phase(t = performance.now(), instant = false) {
  const to = wanted();
  if (now === null || instant || t - last > 1500) now = to;
  else {
    const dt = Math.min(.1, Math.max(0, (t - last) / 1000));
    const d = to - now, step = dt * .45;
    now = Math.abs(d) <= step ? to : now + Math.sign(d) * step;
  }
  last = t;
  return now;
}
export const phaseMoving = () => now !== null && Math.abs(wanted() - now) > 1e-4;

// three keys mixed along the phase: night, dusk, day
export const along = (p, night, dusk, day) => {
  const [a, b, k] = p < .5 ? [night, dusk, p * 2] : [dusk, day, p * 2 - 1];
  return Array.isArray(a) ? a.map((v, i) => v + (b[i] - v) * k) : a + (b - a) * k;
};
// the room's own light at a phase (multiplies it), and the daylight (moonlight) the window gives it.
// (By night what comes back off the walls is the candles', warm: the moon's blue is the window's
// alone. Tinted blue all through, the desk and the pages came out mauve between warm walls)
export const roomLight = (p) => along(p, [.56, .475, .375], [.81, .73, .65], [1, 1, 1]);
// (at dusk the sky over the house is still pale, and only its foot is peach: as orange as the horizon, the desk was the colour of oranges and its cloth of bricks)
export const windowLight = (p) => along(p, [.1, .15, .28], [.93, .69, .52], [1, .98, .94]);
