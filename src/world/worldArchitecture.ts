import * as THREE from 'three';
import { TRACK_HALF_WIDTH, TRACK_WIDTH } from '../core/constants';
import type { TrackSegmentSpec, WorldId } from '../core/types';
import { FLOOR_CUTS } from './trackGenerator';

const TMP_POS = new THREE.Vector3();
const TMP_QUAT = new THREE.Quaternion();
const TMP_SCALE = new THREE.Vector3();
const TMP_EULER = new THREE.Euler();

export interface ArchWorldMats {
  archMat: THREE.MeshStandardMaterial;
  pillarMat: THREE.MeshStandardMaterial;
  parapetMat: THREE.MeshStandardMaterial;
  bannerMat: THREE.MeshStandardMaterial;
  glowMat: THREE.MeshStandardMaterial;
  lavaMat: THREE.MeshStandardMaterial;
  roofUndersideMat: THREE.MeshStandardMaterial;
  towerRoofMat: THREE.MeshStandardMaterial;
  towerWinMat: THREE.MeshStandardMaterial;
  caveArchStoneMat: THREE.MeshStandardMaterial;
  caveArchTrimMat: THREE.MeshStandardMaterial;
  wallMat: THREE.MeshStandardMaterial;
}

export interface TorchSpawn {
  x: number;
  y: number;
  z: number;
  rotZ: number;
  scale: number;
}

export type ArchAmbientMover = {
  obj: THREE.Object3D;
  basePos: THREE.Vector3;
  phase: number;
  speed: number;
  radius: number;
} & ({ kind: 'bat'; wings: [THREE.Mesh, THREE.Mesh] } | { kind: 'gear' | 'lantern' | 'geyser' });

export interface SegmentArchAccumulator {
  torches: TorchSpawn[];
  piers: THREE.Matrix4[];
  wallChevrons: THREE.Matrix4[];
  wallLedges: THREE.Matrix4[];
  wallBrackets: THREE.Matrix4[];
  flagPoles: THREE.Matrix4[];
  flagFinials: THREE.Matrix4[];
  // Shared gothic / citadel architectural batches
  stonePillars: THREE.Matrix4[];
  octagonalTowers: THREE.Matrix4[];
  archTrimBlocks: THREE.Matrix4[];
  parapetBlocks: THREE.Matrix4[];
  ironParts: THREE.Matrix4[];
  goldParts: THREE.Matrix4[];
  goldOctRings: THREE.Matrix4[];
  manorGlassPanes: THREE.Matrix4[];
  stakesGlassPanes: THREE.Matrix4[];
  warmLanternCores: THREE.Matrix4[];
  moonLanternCores: THREE.Matrix4[];
  lanternCaps: THREE.Matrix4[];
  friezeManorBlocks: THREE.Matrix4[];
  friezeStakesBlocks: THREE.Matrix4[];
  lancetHoods: THREE.Matrix4[];
  bayArcades: THREE.Matrix4[];
  viaductArches: THREE.Matrix4[];
  pinnacleCones: THREE.Matrix4[];
  merlonCaps: THREE.Matrix4[];
  // Manor skyline & towers
  slateRoofCones: THREE.Matrix4[];
  slateRoofPyramids: THREE.Matrix4[];
  // Caves caldera basalt, obsidian, waterfalls, portals & geodes
  basaltHexColumns: THREE.Matrix4[];
  obsidianSlabs: THREE.Matrix4[];
  obsidianHexRocks: THREE.Matrix4[];
  caveStalactites: THREE.Matrix4[];
  lavaWaterfallPlanes: THREE.Matrix4[];
  lavaSplashRings: THREE.Matrix4[];
  lavaGlowVeins: THREE.Matrix4[];
  amethystShards: THREE.Matrix4[];
  amberShards: THREE.Matrix4[];
  // Haunted Stakes pagoda spires, chains, islands & cloud strata
  pagodaRoofs: THREE.Matrix4[];
  chainLinks: THREE.Matrix4[];
  cloudWispsUpper: THREE.Matrix4[];
  cloudWispsMid: THREE.Matrix4[];
}

export function createSegmentArchAccumulator(): SegmentArchAccumulator {
  return {
    torches: [],
    piers: [],
    wallChevrons: [],
    wallLedges: [],
    wallBrackets: [],
    flagPoles: [],
    flagFinials: [],
    stonePillars: [],
    octagonalTowers: [],
    archTrimBlocks: [],
    parapetBlocks: [],
    ironParts: [],
    goldParts: [],
    goldOctRings: [],
    manorGlassPanes: [],
    stakesGlassPanes: [],
    warmLanternCores: [],
    moonLanternCores: [],
    lanternCaps: [],
    friezeManorBlocks: [],
    friezeStakesBlocks: [],
    lancetHoods: [],
    bayArcades: [],
    viaductArches: [],
    pinnacleCones: [],
    merlonCaps: [],
    slateRoofCones: [],
    slateRoofPyramids: [],
    basaltHexColumns: [],
    obsidianSlabs: [],
    obsidianHexRocks: [],
    caveStalactites: [],
    lavaWaterfallPlanes: [],
    lavaSplashRings: [],
    lavaGlowVeins: [],
    amethystShards: [],
    amberShards: [],
    pagodaRoofs: [],
    chainLinks: [],
    cloudWispsUpper: [],
    cloudWispsMid: [],
  };
}

export function pushArchMat(
  list: THREE.Matrix4[],
  x: number,
  y: number,
  z: number,
  rx = 0,
  ry = 0,
  rz = 0,
  sx = 1,
  sy = 1,
  sz = 1
): void {
  TMP_POS.set(x, y, z);
  TMP_EULER.set(rx, ry, rz);
  TMP_QUAT.setFromEuler(TMP_EULER);
  TMP_SCALE.set(sx, sy, sz);
  const m = new THREE.Matrix4();
  m.compose(TMP_POS, TMP_QUAT, TMP_SCALE);
  list.push(m);
}

// The chase camera can see well below the bridge, especially when jumping.
function towerShaft(list: THREE.Matrix4[], x: number, top: number, z: number, width: number, depth: number, yaw = 0): void {
  const base = -96;
  pushArchMat(list, x, (top + base) / 2, z, 0, yaw, 0, width, top - base, depth);
}

function makeCanvasTexture(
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

/** Keep stone courses at a stable metre scale even on differently scaled instanced towers. */
export function useWorldMasonryUv(material: THREE.MeshStandardMaterial, tileWidth = 3.6, tileHeight = 2.6): void {
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader.replace('#include <uv_vertex>', `
      #include <uv_vertex>
      vec4 masonryPosition = vec4(position, 1.0);
      vec3 masonryNormal = normal;
      #ifdef USE_INSTANCING
        masonryPosition = instanceMatrix * masonryPosition;
        masonryNormal = mat3(instanceMatrix) * masonryNormal;
      #endif
      masonryPosition = modelMatrix * masonryPosition;
      masonryNormal = abs(normalize(mat3(modelMatrix) * masonryNormal));
      vec2 masonryUv = masonryNormal.y > 0.75
        ? masonryPosition.xz
        : (masonryNormal.x > masonryNormal.z ? masonryPosition.zy : masonryPosition.xy);
      masonryUv /= vec2(${tileWidth.toFixed(3)}, ${tileHeight.toFixed(3)});
      #ifdef USE_MAP
        vMapUv = (mapTransform * vec3(masonryUv, 1.0)).xy;
      #endif
      #ifdef USE_BUMPMAP
        vBumpMapUv = (bumpMapTransform * vec3(masonryUv, 1.0)).xy;
      #endif
    `);
  };
  material.customProgramCacheKey = () => `masonry-world-uv-${tileWidth}-${tileHeight}`;
}

function stoneNoise(a: number, b: number, seed: number): number {
  let n = Math.imul(a + 131, 374761393) ^ Math.imul(b + 239, 668265263) ^ seed;
  n = Math.imul(n ^ (n >>> 13), 1274126177);
  return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
}

function drawAshlarTexture(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  rows: number,
  cols: number,
  mortarColor: string,
  fillBlock: (r: number, c: number) => string,
  highlight: string,
  shadow: string,
  heightMap = false
): void {
  ctx.fillStyle = mortarColor;
  ctx.fillRect(0, 0, w, h);
  const rh = h / rows;
  const cw = w / cols;
  for (let r = 0; r < rows; r++) {
    const off = (r % 2) * (cw * 0.5);
    for (let c = -1; c <= cols; c++) {
      const wc = ((c % cols) + cols) % cols;
      const shift0 = (stoneNoise(r, wc, 11) - 0.5) * cw * 0.25;
      const shift1 = (stoneNoise(r, (wc + 1) % cols, 11) - 0.5) * cw * 0.25;
      const x = c * cw + off + shift0 + 1.2;
      const y = r * rh + 1.2;
      const bw = cw + shift1 - shift0 - 2.4;
      const bh = rh - 2.4;
      const chip = 0.7 + stoneNoise(r, wc, 31) * 1.9;
      ctx.save();
      // Shallow chipped corners and uneven block widths break the machine-perfect brick grid.
      ctx.beginPath();
      ctx.moveTo(x + chip, y);
      ctx.lineTo(x + bw - chip * 0.5, y + chip * 0.25);
      ctx.lineTo(x + bw, y + chip);
      ctx.lineTo(x + bw - chip * 0.2, y + bh - chip);
      ctx.lineTo(x + bw - chip, y + bh);
      ctx.lineTo(x + chip * 0.4, y + bh - chip * 0.25);
      ctx.lineTo(x, y + bh - chip);
      ctx.lineTo(x + chip * 0.15, y + chip);
      ctx.closePath();
      ctx.fillStyle = fillBlock(r, wc);
      ctx.fill();
      ctx.clip();
      const wash = ctx.createLinearGradient(x, y, x + bw, y + bh);
      wash.addColorStop(0, highlight);
      wash.addColorStop(0.5, heightMap ? 'rgba(128,128,128,0)' : 'rgba(116,108,94,0)');
      wash.addColorStop(1, shadow);
      ctx.fillStyle = wash;
      ctx.fillRect(x, y, bw, bh);
      for (let k = 0; k < 30; k++) {
        const px = x + stoneNoise(wc * 31 + k, r, 41) * bw;
        const py = y + stoneNoise(wc * 31 + k, r, 53) * bh;
        ctx.fillStyle = k % 3 === 0 ? 'rgba(211,205,191,0.13)' : 'rgba(52,50,43,0.12)';
        ctx.fillRect(px, py, 0.6 + k % 3, 0.6 + k % 2);
      }
      if (stoneNoise(r, wc, 71) > 0.68) {
        const cx = x + bw * (0.24 + stoneNoise(r, wc, 79) * 0.5);
        ctx.strokeStyle = heightMap ? 'rgba(48,48,48,0.34)' : 'rgba(44,43,38,0.28)';
        ctx.lineWidth = 0.55;
        ctx.beginPath();
        ctx.moveTo(cx, y + bh * 0.15);
        ctx.lineTo(cx - bw * 0.08, y + bh * 0.39);
        ctx.lineTo(cx + bw * 0.04, y + bh * 0.55);
        ctx.lineTo(cx - bw * 0.03, y + bh * 0.82);
        ctx.stroke();
      }
      ctx.restore();
    }
  }
  if (!heightMap) {
    // Sparse mineral staining, rather than an equally bright outline around every stone.
    for (let i = 0; i < 20; i++) {
      const x = stoneNoise(i, 0, 97) * w;
      const y = stoneNoise(i, 1, 97) * h;
      const radius = 6 + stoneNoise(i, 2, 97) * 24;
      const stain = ctx.createRadialGradient(x, y, 0, x, y, radius);
      stain.addColorStop(0, i % 4 === 0 ? 'rgba(72,77,53,0.10)' : 'rgba(57,53,44,0.08)');
      stain.addColorStop(1, 'rgba(57,53,44,0)');
      ctx.fillStyle = stain;
      ctx.fillRect(x - radius, y - radius, radius * 2, radius * 2);
    }
  }
}

function buildCrystalPrismGeo(): THREE.BufferGeometry {
  const sides = 6;
  const rBase = 0.42;
  const rShoulder = 0.34;
  const yBase = 0;
  const yShoulder = 0.68;
  const yTip = 1.0;

  const positions: number[] = [];
  const pushTri = (
    ax: number,
    ay: number,
    az: number,
    bx: number,
    by: number,
    bz: number,
    cx: number,
    cy: number,
    cz: number
  ) => {
    positions.push(ax, ay, az, bx, by, bz, cx, cy, cz);
  };

  for (let i = 0; i < sides; i++) {
    const a0 = (i / sides) * Math.PI * 2;
    const a1 = ((i + 1) / sides) * Math.PI * 2;
    const c0 = Math.cos(a0);
    const s0 = Math.sin(a0);
    const c1 = Math.cos(a1);
    const s1 = Math.sin(a1);

    const b0x = c0 * rBase;
    const b0z = s0 * rBase;
    const b1x = c1 * rBase;
    const b1z = s1 * rBase;
    const t0x = c0 * rShoulder;
    const t0z = s0 * rShoulder;
    const t1x = c1 * rShoulder;
    const t1z = s1 * rShoulder;

    pushTri(b0x, yBase, b0z, t0x, yShoulder, t0z, t1x, yShoulder, t1z);
    pushTri(b0x, yBase, b0z, t1x, yShoulder, t1z, b1x, yBase, b1z);
    pushTri(t0x, yShoulder, t0z, 0, yTip, 0, t1x, yShoulder, t1z);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.computeVertexNormals();
  return geo;
}

function buildPointedArchSpandrelGeo(
  width: number,
  height: number,
  thickness: number,
  pierInset: number,
  apexY: number
): THREE.BufferGeometry {
  const hw = width * 0.5;
  const innerHalf = Math.max(0.15, hw - pierInset);
  const shape = new THREE.Shape();
  shape.moveTo(-hw, 0);
  shape.lineTo(hw, 0);
  shape.lineTo(hw, height);
  shape.lineTo(-hw, height);
  shape.closePath();

  const hole = new THREE.Path();
  hole.moveTo(-innerHalf, 0);
  hole.quadraticCurveTo(-innerHalf * 0.92, apexY * 0.68, 0, apexY);
  hole.quadraticCurveTo(innerHalf * 0.92, apexY * 0.68, innerHalf, 0);
  hole.closePath();
  shape.holes.push(hole);

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: thickness,
    bevelEnabled: false,
    curveSegments: 10,
  });
  geo.translate(0, 0, -thickness * 0.5);
  geo.computeVertexNormals();
  return geo;
}

function buildVaultRibGeo(halfSpan: number, rise: number, ribThick: number, depth: number): THREE.BufferGeometry {
  const outer = new THREE.Shape();
  outer.moveTo(-halfSpan, 0);
  outer.quadraticCurveTo(-halfSpan * 0.72, rise * 0.76, 0, rise);
  outer.quadraticCurveTo(halfSpan * 0.72, rise * 0.76, halfSpan, 0);
  const innerSpan = halfSpan - ribThick;
  const innerRise = rise - ribThick * 1.05;
  outer.lineTo(innerSpan, 0);
  outer.quadraticCurveTo(innerSpan * 0.72, innerRise * 0.76, 0, innerRise);
  outer.quadraticCurveTo(-innerSpan * 0.72, innerRise * 0.76, -innerSpan, 0);
  outer.closePath();

  const geo = new THREE.ExtrudeGeometry(outer, {
    depth,
    bevelEnabled: false,
    curveSegments: 12,
  });
  geo.translate(0, 0, -depth * 0.5);
  geo.computeVertexNormals();
  return geo;
}

