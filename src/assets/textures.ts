import * as THREE from 'three';
import type { SceneryDefinition } from '../world/sceneryCatalog';

export interface ProceduralTexturePack {
  manorFloor: THREE.CanvasTexture;
  manorFloorBump: THREE.CanvasTexture;
  manorWall: THREE.CanvasTexture;
  manorWallBump: THREE.CanvasTexture;
  cavesFloor: THREE.CanvasTexture;
  cavesFloorBump: THREE.CanvasTexture;
  cavesWall: THREE.CanvasTexture;
  cavesWallBump: THREE.CanvasTexture;
  lavaTex: THREE.CanvasTexture;
  stakesFloor: THREE.CanvasTexture;
  stakesFloorBump: THREE.CanvasTexture;
  stakesWall: THREE.CanvasTexture;
  stakesWallBump: THREE.CanvasTexture;
  trialsFloor: THREE.CanvasTexture;
  trialsFloorBump: THREE.CanvasTexture;
  trialsWall: THREE.CanvasTexture;
  trialsWallBump: THREE.CanvasTexture;
  boostTex: THREE.CanvasTexture;
  hazardStripTex: THREE.CanvasTexture;
  jumpPadTex: THREE.CanvasTexture;
  woodBeam: THREE.CanvasTexture;
  woodBeamBump: THREE.CanvasTexture;
  ironMetal: THREE.CanvasTexture;
  ironMetalBump: THREE.CanvasTexture;
}

function hash2D(a: number, b: number, seed: number): number {
  let n = Math.imul(a + 374761393, 668265263) ^ Math.imul(b + 1274126177, 2246822519) ^ Math.imul(seed, 3266489917);
  n = Math.imul(n ^ (n >>> 13), 1274126177);
  return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
}

/** Periodic low-frequency material variation; generated once, with no per-frame work. */
function drawSurfaceGrain(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  seed: number,
  isBump = false
): void {
  const field = new Float32Array(w * h);
  for (const [cells, weight] of [[4, 0.55], [16, 0.3], [64, 0.15]] as const) {
    const stepX = w / cells;
    const stepY = h / cells;
    const lattice = new Float32Array((cells + 1) * (cells + 1));
    for (let gy = 0; gy <= cells; gy++) {
      for (let gx = 0; gx <= cells; gx++) {
        lattice[gy * (cells + 1) + gx] = hash2D(gx % cells, gy % cells, seed + cells) * 2 - 1;
      }
    }
    for (let y = 0; y < h; y++) {
      const gy = Math.floor(y / stepY);
      const fy = y / stepY - gy;
      const sy = fy * fy * (3 - 2 * fy);
      const row = gy * (cells + 1);
      for (let x = 0; x < w; x++) {
        const gx = Math.floor(x / stepX);
        const fx = x / stepX - gx;
        const sx = fx * fx * (3 - 2 * fx);
        const a = lattice[row + gx] * (1 - sx) + lattice[row + gx + 1] * sx;
        const b = lattice[row + cells + 1 + gx] * (1 - sx) + lattice[row + cells + 2 + gx] * sx;
        field[y * w + x] += (a * (1 - sy) + b * sy) * weight;
      }
    }
  }

  const image = ctx.getImageData(0, 0, w, h);
  const pixels = image.data;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      const pore = hash2D(x, y, seed + 919);
      const variation = field[i] * (isBump ? 23 : 18) + (pore - 0.5) * (isBump ? 7 : 4);
      const pit = pore < 0.018 ? (isBump ? -19 : -10) : 0;
      // Restrained grain survives nearby inspection; mipmaps average it away at distance.
      pixels[i * 4] += variation + pit;
      pixels[i * 4 + 1] += variation + pit;
      pixels[i * 4 + 2] += variation + pit;
    }
  }
  ctx.putImageData(image, 0, 0);
}

function makeCanvasTex(
  w: number,
  h: number,
  draw: (ctx: CanvasRenderingContext2D, w: number, h: number) => void,
  repeatX = 1,
  repeatY = 1,
  isLinear = false,
  clamp = false
): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  draw(ctx, w, h);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = isLinear ? THREE.NoColorSpace : THREE.SRGBColorSpace;
  tex.wrapS = clamp ? THREE.ClampToEdgeWrapping : THREE.RepeatWrapping;
  tex.wrapT = clamp ? THREE.ClampToEdgeWrapping : THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.anisotropy = 8;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.needsUpdate = true;
  return tex;
}

interface StoneCourseOptions {
  rows: number;
  cols: number;
  seed: number;
  mortarColor: string;
  mortarAoColor: string;
  bevelLight: string;
  bevelShadow: string;
  grainLight: string;
  grainDark: string;
  crackColor: string;
  weatherColor?: string;
  isBump?: boolean;
  colorAt: (wr: number, wc: number, hVal: number) => string;
}

