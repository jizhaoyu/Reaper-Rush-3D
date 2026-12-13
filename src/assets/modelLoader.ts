import * as THREE from 'three';
import { GLTFLoader, type GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import * as SkeletonUtils from 'three/examples/jsm/utils/SkeletonUtils.js';
import { createGlbForgedIronBumpTexture, createGlbMicroRoughnessTexture } from './textures';

export type ModelKey =
  | 'fred'
  | 'grimmy'
  | 'skully'
  | 'sawblade'
  | 'mace'
  | 'beartrap'
  | 'glider'
  | 'barrel'
  | 'torch'
  | 'portal'
  | 'gothic_arch'
  | 'spire_tower'
  | 'spikes'
  | 'crusher'
  | 'low_beam'
  | 'flame_vent'
  | 'boulder'
  | 'stalactite'
  | 'crossbow'
  | 'crate';

const MODEL_PATHS: Record<ModelKey, string> = {
  fred: './models/fred.glb',
  grimmy: './models/grimmy.glb',
  skully: './models/skully.glb',
  sawblade: './models/sawblade.glb',
  mace: './models/mace.glb',
  beartrap: './models/beartrap.glb',
  glider: './models/glider.glb',
  barrel: './models/barrel.glb',
  torch: './models/torch.glb',
  portal: './models/portal.glb',
  gothic_arch: './models/gothic_arch.glb',
  spire_tower: './models/spire_tower.glb',
  spikes: './models/spikes.glb',
  crusher: './models/crusher.glb',
  low_beam: './models/low_beam.glb',
  flame_vent: './models/flame_vent.glb',
  boulder: './models/boulder.glb',
  stalactite: './models/stalactite.glb',
  crossbow: './models/crossbow.glb',
  crate: './models/crate.glb',
};

const MENU_PRIORITY_KEYS: ModelKey[] = ['fred', 'grimmy', 'torch', 'gothic_arch', 'spire_tower'];
const HERO_SHADOW_CASTERS = new Set<ModelKey>(['fred', 'grimmy', 'mace', 'barrel', 'boulder', 'crusher']);
const ARCHITECTURAL_POLISH_KEYS = new Set<ModelKey>(['gothic_arch', 'spire_tower', 'portal', 'torch', 'low_beam']);

export interface LoadedAsset {
  scene: THREE.Group;
  animations: THREE.AnimationClip[];
  fromGlb: boolean;
}

function disposeLoadedAssets(assets: Iterable<LoadedAsset>, detailTextures: Iterable<THREE.Texture> = []): void {
  const geometries = new Set<THREE.BufferGeometry>();
  const materials = new Set<THREE.Material>();
  const textures = new Set<THREE.Texture>();
  const releaseTexture = (texture: THREE.Texture | null) => {
    if (!texture || textures.has(texture)) return;
    textures.add(texture);
    texture.dispose();
  };
  for (const asset of assets) {
    asset.scene.traverse((object) => {
      const mesh = object as THREE.Mesh;
      if (!mesh.isMesh) return;
      if (mesh.geometry && !geometries.has(mesh.geometry)) {
        geometries.add(mesh.geometry);
        mesh.geometry.dispose();
      }
      const meshMaterials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      for (const material of meshMaterials) {
        if (!material || materials.has(material)) continue;
        materials.add(material);
        if (material instanceof THREE.MeshStandardMaterial) {
          for (const texture of [material.map, material.normalMap, material.roughnessMap, material.metalnessMap,
            material.emissiveMap, material.aoMap, material.bumpMap, material.alphaMap]) releaseTexture(texture);
        }
        material.dispose();
      }
    });
  }
  for (const texture of detailTextures) releaseTexture(texture);
}

export class ModelLibrary {
  private loader = new GLTFLoader();
  private cache = new Map<ModelKey, LoadedAsset>();
  private fallbackCache = new Map<ModelKey, LoadedAsset>();
  private loadingPromises = new Map<ModelKey, Promise<void>>();
  private microRoughnessTex: THREE.CanvasTexture | null = null;
  private forgedIronBumpTex: THREE.CanvasTexture | null = null;
  private readonly ownedDetailTexs: THREE.Texture[] = [];
  private readonly stoneTextureSources = new Map<THREE.Source, THREE.Source>();
  private readonly stoneTextureMaps = new Map<THREE.Texture, THREE.Texture>();
  private disposed = false;

  private ensureDetailTextures(): void {
    if (typeof document === 'undefined') return;
    if (!this.microRoughnessTex) {
      this.microRoughnessTex = createGlbMicroRoughnessTexture();
      this.ownedDetailTexs.push(this.microRoughnessTex);
    }
    if (!this.forgedIronBumpTex) {
      this.forgedIronBumpTex = createGlbForgedIronBumpTexture();
      this.ownedDetailTexs.push(this.forgedIronBumpTex);
    }
  }

  private tuneMaterialTextures(mat: THREE.Material): void {
    if (!(mat instanceof THREE.MeshStandardMaterial)) return;
    const srgbMaps = [mat.map, mat.emissiveMap];
    for (const tex of srgbMaps) {
      if (tex) {
        if (!tex.colorSpace || tex.colorSpace === THREE.NoColorSpace) {
          tex.colorSpace = THREE.SRGBColorSpace;
        }
        tex.anisotropy = Math.max(tex.anisotropy || 1, 8);
        tex.minFilter = THREE.LinearMipmapLinearFilter;
        tex.magFilter = THREE.LinearFilter;
      }
    }
    const linearMaps = [
      mat.normalMap,
      mat.roughnessMap,
      mat.metalnessMap,
      mat.aoMap,
      mat.bumpMap,
      mat.alphaMap,
    ];
    for (const tex of linearMaps) {
      if (tex) {
        tex.colorSpace = THREE.NoColorSpace;
        tex.anisotropy = Math.max(tex.anisotropy || 1, 8);
        tex.minFilter = THREE.LinearMipmapLinearFilter;
        tex.magFilter = THREE.LinearFilter;
      }
    }
  }

  private neutralizeStoneTexture(texture: THREE.Texture | null): THREE.Texture | null {
    if (!texture || typeof document === 'undefined') return texture;
    const cached = this.stoneTextureMaps.get(texture);
    if (cached) return cached;

    let source = this.stoneTextureSources.get(texture.source);
    if (!source) {
      const image = texture.image as { width?: number; height?: number } | undefined;
      if (!image?.width || !image.height) return texture;
      const canvas = document.createElement('canvas');
      canvas.width = image.width;
      canvas.height = image.height;
      const context = canvas.getContext('2d', { willReadFrequently: true });
      if (!context) return texture;
      try {
        context.drawImage(image as CanvasImageSource, 0, 0);
        const pixels = context.getImageData(0, 0, canvas.width, canvas.height);
        for (let i = 0; i < pixels.data.length; i += 4) {
          // The GLBs bake a purple cast into their stone albedo; retain its joints and grain as warm-grey value detail.
          const luminance = pixels.data[i] * 0.2126 + pixels.data[i + 1] * 0.7152 + pixels.data[i + 2] * 0.0722;
          const stone = Math.min(235, luminance * 1.55 + 30);
          pixels.data[i] = Math.round(stone * 1.025);
          pixels.data[i + 1] = Math.round(stone);
          pixels.data[i + 2] = Math.round(stone * 0.965);
        }
        context.putImageData(pixels, 0, 0);
      } catch {
        // Keep a valid original map if the host cannot expose image pixels.
        return texture;
      }
      source = new THREE.Source(canvas);
      this.stoneTextureSources.set(texture.source, source);
    }

    // Clone sampling/UV state rather than mutating a map that another material may share.
    const replacement = texture.clone();
    replacement.source = source;
    replacement.needsUpdate = true;
    this.stoneTextureMaps.set(texture, replacement);
    this.stoneTextureMaps.set(replacement, replacement);
    this.ownedDetailTexs.push(texture, replacement);
    return replacement;
  }

  private polishArchitecturalMaterial(key: ModelKey, mat: THREE.Material): void {
    if (!ARCHITECTURAL_POLISH_KEYS.has(key) || !(mat instanceof THREE.MeshStandardMaterial)) return;
    this.ensureDetailTextures();
    const name = mat.name || '';

    if (key === 'gothic_arch') {
      if (name.includes('Arch_Stone')) {
        mat.map = this.neutralizeStoneTexture(mat.map);
        mat.color.setHex(0xd0cbc0);
        mat.roughness = 0.85;
        mat.metalness = 0;
        mat.envMapIntensity = 0.62;
        if (mat.normalMap) mat.normalScale.set(1.22, 1.22);
        if (!mat.roughnessMap && this.microRoughnessTex) mat.roughnessMap = this.microRoughnessTex;
      } else if (name.includes('Arch_DarkTrim')) {
        mat.map = this.neutralizeStoneTexture(mat.map);
        mat.color.setHex(0x79766d);
        mat.roughness = 0.85;
        mat.metalness = 0;
        mat.envMapIntensity = 0.55;
        if (mat.normalMap) mat.normalScale.set(1.16, 1.16);
      } else if (name.includes('Arch_WindowGlow')) {
        mat.color.setHex(0xffd27a);
        mat.emissive.setHex(0xff9628);
        mat.emissiveIntensity = 1.95;
        mat.roughness = 0.22;
        mat.metalness = 0.0;
      } else if (name.includes('Arch_Iron')) {
        mat.color.setHex(0x45433e);
        mat.metalness = 0.72;
        mat.roughness = 0.66;
        mat.envMapIntensity = 0.80;
        if (mat.normalMap) mat.normalScale.set(1.15, 1.15);
        if (!mat.roughnessMap && this.microRoughnessTex) mat.roughnessMap = this.microRoughnessTex;
      } else if (name.includes('Arch_GoldCrest')) {
        mat.color.setHex(0xb2975b);
        mat.metalness = 0.82;
        mat.roughness = 0.46;
        mat.envMapIntensity = 0.95;
        if (!mat.normalMap && !mat.bumpMap && this.forgedIronBumpTex) {
          mat.bumpMap = this.forgedIronBumpTex;
          mat.bumpScale = 0.018;
        }
      }
    } else if (key === 'spire_tower') {
      if (name.includes('Tower_Stone')) {
        mat.map = this.neutralizeStoneTexture(mat.map);
        mat.color.setHex(0xc4c0b5);
        mat.roughness = 0.85;
        mat.metalness = 0;
        mat.envMapIntensity = 0.60;
        if (mat.normalMap) mat.normalScale.set(1.18, 1.18);
        if (!mat.roughnessMap && this.microRoughnessTex) mat.roughnessMap = this.microRoughnessTex;
      } else if (name.includes('Tower_Trim')) {
        mat.map = this.neutralizeStoneTexture(mat.map);
        mat.color.setHex(0x817d73);
        mat.roughness = 0.85;
        mat.metalness = 0;
        mat.envMapIntensity = 0.55;
        if (mat.normalMap) mat.normalScale.set(1.14, 1.14);
      } else if (name.includes('Tower_Roof')) {
        mat.color.setHex(0x474b4b);
        mat.roughness = 0.85;
        mat.metalness = 0;
        mat.envMapIntensity = 0.50;
        if (mat.normalMap) mat.normalScale.set(1.08, 1.08);
      } else if (name.includes('Tower_WindowGlow')) {
        mat.color.setHex(0xffd478);
        mat.emissive.setHex(0xff9c2e);
        mat.emissiveIntensity = 2.05;
        mat.roughness = 0.20;
      } else if (name.includes('Tower_GoldFinial')) {
        mat.color.setHex(0xb89d60);
        mat.metalness = 0.82;
        mat.roughness = 0.46;
        mat.envMapIntensity = 0.95;
        if (!mat.normalMap && !mat.bumpMap && this.forgedIronBumpTex) {
          mat.bumpMap = this.forgedIronBumpTex;
          mat.bumpScale = 0.018;
        }
      }
    } else if (key === 'portal') {
      if (name.includes('Portal_Stone')) {
        mat.map = this.neutralizeStoneTexture(mat.map);
        mat.color.setHex(0xd2cec3);
        mat.roughness = 0.85;
        mat.metalness = 0;
        mat.envMapIntensity = 0.62;
        if (mat.normalMap) mat.normalScale.set(1.18, 1.18);
        if (!mat.roughnessMap && this.microRoughnessTex) mat.roughnessMap = this.microRoughnessTex;
      } else if (name.includes('Portal_Iron')) {
        mat.color.setHex(0x43413b);
        mat.metalness = 0.72;
        mat.roughness = 0.66;
        mat.envMapIntensity = 0.80;
        if (!mat.normalMap && !mat.bumpMap && this.forgedIronBumpTex) {
          mat.bumpMap = this.forgedIronBumpTex;
          mat.bumpScale = 0.025;
        }
        if (!mat.roughnessMap && this.microRoughnessTex) mat.roughnessMap = this.microRoughnessTex;
      } else if (name.includes('Portal_Gold')) {
        mat.color.setHex(0xb99b56);
        mat.metalness = 0.82;
        mat.roughness = 0.44;
        mat.envMapIntensity = 0.95;
        if (mat.normalMap) mat.normalScale.set(0.88, 0.88);
      } else if (name.includes('Portal_ArcaneCyan')) {
        mat.color.setHex(0x6af7ff);
        mat.emissive.setHex(0x20e0ff);
        mat.emissiveIntensity = 2.60;
        mat.roughness = 0.14;
        mat.metalness = 0.08;
      } else if (name.includes('Portal_BrazierFire')) {
        mat.color.setHex(0xffc94c);
        mat.emissive.setHex(0xff7414);
        mat.emissiveIntensity = 2.85;
        mat.roughness = 0.16;
      }
    } else if (key === 'torch') {
      if (name.includes('Torch_Iron')) {
        mat.color.setHex(0x45433e);
        mat.metalness = 0.72;
        mat.roughness = 0.66;
        mat.envMapIntensity = 0.80;
        if (mat.normalMap) mat.normalScale.set(1.15, 1.15);
      } else if (name.includes('Torch_Shaft')) {
        mat.color.setHex(0xc8a482);
        mat.metalness = 0.0;
        mat.roughness = 0.82;
        mat.envMapIntensity = 0.68;
        if (mat.normalMap) mat.normalScale.set(1.22, 1.22);
        if (!mat.roughnessMap && this.microRoughnessTex) mat.roughnessMap = this.microRoughnessTex;
      } else if (name.includes('Torch_Brass')) {
        mat.color.setHex(0xac8b4b);
        mat.metalness = 0.80;
        mat.roughness = 0.48;
        mat.envMapIntensity = 0.90;
        if (!mat.normalMap && !mat.bumpMap && this.forgedIronBumpTex) {
          mat.bumpMap = this.forgedIronBumpTex;
          mat.bumpScale = 0.016;
        }
      } else if (name.includes('Torch_FlameCore')) {
        mat.color.setHex(0xfff3a8);
        mat.emissive.setHex(0xffda58);
        mat.emissiveIntensity = 3.20;
        mat.roughness = 0.14;
      } else if (name.includes('Torch_FlameOuter')) {
        mat.color.setHex(0xff8414);
        mat.emissive.setHex(0xff5206);
        mat.emissiveIntensity = 2.35;
        mat.roughness = 0.20;
      }
    } else if (key === 'low_beam') {
      if (name.includes('Trap_DarkOak')) {
        mat.color.setHex(0x9a6b46);
        mat.metalness = 0.0;
        mat.roughness = 0.80;
        mat.envMapIntensity = 0.68;
        if (mat.normalMap) mat.normalScale.set(1.25, 1.25);
        if (!mat.roughnessMap && this.microRoughnessTex) mat.roughnessMap = this.microRoughnessTex;
      } else if (name.includes('Trap_GothicStone')) {
        mat.map = this.neutralizeStoneTexture(mat.map);
        mat.color.setHex(0xbcb7aa);
        mat.metalness = 0;
        mat.roughness = 0.85;
        mat.envMapIntensity = 0.60;
        if (mat.normalMap) mat.normalScale.set(1.18, 1.18);
      } else if (name.includes('Trap_ForgedIron')) {
        mat.color.setHex(0x414858);
        mat.metalness = 0.86;
        mat.roughness = 0.34;
        mat.envMapIntensity = 1.35;
        if (mat.normalMap) mat.normalScale.set(1.15, 1.15);
      } else if (name.includes('Trap_DarkIron')) {
        mat.color.setHex(0x272c3a);
        mat.metalness = 0.82;
        mat.roughness = 0.40;
        mat.envMapIntensity = 1.25;
        if (mat.normalMap) mat.normalScale.set(1.15, 1.15);
      } else if (name.includes('Trap_Brass')) {
        mat.color.setHex(0xe8b845);
        mat.metalness = 0.90;
        mat.roughness = 0.22;
        mat.envMapIntensity = 1.50;
        if (!mat.normalMap && !mat.bumpMap && this.forgedIronBumpTex) {
          mat.bumpMap = this.forgedIronBumpTex;
          mat.bumpScale = 0.016;
        }
      } else if (name.includes('Trap_HonedSteel')) {
        mat.color.setHex(0xdbe5f2);
        mat.metalness = 0.92;
        mat.roughness = 0.18;
        mat.envMapIntensity = 1.45;
        if (mat.normalMap) mat.normalScale.set(0.95, 0.95);
      } else if (name.includes('Trap_HazardYellow')) {
        mat.color.setHex(0xffcf24);
        mat.emissive.setHex(0xff9f08);
        mat.emissiveIntensity = 0.72;
        mat.metalness = 0.08;
        mat.roughness = 0.30;
      } else if (name.includes('Trap_HazardBlack')) {
        mat.color.setHex(0x16141e);
        mat.metalness = 0.16;
        mat.roughness = 0.58;
      }
    }

    mat.needsUpdate = true;
  }

  private loadOne(key: ModelKey): Promise<void> {
    if (this.disposed) return Promise.resolve();
    const existing = this.loadingPromises.get(key);
    if (existing) return existing;
    const url = MODEL_PATHS[key];
    const p = (async () => {
      try {
        const gltf = await this.loadGltf(url);
        if (this.disposed) {
          // Background loading can finish after a window or game has been closed.
          disposeLoadedAssets([{ scene: gltf.scene, animations: gltf.animations, fromGlb: true }]);
          return;
        }
        const casts = HERO_SHADOW_CASTERS.has(key);
        gltf.scene.traverse((obj) => {
          if ((obj as THREE.Mesh).isMesh) {
            const m = obj as THREE.Mesh;
            m.castShadow = casts;
            m.receiveShadow = true;
            if (Array.isArray(m.material)) {
              for (const sub of m.material) {
                this.polishArchitecturalMaterial(key, sub);
                this.tuneMaterialTextures(sub);
              }
            } else if (m.material) {
              this.polishArchitecturalMaterial(key, m.material);
              this.tuneMaterialTextures(m.material);
            }
          }
        });
        this.cache.set(key, {
          scene: gltf.scene,
          animations: gltf.animations ?? [],
          fromGlb: true,
        });
      } catch (err) {
        if (this.disposed) return;
        console.warn(`[ModelLibrary] Failed to load ${url}, using procedural fallback.`, err);
        this.cache.set(key, {
          scene: this.buildFallback(key),
          animations: [],
          fromGlb: false,
        });
      }
    })();
    this.loadingPromises.set(key, p);
    return p;
  }

  /** Resolve as soon as the menu can be rendered, independently of track readiness. */
  async preloadMenu(): Promise<void> {
    await Promise.all(MENU_PRIORITY_KEYS.map((k) => this.loadOne(k)));
  }

  async preloadTrack(): Promise<void> {
    const remaining = (Object.keys(MODEL_PATHS) as ModelKey[]).filter((k) => !MENU_PRIORITY_KEYS.includes(k));
    await Promise.all(remaining.map((k) => this.loadOne(k)));
  }

  async preloadAll(): Promise<void> {
    await this.preloadMenu();
    await this.preloadTrack();
  }

  getLoadedGlbKeys(): ModelKey[] {
    const out: ModelKey[] = [];
    for (const [k, v] of this.cache.entries()) {
      if (v.fromGlb) out.push(k);
    }
    return out;
  }

  instantiate(key: ModelKey, rigged = false): { scene: THREE.Object3D; animations: THREE.AnimationClip[] } {
    let asset = this.cache.get(key);
    if (!asset) {
      asset = this.fallbackCache.get(key);
      if (!asset) {
        asset = {
          scene: this.buildFallback(key),
          animations: [],
          fromGlb: false,
        };
        this.fallbackCache.set(key, asset);
      }
    }
    const cloned = rigged ? SkeletonUtils.clone(asset.scene) : asset.scene.clone(true);
    return {
      scene: cloned,
      animations: asset.animations,
    };
  }

  dispose(): void {
    this.disposed = true;
    disposeLoadedAssets([...this.cache.values(), ...this.fallbackCache.values()], this.ownedDetailTexs);
    this.ownedDetailTexs.length = 0;
    this.microRoughnessTex = null;
    this.forgedIronBumpTex = null;
    for (const source of this.stoneTextureSources.values()) {
      const canvas = source.data as HTMLCanvasElement;
      canvas.width = 0;
      canvas.height = 0;
    }
    this.stoneTextureSources.clear();
    this.stoneTextureMaps.clear();

    this.cache.clear();
    this.fallbackCache.clear();
    this.loadingPromises.clear();
  }

  private loadGltf(url: string): Promise<GLTF> {
    return new Promise((resolve, reject) => {
      this.loader.load(url, resolve, undefined, reject);
    });
  }

  private buildFallback(key: ModelKey): THREE.Group {
    const g = new THREE.Group();
    if (key === 'fred') {
      const body = new THREE.Mesh(
        new THREE.CapsuleGeometry(0.24, 0.62, 6, 12),
        new THREE.MeshStandardMaterial({ color: 0xf4f6f9 })
      );
      body.position.y = 0.65;
      body.name = 'Fred_Torso';
      const head = new THREE.Mesh(
        new THREE.SphereGeometry(0.26, 16, 12),
        new THREE.MeshStandardMaterial({ color: 0xffc699 })
      );
      head.position.y = 1.28;
      head.name = 'Fred_Head';
      g.add(body, head);
    } else if (key === 'grimmy') {
      const cloak = new THREE.Mesh(
        new THREE.ConeGeometry(0.42, 1.4, 12),
        new THREE.MeshStandardMaterial({ color: 0x2d1042 })
      );
      cloak.position.y = 0.85;
      g.add(cloak);
    } else if (key === 'skully') {
      const coin = new THREE.Mesh(
        new THREE.CylinderGeometry(0.32, 0.32, 0.09, 16),
        new THREE.MeshStandardMaterial({ color: 0xffc933, metalness: 0.85, roughness: 0.25 })
      );
      coin.rotation.x = Math.PI * 0.5;
      g.add(coin);
    } else if (key === 'sawblade') {
      const disc = new THREE.Mesh(
        new THREE.CylinderGeometry(0.85, 0.85, 0.07, 18),
        new THREE.MeshStandardMaterial({ color: 0xcfd6e0, metalness: 0.8, roughness: 0.25 })
      );
      disc.rotation.x = Math.PI * 0.5;
      g.add(disc);
    } else if (key === 'mace') {
      const ball = new THREE.Mesh(
        new THREE.SphereGeometry(0.55, 14, 10),
        new THREE.MeshStandardMaterial({ color: 0x30333b, metalness: 0.8, roughness: 0.35 })
      );
      ball.position.y = -3.0;
      g.add(ball);
    } else if (key === 'beartrap') {
      const jawMat = new THREE.MeshStandardMaterial({ color: 0x3b3e47, metalness: 0.75, roughness: 0.4 });
      const base = new THREE.Mesh(
        new THREE.CylinderGeometry(0.45, 0.5, 0.14, 12),
        jawMat
      );
      base.position.y = 0.07;
      const jawFront = new THREE.Mesh(new THREE.TorusGeometry(0.36, 0.05, 6, 12, Math.PI), jawMat);
      jawFront.name = 'JawFront';
      jawFront.position.set(0, 0.14, 0.08);
      const jawBack = new THREE.Mesh(new THREE.TorusGeometry(0.36, 0.05, 6, 12, Math.PI), jawMat);
      jawBack.name = 'JawBack';
      jawBack.position.set(0, 0.14, -0.08);
      jawBack.rotation.y = Math.PI;
      g.add(base, jawFront, jawBack);
    } else if (key === 'barrel') {
      const cyl = new THREE.Mesh(
        new THREE.CylinderGeometry(0.64, 0.64, 1.34, 14),
        new THREE.MeshStandardMaterial({ color: 0xd62424, roughness: 0.45 })
      );
      cyl.position.y = 0.67;
      g.add(cyl);
    } else if (key === 'torch') {
      const pole = new THREE.Mesh(
        new THREE.CylinderGeometry(0.08, 0.06, 0.7, 8),
        new THREE.MeshStandardMaterial({ color: 0x3b3e47, metalness: 0.75, roughness: 0.45 })
      );
      pole.position.y = 0.35;
      const fire = new THREE.Mesh(
        new THREE.SphereGeometry(0.22, 8, 8),
        new THREE.MeshStandardMaterial({ color: 0xff9f2e, emissive: 0xff5a12, emissiveIntensity: 2.6 })
      );
      fire.position.y = 0.85;
      g.add(pole, fire);
    } else if (key === 'portal' || key === 'gothic_arch') {
      const bar = new THREE.Mesh(
        new THREE.BoxGeometry(11.6, 1.0, 1.2),
        new THREE.MeshStandardMaterial({
          color: key === 'portal' ? 0xf6c642 : 0x5b5276,
          metalness: key === 'portal' ? 0.90 : 0.16,
          roughness: key === 'portal' ? 0.22 : 0.50,
        })
      );
      bar.position.y = 7.6;
      g.add(bar);
      if (key === 'portal') {
        const ring = new THREE.Mesh(
          new THREE.TorusGeometry(3.4, 0.16, 8, 24),
          new THREE.MeshStandardMaterial({ color: 0x6af7ff, emissive: 0x20e0ff, emissiveIntensity: 2.2, roughness: 0.16 })
        );
        ring.name = 'Portal_VortexRing';
        ring.position.y = 4.15;
        g.add(ring);
      }
    } else if (key === 'spire_tower') {
      const spire = new THREE.Mesh(
        new THREE.ConeGeometry(2.8, 12, 8),
        new THREE.MeshStandardMaterial({ color: 0x524285, roughness: 0.48, metalness: 0.18 })
      );
      spire.position.y = 6;
      g.add(spire);
    } else if (key === 'spikes') {
      const bed = new THREE.Mesh(
        new THREE.BoxGeometry(2.2, 0.9, 1.9),
        new THREE.MeshStandardMaterial({ color: 0xcfd6e2, metalness: 0.78, roughness: 0.25 })
      );
      bed.name = 'Spikes_Bed';
      bed.position.y = 0.45;
      g.add(bed);
    } else if (key === 'crusher') {
      g.add(
        new THREE.Mesh(
          new THREE.BoxGeometry(2.8, 1.45, 2.3),
          new THREE.MeshStandardMaterial({ color: 0x3b3d4a, roughness: 0.55 })
        )
      );
    } else if (key === 'low_beam') {
      g.add(
        new THREE.Mesh(
          new THREE.BoxGeometry(11.4, 0.72, 0.68),
          new THREE.MeshStandardMaterial({ color: 0x4b3c56, roughness: 0.58, metalness: 0.12 })
        )
      );
    } else if (key === 'flame_vent') {
      const vent = new THREE.Mesh(
        new THREE.CylinderGeometry(0.7, 0.84, 0.3, 8),
        new THREE.MeshStandardMaterial({ color: 0x32343e, roughness: 0.48 })
      );
      vent.position.y = 0.15;
      g.add(vent);
    } else if (key === 'boulder') {
      g.add(
        new THREE.Mesh(
          new THREE.DodecahedronGeometry(1.1, 1),
          new THREE.MeshStandardMaterial({ color: 0x5c4654, roughness: 0.85 })
        )
      );
    } else if (key === 'stalactite') {
      const cone = new THREE.Mesh(
        new THREE.ConeGeometry(0.62, 2.35, 7),
        new THREE.MeshStandardMaterial({ color: 0x5c4654, roughness: 0.85 })
      );
      cone.rotation.x = Math.PI;
      g.add(cone);
    } else if (key === 'crossbow') {
      const turret = new THREE.Mesh(
        new THREE.BoxGeometry(0.75, 0.5, 0.72),
        new THREE.MeshStandardMaterial({ color: 0x383a44, roughness: 0.5 })
      );
      const bolt = new THREE.Mesh(
        new THREE.CylinderGeometry(0.06, 0.06, 1.8, 8),
        new THREE.MeshStandardMaterial({ color: 0xffd054, emissive: 0xff8a1f })
      );
      bolt.name = 'Crossbow_Bolt';
      bolt.rotation.z = Math.PI * 0.5;
      bolt.position.y = 0.45;
      g.add(turret, bolt);
    } else if (key === 'crate') {
      const box = new THREE.Mesh(
        new THREE.BoxGeometry(1.34, 0.9, 1.34),
        new THREE.MeshStandardMaterial({ color: 0x8f5d32, roughness: 0.72 })
      );
      box.position.y = 0.45;
      g.add(box);
    } else {
      const wing = new THREE.Mesh(
        new THREE.BoxGeometry(2.4, 0.06, 0.7),
        new THREE.MeshStandardMaterial({ color: 0xc92228 })
      );
      g.add(wing);
    }
    return g;
  }
}