function buildOculusRingGeo(outerR: number, innerR: number, depth: number): THREE.BufferGeometry {
  const shape = new THREE.Shape();
  shape.absarc(0, 0, outerR, 0, Math.PI * 2, false);
  const hole = new THREE.Path();
  hole.absarc(0, 0, innerR, 0, Math.PI * 2, true);
  shape.holes.push(hole);
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth,
    bevelEnabled: false,
    curveSegments: 24,
  });
  geo.translate(0, 0, -depth * 0.5);
  geo.computeVertexNormals();
  return geo;
}

export class WorldArchitectureKit {
  private readonly geoPool = new Map<string, THREE.BufferGeometry>();
  private readonly localTextures: THREE.Texture[] = [];
  private readonly localMaterials: THREE.Material[] = [];

  public readonly stainedGlassTex: THREE.CanvasTexture;
  public readonly stakesGlassTex: THREE.CanvasTexture;
  public readonly basaltTex: THREE.CanvasTexture;
  public readonly basaltBumpTex: THREE.CanvasTexture;
  public readonly lavaFallTex: THREE.CanvasTexture;
  public readonly lavaSplashTex: THREE.CanvasTexture;
  public readonly ornateTrimTex: THREE.CanvasTexture;
  public readonly ornateTrimBumpTex: THREE.CanvasTexture;
  public readonly cloudBankTex: THREE.CanvasTexture;
  public readonly manorStoneTex: THREE.CanvasTexture;
  public readonly stakesStoneTex: THREE.CanvasTexture;
  public readonly stoneBumpTex: THREE.CanvasTexture;
  public readonly slateTex: THREE.CanvasTexture;
  public readonly ironPatinaTex: THREE.CanvasTexture;
  public readonly ironSurfaceTex: THREE.CanvasTexture;
  public readonly heraldicBannerTex: THREE.CanvasTexture;
  public readonly pennantFlagTex: THREE.CanvasTexture;

  public readonly manorGlassMat: THREE.MeshStandardMaterial;
  public readonly stakesGlassMat: THREE.MeshStandardMaterial;
  public readonly manorTowerStoneMat: THREE.MeshStandardMaterial;
  public readonly stakesTowerStoneMat: THREE.MeshStandardMaterial;
  public readonly manorParapetMat: THREE.MeshStandardMaterial;
  public readonly stakesParapetMat: THREE.MeshStandardMaterial;
  public readonly tapestryMat: THREE.MeshStandardMaterial;
  public readonly pennantMat: THREE.MeshStandardMaterial;
  public readonly goldTrimMat: THREE.MeshStandardMaterial;
  public readonly wroughtIronMat: THREE.MeshStandardMaterial;
  public readonly warmLanternMat: THREE.MeshStandardMaterial;
  public readonly moonLanternMat: THREE.MeshStandardMaterial;
  public readonly basaltMat: THREE.MeshStandardMaterial;
  public readonly obsidianMat: THREE.MeshStandardMaterial;
  public readonly lavaFallMat: THREE.MeshStandardMaterial;
  public readonly lavaSplashMat: THREE.MeshBasicMaterial;
  public readonly lavaVeinMat: THREE.MeshStandardMaterial;
  public readonly geyserMat: THREE.MeshBasicMaterial;
  public readonly amethystMat: THREE.MeshStandardMaterial;
  public readonly amberCrystalMat: THREE.MeshStandardMaterial;
  public readonly manorFriezeMat: THREE.MeshStandardMaterial;
  public readonly stakesFriezeMat: THREE.MeshStandardMaterial;
  public readonly slateRoofMat: THREE.MeshStandardMaterial;
  public readonly pagodaRoofMat: THREE.MeshStandardMaterial;
  public readonly windmillSailMat: THREE.MeshStandardMaterial;
  public readonly clockDialMat: THREE.MeshStandardMaterial;
  public readonly cloudUpperMat: THREE.MeshBasicMaterial;
  public readonly cloudMidMat: THREE.MeshBasicMaterial;
  public readonly cloudDeepMat: THREE.MeshBasicMaterial;
  public readonly batWingMat: THREE.MeshStandardMaterial;

