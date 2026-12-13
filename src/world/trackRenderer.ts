import * as THREE from 'three';
import { FINISH_APPROACH_MARGIN, getFinishPortalZ } from '../core/starRating';
import { PHYSICS, TRACK_HALF_WIDTH, TRACK_WIDTH } from '../core/constants';
import type {
  DeathCause,
  PowerupKind,
  StumbleKind,
  TrackSegmentSpec,
  TrapKind,
  TrapPlacement,
  WorldId,
} from '../core/types';
import type { ModelLibrary } from '../assets/modelLoader';
import { createSceneryFloor, type ProceduralTexturePack } from '../assets/textures';
import { FLOOR_CUTS } from './trackGenerator';
import { getSceneryForWorld, getSceneryTheme, type SceneryId } from './sceneryCatalog';
import { SceneryKit } from './sceneryKit';
import { SceneryPropKit } from './sceneryProps';
import { PickupModels } from './pickupModels';
import {
  WorldArchitectureKit,
  createSegmentArchAccumulator,
  getFloorCutSpans,
  useWorldMasonryUv,
  type SegmentArchAccumulator,
  type ArchAmbientMover,
} from './worldArchitecture';

// Hoisted module-level scratch math objects (zero per-frame GC allocations!)
const TMP_INST_MAT = new THREE.Matrix4();
const TMP_MAT2 = new THREE.Matrix4();
const TMP_POS = new THREE.Vector3();
const TMP_QUAT = new THREE.Quaternion();
const TMP_SCALE = new THREE.Vector3();
const TMP_EULER = new THREE.Euler();
const IDENTITY_MAT = new THREE.Matrix4();

export interface TrapRuntime {
  spec: TrapPlacement;
  worldZ: number;
  group: THREE.Group;
  /** Dynamic meshes updated each frame */
  animParts: Record<string, THREE.Object3D>;
  /** Computed live collider state */
  liveX: number;
  liveY: number;
  liveZ: number;
  activeHazard: boolean;
  shattered: boolean;
  /** True 3D post-pass Near-Miss & slide tracking */
  closestMargin: number;
  hadPassWindow: boolean;
  nearMissAwarded: boolean;
}

export interface CoinRuntime {
  id: string;
  gold: boolean;
  mesh: THREE.Object3D;
  baseX: number;
  baseY: number;
  worldZ: number;
  collected: boolean;
}

export type AmbientMover = ArchAmbientMover;

export interface PowerupRuntime {
  id: string;
  kind: PowerupKind;
  group: THREE.Group;
  core: THREE.Object3D;
  ring: THREE.Mesh;
  baseX: number;
  baseY: number;
  worldZ: number;
  collected: boolean;
}

export interface RenderedSegment {
  spec: TrackSegmentSpec;
  group: THREE.Group;
  traps: TrapRuntime[];
  coins: CoinRuntime[];
  powerups: PowerupRuntime[];
  portalRings: THREE.Object3D[];
  banners: THREE.Object3D[];
  ambientMovers: AmbientMover[];
  finishPortalZ?: number;
}

export interface TrapCollisionResult {
  hitFatal: DeathCause | null;
  hitTrap: TrapRuntime | null;
  hitStumble: boolean;
  stumbleKind?: StumbleKind;
  stumbleTrap?: TrapRuntime | null;
  stumblePos?: { x: number; y: number; z: number };
  hitBoost: boolean;
  hitJumpPad: boolean;
  hitGliderGate: boolean;
  slidUnderBeam: boolean;
  vaultedOverBeam: boolean;
  furySmashed: { kind: TrapKind; x: number; y: number; z: number }[];
  nearMisses: { kind: TrapKind; x: number; y: number; z: number }[];
  crateShatteredPos?: { x: number; y: number; z: number };
  nearestDanger?: { kind: TrapKind; dist: number; pan: number };
}

interface WorldMaterialPool {
  runner?: THREE.CanvasTexture;
  floorMat: THREE.MeshStandardMaterial;
  wallMat: THREE.MeshStandardMaterial;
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
}

interface GlbPartTemplate {
  geometry: THREE.BufferGeometry;
  material: THREE.Material;
  localMat: THREE.Matrix4;
  isIdentity: boolean;
  name: string;
  isMetal: boolean;
}

interface CoinBatchSlot {
  coinIndex: number;
  instanceIndex: number;
}

interface CoinBatch {
  inst: THREE.InstancedMesh;
  part: GlbPartTemplate;
  slots: CoinBatchSlot[];
}

interface SegmentExtra {
  dressing: THREE.Group;
  coinBatches: CoinBatch[];
  allCoinsCollected: boolean;
}

type TrapWarningState = 'idle' | 'arming' | 'active';

export class TrackRenderer {
  public readonly worldGroup = new THREE.Group();
  public activeSegments: RenderedSegment[] = [];
  public reducedScenery = false;

  private prevHasRoof: boolean | null = null;
  private skullyNormalSynced = false;

  // Shared geometry, template & world-material pools (eliminates GPU leaks during endless runs!)
  private readonly geoPool = new Map<string, THREE.BufferGeometry>();
  private readonly worldMats = new Map<string, WorldMaterialPool>();
  private scenery: SceneryId = 'original';
  private readonly sceneryKit = new SceneryKit();
  private readonly sceneryProps = new SceneryPropKit();
  private readonly pickupModels = new PickupModels();
  private readonly segExtras = new Map<RenderedSegment, SegmentExtra>();
  private readonly archKit: WorldArchitectureKit;

  private skullyTemplates: GlbPartTemplate[] | null = null;
  private skullyTemplatesFromGlb = false;
  private torchTemplates: GlbPartTemplate[] | null = null;
  private torchTemplatesFromGlb = false;

  private readonly silverCoinMat = new THREE.MeshStandardMaterial({
    color: 0xdce7f5,
    metalness: 0.84,
    roughness: 0.22,
    emissive: 0x263f60,
    emissiveIntensity: 0.34,
  });
  private readonly goldCoinMat = new THREE.MeshStandardMaterial({
    color: 0xffc82e,
    metalness: 0.86,
    roughness: 0.18,
    emissive: 0x7a4800,
    emissiveIntensity: 0.46,
  });

