"""
Generate clean stylized 1024x1024 PBR texture maps (PNG) for Fred and Grimmy.
All textures are saved under blender_assets/textures/ so both Blender EEVEE lookdev
and future glTF 2.0 / Three.js exports share identical, crisp, portable image assets.
"""
import os
import math
import numpy as np
from PIL import Image, ImageDraw, ImageFilter

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
TEX_DIR = os.path.join(SCRIPT_DIR, "textures")
os.makedirs(TEX_DIR, exist_ok=True)

rng = np.random.default_rng(20261204)


def save_rgb(name, arr):
    arr = np.clip(arr, 0, 255).astype(np.uint8)
    path = os.path.join(TEX_DIR, name)
    Image.fromarray(arr, mode="RGB").save(path)
    return path


def save_gray(name, arr):
    arr = np.clip(arr, 0, 255).astype(np.uint8)
    path = os.path.join(TEX_DIR, name)
    Image.fromarray(arr, mode="L").save(path)
    return path


def smooth_noise(h, w, grid=16):
    base = rng.random((grid, grid), dtype=np.float32)
    img = Image.fromarray((base * 255).astype(np.uint8), mode="L").resize((w, h), Image.BICUBIC)
    return np.asarray(img, dtype=np.float32) / 255.0


def gen_denim():
    S = 1024
    y, x = np.mgrid[0:S, 0:S].astype(np.float32)
    # Classic diagonal 2x1 denim twill weave
    twill = 0.5 + 0.5 * np.sin((x + y * 1.15) * (2.0 * math.pi / 7.5))
    weft = 0.5 + 0.5 * np.sin((x - y * 0.15) * (2.0 * math.pi / 4.2))
    wash = 0.55 * smooth_noise(S, S, 10) + 0.30 * smooth_noise(S, S, 28) + 0.15 * smooth_noise(S, S, 80)
    fine = rng.normal(0.0, 0.035, (S, S)).astype(np.float32)

    # Rich Pixar indigo denim (#294B76 base with light pale twill flecks!)
    r = 36 + 18 * wash + 12 * twill * weft + 18 * fine
    g = 62 + 24 * wash + 15 * twill * weft + 22 * fine
    b = 98 + 30 * wash + 18 * twill * weft + 24 * fine
    save_rgb("fred_denim_albedo.png", np.stack([r, g, b], axis=-1))

    bump = 128 + 38 * (twill - 0.5) + 18 * (weft - 0.5) + 22 * (wash - 0.5)
    save_gray("fred_denim_bump.png", bump)


def gen_cloth_weave():
    S = 512
    y, x = np.mgrid[0:S, 0:S].astype(np.float32)
    warp = np.sin(x * (2.0 * math.pi / 5.0))
    weft = np.sin(y * (2.0 * math.pi / 5.0))
    n = smooth_noise(S, S, 24)
    bump = 128 + 26 * warp * weft + 14 * (n - 0.5)
    save_gray("cloth_weave_bump.png", bump)


