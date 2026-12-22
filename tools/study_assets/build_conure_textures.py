"""
(Retired 2026-12-07 with build_conure.py, whose textures these are; the live bird does not use them.)

Synthesizes real photographic Green-Cheeked Conure (Pyrrhura molinae) body plumage diffuse,
Sobel micro-barb tangent-space normal map, and RGBA alpha-cutout individual feather sprite
atlas from macro studio feather photography into gitignored web/assets/models/textures/.
"""
import math
import os
import numpy as np
from PIL import Image, ImageFilter

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
TEX_DIR = os.path.join(ROOT, 'web', 'assets', 'models', 'textures')
os.makedirs(TEX_DIR, exist_ok=True)

ART_DIR = os.path.expanduser('~/.gemini/antigravity/brain/5b98bb04-c289-45af-b1e9-032512778b4c')
MACRO_SRC = os.path.join(ART_DIR, 'conure_plumage_macro_1796592335545.jpg')
SHEET_SRC = os.path.join(ART_DIR, 'conure_feather_sheet_1796592317978.jpg')


def make_normal_from_rgb(arr_f32, strength=2.6):
    """Compute crisp tangent-space OpenGL normal map from photographic feather luminance."""
    lum = 0.299 * arr_f32[..., 0] + 0.587 * arr_f32[..., 1] + 0.114 * arr_f32[..., 2]
    # Sobel derivatives with wrap-around X
    gx = (
        np.roll(lum, -1, axis=1) - np.roll(lum, 1, axis=1)
        + 0.5 * (np.roll(np.roll(lum, -1, axis=1), -1, axis=0) - np.roll(np.roll(lum, 1, axis=1), -1, axis=0))
        + 0.5 * (np.roll(np.roll(lum, -1, axis=1), 1, axis=0) - np.roll(np.roll(lum, 1, axis=1), 1, axis=0))
    )
    gy = (
        np.roll(lum, -1, axis=0) - np.roll(lum, 1, axis=0)
        + 0.5 * (np.roll(np.roll(lum, -1, axis=0), -1, axis=1) - np.roll(np.roll(lum, 1, axis=0), -1, axis=1))
        + 0.5 * (np.roll(np.roll(lum, -1, axis=0), 1, axis=1) - np.roll(np.roll(lum, 1, axis=0), 1, axis=1))
    )
    nx = -gx * strength
    ny = gy * strength
    nz = np.ones_like(nx)
    inv = 1.0 / np.sqrt(nx * nx + ny * ny + nz * nz + 1e-8)
    out = np.stack([(nx * inv * 0.5 + 0.5), (ny * inv * 0.5 + 0.5), (nz * inv * 0.5 + 0.5)], axis=-1)
    return np.clip(out * 255.0, 0, 255).astype(np.uint8)


def extract_feather_sprite(rgba_im, box, flip_up=True):
    """Extract a clean feathered vane sprite (trimming bare quill shaft), optionally flipped so tip points toward y=0."""
    crop = rgba_im.crop(box)
    if flip_up:
        # On conure_feathers_rgba.png, feathers point DOWN (quill at top, tip at bottom).
        # On conure_body_diff.jpg (glTF flipY=false: y=H is crown, y=0 is vent), downward on bird = UP on canvas (-Y)!
        crop = crop.transpose(Image.Transpose.FLIP_TOP_BOTTOM)
    return crop


def recolor_sprite(im, target_rgb, edge_rgb=None, edge_boost=0.0):
    """Preserve 100% of photographic micro-barbs, rachis & luminance contrast while grading to an anatomical plumage zone."""
    arr = np.asarray(im, dtype=np.float32) / 255.0
    rgb = arr[..., :3]
    a = arr[..., 3:4]
    lum = (0.299 * rgb[..., 0] + 0.587 * rgb[..., 1] + 0.114 * rgb[..., 2])[..., None]
    # Normalize luminance around mid-feather brightness ~0.46 so barbs stay crisp
    norm_l = np.clip(lum / 0.46, 0.12, 1.55)
    t_rgb = np.array(target_rgb, dtype=np.float32)[None, None, :] / 255.0
    out = np.clip(t_rgb * norm_l, 0.0, 1.0)
    if edge_rgb is not None and edge_boost > 0:
        # Preserve bright pale scalloped outer margin (where source luminance > 0.58)
        e_mask = np.clip((lum - 0.54) / 0.24, 0.0, 1.0) * edge_boost
        e_rgb = np.array(edge_rgb, dtype=np.float32)[None, None, :] / 255.0
        out = out * (1.0 - e_mask) + np.clip(e_rgb * (0.75 + 0.45 * lum), 0.0, 1.0) * e_mask
    out_u8 = np.concatenate([(out * 255.0).astype(np.uint8), (a * 255.0).astype(np.uint8)], axis=-1)
    return Image.fromarray(out_u8, mode='RGBA')