  private readonly darkIronMat = new THREE.MeshStandardMaterial({ color: 0xa4a39a, metalness: 1, roughness: 0.72 });
  private readonly flameMat = new THREE.MeshStandardMaterial({
    color: 0xff8a18,
    emissive: 0xff3b00,
    emissiveIntensity: 2.35,
    transparent: true,
    opacity: 0.78,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  private readonly flameCoreMat = new THREE.MeshBasicMaterial({
    color: 0xfff0a6,
    transparent: true,
    opacity: 0.90,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  private readonly gliderRingMat = new THREE.MeshStandardMaterial({
    color: 0x52f2ff,
    emissive: 0x16b8ff,
    emissiveIntensity: 1.65,
  });
  private readonly boostMat: THREE.MeshStandardMaterial;
  private readonly boostRailMat = new THREE.MeshBasicMaterial({
    color: 0x3effbd,
    transparent: true,
    opacity: 0.88,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  private readonly hazardStripMat: THREE.MeshStandardMaterial;
  private readonly landingMat = new THREE.MeshBasicMaterial({ color: 0x66edcf, toneMapped: false });
  private readonly jumpPadAuraMat: THREE.MeshBasicMaterial;
  private readonly warnMat = new THREE.MeshBasicMaterial({
    color: 0xff3b1f,
    transparent: true,
    opacity: 0.46,
    depthWrite: false,
  });
  private readonly warnArmingMat = new THREE.MeshBasicMaterial({
    color: 0xffb326,
    transparent: true,
    opacity: 0.78,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  private readonly warnIdleRingMat = new THREE.MeshBasicMaterial({
    color: 0xff6b2b,
    transparent: true,
    opacity: 0.36,
    depthWrite: false,
  });
  private readonly warnShadowMat = new THREE.MeshBasicMaterial({
    color: 0xff1e24,
    transparent: true,
    opacity: 0.62,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  private readonly slideHintMat = new THREE.MeshBasicMaterial({
    color: 0x4ef5ff,
    transparent: true,
    opacity: 0.56,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  private readonly craterRingMat = new THREE.MeshBasicMaterial({
    color: 0x140d18,
    transparent: true,
    opacity: 0.44,
    depthWrite: false,
  });
  private readonly portalVortexMat = new THREE.MeshStandardMaterial({
    color: 0x4ef5ff,
    emissive: 0x1ae3ff,
    emissiveIntensity: 1.9,
    transparent: true,
    opacity: 0.36,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  private readonly jumpPadTopMat = new THREE.MeshStandardMaterial({
    color: 0x3ef8c8,
    emissive: 0x0ed4a8,
    emissiveIntensity: 1.5,
    metalness: 0.35,
    roughness: 0.22,
  });
  private readonly jumpPadCoilMat = new THREE.MeshStandardMaterial({
    color: 0xffca3a,
    emissive: 0x995f00,
    emissiveIntensity: 0.58,
    metalness: 0.86,
    roughness: 0.22,
  });
  private readonly jumpPadRingMat = new THREE.MeshBasicMaterial({
    color: 0x76fff0,
    transparent: true,
    opacity: 0.72,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  private readonly wallGuideMat = new THREE.MeshBasicMaterial({
    color: 0x56f5ff,
    transparent: true,
    opacity: 0.74,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  private readonly sawWarnRailMat = new THREE.MeshBasicMaterial({
    color: 0xff3b30,
    transparent: true,
    opacity: 0.72,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  private readonly bladeSteelMat = new THREE.MeshStandardMaterial({
    color: 0xdce4ee,
    metalness: 0.92,
    roughness: 0.16,
    emissive: 0x381018,
    emissiveIntensity: 0.28,
  });
  private readonly laserCoreMat = new THREE.MeshBasicMaterial({
    color: 0xff3b5c,
    transparent: true,
    opacity: 0.92,
  });
  private readonly laserGlowMat = new THREE.MeshBasicMaterial({
    color: 0x2ce6a2,
    transparent: true,
    opacity: 0.72,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });

  constructor(
    private readonly models: ModelLibrary,
    private readonly textures: ProceduralTexturePack
  ) {
    this.boostMat = new THREE.MeshStandardMaterial({
      map: this.textures.boostTex,
      emissive: 0x0aff99,
      emissiveIntensity: 0.92,
      roughness: 0.28,
    });
    this.hazardStripMat = new THREE.MeshStandardMaterial({
      map: this.textures.hazardStripTex,
      emissive: 0xff4418,
      emissiveMap: this.textures.hazardStripTex,
      emissiveIntensity: 0.55,
      roughness: 0.52,
      transparent: true,
      opacity: 0.92,
    });
    this.jumpPadAuraMat = new THREE.MeshBasicMaterial({
      map: this.textures.jumpPadTex,
      transparent: true,
      opacity: 0.88,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.archKit = new WorldArchitectureKit((key) => this.models.instantiate(key, false).scene);
    this.darkIronMat.map = this.textures.ironMetal;
    this.darkIronMat.bumpMap = this.textures.ironMetalBump;
    this.darkIronMat.bumpScale = 0.015;
  }

  private getBoxGeo(w: number, h: number, d: number): THREE.BoxGeometry {
    const key = `box:${w.toFixed(2)}:${h.toFixed(2)}:${d.toFixed(2)}`;
    let g = this.geoPool.get(key) as THREE.BoxGeometry | undefined;
    if (!g) {
      g = new THREE.BoxGeometry(w, h, d);
      this.geoPool.set(key, g);
    }
    return g;
  }

  /**
   * World-proportioned UV box geometry for floor slabs so flagstones, lane guides, and center carpets
   * stay seamlessly aligned and unstretched across solid slabs, short 3.2m lips, and narrow bridges.
   */
  private getFloorBoxGeo(w: number, h: number, d: number, cx: number): THREE.BoxGeometry {
    const key = `floorbox:${w.toFixed(2)}:${h.toFixed(2)}:${d.toFixed(2)}:${cx.toFixed(2)}`;
    let g = this.geoPool.get(key) as THREE.BoxGeometry | undefined;
    if (!g) {
      g = new THREE.BoxGeometry(w, h, d);
      const posAttr = g.attributes.position;
      const normAttr = g.attributes.normal;
      const uvAttr = g.attributes.uv;
      for (let i = 0; i < posAttr.count; i++) {
        const px = posAttr.getX(i);
        const nx = Math.abs(normAttr.getX(i));
        const ny = Math.abs(normAttr.getY(i));
        const u0 = uvAttr.getX(i);
        const v0 = uvAttr.getY(i);
        if (ny > 0.5) {
          uvAttr.setXY(i, (cx + px) / TRACK_WIDTH + 0.5, 0.5 + (v0 - 0.5) * (d / 24.0));
        } else if (nx > 0.5) {
          uvAttr.setXY(i, 0.5 + (u0 - 0.5) * (d / 24.0), 0.5 + (v0 - 0.5) * (h / 24.0));
        } else {
          uvAttr.setXY(i, (cx + px) / TRACK_WIDTH + 0.5, 0.5 + (v0 - 0.5) * (h / 24.0));
        }
      }
      uvAttr.needsUpdate = true;
      this.geoPool.set(key, g);
    }
    return g;
  }

  private getPlaneGeo(w: number, h: number): THREE.PlaneGeometry {
    const key = `plane:${w.toFixed(2)}:${h.toFixed(2)}`;
    let g = this.geoPool.get(key) as THREE.PlaneGeometry | undefined;
    if (!g) {
      g = new THREE.PlaneGeometry(w, h);
      this.geoPool.set(key, g);
    }
    return g;
  }

  private getConeGeo(r: number, h: number, segs: number): THREE.ConeGeometry {
    const key = `cone:${r.toFixed(2)}:${h.toFixed(2)}:${segs}`;
    let g = this.geoPool.get(key) as THREE.ConeGeometry | undefined;
    if (!g) {
      g = new THREE.ConeGeometry(r, h, segs);
      this.geoPool.set(key, g);
    }
    return g;
  }

  private getCylGeo(rt: number, rb: number, h: number, segs: number): THREE.CylinderGeometry {
    const key = `cyl:${rt.toFixed(2)}:${rb.toFixed(2)}:${h.toFixed(2)}:${segs}`;
    let g = this.geoPool.get(key) as THREE.CylinderGeometry | undefined;
    if (!g) {
      g = new THREE.CylinderGeometry(rt, rb, h, segs);
      this.geoPool.set(key, g);
    }
    return g;
  }

  private getTorusGeo(r: number, tube: number, radSegs: number, tubSegs: number): THREE.TorusGeometry {
    const key = `torus:${r.toFixed(2)}:${tube.toFixed(2)}:${radSegs}:${tubSegs}`;
    let g = this.geoPool.get(key) as THREE.TorusGeometry | undefined;
    if (!g) {
      g = new THREE.TorusGeometry(r, tube, radSegs, tubSegs);
      this.geoPool.set(key, g);
    }
    return g;
  }

  private setTrapWarning(part: THREE.Object3D | undefined, state: TrapWarningState, scale = 1): void {
    if (!part) return;
    part.visible = state !== 'idle';
    // Swap shared materials: changing a material's color would recolor every trap using it.
    (part as THREE.Mesh).material = state === 'active' ? this.warnMat : this.warnArmingMat;
    part.scale.set(scale, scale, 1);
  }

  private getDodecGeo(r: number, detail: number): THREE.DodecahedronGeometry {
    const key = `dodec:${r.toFixed(2)}:${detail}`;
    let g = this.geoPool.get(key) as THREE.DodecahedronGeometry | undefined;
    if (!g) {
      g = new THREE.DodecahedronGeometry(r, detail);
      this.geoPool.set(key, g);
    }
    return g;
  }

  private getWorldMats(world: WorldId): WorldMaterialPool {
    const scenery = getSceneryForWorld(world, this.scenery);
    const cacheKey = `${world}:${scenery?.id ?? 'original'}`;
    const cached = this.worldMats.get(cacheKey);
    if (cached) return cached;

    const theme = getSceneryTheme(world, this.scenery);
    const floorTex =
      world === 'manor'
        ? this.textures.manorFloor
        : world === 'caves'
        ? this.textures.cavesFloor
        : world === 'trials'
        ? this.textures.trialsFloor
        : this.textures.stakesFloor;
    const floorBump =
      world === 'manor'
        ? this.textures.manorFloorBump
        : world === 'caves'
        ? this.textures.cavesFloorBump
        : world === 'trials'
        ? this.textures.trialsFloorBump
        : this.textures.stakesFloorBump;
    const wallTex =
      world === 'manor'
        ? this.textures.manorWall
        : world === 'caves'
        ? this.textures.cavesWall
        : world === 'trials'
        ? this.textures.trialsWall
        : this.textures.stakesWall;
    const wallBump =
      world === 'manor'
        ? this.textures.manorWallBump
        : world === 'caves'
        ? this.textures.cavesWallBump
        : world === 'trials'
        ? this.textures.trialsWallBump
        : this.textures.stakesWallBump;

    const stoneMap = world === 'caves'
      ? this.archKit.basaltTex
      : world === 'manor' ? this.archKit.manorStoneTex : this.archKit.stakesStoneTex;
    const stoneBump = world === 'caves' ? this.archKit.basaltBumpTex : this.archKit.stoneBumpTex;
    // The texture carries the stone's albedo; palette tint should not multiply it into near-black.
    const stoneTint = (hex: number) => new THREE.Color(hex).lerp(new THREE.Color(0xffffff), scenery ? 0.42 : 0.62);
    const pool: WorldMaterialPool = {
      floorMat: new THREE.MeshStandardMaterial({
        map: floorTex,
        bumpMap: floorBump,
        bumpScale: 0.045,
        roughness: 0.87,
        metalness: 0,
      }),
      wallMat: new THREE.MeshStandardMaterial({
        map: wallTex,
        bumpMap: wallBump,
        bumpScale: 0.04,
        roughness: 0.92,
        metalness: 0,
      }),
      archMat: new THREE.MeshStandardMaterial({
        color: stoneTint(theme.archColor), map: stoneMap, bumpMap: stoneBump,
        bumpScale: 0.03, roughness: 0.92, metalness: 0,
      }),
      pillarMat: new THREE.MeshStandardMaterial({
        color: stoneTint(theme.pillarColor), map: stoneMap, bumpMap: stoneBump,
        bumpScale: 0.035, roughness: 0.91, metalness: 0,
      }),
      parapetMat: new THREE.MeshStandardMaterial({
        color: stoneTint(theme.parapetColor), map: stoneMap, bumpMap: stoneBump,
        bumpScale: 0.03, roughness: 0.93, metalness: 0,
      }),
      bannerMat: new THREE.MeshStandardMaterial({ color: theme.bannerColor, roughness: 0.9, side: THREE.DoubleSide }),
      glowMat: new THREE.MeshStandardMaterial({
        color: theme.accentLight,
        emissive: theme.accentLight,
        emissiveIntensity: 2.4,
      }),
      lavaMat: new THREE.MeshStandardMaterial({
        map: this.textures.lavaTex,
        emissive: 0xff3b08,
        emissiveIntensity: 1.02,
        roughness: 0.36,
      }),
      roofUndersideMat: new THREE.MeshStandardMaterial({
        color: world === 'caves' ? 0xb5b3a9 : 0xd5d1c3,
        map: stoneMap,
        bumpMap: stoneBump,
        bumpScale: 0.025,
        roughness: 0.95,
        metalness: 0,
      }),
      towerRoofMat: new THREE.MeshStandardMaterial({
        color: world === 'manor' ? 0x7886c5 : 0xb9c7c1,
        map: this.archKit.slateTex,
        roughness: 0.86,
        metalness: 0,
      }),
      towerWinMat: new THREE.MeshStandardMaterial({
        color: 0xbca475,
        emissive: 0xdfa75c,
        emissiveIntensity: 0.86,
        roughness: 0.40,
        metalness: 0,
      }),
      caveArchStoneMat: new THREE.MeshStandardMaterial({
        map: this.archKit.basaltTex, bumpMap: this.archKit.basaltBumpTex,
        bumpScale: 0.045, roughness: 0.94, metalness: 0,
      }),
      caveArchTrimMat: new THREE.MeshStandardMaterial({
        color: 0xb9b9a9, map: this.archKit.basaltTex, bumpMap: this.archKit.basaltBumpTex,
        bumpScale: 0.035, roughness: 0.95, metalness: 0,
      }),
    };

    for (const mat of [pool.archMat, pool.pillarMat, pool.parapetMat, pool.roofUndersideMat,
      pool.caveArchStoneMat, pool.caveArchTrimMat]) useWorldMasonryUv(mat);
    useWorldMasonryUv(pool.towerRoofMat, 2.4, 2.4);

    if (world === 'manor' && !scenery) {
      pool.floorMat.color.setHex(0xddd7ea);
      pool.wallMat.color.setHex(0xb6beda);
      pool.pillarMat.color.setHex(0xb9b8d1);
      pool.archMat.color.setHex(0xa3a2bd);
      pool.parapetMat.color.setHex(0xafb4c9);
    }
    if (scenery) {
      pool.floorMat.color.setHex(theme.pillarColor).lerp(new THREE.Color(0xffffff), 0.45);
      pool.wallMat.color.setHex(theme.archColor).lerp(new THREE.Color(0xffffff), 0.40);
      // Cold caves use a still icy/bioluminescent basin instead of the lava texture.
      if (!theme.hasLavaFloor) {
        pool.lavaMat.map = null;
        pool.lavaMat.color.setHex(theme.fogHex);
        pool.lavaMat.emissive.setHex(theme.accentLight);
        pool.lavaMat.emissiveIntensity = 0.16;
        if (world === 'caves') {
          // The original cave albedo includes painted orange fissures.
          pool.floorMat.map = this.archKit.basaltTex;
          pool.wallMat.map = this.archKit.basaltTex;
        }
      }
      pool.caveArchStoneMat.color.copy(pool.wallMat.color);
      pool.caveArchTrimMat.color.setHex(theme.pillarColor);
      if (typeof document !== 'undefined') {
        const slate = world === 'caves';
        pool.runner = createSceneryFloor(slate ? this.textures.stakesFloor : floorTex, scenery);
        pool.floorMat.map = pool.runner;
        if (slate) pool.floorMat.bumpMap = this.textures.stakesFloorBump;
      }
    }
    this.worldMats.set(cacheKey, pool);
    return pool;
  }

  private extractGlbTemplates(key: 'skully' | 'torch'): GlbPartTemplate[] {
    const { scene } = this.models.instantiate(key, false);
    scene.updateMatrixWorld(true);
    const parts: GlbPartTemplate[] = [];
    scene.traverse((obj) => {
      if (!(obj as THREE.Mesh).isMesh) return;
      const m = obj as THREE.Mesh;
      const mat = Array.isArray(m.material) ? m.material[0] : m.material;
      if (!mat) return;
      const isMetal = key === 'skully' && mat.name.includes('Skully_Metal');
      if (isMetal && !this.skullyNormalSynced && mat instanceof THREE.MeshStandardMaterial && mat.normalMap) {
        this.silverCoinMat.normalMap = mat.normalMap;
        this.silverCoinMat.normalScale.copy(mat.normalScale);
        this.silverCoinMat.needsUpdate = true;
        this.goldCoinMat.normalMap = mat.normalMap;
        this.goldCoinMat.normalScale.copy(mat.normalScale);
        this.goldCoinMat.needsUpdate = true;
        this.skullyNormalSynced = true;
      }
      const localMat = m.matrixWorld.clone();
      parts.push({
        geometry: m.geometry,
        material: mat,
        localMat,
        isIdentity: localMat.equals(IDENTITY_MAT),
        name: m.name,
        isMetal,
      });
    });
    return parts;
  }

  private ensureSkullyTemplates(): GlbPartTemplate[] {
    const loadedGlb = this.models.getLoadedGlbKeys().includes('skully');
    if (!this.skullyTemplates || (loadedGlb && !this.skullyTemplatesFromGlb)) {
      this.skullyTemplates = this.extractGlbTemplates('skully');
      this.skullyTemplatesFromGlb = loadedGlb;
    }
    return this.skullyTemplates;
  }

  private ensureTorchTemplates(): GlbPartTemplate[] {
    const loadedGlb = this.models.getLoadedGlbKeys().includes('torch');
    if (!this.torchTemplates || (loadedGlb && !this.torchTemplatesFromGlb)) {
      this.torchTemplates = this.extractGlbTemplates('torch');
      this.torchTemplatesFromGlb = loadedGlb;
    }
    return this.torchTemplates;
  }

  private freezeStaticTree(root: THREE.Object3D): void {
    root.traverse((obj) => {
      obj.matrixAutoUpdate = false;
      obj.updateMatrix();
    });
  }

  private disposeSegment(seg: RenderedSegment): void {
    this.worldGroup.remove(seg.group);
    seg.group.traverse((obj) => {
      if ((obj as THREE.InstancedMesh).isInstancedMesh) {
        (obj as THREE.InstancedMesh).dispose();
      }
    });
    this.segExtras.delete(seg);
  }

  clear(): void {
    for (const seg of this.activeSegments) {
      this.disposeSegment(seg);
    }
    this.activeSegments = [];
    this.prevHasRoof = null;
  }

  setScenery(id: SceneryId): void {
    this.scenery = id;
  }

  dispose(): void {
    this.clear();
    this.archKit.dispose();
    this.sceneryKit.dispose();
    this.sceneryProps.dispose();
    this.pickupModels.dispose();
    for (const geo of this.geoPool.values()) {
      geo.dispose();
    }
    this.geoPool.clear();

    for (const pool of this.worldMats.values()) {
      pool.runner?.dispose();
      pool.floorMat.dispose();
      pool.wallMat.dispose();
      pool.archMat.dispose();
      pool.pillarMat.dispose();
      pool.parapetMat.dispose();
      pool.bannerMat.dispose();
      pool.glowMat.dispose();
      pool.lavaMat.dispose();
      pool.roofUndersideMat.dispose();
      pool.towerRoofMat.dispose();
      pool.towerWinMat.dispose();
      pool.caveArchStoneMat.dispose();
      pool.caveArchTrimMat.dispose();
    }
    this.worldMats.clear();

    const sharedMats: THREE.Material[] = [
      this.silverCoinMat,
      this.goldCoinMat,
      this.darkIronMat,
      this.flameMat,
      this.flameCoreMat,
      this.gliderRingMat,
      this.boostMat,
      this.boostRailMat,
      this.hazardStripMat,
      this.landingMat,
      this.jumpPadAuraMat,
      this.warnMat,
      this.warnArmingMat,
      this.warnIdleRingMat,
      this.warnShadowMat,
      this.slideHintMat,
      this.craterRingMat,
      this.portalVortexMat,
      this.jumpPadTopMat,
      this.jumpPadCoilMat,
      this.jumpPadRingMat,
      this.wallGuideMat,
      this.sawWarnRailMat,
      this.bladeSteelMat,
      this.laserCoreMat,
      this.laserGlowMat,
    ];
    for (const mat of sharedMats) {
      mat.dispose();
    }
  }

  mountSegment(spec: TrackSegmentSpec): RenderedSegment {
    const group = new THREE.Group();
    const wm = this.getWorldMats(spec.world);
    const portalRings: THREE.Object3D[] = [];
    const banners: THREE.Object3D[] = [];
    const ambientMovers: AmbientMover[] = [];

    const acc: SegmentArchAccumulator = createSegmentArchAccumulator();

    // 1. Floor slabs according to FloorPattern (world-aligned UVs) + monumental viaduct substructure / lava / clouds
    this.buildFloorGeometry(group, spec, wm.floorMat, wm.parapetMat);
    this.archKit.buildFloorSubstructure(group, spec, wm, acc);

    // 2. Layered climbable side walls (recessed Gothic arches, stained glass, basalt buttresses) OR open-edge parapets
    const wallHeight = spec.hasRoof ? 13.0 : 10.6;
    const leftEdgeSolid = spec.floor === 'solid' || spec.floor === 'gap_right' || spec.floor === 'gap_center';
    const rightEdgeSolid = spec.floor === 'solid' || spec.floor === 'gap_left' || spec.floor === 'gap_center';

    if (spec.hasLeftWall) {
      this.archKit.buildArchitecturalWall(
        group,
        spec,
        -TRACK_HALF_WIDTH,
        wallHeight,
        wm,
        banners,
        acc,
        spec.floor === 'gap_left' || spec.floor === 'gap_full'
      );
    } else if (leftEdgeSolid) {
      this.archKit.buildOpenEdgeParapet(
        group,
        spec.world,
        -TRACK_HALF_WIDTH - 0.24,
        spec.zStart,
        spec.length,
        wm,
        acc
      );
    }

    if (spec.hasRightWall) {
      this.archKit.buildArchitecturalWall(
        group,
        spec,
        TRACK_HALF_WIDTH,
        wallHeight,
        wm,
        banners,
        acc,
        spec.floor === 'gap_right' || spec.floor === 'gap_full'
      );
    } else if (rightEdgeSolid) {
      this.archKit.buildOpenEdgeParapet(
        group,
        spec.world,
        TRACK_HALF_WIDTH + 0.24,
        spec.zStart,
        spec.length,
        wm,
        acc
      );
    }

    // 3. Monumental Gothic Gatehouses (Manor / Stakes) OR Basalt-Framed Lava Cave Portals (Caves)
    const isRoofTransition = this.prevHasRoof !== null && this.prevHasRoof !== spec.hasRoof;
    const showGatehouse = isRoofTransition || Boolean(spec.isGatehouse) || (spec.index === 0 && spec.hasRoof);
    if (showGatehouse && !spec.isFinish) {
      this.archKit.buildGatehouse(group, spec, wm, isRoofTransition, acc);
    }
    this.prevHasRoof = spec.hasRoof;

    // 4. Vaulted Nave Cathedral / Subterranean Cavern Ceiling OR Expanded Open-Air Mega-Vista Skyline!
    if (spec.hasRoof) {
      this.archKit.buildVaultedRoof(group, spec, wm, acc);
    } else if (!getSceneryForWorld(spec.world, this.scenery)) {
      this.archKit.buildOpenAirVista(group, spec, wm, banners, ambientMovers, acc);
    }
    this.sceneryKit.addToSegment(group, spec, this.scenery);
    const dressing = new THREE.Group();
    if (!this.reducedScenery) {
      this.sceneryProps.addToSegment(dressing, spec, this.scenery);
      group.add(dressing);
    }

    if (spec.world === 'caves' && getSceneryForWorld(spec.world, this.scenery)) {
      acc.lavaGlowVeins.length = 0;
      acc.lavaWaterfallPlanes.length = 0;
      acc.lavaSplashRings.length = 0;
    }

    // Flush batched architectural instances & GLB torches across the segment
    this.archKit.flushBatches(group, spec, wm, acc, this.darkIronMat, this.wallGuideMat);
    this.flushTorches(group, acc.torches);

    // 6. Monumental Blender Finish Portal Arch (portal.glb + glowing vortex curtain!)
    let finishPortalZ: number | undefined;
    if (spec.isFinish) {
      finishPortalZ = getFinishPortalZ(spec);
      const portalWrap = new THREE.Group();
      portalWrap.position.set(0, 0, finishPortalZ);

      const { scene: portalModel } = this.models.instantiate('portal', false);
      portalModel.scale.set(1.16, 1.12, 1.0);
      portalWrap.add(portalModel);
      const vortexRing = portalModel.getObjectByName('Portal_VortexRing');
      if (vortexRing) {
        portalRings.push(vortexRing);
      }

      const gateCurtain = new THREE.Mesh(this.getPlaneGeo(7.2, 6.8), this.portalVortexMat);
      gateCurtain.position.set(0, 4.15, 0);
      portalWrap.add(gateCurtain);
      group.add(portalWrap);
    }

    // 7. Build all traps in this segment
    const traps: TrapRuntime[] = [];
    for (const tSpec of spec.traps) {
      const rt = this.buildTrapMesh(tSpec, spec, wm, group);
      group.add(rt.group);
      traps.push(rt);
    }

    // 8. Build Skully coins using per-segment InstancedMesh batches (4 draw calls max per segment!)
    const coins: CoinRuntime[] = [];
    const coinBatches = this.buildBatchedCoins(group, spec, coins);

    // Keep the embossed face readable even on the shortest slide routes.
    const powerups: PowerupRuntime[] = [];
    for (const pSpec of spec.powerups ?? []) {
      const worldZ = spec.zStart - pSpec.zOffset;
      const orbGroup = new THREE.Group();
      orbGroup.position.set(pSpec.x, pSpec.y, worldZ);
      const collected = Boolean(pSpec.collected);
      orbGroup.visible = !collected;
      const { core, ring } = this.pickupModels.create(pSpec.kind);
      orbGroup.scale.setScalar(Math.min(1.14, pSpec.y / 0.92));
      orbGroup.add(core, ring);
      group.add(orbGroup);
      powerups.push({
        id: pSpec.id,
        kind: pSpec.kind,
        group: orbGroup,
        core,
        ring,
        baseX: pSpec.x,
        baseY: pSpec.y,
        worldZ,
        collected,
      });
    }

    this.worldGroup.add(group);
    const rendered: RenderedSegment = {
      spec,
      group,
      traps,
      coins,
      powerups,
      portalRings,
      banners,
      ambientMovers,
      finishPortalZ,
    };
    this.segExtras.set(rendered, {
      dressing,
      coinBatches,
      allCoinsCollected: coins.every((coin) => coin.collected),
    });
    this.activeSegments.push(rendered);
    return rendered;
  }

  private flushTorches(
    group: THREE.Group,
    placements: { x: number; y: number; z: number; rotZ: number; scale: number }[]
  ): void {
    if (placements.length === 0) return;
    const templates = this.ensureTorchTemplates();
    if (templates.length === 0) return;

    for (const part of templates) {
      const inst = new THREE.InstancedMesh(part.geometry, part.material, placements.length);
      for (let i = 0; i < placements.length; i++) {
        const tp = placements[i];
        TMP_POS.set(tp.x, tp.y, tp.z);
        TMP_EULER.set(0, 0, tp.rotZ);
        TMP_QUAT.setFromEuler(TMP_EULER);
        TMP_SCALE.setScalar(tp.scale);
        TMP_INST_MAT.compose(TMP_POS, TMP_QUAT, TMP_SCALE);
        if (part.isIdentity) {
          inst.setMatrixAt(i, TMP_INST_MAT);
        } else {
          TMP_MAT2.multiplyMatrices(TMP_INST_MAT, part.localMat);
          inst.setMatrixAt(i, TMP_MAT2);
        }
      }
      inst.instanceMatrix.needsUpdate = true;
      inst.computeBoundingSphere();
      inst.matrixAutoUpdate = false;
      inst.updateMatrix();
      group.add(inst);
    }
  }


  private buildBatchedCoins(
    group: THREE.Group,
    spec: TrackSegmentSpec,
    coinsOut: CoinRuntime[]
  ): CoinBatch[] {
    if (spec.coins.length === 0) return [];
    const templates = this.ensureSkullyTemplates();

    const silverSlots: CoinBatchSlot[] = [];
    const goldSlots: CoinBatchSlot[] = [];
    const allSlots: CoinBatchSlot[] = [];

    for (let i = 0; i < spec.coins.length; i++) {
      const cSpec = spec.coins[i];
      const worldZ = spec.zStart - cSpec.zOffset;
      const stateHolder = new THREE.Object3D();
      stateHolder.position.set(cSpec.x, cSpec.y, worldZ);
      stateHolder.scale.setScalar(cSpec.gold ? 1.24 : 0.98);
      const collected = Boolean(cSpec.collected);
      stateHolder.visible = !collected;
      coinsOut.push({
        id: cSpec.id,
        gold: cSpec.gold,
        mesh: stateHolder,
        baseX: cSpec.x,
        baseY: cSpec.y,
        worldZ,
        collected,
      });

      allSlots.push({ coinIndex: i, instanceIndex: i });
      if (cSpec.gold) {
        goldSlots.push({ coinIndex: i, instanceIndex: goldSlots.length });
      } else {
        silverSlots.push({ coinIndex: i, instanceIndex: silverSlots.length });
      }
    }

    const batches: CoinBatch[] = [];
    const addBatch = (part: GlbPartTemplate, mat: THREE.Material, slots: CoinBatchSlot[]) => {
      if (slots.length === 0) return;
      const inst = new THREE.InstancedMesh(part.geometry, mat, slots.length);
      for (const sl of slots) {
        const c = coinsOut[sl.coinIndex];
        // Restore the GPU visibility before the first frame, using the same hidden
        // matrix as subsequent pickups rather than briefly respawning old coins.
        this.writeCoinInstanceMatrix(
          inst, sl.instanceIndex, part,
          c.mesh.position.x, c.mesh.position.y, c.mesh.position.z,
          0, c.gold ? 1.24 : 0.98, !c.collected
        );
      }
      inst.visible = slots.some((slot) => !coinsOut[slot.coinIndex].collected);
      inst.instanceMatrix.needsUpdate = true;
      inst.computeBoundingSphere();
      if (inst.boundingSphere) {
        // Generous radius pad so magnet-pulled coins near segment boundaries never cull early
        inst.boundingSphere.radius += 10.0;
      }
      inst.matrixAutoUpdate = false;
      inst.updateMatrix();
      group.add(inst);
      batches.push({ inst, part, slots });
    };

    for (const part of templates) {
      if (part.isMetal) {
        addBatch(part, this.silverCoinMat, silverSlots);
        addBatch(part, this.goldCoinMat, goldSlots);
      } else {
        addBatch(part, part.material, allSlots);
      }
    }
    return batches;
  }

  private buildFloorGeometry(
    group: THREE.Group,
    spec: TrackSegmentSpec,
    mat: THREE.Material,
    underMat: THREE.Material
  ): void {
    const zCenter = spec.zStart - spec.length * 0.5;
    const thickness = 0.72;

    const addSlab = (w: number, len: number, cx: number, cz: number) => {
      const m = new THREE.Mesh(this.getFloorBoxGeo(w, thickness, len, cx), mat);
      m.position.set(cx, -thickness * 0.5, cz);
      m.receiveShadow = true;
      this.freezeStaticTree(m);
      group.add(m);

      // Architectural stone under-deck apron so elevated bridges read solidly over abysses
      const apron = new THREE.Mesh(this.getBoxGeo(Math.max(0.6, w - 0.5), 1.65, len), underMat);
      apron.position.set(cx, -thickness - 0.82, cz);
      this.freezeStaticTree(apron);
      group.add(apron);
    };

    // Extend the deck behind the spawn so the opening camera never sees a cut-off bridge.
    if (spec.index === 0 && spec.zStart === 0) addSlab(TRACK_WIDTH, 8, 0, 4);
    if (spec.floor === 'solid') {
      addSlab(TRACK_WIDTH, spec.length, 0, zCenter);
      return;
    }

    const lip = FLOOR_CUTS.LIP_LENGTH;
    const midLen = spec.length - lip * 2;
    addSlab(TRACK_WIDTH, lip, 0, spec.zStart - lip * 0.5);
    addSlab(TRACK_WIDTH, lip, 0, spec.zStart - spec.length + lip * 0.5);

    // Use the same spans for bridge slabs, void markers and trap projections.
    const markGap = (left: number, right: number) => {
      const width = right - left;
      if (width <= 0) return;
      const x = (left + right) / 2;
      const warning = new THREE.Mesh(this.getPlaneGeo(width, 0.38), this.hazardStripMat);
      warning.name = 'gap-edge';
      warning.rotation.x = -Math.PI / 2;
      warning.position.set(x, 0.018, spec.zStart - lip + 0.21);
      const landing = new THREE.Mesh(this.getBoxGeo(width, 0.16, 0.22), this.landingMat);
      landing.name = 'landing-edge';
      landing.position.set(x, -0.068, spec.zStart - spec.length + lip - 0.112);
      group.add(warning, landing);
    };
    let edge = -TRACK_HALF_WIDTH;
    for (const { minX, maxX } of getFloorCutSpans(spec, spec.length / 2)) {
      markGap(edge, minX);
      addSlab(maxX - minX, midLen, (minX + maxX) / 2, zCenter);
      edge = maxX;
    }
    markGap(edge, TRACK_HALF_WIDTH);
  }

  private addClippedFloorStrip(
    parent: THREE.Group,
    segSpec: TrackSegmentSpec,
    zOffset: number,
    desiredCenterX: number,
    desiredWidth: number,
    localOriginX: number,
    localY: number,
    localZ: number,
    depth: number,
    mat: THREE.Material
  ): boolean {
    const spans = getFloorCutSpans(segSpec, zOffset);
    if (spans.length === 0) return false;
    const reqMin = desiredCenterX - desiredWidth * 0.5;
    const reqMax = desiredCenterX + desiredWidth * 0.5;
    let added = false;
    for (const sp of spans) {
      const a = Math.max(reqMin, sp.minX + 0.12);
      const b = Math.min(reqMax, sp.maxX - 0.12);
      const w = b - a;
      if (w < 0.35) continue;
      const strip = new THREE.Mesh(this.getPlaneGeo(w, depth), mat);
      strip.rotation.x = -Math.PI * 0.5;
      strip.position.set((a + b) * 0.5 - localOriginX, localY, localZ);
      parent.add(strip);
      added = true;
    }
    return added;
  }

  private buildTrapMesh(
    spec: TrapPlacement,
    segSpec: TrackSegmentSpec,
    wm: WorldMaterialPool,
    segGroup: THREE.Group
  ): TrapRuntime {
    const worldZ = segSpec.zStart - spec.zOffset;
    const g = new THREE.Group();
    g.position.set(spec.x, spec.y, worldZ);
    const animParts: Record<string, THREE.Object3D> = {};

    switch (spec.kind) {
      case 'sawblade': {
        const { scene: saw } = this.models.instantiate('sawblade', false);
        saw.scale.setScalar(1.16);
        const trackSlot = new THREE.Mesh(this.getBoxGeo(TRACK_WIDTH - 1.4, 0.08, 0.30), this.darkIronMat);
        trackSlot.position.set(-spec.x, -spec.y + 0.04, 0);
        this.addClippedFloorStrip(
          g,
          segSpec,
          spec.zOffset,
          0,
          TRACK_WIDTH - 1.3,
          spec.x,
          -spec.y + 0.036,
          0,
          0.88,
          this.hazardStripMat
        );
        this.addClippedFloorStrip(
          g,
          segSpec,
          spec.zOffset,
          0,
          TRACK_WIDTH - 1.5,
          spec.x,
          -spec.y + 0.056,
          0,
          0.48,
          this.sawWarnRailMat
        );
        const endLeft = new THREE.Mesh(this.getBoxGeo(0.48, 0.42, 0.54), this.darkIronMat);
        endLeft.position.set(-spec.x - (TRACK_HALF_WIDTH - 0.58), -spec.y + 0.21, 0);
        const endRight = new THREE.Mesh(this.getBoxGeo(0.48, 0.42, 0.54), this.darkIronMat);
        endRight.position.set(-spec.x + (TRACK_HALF_WIDTH - 0.58), -spec.y + 0.21, 0);
        g.add(trackSlot, endLeft, endRight, saw);
        animParts.saw = saw;
        break;
      }
      case 'mace': {
        const { scene: mace } = this.models.instantiate('mace', false);
        mace.scale.setScalar(1.08);
        const bar = new THREE.Mesh(this.getBoxGeo(TRACK_WIDTH + 1.0, 0.34, 0.38), this.darkIronMat);
        bar.position.set(-spec.x, 0.14, 0);
        g.add(bar, mace);
        if (!segSpec.hasLeftWall) {
          const postL = new THREE.Mesh(this.getBoxGeo(0.36, spec.y + 0.4, 0.38), wm.pillarMat);
          postL.position.set(-spec.x - TRACK_HALF_WIDTH - 0.35, -spec.y * 0.5 + 0.15, 0);
          g.add(postL);
        }
        if (!segSpec.hasRightWall) {
          const postR = new THREE.Mesh(this.getBoxGeo(0.36, spec.y + 0.4, 0.38), wm.pillarMat);
          postR.position.set(-spec.x + TRACK_HALF_WIDTH + 0.35, -spec.y * 0.5 + 0.15, 0);
          g.add(postR);
        }
        // Ground swing-arc hazard strip + live projected shadow reticle (only where floor exists!)
        const hasFloorUnderMace = this.addClippedFloorStrip(
          g,
          segSpec,
          spec.zOffset,
          spec.x,
          4.8,
          spec.x,
          -spec.y + 0.038,
          0,
          0.96,
          this.hazardStripMat
        );
        if (hasFloorUnderMace) {
          const liveShadow = new THREE.Mesh(this.getCylGeo(0.72, 0.72, 0.02, 16), this.warnShadowMat);
          liveShadow.position.set(0, -spec.y + 0.050, 0);
          g.add(liveShadow);
          animParts.shadow = liveShadow;
        }
        animParts.mace = mace;
        break;
      }
      case 'beartrap': {
        const { scene: trap } = this.models.instantiate('beartrap', false);
        trap.scale.setScalar(1.15);
        const baseCaution = new THREE.Mesh(this.getTorusGeo(0.68, 0.06, 6, 18), this.warnIdleRingMat);
        baseCaution.rotation.x = Math.PI * 0.5;
        baseCaution.position.y = 0.04;
        g.add(baseCaution, trap);
        const jf = trap.getObjectByName('JawFront');
        const jb = trap.getObjectByName('JawBack');
        if (jf) animParts.jawFront = jf;
        if (jb) animParts.jawBack = jb;
        break;
      }
      case 'glider_gate': {
        g.position.set(0, 0, worldZ);
        const ring = new THREE.Mesh(this.getTorusGeo(3.05, 0.20, 10, 32), this.gliderRingMat);
        ring.position.set(0, 3.0, 0);
        const { scene: miniWing } = this.models.instantiate('glider', false);
        miniWing.position.set(0, 6.2, 0);
        miniWing.scale.setScalar(1.15);
        this.addClippedFloorStrip(
          g,
          segSpec,
          spec.zOffset,
          0,
          TRACK_WIDTH - 2.0,
          0,
          0.04,
          0,
          0.55,
          this.slideHintMat
        );
        g.add(ring, miniWing);
        animParts.ring = ring;
        animParts.wing = miniWing;
        break;
      }
      case 'spikes': {
        const { scene: spikes } = this.models.instantiate('spikes', false);
        const hazardFrame = new THREE.Mesh(this.getPlaneGeo(2.58, 2.28), this.hazardStripMat);
        hazardFrame.rotation.x = -Math.PI * 0.5;
        hazardFrame.position.y = 0.036;
        const warnArming = new THREE.Mesh(this.getPlaneGeo(2.38, 2.08), this.warnArmingMat);
        warnArming.rotation.x = -Math.PI * 0.5;
        warnArming.position.y = 0.046;
        warnArming.visible = false;
        const warnActive = new THREE.Mesh(this.getPlaneGeo(2.36, 2.06), this.warnMat);
        warnActive.rotation.x = -Math.PI * 0.5;
        warnActive.position.y = 0.048;
        warnActive.visible = true;
        g.add(hazardFrame, warnArming, warnActive, spikes);
        const bed = spikes.getObjectByName('Spikes_Bed');
        if (bed) animParts.bed = bed;
        animParts.warnArming = warnArming;
        animParts.warnActive = warnActive;
        break;
      }
      case 'falling_ceiling': {
        const { scene: crusher } = this.models.instantiate('crusher', false);
        const hazardPad = new THREE.Mesh(this.getPlaneGeo(3.05, 2.55), this.hazardStripMat);
        hazardPad.rotation.x = -Math.PI * 0.5;
        hazardPad.position.set(0, -spec.y + 0.036, 0);
        const warn = new THREE.Mesh(this.getPlaneGeo(2.62, 2.12), this.warnMat);
        warn.rotation.x = -Math.PI * 0.5;
        warn.position.set(0, -spec.y + 0.046, 0);
        const shadow = new THREE.Mesh(this.getPlaneGeo(2.35, 1.85), this.warnShadowMat);
        shadow.rotation.x = -Math.PI * 0.5;
        shadow.position.set(0, -spec.y + 0.052, 0);
        shadow.scale.set(0.35, 0.35, 1);
        g.add(hazardPad, warn, shadow, crusher);
        if (!segSpec.hasRoof) {
          const header = new THREE.Mesh(this.getBoxGeo(3.4, 0.45, 0.55), wm.pillarMat);
          header.position.set(0, 1.15, 0);
          g.add(header);
          for (const sx of [-1.55, 1.55]) {
            const leg = new THREE.Mesh(this.getBoxGeo(0.32, spec.y + 1.3, 0.42), this.darkIronMat);
            leg.position.set(sx, -spec.y * 0.5 + 0.6, 0);
            g.add(leg);
          }
        }
        animParts.block = crusher;
        animParts.warn = warn;
        animParts.shadow = shadow;
        break;
      }
      case 'barrel': {
        const { scene: barrel } = this.models.instantiate('barrel', false);
        barrel.scale.setScalar(1.04);
        const blastRing = new THREE.Mesh(this.getTorusGeo(0.78, 0.06, 6, 20), this.warnIdleRingMat);
        blastRing.rotation.x = Math.PI * 0.5;
        blastRing.position.y = 0.04;
        g.add(blastRing, barrel);
        animParts.barrel = barrel;
        break;
      }
      case 'boost_pad': {
        const pad = new THREE.Mesh(this.getPlaneGeo(2.5, 4.2), this.boostMat);
        pad.rotation.x = -Math.PI * 0.5;
        pad.position.y = 0.042;
        const railL = new THREE.Mesh(this.getBoxGeo(0.14, 0.08, 4.28), this.boostRailMat);
        railL.position.set(-1.28, 0.05, 0);
        const railR = new THREE.Mesh(this.getBoxGeo(0.14, 0.08, 4.28), this.boostRailMat);
        railR.position.set(1.28, 0.05, 0);
        g.add(pad, railL, railR);
        break;
      }
      case 'jump_pad': {
        const aura = new THREE.Mesh(this.getPlaneGeo(3.2, 3.2), this.jumpPadAuraMat);
        aura.rotation.x = -Math.PI * 0.5;
        aura.position.y = 0.038;
        const base = new THREE.Mesh(this.getCylGeo(1.18, 1.32, 0.18, 8), this.darkIronMat);
        base.position.y = 0.09;
        const coil = new THREE.Mesh(this.getTorusGeo(0.76, 0.12, 8, 20), this.jumpPadCoilMat);
        coil.rotation.x = Math.PI * 0.5;
        coil.position.y = 0.24;
        const plate = new THREE.Mesh(this.getCylGeo(1.06, 1.06, 0.14, 16), this.jumpPadTopMat);
        plate.position.y = 0.36;
        const haloRing = new THREE.Mesh(this.getTorusGeo(1.14, 0.07, 8, 24), this.jumpPadRingMat);
        haloRing.rotation.x = Math.PI * 0.5;
        haloRing.position.y = 0.55;
        g.add(aura, base, coil, plate, haloRing);
        animParts.plate = plate;
        animParts.coil = coil;
        animParts.ring = haloRing;
        break;
      }
      case 'low_beam': {
        g.position.set(0, 1.42, worldZ);
        const { scene: beam } = this.models.instantiate('low_beam', false);
        beam.scale.set(1.18, 1.0, 1.0);
        this.addClippedFloorStrip(
          g,
          segSpec,
          spec.zOffset,
          0,
          TRACK_WIDTH - 1.0,
          0,
          -1.42 + 0.038,
          0,
          1.12,
          this.hazardStripMat
        );
        this.addClippedFloorStrip(
          g,
          segSpec,
          spec.zOffset,
          0,
          TRACK_WIDTH - 1.3,
          0,
          -1.42 + 0.052,
          0.38,
          0.30,
          this.slideHintMat
        );
        g.add(beam);
        animParts.beam = beam;
        break;
      }
      case 'flame_vent': {
        const { scene: vent } = this.models.instantiate('flame_vent', false);
        const idleRing = new THREE.Mesh(this.getTorusGeo(0.95, 0.06, 6, 20), this.warnIdleRingMat);
        idleRing.rotation.x = Math.PI * 0.5;
        idleRing.position.y = 0.04;
        const warnRing = new THREE.Mesh(this.getTorusGeo(1.02, 0.095, 8, 24), this.warnArmingMat);
        warnRing.rotation.x = Math.PI * 0.5;
        warnRing.position.y = 0.055;
        warnRing.visible = false;
        const pilotCore = new THREE.Mesh(this.getConeGeo(0.46, 0.62, 8), this.flameCoreMat);
        pilotCore.position.y = 0.38;
        pilotCore.visible = false;

        const jetGroup = new THREE.Group();
        jetGroup.position.y = 0.24;
        const outerJet = new THREE.Mesh(this.getConeGeo(0.72, 2.75, 10), this.flameMat);
        outerJet.position.y = 1.35;
        const innerCore = new THREE.Mesh(this.getConeGeo(0.36, 2.15, 8), this.flameCoreMat);
        innerCore.position.y = 1.05;
        jetGroup.add(outerJet, innerCore);
        g.add(idleRing, warnRing, pilotCore, vent, jetGroup);
        animParts.jet = jetGroup;
        animParts.jetCore = innerCore;
        animParts.warn = warnRing;
        animParts.pilot = pilotCore;
        break;
      }
      case 'rolling_boulder': {
        const { scene: boulder } = this.models.instantiate('boulder', false);
        boulder.position.y = 1.12;
        g.add(boulder);
        animParts.rock = boulder;
        // Static ground rumble path anchored to segment floor ahead of boulder's spawn
        const rumblePath = new THREE.Mesh(this.getPlaneGeo(1.72, 9.2), this.hazardStripMat);
        rumblePath.rotation.x = -Math.PI * 0.5;
        rumblePath.position.set(spec.x, 0.036, worldZ + 4.2);
        this.freezeStaticTree(rumblePath);
        segGroup.add(rumblePath);
        break;
      }
      case 'stalactite': {
        const { scene: stalactite } = this.models.instantiate('stalactite', false);
        g.add(stalactite);
        animParts.spike = stalactite;

        // Ground impact reticle so overhead cave spikes read clearly before dropping!
        const impactRing = new THREE.Mesh(this.getTorusGeo(0.86, 0.085, 8, 22), this.warnArmingMat);
        impactRing.rotation.x = Math.PI * 0.5;
        impactRing.position.set(0, -spec.y + 0.052, 0);
        const impactDisc = new THREE.Mesh(this.getCylGeo(0.76, 0.76, 0.02, 16), this.warnShadowMat);
        impactDisc.position.set(0, -spec.y + 0.042, 0);
        g.add(impactRing, impactDisc);
        animParts.warn = impactRing;
        animParts.shadow = impactDisc;

        // Anchor to a craggy basalt overhang bridge when segment is open-air (!hasRoof)
        if (!segSpec.hasRoof) {
          const rockBridge = new THREE.Mesh(this.getBoxGeo(3.6, 0.72, 1.35), wm.caveArchStoneMat);
          rockBridge.position.set(0, 1.15, 0);
          g.add(rockBridge);
          for (const sx of [-1.7, 1.7]) {
            const col = new THREE.Mesh(this.getBoxGeo(0.46, spec.y + 1.2, 0.56), wm.caveArchTrimMat);
            col.position.set(sx, -spec.y * 0.5 + 0.55, 0);
            g.add(col);
          }
        }
        break;
      }
      case 'crossbow': {
        const { scene: cb } = this.models.instantiate('crossbow', false);
        g.position.set(0, 0, worldZ);
        const bolt = cb.getObjectByName('Crossbow_Bolt');
        const wallX = spec.x < 0 ? -TRACK_HALF_WIDTH + 0.34 : TRACK_HALF_WIDTH - 0.34;
        cb.position.set(wallX, 0.87, 0);
        if (spec.x > 0) cb.rotation.y = Math.PI;
        this.addClippedFloorStrip(
          g,
          segSpec,
          spec.zOffset,
          0,
          TRACK_WIDTH - 1.1,
          0,
          0.044,
          0,
          0.28,
          this.sawWarnRailMat
        );
        const turretBeacon = new THREE.Mesh(this.getCylGeo(0.18, 0.18, 0.10, 10), this.warnArmingMat);
        turretBeacon.rotation.z = Math.PI * 0.5;
        turretBeacon.position.set(wallX + (spec.x < 0 ? 0.45 : -0.45), 1.32, 0);
        g.add(cb, turretBeacon);
        if (bolt) {
          bolt.removeFromParent();
          bolt.position.set(0, 0.87, 0);
          g.add(bolt);
          animParts.bolt = bolt;
        }
        break;
      }
      case 'stumble_crate': {
        const { scene: crate } = this.models.instantiate('crate', false);
        const basePad = new THREE.Mesh(this.getPlaneGeo(1.62, 1.62), this.craterRingMat);
        basePad.rotation.x = -Math.PI * 0.5;
        basePad.position.y = 0.034;
        g.add(basePad, crate);
        this.freezeStaticTree(g);
        break;
      }
      case 'guillotine': {
        const postL = new THREE.Mesh(this.getBoxGeo(0.24, 3.85, 0.28), this.darkIronMat);
        postL.position.set(-1.12, 1.92, 0);
        const postR = new THREE.Mesh(this.getBoxGeo(0.24, 3.85, 0.28), this.darkIronMat);
        postR.position.set(1.12, 1.92, 0);
        const lintel = new THREE.Mesh(this.getBoxGeo(2.65, 0.36, 0.40), this.darkIronMat);
        lintel.position.set(0, 3.82, 0);
        const warnPad = new THREE.Mesh(this.getPlaneGeo(2.45, 1.25), this.hazardStripMat);
        warnPad.rotation.x = -Math.PI * 0.5;
        warnPad.position.y = 0.038;
        const glowPad = new THREE.Mesh(this.getPlaneGeo(2.22, 0.92), this.warnMat);
        glowPad.rotation.x = -Math.PI * 0.5;
        glowPad.position.y = 0.048;

        const bladeGroup = new THREE.Group();
        bladeGroup.position.y = 1.6;
        const weightBar = new THREE.Mesh(this.getBoxGeo(2.10, 0.26, 0.22), this.darkIronMat);
        weightBar.position.y = 0.72;
        const bladeBody = new THREE.Mesh(this.getBoxGeo(1.98, 1.22, 0.08), this.bladeSteelMat);
        bladeBody.position.y = 0.0;
        const edgeGlow = new THREE.Mesh(this.getBoxGeo(2.02, 0.14, 0.10), this.laserCoreMat);
        edgeGlow.position.y = -0.60;
        bladeGroup.add(weightBar, bladeBody, edgeGlow);
        g.add(postL, postR, lintel, warnPad, glowPad, bladeGroup);
        animParts.blade = bladeGroup;
        animParts.warn = glowPad;
        break;
      }
      case 'wall_spike': {
        const sideSign = spec.x < 0 ? -1 : 1;
        const wallX = sideSign * (TRACK_HALF_WIDTH - 0.10);
        const mountY = spec.y > 0.5 ? spec.y : 2.65;
        g.position.set(wallX, mountY, worldZ);

        const armorPlate = new THREE.Mesh(this.getBoxGeo(0.24, 1.95, 2.35), this.darkIronMat);
        const rimGlow = new THREE.Mesh(this.getBoxGeo(0.12, 2.08, 2.48), this.warnArmingMat);
        rimGlow.position.x = -sideSign * 0.04;
        g.add(armorPlate, rimGlow);

        const spikeRows = [-0.55, 0.55];
        const spikeCols = [-0.72, 0.0, 0.72];
        for (const dy of spikeRows) {
          for (const dz of spikeCols) {
            const cone = new THREE.Mesh(this.getConeGeo(0.22, 1.12, 6), this.bladeSteelMat);
            cone.rotation.z = sideSign * Math.PI * 0.5;
            cone.position.set(-sideSign * 0.62, dy, dz);
            g.add(cone);
          }
        }
        break;
      }
      case 'laser_bar': {
        const floorDisc = new THREE.Mesh(this.getCylGeo(2.15, 2.15, 0.03, 24), this.craterRingMat);
        floorDisc.position.y = 0.032;
        const outerRing = new THREE.Mesh(this.getTorusGeo(2.12, 0.075, 6, 28), this.warnArmingMat);
        outerRing.rotation.x = Math.PI * 0.5;
        outerRing.position.y = 0.055;
        const totem = new THREE.Mesh(this.getCylGeo(0.28, 0.38, 2.15, 8), this.darkIronMat);
        totem.position.y = 1.075;
        const emitterOrb = new THREE.Mesh(this.getDodecGeo(0.32, 0), this.laserGlowMat);
        emitterOrb.position.y = 2.28;

        const sweepArm = new THREE.Group();
        sweepArm.position.y = 0.58;
        const coreBeam = new THREE.Mesh(this.getCylGeo(0.10, 0.10, 4.18, 8), this.laserCoreMat);
        coreBeam.rotation.z = Math.PI * 0.5;
        const auraBeam = new THREE.Mesh(this.getCylGeo(0.18, 0.18, 4.24, 8), this.laserGlowMat);
        auraBeam.rotation.z = Math.PI * 0.5;
        sweepArm.add(coreBeam, auraBeam);

        g.add(floorDisc, outerRing, totem, emitterOrb, sweepArm);
        animParts.arm = sweepArm;
        animParts.orb = emitterOrb;
        break;
      }
      case 'spiked_roller': {
        const rail = new THREE.Mesh(this.getBoxGeo(TRACK_WIDTH - 1.5, 0.08, 0.34), this.darkIronMat);
        rail.position.set(-spec.x, 0.04, 0);
        this.addClippedFloorStrip(
          g,
          segSpec,
          spec.zOffset,
          0,
          TRACK_WIDTH - 1.4,
          spec.x,
          0.038,
          0,
          1.25,
          this.hazardStripMat
        );
        const carriage = new THREE.Group();
        carriage.position.set(0, 0.48, 0);
        const drum = new THREE.Mesh(this.getCylGeo(0.44, 0.44, 2.15, 14), this.darkIronMat);
        drum.rotation.z = Math.PI * 0.5;
        carriage.add(drum);
        for (let ri = 0; ri < 8; ri++) {
          const ang = (ri / 8) * Math.PI * 2;
          for (const ox of [-0.68, 0, 0.68]) {
            const tooth = new THREE.Mesh(this.getConeGeo(0.14, 0.42, 5), this.bladeSteelMat);
            tooth.position.set(ox, Math.sin(ang) * 0.56, Math.cos(ang) * 0.56);
            tooth.rotation.x = Math.PI * 0.5 - ang;
            carriage.add(tooth);
          }
        }
        const livePad = new THREE.Mesh(this.getPlaneGeo(2.65, 1.20), this.warnMat);
        livePad.rotation.x = -Math.PI * 0.5;
        livePad.position.set(-spec.x, -spec.y + 0.052, 0);
        const sweepPreview = new THREE.Mesh(this.getTorusGeo(1, 0.065, 6, 24), this.warnArmingMat);
        sweepPreview.rotation.x = Math.PI * 0.5;
        sweepPreview.scale.set(1.325, 0.60, 1);
        sweepPreview.position.y = -spec.y + 0.058;
        g.add(rail, carriage, livePad, sweepPreview);
        animParts.carriage = carriage;
        animParts.warn = livePad;
        animParts.sweepPreview = sweepPreview;
        break;
      }
    }

    return {
      spec,
      worldZ,
      group: g,
      animParts,
      liveX: spec.x,
      liveY: spec.y,
      liveZ: worldZ,
      activeHazard: true,
      shattered: false,
      closestMargin: Number.POSITIVE_INFINITY,
      hadPassWindow: false,
      nearMissAwarded: false,
    };
  }

  pruneBehind(playerZ: number): void {
    while (this.activeSegments.length > 0) {
      const first = this.activeSegments[0];
      const segEndZ = first.spec.zStart - first.spec.length;
      if (segEndZ > playerZ + 26) {
        this.disposeSegment(first);
        this.activeSegments.shift();
      } else {
        break;
      }
    }
  }

  getSegmentAtZ(z: number): TrackSegmentSpec | null {
    for (const s of this.activeSegments) {
      if (z <= s.spec.zStart + 0.2 && z >= s.spec.zStart - s.spec.length - 0.2) {
        return s.spec;
      }
    }
    return null;
  }

  private writeCoinInstanceMatrix(
    inst: THREE.InstancedMesh,
    slotIndex: number,
    part: GlbPartTemplate,
    x: number,
    y: number,
    z: number,
    rotY: number,
    scale: number,
    visible: boolean
  ): void {
    const arr = inst.instanceMatrix.array as Float32Array;
    const base = slotIndex * 16;
    if (!visible) {
      for (let k = 0; k < 15; k++) arr[base + k] = 0;
      arr[base + 15] = 1;
      return;
    }
    if (part.isIdentity) {
      const c = Math.cos(rotY) * scale;
      const s = Math.sin(rotY) * scale;
      arr[base] = c;
      arr[base + 1] = 0;
      arr[base + 2] = -s;
      arr[base + 3] = 0;
      arr[base + 4] = 0;
      arr[base + 5] = scale;
      arr[base + 6] = 0;
      arr[base + 7] = 0;
      arr[base + 8] = s;
      arr[base + 9] = 0;
      arr[base + 10] = c;
      arr[base + 11] = 0;
      arr[base + 12] = x;
      arr[base + 13] = y;
      arr[base + 14] = z;
      arr[base + 15] = 1;
    } else {
      TMP_POS.set(x, y, z);
      TMP_EULER.set(0, rotY, 0);
      TMP_QUAT.setFromEuler(TMP_EULER);
      TMP_SCALE.setScalar(scale);
      TMP_INST_MAT.compose(TMP_POS, TMP_QUAT, TMP_SCALE);
      TMP_MAT2.multiplyMatrices(TMP_INST_MAT, part.localMat);
      TMP_MAT2.toArray(arr, base);
    }
  }

  updateAnimationsAndCollect(
    elapsed: number,
    dt: number,
    playerX: number,
    playerY: number,
    playerZ: number,
    magnetRadius: number,
    trapTimeScale = 1.0,
    trapElapsed = elapsed,
    playerSpeed = 14
  ): {
    coinsCollected: { gold: boolean; x: number; y: number; z: number }[];
    powerupsCollected: { kind: PowerupKind; x: number; y: number; z: number }[];
    reachedFinish: boolean;
  } {
    const coinsCollected: { gold: boolean; x: number; y: number; z: number }[] = [];
    const powerupsCollected: { kind: PowerupKind; x: number; y: number; z: number }[] = [];
    let reachedFinish = false;
    const trapDt = dt * trapTimeScale;

    // Animate glowing chevron stream on boost pads, lava waterfalls, drifting cloud strata & wall guides!
    this.textures.boostTex.offset.y = (this.textures.boostTex.offset.y - dt * 1.8) % 1;
    this.archKit.updateAnimatedTextures(dt, elapsed);
    this.wallGuideMat.opacity = 0.62 + Math.sin(elapsed * 5.0) * 0.16;

    for (const seg of this.activeSegments) {
      const segEndZ = seg.spec.zStart - seg.spec.length;
      // Positive when segment leading edge is ahead of player
      const segAheadDist = playerZ - seg.spec.zStart;
      // Behind camera frustum (camera sits around playerZ + 7..9m)
      const segBehindCamera = segEndZ > playerZ + 12;
      const segNearForGameplay = segAheadDist < 42 && !segBehindCamera;
      const segWithinVisualAnim = segAheadDist < 135 && !segBehindCamera;
      // Small props are lost in the distance haze well before the skyline disappears.
      const extra = this.segExtras.get(seg);
      if (extra) extra.dressing.visible = segAheadDist < 92 && !segBehindCamera;

      if (seg.finishPortalZ !== undefined && playerZ <= seg.finishPortalZ + FINISH_APPROACH_MARGIN) {
        reachedFinish = true;
      }

      if (segWithinVisualAnim) {
        // Spin arcane finish portal rune rings & sway banners subtly in night breeze
        for (const pr of seg.portalRings) {
          pr.rotation.z = elapsed * 1.45;
        }
        for (let bi = 0; bi < seg.banners.length; bi++) {
          seg.banners[bi].rotation.z = Math.sin(elapsed * 3.2 + bi * 1.1 + seg.spec.index) * 0.06;
        }
        for (const mv of seg.ambientMovers) {
          if (mv.kind === 'bat') {
            const ang = elapsed * mv.speed + mv.phase;
            mv.obj.position.set(
              mv.basePos.x + Math.cos(ang) * mv.radius,
              mv.basePos.y + Math.sin(ang * 2.0) * 1.15,
              mv.basePos.z + Math.sin(ang) * (mv.radius * 0.65)
            );
            mv.obj.rotation.y = -ang;
            const flap = 0.22 + Math.sin(elapsed * 14 + mv.phase) * 0.56;
            mv.wings[0].rotation.z = -flap;
            mv.wings[1].rotation.z = flap;
          } else if (mv.kind === 'gear') {
            mv.obj.rotation.z = elapsed * mv.speed + mv.phase;
          } else if (mv.kind === 'lantern') {
            const cycle = (elapsed * 0.45 + mv.phase) % 4.0;
            mv.obj.position.set(
              mv.basePos.x + Math.sin(elapsed * mv.speed + mv.phase) * mv.radius,
              mv.basePos.y + cycle * 2.2,
              mv.basePos.z + Math.cos(elapsed * 0.9 + mv.phase) * 0.8
            );
            mv.obj.rotation.y = elapsed * 0.8 + mv.phase;
          } else if (mv.kind === 'geyser') {
            const surge = 0.45 + Math.max(0, Math.sin(elapsed * mv.speed + mv.phase)) * 1.15;
            mv.obj.scale.set(0.75 + surge * 0.25, surge, 0.75 + surge * 0.25);
            mv.obj.rotation.y = elapsed * 2.4 + mv.phase;
          }
        }
      }

      // Animate & collect batched Skully coins
      const shouldCheckCoins =
        segWithinVisualAnim || (magnetRadius > 0 && segAheadDist < magnetRadius + 24 && !segBehindCamera);
      if (extra && !extra.allCoinsCollected && shouldCheckCoins) {
        let coinsDirty = false;
        let remaining = 0;

        for (let ci = 0; ci < seg.coins.length; ci++) {
          const c = seg.coins[ci];
          if (c.collected) continue;
          remaining++;

          const rotY = elapsed * 3.2 + c.worldZ * 0.17;
          c.mesh.rotation.y = rotY;
          const bobY = c.baseY + Math.sin(elapsed * 4.2 + c.worldZ) * 0.14;

          const dx = playerX - c.mesh.position.x;
          const dy = playerY + 0.85 - c.mesh.position.y;
          const dz = playerZ - c.mesh.position.z;
          const distSq = dx * dx + dy * dy + dz * dz;

          if (magnetRadius > 0 && distSq < magnetRadius * magnetRadius) {
            const pull = Math.min(1, dt * (15.5 + Math.max(0, playerSpeed - 12) * 0.65));
            c.mesh.position.x += dx * pull;
            c.mesh.position.y += dy * pull;
            c.mesh.position.z += dz * pull;
          } else {
            c.mesh.position.y = bobY;
          }

          const rdx = playerX - c.mesh.position.x;
          const rdy = playerY + 0.85 - c.mesh.position.y;
          const rdz = playerZ - c.mesh.position.z;
          if (rdx * rdx + rdy * rdy + rdz * rdz < 1.15 * 1.15) {
            c.collected = true;
            c.mesh.visible = false;
            remaining--;
            coinsCollected.push({
              gold: c.gold,
              x: c.mesh.position.x,
              y: c.mesh.position.y,
              z: c.mesh.position.z,
            });
          }
          coinsDirty = true;
        }

        if (coinsDirty) {
          for (const batch of extra.coinBatches) {
            if (remaining === 0) {
              batch.inst.visible = false;
              continue;
            }
            for (const sl of batch.slots) {
              const c = seg.coins[sl.coinIndex];
              this.writeCoinInstanceMatrix(
                batch.inst,
                sl.instanceIndex,
                batch.part,
                c.mesh.position.x,
                c.mesh.position.y,
                c.mesh.position.z,
                c.mesh.rotation.y,
                c.gold ? 1.24 : 0.98,
                !c.collected
              );
            }
            batch.inst.instanceMatrix.needsUpdate = true;
          }
          if (remaining === 0) {
            extra.allCoinsCollected = true;
          }
        }
      }

      // Animate & collect Powerup Orbs
      if (segWithinVisualAnim) {
        for (const p of seg.powerups) {
          if (p.collected) continue;
          const phase = elapsed * 2.7 + p.worldZ;
          p.core.rotation.y = Math.sin(phase) * 0.32;
          p.core.rotation.x = -0.15 + Math.cos(phase) * 0.09;
          p.ring.rotation.z = -elapsed * 2.4;
          p.group.position.y = p.baseY + Math.sin(phase) * 0.12 * p.group.scale.x;

          if (segNearForGameplay) {
            const pdx = playerX - p.group.position.x;
            const pdy = playerY + 0.85 - p.group.position.y;
            const pdz = playerZ - p.group.position.z;
            if (pdx * pdx + pdy * pdy + pdz * pdz < 1.48 * 1.48) {
              p.collected = true;
              p.group.visible = false;
              powerupsCollected.push({
                kind: p.kind,
                x: p.group.position.x,
                y: p.group.position.y,
                z: p.group.position.z,
              });
            }
          }
        }
      }

      // Animate traps (distance-culled beyond 135m or behind camera!)
      if (!segWithinVisualAnim && !segNearForGameplay) {
        continue;
      }

      for (const t of seg.traps) {
        if (t.shattered) continue;
        const distAhead = playerZ - t.worldZ;
        const p = t.spec.phase;

        switch (t.spec.kind) {
          case 'sawblade': {
            const saw = t.animParts.saw;
            if (saw) {
              saw.rotation.z = trapElapsed * 13.0 + p;
              const sweepAmp = TRACK_HALF_WIDTH - 2.15;
              const oscX = Math.sin(trapElapsed * 1.45 + p) * sweepAmp;
              saw.position.x = oscX - t.spec.x;
              t.liveX = oscX;
              t.liveY = t.spec.y;
              t.liveZ = t.worldZ;
            }
            break;
          }
          case 'mace': {
            const mace = t.animParts.mace;
            if (mace) {
              const ang = Math.sin(trapElapsed * 1.70 + p) * 0.76;
              mace.rotation.z = ang;
              t.liveX = t.spec.x + Math.sin(ang) * 3.35;
              t.liveY = t.spec.y - Math.cos(ang) * 3.35;
              t.liveZ = t.worldZ;
              const shadow = t.animParts.shadow;
              if (shadow) {
                shadow.position.x = t.liveX - t.spec.x;
                const heightScale = Math.max(0.65, 1.35 - Math.max(0, t.liveY - 0.8) * 0.22);
                shadow.scale.set(heightScale, 1, heightScale);
              }
            }
            break;
          }
          case 'spikes': {
            const bed = t.animParts.bed;
            const warnArming = t.animParts.warnArming;
            const warnActive = t.animParts.warnActive;
            // Ground spikes remain permanently extended & always lethal (never disarming mid-cycle)
            t.activeHazard = true;
            if (bed) {
              bed.position.y = 0.0;
            }
            if (warnArming) {
              warnArming.visible = false;
            }
            if (warnActive) {
              warnActive.visible = true;
              const pulse = 1.0 + Math.sin(trapElapsed * 8.0 + p) * 0.025;
              warnActive.scale.set(pulse, pulse, 1);
            }
            t.liveX = t.spec.x;
            t.liveY = 0.45;
            t.liveZ = t.worldZ;
            break;
          }
          case 'falling_ceiling': {
            const block = t.animParts.block;
            const warn = t.animParts.warn;
            const shadow = t.animParts.shadow;
            if (block) {
              const slam = distAhead < 17.5 && distAhead > -4 ? Math.min(1, (17.5 - distAhead) / 8.5) : 0;
              const yWorld = t.spec.y - slam * (t.spec.y - 0.75);
              block.position.y = yWorld - t.spec.y;
              const dangerous = PHYSICS.STAND_HEIGHT > yWorld - 0.72 && yWorld + 0.72 > 0;
              const state = dangerous ? 'active' : distAhead < 25 && distAhead > -4 ? 'arming' : 'idle';
              const pulse = 0.88 + Math.sin(trapElapsed * 14) * 0.09 + slam * 0.14;
              this.setTrapWarning(warn, state, pulse);
              if (shadow) {
                shadow.visible = dangerous;
                const sScale = 0.35 + slam * 0.65;
                shadow.scale.set(sScale, sScale, 1);
              }
              t.liveX = t.spec.x;
              t.liveY = yWorld;
              t.liveZ = t.worldZ;
            }
            break;
          }
          case 'barrel': {
            const barrel = t.animParts.barrel;
            if (barrel) {
              const s = 1.04 + Math.sin(trapElapsed * 12 + p) * 0.018;
              barrel.scale.set(s, 1.04, s);
            }
            t.liveX = t.spec.x;
            t.liveY = t.spec.y;
            t.liveZ = t.worldZ;
            break;
          }
          case 'flame_vent': {
            const jet = t.animParts.jet;
            const jetCore = t.animParts.jetCore;
            const warn = t.animParts.warn;
            const pilot = t.animParts.pilot;
            const cycleAngle = trapElapsed * 1.85 + p;
            const cyc = Math.sin(cycleAngle);
            const on = cyc > 0.0;
            // Only the rising, pre-ignition edge warns; the falling edge is cooling down.
            // Both the 0.6s lead and the jet follow trapElapsed, including chrono slowdown.
            const preheatThreshold = -Math.sin(1.85 * 0.6);
            const arming = !on && Math.cos(cycleAngle) > 0 && cyc >= preheatThreshold;
            t.activeHazard = on;
            const warningPulse = on
              ? 1.14 + Math.sin(trapElapsed * 20) * 0.06
              : 0.90 + Math.sin(trapElapsed * 24) * 0.14;
            this.setTrapWarning(warn, on ? 'active' : arming ? 'arming' : 'idle', warningPulse);
            if (pilot) {
              pilot.visible = arming;
              if (arming) {
                const heat = Math.max(0.25, (cyc - preheatThreshold) / -preheatThreshold);
                pilot.scale.set(0.6 + heat * 0.4, 0.35 + heat * 0.85, 0.6 + heat * 0.4);
                pilot.rotation.y = trapElapsed * 10.0;
              }
            }
            if (jet) {
              jet.visible = on;
              if (on) {
                const flick = 0.88 + Math.sin(trapElapsed * 28 + p) * 0.14;
                jet.scale.set(flick, 0.92 + Math.cos(trapElapsed * 22 + p) * 0.14, flick);
                jet.rotation.y = trapElapsed * 7.5 + p;
                if (jetCore) {
                  jetCore.rotation.y = -trapElapsed * 13.0;
                }
              }
            }
            t.liveX = t.spec.x;
            t.liveY = 1.25;
            t.liveZ = t.worldZ;
            break;
          }
          case 'rolling_boulder': {
            const rock = t.animParts.rock;
            if (rock) {
              if (distAhead < 28 && distAhead > -12) {
                t.liveZ += trapDt * 4.5;
                t.group.position.z = t.liveZ;
                rock.rotation.x += trapDt * 5.2;
              }
              t.liveX = t.spec.x;
              t.liveY = 1.12;
            }
            break;
          }
          case 'stalactite': {
            const spike = t.animParts.spike;
            const warn = t.animParts.warn;
            const shadow = t.animParts.shadow;
            if (spike) {
              if (distAhead < 15 && t.liveY > 0.95) {
                t.liveY = Math.max(0.95, t.liveY - trapDt * 11.5);
                spike.position.y = t.liveY - t.spec.y;
              }
              const dropRatio = 1.0 - Math.max(0, Math.min(1, (t.liveY - 0.95) / Math.max(1.0, t.spec.y - 0.95)));
              const dangerous = PHYSICS.STAND_HEIGHT > t.liveY - 1.05 && t.liveY + 1.05 > 0;
              const state = dangerous ? 'active' : distAhead < 25 ? 'arming' : 'idle';
              const pulse = 0.86 + Math.sin(trapElapsed * 14 + p) * 0.12 - dropRatio * 0.18;
              this.setTrapWarning(warn, state, Math.max(0.55, pulse));
              if (shadow) {
                shadow.visible = dangerous;
                const sScale = 0.48 + dropRatio * 0.62;
                shadow.scale.set(sScale, 1, sScale);
              }
              t.liveX = t.spec.x;
              t.liveZ = t.worldZ;
            }
            break;
          }
          case 'crossbow': {
            const bolt = t.animParts.bolt;
            if (bolt) {
              const dir = t.spec.x < 0 ? 1 : -1;
              const spanHalf = TRACK_HALF_WIDTH - 0.35;
              const u = ((trapElapsed * 0.85 + p) % 1.0 + 1.0) % 1.0;
              const bx = dir * (-spanHalf + u * spanHalf * 2);
              bolt.position.x = bx;
              t.liveX = bx;
              t.liveY = 1.32;
              t.liveZ = t.worldZ;
            }
            break;
          }
          case 'jump_pad': {
            const plate = t.animParts.plate;
            const coil = t.animParts.coil;
            const ring = t.animParts.ring;
            const triggeredBoost = t.spec.triggered ? 0.38 : 0;
            const pulse = Math.sin(elapsed * 7.5 + p);
            if (plate) {
              plate.position.y = 0.36 + triggeredBoost + pulse * 0.05;
            }
            if (coil) {
              coil.scale.set(1, 1, 1.0 + triggeredBoost * 1.8 + pulse * 0.12);
            }
            if (ring) {
              const u = ((elapsed * 1.6 + p) % 1.0 + 1.0) % 1.0;
              ring.position.y = 0.45 + u * 1.15;
              ring.scale.setScalar(0.85 + u * 0.38);
            }
            t.liveX = t.spec.x;
            t.liveY = t.spec.y;
            t.liveZ = t.worldZ;
            break;
          }
          case 'glider_gate': {
            const ring = t.animParts.ring;
            const wing = t.animParts.wing;
            if (ring) ring.rotation.z = elapsed * 2.2;
            if (wing) wing.rotation.y = elapsed * 1.8;
            t.liveX = 0;
            t.liveY = 2.0;
            t.liveZ = t.worldZ;
            break;
          }
          case 'guillotine': {
            const blade = t.animParts.blade;
            const warn = t.animParts.warn;
            const cycleAngle = trapElapsed * 2.05 + p;
            const cyc = Math.sin(cycleAngle);
            const chopU = cyc * 0.5 + 0.5;
            const bladeCenterY = 0.85 + chopU * 2.15;
            if (blade) {
              blade.position.y = bladeCenterY;
            }
            // Warn during descent (~0.6 trap-seconds), then use the collider's blade bottom
            // to mark actual standing-height danger without changing its lethal timing.
            const dangerous = PHYSICS.STAND_HEIGHT > bladeCenterY - 0.65;
            const state = dangerous ? 'active' : Math.cos(cycleAngle) < 0 ? 'arming' : 'idle';
            this.setTrapWarning(warn, state, 1.0 + (1.0 - chopU) * 0.14);
            t.liveX = t.spec.x;
            t.liveY = bladeCenterY;
            t.liveZ = t.worldZ;
            break;
          }
          case 'wall_spike': {
            const sideSign = t.spec.x < 0 ? -1 : 1;
            t.liveX = sideSign * (TRACK_HALF_WIDTH - 0.55);
            t.liveY = t.spec.y > 0.5 ? t.spec.y : 2.65;
            t.liveZ = t.worldZ;
            break;
          }
          case 'laser_bar': {
            const arm = t.animParts.arm;
            const orb = t.animParts.orb;
            const ang = trapElapsed * 2.15 + p;
            if (arm) arm.rotation.y = ang;
            if (orb) orb.rotation.y = -trapElapsed * 2.6;
            t.liveX = t.spec.x;
            t.liveY = 0.58;
            t.liveZ = t.worldZ;
            break;
          }
          case 'spiked_roller': {
            const carriage = t.animParts.carriage;
            const sweepAmp = TRACK_HALF_WIDTH - 2.35;
            const cycleAngle = trapElapsed * 1.45 + p;
            const oscX = Math.sin(cycleAngle) * sweepAmp;
            if (carriage) {
              carriage.position.x = oscX - t.spec.x;
              carriage.rotation.z -= trapDt * 5.2;
            }
            const warn = t.animParts.warn;
            if (warn) warn.position.x = oscX - t.spec.x;
            const preview = t.animParts.sweepPreview;
            if (preview) {
              const futureX = Math.sin(cycleAngle + 1.45 * 0.55) * sweepAmp;
              preview.position.x = futureX - t.spec.x;
              preview.visible = Math.abs(futureX - oscX) > 0.32;
            }
            t.liveX = oscX;
            t.liveY = 0.48;
            t.liveZ = t.worldZ;
            break;
          }
          default: {
            t.liveX = t.spec.x;
            t.liveY = t.spec.y;
            t.liveZ = t.worldZ;
            break;
          }
        }
      }
    }

    return { coinsCollected, powerupsCollected, reachedFinish };
  }

  private isLowBeamBlocking(t: TrapRuntime, playerY: number, playerZ: number, colliderHeight: number): boolean {
    return t.spec.kind === 'low_beam' && !t.shattered && t.activeHazard && !t.spec.triggered &&
      Math.abs(playerZ - t.liveZ) < 0.55 && playerY + colliderHeight > 1.04 && playerY < 1.78;
  }

  /** Low beams span the corridor; X has the same full-width coverage as their collision. */
  isStandingBlocked(_x: number, y: number, z: number): boolean {
    for (const seg of this.activeSegments) {
      if (z > seg.spec.zStart + 20 || z < seg.spec.zStart - seg.spec.length - 6) continue;
      for (const trap of seg.traps) {
        if (this.isLowBeamBlocking(trap, y, z, PHYSICS.STAND_HEIGHT)) return true;
      }
    }
    return false;
  }

  checkTrapCollisions(
    playerX: number,
    playerY: number,
    playerZ: number,
    colliderHeight: number,
    isSliding = false,
    furyDash = false,
    ghostPhase = false
  ): TrapCollisionResult {
    const res: TrapCollisionResult = {
      hitFatal: null,
      hitTrap: null,
      hitStumble: false,
      hitBoost: false,
      hitJumpPad: false,
      hitGliderGate: false,
      slidUnderBeam: false,
      vaultedOverBeam: false,
      furySmashed: [],
      nearMisses: [],
    };

    const pTop = playerY + colliderHeight;
    const pBot = playerY;
    const pMidY = playerY + colliderHeight * 0.5;
    const pRad = PHYSICS.PLAYER_RADIUS;
    let bestDangerDist = 18.0;

    for (const seg of this.activeSegments) {
      if (playerZ > seg.spec.zStart + 20 || playerZ < seg.spec.zStart - seg.spec.length - 6) {
        continue;
      }
      for (const t of seg.traps) {
        if (t.shattered || !t.activeHazard) continue;

        const aheadZ = playerZ - t.liveZ;
        if (
          aheadZ > 0 &&
          aheadZ < bestDangerDist &&
          (t.spec.kind === 'sawblade' ||
            t.spec.kind === 'mace' ||
            t.spec.kind === 'flame_vent' ||
            t.spec.kind === 'rolling_boulder' ||
            t.spec.kind === 'crossbow' ||
            t.spec.kind === 'guillotine' ||
            t.spec.kind === 'laser_bar' ||
            t.spec.kind === 'spiked_roller')
        ) {
          bestDangerDist = aheadZ;
          res.nearestDanger = {
            kind: t.spec.kind,
            dist: aheadZ,
            pan: Math.max(-1, Math.min(1, (t.liveX - playerX) / TRACK_HALF_WIDTH)),
          };
        }

        const dz = Math.abs(playerZ - t.liveZ);
        if (dz > 2.4) continue;

        const dx = Math.abs(playerX - t.liveX);
        let clearZ = 0.65;
        let margin3D = Number.POSITIVE_INFINITY;

        switch (t.spec.kind) {
          case 'boost_pad': {
            if (!t.spec.triggered && dz < 1.9 && dx < 1.4 && pBot < 0.5) {
              t.spec.triggered = true;
              res.hitBoost = true;
            }
            break;
          }
          case 'jump_pad': {
            if (!t.spec.triggered && dz < 1.35 && dx < 1.35 && pBot < 0.78) {
              t.spec.triggered = true;
              res.hitJumpPad = true;
            }
            break;
          }
          case 'glider_gate': {
            if (!t.spec.triggered && dz < 1.6 && Math.abs(playerX) < TRACK_HALF_WIDTH - 0.35) {
              t.spec.triggered = true;
              res.hitGliderGate = true;
            }
            break;
          }
          case 'stumble_crate': {
            if (!t.spec.triggered && dz < 0.8 && dx < 0.88 && pBot < 0.86) {
              if (ghostPhase && !furyDash) {
                margin3D = 0.18;
                break;
              }
              t.spec.triggered = true;
              t.shattered = true;
              t.group.visible = false;
              if (furyDash) {
                res.furySmashed.push({ kind: t.spec.kind, x: t.liveX, y: 0.45, z: t.liveZ });
              } else {
                res.hitStumble = true;
                res.stumbleKind = 'crate';
                res.stumbleTrap = t;
                res.stumblePos = { x: t.liveX, y: 0.25, z: t.liveZ };
                res.crateShatteredPos = res.stumblePos;
              }
            }
            break;
          }
          case 'low_beam': {
            clearZ = 0.62;
            if (this.isLowBeamBlocking(t, playerY, playerZ, colliderHeight)) {
              if (ghostPhase && !furyDash) {
                margin3D = 0.18;
                break;
              }
              t.spec.triggered = true;
              if (t.animParts.beam) {
                t.animParts.beam.rotation.x = -0.58;
                t.animParts.beam.position.y += 0.42;
              }
              if (furyDash) {
                t.shattered = true;
                t.group.visible = false;
                res.furySmashed.push({ kind: t.spec.kind, x: playerX, y: 1.35, z: t.liveZ });
              } else {
                res.hitStumble = true;
                res.stumbleKind = 'beam';
                res.stumbleTrap = t;
                res.stumblePos = { x: playerX, y: 1.35, z: t.liveZ };
              }
              break;
            }
            if (!t.nearMissAwarded && !t.spec.triggered && playerZ < t.liveZ - clearZ) {
              if (isSliding && pTop <= 1.04) {
                t.nearMissAwarded = true;
                res.slidUnderBeam = true;
              } else if (pBot >= 1.76) {
                t.nearMissAwarded = true;
                res.vaultedOverBeam = true;
              }
            }
            break;
          }
          case 'sawblade': {
            clearZ = 0.55;
            const dist = Math.hypot(dx, pMidY - t.liveY);
            const hitR = 0.68 + pRad * 0.85;
            if (dz < 0.40 && dist < hitR) {
              if (furyDash) {
                this.shatterTrap(t);
                res.furySmashed.push({ kind: t.spec.kind, x: t.liveX, y: t.liveY, z: t.liveZ });
                break;
              }
              if (ghostPhase) {
                margin3D = 0.16;
                break;
              }
              res.hitFatal = 'SLICED';
              res.hitTrap = t;
              return res;
            }
            margin3D = dist - hitR;
            break;
          }
          case 'mace': {
            clearZ = 0.72;
            const dist = Math.hypot(dx, pMidY - t.liveY);
            const hitR = 0.58 + pRad;
            if (dz < 0.58 && dist < hitR) {
              if (furyDash) {
                this.shatterTrap(t);
                res.furySmashed.push({ kind: t.spec.kind, x: t.liveX, y: t.liveY, z: t.liveZ });
                break;
              }
              if (ghostPhase) {
                margin3D = 0.16;
                break;
              }
              res.hitFatal = 'CRUSHED';
              res.hitTrap = t;
              return res;
            }
            margin3D = dist - hitR;
            break;
          }
          case 'spikes': {
            clearZ = 0.96;
            if (dz < 0.78 && dx < 0.92 && pBot < 0.76) {
              if (furyDash) {
                this.shatterTrap(t);
                res.furySmashed.push({ kind: t.spec.kind, x: t.liveX, y: 0.45, z: t.liveZ });
                break;
              }
              if (ghostPhase) {
                margin3D = 0.16;
                break;
              }
              res.hitFatal = 'IMPALED';
              res.hitTrap = t;
              return res;
            }
            margin3D = Math.max(dx - 0.92, pBot - 0.76);
            break;
          }
          case 'beartrap': {
            clearZ = 0.68;
            if (!t.spec.triggered && dz < 0.64 && dx < 0.72 && pBot < 0.45) {
              if (ghostPhase && !furyDash) {
                margin3D = 0.16;
                break;
              }
              t.spec.triggered = true;
              if (t.animParts.jawFront) t.animParts.jawFront.rotation.x = 1.15;
              if (t.animParts.jawBack) t.animParts.jawBack.rotation.x = -1.15;
              if (furyDash) {
                this.shatterTrap(t);
                res.furySmashed.push({ kind: t.spec.kind, x: t.liveX, y: 0.25, z: t.liveZ });
              } else {
                res.hitStumble = true;
                res.stumbleKind = 'beartrap';
                res.stumbleTrap = t;
                res.stumblePos = { x: t.liveX, y: 0.22, z: t.liveZ };
              }
              break;
            }
            margin3D = Math.max(dx - 0.72, pBot - 0.45);
            break;
          }
          case 'falling_ceiling': {
            clearZ = 1.08;
            if (dz < 1.05 && dx < 1.38 && pTop > t.liveY - 0.72 && pBot < t.liveY + 0.72) {
              if (furyDash) {
                this.shatterTrap(t);
                res.furySmashed.push({ kind: t.spec.kind, x: t.liveX, y: t.liveY, z: t.liveZ });
                break;
              }
              if (ghostPhase) {
                margin3D = 0.16;
                break;
              }
              res.hitFatal = 'CRUSHED';
              res.hitTrap = t;
              return res;
            }
            const dyMargin =
              pTop <= t.liveY - 0.72
                ? t.liveY - 0.72 - pTop
                : pBot >= t.liveY + 0.72
                ? pBot - (t.liveY + 0.72)
                : 0;
            margin3D = Math.max(dx - 1.38, dyMargin);
            break;
          }
          case 'barrel': {
            clearZ = 0.82;
            if (!t.spec.triggered && dz < 0.78 && dx < 0.86 && pBot < 1.28) {
              if (ghostPhase && !furyDash) {
                margin3D = 0.16;
                break;
              }
              t.spec.triggered = true;
              t.shattered = true;
              t.group.visible = false;
              if (furyDash) {
                res.furySmashed.push({ kind: t.spec.kind, x: t.liveX, y: 0.55, z: t.liveZ });
              } else {
                res.hitStumble = true;
                res.stumbleKind = 'barrel';
                res.stumbleTrap = t;
                res.stumblePos = { x: t.liveX, y: 0.55, z: t.liveZ };
              }
              break;
            }
            margin3D = Math.max(dx - 0.86, pBot - 1.28);
            break;
          }
          case 'flame_vent': {
            clearZ = 0.74;
            if (dz < 0.70 && dx < 0.75 && pBot < 2.3) {
              if (furyDash) {
                this.shatterTrap(t);
                res.furySmashed.push({ kind: t.spec.kind, x: t.liveX, y: 0.85, z: t.liveZ });
                break;
              }
              if (ghostPhase) {
                margin3D = 0.16;
                break;
              }
              res.hitFatal = 'BURNED';
              res.hitTrap = t;
              return res;
            }
            margin3D = Math.max(dx - 0.75, pBot - 2.3);
            break;
          }
          case 'rolling_boulder': {
            clearZ = 0.98;
            const dist = Math.hypot(dx, playerY + colliderHeight * 0.45 - t.liveY);
            const hitR = 0.98 + pRad;
            if (dz < 0.96 && dist < hitR) {
              if (furyDash) {
                this.shatterTrap(t);
                res.furySmashed.push({ kind: t.spec.kind, x: t.liveX, y: t.liveY, z: t.liveZ });
                break;
              }
              if (ghostPhase) {
                margin3D = 0.16;
                break;
              }
              res.hitFatal = 'CRUSHED';
              res.hitTrap = t;
              return res;
            }
            margin3D = dist - hitR;
            break;
          }
          case 'stalactite': {
            clearZ = 0.68;
            if (dz < 0.64 && dx < 0.66 && pTop > t.liveY - 1.05 && pBot < t.liveY + 1.05) {
              if (furyDash) {
                this.shatterTrap(t);
                res.furySmashed.push({ kind: t.spec.kind, x: t.liveX, y: t.liveY, z: t.liveZ });
                break;
              }
              if (ghostPhase) {
                margin3D = 0.16;
                break;
              }
              res.hitFatal = 'IMPALED';
              res.hitTrap = t;
              return res;
            }
            const dyMargin =
              pTop <= t.liveY - 1.05
                ? t.liveY - 1.05 - pTop
                : pBot >= t.liveY + 1.05
                ? pBot - (t.liveY + 1.05)
                : 0;
            margin3D = Math.max(dx - 0.66, dyMargin);
            break;
          }
          case 'crossbow': {
            clearZ = 0.54;
            if (dz < 0.48 && dx < 0.95 && pTop > 1.15 && pBot < 1.50) {
              if (furyDash) {
                this.shatterTrap(t);
                res.furySmashed.push({ kind: t.spec.kind, x: t.liveX, y: 1.32, z: t.liveZ });
                break;
              }
              if (ghostPhase) {
                margin3D = 0.16;
                break;
              }
              res.hitFatal = 'IMPALED';
              res.hitTrap = t;
              return res;
            }
            const dyMargin = pTop <= 1.15 ? 1.15 - pTop : pBot >= 1.50 ? pBot - 1.50 : 0;
            margin3D = Math.max(dx - 0.95, dyMargin);
            break;
          }
          case 'guillotine': {
            clearZ = 0.62;
            const bladeBottom = t.liveY - 0.65;
            const bladeTop = t.liveY + 0.72;
            if (dz < 0.46 && dx < 1.02 + pRad * 0.4 && pTop > bladeBottom && pBot < bladeTop) {
              if (furyDash) {
                this.shatterTrap(t);
                res.furySmashed.push({ kind: t.spec.kind, x: t.liveX, y: t.liveY, z: t.liveZ });
                break;
              }
              if (ghostPhase) {
                margin3D = 0.16;
                break;
              }
              res.hitFatal = 'SLICED';
              res.hitTrap = t;
              return res;
            }
            const dyMargin = pTop <= bladeBottom ? bladeBottom - pTop : pBot >= bladeTop ? pBot - bladeTop : 0;
            margin3D = Math.max(dx - 1.02, dyMargin);
            break;
          }
          case 'wall_spike': {
            clearZ = 1.05;
            const spikeBot = t.liveY - 0.92;
            const spikeTop = t.liveY + 0.92;
            if (dz < 1.04 && dx < 0.64 + pRad && pTop > spikeBot && pBot < spikeTop) {
              if (furyDash) {
                this.shatterTrap(t);
                res.furySmashed.push({ kind: t.spec.kind, x: t.liveX, y: t.liveY, z: t.liveZ });
                break;
              }
              if (ghostPhase) {
                margin3D = 0.16;
                break;
              }
              res.hitFatal = 'IMPALED';
              res.hitTrap = t;
              return res;
            }
            const dyMargin = pTop <= spikeBot ? spikeBot - pTop : pBot >= spikeTop ? pBot - spikeTop : 0;
            margin3D = Math.max(dx - (0.64 + pRad), dyMargin);
            break;
          }
          case 'laser_bar': {
            clearZ = 1.85;
            const relX = playerX - t.liveX;
            const relZ = playerZ - t.liveZ;
            const armAng = t.animParts.arm ? t.animParts.arm.rotation.y : 0;
            const cosA = Math.cos(armAng);
            const sinA = Math.sin(armAng);
            // Local coordinates along the spinning horizontal beam arm (X' = beam axis)
            const along = Math.abs(relX * cosA + relZ * sinA);
            const perp = Math.abs(-relX * sinA + relZ * cosA);
            const distHub = Math.hypot(relX, relZ);
            const hitHub = distHub < 0.42 + pRad * 0.5 && pBot < 2.35;
            const hitBeam = along < 2.08 + pRad && perp < 0.24 + pRad && pBot < 0.92 && pTop > 0.28;
            if (hitHub || hitBeam) {
              if (furyDash) {
                this.shatterTrap(t);
                res.furySmashed.push({ kind: t.spec.kind, x: t.liveX, y: 1.0, z: t.liveZ });
                break;
              }
              if (ghostPhase) {
                margin3D = 0.16;
                break;
              }
              res.hitFatal = 'BURNED';
              res.hitTrap = t;
              return res;
            }
            if (distHub < 2.4) {
              margin3D = pBot >= 0.92 ? pBot - 0.92 : Math.max(0, perp - (0.24 + pRad));
            }
            break;
          }
          case 'spiked_roller': {
            clearZ = 0.72;
            const rollerTop = 0.96;
            if (dz < 0.50 && dx < 1.04 + pRad * 0.65 && pBot < rollerTop) {
              if (furyDash) {
                this.shatterTrap(t);
                res.furySmashed.push({ kind: t.spec.kind, x: t.liveX, y: 0.55, z: t.liveZ });
                break;
              }
              if (ghostPhase) {
                margin3D = 0.16;
                break;
              }
              res.hitFatal = 'CRUSHED';
              res.hitTrap = t;
              return res;
            }
            margin3D = Math.max(dx - (1.04 + pRad * 0.65), pBot - rollerTop);
            break;
          }
        }

        if (!t.nearMissAwarded && Number.isFinite(margin3D)) {
          if (aheadZ >= -clearZ && aheadZ <= clearZ + 0.55) {
            t.hadPassWindow = true;
            if (margin3D > 0 && margin3D < t.closestMargin) {
              t.closestMargin = margin3D;
            }
          } else if (t.hadPassWindow && playerZ < t.liveZ - clearZ) {
            t.nearMissAwarded = true;
            if (t.closestMargin > 0 && t.closestMargin <= 0.72) {
              res.nearMisses.push({
                kind: t.spec.kind,
                x: playerX,
                y: playerY,
                z: playerZ,
              });
            }
          }
        }
      }
    }

    return res;
  }

  shatterTrap(trap: TrapRuntime | null): void {
    if (!trap) return;
    trap.shattered = true;
    trap.group.visible = false;
  }

  /** Shatter all destructible hazards within [playerZ - rangeMeters, playerZ + 2m] (used by Shockwave Bomb / Revive Totem) */
  shatterTrapsAhead(
    playerZ: number,
    rangeMeters = 34
  ): { kind: TrapKind; x: number; y: number; z: number }[] {
    const smashed: { kind: TrapKind; x: number; y: number; z: number }[] = [];
    for (const seg of this.activeSegments) {
      for (const t of seg.traps) {
        if (t.shattered || !t.activeHazard) continue;
        const k = t.spec.kind;
        if (k === 'boost_pad' || k === 'jump_pad' || k === 'glider_gate') continue;
        if (t.liveZ <= playerZ + 2.2 && t.liveZ >= playerZ - rangeMeters) {
          this.shatterTrap(t);
          smashed.push({
            kind: k,
            x: t.liveX,
            y: Math.max(0.65, t.liveY),
            z: t.liveZ,
          });
        }
      }
    }
    return smashed;
  }
}