function drawStoneCourse(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  opts: StoneCourseOptions
): void {
  const { rows, cols, seed, mortarColor, mortarAoColor, bevelLight, bevelShadow, grainLight, grainDark, crackColor, weatherColor, isBump, colorAt } = opts;
  const rh = h / rows;
  const cw = w / cols;
  const gap = 1.5;

  ctx.fillStyle = mortarColor;
  ctx.fillRect(0, 0, w, h);

  // Wrapped irregular joints avoid the identical, bright outlined bricks of a toy facade.
  for (let r = -1; r <= rows; r++) {
    const wr = ((r % rows) + rows) % rows;
    const off = (wr % 2) * (cw * 0.5) + (hash2D(wr, 3, seed + 7) - 0.5) * cw * 0.2;
    for (let c = -1; c <= cols; c++) {
      const wc = ((c % cols) + cols) % cols;
      const h0 = hash2D(wr, wc, seed);
      const h1 = hash2D(wr, wc, seed + 17);
      const h2 = hash2D(wr, wc, seed + 53);

      const nextCol = (wc + 1) % cols;
      const nextRow = (wr + 1) % rows;
      const x = c * cw + off + (hash2D(wr, wc, seed + 29) - 0.5) * cw * 0.15 + gap;
      const y = r * rh + (hash2D(wr, 0, seed + 31) - 0.5) * rh * 0.14 + gap;
      const x1 = (c + 1) * cw + off + (hash2D(wr, nextCol, seed + 29) - 0.5) * cw * 0.15 - gap;
      const y1 = (r + 1) * rh + (hash2D(nextRow, 0, seed + 31) - 0.5) * rh * 0.14 - gap;
      const bw = x1 - x;
      const bh = y1 - y;
      const chip = 1.1 + h1 * Math.min(4.8, bh * 0.11);

      ctx.save();
      ctx.beginPath();
      ctx.moveTo(x + chip, y);
      ctx.lineTo(x1 - chip * h0, y + 0.6);
      ctx.lineTo(x1, y + chip);
      ctx.lineTo(x1 - 0.8, y1 - chip * 0.7);
      ctx.lineTo(x1 - chip, y1);
      ctx.lineTo(x + chip * h2, y1 - 0.4);
      ctx.lineTo(x, y1 - chip);
      ctx.lineTo(x + 0.7, y + chip * 0.8);
      ctx.closePath();
      ctx.fillStyle = mortarAoColor;
      ctx.lineWidth = 1.3;
      ctx.strokeStyle = mortarAoColor;
      ctx.stroke();

      ctx.fillStyle = colorAt(wr, wc, h0);
      ctx.fill();
      ctx.clip();

      // Broad mineral deposits and damp patches, not baked directional lighting.
      for (let patch = 0; patch < 3; patch++) {
        const px = x + hash2D(wr * 5 + patch, wc, seed + 61) * bw;
        const py = y + hash2D(wr, wc * 5 + patch, seed + 67) * bh;
        const radius = bh * (0.35 + hash2D(wr + patch, wc, seed + 71) * 0.8);
        const cloud = ctx.createRadialGradient(px, py, 0, px, py, radius);
        cloud.addColorStop(0, isBump
          ? patch === 0 ? 'rgba(32, 32, 32, 0.07)' : 'rgba(224, 224, 224, 0.06)'
          : patch === 0 ? 'rgba(24, 25, 22, 0.09)' : 'rgba(214, 209, 189, 0.07)');
        cloud.addColorStop(1, 'rgba(0, 0, 0, 0)');
        ctx.fillStyle = cloud;
        ctx.fillRect(x, y, bw, bh);
      }

      // Subtle edge weathering / moss / soot pooling along lower & corner mortar edges
      if (weatherColor && h1 > 0.36) {
        const stainX = x + bw * (0.1 + h0 * 0.65);
        const wg = ctx.createRadialGradient(stainX, y1, 1, stainX, y1, bh * (0.5 + h2));
        wg.addColorStop(0, 'rgba(0,0,0,0)');
        wg.addColorStop(1, weatherColor);
        ctx.fillStyle = wg;
        ctx.fillRect(x, y + bh * 0.55, bw, bh * 0.45);
      }

      // Deterministic mineral grain flecks kept strictly inside stone margins
      const speckCount = 20;
      for (let s = 0; s < speckCount; s++) {
        const sx = x + 4 + hash2D(wr * 13 + s, wc * 7 + 3, seed + 101) * Math.max(4, bw - 8);
        const sy = y + 4 + hash2D(wr * 5 + 1, wc * 11 + s, seed + 211) * Math.max(4, bh - 8);
        const sw = 0.5 + hash2D(wr + s, wc, seed + 307) * 1.5;
        const sh = 0.4 + hash2D(wr, wc + s, seed + 401) * 1.2;
        ctx.fillStyle = (s & 1) === 0 ? grainLight : grainDark;
        ctx.fillRect(sx, sy, sw, sh);
      }

      // Occasional hairline fracture across individual stone blocks (matching albedo & bump)
      if (h2 > 0.78) {
        const cx0 = x + bw * (0.2 + 0.45 * h0);
        const cy0 = y + 3;
        const cxMid = cx0 + (h1 - 0.5) * bw * 0.32;
        const cyMid = y + bh * (0.45 + 0.2 * h0);
        const cx1 = cxMid + (h2 - 0.75) * bw * 0.35;
        const cy1 = y + bh - 3;
        ctx.strokeStyle = crackColor;
        ctx.lineWidth = isBump ? 1.2 : 0.7;
        ctx.beginPath();
        ctx.moveTo(cx0, cy0);
        ctx.lineTo(cxMid, cyMid);
        ctx.lineTo(cx1, cy1);
        ctx.stroke();
      }

      // Broken narrow wear marks keep edge relief without a uniform luminous outline.
      ctx.globalAlpha = isBump ? 0.48 : 0.3;
      ctx.strokeStyle = bevelLight;
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(x + chip, y + 1.1);
      ctx.lineTo(x + bw * (0.4 + h2 * 0.3), y + 1.1);
      ctx.stroke();
      ctx.strokeStyle = bevelShadow;
      ctx.beginPath();
      ctx.moveTo(x + bw * h0 * 0.3, y1 - 0.8);
      ctx.lineTo(x1 - chip * 1.5, y1 - 0.8);
      ctx.stroke();
      ctx.restore();
    }
  }
  drawSurfaceGrain(ctx, w, h, seed, isBump);
}

function drawRoyalCarpetRunner(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  leftFrac: number,
  rightFrac: number,
  baseEdgeRgb: string,
  baseMidRgb: string,
  diamondRgb: string,
  goldHex: string
): void {
  const x0 = w * leftFrac;
  const cw = w * (rightFrac - leftFrac);

  // Subtle drop shadow cast by carpet hem onto stone causeway
  ctx.fillStyle = 'rgba(6, 4, 14, 0.44)';
  ctx.fillRect(x0 - 5, 0, 5, h);
  ctx.fillRect(x0 + cw, 0, 5, h);

  // Oxblood/forest-dyed wool: route contrast comes from pigment, not a glowing stripe.
  const cGrad = ctx.createLinearGradient(x0, 0, x0 + cw, 0);
  cGrad.addColorStop(0, baseEdgeRgb);
  cGrad.addColorStop(0.22, baseMidRgb);
  cGrad.addColorStop(0.5, baseMidRgb);
  cGrad.addColorStop(0.78, baseMidRgb);
  cGrad.addColorStop(1, baseEdgeRgb);
  ctx.fillStyle = cGrad;
  ctx.fillRect(x0, 0, cw, h);

  // Fine velvet weave cross-texture (wraps every 16px across 512px)
  ctx.fillStyle = 'rgba(255, 210, 210, 0.05)';
  for (let y = 0; y < h; y += 16) {
    ctx.fillRect(x0 + 10, y, cw - 20, 2);
  }
  ctx.fillStyle = 'rgba(20, 4, 8, 0.14)';
  for (let y = 8; y < h; y += 16) {
    ctx.fillRect(x0 + 10, y, cw - 20, 2);
  }

  // Seamless gothic diamond & quatrefoil filigree motifs (step 64 divides 512 cleanly)
  for (let y = 0; y < h; y += 64) {
    const cy = y + 32;
    const cx = w * 0.5;
    ctx.fillStyle = diamondRgb;
    ctx.beginPath();
    ctx.moveTo(cx, cy - 22);
    ctx.lineTo(cx + cw * 0.17, cy);
    ctx.lineTo(cx, cy + 22);
    ctx.lineTo(cx - cw * 0.17, cy);
    ctx.closePath();
    ctx.fill();

    ctx.strokeStyle = 'rgba(186, 164, 109, 0.3)';
    ctx.lineWidth = 1.6;
    ctx.stroke();

    ctx.fillStyle = 'rgba(190, 169, 113, 0.3)';
    ctx.beginPath();
    ctx.moveTo(cx, cy - 7);
    ctx.lineTo(cx + 7, cy);
    ctx.lineTo(cx, cy + 7);
    ctx.lineTo(cx - 7, cy);
    ctx.closePath();
    ctx.fill();
  }

  // Double gold piping + dark inner stitch borders
  ctx.fillStyle = 'rgba(30, 8, 14, 0.68)';
  ctx.fillRect(x0 + 7, 0, 3, h);
  ctx.fillRect(x0 + cw - 10, 0, 3, h);

  ctx.fillStyle = goldHex;
  ctx.fillRect(x0 - 2, 0, 7, h);
  ctx.fillRect(x0 + cw - 5, 0, 7, h);
  ctx.fillStyle = 'rgba(219, 204, 163, 0.2)';
  ctx.fillRect(x0, 0, 2, h);
  ctx.fillRect(x0 + cw - 3, 0, 2, h);

  ctx.save();
  ctx.beginPath();
  ctx.rect(x0, 0, cw, h);
  ctx.clip();
  // Scuffed pile and small missing stitches break the repeated perfect ornament.
  for (let i = 0; i < 60; i++) {
    const px = x0 + hash2D(i, 1, 191) * cw;
    const py = hash2D(i, 2, 197) * h;
    const radius = 3 + hash2D(i, 3, 199) * 13;
    for (const oy of [-h, 0, h]) {
      const faded = ctx.createRadialGradient(px, py + oy, 0, px, py + oy, radius);
      faded.addColorStop(0, 'rgba(178, 154, 119, 0.1)');
      faded.addColorStop(1, 'rgba(178, 154, 119, 0)');
      ctx.fillStyle = faded;
      ctx.fillRect(px - radius, py + oy - radius, radius * 2, radius * 2);
    }
  }
  for (let i = 0; i < 900; i++) {
    const px = x0 + hash2D(i, 5, 211) * cw;
    const py = hash2D(i, 7, 223) * h;
    ctx.fillStyle = i % 3 === 0 ? 'rgba(213, 190, 159, 0.07)' : 'rgba(37, 25, 21, 0.12)';
    ctx.fillRect(px, py, 0.7, 1.2 + hash2D(i, 9, 227) * 2);
  }
  ctx.restore();
}

