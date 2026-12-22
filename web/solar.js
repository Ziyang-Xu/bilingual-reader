// Astronomical solar geometry & natural room sunlight (§7.5).
// Computes true solar altitude & azimuth from date, clock time, latitude & longitude, and maps
// the sunbeam through the study's unobstructed window onto the floor, desk, walls and bookcases.
// Defaults: Central Europe (Vienna 48.21°N, 16.37°E), Southwest-facing window (225°).

const RAD = Math.PI / 180;
const DEG = 180 / Math.PI;
const KEY = 'studySolar';

export const SOLAR_DEFAULTS = {
  lat: 48.21,        // Vienna / Central Europe (°N)
  lon: 16.37,        // °E
  winAz: 225,        // window faces Southwest (compass degrees clockwise from North)
  pageSun: true,     // subtle directional sunlight sheen on the reading spread
};

let prefs = (() => {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) || '{}');
    return { ...SOLAR_DEFAULTS, ...(saved && typeof saved === 'object' ? saved : {}) };
  } catch {
    return { ...SOLAR_DEFAULTS };
  }
})();

export function getSolarPrefs() { return { ...prefs }; }

export function setSolarPrefs(patch) {
  prefs = { ...prefs, ...patch };
  prefs.lat = Math.max(-66, Math.min(66, Number(prefs.lat) || SOLAR_DEFAULTS.lat));
  prefs.lon = Math.max(-180, Math.min(180, Number(prefs.lon) || SOLAR_DEFAULTS.lon));
  prefs.winAz = ((Number(prefs.winAz) % 360) + 360) % 360;
  prefs.pageSun = !!prefs.pageSun;
  try { localStorage.setItem(KEY, JSON.stringify(prefs)); } catch { /* private window */ }
  if (typeof document !== 'undefined') document.dispatchEvent(new Event('solarchange'));
  return { ...prefs };
}

// Day of year (1..366)
export function dayOfYear(date = new Date()) {
  const start = new Date(date.getFullYear(), 0, 0);
  return Math.max(1, Math.min(366, Math.floor((date - start) / 86400000)));
}

// NOAA/Spencer solar position: returns { altDeg, azDeg, alt, az, declinationDeg }
// alt: radians above horizon (-pi/2 .. pi/2); az: radians clockwise from North (0=N, 90=E, 180=S, 270=W)
export function solarPosition(date = new Date(), latDeg = prefs.lat, lonDeg = prefs.lon) {
  const N = dayOfYear(date);
  const localHours = date.getHours() + date.getMinutes() / 60 + date.getSeconds() / 3600;
  // Fractional year gamma (radians)
  const gamma = (2 * Math.PI / 365) * (N - 1 + (localHours - 12) / 24);
  // Equation of time (minutes)
  const eqTime = 229.18 * (0.000075 + 0.001868 * Math.cos(gamma) - 0.032077 * Math.sin(gamma)
    - 0.014615 * Math.cos(2 * gamma) - 0.040849 * Math.sin(2 * gamma));
  // Solar declination (radians)
  const decl = 0.006918 - 0.399912 * Math.cos(gamma) + 0.070257 * Math.sin(gamma)
    - 0.006758 * Math.cos(2 * gamma) + 0.000907 * Math.sin(2 * gamma)
    - 0.002697 * Math.cos(3 * gamma) + 0.00148 * Math.sin(3 * gamma);
  // True solar time using local solar meridian approximation when tz differs from lon
  const tzOffsetMin = -date.getTimezoneOffset();
  const timeOffset = eqTime + 4 * lonDeg - tzOffsetMin;
  // If user is in a far-away timezone (e.g. testing Vienna from Pacific/Asia), keep local clock meaningful
  const effectiveOffset = Math.abs(lonDeg - tzOffsetMin / 4) > 30 ? eqTime : timeOffset;
  const tst = localHours * 60 + effectiveOffset;
  const ha = ((tst / 4) - 180) * RAD;
  const lat = latDeg * RAD;
  const sinAlt = Math.sin(lat) * Math.sin(decl) + Math.cos(lat) * Math.cos(decl) * Math.cos(ha);
  const alt = Math.asin(Math.max(-1, Math.min(1, sinAlt)));
  const cosAz = (Math.sin(decl) - Math.sin(lat) * Math.sin(alt)) / Math.max(1e-6, Math.cos(lat) * Math.cos(alt));
  let az = Math.acos(Math.max(-1, Math.min(1, cosAz)));
  if (ha > 0) az = 2 * Math.PI - az;
  return { alt, az, altDeg: alt * DEG, azDeg: az * DEG, altitude: alt * DEG, azimuth: az * DEG, declinationDeg: decl * DEG };
}