def gen_fred_face_overlay():
    """
    Front-projected stylized Pixar face skin texture for Fred (1024x1024):
    Maps world X in [-0.21, +0.21] -> U [0..1], Z in [1.08, 1.50] -> V [0..1] (V=0 bottom, V=1 top).
    Includes warm peach skin, subtle nose/cheek Pixar blush, soft freckles, rosy lip tint!
    """
    S = 1024
    # Base warm luminous peach skin (#E7A98B)
    img = Image.new("RGB", (S, S), (231, 169, 139))
    draw = ImageDraw.Draw(img, "RGBA")

    def xz_to_px(x_m, z_m):
        u = (x_m + 0.21) / 0.42
        v = (z_m - 1.08) / 0.42
        return (u * S, (1.0 - v) * S)

    # Soft rosy Pixar cheek blush & nose tip warmth
    blush = Image.new("RGBA", (S, S), (0, 0, 0, 0))
    bd = ImageDraw.Draw(blush)
    for cx_m, cz_m, rx_m, rz_m, alpha in [
        (-0.088, 1.226, 0.055, 0.036, 78),   # Left cheek warmth
        (0.088,  1.226, 0.055, 0.036, 78),   # Right cheek warmth
        (0.000,  1.244, 0.034, 0.024, 92),   # Nose tip & bridge warmth
        (-0.066, 1.286, 0.048, 0.038, 42),   # Subtle warm eyelid shadow
        (0.066,  1.286, 0.048, 0.038, 42),
    ]:
        x0, y1 = xz_to_px(cx_m - rx_m, cz_m - rz_m)
        x1, y0 = xz_to_px(cx_m + rx_m, cz_m + rz_m)
        bd.ellipse([x0, y0, x1, y1], fill=(218, 108, 86, alpha))

    # Subtle warmer rosy lip tint around mouth (Z ~ 1.174)
    lx0, ly1 = xz_to_px(-0.058, 1.148)
    lx1, ly0 = xz_to_px(0.058, 1.198)
    bd.ellipse([lx0, ly0, lx1, ly1], fill=(198, 114, 98, 65))
    blush = blush.filter(ImageFilter.GaussianBlur(radius=28))
    img = Image.alpha_composite(img.convert("RGBA"), blush)

    # Cute Pixar freckles scattered symmetrically across cheeks & nose bridge (like fred_turnaround.jpg!)
    freck = Image.new("RGBA", (S, S), (0, 0, 0, 0))
    fd = ImageDraw.Draw(freck)
    freckle_coords = [
        # Nose bridge
        (-0.016, 1.242, 3.0), (0.002, 1.247, 2.8), (0.018, 1.240, 3.0),
        (-0.008, 1.235, 2.4), (0.011, 1.234, 2.5),
        # Viewer-left cheek (above/around band-aid)
        (-0.052, 1.238, 3.2), (-0.068, 1.242, 3.5), (-0.082, 1.234, 3.0),
        (-0.060, 1.226, 2.8), (-0.092, 1.244, 2.6), (-0.046, 1.224, 2.5),
        # Viewer-right cheek
        (0.050, 1.236, 3.2), (0.066, 1.241, 3.5), (0.080, 1.232, 3.0),
        (0.058, 1.224, 2.8), (0.094, 1.242, 2.7), (0.072, 1.218, 2.9),
        (0.044, 1.222, 2.4), (0.088, 1.222, 2.6), (0.104, 1.232, 2.4),
    ]
    for fx, fz, fr in freckle_coords:
        px, py = xz_to_px(fx, fz)
        fd.ellipse([px - fr, py - fr, px + fr, py + fr], fill=(154, 86, 56, 138))
    freck = freck.filter(ImageFilter.GaussianBlur(radius=1.4))
    img = Image.alpha_composite(img, freck).convert("RGB")

    # Add ultra-subtle skin micro-variation faded to pure base peach at canvas edges (ZERO UV border seam!)
    arr = np.asarray(img, dtype=np.float32)
    n = smooth_noise(S, S, 48)
    yy, xx = np.mgrid[0:S, 0:S].astype(np.float32) / S
    edge_fade = np.clip(np.minimum(np.minimum(xx, 1.0 - xx), np.minimum(yy, 1.0 - yy)) / 0.12, 0.0, 1.0)
    arr += (n[:, :, None] - 0.5) * 5.0 * edge_fade[:, :, None]
    base_rgb = np.array([231.0, 169.0, 139.0], dtype=np.float32)
    arr = arr * edge_fade[:, :, None] + base_rgb * (1.0 - edge_fade[:, :, None])
    save_rgb("fred_face_skin.png", arr)


