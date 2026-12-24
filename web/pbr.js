// Scanned CC0 PBR material loader (web/assets/pbr/, downloaded via tools/study_assets/fetch.py).
// Loads real photographic diffuse, normal and roughness maps for walnut, leather and brass,
// with graceful fallback to procedural materials whenever local assets are absent.
import * as THREE from './vendor/three.module.js';
import { letGo } from './letgo.js?v=1798115315';

let loaded = null;
// (the maps of these are used, as textures: of the others only the colours, painted on a canvas of their own)
const MAPS = new Set(['walnut', 'old_brass']);

async function loadImage(url) {
  try {
    const r = await fetch(url, { cache: 'force-cache' });
    if (!r.ok) return null;
    return await createImageBitmap(await r.blob());
  } catch {
    return null;
  }
}

async function initPBR() {
  try {
    const r = await fetch('assets/pbr/pbr.json', { cache: 'no-cache' });
    if (!r.ok) return null;
    const meta = await r.json();
    const out = {};
    await Promise.all(Object.keys(meta).map(async (k) => {
      const has = meta[k].files || {};
      const [diff, nor, rough] = await Promise.all(['diff', 'nor', 'rough'].map((t) => (has[t + '.jpg'] && (t === 'diff' || MAPS.has(k)) ? loadImage(`assets/pbr/${k}/${t}.jpg`) : null)));
      if (diff || nor || rough) out[k] = { diff, nor, rough };
    }));
    loaded = Object.keys(out).length ? out : null;
  } catch (e) {
    console.warn('pbr assets', e);
  }
  return loaded;
}

// (not by the pages' photographer, faces.py: it has no study)
export const pbrReady = /[?&]face=/.test(location.search) ? Promise.resolve(null) : initPBR();

const texCache = new Map();
function makeTex(bmp, { srgb = false } = {}) {
  if (!bmp) return null;
  const t = new THREE.Texture(bmp);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 8;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.magFilter = THREE.LinearFilter;
  if (srgb && 'colorSpace' in t) t.colorSpace = THREE.SRGBColorSpace;
  t.needsUpdate = true;
  t.keep = true;
  return t;
}

export const pbrHas = (name) => !!loaded?.[name]?.diff;
// (the study made, what was painted from these once and kept for good (letgo.js, forever) is on its textures: the pictures let go of. The brass
// and the walnuts stay, small things are made of them later)
const ONCE = ['carpet', 'wallpaper', 'terrace'];
export function pbrLetGo() {
  for (const k of ONCE) {
    const b = loaded?.[k]?.diff;
    if (b?.close && !texCache.has(k)) { b.close(); loaded[k].diff = { width: 0 }; }
  }
}

// Returns cached repeating { diff, nor, rough } Three.js textures for a material set, or null.
export function pbrTextures(name) {
  if (!loaded?.[name]) return null;
  if (!texCache.has(name)) {
    const src = loaded[name];
    texCache.set(name, {
      diff: makeTex(src.diff, { srgb: false }),
      nor: makeTex(src.nor, { srgb: false }),
      rough: makeTex(src.rough, { srgb: false }),
    });
    for (const [k, t] of Object.entries(texCache.get(name))) if (t && (k !== 'diff' || !MAPS.has(name))) letGo(t);   // (painted from no more once they are drawn)
  }
  return texCache.get(name);
}

// Creates a colour-graded tiling canvas from a real scanned diffuse photograph (e.g. walnut / brass),
// rotated 90° when vertical grain is requested, so existing plank & moulding builders get genuine
// photographic wood/metal grain without breaking their Austrian walnut palette.
// tone: the colour it is to be in the mean (the photograph's grain kept, its own colour not: the
// scanned woods are red as mahogany, and the study's is walnut)
export function pbrCanvas(name, { w = 512, h = 512, tint = null, tintAlpha = 0.38, rotate = false, contrast = 1.06, tone = null, band = null } = {}) {
  const bmp = loaded?.[name]?.diff;
  if (!bmp) return null;
  if (!(bmp.width > 0)) { console.warn('pbr: let go of already', name); return null; }
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const x = c.getContext('2d');
  x.save();
  x.imageSmoothingQuality = 'high';
  // (band: [from, how much] of the board's width, 0..1: a strip of it for a moulding, its grain at its own size)
  const sy = band ? band[0] * bmp.height : 0, sh = band ? band[1] * bmp.height : bmp.height;
  if (rotate) {
    x.translate(w, 0);
    x.rotate(Math.PI / 2);
    x.drawImage(bmp, 0, sy, bmp.width, sh, 0, 0, h, w);
  } else {
    x.drawImage(bmp, 0, sy, bmp.width, sh, 0, 0, w, h);
  }
  x.restore();
  if (tone) {
    // (each colour about its own mean: by brightness alone, every board was one hue in darker and paler, like a print of wood)
    const img = x.getImageData(0, 0, w, h), d = img.data, n = w * h, lut = [];
    for (let ch = 0; ch < 3; ch++) {
      let sum = 0;
      for (let i = ch; i < d.length; i += 4) sum += d[i];
      const mean = sum / n || 1;
      lut.push(Uint8ClampedArray.from({ length: 256 }, (_, v) => Math.round(tone[ch] * (1 + (v / mean - 1) * contrast))));
    }
    for (let i = 0; i < d.length; i += 4) { d[i] = lut[0][d[i]]; d[i + 1] = lut[1][d[i + 1]]; d[i + 2] = lut[2][d[i + 2]]; }
    x.putImageData(img, 0, 0);
    return c;
  }
  if (tint) {
    x.save();
    x.globalCompositeOperation = 'multiply';
    x.fillStyle = `rgba(${tint[0]},${tint[1]},${tint[2]},${tintAlpha})`;
    x.fillRect(0, 0, w, h);
    x.restore();
  }
  if (Math.abs(contrast - 1) > 0.01) {
    const img = x.getImageData(0, 0, w, h), d = img.data;
    for (let i = 0; i < d.length; i += 4) {
      for (let ch = 0; ch < 3; ch++) {
        d[i + ch] = Math.max(0, Math.min(255, Math.round((d[i + ch] - 110) * contrast + 110)));
      }
    }
    x.putImageData(img, 0, 0);
  }
  return c;
}

// Old brass for the small fittings: a photograph of it, its stains and scratches a little stronger, for at their size it would be one flat colour
export const oldBrass = (w = 128, h = w) => pbrCanvas('old_brass', { w, h, tone: [134, 93, 40], contrast: 2.6 });