/** Bake once on first use. Reuse the source flagstones, UV repeat and bump map. */
export function createSceneryFloor(source: THREE.CanvasTexture, scenery: SceneryDefinition): THREE.CanvasTexture {
  const [edge, center, trim] = scenery.runner;
  const left = scenery.world === 'manor' ? 0.345 : 0.34;
  return makeCanvasTex(512, 512, (ctx, w, h) => {
    ctx.drawImage(source.image, 0, 0, w, h);
    drawRoyalCarpetRunner(ctx, w, h, left, 1 - left, edge, center, trim + '26', trim);
    // Inlaid borders repeat in both directions, including across the short landing slabs.
    ctx.fillStyle = trim;
    for (const x of [w * left + 15, w * (1 - left) - 15]) {
      ctx.fillRect(x - 1, 0, 2, h);
      for (let y = 32; y < h; y += 64) {
        ctx.beginPath();
        ctx.moveTo(x, y - 11);
        ctx.lineTo(x + 5, y);
        ctx.lineTo(x, y + 11);
        ctx.lineTo(x - 5, y);
        ctx.fill();
      }
    }
    // Flank the run with a shallow contact shadow at both outside edges.
    const shade = ctx.createLinearGradient(0, 0, w, 0);
    for (const offset of [0, 0.15, 0.85, 1]) {
      shade.addColorStop(offset, offset === 0 || offset === 1 ? '#140f295c' : '#140f2900');
    }
    ctx.fillStyle = shade;
    ctx.fillRect(0, 0, w, h);
  }, source.repeat.x, source.repeat.y);
}

function drawWallGripCourses(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  bandColor: string,
  cleatColor: string,
  corniceColor: string,
  isBump = false
): void {
  // Upper sculpted cornice molding with repeating dentil blocks (wraps every 32px across 512px)
  ctx.fillStyle = isBump ? 'rgba(65, 65, 65, 0.35)' : 'rgba(39, 40, 35, 0.32)';
  ctx.fillRect(0, h * 0.08 + 11, w, 5);
  ctx.fillStyle = corniceColor;
  ctx.fillRect(0, h * 0.08, w, 12);
  ctx.fillStyle = isBump ? 'rgba(227, 227, 227, 0.08)' : 'rgba(227, 224, 211, 0.08)';
  ctx.fillRect(0, h * 0.08, w, 2.5);
  for (let x = 0; x < w; x += 32) {
    ctx.fillStyle = corniceColor;
    ctx.fillRect(x + 6, h * 0.08 + 12, 14, 5);
  }

  // Dual wall-climb grip courses with recessed stone channel, rail & forged bracket cleats
  for (const frac of [0.28, 0.56]) {
    const gy = h * frac;
    ctx.fillStyle = isBump ? 'rgba(65, 65, 65, 0.35)' : 'rgba(39, 40, 35, 0.42)';
    ctx.fillRect(0, gy - 5, w, 24);
    ctx.fillStyle = bandColor;
    ctx.fillRect(0, gy, w, 13);
    ctx.fillStyle = isBump ? 'rgba(227, 227, 227, 0.08)' : 'rgba(227, 224, 211, 0.08)';
    ctx.fillRect(0, gy, w, 2.5);
    ctx.fillStyle = isBump ? 'rgba(32, 32, 32, 0.22)' : 'rgba(25, 28, 24, 0.22)';
    ctx.fillRect(0, gy + 11, w, 2.5);

    for (let x = 0; x < w; x += 64) {
      ctx.fillStyle = isBump ? 'rgba(65, 65, 65, 0.35)' : 'rgba(39, 40, 35, 0.38)';
      ctx.fillRect(x + 12, gy - 4, 28, 10);
      ctx.fillStyle = cleatColor;
      ctx.fillRect(x + 14, gy - 3, 24, 7);
    }
  }
}

function drawMagmaFissurePath(ctx: CanvasRenderingContext2D, pts: [number, number][]): void {
  ctx.beginPath();
  ctx.moveTo(pts[0][0], pts[0][1]);
  for (let i = 1; i < pts.length; i++) {
    ctx.lineTo(pts[i][0], pts[i][1]);
  }
}