def periodic_noise(S, freqs=(2, 4, 9, 18)):
    """100% seamlessly tileable multi-octave organic texture noise (zero UV tile seams!)."""
    y, x = np.mgrid[0:S, 0:S].astype(np.float32) * (2.0 * math.pi / S)
    acc = np.zeros((S, S), dtype=np.float32)
    w_sum = 0.0
    for idx, f in enumerate(freqs):
        w = 1.0 / (1.0 + idx * 0.85)
        for _ in range(3):
            kx = int(rng.integers(-f, f + 1))
            ky = int(rng.integers(-f, f + 1))
            if kx == 0 and ky == 0:
                kx = f
            ph = float(rng.uniform(0.0, 2.0 * math.pi))
            acc += w * np.sin(kx * x + ky * y + ph)
            w_sum += w
    acc = (acc / max(1e-5, w_sum)) * 0.5 + 0.5
    return np.clip(acc, 0.0, 1.0)


def gen_grimmy_wool():
    S = 1024
    y, x = np.mgrid[0:S, 0:S].astype(np.float32)
    weave = 0.5 + 0.5 * np.sin(x * (2.0 * math.pi / 4.0)) * np.sin(y * (2.0 * math.pi / 4.0))
    mottle = periodic_noise(S, freqs=(2, 5, 11, 22))
    # Moody rich dark gothic plum-charcoal wool matching grimmy_turnaround.jpg (#3C2F47 base -> #241B2D shadows!)
    r = 40 + 22 * mottle + 5 * weave
    g = 31 + 17 * mottle + 4 * weave
    b = 50 + 26 * mottle + 6 * weave
    save_rgb("grimmy_wool_albedo.png", np.stack([r, g, b], axis=-1))

    bump = 128 + 28 * (weave - 0.5) + 26 * (mottle - 0.5)
    save_gray("grimmy_wool_bump.png", bump)


def gen_grimmy_wood():
    S = 1024
    y, x = np.mgrid[0:S, 0:S].astype(np.float32)
    warp = smooth_noise(S, S, 12) * 32.0
    grain = 0.5 + 0.5 * np.sin((x + warp) * (2.0 * math.pi / 38.0) + 0.4 * np.sin(y * 0.02))
    streak = smooth_noise(S, S, 64)
    # Aged gothic dark walnut bark (#523D30 -> #2C2018)
    r = 48 + 34 * grain + 16 * streak
    g = 37 + 26 * grain + 12 * streak
    b = 30 + 19 * grain + 10 * streak
    save_rgb("grimmy_wood_albedo.png", np.stack([r, g, b], axis=-1))
    save_gray("grimmy_wood_bump.png", 128 + 56 * (grain - 0.5) + 26 * (streak - 0.5))


def gen_grimmy_steel():
    S = 1024
    y, x = np.mgrid[0:S, 0:S].astype(np.float32)
    # Brushed steel streaks + faint battle patina
    brush = smooth_noise(S, S, 48)
    fine_x = np.asarray(
        Image.fromarray((rng.random((64, 512)) * 255).astype(np.uint8), mode="L").resize((S, S), Image.BILINEAR),
        dtype=np.float32,
    ) / 255.0
    mottle = smooth_noise(S, S, 14)
    base = 166 + 34 * mottle + 24 * fine_x + 12 * (brush - 0.5)
    r = base * 0.96
    g = base * 0.99
    b = base * 1.04
    save_rgb("grimmy_steel_albedo.png", np.stack([r, g, b], axis=-1))
    rough = 48 + 42 * (1.0 - mottle) + 28 * (1.0 - fine_x)
    save_gray("grimmy_steel_rough.png", rough)


def gen_grimmy_bone():
    S = 512
    m = 0.55 * smooth_noise(S, S, 10) + 0.30 * smooth_noise(S, S, 28) + 0.15 * smooth_noise(S, S, 72)
    # Warm aged ivory bone (#DFD5B8)
    r = 205 + 26 * m
    g = 195 + 25 * m
    b = 165 + 24 * m
    save_rgb("grimmy_bone_albedo.png", np.stack([r, g, b], axis=-1))
    save_gray("grimmy_bone_bump.png", 128 + 38 * (m - 0.5))