// Convert sky mode ('auto', 'day', 'dusk', 'night') + real date to an effective solar sample date
export function effectiveSunDate(skyMode = 'auto', now = new Date()) {
  if (skyMode === 'auto') return now;
  const d = new Date(now.getTime());
  if (skyMode === 'day') d.setHours(14, 45, 0, 0);      // golden afternoon sun angled into SW window
  else if (skyMode === 'dusk') d.setHours(18, 25, 0, 0); // low warm sunset throwing a long beam across the study
  else d.setHours(23, 0, 0, 0);                          // night (sun below horizon)
  return d;
}

// Compute sunlight vector, color & intensity entering the study through the front window (Y = wall, facing outward +Y)
// Returns:
//   dir: [dx, dy, dz] unit vector FROM window INTO room (dy < 0, dz < 0 when sun shines in)
//   color: [r, g, b] solar tint (crisp warm ivory at high altitude -> deep amber at low horizon)
//   intensity: 0..1 strength of direct sunbeam entering the window
//   altDeg, azDeg, relAzDeg: diagnostic angles
export function sunInRoom(skyMode = 'auto', phaseVal = 1, now = new Date(), custom = null) {
  const cfg = custom ? { ...prefs, ...custom } : prefs;
  const d = effectiveSunDate(skyMode, now);
  const pos = solarPosition(d, cfg.lat, cfg.lon);
  // If user forced 'day' or 'dusk' when their chosen window faces away from the sun at that hour,
  // gently orient the simulated hour toward the window's sunny side so day/dusk always feels alive.
  let alt = pos.alt, az = pos.az;
  let relAz = ((az * DEG - cfg.winAz + 540) % 360) - 180;
  if (skyMode === 'day' && (alt < 10 * RAD || Math.abs(relAz) > 78)) {
    alt = 31 * RAD;
    relAz = 26;
  } else if (skyMode === 'dusk' && (alt < 3 * RAD || Math.abs(relAz) > 84)) {
    alt = 11 * RAD;
    relAz = 44;
  } else if (skyMode === 'night') {
    alt = -18 * RAD;
  }
  const relRad = relAz * RAD;
  const cosRel = Math.cos(relRad);
  const sinAlt = Math.sin(Math.max(0, alt));
  const cosAlt = Math.cos(Math.max(0, alt));
  // Incoming beam vector in study room mm space (X right, Y toward window, Z up)
  const dx = -Math.sin(relRad) * cosAlt;
  const dy = -Math.max(0.05, cosRel) * cosAlt;
  const dz = -Math.max(0.04, sinAlt);
  const len = Math.hypot(dx, dy, dz) || 1;
  const dir = [dx / len, dy / len, dz / len];

  // Intensity falls smoothly to 0 near horizon or when sun is behind the window wall
  const altK = Math.max(0, Math.min(1, (alt * DEG - 1.5) / 14));
  const facingK = Math.max(0, Math.min(1, (cosRel - 0.05) / 0.35));
  const phaseK = Math.max(0, Math.min(1, (phaseVal - 0.14) / 0.32));
  const intensity = altK * facingK * phaseK;

  // Atmospheric warmth by solar elevation
  const warm = Math.max(0, Math.min(1, (alt * DEG - 4) / 34));
  const color = [
    1.0,
    0.58 + 0.38 * warm,
    0.26 + 0.62 * warm,
  ];
  return { dir, color, intensity, altDeg: alt * DEG, azDeg: az * DEG, relAzDeg: relAz };
}

// Ray-plane test: does a point (X, Y, Z) in study mm lie inside the window's direct sunbeam?
export function sunPatchHit(ptMm, sun, winRect, winY) {
  if (!sun || sun.intensity <= 0.001 || sun.dir[1] >= -0.02) return 0;
  const t = (winY - ptMm[1]) / (-sun.dir[1]);
  if (t <= 0) return 0;
  const wx = ptMm[0] - sun.dir[0] * t;
  const wz = ptMm[2] - sun.dir[2] * t;
  const soft = 14 + t * 0.024;
  const smooth = (a, b, v) => { const u = Math.max(0, Math.min(1, (v - a) / (b - a))); return u * u * (3 - 2 * u); };
  if (winRect.spring) {                                  // (round-headed)
    const R = (winRect.x1 - winRect.x0) / 2, d = Math.hypot(wx - (winRect.x0 + winRect.x1) / 2, Math.max(0, wz - winRect.spring)) - R;
    return (1 - smooth(-soft, soft, d)) * smooth(winRect.z0 - soft, winRect.z0 + soft, wz);
  }
  const inX = smooth(winRect.x0 - soft, winRect.x0 + soft, wx) * (1 - smooth(winRect.x1 - soft, winRect.x1 + soft, wx));
  const inZ = smooth(winRect.z0 - soft, winRect.z0 + soft, wz) * (1 - smooth(winRect.z1 - soft, winRect.z1 + soft, wz));
  return inX * inZ;
}
