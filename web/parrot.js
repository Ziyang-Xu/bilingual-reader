// A mounted green-cheeked conure (Pyrrhura molinae), cinnamon, on its branch: the study's one specimen
// (§7.11, ISSUE-02). web/assets/models/conure.glb is the first reconstruction mounted on its stand
// (tools/study_assets/prepare_conure_scan.py); the refined candidates in web/assets/models/candidates/
// add feathers and claws, which this module also shades when a model has them. Study PBR shader
// (web/pbr_mat.js), bark from Poly Haven (CC0), a walnut plinth, brass.
import * as THREE from './vendor/three.module.js';
import { loadGLB } from './glb.js?v=1798115315';
import { makePbrMat, loadPbrTex } from './pbr_mat.js?v=1798115315';
import { pbrTextures } from './pbr.js?v=1798115315';

// the cinnamon form's tints over its photographed colours
const TINT = { body: [0.91, 0.89, 0.86], plume: [0.92, 0.90, 0.87], head: [0.85, 0.79, 0.70], tail: [0.56, 0.42, 0.40] };

// Build the specimen: contact shadow at once, the model and its textures as they arrive
export function makeParrot(kit) {
  const { mat, T, canvas, grain, gold, rng, once, LU } = kit;
  const g = new THREE.Group();
  const notify = () => document.dispatchEvent(new Event('parrotchange'));

  // Grounded soft contact shadow right under the Viennese walnut plinth (available synchronously on frame 0!)
  const shadowM = once('conureContactShadow', () => {
    const [c, x] = canvas(128, 128, 1);
    const sg = x.createRadialGradient(64, 64, 16, 64, 64, 62);
    sg.addColorStop(0, 'rgba(6, 3, 2, 0.62)');
    sg.addColorStop(0.62, 'rgba(6, 3, 2, 0.32)');
    sg.addColorStop(1, 'rgba(6, 3, 2, 0.0)');
    x.fillStyle = sg; x.fillRect(0, 0, 128, 128);
    const m = mat(T(c), { k: 0, lo: 1 }); m.depthWrite = false; return m;
  });
  const shadowDisc = new THREE.Mesh(new THREE.CircleGeometry(54, 40).translate(0, 0, 0.2), shadowM);
  shadowDisc.frustumCulled = false; shadowDisc.renderOrder = 1;
  shadowDisc.userData.isShadow = true;
  g.add(shadowDisc);

  // Scanned museum specimen materials using true Metallic-Roughness + Tangent-Normal PBR (web/pbr_mat.js)
  const walnutMat = once('conureWalnutPBR', () => {
    const pbr = pbrTextures('walnut');
    if (pbr?.diff) {
      return makePbrMat(LU, pbr.diff, {
        norMap: pbr.nor, norGL: true, roughMap: pbr.rough,
        tint: [0.34, 0.25, 0.18], rough: 0.40, norStr: 0.85,
      });
    }
    const [c, x] = canvas(256, 256, 1);
    x.fillStyle = '#2d1508'; x.fillRect(0, 0, 256, 256);
    grain(x, 256, 256, 12);
    return makePbrMat(LU, T(c, { repeat: true }), { rough: 0.34 });
  });
  const brassMat = once('conureBrassPBR', () => {
    const pbr = pbrTextures('old_brass');
    const tex = pbr?.diff || (() => {
      const [c, x] = canvas(64, 64, 1);
      x.fillStyle = 'rgb(212, 168, 94)'; x.fillRect(0, 0, 64, 64);
      grain(x, 64, 64, 10);
      return T(c, { repeat: true });
    })();
    return makePbrMat(LU, tex, {
      norMap: pbr?.nor || null, norGL: true, roughMap: pbr?.rough || null,
      tint: pbr?.diff ? [.66, .6, .5] : [1, 1, 1],
      metal: 1.0, rough: pbr?.rough ? 1.1 : .24, norStr: .45,
    });
  });
  const plaqueMat = once('conurePlaquePBR', () => {
    const [c, x] = canvas(256, 72, 2);
    x.fillStyle = gold(x, 0, 0, 256, 72); x.fillRect(0, 0, 256, 72);
    x.strokeStyle = 'rgba(42,26,8,0.68)'; x.lineWidth = 3; x.strokeRect(5, 5, 246, 62);
    x.fillStyle = '#201305'; x.font = 'italic 600 22px Baskerville, Georgia, serif';
    x.textAlign = 'center'; x.textBaseline = 'middle';
    x.fillText('Pyrrhura molinae', 128, 37);
    return makePbrMat(LU, T(c), { metal: 0.92, rough: 0.28 });
  });
  const barkMat = once('conureBarkPBR', () => {
    const diff = loadPbrTex('assets/polyhaven/bark_brown_02/diff.jpg', { repeat: true, onLoad: notify });
    const nor = loadPbrTex('assets/polyhaven/bark_brown_02/nor.jpg', { repeat: true, normal: true, onLoad: notify });
    const rough = loadPbrTex('assets/polyhaven/bark_brown_02/rough.jpg', { repeat: true, onLoad: notify });
    return makePbrMat(LU, diff, {
      norMap: nor, norGL: true, roughMap: rough,
      tint: [0.84, 0.72, 0.60], rough: 0.95, norStr: 1.1,
    });
  });
  // Reconstructed Hunyuan3D-2.1 real 1K photorealistic plumage + bark + glossy eye/beak PBR maps!
  const conureDiffTex = loadPbrTex('assets/models/textures/conure_real_diff.jpg?v=1798115315', { onLoad: notify });
  const conureNorTex = loadPbrTex('assets/models/textures/conure_real_nor.jpg?v=1798115315', { normal: true, onLoad: notify });
  const conureArmTex = loadPbrTex('assets/models/textures/conure_real_arm.jpg?v=1798115315', { onLoad: notify });

  const conureRealMat = makePbrMat(LU, conureDiffTex, {
    norMap: conureNorTex, norGL: true, armMap: conureArmTex,
    tint: TINT.body,
    metal: 1.0, rough: 0.96, aoStr: 0.55, norStr: 0.78, sheen: 0.16,
  });

  // The refined specimen's own parts (tools/study_assets/refine_conure.py): feathers growing over it
  // and claws. Made only when the model has them.
  const tex = (name, o) => loadPbrTex(`assets/models/textures/${name}`, { onLoad: notify, ...o });
  const plain = () => once('conureWhite', () => {
    const [c, x] = canvas(4, 4, 1);
    x.fillStyle = '#fff'; x.fillRect(0, 0, 4, 4);
    return T(c);
  });
  const atlas = () => tex('conure_feather.png?v=1798115315', { straight: true });
  const PLUMES = {
    head: { margin: [0.66, 0.58, 0.45], marginK: 0.10, bar: 0.07, silk: 0.07, sheen: 0.14 },
    breast: { margin: [0.86, 0.78, 0.62], marginK: 0.36, bar: 0.20, silk: 0.13 },
    body: { margin: [0.66, 0.60, 0.30], marginK: 0.10, bar: 0, silk: 0.20 },
    wing: { margin: [0.72, 0.66, 0.16], marginK: 0.26, bar: 0, silk: 0.28 },
    flight: { margin: [0, 0, 0], marginK: 0, bar: 0, silk: 0.30 },
    down: { margin: [0.70, 0.66, 0.54], marginK: 0.10, bar: 0, silk: 0.06 },
  };
  const plumeMat = (group) => once(`conurePlume_${group}`, () => {
    const k = PLUMES[group] || PLUMES.body;
    return makePbrMat(LU, tex('conure_plume_col.jpg?v=1798115315'), { vcol: true, plume: { atlas: atlas(), ...k }, rough: 0.55, sheen: k.sheen ?? 0.26 });
  });
  const rectrixMat = () => once('conureRectrix', () => makePbrMat(LU, tex('conure_tail.jpg?v=1798115315'), { vcol: true, plume: { atlas: atlas(), silk: 0.16, under: 0.52 }, rough: 0.55, sheen: 0.06 }));
  const clawMat = () => once('conureClaw', () => makePbrMat(LU, plain(), { vcol: true, rough: 0.2 }));
  const toned = (m, part) => { m.uniforms.tint.value.set(...TINT[part]); return m; };
  const pickMat = (name) => {
    if (name === 'conure_real') return [conureRealMat, 4];
    if (name.startsWith('plume_')) {
      const group = name.slice(6);
      return [toned(plumeMat(group), group === 'head' ? 'head' : 'plume'), 4];
    }
    if (name === 'rectrix') return [toned(rectrixMat(), 'tail'), 4];
    if (name.startsWith('claw')) return [clawMat(), 4];
    if (name === 'plinth') return [walnutMat, 3];
    if (name === 'brass_collar') return [brassMat, 4];
    if (name === 'plaque') return [plaqueMat, 5];
    if (name.startsWith('branch')) return [barkMat, 4];
    return [conureRealMat, 4];
  };

  // Mount the Hunyuan3D-2.1 reconstructed + museum-stand mounted GLB asynchronously into `g`
  const modelRoot = new THREE.Group();
  g.add(modelRoot);
  loadGLB('assets/models/conure.glb?v=13').then(({ parts }) => {
    for (const { name, geo } of parts) {
      const [m, order] = pickMat(name);
      const mesh = new THREE.Mesh(geo, m);
      mesh.frustumCulled = true;
      mesh.renderOrder = order;
      modelRoot.add(mesh);
    }
    g.userData.loaded = true;
    notify();
  }).catch((err) => {
    console.warn('conure.glb load failed:', err);
  });

  return g;
}