function drawWoodPlanksCanvas(ctx: CanvasRenderingContext2D, w: number, h: number, isBump: boolean): void {
  const planks = 4;
  const pw = w / planks;
  ctx.fillStyle = isBump ? '#181818' : '#24140a';
  ctx.fillRect(0, 0, w, h);

  for (let p = 0; p < planks; p++) {
    const x0 = p * pw + 2;
    const bw = pw - 4;
    const hVal = hash2D(p, 7, 91);
    if (isBump) {
      const base = Math.round(168 + hVal * 32);
      ctx.fillStyle = `rgb(${base}, ${base}, ${base})`;
    } else {
      const r = Math.round(105 + hVal * 22);
      const g = Math.round(83 + hVal * 17);
      const b = Math.round(59 + hVal * 13);
      ctx.fillStyle = `rgb(${r}, ${g}, ${b})`;
    }
    ctx.fillRect(x0, 0, bw, h);

    // Seamless vertical wood grain fibers (y=0 matches y=h via integer harmonic sine waves)
    for (let s = 0; s < 14; s++) {
      const gx = x0 + 4 + ((s + 0.5) / 14) * (bw - 8);
      const amp = 1.6 + hash2D(p, s, 31) * 2.2;
      const freq = 1 + (s % 2);
      const phase = hash2D(p, s, 77) * Math.PI * 2;
      ctx.strokeStyle = isBump
        ? s % 3 === 0
          ? 'rgba(70, 70, 70, 0.55)'
          : 'rgba(232, 232, 232, 0.35)'
        : s % 3 === 0
        ? 'rgba(48, 24, 10, 0.38)'
        : 'rgba(182, 128, 78, 0.24)';
      ctx.lineWidth = s % 4 === 0 ? 1.8 : 1.0;
      ctx.beginPath();
      for (let y = 0; y <= h; y += 8) {
        const dx = Math.sin((y / h) * Math.PI * 2 * freq + phase) * amp;
        if (y === 0) ctx.moveTo(gx + dx, y);
        else ctx.lineTo(gx + dx, y);
      }
      ctx.stroke();
    }

    // Subtle plank bevels
    ctx.fillStyle = isBump ? '#e4e4e4' : 'rgba(232, 182, 128, 0.16)';
    ctx.fillRect(x0, 0, 2, h);
    ctx.fillStyle = isBump ? '#505050' : 'rgba(24, 10, 4, 0.42)';
    ctx.fillRect(x0 + bw - 2, 0, 2, h);
  }

  // Subtle horizontal iron nail studs along wrapping cross-batten line
  for (let p = 0; p < planks; p++) {
    for (const ny of [h * 0.25, h * 0.75]) {
      const nx = p * pw + pw * 0.5;
      ctx.fillStyle = isBump ? '#ffffff' : '#2a2e38';
      ctx.beginPath();
      ctx.arc(nx, ny, 3.2, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  drawSurfaceGrain(ctx, w, h, 901, isBump);
}

function drawForgedIronCanvas(ctx: CanvasRenderingContext2D, w: number, h: number, isBump: boolean): void {
  ctx.fillStyle = isBump ? '#9e9e9e' : '#4a4d49';
  ctx.fillRect(0, 0, w, h);

  // Subtle hammered dimples wrapping across edges
  for (let i = 0; i < 64; i++) {
    const cx = hash2D(i, 1, 13) * w;
    const cy = hash2D(i, 2, 29) * h;
    const r = 8 + hash2D(i, 3, 47) * 14;
    const shade = hash2D(i, 4, 61);
    for (const ox of [-w, 0, w]) {
      for (const oy of [-h, 0, h]) {
        if (cx + ox < -r || cx + ox > w + r || cy + oy < -r || cy + oy > h + r) continue;
        const g = ctx.createRadialGradient(cx + ox, cy + oy, 1, cx + ox, cy + oy, r);
        if (isBump) {
          const inner = shade > 0.5 ? 'rgba(215, 215, 215, 0.24)' : 'rgba(95, 95, 95, 0.24)';
          g.addColorStop(0, inner);
          g.addColorStop(1, 'rgba(158, 158, 158, 0)');
        } else {
          const inner = shade > 0.5 ? 'rgba(146, 149, 133, 0.1)' : 'rgba(27, 31, 25, 0.15)';
          g.addColorStop(0, inner);
          g.addColorStop(1, 'rgba(74, 77, 73, 0)');
        }
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(cx + ox, cy + oy, r, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }

  // Patchy oxide sits in pits; small warm areas keep iron from reading as blue plastic.
  if (!isBump) {
    for (let i = 0; i < 36; i++) {
      const px = hash2D(i, 1, 503) * w;
      const py = hash2D(i, 2, 509) * h;
      const radius = 4 + hash2D(i, 3, 521) * 14;
      for (const ox of [-w, 0, w]) {
        for (const oy of [-h, 0, h]) {
          const rust = ctx.createRadialGradient(px + ox, py + oy, 0, px + ox, py + oy, radius);
          rust.addColorStop(0, 'rgba(128, 76, 39, 0.3)');
          rust.addColorStop(0.45, 'rgba(91, 64, 36, 0.18)');
          rust.addColorStop(1, 'rgba(91, 64, 36, 0)');
          ctx.fillStyle = rust;
          ctx.fillRect(px + ox - radius, py + oy - radius, radius * 2, radius * 2);
        }
      }
    }
  }

  // Fine brushed directional micro-scratches (wrap horizontally)
  for (let i = 0; i < 42; i++) {
    const sy = hash2D(i, 9, 83) * h;
    const sx = hash2D(i, 10, 97) * w;
    const len = 28 + hash2D(i, 11, 109) * 58;
    ctx.strokeStyle = isBump
      ? i % 2 === 0
        ? 'rgba(235, 235, 235, 0.16)'
        : 'rgba(72, 72, 72, 0.18)'
      : i % 2 === 0
      ? 'rgba(184, 188, 173, 0.12)'
      : 'rgba(27, 31, 25, 0.18)';
    ctx.lineWidth = 1.0;
    for (const ox of [-w, 0, w]) {
      ctx.beginPath();
      ctx.moveTo(sx + ox, sy);
      ctx.lineTo(sx + ox + len, sy + (hash2D(i, 12, 131) - 0.5) * 4);
      ctx.stroke();
    }
  }

  // Beveled plate seam & corner forged rivets
  ctx.strokeStyle = isBump ? '#727272' : 'rgba(31, 34, 29, 0.4)';
  ctx.lineWidth = 3;
  ctx.strokeRect(1.5, 1.5, w - 3, h - 3);
  ctx.strokeStyle = isBump ? '#b4b4b4' : 'rgba(174, 179, 160, 0.12)';
  ctx.lineWidth = 1.5;
  ctx.strokeRect(4, 4, w - 8, h - 8);

  for (const rx of [16, w - 16]) {
    for (const ry of [16, h - 16, h * 0.5]) {
      ctx.fillStyle = isBump ? '#686868' : 'rgba(30, 34, 28, 0.45)';
      ctx.beginPath();
      ctx.arc(rx, ry, 5.2, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = isBump ? '#c4c4c4' : '#74776a';
      ctx.beginPath();
      ctx.arc(rx - 0.8, ry - 0.8, 3.8, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  drawSurfaceGrain(ctx, w, h, 1009, isBump);
}

/**
 * Shared micro-roughness texture (linear NoColorSpace) for GLB architectural materials,
 * providing subtle stone/iron specular breakup without breaking GLB UV transforms.
 */
export function createGlbMicroRoughnessTexture(): THREE.CanvasTexture {
  return makeCanvasTex(
    128,
    128,
    (ctx, w, h) => {
      ctx.fillStyle = 'rgb(232, 232, 232)';
      ctx.fillRect(0, 0, w, h);
      for (let i = 0; i < 220; i++) {
        const cx = hash2D(i, 1, 513) * w;
        const cy = hash2D(i, 2, 617) * h;
        const r = 3 + hash2D(i, 3, 719) * 8;
        const v = Math.round(196 + hash2D(i, 4, 823) * 56);
        for (const ox of [-w, 0, w]) {
          for (const oy of [-h, 0, h]) {
            if (cx + ox < -r || cx + ox > w + r || cy + oy < -r || cy + oy > h + r) continue;
            ctx.fillStyle = `rgba(${v}, ${v}, ${v}, 0.28)`;
            ctx.beginPath();
            ctx.arc(cx + ox, cy + oy, r, 0, Math.PI * 2);
            ctx.fill();
          }
        }
      }
    },
    2,
    2,
    true
  );
}

/** Shared hammered-iron bump map (linear NoColorSpace) for untextured forged metal GLB materials. */
export function createGlbForgedIronBumpTexture(): THREE.CanvasTexture {
  return makeCanvasTex(
    256,
    256,
    (ctx, w, h) => drawForgedIronCanvas(ctx, w, h, true),
    2,
    2,
    true
  );
}

export function createProceduralTextures(): ProceduralTexturePack {
  const manorFloor = makeCanvasTex(
    512,
    512,
    (ctx, w, h) => {
      drawStoneCourse(ctx, w, h, {
        rows: 10,
        cols: 6,
        seed: 101,
        mortarColor: '#66645b',
        mortarAoColor: 'rgba(37, 36, 30, 0.28)',
        bevelLight: 'rgba(218, 209, 186, 0.18)',
        bevelShadow: 'rgba(45, 44, 38, 0.32)',
        grainLight: 'rgba(224, 216, 194, 0.16)',
        grainDark: 'rgba(48, 47, 40, 0.16)',
        crackColor: 'rgba(48, 46, 39, 0.38)',
        weatherColor: 'rgba(53, 60, 42, 0.16)',
        colorAt: (wr, wc, hv) => {
          const base = 112 + Math.round(hv * 25);
          const warm = ((wr + wc) & 1) === 0 ? 4 : -2;
          return `rgb(${base + 8 + warm}, ${base + 4}, ${base - 7})`;
        },
      });

      // Polished tread wear down outer running lanes (x ≈ ±4.05m -> u ≈ 0.188, 0.812)
      for (const laneU of [0.188, 0.812]) {
        const g = ctx.createLinearGradient(w * (laneU - 0.095), 0, w * (laneU + 0.095), 0);
        g.addColorStop(0, 'rgba(196, 191, 174, 0)');
        g.addColorStop(0.5, 'rgba(196, 191, 174, 0.07)');
        g.addColorStop(1, 'rgba(196, 191, 174, 0)');
        ctx.fillStyle = g;
        ctx.fillRect(w * (laneU - 0.095), 0, w * 0.19, h);
      }

      // Chiseled limestone outer causeway curbs with block joints
      ctx.fillStyle = 'rgba(205, 199, 178, 0.24)';
      ctx.fillRect(0, 0, 19, h);
      ctx.fillRect(w - 19, 0, 19, h);
      ctx.fillStyle = 'rgba(56, 54, 46, 0.35)';
      ctx.fillRect(19, 0, 3.5, h);
      ctx.fillRect(w - 22.5, 0, 3.5, h);
      for (let y = 0; y < h; y += 64) {
        ctx.fillRect(0, y, 19, 2.5);
        ctx.fillRect(w - 19, y, 19, 2.5);
      }

      drawRoyalCarpetRunner(
        ctx,
        w,
        h,
        0.345,
        0.655,
        'rgba(79, 28, 31, 0.96)',
        'rgba(119, 42, 43, 0.96)',
        'rgba(151, 81, 65, 0.28)',
        'rgba(174, 146, 88, 0.82)'
      );
    },
    1,
    3
  );

  const manorFloorBump = makeCanvasTex(
    512,
    512,
    (ctx, w, h) => {
      drawStoneCourse(ctx, w, h, {
        rows: 10,
        cols: 6,
        seed: 101,
        mortarColor: '#676767',
        mortarAoColor: '#7c7c7c',
        bevelLight: '#ececec',
        bevelShadow: '#4e4e4e',
        grainLight: 'rgba(255, 255, 255, 0.12)',
        grainDark: 'rgba(30, 30, 30, 0.16)',
        crackColor: '#1a1a1a',
        isBump: true,
        colorAt: (_wr, _wc, hv) => {
          const v = 146 + Math.round(hv * 16);
          return `rgb(${v}, ${v}, ${v})`;
        },
      });
      // Raised woven carpet runner + embossed gold piping
      ctx.fillStyle = 'rgba(232, 232, 232, 0.28)';
      ctx.fillRect(w * 0.345, 0, w * 0.31, h);
      ctx.fillStyle = '#f0f0f0';
      ctx.fillRect(w * 0.341, 0, 7, h);
      ctx.fillRect(w * 0.653, 0, 7, h);
      for (let y = 0; y < h; y += 64) {
        ctx.strokeStyle = 'rgba(245, 245, 245, 0.45)';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(w * 0.5, y + 10);
        ctx.lineTo(w * 0.552, y + 32);
        ctx.lineTo(w * 0.5, y + 54);
        ctx.lineTo(w * 0.448, y + 32);
        ctx.closePath();
        ctx.stroke();
      }
    },
    1,
    3,
    true
  );

  const manorWall = makeCanvasTex(
    512,
    512,
    (ctx, w, h) => {
      drawStoneCourse(ctx, w, h, {
        rows: 10,
        cols: 6,
        seed: 202,
        mortarColor: '#68675f',
        mortarAoColor: 'rgba(39, 39, 34, 0.25)',
        bevelLight: 'rgba(224, 216, 193, 0.17)',
        bevelShadow: 'rgba(42, 43, 37, 0.3)',
        grainLight: 'rgba(220, 216, 198, 0.14)',
        grainDark: 'rgba(52, 52, 45, 0.17)',
        crackColor: 'rgba(51, 51, 43, 0.38)',
        weatherColor: 'rgba(53, 62, 43, 0.18)',
        colorAt: (wr, wc, hv) => {
          const base = 118 + Math.round(hv * 24);
          const tint = ((wr + wc) & 1) === 0 ? 3 : -2;
          return `rgb(${base + 9 + tint}, ${base + 6}, ${base - 4})`;
        },
      });
      drawWallGripCourses(
        ctx,
        w,
        h,
        'rgba(166, 143, 94, 0.5)',
        'rgba(198, 182, 136, 0.42)',
        'rgba(161, 157, 142, 0.26)'
      );
    },
    3,
    1.35
  );

  const manorWallBump = makeCanvasTex(
    512,
    512,
    (ctx, w, h) => {
      drawStoneCourse(ctx, w, h, {
        rows: 10,
        cols: 6,
        seed: 202,
        mortarColor: '#676767',
        mortarAoColor: '#7c7c7c',
        bevelLight: '#eaeaea',
        bevelShadow: '#4a4a4a',
        grainLight: 'rgba(255, 255, 255, 0.12)',
        grainDark: 'rgba(26, 26, 26, 0.18)',
        crackColor: '#181818',
        isBump: true,
        colorAt: (_wr, _wc, hv) => {
          const v = 146 + Math.round(hv * 16);
          return `rgb(${v}, ${v}, ${v})`;
        },
      });
      drawWallGripCourses(ctx, w, h, '#b8b8b8', '#c6c6c6', '#aeaeae', true);
    },
    3,
    1.35,
    true
  );

  const cavesFloorFissureL: [number, number][] = [
    [46, 0],
    [94, 128],
    [52, 256],
    [98, 384],
    [46, 512],
  ];
  const cavesFloorFissureR: [number, number][] = [
    [466, 0],
    [416, 140],
    [462, 268],
    [418, 396],
    [466, 512],
  ];

  const cavesFloor = makeCanvasTex(
    512,
    512,
    (ctx, w, h) => {
      drawStoneCourse(ctx, w, h, {
        rows: 10,
        cols: 6,
        seed: 303,
        mortarColor: '#41433f',
        mortarAoColor: 'rgba(27, 28, 24, 0.3)',
        bevelLight: 'rgba(180, 172, 153, 0.16)',
        bevelShadow: 'rgba(27, 28, 25, 0.32)',
        grainLight: 'rgba(178, 174, 157, 0.14)',
        grainDark: 'rgba(24, 26, 23, 0.2)',
        crackColor: 'rgba(28, 30, 27, 0.42)',
        weatherColor: 'rgba(93, 65, 43, 0.2)',
        colorAt: (wr, wc, hv) => {
          const base = 77 + Math.round(hv * 24);
          const ember = ((wr + wc) % 3) === 0 ? 5 : 0;
          return `rgb(${base + 2 + ember}, ${base + 3}, ${base + 1})`;
        },
      });

      // Subtle warm volcanic ash tread bands down all 3 lanes for instant lane alignment
      for (const laneU of [0.188, 0.5, 0.812]) {
        const g = ctx.createLinearGradient(w * (laneU - 0.10), 0, w * (laneU + 0.10), 0);
        g.addColorStop(0, 'rgba(255, 168, 118, 0)');
        g.addColorStop(0.5, laneU === 0.5 ? 'rgba(255, 178, 124, 0.16)' : 'rgba(255, 152, 102, 0.11)');
        g.addColorStop(1, 'rgba(255, 168, 118, 0)');
        ctx.fillStyle = g;
        ctx.fillRect(w * (laneU - 0.10), 0, w * 0.20, h);
      }

      // Multi-layered incandescent magma fissures along outer basalt edges (seamless Y wrap!)
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      const paintFissure = (pts: [number, number][]) => {
        ctx.strokeStyle = 'rgba(255, 68, 14, 0.30)';
        ctx.lineWidth = 14;
        drawMagmaFissurePath(ctx, pts);
        ctx.stroke();

        ctx.strokeStyle = 'rgba(255, 142, 34, 0.78)';
        ctx.lineWidth = 4.6;
        drawMagmaFissurePath(ctx, pts);
        ctx.stroke();

        ctx.strokeStyle = 'rgba(255, 232, 126, 0.86)';
        ctx.lineWidth = 1.6;
        drawMagmaFissurePath(ctx, pts);
        ctx.stroke();
      };
      paintFissure(cavesFloorFissureL);
      paintFissure(cavesFloorFissureR);

      // Scorched basalt outer curb trim
      ctx.fillStyle = 'rgba(255, 128, 64, 0.22)';
      ctx.fillRect(0, 0, 14, h);
      ctx.fillRect(w - 14, 0, 14, h);
    },
    1,
    3
  );

  const cavesFloorBump = makeCanvasTex(
    512,
    512,
    (ctx, w, h) => {
      drawStoneCourse(ctx, w, h, {
        rows: 10,
        cols: 6,
        seed: 303,
        mortarColor: '#626262',
        mortarAoColor: '#787878',
        bevelLight: '#e4e4e4',
        bevelShadow: '#464646',
        grainLight: 'rgba(248, 248, 248, 0.14)',
        grainDark: 'rgba(24, 24, 24, 0.22)',
        crackColor: '#141414',
        isBump: true,
        colorAt: (_wr, _wc, hv) => {
          const v = 142 + Math.round(hv * 21);
          return `rgb(${v}, ${v}, ${v})`;
        },
      });
      // Deep jagged carved magma crack trenches with raised chipped rims
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      for (const pts of [cavesFloorFissureL, cavesFloorFissureR]) {
        ctx.strokeStyle = '#dcdcdc';
        ctx.lineWidth = 10;
        drawMagmaFissurePath(ctx, pts);
        ctx.stroke();
        ctx.strokeStyle = '#101010';
        ctx.lineWidth = 5;
        drawMagmaFissurePath(ctx, pts);
        ctx.stroke();
      }
    },
    1,
    3,
    true
  );

  const cavesWallVein: [number, number][] = [
    [0, 389],
    [168, 366],
    [348, 404],
    [512, 389],
  ];

  const cavesWall = makeCanvasTex(
    512,
    512,
    (ctx, w, h) => {
      drawStoneCourse(ctx, w, h, {
        rows: 8,
        cols: 5,
        seed: 404,
        mortarColor: '#3b3e3b',
        mortarAoColor: 'rgba(24, 28, 25, 0.3)',
        bevelLight: 'rgba(174, 171, 155, 0.16)',
        bevelShadow: 'rgba(28, 30, 27, 0.34)',
        grainLight: 'rgba(176, 174, 162, 0.14)',
        grainDark: 'rgba(25, 28, 24, 0.2)',
        crackColor: 'rgba(27, 31, 28, 0.42)',
        weatherColor: 'rgba(100, 67, 43, 0.2)',
        colorAt: (wr, wc, hv) => {
          const base = 70 + Math.round(hv * 25);
          const rust = ((wr + wc) & 1) === 0 ? 4 : 0;
          return `rgb(${base + 3 + rust}, ${base + 5}, ${base + 2})`;
        },
      });

      // Seamless glowing volcanic fissure vein running across rock wall
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.strokeStyle = 'rgba(255, 72, 18, 0.34)';
      ctx.lineWidth = 9;
      drawMagmaFissurePath(ctx, cavesWallVein);
      ctx.stroke();
      ctx.strokeStyle = 'rgba(255, 168, 56, 0.80)';
      ctx.lineWidth = 3.0;
      drawMagmaFissurePath(ctx, cavesWallVein);
      ctx.stroke();

      drawWallGripCourses(
        ctx,
        w,
        h,
        'rgba(157, 117, 76, 0.52)',
        'rgba(187, 153, 107, 0.45)',
        'rgba(132, 122, 108, 0.26)'
      );
    },
    3,
    1.35
  );

  const cavesWallBump = makeCanvasTex(
    512,
    512,
    (ctx, w, h) => {
      drawStoneCourse(ctx, w, h, {
        rows: 8,
        cols: 5,
        seed: 404,
        mortarColor: '#626262',
        mortarAoColor: '#787878',
        bevelLight: '#e2e2e2',
        bevelShadow: '#464646',
        grainLight: 'rgba(248, 248, 248, 0.14)',
        grainDark: 'rgba(24, 24, 24, 0.22)',
        crackColor: '#141414',
        isBump: true,
        colorAt: (_wr, _wc, hv) => {
          const v = 142 + Math.round(hv * 21);
          return `rgb(${v}, ${v}, ${v})`;
        },
      });
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.strokeStyle = '#121212';
      ctx.lineWidth = 4.5;
      drawMagmaFissurePath(ctx, cavesWallVein);
      ctx.stroke();

      drawWallGripCourses(ctx, w, h, '#b8b8b8', '#c6c6c6', '#aeaeae', true);
    },
    3,
    1.35,
    true
  );

  const lavaTex = makeCanvasTex(
    512,
    512,
    (ctx, w, h) => {
      const grad = ctx.createLinearGradient(0, 0, 0, h);
      grad.addColorStop(0, '#c62205');
      grad.addColorStop(0.5, '#ff740a');
      grad.addColorStop(1, '#c62205');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, w, h);

      // Seamlessly wrapped molten pockets and dark cooled basalt crust plates
      for (let i = 0; i < 48; i++) {
        const cx = hash2D(i, 1, 555) * w;
        const cy = hash2D(i, 2, 666) * h;
        const hot = i % 2 === 0;
        const rx = (hot ? 46 : 36) * (0.75 + hash2D(i, 3, 777) * 0.55);
        const ry = (hot ? 18 : 22) * (0.75 + hash2D(i, 4, 888) * 0.55);
        const rot = hash2D(i, 5, 999) * Math.PI;
        ctx.fillStyle = hot ? 'rgba(255, 232, 92, 0.58)' : 'rgba(54, 10, 5, 0.64)';
        for (const ox of [-w, 0, w]) {
          for (const oy of [-h, 0, h]) {
            if (cx + ox < -64 || cx + ox > w + 64 || cy + oy < -64 || cy + oy > h + 64) continue;
            ctx.beginPath();
            ctx.ellipse(cx + ox, cy + oy, rx, ry, rot, 0, Math.PI * 2);
            ctx.fill();
          }
        }
      }

      // Seamless glowing convection ribbons (y_start === y_end across X wrap)
      ctx.lineCap = 'round';
      for (let i = 0; i < 8; i++) {
        const yEdge = ((i + 0.5) / 8) * h;
        const yCtrl1 = yEdge + (hash2D(i, 7, 333) - 0.5) * 90;
        const yCtrl2 = yEdge + (hash2D(i, 8, 444) - 0.5) * 90;
        ctx.strokeStyle = 'rgba(255, 246, 170, 0.42)';
        ctx.lineWidth = 3.2;
        ctx.beginPath();
        ctx.moveTo(0, yEdge);
        ctx.bezierCurveTo(w * 0.33, yCtrl1, w * 0.66, yCtrl2, w, yEdge);
        ctx.stroke();
      }
    },
    18,
    8
  );

  const stakesFloor = makeCanvasTex(
    512,
    512,
    (ctx, w, h) => {
      drawStoneCourse(ctx, w, h, {
        rows: 10,
        cols: 6,
        seed: 505,
        mortarColor: '#555b5e',
        mortarAoColor: 'rgba(32, 38, 41, 0.3)',
        bevelLight: 'rgba(202, 211, 211, 0.17)',
        bevelShadow: 'rgba(30, 36, 39, 0.32)',
        grainLight: 'rgba(196, 210, 211, 0.14)',
        grainDark: 'rgba(34, 41, 43, 0.18)',
        crackColor: 'rgba(37, 43, 47, 0.4)',
        weatherColor: 'rgba(116, 128, 126, 0.12)',
        colorAt: (wr, wc, hv) => {
          const base = 100 + Math.round(hv * 24);
          const frost = ((wr + wc) & 1) === 0 ? 4 : -2;
          return `rgb(${base + frost}, ${base + 7 + frost}, ${base + 11})`;
        },
      });

      // Foot-polished slate on the outer lanes, with no painted cyan illumination.
      for (const laneU of [0.188, 0.812]) {
        const g = ctx.createLinearGradient(w * (laneU - 0.095), 0, w * (laneU + 0.095), 0);
        g.addColorStop(0, 'rgba(191, 200, 202, 0)');
        g.addColorStop(0.5, 'rgba(191, 200, 202, 0.07)');
        g.addColorStop(1, 'rgba(191, 200, 202, 0)');
        ctx.fillStyle = g;
        ctx.fillRect(w * (laneU - 0.095), 0, w * 0.19, h);
      }

      // Burnished gold edge rails
      ctx.fillStyle = 'rgba(42, 46, 46, 0.5)';
      ctx.fillRect(5, 0, 20, h);
      ctx.fillRect(w - 25, 0, 20, h);
      ctx.fillStyle = '#9e8b61';
      ctx.fillRect(7, 0, 14, h);
      ctx.fillRect(w - 21, 0, 14, h);
      ctx.fillStyle = 'rgba(209, 198, 162, 0.25)';
      ctx.fillRect(9, 0, 3, h);
      ctx.fillRect(w - 19, 0, 3, h);

      drawRoyalCarpetRunner(
        ctx,
        w,
        h,
        0.34,
        0.66,
        'rgba(77, 35, 37, 0.96)',
        'rgba(118, 48, 47, 0.96)',
        'rgba(158, 92, 77, 0.28)',
        'rgba(181, 157, 104, 0.8)'
      );
    },
    1,
    3
  );

  const stakesFloorBump = makeCanvasTex(
    512,
    512,
    (ctx, w, h) => {
      drawStoneCourse(ctx, w, h, {
        rows: 10,
        cols: 6,
        seed: 505,
        mortarColor: '#676767',
        mortarAoColor: '#7c7c7c',
        bevelLight: '#ececec',
        bevelShadow: '#4e4e4e',
        grainLight: 'rgba(255, 255, 255, 0.12)',
        grainDark: 'rgba(28, 28, 28, 0.16)',
        crackColor: '#1a1a1a',
        isBump: true,
        colorAt: (_wr, _wc, hv) => {
          const v = 146 + Math.round(hv * 16);
          return `rgb(${v}, ${v}, ${v})`;
        },
      });
      ctx.fillStyle = '#f2f2f2';
      ctx.fillRect(7, 0, 14, h);
      ctx.fillRect(w - 21, 0, 14, h);
      ctx.fillStyle = 'rgba(232, 232, 232, 0.28)';
      ctx.fillRect(w * 0.34, 0, w * 0.32, h);
      ctx.fillStyle = '#f4f4f4';
      ctx.fillRect(w * 0.336, 0, 7, h);
      ctx.fillRect(w * 0.656, 0, 7, h);
    },
    1,
    3,
    true
  );

  const stakesWall = makeCanvasTex(
    512,
    512,
    (ctx, w, h) => {
      drawStoneCourse(ctx, w, h, {
        rows: 10,
        cols: 6,
        seed: 606,
        mortarColor: '#596064',
        mortarAoColor: 'rgba(35, 40, 44, 0.3)',
        bevelLight: 'rgba(203, 210, 213, 0.17)',
        bevelShadow: 'rgba(35, 40, 43, 0.32)',
        grainLight: 'rgba(205, 213, 214, 0.14)',
        grainDark: 'rgba(35, 43, 46, 0.18)',
        crackColor: 'rgba(37, 44, 47, 0.4)',
        weatherColor: 'rgba(93, 109, 100, 0.15)',
        colorAt: (wr, wc, hv) => {
          const base = 105 + Math.round(hv * 23);
          const frost = ((wr + wc) & 1) === 0 ? 6 : -3;
          return `rgb(${base + frost}, ${base + 6 + frost}, ${base + 10 + frost})`;
        },
      });
      drawWallGripCourses(
        ctx,
        w,
        h,
        'rgba(155, 163, 164, 0.5)',
        'rgba(189, 174, 126, 0.46)',
        'rgba(161, 153, 128, 0.55)'
      );
    },
    3,
    1.35
  );

  const stakesWallBump = makeCanvasTex(
    512,
    512,
    (ctx, w, h) => {
      drawStoneCourse(ctx, w, h, {
        rows: 10,
        cols: 6,
        seed: 606,
        mortarColor: '#676767',
        mortarAoColor: '#7c7c7c',
        bevelLight: '#ececec',
        bevelShadow: '#4c4c4c',
        grainLight: 'rgba(255, 255, 255, 0.12)',
        grainDark: 'rgba(28, 28, 28, 0.16)',
        crackColor: '#1a1a1a',
        isBump: true,
        colorAt: (_wr, _wc, hv) => {
          const v = 146 + Math.round(hv * 16);
          return `rgb(${v}, ${v}, ${v})`;
        },
      });
      drawWallGripCourses(ctx, w, h, '#b8b8b8', '#c6c6c6', '#aeaeae', true);
    },
    3,
    1.35,
    true
  );

  const boostTex = makeCanvasTex(
    128,
    256,
    (ctx, w, h) => {
      ctx.fillStyle = '#062620';
      ctx.fillRect(0, 0, w, h);
      // Subtle tech deck ribs
      ctx.fillStyle = 'rgba(20, 255, 175, 0.08)';
      for (let y = 0; y < h; y += 16) {
        ctx.fillRect(10, y, w - 20, 2);
      }
      // Luminous side guide rails
      ctx.fillStyle = '#18ffb0';
      ctx.fillRect(0, 0, 8, h);
      ctx.fillRect(w - 8, 0, 8, h);
      // Crisp double-layered speed chevrons
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      for (let y = 32; y < h + 64; y += 64) {
        ctx.strokeStyle = 'rgba(20, 255, 165, 0.35)';
        ctx.lineWidth = 20;
        ctx.beginPath();
        ctx.moveTo(16, y + 36);
        ctx.lineTo(w * 0.5, y);
        ctx.lineTo(w - 16, y + 36);
        ctx.stroke();

        ctx.strokeStyle = '#7dffcf';
        ctx.lineWidth = 10;
        ctx.stroke();
      }
    },
    1,
    1
  );

  const hazardStripTex = makeCanvasTex(
    128,
    128,
    (ctx, w, h) => {
      ctx.fillStyle = '#1b1014';
      ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = '#ff4b24';
      for (let x = -h; x < w + h; x += 32) {
        ctx.beginPath();
        ctx.moveTo(x, 0);
        ctx.lineTo(x + 16, 0);
        ctx.lineTo(x + 16 - h, h);
        ctx.lineTo(x - h, h);
        ctx.closePath();
        ctx.fill();
      }
      ctx.fillStyle = '#ffb636';
      ctx.fillRect(0, 0, w, 7);
      ctx.fillRect(0, h - 7, w, 7);
    },
    4,
    1
  );

  const jumpPadTex = makeCanvasTex(
    128,
    128,
    (ctx, w, h) => {
      const c = w * 0.5;
      ctx.clearRect(0, 0, w, h);
      const grad = ctx.createRadialGradient(c, c, 14, c, c, c);
      grad.addColorStop(0.0, 'rgba(72, 255, 224, 0.72)');
      grad.addColorStop(0.55, 'rgba(32, 228, 198, 0.48)');
      grad.addColorStop(0.76, 'rgba(255, 208, 72, 0.70)');
      grad.addColorStop(0.88, 'rgba(72, 255, 224, 0.25)');
      grad.addColorStop(1.0, 'rgba(72, 255, 224, 0.0)');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, w, h);
    },
    1,
    1,
    false,
    true
  );

  const woodBeam = makeCanvasTex(256, 256, (ctx, w, h) => drawWoodPlanksCanvas(ctx, w, h, false), 1, 1);
  const woodBeamBump = makeCanvasTex(256, 256, (ctx, w, h) => drawWoodPlanksCanvas(ctx, w, h, true), 1, 1, true);
  const ironMetal = makeCanvasTex(256, 256, (ctx, w, h) => drawForgedIronCanvas(ctx, w, h, false), 1, 1);
  const ironMetalBump = makeCanvasTex(256, 256, (ctx, w, h) => drawForgedIronCanvas(ctx, w, h, true), 1, 1, true);

  return {
    manorFloor,
    manorFloorBump,
    manorWall,
    manorWallBump,
    cavesFloor,
    cavesFloorBump,
    cavesWall,
    cavesWallBump,
    lavaTex,
    stakesFloor,
    stakesFloorBump,
    stakesWall,
    stakesWallBump,
    trialsFloor: makeCanvasTex(
      512,
      512,
      (ctx, w, h) => {
        drawStoneCourse(ctx, w, h, {
          rows: 10,
          cols: 6,
          seed: 707,
          mortarColor: '#50584d',
          mortarAoColor: 'rgba(32, 40, 30, 0.3)',
          bevelLight: 'rgba(198, 207, 185, 0.17)',
          bevelShadow: 'rgba(31, 39, 29, 0.32)',
          grainLight: 'rgba(194, 204, 181, 0.14)',
          grainDark: 'rgba(33, 42, 30, 0.18)',
          crackColor: 'rgba(37, 46, 31, 0.42)',
          weatherColor: 'rgba(62, 82, 41, 0.2)',
          colorAt: (wr, wc, hv) => {
            const base = 100 + Math.round(hv * 23);
            const tint = ((wr + wc) & 1) === 0 ? 5 : -2;
            return `rgb(${base + tint}, ${base + 8 + tint}, ${base - 2 + tint})`;
          },
        });
        for (const laneU of [0.188, 0.812]) {
          const g = ctx.createLinearGradient(w * (laneU - 0.09), 0, w * (laneU + 0.09), 0);
          g.addColorStop(0, 'rgba(167, 181, 151, 0)');
          g.addColorStop(0.5, 'rgba(167, 181, 151, 0.07)');
          g.addColorStop(1, 'rgba(167, 181, 151, 0)');
          ctx.fillStyle = g;
          ctx.fillRect(w * (laneU - 0.09), 0, w * 0.18, h);
        }
        ctx.fillStyle = 'rgba(38, 47, 35, 0.5)';
        ctx.fillRect(5, 0, 20, h);
        ctx.fillRect(w - 25, 0, 20, h);
        ctx.fillStyle = '#a59060';
        ctx.fillRect(8, 0, 12, h);
        ctx.fillRect(w - 20, 0, 12, h);
        drawRoyalCarpetRunner(
          ctx,
          w,
          h,
          0.34,
          0.66,
          'rgba(36, 63, 49, 0.96)',
          'rgba(55, 89, 65, 0.96)',
          'rgba(121, 145, 94, 0.28)',
          'rgba(176, 156, 98, 0.8)'
        );
      },
      1,
      3
    ),
    trialsFloorBump: makeCanvasTex(
      512,
      512,
      (ctx, w, h) => {
        drawStoneCourse(ctx, w, h, {
          rows: 10,
          cols: 6,
          seed: 707,
          mortarColor: '#676767',
          mortarAoColor: '#7c7c7c',
          bevelLight: '#dadada',
          bevelShadow: '#696969',
          grainLight: 'rgba(240, 240, 240, 0.12)',
          grainDark: 'rgba(40, 40, 40, 0.16)',
          crackColor: '#555555',
          isBump: true,
          colorAt: (_wr, _wc, hv) => {
            const value = 146 + Math.round(hv * 16);
            return `rgb(${value}, ${value}, ${value})`;
          },
        });
        ctx.fillStyle = '#b8b8b8';
        ctx.fillRect(8, 0, 12, h);
        ctx.fillRect(w - 20, 0, 12, h);
        ctx.fillStyle = 'rgba(186, 186, 186, 0.35)';
        ctx.fillRect(w * 0.34, 0, w * 0.32, h);
      },
      1,
      3,
      true
    ),
    trialsWall: makeCanvasTex(
      512,
      512,
      (ctx, w, h) => {
        drawStoneCourse(ctx, w, h, {
          rows: 8,
          cols: 5,
          seed: 808,
          mortarColor: '#525b4e',
          mortarAoColor: 'rgba(35, 43, 31, 0.3)',
          bevelLight: 'rgba(192, 205, 178, 0.17)',
          bevelShadow: 'rgba(35, 43, 32, 0.32)',
          grainLight: 'rgba(195, 206, 180, 0.14)',
          grainDark: 'rgba(34, 45, 31, 0.18)',
          crackColor: 'rgba(37, 48, 32, 0.4)',
          weatherColor: 'rgba(65, 86, 43, 0.2)',
          colorAt: (_wr, _wc, hv) => {
            const v = 105 + Math.round(hv * 24);
            return `rgb(${v}, ${v + 8}, ${v - 2})`;
          },
        });
        drawWallGripCourses(ctx, w, h, 'rgba(124, 145, 109, 0.5)', 'rgba(181, 191, 145, 0.42)', 'rgba(105, 117, 95, 0.5)');
      },
      3,
      1.35
    ),
    trialsWallBump: makeCanvasTex(
      512,
      512,
      (ctx, w, h) => {
        drawStoneCourse(ctx, w, h, {
          rows: 8,
          cols: 5,
          seed: 808,
          mortarColor: '#676767',
          mortarAoColor: '#7c7c7c',
          bevelLight: '#dadada',
          bevelShadow: '#696969',
          grainLight: 'rgba(240, 240, 240, 0.12)',
          grainDark: 'rgba(40, 40, 40, 0.16)',
          crackColor: '#555555',
          isBump: true,
          colorAt: (_wr, _wc, hv) => {
            const value = 146 + Math.round(hv * 16);
            return `rgb(${value}, ${value}, ${value})`;
          },
        });
        drawWallGripCourses(ctx, w, h, '#b8b8b8', '#c6c6c6', '#aeaeae', true);
      },
      3,
      1.35,
      true
    ),
    boostTex,
    hazardStripTex,
    jumpPadTex,
    woodBeam,
    woodBeamBump,
    ironMetal,
    ironMetalBump,
  };
}

export function disposeProceduralTextures(pack: ProceduralTexturePack): void {
  const seen = new Set<THREE.Texture>();
  for (const val of Object.values(pack)) {
    if (val instanceof THREE.Texture && !seen.has(val)) {
      seen.add(val);
      val.dispose();
    }
  }
}