  constructor(private readonly instantiateModel: (key: 'gothic_arch' | 'spire_tower') => THREE.Object3D) {
    this.stainedGlassTex = makeCanvasTexture(256, 512, (ctx, w, h) => {
      ctx.fillStyle = '#282722';
      ctx.fillRect(0, 0, w, h);

      const cols = 4;
      const rows = 8;
      const cw = w / cols;
      const rh = h / rows;
      const palette = ['#a98b5d', '#6c5840', '#4b4e48', '#bd9c69', '#4b4436', '#867554'];
      for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
          const x = c * cw + 5;
          const y = r * rh + 5;
          const bw = cw - 10;
          const bh = rh - 10;
          const colHex = palette[(r * 3 + c * 2 + r % 2) % palette.length];
          const grad = ctx.createLinearGradient(x, y, x + bw, y + bh);
          grad.addColorStop(0, colHex);
          grad.addColorStop(1, '#3d392e');
          ctx.fillStyle = grad;
          ctx.fillRect(x, y, bw, bh);

          ctx.fillStyle = 'rgba(212, 194, 153, 0.10)';
          ctx.beginPath();
          ctx.moveTo(x + bw * 0.5, y + 6);
          ctx.lineTo(x + bw - 6, y + bh * 0.5);
          ctx.lineTo(x + bw * 0.5, y + bh - 6);
          ctx.lineTo(x + 6, y + bh * 0.5);
          ctx.closePath();
          ctx.fill();
        }
      }

      const cx = w * 0.5;
      const cy = h * 0.24;
      const rg = ctx.createRadialGradient(cx, cy, 4, cx, cy, w * 0.36);
      rg.addColorStop(0, 'rgba(226, 185, 113, 0.35)');
      rg.addColorStop(0.45, 'rgba(182, 140, 78, 0.18)');
      rg.addColorStop(0.8, 'rgba(94, 77, 51, 0.06)');
      rg.addColorStop(1, 'rgba(40, 39, 34, 0)');
      ctx.fillStyle = rg;
      ctx.beginPath();
      ctx.arc(cx, cy, w * 0.36, 0, Math.PI * 2);
      ctx.fill();

      ctx.strokeStyle = '#302e26';
      ctx.lineWidth = 4;
      for (let c = 1; c < cols; c++) {
        ctx.beginPath();
        ctx.moveTo(c * cw, 0);
        ctx.lineTo(c * cw, h);
        ctx.stroke();
      }
      for (let r = 1; r < rows; r++) {
        ctx.beginPath();
        ctx.moveTo(0, r * rh);
        ctx.lineTo(w, r * rh);
        ctx.stroke();
      }
      ctx.lineWidth = 9;
      ctx.strokeRect(4, 4, w - 8, h - 8);
    });

    this.stakesGlassTex = makeCanvasTexture(256, 512, (ctx, w, h) => {
      ctx.fillStyle = '#25292a';
      ctx.fillRect(0, 0, w, h);
      const cols = 4;
      const rows = 8;
      const cw = w / cols;
      const rh = h / rows;
      const palette = ['#756e5b', '#4b5250', '#b39a72', '#64665d', '#3c4547', '#9c8963'];
      for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
          const x = c * cw + 5;
          const y = r * rh + 5;
          const bw = cw - 10;
          const bh = rh - 10;
          const grad = ctx.createLinearGradient(x, y, x, y + bh);
          grad.addColorStop(0, palette[(r * 5 + c) % palette.length]);
          grad.addColorStop(1, '#353d3c');
          ctx.fillStyle = grad;
          ctx.fillRect(x, y, bw, bh);
        }
      }
      const cx = w * 0.5;
      const cy = h * 0.25;
      const rg = ctx.createRadialGradient(cx, cy, 4, cx, cy, w * 0.36);
      rg.addColorStop(0, 'rgba(225, 191, 129, 0.32)');
      rg.addColorStop(0.5, 'rgba(155, 133, 91, 0.14)');
      rg.addColorStop(1, 'rgba(37, 41, 42, 0)');
      ctx.fillStyle = rg;
      ctx.beginPath();
      ctx.arc(cx, cy, w * 0.36, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#2e3331';
      ctx.lineWidth = 7;
      ctx.strokeRect(4, 4, w - 8, h - 8);
    });

    this.manorStoneTex = makeCanvasTexture(256, 256, (ctx, w, h) => {
      drawAshlarTexture(
        ctx,
        w,
        h,
        6,
        4,
        '#6e6b60',
        (r, c) => {
          const v = 142 + Math.floor(stoneNoise(r, c, 107) * 23);
          return `rgb(${v + 10}, ${v + 6}, ${v - 5})`;
        },
        'rgba(226, 219, 201, 0.10)',
        'rgba(56, 53, 45, 0.10)'
      );
    });

    this.stakesStoneTex = makeCanvasTexture(256, 256, (ctx, w, h) => {
      drawAshlarTexture(
        ctx,
        w,
        h,
        6,
        4,
        '#666a66',
        (r, c) => {
          const v = 133 + Math.floor(stoneNoise(r, c, 107) * 24);
          return `rgb(${v - 2}, ${v + 2}, ${v + 3})`;
        },
        'rgba(211, 218, 209, 0.09)',
        'rgba(49, 53, 48, 0.11)'
      );
    });

    this.stoneBumpTex = makeCanvasTexture(256, 256, (ctx, w, h) => {
      drawAshlarTexture(
        ctx,
        w,
        h,
        6,
        4,
        '#707070',
        (r, c) => {
          const v = 158 + Math.floor(stoneNoise(r, c, 107) * 14);
          return `rgb(${v},${v},${v})`;
        },
        'rgba(195,195,195,0.12)',
        'rgba(96,96,96,0.12)',
        true
      );
    }, 1, 1, true);

    this.slateTex = makeCanvasTexture(256, 256, (ctx, w, h) => {
      drawAshlarTexture(ctx, w, h, 8, 6, '#444946', (r, c) => {
        const v = 72 + Math.floor(stoneNoise(r, c, 163) * 17);
        return `rgb(${v - 4},${v + 1},${v + 3})`;
      }, 'rgba(181,186,179,0.08)', 'rgba(31,35,34,0.12)');
    });

    this.ironPatinaTex = makeCanvasTexture(128, 128, (ctx, w, h) => {
      const image = ctx.createImageData(w, h);
      for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
          const i = (y * w + x) * 4;
          const rust = stoneNoise(Math.floor(x / 9), Math.floor(y / 15), 211) > 0.72;
          const grain = stoneNoise(x, y, 223) * 16;
          image.data[i] = (rust ? 104 : 77) + grain;
          image.data[i + 1] = (rust ? 66 : 79) + grain;
          image.data[i + 2] = (rust ? 42 : 77) + grain;
          image.data[i + 3] = 255;
        }
      }
      ctx.putImageData(image, 0, 0);
    });
    // Green stores roughness, blue stores metallic: rust patches are dielectric, exposed iron is metal.
    this.ironSurfaceTex = makeCanvasTexture(128, 128, (ctx, w, h) => {
      const image = ctx.createImageData(w, h);
      for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
          const i = (y * w + x) * 4;
          const rust = stoneNoise(Math.floor(x / 9), Math.floor(y / 15), 211) > 0.72;
          image.data[i] = 128;
          image.data[i + 1] = rust ? 230 : 165;
          image.data[i + 2] = rust ? 0 : 255;
          image.data[i + 3] = 255;
        }
      }
      ctx.putImageData(image, 0, 0);
    }, 1, 1, true);

    this.heraldicBannerTex = makeCanvasTexture(
      128,
      256,
      (ctx, w, h) => {
        ctx.clearRect(0, 0, w, h);
        // Pointed swallowtail crimson royal tapestry with gold trim & diamond crest
        ctx.beginPath();
        ctx.moveTo(4, 0);
        ctx.lineTo(w - 4, 0);
        ctx.lineTo(w - 4, h - 38);
        ctx.lineTo(w * 0.5, h - 4);
        ctx.lineTo(4, h - 38);
        ctx.closePath();
        const grad = ctx.createLinearGradient(0, 0, 0, h);
        grad.addColorStop(0, '#a8182e');
        grad.addColorStop(0.55, '#d4223b');
        grad.addColorStop(1, '#781020');
        ctx.fillStyle = grad;
        ctx.fill();

        ctx.strokeStyle = '#f2c144';
        ctx.lineWidth = 7;
        ctx.stroke();

        // Central golden diamond crest
        ctx.fillStyle = '#f2c144';
        ctx.beginPath();
        ctx.moveTo(w * 0.5, h * 0.25);
        ctx.lineTo(w * 0.76, h * 0.45);
        ctx.lineTo(w * 0.5, h * 0.65);
        ctx.lineTo(w * 0.24, h * 0.45);
        ctx.closePath();
        ctx.fill();
        ctx.fillStyle = '#5a0e1d';
        ctx.beginPath();
        ctx.arc(w * 0.5, h * 0.45, 13, 0, Math.PI * 2);
        ctx.fill();
      },
      1,
      1,
      false,
      true
    );

    this.pennantFlagTex = makeCanvasTexture(
      256,
      128,
      (ctx, w, h) => {
        ctx.clearRect(0, 0, w, h);
        ctx.beginPath();
        ctx.moveTo(0, 8);
        ctx.lineTo(w - 8, 22);
        ctx.lineTo(w - 46, h * 0.5);
        ctx.lineTo(w - 8, h - 22);
        ctx.lineTo(0, h - 8);
        ctx.closePath();
        const g = ctx.createLinearGradient(0, 0, w, 0);
        g.addColorStop(0, '#c81c36');
        g.addColorStop(0.7, '#ec344a');
        g.addColorStop(1, '#961224');
        ctx.fillStyle = g;
        ctx.fill();

        ctx.strokeStyle = '#f6ca52';
        ctx.lineWidth = 6;
        ctx.stroke();

        ctx.fillStyle = '#f6ca52';
        ctx.fillRect(14, h * 0.5 - 5, w * 0.58, 10);
      },
      1,
      1,
      false,
      true
    );

    this.basaltTex = makeCanvasTexture(256, 256, (ctx, w, h) => {
      ctx.fillStyle = '#4b4c48';
      ctx.fillRect(0, 0, w, h);
      for (let i = 0; i < 6; i++) {
        const x0 = (i / 6) * w;
        const shade = 75 + ((i * 19) % 15);
        ctx.fillStyle = `rgb(${shade}, ${shade + 2}, ${shade})`;
        ctx.fillRect(x0 + 2, 0, w / 6 - 4, h);
        ctx.fillStyle = 'rgba(185, 188, 171, 0.07)';
        ctx.fillRect(x0 + 2, 0, 2, h);
        ctx.fillStyle = 'rgba(25, 29, 27, 0.22)';
        ctx.fillRect(x0 + w / 6 - 4, 0, 2, h);
      }
      for (let r = 0; r < 6; r++) {
        const y = r * (h / 6) + ((r * 13) % 14);
        ctx.strokeStyle = 'rgba(26, 31, 27, 0.32)';
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(w * 0.5, y + 4);
        ctx.lineTo(w, y - 2);
        ctx.stroke();
      }
      for (let k = 0; k < 180; k++) {
        const px = (k * 73) % w;
        const py = (k * 137) % h;
        ctx.fillStyle = k % 3 === 0 ? 'rgba(185, 187, 167, 0.10)' : 'rgba(24, 29, 27, 0.14)';
        ctx.fillRect(px, py, 3, 2);
      }
    }, 1, 2);

    this.basaltBumpTex = makeCanvasTexture(256, 256, (ctx, w, h) => {
      ctx.fillStyle = '#9a9a9a';
      ctx.fillRect(0, 0, w, h);
      for (let i = 0; i < 6; i++) {
        const x0 = (i / 6) * w;
        ctx.fillStyle = '#dadada';
        ctx.fillRect(x0 + 3, 0, 4, h);
        ctx.fillStyle = '#323232';
        ctx.fillRect(x0 + w / 6 - 4, 0, 4, h);
      }
      for (let r = 0; r < 6; r++) {
        const y = r * (h / 6) + ((r * 13) % 14);
        ctx.strokeStyle = '#1c1c1c';
        ctx.lineWidth = 4;
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(w * 0.5, y + 4);
        ctx.lineTo(w, y - 2);
        ctx.stroke();
      }
    }, 1, 2, true);

    this.lavaFallTex = makeCanvasTexture(256, 256, (ctx, w, h) => {
      const base = ctx.createLinearGradient(0, 0, w, 0);
      base.addColorStop(0.0, '#6a1004');
      base.addColorStop(0.18, '#ef3c06');
      base.addColorStop(0.5, '#ffcb36');
      base.addColorStop(0.82, '#ef3c06');
      base.addColorStop(1.0, '#6a1004');
      ctx.fillStyle = base;
      ctx.fillRect(0, 0, w, h);

      for (let i = 0; i < 16; i++) {
        const cx = 20 + ((i * 53) % (w - 40));
        const streamW = 6 + (i % 4) * 4;
        const g = ctx.createLinearGradient(cx - streamW, 0, cx + streamW, 0);
        const core = i % 2 === 0 ? 'rgba(255, 250, 185, 0.92)' : 'rgba(255, 165, 38, 0.72)';
        g.addColorStop(0, 'rgba(255, 100, 10, 0)');
        g.addColorStop(0.5, core);
        g.addColorStop(1, 'rgba(255, 100, 10, 0)');
        ctx.fillStyle = g;
        ctx.fillRect(cx - streamW, 0, streamW * 2, h);
      }

      for (let i = 0; i < 14; i++) {
        const cx = 18 + ((i * 67) % (w - 36));
        const cy = (i * 41) % h;
        ctx.fillStyle = 'rgba(42, 10, 6, 0.56)';
        ctx.beginPath();
        ctx.ellipse(cx, cy, 7 + (i % 4) * 3, 16 + (i % 3) * 8, 0, 0, Math.PI * 2);
        ctx.fill();
      }
    }, 1, 2.2);

    this.lavaSplashTex = makeCanvasTexture(
      128,
      128,
      (ctx, w, h) => {
        ctx.clearRect(0, 0, w, h);
        const c = w * 0.5;
        const g = ctx.createRadialGradient(c, c, 4, c, c, c);
        g.addColorStop(0.0, 'rgba(255, 248, 190, 0.95)');
        g.addColorStop(0.45, 'rgba(255, 145, 28, 0.74)');
        g.addColorStop(0.78, 'rgba(220, 48, 8, 0.34)');
        g.addColorStop(1.0, 'rgba(220, 48, 8, 0)');
        ctx.fillStyle = g;
        ctx.fillRect(0, 0, w, h);
      },
      1,
      1,
      false,
      true
    );

    this.ornateTrimTex = makeCanvasTexture(256, 256, (ctx, w, h) => {
      ctx.fillStyle = '#a09a89';
      ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = 'rgba(236, 227, 204, 0.09)';
      ctx.fillRect(0, 8, w, 10);
      ctx.fillRect(0, h - 18, w, 10);
      ctx.fillStyle = 'rgba(52, 50, 42, 0.20)';
      ctx.fillRect(0, 20, w, 8);
      ctx.fillRect(0, h - 28, w, 8);
      for (let x = 0; x < w; x += 32) {
        ctx.fillStyle = 'rgba(224, 214, 187, 0.08)';
        ctx.beginPath();
        ctx.moveTo(x + 16, 44);
        ctx.lineTo(x + 28, h * 0.5);
        ctx.lineTo(x + 16, h - 44);
        ctx.lineTo(x + 4, h * 0.5);
        ctx.closePath();
        ctx.fill();
        ctx.strokeStyle = 'rgba(46, 46, 38, 0.22)';
        ctx.lineWidth = 1.5;
        ctx.stroke();
      }
    }, 2, 1);

    this.ornateTrimBumpTex = makeCanvasTexture(256, 256, (ctx, w, h) => {
      ctx.fillStyle = '#909090';
      ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = '#dcdcdc';
      ctx.fillRect(0, 8, w, 10);
      ctx.fillRect(0, h - 18, w, 10);
      for (let x = 0; x < w; x += 32) {
        ctx.fillStyle = '#e6e6e6';
        ctx.beginPath();
        ctx.moveTo(x + 16, 44);
        ctx.lineTo(x + 28, h * 0.5);
        ctx.lineTo(x + 16, h - 44);
        ctx.lineTo(x + 4, h * 0.5);
        ctx.closePath();
        ctx.fill();
      }
    }, 2, 1, true);

    this.cloudBankTex = makeCanvasTexture(256, 256, (ctx, w, h) => {
      ctx.clearRect(0, 0, w, h);
      const puffs: [number, number, number, number][] = [
        [54, 128, 52, 0.56],
        [114, 112, 68, 0.68],
        [178, 128, 58, 0.56],
        [218, 146, 42, 0.44],
        [88, 152, 56, 0.50],
        [152, 156, 62, 0.52],
      ];
      for (const [px, py, r, a] of puffs) {
        const g = ctx.createRadialGradient(px, py, 4, px, py, r);
        g.addColorStop(0.0, `rgba(186, 222, 255, ${a})`);
        g.addColorStop(0.5, `rgba(98, 148, 226, ${a * 0.62})`);
        g.addColorStop(1.0, 'rgba(32, 58, 118, 0)');
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(px, py, r, 0, Math.PI * 2);
        ctx.fill();
      }
    });

    this.localTextures.push(
      this.stainedGlassTex,
      this.stakesGlassTex,
      this.basaltTex,
      this.basaltBumpTex,
      this.lavaFallTex,
      this.lavaSplashTex,
      this.ornateTrimTex,
      this.ornateTrimBumpTex,
      this.cloudBankTex,
      this.manorStoneTex,
      this.stakesStoneTex,
      this.stoneBumpTex,
      this.slateTex,
      this.ironPatinaTex,
      this.ironSurfaceTex,
      this.heraldicBannerTex,
      this.pennantFlagTex
    );

    this.manorGlassMat = new THREE.MeshStandardMaterial({
      map: this.stainedGlassTex,
      emissive: 0xffb35d,
      emissiveMap: this.stainedGlassTex,
      emissiveIntensity: 1.45,
      roughness: 0.34,
      metalness: 0,
      side: THREE.DoubleSide,
    });
    this.stakesGlassMat = new THREE.MeshStandardMaterial({
      map: this.stakesGlassTex,
      emissive: 0xdfb777,
      emissiveMap: this.stakesGlassTex,
      emissiveIntensity: 0.32,
      roughness: 0.38,
      metalness: 0,
      side: THREE.DoubleSide,
    });
    this.manorTowerStoneMat = new THREE.MeshStandardMaterial({
      color: 0x8c91ad,
      map: this.manorStoneTex,
      bumpMap: this.stoneBumpTex,
      bumpScale: 0.035,
      roughness: 0.91,
      metalness: 0,
    });
    this.stakesTowerStoneMat = new THREE.MeshStandardMaterial({
      map: this.stakesStoneTex,
      bumpMap: this.stoneBumpTex,
      bumpScale: 0.035,
      roughness: 0.90,
      metalness: 0,
    });
    this.manorParapetMat = new THREE.MeshStandardMaterial({
      map: this.manorStoneTex,
      bumpMap: this.stoneBumpTex,
      bumpScale: 0.03,
      color: 0xa0a5ba,
      roughness: 0.92,
      metalness: 0,
    });
    this.stakesParapetMat = new THREE.MeshStandardMaterial({
      map: this.stakesStoneTex,
      bumpMap: this.stoneBumpTex,
      bumpScale: 0.03,
      color: 0xd5d9d5,
      roughness: 0.92,
      metalness: 0,
    });
    this.tapestryMat = new THREE.MeshStandardMaterial({
      map: this.heraldicBannerTex,
      transparent: true,
      alphaTest: 0.2,
      roughness: 0.91,
      side: THREE.DoubleSide,
    });
    this.pennantMat = new THREE.MeshStandardMaterial({
      map: this.pennantFlagTex,
      transparent: true,
      alphaTest: 0.2,
      roughness: 0.88,
      side: THREE.DoubleSide,
    });
    this.goldTrimMat = new THREE.MeshStandardMaterial({
      color: 0x9c8252,
      metalness: 1,
      roughness: 0.56,
    });
    this.wroughtIronMat = new THREE.MeshStandardMaterial({
      map: this.ironPatinaTex,
      roughnessMap: this.ironSurfaceTex,
      metalnessMap: this.ironSurfaceTex,
      metalness: 1,
      roughness: 1,
    });
    this.warmLanternMat = new THREE.MeshStandardMaterial({
      color: 0xebc68b,
      emissive: 0xf3a648,
      emissiveIntensity: 1.10,
      roughness: 0.36,
    });
    this.moonLanternMat = new THREE.MeshStandardMaterial({
      color: 0xdac49a,
      emissive: 0xe9b869,
      emissiveIntensity: 0.85,
      roughness: 0.38,
    });
    this.basaltMat = new THREE.MeshStandardMaterial({
      map: this.basaltTex,
      bumpMap: this.basaltBumpTex,
      bumpScale: 0.06,
      color: 0xd8d7cd,
      roughness: 0.94,
      metalness: 0,
    });
    this.obsidianMat = new THREE.MeshStandardMaterial({
      color: 0x343a38,
      roughness: 0.38,
      metalness: 0,
    });
    this.lavaFallMat = new THREE.MeshStandardMaterial({
      map: this.lavaFallTex,
      emissive: 0xff6214,
      emissiveMap: this.lavaFallTex,
      emissiveIntensity: 1.95,
      roughness: 0.26,
      side: THREE.DoubleSide,
    });
    this.lavaSplashMat = new THREE.MeshBasicMaterial({
      map: this.lavaSplashTex,
      transparent: true,
      opacity: 0.92,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.lavaVeinMat = new THREE.MeshStandardMaterial({
      color: 0xff8a24,
      emissive: 0xff4608,
      emissiveIntensity: 2.25,
      roughness: 0.30,
    });
    this.geyserMat = new THREE.MeshBasicMaterial({
      map: this.lavaFallTex,
      color: 0xff9238,
      transparent: true,
      opacity: 0.68,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.amethystMat = new THREE.MeshStandardMaterial({
      color: 0x8e859e,
      roughness: 0.30,
      metalness: 0,
    });
    this.amberCrystalMat = new THREE.MeshStandardMaterial({
      color: 0xbe9556,
      roughness: 0.32,
      metalness: 0,
    });
    this.manorFriezeMat = new THREE.MeshStandardMaterial({
      map: this.ornateTrimTex,
      bumpMap: this.ornateTrimBumpTex,
      bumpScale: 0.025,
      color: 0xc9c2ad,
      roughness: 0.91,
      metalness: 0,
    });
    this.stakesFriezeMat = new THREE.MeshStandardMaterial({
      map: this.ornateTrimTex,
      bumpMap: this.ornateTrimBumpTex,
      bumpScale: 0.025,
      color: 0xb4beb7,
      roughness: 0.92,
      metalness: 0,
    });
    this.slateRoofMat = new THREE.MeshStandardMaterial({
      map: this.slateTex,
      roughness: 0.84,
      metalness: 0,
    });
    this.pagodaRoofMat = new THREE.MeshStandardMaterial({
      map: this.slateTex,
      color: 0xc5cec7,
      roughness: 0.88,
      metalness: 0,
    });
    this.windmillSailMat = new THREE.MeshStandardMaterial({
      color: 0xb6b3a1,
      roughness: 0.93,
      side: THREE.DoubleSide,
    });
    this.clockDialMat = new THREE.MeshStandardMaterial({
      color: 0xb5ab8e,
      emissive: 0xd5b16e,
      emissiveIntensity: 0.12,
      roughness: 0.72,
    });
    this.cloudUpperMat = new THREE.MeshBasicMaterial({
      map: this.cloudBankTex,
      color: 0xa6b1b6,
      transparent: true,
      opacity: 0.34,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    this.cloudMidMat = new THREE.MeshBasicMaterial({
      map: this.cloudBankTex,
      color: 0x73848c,
      transparent: true,
      opacity: 0.42,
      depthWrite: false,
    });
    this.cloudDeepMat = new THREE.MeshBasicMaterial({
      color: 0x34464e,
      transparent: true,
      opacity: 0.54,
      depthWrite: false,
    });
    this.batWingMat = new THREE.MeshStandardMaterial({
      color: 0x292723,
      roughness: 0.72,
      metalness: 0,
      side: THREE.DoubleSide,
    });

    for (const mat of [this.manorTowerStoneMat, this.stakesTowerStoneMat,
      this.manorParapetMat, this.stakesParapetMat]) useWorldMasonryUv(mat);
    useWorldMasonryUv(this.slateRoofMat, 2.4, 2.4);
    useWorldMasonryUv(this.pagodaRoofMat, 2.4, 2.4);

    this.localMaterials.push(
      this.manorGlassMat,
      this.stakesGlassMat,
      this.manorTowerStoneMat,
      this.stakesTowerStoneMat,
      this.manorParapetMat,
      this.stakesParapetMat,
      this.tapestryMat,
      this.pennantMat,
      this.goldTrimMat,
      this.wroughtIronMat,
      this.warmLanternMat,
      this.moonLanternMat,
      this.basaltMat,
      this.obsidianMat,
      this.lavaFallMat,
      this.lavaSplashMat,
      this.lavaVeinMat,
      this.geyserMat,
      this.amethystMat,
      this.amberCrystalMat,
      this.manorFriezeMat,
      this.stakesFriezeMat,
      this.slateRoofMat,
      this.pagodaRoofMat,
      this.windmillSailMat,
      this.clockDialMat,
      this.cloudUpperMat,
      this.cloudMidMat,
      this.cloudDeepMat,
      this.batWingMat
    );
  }

  public updateAnimatedTextures(dt: number, elapsed: number): void {
    this.lavaFallTex.offset.y = (this.lavaFallTex.offset.y + dt * 0.68) % 1;
    this.cloudBankTex.offset.x = (this.cloudBankTex.offset.x + dt * 0.015) % 1;
    this.amethystMat.emissiveIntensity = 1.42 + Math.sin(elapsed * 2.6) * 0.16;
    this.amberCrystalMat.emissiveIntensity = 1.52 + Math.cos(elapsed * 3.1) * 0.16;
  }

  private getGeo<T extends THREE.BufferGeometry>(key: string, create: () => T): T {
    let g = this.geoPool.get(key) as T | undefined;
    if (!g) {
      g = create();
      this.geoPool.set(key, g);
    }
    return g;
  }

  private box(w: number, h: number, d: number): THREE.BoxGeometry {
    return this.getGeo(`box:${w.toFixed(2)}:${h.toFixed(2)}:${d.toFixed(2)}`, () => new THREE.BoxGeometry(w, h, d));
  }

  private cyl(rt: number, rb: number, h: number, segs: number): THREE.CylinderGeometry {
    return this.getGeo(
      `cyl:${rt.toFixed(2)}:${rb.toFixed(2)}:${h.toFixed(2)}:${segs}`,
      () => new THREE.CylinderGeometry(rt, rb, h, segs)
    );
  }

  private cone(r: number, h: number, segs: number): THREE.ConeGeometry {
    return this.getGeo(`cone:${r.toFixed(2)}:${h.toFixed(2)}:${segs}`, () => new THREE.ConeGeometry(r, h, segs));
  }

  private plane(w: number, h: number): THREE.PlaneGeometry {
    return this.getGeo(`plane:${w.toFixed(2)}:${h.toFixed(2)}`, () => new THREE.PlaneGeometry(w, h));
  }

  private torus(r: number, tube: number, rSeg: number, tSeg: number): THREE.TorusGeometry {
    return this.getGeo(
      `torus:${r.toFixed(2)}:${tube.toFixed(2)}:${rSeg}:${tSeg}`,
      () => new THREE.TorusGeometry(r, tube, rSeg, tSeg)
    );
  }

  private dodec(r: number, detail: number): THREE.DodecahedronGeometry {
    return this.getGeo(`dodec:${r.toFixed(2)}:${detail}`, () => new THREE.DodecahedronGeometry(r, detail));
  }

  private hexUnit(): THREE.CylinderGeometry {
    return this.getGeo('hexUnit', () => new THREE.CylinderGeometry(1, 1, 1, 6));
  }

  private octUnit(): THREE.CylinderGeometry {
    return this.getGeo('octUnit', () => new THREE.CylinderGeometry(0.96, 1.04, 1, 8));
  }

  private crystalShard(): THREE.BufferGeometry {
    return this.getGeo('crystalShard', buildCrystalPrismGeo);
  }

  private bayArcadeGeo(): THREE.BufferGeometry {
    return this.getGeo('bayArcade', () => buildPointedArchSpandrelGeo(6.45, 2.8, 0.56, 0.52, 2.35));
  }

  private lancetHoodGeo(): THREE.BufferGeometry {
    return this.getGeo('lancetHood', () => buildPointedArchSpandrelGeo(1.0, 1.0, 0.30, 0.12, 0.82));
  }

  private viaductArchGeo(): THREE.BufferGeometry {
    return this.getGeo('viaductArch', () => buildPointedArchSpandrelGeo(9.8, 3.6, 1.35, 0.75, 2.85));
  }

  private vaultRibGeo(): THREE.BufferGeometry {
    return this.getGeo('vaultRib', () => buildVaultRibGeo(TRACK_HALF_WIDTH + 0.55, 4.75, 0.62, 0.86));
  }

  private oculusRingGeo(): THREE.BufferGeometry {
    return this.getGeo('oculusRing', () => buildOculusRingGeo(2.35, 1.82, 0.36));
  }

  private freezeStatic(obj: THREE.Object3D): void {
    obj.traverse((child) => {
      child.matrixAutoUpdate = false;
      child.updateMatrix();
    });
  }

  private emitInstanced(
    group: THREE.Group,
    geo: THREE.BufferGeometry,
    mat: THREE.Material,
    matrices: THREE.Matrix4[],
    receiveShadow = false
  ): void {
    if (matrices.length === 0) return;
    const inst = new THREE.InstancedMesh(geo, mat, matrices.length);
    for (let i = 0; i < matrices.length; i++) {
      inst.setMatrixAt(i, matrices[i]);
    }
    inst.instanceMatrix.needsUpdate = true;
    inst.computeBoundingSphere();
    inst.receiveShadow = receiveShadow;
    inst.matrixAutoUpdate = false;
    inst.updateMatrix();
    group.add(inst);
  }

  private pushLantern(
    acc: SegmentArchAccumulator,
    x: number,
    y: number,
    z: number,
    isMoon: boolean,
    scale = 1.0
  ): void {
    const coreList = isMoon ? acc.moonLanternCores : acc.warmLanternCores;
    pushArchMat(coreList, x, y, z, 0, 0, 0, 0.24 * scale, 0.34 * scale, 0.24 * scale);
    pushArchMat(acc.ironParts, x, y + 0.18 * scale, z, 0, 0, 0, 0.34 * scale, 0.06 * scale, 0.34 * scale);
    pushArchMat(acc.ironParts, x, y - 0.18 * scale, z, 0, 0, 0, 0.32 * scale, 0.06 * scale, 0.32 * scale);
    pushArchMat(acc.lanternCaps, x, y + 0.30 * scale, z, 0, Math.PI * 0.25, 0, 0.28 * scale, 0.22 * scale, 0.28 * scale);
    // Corner iron cage bars
    const cr = 0.14 * scale;
    for (const cx of [-cr, cr]) {
      for (const cz of [-cr, cr]) {
        pushArchMat(acc.ironParts, x + cx, y, z + cz, 0, 0, 0, 0.03 * scale, 0.34 * scale, 0.03 * scale);
      }
    }
  }

  // ==================== 1. SUBSTRUCTURE: VIADUCT PIERS, LAVA SEA & CLOUD BANKS ====================

  public buildFloorSubstructure(
    group: THREE.Group,
    spec: TrackSegmentSpec,
    wm: ArchWorldMats,
    acc: SegmentArchAccumulator
  ): void {
    const zCenter = spec.zStart - spec.length * 0.5;
    if (spec.world === 'caves') {
      const lava = new THREE.Mesh(this.plane(440, spec.length + 1), wm.lavaMat);
      lava.rotation.x = -Math.PI * 0.5;
      lava.position.set(0, -7.2, zCenter);
      this.freezeStatic(lava);
      group.add(lava);
    } else if (spec.world === 'stakes') {
      const cloudMid = new THREE.Mesh(this.plane(430, spec.length + 1), this.cloudMidMat);
      cloudMid.rotation.x = -Math.PI * 0.5;
      cloudMid.position.set(0, -11.5, zCenter);
      const cloudDeep = new THREE.Mesh(this.plane(460, spec.length + 1), this.cloudDeepMat);
      cloudDeep.rotation.x = -Math.PI * 0.5;
      cloudDeep.position.set(0, -16.8, zCenter);
      this.freezeStatic(cloudMid);
      this.freezeStatic(cloudDeep);
      group.add(cloudMid, cloudDeep);

      for (const zOff of [3, 9, 15, 21]) {
        const z = spec.zStart - zOff;
        for (const sx of [-1, 1]) {
          const bankX = sx * (14.5 + ((spec.index * 3 + zOff + (sx > 0 ? 5 : 0)) % 4) * 5.2);
          pushArchMat(
            acc.cloudWispsUpper,
            bankX,
            -6.2 - ((spec.index + zOff) % 3) * 0.85,
            z,
            -Math.PI * 0.5,
            0,
            sx * 0.25 + (spec.index % 3) * 0.15,
            1.45 + (zOff % 3) * 0.35,
            1.15,
            1
          );
          pushArchMat(
            acc.cloudWispsMid,
            sx * (26 + ((spec.index + zOff) % 3) * 8),
            -8.9,
            z - 2,
            -Math.PI * 0.5,
            0,
            0,
            2.1,
            1.5,
            1
          );
        }
      }
    }

    if (spec.floor === 'gap_full' || spec.floor === 'glider_chasm') return;

    let pierXs: number[];
    if (spec.floor === 'narrow_center') {
      pierXs = [-1.55, 1.55];
    } else if (spec.floor === 'gap_left') {
      pierXs = [-1.1, TRACK_HALF_WIDTH - 1.05];
    } else if (spec.floor === 'gap_right') {
      pierXs = [-(TRACK_HALF_WIDTH - 1.05), 1.1];
    } else {
      pierXs = [-(TRACK_HALF_WIDTH - 1.05), TRACK_HALF_WIDTH - 1.05];
    }

    const pierZOffsets = [6.0, 18.0];
    for (const zOff of pierZOffsets) {
      const pierZ = spec.zStart - zOff;
      if (spec.world === 'caves') {
        for (const px of pierXs) {
          const sx = px < 0 ? -1 : 1;
          pushArchMat(acc.basaltHexColumns, px, -4.6, pierZ, 0, 0.2, 0, 1.05, 7.6, 1.05);
          pushArchMat(acc.basaltHexColumns, px + sx * 0.72, -5.3, pierZ + 0.6, 0, 0.7, 0, 0.75, 6.2, 0.75);
          pushArchMat(acc.lavaGlowVeins, px, -6.95, pierZ, 0, 0, 0, 1.45, 0.55, 1.45);
        }
        if (spec.floor === 'solid') {
          pushArchMat(acc.obsidianSlabs, 0, -2.65, pierZ, 0, 0, 0, 10.6, 1.05, 1.65);
        }
      } else {
        for (const px of pierXs) {
          const sx = px < 0 ? -1 : 1;
          pushArchMat(acc.piers, px, -14.8, pierZ);
          pushArchMat(acc.archTrimBlocks, px, -1.25, pierZ, 0, 0, 0, 2.05, 0.85, 2.55);
          pushArchMat(acc.stonePillars, px + sx * 0.65, -7.2, pierZ, 0, 0, 0, 0.72, 11.5, 1.28);
          if (spec.world === 'stakes') {
            pushArchMat(acc.goldParts, px, -1.68, pierZ, 0, 0, 0, 2.15, 0.22, 2.65);
          }
        }
        if (spec.floor === 'solid') {
          pushArchMat(acc.viaductArches, 0, -4.85, pierZ);
        }
      }
    }

    if (spec.world !== 'caves' && (spec.floor === 'solid' || spec.floor === 'gap_center')) {
      for (const sx of [-1, 1]) {
        const edgeX = sx * (TRACK_HALF_WIDTH - 1.05);
        pushArchMat(acc.viaductArches, edgeX, -4.85, zCenter, 0, Math.PI * 0.5, 0, 1.05, 1.0, 0.85);
      }
    }
  }

  // ==================== 2. LAYERED WALLS (RECESSED ARCH BAYS, WINDOWS & BUTTRESSES) ====================

  public buildArchitecturalWall(
    group: THREE.Group,
    spec: TrackSegmentSpec,
    xInner: number,
    wallHeight: number,
    wm: ArchWorldMats,
    banners: THREE.Object3D[],
    acc: SegmentArchAccumulator,
    isParkourWall: boolean
  ): void {
    const world = spec.world;
    const zStart = spec.zStart;
    const length = spec.length;
    const zCenter = zStart - length * 0.5;
    const sign = xInner < 0 ? 1 : -1;
    const out = -sign;

    // A) Continuous lower ashlar masonry dado (y = -0.35..2.30) keeps wall-run surface flush at ±6.50m
    const dadoH = 2.68;
    const dadoThick = 1.48;
    const dadoMesh = new THREE.Mesh(this.box(dadoThick, dadoH, length), wm.wallMat);
    dadoMesh.position.set(xInner + out * (dadoThick * 0.5), dadoH * 0.5 - 0.35, zCenter);
    dadoMesh.receiveShadow = true;
    this.freezeStatic(dadoMesh);
    group.add(dadoMesh);

    // B) Recessed upper wall back-slab (set back 0.42m outward so bays & lancet windows have real shadow depth!)
    const upperH = wallHeight - 2.25;
    const upperThick = 1.12;
    const upperMesh = new THREE.Mesh(this.box(upperThick, upperH, length), wm.wallMat);
    upperMesh.position.set(xInner + out * (upperThick * 0.5 + 0.42), 2.25 + upperH * 0.5, zCenter);
    upperMesh.receiveShadow = true;
    this.freezeStatic(upperMesh);
    group.add(upperMesh);

    // Wall-run climb stringcourses strictly BELOW window sills / geode pockets (never slicing across stained glass!)
    for (const ledgeY of [2.36, 3.16]) {
      pushArchMat(acc.wallLedges, xInner + sign * 0.02, ledgeY, zCenter);
    }
    if (world === 'stakes' || world === 'trials') {
      pushArchMat(acc.goldParts, xInner + out * 0.03, 2.48, zCenter, 0, 0, 0, 0.14, 0.16, length);
    }
    if (isParkourWall) {
      for (let off = 4.5; off < length - 2.0; off += 4.5) {
        pushArchMat(acc.wallChevrons, xInner + sign * 0.04, 2.95, zStart - off, 0.42);
        pushArchMat(acc.wallChevrons, xInner + sign * 0.04, 2.38, zStart - off, -0.42);
      }
    }

    // C) Stepped Gothic / Basalt Buttress Piers at zOffset = 0.55, 8.0, 16.0, 23.45
    const pierZList = [0.55, 8.0, 16.0, 23.45];
    for (const pOff of pierZList) {
      const pz = zStart - pOff;
      if (world === 'caves') {
        pushArchMat(
          acc.basaltHexColumns,
          xInner + out * 0.54,
          wallHeight * 0.5 - 0.35,
          pz,
          0,
          0.3,
          0,
          0.62,
          wallHeight + 0.4,
          0.68
        );
        pushArchMat(
          acc.basaltHexColumns,
          xInner + out * 1.28,
          wallHeight * 0.38 - 0.35,
          pz,
          0,
          0.8,
          0,
          0.74,
          wallHeight * 0.78,
          0.78
        );
        if (!spec.hasRoof) {
          pushArchMat(acc.basaltHexColumns, xInner + out * 0.68, wallHeight + 0.85, pz, 0, 0.15, 0, 0.58, 2.6, 0.58);
        }
      } else {
        pushArchMat(
          acc.stonePillars,
          xInner + out * 0.69,
          wallHeight * 0.5 - 0.25,
          pz,
          0,
          0,
          0,
          1.38,
          wallHeight - 0.1,
          0.96
        );
        pushArchMat(acc.stonePillars, xInner + out * 1.70, 3.4, pz, 0, 0, 0, 0.92, 7.4, 0.86);
        pushArchMat(acc.archTrimBlocks, xInner + out * 0.72, 2.38, pz, 0, 0, 0, 1.54, 0.34, 1.14);
        pushArchMat(acc.archTrimBlocks, xInner + out * 0.72, wallHeight - 0.45, pz, 0, 0, 0, 1.56, 0.44, 1.18);
        if (world === 'stakes' || world === 'trials') {
          pushArchMat(acc.goldParts, xInner + out * 0.66, wallHeight - 0.18, pz, 0, 0, 0, 1.62, 0.20, 1.24);
        }
        if (!spec.hasRoof) {
          pushArchMat(acc.stonePillars, xInner + out * 0.90, wallHeight + 0.75, pz, 0, 0, 0, 0.78, 1.65, 0.78);
          pushArchMat(
            acc.pinnacleCones,
            xInner + out * 0.90,
            wallHeight + 2.25,
            pz,
            0,
            Math.PI * 0.25,
            0,
            0.62,
            1.45,
            0.62
          );
          if (world === 'stakes' || world === 'trials') {
            pushArchMat(acc.goldParts, xInner + out * 0.90, wallHeight + 3.05, pz, 0, 0, 0, 0.14, 0.48, 0.14);
          }
        }
      }
    }

    // D) Recessed Architectural Bays (zOffset = 4.25, 12.0, 19.75)
    const bayCenters = [4.25, 12.0, 19.75];
    for (let bi = 0; bi < bayCenters.length; bi++) {
      const bz = zStart - bayCenters[bi];
      if (world === 'caves') {
        if (bi === 1) {
          pushArchMat(acc.lavaGlowVeins, xInner + out * 0.36, 6.2, bz, 0.28, 0, 0, 0.12, 3.1, 0.22);
          pushArchMat(acc.lavaGlowVeins, xInner + out * 0.36, 7.6, bz + 0.35, -0.34, 0, 0, 0.12, 1.9, 0.18);
        } else {
          // Dark obsidian host-rock outcrop + embedded crystalline geode pocket
          pushArchMat(acc.obsidianHexRocks, xInner + out * 0.36, 6.0, bz, 0.1, 0.3, 0, 0.75, 1.25, 1.35);
          const shardTarget = (spec.index + bi) % 2 === 0 ? acc.amethystShards : acc.amberShards;
          for (let k = -1; k <= 1; k++) {
            pushArchMat(
              shardTarget,
              xInner + out * 0.26,
              6.0 + Math.abs(k) * 0.32,
              bz + k * 0.58,
              k * 0.22,
              0,
              sign * (0.45 + Math.abs(k) * 0.15),
              0.70,
              1.55 - Math.abs(k) * 0.25,
              0.70
            );
          }
        }
        pushArchMat(acc.obsidianSlabs, xInner + out * 0.32, wallHeight - 1.15, bz, 0, 0, out * 0.08, 0.85, 1.05, 6.2);
      } else {
        const archBottomY = wallHeight - 3.0;
        pushArchMat(acc.bayArcades, xInner + out * 0.28, archBottomY, bz, 0, Math.PI * 0.5, 0, 1.0, 1.0, 1.0);

        const friezeTarget = world === 'stakes' || world === 'trials' ? acc.friezeStakesBlocks : acc.friezeManorBlocks;
        pushArchMat(friezeTarget, xInner + out * 0.38, 2.72, bz, 0, 0, 0, 0.18, 0.54, 6.5);

        if (bi === 1) {
          const rod = new THREE.Mesh(this.cyl(0.055, 0.055, 1.85, 8), this.goldTrimMat);
          rod.rotation.x = Math.PI * 0.5;
          rod.position.set(xInner + out * 0.14, 8.25, bz);
          this.freezeStatic(rod);
          const tapestry = new THREE.Mesh(this.plane(1.62, 3.85), this.tapestryMat);
          tapestry.rotation.y = sign * Math.PI * 0.5;
          tapestry.position.set(xInner + out * 0.20, 6.32, bz);
          banners.push(tapestry);
          group.add(rod, tapestry);

          const glassList = world === 'stakes' || world === 'trials' ? acc.stakesGlassPanes : acc.manorGlassPanes;
          for (const dz of [-2.05, 2.05]) {
            pushArchMat(glassList, xInner + out * 0.39, 5.75, bz + dz, 0, 0, 0, 0.12, 3.35, 0.88);
            pushArchMat(acc.archTrimBlocks, xInner + out * 0.26, 4.02, bz + dz, 0, 0, 0, 0.28, 0.24, 1.16);
            pushArchMat(acc.lancetHoods, xInner + out * 0.26, 7.10, bz + dz, 0, Math.PI * 0.5, 0, 1.16, 0.92, 1.0);
          }
        } else {
          const glassList = world === 'stakes' || world === 'trials' ? acc.stakesGlassPanes : acc.manorGlassPanes;
          const winY = wallHeight > 11.5 ? 6.45 : 5.72;
          const winH = wallHeight > 11.5 ? 5.10 : 3.85;
          pushArchMat(glassList, xInner + out * 0.40, winY, bz, 0, 0, 0, 0.12, winH, 2.35);
          pushArchMat(acc.archTrimBlocks, xInner + out * 0.26, winY - winH * 0.5 - 0.12, bz, 0, 0, 0, 0.34, 0.26, 2.78);
          for (const dz of [-1.25, 1.25]) {
            pushArchMat(acc.archTrimBlocks, xInner + out * 0.26, winY, bz + dz, 0, 0, 0, 0.26, winH + 0.15, 0.24);
          }
          pushArchMat(acc.archTrimBlocks, xInner + out * 0.28, winY, bz, 0, 0, 0, 0.22, winH, 0.14);
          pushArchMat(acc.archTrimBlocks, xInner + out * 0.28, winY + 0.25, bz, 0, 0, 0, 0.22, 0.16, 2.38);
          pushArchMat(
            acc.lancetHoods,
            xInner + out * 0.26,
            winY + winH * 0.5 - 0.35,
            bz,
            0,
            Math.PI * 0.5,
            0,
            2.76,
            1.35,
            1.0
          );
        }
      }
    }

    // E) Wrought-iron hanging wall lanterns & torch sconces at piers (y >= 5.6m, clear of wall-run!)
    for (const [idxOff, offset] of [6, 18].entries()) {
      if (offset >= length) continue;
      const z = zStart - offset;
      const torchY = idxOff === 0 ? 5.65 : 7.85;
      pushArchMat(acc.wallBrackets, xInner + sign * 0.10, torchY, z);
      acc.torches.push({
        x: xInner + sign * 0.24,
        y: torchY + 0.04,
        z,
        rotZ: -sign * 0.18,
        scale: 1.22,
      });
    }
    if (world !== 'caves') {
      for (const lzOff of [8, 16]) {
        const lz = zStart - lzOff;
        pushArchMat(acc.ironParts, xInner + sign * 0.18, 7.85, lz, 0, 0, 0, 0.52, 0.10, 0.10);
        pushArchMat(acc.ironParts, xInner + sign * 0.38, 7.48, lz, 0, 0, 0, 0.05, 0.65, 0.05);
        this.pushLantern(acc, xInner + sign * 0.38, 6.96, lz, world === 'stakes' || world === 'trials', 1.08);
      }
    }

    // F) Open-Air Wall Crest: Crisp Parapet Battlements & Corbels OR Jagged Basalt Wall Crown
    if (!spec.hasRoof) {
      const topX = xInner + out * 0.74;
      if (world === 'caves') {
        for (let off = 2.5; off < length; off += 4.5) {
          const h = 2.2 + ((spec.index + off) % 3) * 0.9;
          pushArchMat(
            acc.basaltHexColumns,
            topX + out * 0.12,
            wallHeight + h * 0.4 - 0.4,
            zStart - off,
            0,
            off * 0.4,
            out * 0.08,
            0.76,
            h,
            0.76
          );
        }
      } else {
        const cornice = new THREE.Mesh(this.box(1.66, 0.38, length), wm.archMat);
        cornice.position.set(topX, wallHeight - 0.32, zCenter);
        this.freezeStatic(cornice);
        group.add(cornice);

        for (let off = 1; off < length; off += 2) {
          pushArchMat(acc.archTrimBlocks, xInner + out * 0.16, wallHeight - 0.70, zStart - off, 0, 0, 0, 0.46, 0.42, 0.34);
        }
        for (let off = 2; off < length; off += 4) {
          pushArchMat(acc.parapetBlocks, topX, wallHeight + 0.34, zStart - off, 0, 0, 0, 1.12, 1.06, 1.88);
          pushArchMat(acc.merlonCaps, topX, wallHeight + 0.94, zStart - off, 0, 0, 0, 1.24, 0.18, 2.02);
        }
      }
    }
  }

  // ==================== 3. OPEN-EDGE PARAPET (LOW CURBS & EXTERIOR LANTERN STANDARDS) ====================

  public buildOpenEdgeParapet(
    group: THREE.Group,
    world: WorldId,
    xEdge: number,
    zStart: number,
    length: number,
    wm: ArchWorldMats,
    acc: SegmentArchAccumulator
  ): void {
    const zCenter = zStart - length * 0.5;
    const out = xEdge < 0 ? -1 : 1;

    if (world === 'caves') {
      const curb = new THREE.Mesh(this.box(0.62, 0.40, length), this.obsidianMat);
      curb.position.set(xEdge, 0.18, zCenter);
      this.freezeStatic(curb);
      group.add(curb);

      for (const offset of [4, 10, 16, 21]) {
        if (offset >= length) continue;
        const h = 0.72 + ((offset + 1) % 3) * 0.25;
        pushArchMat(acc.basaltHexColumns, xEdge + out * 0.18, h * 0.45, zStart - offset, 0, offset * 0.5, out * 0.12, 0.52, h, 0.52);
      }
      pushArchMat(acc.basaltHexColumns, xEdge + out * 0.38, 0.55, zCenter, 0, 0.3, 0, 0.48, 1.25, 0.48);
      acc.torches.push({ x: xEdge + out * 0.38, y: 1.18, z: zCenter, rotZ: 0, scale: 1.22 });
      return;
    }

    const curbMat = world === 'stakes' ? this.stakesParapetMat : this.manorParapetMat;
    const curb = new THREE.Mesh(this.box(0.58, 0.44, length), curbMat);
    curb.position.set(xEdge, 0.22, zCenter);
    this.freezeStatic(curb);
    group.add(curb);

    if (world === 'stakes') {
      pushArchMat(acc.goldParts, xEdge, 0.48, zCenter, 0, 0, 0, 0.64, 0.08, length);
    }

    for (let offset = 2; offset < length; offset += 4) {
      pushArchMat(acc.parapetBlocks, xEdge, 0.64, zStart - offset, 0, 0, 0, 0.56, 0.44, 1.75);
      pushArchMat(acc.merlonCaps, xEdge, 0.90, zStart - offset, 0, 0, 0, 0.66, 0.10, 1.88);
    }

    const postX = xEdge + out * 0.46;
    pushArchMat(acc.stonePillars, postX, 0.72, zCenter, 0, 0, 0, 0.52, 1.48, 0.52);
    acc.torches.push({ x: postX, y: 1.48, z: zCenter, rotZ: 0, scale: 1.25 });
    if (world === 'stakes') {
      pushArchMat(acc.ironParts, postX + out * 0.14, 2.55, zCenter, 0, 0, 0, 0.09, 2.4, 0.09);
      pushArchMat(acc.ironParts, postX - out * 0.08, 3.68, zCenter, 0, 0, 0, 0.44, 0.08, 0.08);
      this.pushLantern(acc, postX - out * 0.22, 3.24, zCenter, true, 0.96);
    }
    void wm;
  }

  // ==================== 4. VAULTED NAVE CATHEDRAL & SUBTERRANEAN CAVERN ROOF ====================

  public buildVaultedRoof(
    group: THREE.Group,
    spec: TrackSegmentSpec,
    wm: ArchWorldMats,
    acc: SegmentArchAccumulator
  ): void {
    const zCenter = spec.zStart - spec.length * 0.5;
    const isCaves = spec.world === 'caves';

    const ribOffsets = [0.55, 8.0, 16.0, 23.45];
    const ribMat = isCaves ? this.obsidianMat : wm.archMat;
    const ribMatrices: THREE.Matrix4[] = [];
    for (const off of ribOffsets) {
      pushArchMat(ribMatrices, 0, 10.55, spec.zStart - off);
      for (const sx of [-1, 1]) {
        if (isCaves) {
          pushArchMat(acc.basaltHexColumns, sx * (TRACK_HALF_WIDTH + 0.58), 5.3, spec.zStart - off, 0, 0.3, 0, 0.72, 11.2, 0.72);
        } else {
          pushArchMat(acc.stonePillars, sx * (TRACK_HALF_WIDTH + 0.58), 5.3, spec.zStart - off, 0, 0, 0, 0.96, 11.2, 1.06);
          pushArchMat(acc.archTrimBlocks, sx * (TRACK_HALF_WIDTH + 0.54), 10.75, spec.zStart - off, 0, 0, 0, 1.24, 0.46, 1.24);
        }
      }
      if (!isCaves) {
        pushArchMat(acc.archTrimBlocks, 0, 15.05, spec.zStart - off, 0, 0, 0, 1.15, 0.85, 1.12);
      }
    }
    this.emitInstanced(group, this.vaultRibGeo(), ribMat, ribMatrices);

    const roofSlopeW = Math.hypot(TRACK_HALF_WIDTH + 1.05, 4.4);
    const roofAngle = Math.atan2(4.4, TRACK_HALF_WIDTH + 1.05);
    const roofPaneMats: THREE.Matrix4[] = [];
    for (const sx of [-1, 1]) {
      pushArchMat(roofPaneMats, sx * (TRACK_HALF_WIDTH + 0.5) * 0.5, 13.05, zCenter, 0, 0, sx * -roofAngle);
    }
    this.emitInstanced(group, this.box(roofSlopeW, 0.44, spec.length), wm.roofUndersideMat, roofPaneMats);

    if (isCaves) {
      pushArchMat(acc.lavaGlowVeins, 0, 14.95, zCenter, 0, 0, 0, 0.35, 0.22, spec.length * 0.86);
      for (const off of [4.25, 12.0, 19.75]) {
        const z = spec.zStart - off;
        for (const sx of [-4.6, -1.8, 1.8, 4.6]) {
          const h = 2.0 + ((Math.abs(sx) + off + spec.index) % 3) * 0.75;
          pushArchMat(
            acc.caveStalactites,
            sx,
            13.6 - Math.abs(sx) * 0.32,
            z,
            Math.PI,
            (sx + off) * 0.4,
            0,
            0.68,
            h,
            0.68
          );
        }
        // Host-rock nodules cradling overhead cavern crystal geodes
        pushArchMat(acc.obsidianHexRocks, -5.6, 12.1, z, 0, 0.4, 0, 1.25, 1.05, 1.25);
        pushArchMat(acc.obsidianHexRocks, 5.6, 12.1, z, 0, 0.8, 0, 1.25, 1.05, 1.25);
        pushArchMat(acc.amberShards, -5.3, 11.9, z, 0.2, 0, -2.35, 1.05, 1.15, 1.05);
        pushArchMat(acc.amethystShards, 5.3, 11.9, z, -0.2, 0, 2.35, 1.05, 1.15, 1.05);
      }
      return;
    }

    const diagSpan = Math.hypot(TRACK_WIDTH + 0.6, 8.0);
    const diagYaw = Math.atan2(8.0, TRACK_WIDTH + 0.6);
    const diagMatrices: THREE.Matrix4[] = [];
    for (const bzOff of [4.25, 12.0, 19.75]) {
      const bz = spec.zStart - bzOff;
      for (const sYaw of [-diagYaw, diagYaw]) {
        pushArchMat(diagMatrices, 0, 14.45, bz, 0, sYaw, 0, diagSpan, 0.36, 0.40);
      }
    }
    this.emitInstanced(group, this.box(1, 1, 1), wm.archMat, diagMatrices);

    if (spec.index % 2 === 0) {
      const chain = new THREE.Mesh(this.cyl(0.06, 0.06, 4.1, 6), this.wroughtIronMat);
      chain.position.set(0, 12.95, zCenter);
      this.freezeStatic(chain);
      const outerRing = new THREE.Mesh(this.torus(2.05, 0.11, 8, 22), this.wroughtIronMat);
      outerRing.rotation.x = Math.PI * 0.5;
      outerRing.position.set(0, 10.88, zCenter);
      this.freezeStatic(outerRing);
      const innerRing = new THREE.Mesh(this.torus(1.05, 0.08, 6, 16), this.goldTrimMat);
      innerRing.rotation.x = Math.PI * 0.5;
      innerRing.position.set(0, 11.15, zCenter);
      this.freezeStatic(innerRing);
      group.add(chain, outerRing, innerRing);

      for (let ci = 0; ci < 8; ci++) {
        const ang = (ci / 8) * Math.PI * 2;
        pushArchMat(acc.warmLanternCores, Math.cos(ang) * 2.05, 11.18, zCenter + Math.sin(ang) * 2.05, 0, 0, 0, 0.20, 0.44, 0.20);
      }
    } else {
      const oculusFrame = new THREE.Mesh(this.oculusRingGeo(), wm.archMat);
      oculusFrame.rotation.x = Math.PI * 0.5;
      oculusFrame.position.set(0, 14.42, zCenter);
      this.freezeStatic(oculusFrame);

      const oculusGlass = new THREE.Mesh(this.cyl(1.88, 1.88, 0.12, 20), this.manorGlassMat);
      oculusGlass.position.set(0, 14.48, zCenter);
      this.freezeStatic(oculusGlass);
      group.add(oculusFrame, oculusGlass);
    }
  }

  // ==================== 5. GATEHOUSE ARCHWAYS & BASALT LAVA CAVE PORTALS ====================

  public buildGatehouse(
    group: THREE.Group,
    spec: TrackSegmentSpec,
    wm: ArchWorldMats,
    isRoofTransition: boolean,
    acc: SegmentArchAccumulator
  ): void {
    const zPos = spec.zStart - 1.0;

    if (spec.world === 'caves') {
      for (const sx of [-1, 1]) {
        const baseX = sx * (TRACK_HALF_WIDTH + 1.65);
        pushArchMat(acc.basaltHexColumns, baseX, 5.4, zPos, 0, 0.2, 0, 1.45, 11.4, 1.45);
        pushArchMat(acc.basaltHexColumns, baseX + sx * 1.45, 6.8, zPos - 0.8, 0, 0.7, 0, 1.75, 14.5, 1.75);
        pushArchMat(acc.basaltHexColumns, baseX + sx * 0.35, 3.8, zPos + 1.2, 0, 1.1, 0, 1.20, 8.2, 1.20);
        pushArchMat(acc.lavaGlowVeins, baseX - sx * 0.65, 4.6, zPos + 0.55, 0, 0, sx * 0.08, 0.26, 7.6, 0.28);

        const bx = sx * (TRACK_HALF_WIDTH + 1.05);
        pushArchMat(acc.obsidianHexRocks, bx, 0.35, zPos + 0.3, 0, 0.4, 0, 1.35, 1.05, 1.35);
        pushArchMat(acc.amberShards, bx, 0.6, zPos + 0.65, 0.18, 0, -sx * 0.25, 0.92, 2.25, 0.92);
        pushArchMat(acc.amethystShards, bx + sx * 0.45, 0.5, zPos - 0.55, -0.22, 0, -sx * 0.35, 0.82, 1.85, 0.82);
      }
      // Jagged stepped volcanic obsidian cave arch brow (zero smooth castle box!)
      for (let i = -3; i <= 3; i++) {
        const u = i / 3;
        const ax = u * 7.2;
        const ay = 11.4 - u * u * 2.2;
        pushArchMat(acc.obsidianSlabs, ax, ay, zPos, 0, u * 0.2, -u * 0.32, 3.4, 2.2, 2.6);
        pushArchMat(acc.basaltHexColumns, ax, ay + 1.4, zPos - 0.3, 0, i * 0.5, -u * 0.2, 1.15, 2.6 - Math.abs(u) * 0.8, 1.15);
      }
      pushArchMat(acc.lavaGlowVeins, 0, 10.15, zPos + 1.05, 0, 0, 0, 9.6, 0.28, 0.26);
      for (const sx of [-4.2, -2.1, 0, 2.1, 4.2]) {
        pushArchMat(acc.caveStalactites, sx, 9.3, zPos + 0.4, Math.PI, sx * 0.4, 0, 0.72, 1.9, 0.72);
      }
      return;
    }

    const gatehouse = this.instantiateModel('gothic_arch');
    gatehouse.position.set(0, 0, spec.zStart - 0.8);
    gatehouse.scale.set(1.18, spec.hasRoof || isRoofTransition ? 1.32 : 1.18, 1.05);
    if (spec.world === 'stakes' || spec.world === 'trials') {
      gatehouse.traverse((obj) => {
        if ((obj as THREE.Mesh).isMesh) {
          const m = obj as THREE.Mesh;
          const remap = (mat: THREE.Material) =>
            mat.name.includes('Arch_WindowGlow') ? wm.towerWinMat : mat;
          m.material = Array.isArray(m.material) ? m.material.map(remap) : remap(m.material);
        }
      });
    }
    this.freezeStatic(gatehouse);
    group.add(gatehouse);

    // True octagonal flanking gatehouse barbican drum turrets!
    const winList = spec.world === 'stakes' || spec.world === 'trials' ? acc.stakesGlassPanes : acc.manorGlassPanes;
    const roofList = spec.world === 'stakes' ? acc.pagodaRoofs : acc.slateRoofCones;
    for (const sx of [-1, 1]) {
      const tx = sx * (TRACK_HALF_WIDTH + 2.65);
      pushArchMat(acc.octagonalTowers, tx, 4.6, zPos, 0, Math.PI * 0.125, 0, 1.85, 10.2, 1.85);
      pushArchMat(acc.archTrimBlocks, tx, 9.85, zPos, 0, 0, 0, 3.85, 0.48, 3.85);
      pushArchMat(acc.octagonalTowers, tx, 11.4, zPos, 0, Math.PI * 0.125, 0, 1.72, 2.8, 1.72);
      // Camera-facing & track-facing glowing lancet arrow-slits
      pushArchMat(winList, tx, 11.4, zPos + 1.66, 0, Math.PI * 0.5, 0, 0.16, 1.65, 0.76);
      pushArchMat(winList, tx, 6.2, zPos + 1.76, 0, Math.PI * 0.5, 0, 0.16, 2.25, 0.76);
      pushArchMat(winList, tx - sx * 1.68, 6.2, zPos, 0, 0, 0, 0.16, 2.25, 0.76);
      pushArchMat(roofList, tx, 15.2, zPos, 0, 0, 0, 2.45, 5.2, 2.45);
      if (spec.world === 'stakes' || spec.world === 'trials') {
        pushArchMat(acc.goldParts, tx, 12.85, zPos, 0, 0, 0, 3.9, 0.24, 3.9);
        pushArchMat(acc.goldParts, tx, 18.0, zPos, 0, 0, 0, 0.22, 1.1, 0.22);
      }
    }
  }

  // ==================== 6. OPEN-AIR MONUMENTAL VISTAS (ALL 3 WORLDS) ====================

  public buildOpenAirVista(
    group: THREE.Group,
    spec: TrackSegmentSpec,
    wm: ArchWorldMats,
    banners: THREE.Object3D[],
    ambientMovers: ArchAmbientMover[],
    acc: SegmentArchAccumulator
  ): void {
    const zCenter = spec.zStart - spec.length * 0.5;

    for (const offset of [6, 18]) {
      const z = spec.zStart - offset;
      for (const sx of [-1, 1]) {
        if (spec.world === 'stakes') {
          pushArchMat(acc.flagPoles, sx * (TRACK_HALF_WIDTH + 0.92), 2.6, z);
          pushArchMat(acc.flagFinials, sx * (TRACK_HALF_WIDTH + 0.92), 5.32, z);
          const flag = new THREE.Mesh(this.plane(1.92, 1.05), this.pennantMat);
          flag.position.set(sx * (TRACK_HALF_WIDTH + 1.90), 4.5, z);
          if (sx < 0) flag.rotation.y = Math.PI;
          banners.push(flag);
          group.add(flag);
        }

        if (offset !== 6) continue;

        const variant = (spec.index + (sx > 0 ? 1 : 0)) % 4;
        const distX = sx * (27.5 + ((spec.index * 5 + (sx > 0 ? 2 : 0)) % 4) * 4.8);
        const farX = sx * (56.0 + ((spec.index * 7 + (sx > 0 ? 1 : 3)) % 4) * 7.0);

        if (spec.world === 'caves') {
          this.buildCavesCalderaFlank(group, spec, sx, distX, farX, z, variant, ambientMovers, acc);
        } else if (spec.world === 'stakes') {
          this.buildStakesCitadelFlank(group, spec, wm, sx, distX, farX, z, variant, ambientMovers, acc);
        } else if (spec.world === 'trials') {
          // Trials combines gilded clockwork citadel towers + emerald crystal monoliths
          this.buildStakesCitadelFlank(group, spec, wm, sx, distX, farX, z, (variant + 1) % 4, ambientMovers, acc);
          if ((spec.index + (sx > 0 ? 1 : 0)) % 2 === 0) {
            const cx = sx * (TRACK_HALF_WIDTH + 6.2);
            pushArchMat(acc.basaltHexColumns, cx, -3.5, z - 2, 0, 0.3, 0, 1.15, 7.6, 1.15);
            pushArchMat(acc.amethystShards, cx, 0.9, z - 2, 0.1, 0, -sx * 0.2, 0.95, 2.8, 0.95);
          }
        } else {
          // Alternate dense castle walls with longer views of the skyline.
          const setback = (spec.index + (sx > 0 ? 2 : 0)) % 3 === 0 ? 12 : 0;
          this.buildManorGothicFlank(group, spec, wm, sx, distX + sx * setback, farX, z, variant, acc);
        }
      }
    }

    if (spec.world === 'caves' && spec.index % 3 === 1) {
      const archZ = zCenter - 2;
      for (let i = -3; i <= 3; i++) {
        const u = i / 3;
        const ax = u * 23.0;
        const ay = 20.6 - u * u * 5.8;
        const rotZ = -u * 0.42;
        pushArchMat(acc.obsidianSlabs, ax, ay, archZ, 0, u * 0.15, rotZ, 8.2, 2.8, 3.6);
        if (Math.abs(i) <= 2) {
          pushArchMat(acc.caveStalactites, ax, ay - 2.3, archZ + 0.4, Math.PI, i * 0.7, 0, 0.95, 2.9, 0.95);
        }
      }
      pushArchMat(acc.lavaGlowVeins, 0, 19.6, archZ + 1.65, 0, 0, 0, 9.5, 0.35, 0.3);
    }

    if (spec.world === 'manor' && spec.index % 2 === 0) {
      for (let bi = 0; bi < 2; bi++) {
        const batGroup = new THREE.Group();
        const body = new THREE.Mesh(this.getGeo('bat-body', () => new THREE.OctahedronGeometry(0.15, 1)), this.batWingMat);
        body.scale.set(1, 0.85, 2.1);
        const wing = this.getGeo('bat-wing', () => {
          const outline = new THREE.Shape();
          outline.moveTo(0, 0.12);
          outline.lineTo(0.46, 0.41);
          outline.lineTo(1.1, 0.24);
          outline.quadraticCurveTo(0.78, 0.14, 0.72, -0.13);
          outline.quadraticCurveTo(0.55, -0.02, 0.4, -0.24);
          outline.quadraticCurveTo(0.25, -0.13, 0, -0.29);
          outline.closePath();
          return new THREE.ShapeGeometry(outline, 4).rotateX(-Math.PI / 2);
        });
        const wingL = new THREE.Mesh(wing, this.batWingMat);
        wingL.scale.x = -1;
        const wingR = new THREE.Mesh(wing, this.batWingMat);
        batGroup.add(body, wingL, wingR);
        const basePos = new THREE.Vector3((bi === 0 ? -1 : 1) * 4.5, 10.2 + bi * 2.4, zCenter);
        batGroup.position.copy(basePos);
        group.add(batGroup);
        ambientMovers.push({
          obj: batGroup,
          kind: 'bat',
          wings: [wingL, wingR],
          basePos,
          phase: spec.index * 1.4 + bi * Math.PI,
          speed: 1.45 + bi * 0.35,
          radius: 5.5 + bi * 2.2,
        });
      }
    }
  }

  private buildManorGothicFlank(
    group: THREE.Group,
    spec: TrackSegmentSpec,
    wm: ArchWorldMats,
    sx: number,
    distX: number,
    farX: number,
    z: number,
    variant: number,
    acc: SegmentArchAccumulator
  ): void {
    if (variant === 0 || variant === 2) {
      const towerTopY = 3.6 + (spec.index % 3) * 3.4;
      const tower = this.instantiateModel('spire_tower');
      tower.position.set(distX, towerTopY, z - 5);
      tower.rotation.y = (spec.index * 0.7 + (sx > 0 ? 0.5 : 2.1)) % (Math.PI * 2);
      const scaleXZ = 1.08 + (spec.index % 3) * 0.14;
      tower.scale.set(scaleXZ, 1.12 + ((spec.index + 1) % 3) * 0.14, scaleXZ);
      tower.traverse((obj) => {
        if ((obj as THREE.Mesh).isMesh) {
          const m = obj as THREE.Mesh;
          const remap = (mat: THREE.Material) => {
            if (mat.name.includes('Tower_Roof')) return wm.towerRoofMat;
            if (mat.name.includes('Tower_WindowGlow')) return wm.towerWinMat;
            return mat;
          };
          m.material = Array.isArray(m.material) ? m.material.map(remap) : remap(m.material);
        }
      });
      this.freezeStatic(tower);
      group.add(tower);

      towerShaft(acc.stonePillars, distX, towerTopY, z - 5, 6.2, 6.2);
      pushArchMat(acc.archTrimBlocks, distX, towerTopY + 0.1, z - 5, 0, 0, 0, 6.9, 0.75, 6.9);
      pushArchMat(acc.manorGlassPanes, distX, towerTopY - 3.2, z - 5 + 3.15, 0, Math.PI * 0.5, 0, 0.25, 3.6, 1.6);
    } else {
      const belfryH = 26 + (spec.index % 3) * 6;
      const topY = belfryH - 10;
      towerShaft(acc.stonePillars, distX, topY, z - 5, 6.8, 6.8);
      for (let y = topY - 9; y >= -16; y -= 8) {
        pushArchMat(acc.archTrimBlocks, distX, y, z - 5, 0, 0, 0, 7.14, 0.42, 7.14);
        for (const offset of [-1.35, 1.35]) {
          pushArchMat(acc.manorGlassPanes, distX + offset, y - 3.7, z - 1.55, 0, 0, 0, 1.05, 3.1, 0.16);
          pushArchMat(acc.manorGlassPanes, distX - sx * 3.45, y - 3.7, z - 5 + offset, 0, 0, 0, 0.16, 3.1, 1.05);
        }
      }
      pushArchMat(acc.archTrimBlocks, distX, topY, z - 5, 0, 0, 0, 7.6, 0.9, 7.6);
      pushArchMat(acc.stonePillars, distX, topY + 3.2, z - 5, 0, 0, 0, 4.8, 5.6, 4.8);
      // Both track-facing & camera-facing stained-glass windows on shaft & belfry!
      pushArchMat(acc.manorGlassPanes, distX - sx * 2.42, topY + 3.1, z - 5, 0, 0, 0, 0.25, 3.8, 2.2);
      pushArchMat(acc.manorGlassPanes, distX, topY + 3.1, z - 5 + 2.42, 0, Math.PI * 0.5, 0, 0.25, 3.8, 2.2);
      pushArchMat(acc.manorGlassPanes, distX, topY - 4.5, z - 5 + 3.45, 0, Math.PI * 0.5, 0, 0.25, 4.4, 1.9);
      pushArchMat(acc.manorGlassPanes, distX - sx * 3.45, topY - 4.5, z - 5, 0, 0, 0, 0.25, 4.4, 1.9);
      pushArchMat(acc.slateRoofPyramids, distX, topY + 10.5, z - 5, 0, Math.PI * 0.25, 0, 4.3, 9.6, 4.3);
      for (const cx of [-2.8, 2.8]) {
        for (const cz of [-2.8, 2.8]) {
          pushArchMat(acc.stonePillars, distX + cx, topY + 1.8, z - 5 + cz, 0, 0, 0, 1.35, 3.4, 1.35);
          pushArchMat(acc.slateRoofCones, distX + cx, topY + 4.9, z - 5 + cz, 0, 0, 0, 1.15, 2.9, 1.15);
        }
      }
    }

    const keepH = 38 + ((spec.index * 3 + (sx > 0 ? 2 : 0)) % 4) * 8;
    const kBaseY = keepH * 0.5 - 16;
    const kTopY = keepH - 16;
    towerShaft(acc.parapetBlocks, farX, kTopY - 8, z - 9, 14.5, 13.5);
    for (let y = kTopY - 10; y >= -17; y -= 9) {
      pushArchMat(acc.archTrimBlocks, farX, y, z - 9, 0, 0, 0, 14.9, 0.6, 13.9);
      for (const dx of [-4, 0, 4]) {
        pushArchMat(acc.manorGlassPanes, farX + dx, y - 4, z - 2.2, 0, 0, 0, 1.6, 3.8, 0.24);
      }
    }
    pushArchMat(acc.stonePillars, farX, kBaseY + 2, z - 9, 0, 0, 0, 10.6, keepH, 10.6);
    pushArchMat(acc.archTrimBlocks, farX, kTopY + 2, z - 9, 0, 0, 0, 11.6, 1.4, 11.6);
    pushArchMat(acc.slateRoofPyramids, farX, kTopY + 11.5, z - 9, 0, Math.PI * 0.25, 0, 8.4, 17.5, 8.4);
    for (const cx of [-4.6, 4.6]) {
      pushArchMat(acc.stonePillars, farX + cx, kTopY + 4.5, z - 5.2, 0, 0, 0, 2.6, 7.2, 2.6);
      pushArchMat(acc.slateRoofCones, farX + cx, kTopY + 10.5, z - 5.2, 0, 0, 0, 2.1, 5.4, 2.1);
    }
    const glassKeepList = acc.manorGlassPanes;
    pushArchMat(glassKeepList, farX - sx * 5.35, kTopY - 6, z - 9, 0, 0, 0, 0.4, 5.4, 2.4);
    pushArchMat(acc.archTrimBlocks, farX - sx * 5.25, kTopY - 6, z - 9, 0, 0, 0, 0.45, 5.4, 0.22);
    pushArchMat(glassKeepList, farX, kTopY - 6, z - 3.65, 0, 0, 0, 2.4, 5.4, 0.4);
    pushArchMat(acc.archTrimBlocks, farX, kTopY - 6, z - 3.60, 0, 0, 0, 0.22, 5.4, 0.45);
    pushArchMat(glassKeepList, farX - sx * 7.3, kTopY - 14, z - 6.8, 0, 0, 0, 0.4, 3.8, 1.5);
    pushArchMat(glassKeepList, farX - sx * 7.3, kTopY - 14, z - 11.2, 0, 0, 0, 0.4, 3.8, 1.5);
  }

  private buildCavesCalderaFlank(
    group: THREE.Group,
    spec: TrackSegmentSpec,
    sx: number,
    distX: number,
    farX: number,
    z: number,
    variant: number,
    ambientMovers: ArchAmbientMover[],
    acc: SegmentArchAccumulator
  ): void {
    // 1. Molten Lava Waterfalls cascading cleanly in front-facing basalt channels (unobstructed!)
    const hasWaterfall = (spec.index + (sx > 0 ? 1 : 0)) % 2 === 0;
    const wfX = sx * (21.5 + (spec.index % 2) * 3.0);
    const wfZ = z - 4.0;
    if (hasWaterfall) {
      const wfTopY = 17.0 + (spec.index % 3) * 3.0;
      const wfHeight = wfTopY + 7.4;

      // Framing basalt cliff wings strictly behind/beside the channel so waterfall is 100% visible!
      pushArchMat(acc.basaltHexColumns, wfX - sx * 3.8, 8.5, wfZ - 3.2, 0, 0.3, 0, 2.4, 34, 2.4);
      pushArchMat(acc.basaltHexColumns, wfX + sx * 3.8, 11.5, wfZ - 2.6, 0, 0.8, 0, 2.7, 38, 2.7);
      pushArchMat(acc.basaltHexColumns, wfX + sx * 1.4, wfTopY * 0.5 - 4.0, wfZ - 3.0, 0, 0.5, 0, 2.6, wfTopY + 8, 2.6);
      // Carved obsidian spillway notch + recessed lava crest capped by volcanic brow rock (no protruding bar!)
      pushArchMat(acc.obsidianSlabs, wfX + sx * 0.8, wfTopY - 0.55, wfZ - 1.2, 0, -sx * 0.22, 0, 5.2, 1.9, 4.2);
      pushArchMat(acc.lavaGlowVeins, wfX - sx * 0.1, wfTopY - 0.30, wfZ - 0.1, 0, -sx * 0.22, 0, 3.6, 0.42, 1.1);
      pushArchMat(acc.obsidianSlabs, wfX + sx * 0.6, wfTopY + 0.75, wfZ - 1.4, 0, -sx * 0.22, 0, 5.6, 1.2, 4.6);

      // Wide glowing waterfall curtain angled toward camera & track!
      pushArchMat(
        acc.lavaWaterfallPlanes,
        wfX,
        wfTopY - wfHeight * 0.5,
        wfZ,
        0,
        -sx * Math.PI * 0.22,
        0,
        4.2,
        wfHeight,
        1
      );
      pushArchMat(acc.lavaSplashRings, wfX - sx * 0.8, -6.95, wfZ + 0.6, -Math.PI * 0.5, 0, 0, 8.2, 8.2, 1);
    } else {
      // Stepped hexagonal basalt column organ-pipe cluster
      const clusterCenterX = distX * 0.84;
      const baseHeights = [14, 21, 29, 19, 11];
      for (let ci = 0; ci < baseHeights.length; ci++) {
        const colH = baseHeights[ci] + ((spec.index * 3 + ci) % 4) * 3.2;
        const colR = 1.65 + (ci % 3) * 0.55;
        const ox = (ci - 2) * 2.2 * sx;
        const oz = ((ci % 2) * 2.8 - 1.4) + (ci - 2) * 1.1;
        pushArchMat(
          acc.basaltHexColumns,
          clusterCenterX + ox,
          colH * 0.5 - 10.5,
          z - 4 + oz,
          0,
          ci * 0.4,
          0,
          colR,
          colH,
          colR
        );
      }
    }

    // 2. Jagged Layered Obsidian Cliff Shelves anchored solidly into Caldera Rim Basalt Megacolumns
    const rimH = 44 + ((spec.index * 5 + variant * 3) % 4) * 10;
    pushArchMat(acc.basaltHexColumns, farX, rimH * 0.5 - 12, z - 8, 0, 0.25, 0, 6.2, rimH, 6.2);
    pushArchMat(acc.basaltHexColumns, farX - sx * 7.5, rimH * 0.36 - 12, z - 2, 0, 0.7, 0, 4.8, rimH * 0.74, 4.8);
    pushArchMat(acc.basaltHexColumns, farX + sx * 6.5, rimH * 0.42 - 12, z - 14, 0, 1.1, 0, 5.4, rimH * 0.85, 5.4);
    // Supporting stepped basalt buttress column under lower shelves reaching deep into magma sea (y <= -9m)
    pushArchMat(acc.basaltHexColumns, farX - sx * 8.2, 1.5, z - 6, 0, 0.45, 0, 3.8, 22.0, 3.8);

    for (let tier = 0; tier < 3; tier++) {
      const shelfY = 2.0 + tier * 7.5 + (spec.index % 2) * 2.2;
      const shelfX = farX - sx * (6.8 - tier * 1.6);
      pushArchMat(
        acc.obsidianSlabs,
        shelfX,
        shelfY,
        z - 6 + tier * 2.0,
        0,
        sx * (0.22 + tier * 0.14),
        sx * 0.06,
        9.4 - tier * 1.2,
        2.2,
        8.6
      );
    }

    // 3. Glowing Crystalline Amethyst & Amber Geode Veins grounded on basalt sea-stacks & cliff columns
    if ((spec.index + (sx > 0 ? 1 : 0)) % 2 === 0) {
      const bx = sx * (TRACK_HALF_WIDTH + 6.4);
      const by = -1.6;
      const bz = z - 2;
      // Grounded hexagonal basalt sea-stack plunging cleanly into the magma sea + obsidian host rock
      pushArchMat(acc.basaltHexColumns, bx, -4.4, bz, 0, 0.3, 0, 1.75, 6.6, 1.75);
      pushArchMat(acc.obsidianHexRocks, bx, by + 0.4, bz, 0.2, 0.4, 0, 2.2, 1.6, 2.2);
      const isAmethyst = (spec.index + (sx > 0 ? 0 : 1)) % 2 === 0;
      const shardList = isAmethyst ? acc.amethystShards : acc.amberShards;
      for (let k = 0; k < 4; k++) {
        pushArchMat(
          shardList,
          bx + (k - 1.5) * 0.55,
          by + 1.05 + (k % 2) * 0.35,
          bz + (k - 1.5) * 0.42,
          (k - 1.5) * 0.18,
          k * 0.7,
          sx * (-0.28 + (k - 1.5) * 0.18),
          0.95 + (k % 2) * 0.3,
          2.6 + (k % 3) * 0.9,
          0.95 + (k % 2) * 0.3
        );
      }
      // Mid-cliff geode outcrop seated atop its own full-height basalt pillar reaching down into the magma sea!
      const gx = hasWaterfall ? wfX - sx * 3.8 : distX * 0.84 - sx * 2.2;
      const gz = hasWaterfall ? wfZ - 1.8 : z - 4.0;
      pushArchMat(acc.basaltHexColumns, gx, -1.6, gz, 0, 0.5, 0, 2.1, 14.2, 2.1);
      pushArchMat(acc.obsidianHexRocks, gx, 5.4, gz, 0.1, 0.5, 0, 2.4, 1.8, 2.4);
      pushArchMat(
        isAmethyst ? acc.amberShards : acc.amethystShards,
        gx,
        5.8,
        gz,
        0.1,
        0.5,
        sx * -0.45,
        1.5,
        4.2,
        1.5
      );
    }

    // 4. Translucent fiery magma geyser plumes (no solid opaque yellow spikes!)
    if ((spec.index + (sx > 0 ? 0 : 1)) % 3 === 0) {
      const geyser = new THREE.Mesh(this.cone(1.45, 13.5, 10), this.geyserMat);
      const gBase = new THREE.Vector3(sx * (17.2 + (spec.index % 3) * 3.8), -3.4, z - 6);
      geyser.position.copy(gBase);
      group.add(geyser);
      pushArchMat(acc.lavaSplashRings, gBase.x, -6.95, gBase.z, -Math.PI * 0.5, 0, 0, 5.2, 5.2, 1);
      ambientMovers.push({
        obj: geyser,
        kind: 'geyser',
        basePos: gBase,
        phase: spec.index * 1.3 + (sx > 0 ? 2.1 : 0),
        speed: 1.8,
        radius: 0,
      });
    }
  }

  private buildStakesCitadelFlank(
    group: THREE.Group,
    spec: TrackSegmentSpec,
    wm: ArchWorldMats,
    sx: number,
    distX: number,
    farX: number,
    z: number,
    variant: number,
    ambientMovers: ArchAmbientMover[],
    acc: SegmentArchAccumulator
  ): void {
    // 1. Fortified Octagonal Citadel Bastion Islands + Bold Catenary Iron Suspension Chains!
    if (spec.index % 2 === 0 && spec.floor !== 'glider_chasm') {
      const islandX = sx * 20.8;
      const islandY = -5.6;
      const islandZ = z - 4;
      // Stepped octagonal masonry bastion island + rocky crag base + parapet crown + beacon turret
      pushArchMat(acc.octagonalTowers, islandX, islandY + 0.8, islandZ, 0, Math.PI * 0.125, 0, 3.2, 5.6, 3.2);
      pushArchMat(acc.obsidianHexRocks, islandX, islandY - 3.6, islandZ, Math.PI, 0.3, 0, 4.4, 5.2, 4.4);
      pushArchMat(acc.goldOctRings, islandX, islandY + 3.62, islandZ, 0, Math.PI * 0.125, 0, 3.36, 0.28, 3.36);
      pushArchMat(acc.octagonalTowers, islandX, islandY + 4.02, islandZ, 0, Math.PI * 0.125, 0, 3.28, 0.56, 3.28);
      pushArchMat(acc.octagonalTowers, islandX, islandY + 5.6, islandZ, 0, 0, 0, 1.35, 3.6, 1.35);
      pushArchMat(acc.pagodaRoofs, islandX, islandY + 8.6, islandZ, 0, 0, 0, 1.95, 3.2, 1.95);
      pushArchMat(acc.stakesGlassPanes, islandX - sx * 1.35, islandY + 5.6, islandZ, 0, 0, 0, 0.16, 1.8, 0.72);
      this.pushLantern(acc, islandX - sx * 2.2, islandY + 4.4, islandZ, true, 1.05);

      // Deck anchor bollards & bold sagging iron suspension chains
      for (const czOff of [-1.8, 1.8]) {
        const x0 = sx * (TRACK_HALF_WIDTH + 0.55);
        const y0 = 0.85;
        const x1 = islandX - sx * 2.95;
        const y1 = islandY + 3.65;
        const zC = islandZ + czOff;

        // Deck anchor iron/stone bollard & gold shackle
        pushArchMat(acc.stonePillars, x0, 0.45, zC, 0, 0, 0, 0.46, 1.15, 0.46);
        pushArchMat(acc.goldParts, x0, y0 + 0.12, zC, 0, 0, 0, 0.34, 0.24, 0.34);
        pushArchMat(acc.goldParts, x1, y1 + 0.12, zC, 0, 0, 0, 0.42, 0.32, 0.42);

        const steps = 12;
        for (let i = 0; i < steps; i++) {
          const t0 = i / steps;
          const t1 = (i + 1) / steps;
          const ax = x0 + (x1 - x0) * t0;
          const bx = x0 + (x1 - x0) * t1;
          const ay = y0 + (y1 - y0) * t0 - Math.sin(t0 * Math.PI) * 2.2;
          const by = y0 + (y1 - y0) * t1 - Math.sin(t1 * Math.PI) * 2.2;
          const segLen = Math.hypot(bx - ax, by - ay);
          const segAng = Math.atan2(by - ay, bx - ax);
          pushArchMat(
            acc.chainLinks,
            (ax + bx) * 0.5,
            (ay + by) * 0.5,
            zC,
            (i % 2) * (Math.PI * 0.5),
            0,
            segAng,
            segLen * 1.12,
            0.28,
            0.30
          );
          if (i === 6) {
            this.pushLantern(acc, (ax + bx) * 0.5, (ay + by) * 0.5 - 0.55, zC, true, 0.92);
          }
        }
      }
    }

    // 2. Varied Sky-Citadel Towers: Pagoda Bell-Tower / Clockwork Tower / Windmill / Spire
    if (variant === 0) {
      const baseH = 22 + (spec.index % 3) * 4;
      const tX = distX;
      const tZ = z - 5;
      towerShaft(acc.stonePillars, tX, baseH - 12, tZ, 6.2, 6.2);
      let tierY = baseH - 12;
      for (let tier = 0; tier < 3; tier++) {
        const w = 6.0 - tier * 1.25;
        const h = 4.2 - tier * 0.45;
        pushArchMat(acc.stonePillars, tX, tierY + h * 0.5, tZ, 0, 0, 0, w, h, w);
        pushArchMat(acc.stakesGlassPanes, tX - sx * (w * 0.5 + 0.04), tierY + h * 0.5, tZ, 0, 0, 0, 0.2, h * 0.62, w * 0.42);
        pushArchMat(acc.stakesGlassPanes, tX, tierY + h * 0.5, tZ + w * 0.5 + 0.04, 0, Math.PI * 0.5, 0, 0.2, h * 0.62, w * 0.42);
        pushArchMat(acc.goldParts, tX, tierY + h + 0.12, tZ, 0, 0, 0, w * 1.18, 0.26, w * 1.18);
        pushArchMat(acc.pagodaRoofs, tX, tierY + h + 1.35, tZ, 0, Math.PI * 0.125, 0, w * 0.94, 2.7, w * 0.94);
        if (tier < 2) {
          for (const cz of [-w * 0.55, w * 0.55]) {
            this.pushLantern(acc, tX - sx * (w * 0.58), tierY + h - 0.45, tZ + cz, true, 0.95);
          }
        }
        tierY += h + 2.0;
      }
      pushArchMat(acc.goldParts, tX, tierY + 2.4, tZ, 0, 0, 0, 0.32, 4.8, 0.32);
    } else if (variant === 1) {
      const towerH = 28 + (spec.index % 3) * 5;
      const tX = distX;
      const tZ = z - 5;
      const topY = towerH - 12;
      towerShaft(acc.stonePillars, tX, topY, tZ, 6.4, 6.4);
      pushArchMat(acc.stakesGlassPanes, tX, topY - 9.5, tZ + 3.25, 0, Math.PI * 0.5, 0, 0.2, 3.8, 1.8);
      pushArchMat(acc.goldParts, tX, topY, tZ, 0, 0, 0, 7.2, 0.45, 7.2);
      pushArchMat(acc.pagodaRoofs, tX, topY + 4.4, tZ, 0, 0, 0, 5.2, 8.6, 5.2);
      pushArchMat(acc.goldParts, tX, topY + 9.4, tZ, 0, 0, 0, 0.28, 2.4, 0.28);

      const gearGroup = new THREE.Group();
      const gearPos = new THREE.Vector3(tX - sx * 3.35, topY - 4.2, tZ + 1.65);
      gearGroup.position.copy(gearPos);
      gearGroup.rotation.y = -sx * 0.72;
      const dial = new THREE.Mesh(this.cyl(2.6, 2.6, 0.22, 20), this.clockDialMat);
      dial.rotation.x = Math.PI * 0.5;
      const rim = new THREE.Mesh(this.torus(2.75, 0.28, 8, 22), this.goldTrimMat);
      const rotor = new THREE.Group();
      const spokeA = new THREE.Mesh(this.box(5.2, 0.36, 0.28), this.goldTrimMat);
      const spokeB = new THREE.Mesh(this.box(0.36, 5.2, 0.28), this.goldTrimMat);
      const innerWheel = new THREE.Mesh(this.torus(1.55, 0.20, 8, 16), this.wroughtIronMat);
      rotor.add(spokeA, spokeB, innerWheel);
      rotor.position.z = 0.22;
      gearGroup.add(dial, rim, rotor);
      this.freezeStatic(dial);
      this.freezeStatic(rim);
      group.add(gearGroup);
      ambientMovers.push({
        obj: rotor,
        kind: 'gear',
        basePos: gearPos,
        phase: spec.index * 0.8,
        speed: sx * 0.85,
        radius: 0,
      });
    } else if (variant === 2) {
      const millH = 25 + (spec.index % 3) * 4;
      const tX = distX;
      const tZ = z - 5;
      const topY = millH - 12;
      towerShaft(acc.octagonalTowers, tX, topY, tZ, 3.1, 3.1, Math.PI / 8);
      pushArchMat(acc.goldParts, tX, topY - 0.2, tZ, 0, 0, 0, 6.8, 0.42, 6.8);
      pushArchMat(acc.pagodaRoofs, tX, topY + 3.4, tZ, 0, 0, 0, 4.6, 7.0, 4.6);
      pushArchMat(acc.stakesGlassPanes, tX - sx * 2.95, topY - 4.8, tZ, 0, 0, 0, 0.2, 2.8, 1.4);
      pushArchMat(acc.stakesGlassPanes, tX, topY - 4.8, tZ + 2.95, 0, Math.PI * 0.5, 0, 0.2, 2.8, 1.4);

      const millHub = new THREE.Group();
      const hubPos = new THREE.Vector3(tX - sx * 2.95, topY - 1.2, tZ + 1.85);
      millHub.position.copy(hubPos);
      millHub.rotation.y = -sx * 0.62;
      const rotor = new THREE.Group();
      const hubCap = new THREE.Mesh(this.cyl(0.45, 0.55, 0.7, 8), this.goldTrimMat);
      hubCap.rotation.x = Math.PI * 0.5;
      rotor.add(hubCap);
      for (let b = 0; b < 4; b++) {
        const bladeWrap = new THREE.Group();
        bladeWrap.rotation.z = b * Math.PI * 0.5;
        const spar = new THREE.Mesh(this.box(0.24, 5.4, 0.18), this.goldTrimMat);
        spar.position.y = 2.7;
        const sail = new THREE.Mesh(this.plane(1.35, 4.3), this.windmillSailMat);
        sail.position.set(0.74, 3.05, 0.04);
        bladeWrap.add(spar, sail);
        rotor.add(bladeWrap);
      }
      millHub.add(rotor);
      group.add(millHub);
      ambientMovers.push({
        obj: rotor,
        kind: 'gear',
        basePos: hubPos,
        phase: spec.index * 1.1,
        speed: sx * 0.65,
        radius: 0,
      });
    } else {
      const towerTopY = 3.8 + (spec.index % 3) * 3.8;
      const tower = this.instantiateModel('spire_tower');
      tower.position.set(distX, towerTopY, z - 5);
      tower.rotation.y = (spec.index * 0.7 + (sx > 0 ? 0.5 : 2.1)) % (Math.PI * 2);
      const scaleXZ = 1.05 + (spec.index % 3) * 0.14;
      tower.scale.set(scaleXZ, 1.12 + ((spec.index + 1) % 3) * 0.12, scaleXZ);
      tower.traverse((obj) => {
        if ((obj as THREE.Mesh).isMesh) {
          const m = obj as THREE.Mesh;
          const remap = (mat: THREE.Material) => {
            if (mat.name.includes('Tower_Roof')) return wm.towerRoofMat;
            if (mat.name.includes('Tower_WindowGlow')) return wm.towerWinMat;
            return mat;
          };
          m.material = Array.isArray(m.material) ? m.material.map(remap) : remap(m.material);
        }
      });
      this.freezeStatic(tower);
      group.add(tower);
      towerShaft(acc.stonePillars, distX, towerTopY, z - 5, 6.4, 6.4);
      pushArchMat(acc.goldParts, distX, towerTopY + 0.1, z - 5, 0, 0, 0, 7.0, 0.45, 7.0);
      pushArchMat(acc.stakesGlassPanes, distX, towerTopY - 3.2, z - 5 + 3.22, 0, Math.PI * 0.5, 0, 0.2, 3.6, 1.6);
    }

    const lantern = new THREE.Mesh(this.box(0.50, 0.76, 0.50), this.warmLanternMat);
    const lBase = new THREE.Vector3(
      sx * (TRACK_HALF_WIDTH + 6.0 + (spec.index % 3) * 3.5),
      2.8 + (spec.index % 4) * 2.0,
      z - 8
    );
    lantern.position.copy(lBase);
    group.add(lantern);
    ambientMovers.push({
      obj: lantern,
      kind: 'lantern',
      basePos: lBase,
      phase: spec.index * 1.1 + (sx > 0 ? 1.8 : 0),
      speed: 1.25,
      radius: 1.4,
    });

    const keepH = 40 + ((spec.index * 3 + (sx > 0 ? 2 : 0)) % 4) * 9;
    const kBaseY = keepH * 0.5 - 16;
    const kTopY = keepH - 16;
    towerShaft(acc.parapetBlocks, farX, kTopY - 6, z - 9, 14, 13.5);
    pushArchMat(acc.stonePillars, farX, kBaseY + 3, z - 9, 0, 0, 0, 9.8, keepH, 9.8);
    pushArchMat(acc.goldParts, farX, kTopY + 3.0, z - 9, 0, 0, 0, 10.8, 0.75, 10.8);
    pushArchMat(acc.pagodaRoofs, farX, kTopY + 12.0, z - 9, 0, Math.PI * 0.25, 0, 7.8, 17.0, 7.8);
    pushArchMat(acc.goldParts, farX, kTopY + 21.5, z - 9, 0, 0, 0, 0.45, 3.8, 0.45);
    for (const cx of [-4.5, 4.5]) {
      pushArchMat(acc.stonePillars, farX + cx, kTopY + 5.0, z - 5.4, 0, 0, 0, 2.5, 7.8, 2.5);
      pushArchMat(acc.pagodaRoofs, farX + cx, kTopY + 11.4, z - 5.4, 0, 0, 0, 2.0, 5.2, 2.0);
    }
    pushArchMat(acc.stakesGlassPanes, farX - sx * 5.0, kTopY - 4, z - 9, 0, 0, 0, 0.4, 5.4, 2.4);
    pushArchMat(acc.archTrimBlocks, farX - sx * 4.9, kTopY - 4, z - 9, 0, 0, 0, 0.45, 5.4, 0.22);
    pushArchMat(acc.stakesGlassPanes, farX, kTopY - 4, z - 3.95, 0, 0, 0, 2.4, 5.4, 0.4);
    pushArchMat(acc.archTrimBlocks, farX, kTopY - 4, z - 3.90, 0, 0, 0, 0.22, 5.4, 0.45);
  }

  // ==================== 7. INSTANCED BATCH FLUSHING ====================

  public flushBatches(
    group: THREE.Group,
    spec: TrackSegmentSpec,
    wm: ArchWorldMats,
    acc: SegmentArchAccumulator,
    darkIronMat: THREE.Material,
    wallGuideMat: THREE.Material
  ): void {
    this.emitInstanced(group, this.box(0.08, 0.18, spec.length), wm.archMat, acc.wallLedges);
    this.emitInstanced(group, this.box(0.32, 0.14, 0.14), darkIronMat, acc.wallBrackets);
    this.emitInstanced(group, this.box(0.04, 0.14, 1.35), wallGuideMat, acc.wallChevrons);

    const towerStoneMat = spec.world === 'stakes' || spec.world === 'trials' ? this.stakesTowerStoneMat : this.manorTowerStoneMat;
    const towerParapetMat = spec.world === 'stakes' || spec.world === 'trials' ? this.stakesParapetMat : this.manorParapetMat;

    this.emitInstanced(group, this.box(1.75, 28.0, 2.3), towerStoneMat, acc.piers);
    this.emitInstanced(group, this.viaductArchGeo(), wm.archMat, acc.viaductArches);
    this.emitInstanced(group, this.bayArcadeGeo(), wm.archMat, acc.bayArcades);
    this.emitInstanced(group, this.lancetHoodGeo(), wm.archMat, acc.lancetHoods);

    // Masonry shafts & octagonal citadel drums use crisp ashlar stone textures!
    this.emitInstanced(group, this.box(1, 1, 1), towerStoneMat, acc.stonePillars, true);
    this.emitInstanced(group, this.octUnit(), towerStoneMat, acc.octagonalTowers, true);
    this.emitInstanced(group, this.box(1, 1, 1), wm.archMat, acc.archTrimBlocks);
    this.emitInstanced(group, this.box(1, 1, 1), towerParapetMat, acc.parapetBlocks, true);
    this.emitInstanced(group, this.box(1, 1, 1), towerParapetMat, acc.merlonCaps);
    this.emitInstanced(group, this.cone(0.85, 1.0, 4), wm.archMat, acc.pinnacleCones);
    this.emitInstanced(group, this.box(1, 1, 1), this.wroughtIronMat, acc.ironParts);
    this.emitInstanced(group, this.box(1, 1, 1), this.goldTrimMat, acc.goldParts);
    this.emitInstanced(group, this.octUnit(), this.goldTrimMat, acc.goldOctRings);
    this.emitInstanced(group, this.box(1, 1, 1), this.manorGlassMat, acc.manorGlassPanes);
    this.emitInstanced(group, this.box(1, 1, 1), this.stakesGlassMat, acc.stakesGlassPanes);
    this.emitInstanced(group, this.box(1, 1, 1), this.warmLanternMat, acc.warmLanternCores);
    this.emitInstanced(group, this.box(1, 1, 1), this.moonLanternMat, acc.moonLanternCores);
    this.emitInstanced(group, this.cone(0.85, 1.0, 4), this.wroughtIronMat, acc.lanternCaps);
    this.emitInstanced(group, this.box(1, 1, 1), this.manorFriezeMat, acc.friezeManorBlocks);
    this.emitInstanced(group, this.box(1, 1, 1), this.stakesFriezeMat, acc.friezeStakesBlocks);

    this.emitInstanced(group, this.cone(0.8, 1.0, 8), this.slateRoofMat, acc.slateRoofCones);
    this.emitInstanced(group, this.cone(0.85, 1.0, 4), this.slateRoofMat, acc.slateRoofPyramids);

    this.emitInstanced(group, this.hexUnit(), this.basaltMat, acc.basaltHexColumns, true);
    this.emitInstanced(group, this.box(1, 1, 1), this.obsidianMat, acc.obsidianSlabs);
    this.emitInstanced(group, this.dodec(0.75, 0), this.obsidianMat, acc.obsidianHexRocks);
    this.emitInstanced(group, this.cone(0.72, 1.0, 5), this.obsidianMat, acc.caveStalactites);
    this.emitInstanced(group, this.plane(1, 1), this.lavaFallMat, acc.lavaWaterfallPlanes);
    this.emitInstanced(group, this.plane(1, 1), this.lavaSplashMat, acc.lavaSplashRings);
    this.emitInstanced(group, this.box(1, 1, 1), this.lavaVeinMat, acc.lavaGlowVeins);
    this.emitInstanced(group, this.crystalShard(), this.amethystMat, acc.amethystShards);
    this.emitInstanced(group, this.crystalShard(), this.amberCrystalMat, acc.amberShards);

    this.emitInstanced(group, this.cyl(0.07, 0.08, 5.2, 8), this.goldTrimMat, acc.flagPoles);
    this.emitInstanced(group, this.cone(0.14, 0.34, 6), this.goldTrimMat, acc.flagFinials);
    this.emitInstanced(group, this.cone(0.82, 1.0, 8), this.pagodaRoofMat, acc.pagodaRoofs);
    this.emitInstanced(group, this.box(1, 0.55, 1), this.wroughtIronMat, acc.chainLinks);
    this.emitInstanced(group, this.plane(18, 12), this.cloudUpperMat, acc.cloudWispsUpper);
    this.emitInstanced(group, this.plane(26, 16), this.cloudMidMat, acc.cloudWispsMid);
  }

  public dispose(): void {
    for (const geo of this.geoPool.values()) {
      geo.dispose();
    }
    this.geoPool.clear();
    for (const mat of this.localMaterials) {
      mat.dispose();
    }
    for (const tex of this.localTextures) {
      tex.dispose();
    }
  }
}

export function getFloorCutSpans(segSpec: TrackSegmentSpec, zOffset: number): { minX: number; maxX: number }[] {
  if (segSpec.floor === 'solid') {
    return [{ minX: -TRACK_HALF_WIDTH, maxX: TRACK_HALF_WIDTH }];
  }
  if (zOffset <= FLOOR_CUTS.LIP_LENGTH || zOffset >= segSpec.length - FLOOR_CUTS.LIP_LENGTH) {
    return [{ minX: -TRACK_HALF_WIDTH, maxX: TRACK_HALF_WIDTH }];
  }
  if (segSpec.floor === 'gap_left') {
    return [{ minX: -FLOOR_CUTS.SIDE_GAP_EDGE, maxX: TRACK_HALF_WIDTH }];
  }
  if (segSpec.floor === 'gap_right') {
    return [{ minX: -TRACK_HALF_WIDTH, maxX: FLOOR_CUTS.SIDE_GAP_EDGE }];
  }
  if (segSpec.floor === 'gap_center') {
    return [
      { minX: -TRACK_HALF_WIDTH, maxX: -FLOOR_CUTS.CENTER_GAP_HALF },
      { minX: FLOOR_CUTS.CENTER_GAP_HALF, maxX: TRACK_HALF_WIDTH },
    ];
  }
  if (segSpec.floor === 'narrow_center') {
    return [{ minX: -FLOOR_CUTS.NARROW_CENTER_HALF, maxX: FLOOR_CUTS.NARROW_CENTER_HALF }];
  }
  return [];
}