def build_body_atlas():
    """
    Shingle ~2,800 elongated real photographic RGBA macro feathers row-by-row from vent (y=0) to crown (y=H)
    with continuous anatomical color-grading per feather (ZERO hard region boundaries, ZERO fish-scale grid!),
    silky velvety head/back plumage, and authentic pale-buff scalloped Pyrrhura breast collar!
    """
    sheet_path = os.path.join(TEX_DIR, 'conure_feathers_rgba.png')
    if not os.path.exists(sheet_path):
        build_feather_sheet()
    sheet = Image.open(sheet_path).convert('RGBA')
    SW, SH = sheet.size

    # Extract slender, crisp-barbed feathered vanes (tip pointing UP on canvas = downward on 3D bird!)
    spr_velvet = extract_feather_sprite(sheet, (int(SW * 0.04), int(SH * 0.25), int(SW * 0.26), int(SH * 0.80)))
    spr_scallop = extract_feather_sprite(sheet, (int(SW * 0.31), int(SH * 0.25), int(SW * 0.51), int(SH * 0.84)))

    # Pre-normalize source sprites into luminance + alpha arrays for ultra-fast smooth per-feather tinting!
    def sprite_to_la(im):
        a = np.asarray(im, dtype=np.float32) / 255.0
        lum = 0.299 * a[..., 0] + 0.587 * a[..., 1] + 0.114 * a[..., 2]
        # Feather barb luminance normalized around 0.45 so every micro-barb & central shaft stays razor-sharp
        return np.clip(lum / 0.45, 0.16, 1.55), a[..., 3]

    vel_l, vel_a = sprite_to_la(spr_velvet)
    sca_l, sca_a = sprite_to_la(spr_scallop)
    # Pale outer scallop rim mask on Col 2 (strictly high-luminance buff margin)
    sca_rim = np.clip((sca_l - 1.12) / 0.38, 0.0, 1.0)

    def tint_feather(use_scallop, base_rgb, rim_rgb, rim_w, fw, fh):
        if use_scallop:
            l, a = sca_l, sca_a
            rgb = np.clip((np.array(base_rgb, dtype=np.float32) / 255.0)[None, None, :] * l[..., None], 0.0, 1.0)
            if rim_w > 0.02:
                rm = (sca_rim * rim_w)[..., None]
                rr = np.clip((np.array(rim_rgb, dtype=np.float32) / 255.0)[None, None, :] * (0.76 + 0.28 * l[..., None]), 0.0, 1.0)
                rgb = rgb * (1.0 - rm) + rr * rm
        else:
            l, a = vel_l, vel_a
            # Subtle soft silky tip brightening on natural contour feathers
            rgb = np.clip((np.array(base_rgb, dtype=np.float32) / 255.0)[None, None, :] * l[..., None], 0.0, 1.0)
        rgba = np.concatenate([(rgb * 255.0).astype(np.uint8), (a * 255.0).astype(np.uint8)[..., None]], axis=-1)
        return Image.fromarray(rgba).resize((fw, fh), Image.Resampling.LANCZOS)

    S = 1024
    yy, xx = np.mgrid[0:S, 0:S].astype(np.float32)
    vb_g = 1.0 - yy / S
    u_g = xx / S
    ang_g = u_g * 2.0 * math.pi
    front_g = np.clip(-np.cos(ang_g), 0.0, 1.0)
    side_g = np.abs(np.sin(ang_g))
    back_g = np.clip(np.cos(ang_g), 0.0, 1.0)

    # Cinnamon Green-Cheeked Conure authentic palette
    C_CROWN = np.array([134.0, 122.0, 106.0])
    C_CHEEK = np.array([116.0, 144.0, 82.0])
    C_OLIVE = np.array([104.0, 134.0, 62.0])
    C_BREAST_IN = np.array([128.0, 112.0, 90.0])
    C_BREAST_RIM = np.array([204.0, 190.0, 162.0])
    C_BELLY = np.array([148.0, 56.0, 46.0])

    # Smooth continuous undercoat so zero gaps ever appear between tiny feathers
    w_head_g = np.clip((0.255 - vb_g) / 0.095, 0.0, 1.0)
    w_head_g = w_head_g * w_head_g * (3.0 - 2.0 * w_head_g)
    w_cheek_g = np.clip(1.0 - np.abs(vb_g - 0.175) / 0.09, 0.0, 1.0) * np.clip((side_g - 0.34) / 0.44, 0.0, 1.0) * (1.0 - 0.45 * back_g) * w_head_g
    w_breast_g = np.clip(1.0 - np.abs(vb_g - 0.355) / 0.21, 0.0, 1.0) * np.power(front_g, 0.90) * (1.0 - w_head_g * 0.65)
    w_belly_g = np.power(np.clip((front_g - 0.46) / 0.54, 0.0, 1.0), 1.30) * np.power(np.clip(1.0 - np.abs(vb_g - 0.655) / 0.18, 0.0, 1.0), 1.35)

    base = np.broadcast_to(C_OLIVE * 0.72 / 255.0, (S, S, 3)).copy()
    base = base * (1.0 - w_breast_g[..., None]) + (C_BREAST_IN * 0.85 / 255.0) * w_breast_g[..., None]
    base = base * (1.0 - w_belly_g[..., None]) + (C_BELLY * 0.78 / 255.0) * w_belly_g[..., None]
    head_c = (C_CROWN * 0.80 / 255.0) * (1.0 - w_cheek_g[..., None] * 0.85) + (C_CHEEK * 0.80 / 255.0) * (w_cheek_g[..., None] * 0.85)
    base = base * (1.0 - w_head_g[..., None]) + head_c * w_head_g[..., None]

    canvas = Image.fromarray((np.clip(base * 255.0, 0, 255)).astype(np.uint8)).convert('RGBA')
    height_acc = np.zeros((S, S), dtype=np.float32)
    rng = np.random.default_rng(1815)

    def paste_wrap(dst, sprite, cx, cy, h_layer, shadow_k):
        sw, sh = sprite.size
        x0 = int(round(cx - sw * 0.5))
        y0 = int(round(cy - sh * 0.5))
        a_ch = sprite.split()[3]
        sh_im = None
        if shadow_k > 0.01:
            sh_im = Image.new('RGBA', (sw, sh), (18, 14, 10, 0))
            sh_im.putalpha(a_ch.point(lambda p: int(p * shadow_k)))
        for ox in (-S, 0, S):
            px = x0 + ox
            if px + sw < 0 or px >= S:
                continue
            if sh_im is not None:
                dst.alpha_composite(sh_im, (px, y0 - max(1, int(sh * 0.06))))
            dst.alpha_composite(sprite, (px, y0))
            ix0, ix1 = max(0, px), min(S, px + sw)
            iy0, iy1 = max(0, y0), min(S, y0 + sh)
            if ix1 > ix0 and iy1 > iy0:
                sa = np.asarray(a_ch, dtype=np.float32)[iy0 - y0:iy1 - y0, ix0 - px:ix1 - px] / 255.0
                v_ramp = np.linspace(0.65, 0.25, sh, dtype=np.float32)[iy0 - y0:iy1 - y0, None]
                height_acc[iy0:iy1, ix0:ix1] = height_acc[iy0:iy1, ix0:ix1] * (1.0 - sa) + (h_layer + 0.16 * v_ramp) * sa

    # Paint from VENT (vb=1.0, y=0) UP TO CROWN (vb=0.0, y=S) with organic jitter & continuous feather color blend!
    rows = 66
    for r_idx in range(rows - 1, -1, -1):
        vb = (r_idx + 0.5) / rows
        cy = (1.0 - vb) * S
        is_head = vb < 0.255
        # Dense tiny velvety head feathers; elongated sleek overlapping torso feathers
        n_cols = 52 if is_head else 36
        fw_base = (S / n_cols) * (1.82 if is_head else 2.05)
        fh_base = (S / rows) * (3.65 if is_head else 4.25)

        for c_idx in range(n_cols):
            u = ((c_idx + (r_idx % 2) * 0.5 + rng.uniform(-0.22, 0.22)) / n_cols) % 1.0
            cx = u * S
            cy_j = cy + rng.uniform(-5.5, 5.5)
            vb_f = np.clip(1.0 - cy_j / S, 0.0, 1.0)
            ang = u * 2.0 * math.pi
            front = max(0.0, -math.cos(ang))
            side = abs(math.sin(ang))
            back = max(0.0, math.cos(ang))

            # Smooth anatomical region weights for THIS individual feather
            wh = np.clip((0.255 - vb_f) / 0.09, 0.0, 1.0)
            wh = wh * wh * (3.0 - 2.0 * wh)
            wchk = np.clip(1.0 - abs(vb_f - 0.175) / 0.088, 0.0, 1.0) * np.clip((side - 0.34) / 0.42, 0.0, 1.0) * (1.0 - 0.45 * back) * wh
            wchk = (wchk ** 0.85)
            wbr = np.clip(1.0 - abs(vb_f - 0.355) / 0.19, 0.0, 1.0) * (front ** 0.92) * (1.0 - wh * 0.72)
            wbr = wbr * wbr * (3.0 - 2.0 * wbr)
            # Soft mottled maroon belly patch (smooth feather-by-feather blend!)
            wbel = (np.clip((front - 0.46) / 0.46, 0.0, 1.0) ** 1.35) * (np.clip(1.0 - abs(vb_f - 0.655) / 0.17, 0.0, 1.0) ** 1.30)
            wbel = np.clip(wbel * rng.uniform(0.72, 1.28), 0.0, 0.96)

            # Continuous natural feather color (zero checkerboard dots, subtle organic ±5% individual tint)
            col_f = C_OLIVE.copy()
            col_f = col_f * (1.0 - wbr) + C_BREAST_IN * wbr
            col_f = col_f * (1.0 - wbel) + C_BELLY * wbel
            head_f = C_CROWN * (1.0 - wchk * 0.92) + C_CHEEK * (wchk * 0.92)
            col_f = col_f * (1.0 - wh) + head_f * wh
            col_f = col_f * rng.uniform(0.93, 1.07)

            use_scallop = wbr > 0.22
            rim_w = float(np.clip(wbr * 1.12, 0.0, 0.95))
            # Plush velvety low shadow on head/back (0.07), slightly crisper scalloped chest (0.14)
            shadow_k = 0.065 + 0.085 * wbr

            sc = rng.uniform(0.90, 1.12)
            fw = max(12, int(round(fw_base * sc)))
            fh = max(20, int(round(fh_base * sc)))
            spr = tint_feather(use_scallop, col_f, C_BREAST_RIM, rim_w, fw, fh)

            rot = rng.uniform(-6.5, 6.5)
            if vb_f < 0.25 and side > 0.35:
                rot += (11.0 if math.sin(ang) > 0 else -11.0) * (1.0 - back)
            if abs(rot) > 1.2:
                spr = spr.rotate(rot, resample=Image.Resampling.BICUBIC, expand=True)

            paste_wrap(canvas, spr, cx, cy_j, h_layer=0.20 + 0.80 * (1.0 - vb_f), shadow_k=shadow_k)

    col = np.asarray(canvas.convert('RGB'), dtype=np.float32) / 255.0
    chin_ao = 1.0 - 0.10 * np.exp(-((vb_g - 0.23) / 0.04) ** 2) * front_g
    col = np.clip(col * chin_ao[..., None], 0.0, 1.0)

    diff_u8 = (col * 255.0).astype(np.uint8)
    Image.fromarray(diff_u8).save(os.path.join(TEX_DIR, 'conure_body_diff.jpg'), quality=94)

    # Fine micro-barb normal map (predominantly silky individual barb relief, very subtle macro step so zero fish-scale bumps!)
    lum = 0.299 * col[..., 0] + 0.587 * col[..., 1] + 0.114 * col[..., 2]
    h_comb = lum * 0.86 + height_acc * 0.14
    h_rgb = np.stack([h_comb, h_comb, h_comb], axis=-1)
    nor_u8 = make_normal_from_rgb(h_rgb, strength=2.6)
    Image.fromarray(nor_u8).save(os.path.join(TEX_DIR, 'conure_body_nor.jpg'), quality=92)
    print('BUILT: velvety seamless shingled conure_body_diff.jpg + conure_body_nor.jpg (1024x1024)')