def gen_fred_iris():
    """512x512 Pixar stylized radial emerald-green iris seamlessly blended into pure white sclera (ZERO polygon stairstep!)."""
    S = 512
    y, x = np.mgrid[0:S, 0:S].astype(np.float32)
    dx = (x - S * 0.5) / (S * 0.5)
    dy = (y - S * 0.5) / (S * 0.5)
    r = np.hypot(dx, dy)
    ang = np.arctan2(dy, dx)

    # Radial iris fiber streaks inside r <= 0.72; smooth anti-aliased transition to sclera white!
    R_IRIS = 0.72
    R_PUPIL = 0.34
    rn = r / R_IRIS

    fibers = (
        0.5
        + 0.24 * np.sin(ang * 28.0 + 1.2 * np.sin(rn * 14.0))
        + 0.14 * np.sin(ang * 50.0 - 2.0 * rn)
        + 0.10 * np.cos(ang * 15.0)
    )
    # Bright luminous emerald lower bounce crescent (classic Pixar animated eye appeal!)
    lower_glow = np.clip((dy / R_IRIS + 0.18) * 1.15, 0.0, 1.0) * np.exp(-((rn - 0.58) / 0.24) ** 2)
    limbal = np.clip((rn - 0.78) / 0.20, 0.0, 1.0)
    pupil_mask = np.clip((R_PUPIL - r) / 0.028, 0.0, 1.0)
    sclera_mask = np.clip((r - (R_IRIS - 0.02)) / 0.035, 0.0, 1.0)

    # Rich vibrant emerald-green (#1E8E3A -> #46DA58 lower glow -> #093212 crisp dark limbal ring!)
    ir = 20 + 32 * fibers * (1.0 - limbal) + 42 * lower_glow
    ig = 108 + 60 * fibers * (1.0 - limbal) + 74 * lower_glow
    ib = 34 + 22 * fibers * (1.0 - limbal) + 30 * lower_glow

    ir = ir * (1.0 - 0.78 * limbal) * (1.0 - 0.97 * pupil_mask)
    ig = ig * (1.0 - 0.70 * limbal) * (1.0 - 0.97 * pupil_mask)
    ib = ib * (1.0 - 0.74 * limbal) * (1.0 - 0.97 * pupil_mask)

    # Blend seamlessly out into smooth glossy sclera off-white (246, 246, 244)
    cr = ir * (1.0 - sclera_mask) + 246.0 * sclera_mask
    cg = ig * (1.0 - sclera_mask) + 246.0 * sclera_mask
    cb = ib * (1.0 - sclera_mask) + 244.0 * sclera_mask

    # Soft upper-eyelid ambient occlusion shadow across top of eye (eliminates startled stare!)
    lid_shade = 1.0 - 0.22 * np.clip((-dy - 0.35) / 0.55, 0.0, 1.0)
    cr *= lid_shade
    cg *= lid_shade
    cb *= lid_shade

    # Crisp dual Pixar studio catchlights (upper-left hero glint + small lower-right bounce glint)
    glint1 = np.exp(-(((dx + 0.20) / 0.095) ** 2 + ((dy + 0.22) / 0.095) ** 2) * 2.8)
    glint2 = np.exp(-(((dx - 0.18) / 0.050) ** 2 + ((dy - 0.16) / 0.050) ** 2) * 3.2) * 0.55
    g_add = np.clip(glint1 + glint2, 0.0, 1.0) * 245.0
    cr = np.clip(cr + g_add, 0, 255)
    cg = np.clip(cg + g_add, 0, 255)
    cb = np.clip(cb + g_add, 0, 255)

    save_rgb("fred_iris_emerald.png", np.stack([cr, cg, cb], axis=-1))


if __name__ == "__main__":
    gen_denim()
    gen_cloth_weave()
    gen_fred_face_overlay()
    gen_fred_iris()
    gen_grimmy_wool()
    gen_grimmy_wood()
    gen_grimmy_steel()
    gen_grimmy_bone()
    print("TEXTURES_GENERATED:", sorted(os.listdir(TEX_DIR)))