def build_feather_sheet():
    src = Image.open(SHEET_SRC).convert('RGB').resize((1024, 1024), Image.Resampling.LANCZOS)
    arr = np.asarray(src, dtype=np.float32) / 255.0
    # Pure black #000000 background -> crisp, wispy barb-preserving alpha mask!
    # Max channel catches rich dark maroon/olive barbs cleanly while keeping black background strictly 0
    val = np.maximum(np.max(arr, axis=-1), 0.3 * arr[..., 0] + 0.59 * arr[..., 1] + 0.11 * arr[..., 2])
    alpha = np.clip((val - 0.055) / 0.115, 0.0, 1.0)
    # Slight smoothstep to keep crisp feather barb edges without dark halo
    alpha = alpha * alpha * (3.0 - 2.0 * alpha)
    # Boost slightly dark fringe pixels so alpha-cutout edges never show black bleed
    bright = np.where(alpha[..., None] > 0.05, np.clip(arr / np.maximum(alpha[..., None], 0.35), 0.0, 1.0), arr)
    rgb_clean = arr * 0.65 + bright * 0.35

    rgba = np.concatenate([(np.clip(rgb_clean * 255.0, 0, 255)).astype(np.uint8), (alpha * 255.0).astype(np.uint8)[..., None]], axis=-1)
    Image.fromarray(rgba, mode='RGBA').save(os.path.join(TEX_DIR, 'conure_feathers_rgba.png'), optimize=True)

    nor_u8 = make_normal_from_rgb(arr, strength=3.2)
    Image.fromarray(nor_u8).save(os.path.join(TEX_DIR, 'conure_feathers_nor.jpg'), quality=92)
    print('BUILT: conure_feathers_rgba.png + conure_feathers_nor.jpg (1024x1024)')


if __name__ == '__main__':
    build_body_atlas()
    build_feather_sheet()
