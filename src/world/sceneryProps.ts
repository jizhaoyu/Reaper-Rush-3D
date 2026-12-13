import * as THREE from 'three';
import type { TrackSegmentSpec, WorldId } from '../core/types';
import { getSceneryForWorld, type SceneryId } from './sceneryCatalog';
import { sceneryTint, useSceneryGlow } from './sceneryKit';

type Shape = 'box' | 'cylinder' | 'sphere' | 'ring' | 'cone' | 'pyramid' | 'urn' | 'bowl' | 'leaf';
type PropKind =
  | 'armor' | 'barrels' | 'flag' | 'candelabra' | 'coffin' | 'fence' | 'ghost-lamp'
  | 'fountain' | 'bench' | 'planter' | 'toolbox' | 'pickaxe-rack' | 'mine-brace' | 'mine-lamp'
  | 'fallen-log' | 'fern' | 'spore-lamp' | 'crates' | 'rope-reel' | 'anchor' | 'crane'
  | 'tent' | 'pine' | 'signpost' | 'stele' | 'urn' | 'buried-statue'
  | 'armillary' | 'altar' | 'scrolls' | 'crystal-plinth' | 'telescope'
  | 'clock' | 'ore-cart' | 'windmill' | 'sundial';
type Paint = (shape: Shape, color: number, x: number, y: number, z: number,
  sx: number, sy: number, sz: number, rx?: number, ry?: number, rz?: number, glow?: number) => void;

interface Part { shape: Shape; color: number; glow: number; matrix: THREE.Matrix4; support?: boolean }
interface PropBatch {
  geometry: THREE.BufferGeometry;
  material: THREE.MeshStandardMaterial;
  parts: Part[];
  kinds: Set<PropKind>;
  support: boolean;
}

const WOOD = 0x77402b;
const WOOD_LIGHT = 0xb57a46;
const IRON = 0x485065;
const STONE = 0xb7b3a2;
const GOLD = 0xd0b16e;
const GREEN = 0x507d56;
const PAPER = 0xe3d3aa;

const ORIGINAL_PROPS: Record<WorldId, readonly PropKind[]> = {
  manor: ['armor', 'barrels', 'clock', 'candelabra', 'flag'],
  caves: ['ore-cart', 'pickaxe-rack', 'mine-brace', 'mine-lamp', 'toolbox'],
  stakes: ['crates', 'windmill', 'telescope', 'flag', 'rope-reel'],
  trials: ['stele', 'sundial', 'armillary', 'crystal-plinth', 'altar'],
};
const SCENERY_PROPS: Record<Exclude<SceneryId, 'original'>, readonly PropKind[]> = {
  graveyard: ['coffin', 'fence', 'ghost-lamp', 'buried-statue', 'clock'],
  'rose-garden': ['fountain', 'bench', 'planter', 'buried-statue', 'sundial'],
  'frozen-mine': ['toolbox', 'pickaxe-rack', 'mine-brace', 'mine-lamp', 'ore-cart'],
  'mushroom-grotto': ['fallen-log', 'fern', 'spore-lamp', 'crystal-plinth', 'ore-cart'],
  'sunset-harbor': ['crates', 'rope-reel', 'anchor', 'crane', 'windmill'],
  'aurora-peaks': ['tent', 'pine', 'signpost', 'mine-lamp', 'windmill'],
  'sand-ruins': ['stele', 'urn', 'buried-statue', 'altar', 'sundial'],
  'astral-temple': ['armillary', 'altar', 'scrolls', 'crystal-plinth', 'sundial'],
};

/** Deterministic side props share GPU resources across all streamed course segments. */
export class SceneryPropKit {
  private readonly geometries = new Map<Shape, THREE.BufferGeometry>();
  private readonly materials = new Map<string, THREE.MeshStandardMaterial>();
  private readonly local = new THREE.Object3D();
  private readonly parent = new THREE.Object3D();
  private readonly tint = new THREE.Color();

  addToSegment(group: THREE.Group, spec: TrackSegmentSpec, id: SceneryId): void {
    const scenery = getSceneryForWorld(spec.world, id);
    const choices = scenery ? SCENERY_PROPS[scenery.id] : ORIGINAL_PROPS[spec.world];
    const batches = new Map<string, PropBatch>();
    // Stagger both objects and their depths; repeated streaming never produces identical prop rows.
    for (const side of [-1, 1]) {
      for (let slot = 0; slot < 2; slot++) {
        const choice = (spec.index * 3 + slot * 2 + (side > 0 ? 1 : 0)) % choices.length;
        const kind = choices[choice];
        // Keep the foreground clear of the trees, tracks and columns starting at |x| = 14.
        const phase = spec.index * 2.71 + side * 1.3 + slot * 3.7;
        const x = side * (10.45 + 0.53 * Math.cos(phase * 1.7));
        const z = spec.zStart - spec.length * ((slot ? 0.75 : 0.25) + 0.092 * Math.sin(phase));
        this.parent.position.set(x, 0, z);
        this.parent.rotation.set(0, -side * 0.48 + 0.23 * Math.cos(phase), 0);
        this.parent.scale.setScalar(1 + 0.1 * Math.sin(phase * 1.3));
        this.parent.updateMatrix();
        const parts: Part[] = [];
        const bounds = new THREE.Box3();
        const paint: Paint = (shape, color, px, py, pz, sx, sy, sz, rx = 0, ry = 0, rz = 0, glow = 0) => {
          this.local.position.set(px, py, pz);
          this.local.scale.set(sx, sy, sz);
          this.local.rotation.set(rx, ry, rz);
          this.local.updateMatrix();
          const matrix = this.parent.matrix.clone().multiply(this.local.matrix);
          const geometry = this.getGeometry(shape);
          bounds.union(geometry.boundingBox!.clone().applyMatrix4(matrix));
          parts.push({ shape, color, glow, matrix });
        };
        this.buildProp(kind, paint, spec.index);
        // Translate the entire assembly, keeping its pieces joined when a wide crane/fence approaches a wall.
        const correction = side < 0 ? Math.min(0, -8.12 - bounds.max.x) : Math.max(0, 8.12 - bounds.min.x);
        for (const part of parts) part.matrix.elements[12] += correction;
        if (!scenery) {
          bounds.translate(new THREE.Vector3(correction, 0, 0));
          this.addSupport(parts, bounds, spec.world, side);
        }
        for (const part of parts) {
          // Platform trim is painted on the stone. Reserve metallic surfaces for actual props.
          const metallic = !part.support && (part.color === IRON || part.color === GOLD);
          const finish = part.glow ? 'lit' : metallic ? 'metal' : 'matte';
          const key = `${part.shape}:${finish}:${part.support ? 1 : 0}`;
          let batch = batches.get(key);
          if (!batch) {
            batch = { geometry: this.getGeometry(part.shape), material: this.getMaterial(finish), parts: [], kinds: new Set(), support: !!part.support };
            batches.set(key, batch);
          }
          batch.parts.push(part);
          batch.kinds.add(kind);
        }
      }
    }
    for (const batch of batches.values()) {
      const mesh = new THREE.InstancedMesh(batch.geometry, batch.material, batch.parts.length);
      mesh.name = `scenery-prop:${[...batch.kinds].join('+')}`;
      mesh.userData.sceneryProp = true;
      if (batch.support) mesh.userData.sceneryPropSupport = true;
      mesh.userData.propKinds = [...batch.kinds];
      batch.parts.forEach((part, index) => {
        mesh.setMatrixAt(index, part.matrix);
        mesh.setColorAt(index, sceneryTint(this.tint, part.color, part.glow));
      });
      mesh.instanceMatrix.needsUpdate = true;
      mesh.receiveShadow = true;
      mesh.computeBoundingSphere();
      group.add(mesh);
    }
  }

  private addSupport(parts: Part[], bounds: THREE.Box3, world: WorldId, side: number): void {
    const palette = {
      manor: [0xa7a594, 0xc1bca9, 0x8a897e],
      caves: [0x596674, 0x758493, 0x3f4d59],
      stakes: [WOOD, IRON, 0x5e4839],
      trials: [0xa9a08e, GOLD, 0x797969],
    }[world];
    // Original scenery leaves a void beside the course; bridge only as far inward as the safe wall clearance.
    const minX = side > 0 ? 8.12 : bounds.min.x - 0.32;
    const maxX = side < 0 ? -8.12 : bounds.max.x + 0.32;
    const width = maxX - minX;
    const depth = bounds.max.z - bounds.min.z + 0.64;
    const x = (minX + maxX) / 2;
    const z = (bounds.min.z + bounds.max.z) / 2;
    const add = (shape: Shape, color: number, px: number, py: number, sx: number, sy: number, sz: number) => {
      this.local.position.set(px, py, z);
      this.local.rotation.set(0, 0, 0);
      this.local.scale.set(sx, sy, sz);
      this.local.updateMatrix();
      parts.push({ shape, color, glow: 0, matrix: this.local.matrix.clone(), support: true });
    };
    // The upper face exactly meets the props' y=0 ground plane; a recessed course adds a readable rim.
    add('box', palette[0], x, -0.24, width, 0.48, depth);
    add('box', palette[1], x, -0.55, width - 0.12, 0.14, depth - 0.12);
    for (const px of [minX + 0.5, maxX - 0.5]) {
      add(world === 'stakes' ? 'box' : 'cylinder', palette[2], px, -2.96, 0.32, 4.8, 0.32);
      add('box', palette[1], px, -0.72, 0.8, 0.32, Math.min(depth - 0.12, 0.8));
    }
  }

  private getGeometry(shape: Shape): THREE.BufferGeometry {
    const cached = this.geometries.get(shape);
    if (cached) return cached;
    let geometry: THREE.BufferGeometry;
    switch (shape) {
      case 'box': geometry = new THREE.BoxGeometry(1, 1, 1); break;
      case 'cylinder': geometry = new THREE.CylinderGeometry(1, 1, 1, 10); break;
      case 'sphere': geometry = new THREE.SphereGeometry(1, 10, 7); break;
      case 'ring': geometry = new THREE.TorusGeometry(1, 0.09, 6, 18); break;
      case 'cone': geometry = new THREE.ConeGeometry(1, 1, 8); break;
      case 'pyramid': geometry = new THREE.ConeGeometry(1, 1, 4); break;
      case 'urn': geometry = new THREE.LatheGeometry([
        new THREE.Vector2(0.24, 0), new THREE.Vector2(0.39, 0.08), new THREE.Vector2(0.58, 0.45),
        new THREE.Vector2(0.65, 0.8), new THREE.Vector2(0.55, 1.05), new THREE.Vector2(0.25, 1.3),
        new THREE.Vector2(0.24, 1.55), new THREE.Vector2(0.34, 1.61),
      ], 12); break;
      case 'bowl': geometry = new THREE.LatheGeometry([
        new THREE.Vector2(0.23, 0), new THREE.Vector2(0.43, 0.12), new THREE.Vector2(0.85, 0.35),
        new THREE.Vector2(1, 0.6), new THREE.Vector2(0.9, 0.63), new THREE.Vector2(0.72, 0.35),
        new THREE.Vector2(0.3, 0.17),
      ], 14); break;
      case 'leaf': {
        geometry = new THREE.BufferGeometry();
        geometry.setAttribute('position', new THREE.Float32BufferAttribute([
          0, 0, 0, -0.28, 0.5, 0, 0, 1, 0.04,
          0, 0, 0, 0, 1, 0.04, 0.28, 0.5, 0,
        ], 3));
        geometry.computeVertexNormals();
        break;
      }
    }
    geometry.computeBoundingBox();
    this.geometries.set(shape, geometry);
    return geometry;
  }

  private getMaterial(key: 'matte' | 'metal' | 'lit'): THREE.MeshStandardMaterial {
    const cached = this.materials.get(key);
    if (cached) return cached;
    const material = new THREE.MeshStandardMaterial({
      roughness: key === 'matte' ? 0.82 : 0.42,
      metalness: key === 'metal' ? 0.6 : 0, side: THREE.DoubleSide,
    });
    if (key === 'lit') useSceneryGlow(material);
    this.materials.set(key, material);
    return material;
  }

  private buildProp(kind: PropKind, p: Paint, index: number): void {
    switch (kind) {
      case 'clock': {
        // Brass pendulum behind the arched clock face, with inlaid quarter-hour markers.
        p('box', WOOD, 0, 0.24, 0, 2.3, 0.48, 1.5);
        p('box', 0x49242d, 0, 2.16, 0, 1.68, 3.52, 0.95);
        p('box', 0x251d30, 0, 1.72, 0.48, 1.28, 2.17, 0.06);
        for (const side of [-1, 1]) {
          p('cylinder', WOOD_LIGHT, side * 0.75, 1.65, 0.52, 0.12, 2.4, 0.12);
          p('sphere', GOLD, side * 0.81, 4.31, 0, 0.14, 0.23, 0.14);
        }
        p('box', GOLD, 0, 2.04, 0.56, 0.075, 1.62, 0.08);
        p('cylinder', GOLD, 0, 1.19, 0.57, 0.34, 0.12, 0.34, Math.PI / 2);
        p('box', WOOD_LIGHT, 0, 2.83, 0, 2.06, 0.15, 1.26);
        p('cylinder', WOOD, 0, 3.8, 0, 1.04, 1.07, 1.04, Math.PI / 2);
        p('cylinder', GOLD, 0, 3.8, 0.59, 0.93, 0.16, 0.93, Math.PI / 2);
        p('cylinder', PAPER, 0, 3.8, 0.69, 0.79, 0.07, 0.79, Math.PI / 2);
        for (let i = 0; i < 12; i++) {
          const a = i * Math.PI / 6;
          p('box', 0x502724, Math.sin(a) * 0.65, 3.8 + Math.cos(a) * 0.65, 0.73, 0.06, i % 3 ? 0.1 : 0.21, 0.03, 0, 0, -a);
        }
        p('box', IRON, -0.15, 3.91, 0.76, 0.48, 0.1, 0.04, 0, 0, -0.65);
        p('box', IRON, 0.19, 4.02, 0.76, 0.08, 0.64, 0.04, 0, 0, -0.7);
        p('sphere', GOLD, 0, 3.8, 0.82, 0.1, 0.1, 0.1);
        break;
      }
      case 'ore-cart':
        p('box', IRON, 0, 0.61, 0, 2.75, 0.26, 1.52);
        for (const side of [-1, 1]) {
          for (const end of [-1, 1]) {
            p('cylinder', IRON, end * 0.87, 0.42, side * 0.76, 0.42, 0.15, 0.42, Math.PI / 2);
            p('cylinder', GOLD, end * 0.87, 0.42, side * 0.85, 0.13, 0.07, 0.13, Math.PI / 2);
            p('box', IRON, end * 0.99, 1.15, side * 0.72, 0.13, 1.05, 0.12);
          }
          for (let plank = 0; plank < 3; plank++) {
            p('box', plank % 2 ? WOOD_LIGHT : WOOD, 0, 0.89 + plank * 0.3, side * 0.63, 2.51, 0.28, 0.12);
          }
          p('box', WOOD, side * 1.22, 1.18, 0, 0.12, 0.91, 1.36);
        }
        for (let i = -2; i <= 2; i++) {
          p('pyramid', i % 2 ? 0x76bddd : 0xc5f2fc, i * 0.4, 1.78, i % 2 * 0.23, 0.46, 1.65 - Math.abs(i) * 0.27, 0.5, 0, i, -i * 0.24);
        }
        break;
      case 'windmill':
        p('cylinder', STONE, 0, 0.16, 0, 1.05, 0.32, 1.05);
        p('cylinder', WOOD, 0, 2.12, 0, 0.21, 4.2, 0.21);
        p('cylinder', IRON, 0, 4, 0.22, 0.24, 0.8, 0.24, Math.PI / 2);
        for (let blade = 0; blade < 6; blade++) {
          const a = blade * Math.PI / 3 + index * 0.4;
          p('box', WOOD_LIGHT, Math.sin(a), 4 + Math.cos(a), 0.52, 0.08, 2, 0.09, 0, 0, -a);
          p('box', blade % 2 ? 0xa13a44 : PAPER, Math.sin(a) * 1.35, 4 + Math.cos(a) * 1.35, 0.61,
            0.56, 1.34, 0.08, 0, 0.38, -a);
        }
        p('sphere', GOLD, 0, 4, 0.66, 0.32, 0.32, 0.24);
        break;
      case 'sundial':
        p('cylinder', STONE, 0, 0.16, 0, 1.2, 0.32, 1.2);
        p('cylinder', 0x877879, 0, 1.1, 0, 0.47, 1.75, 0.47);
        for (const y of [0.38, 1.8]) p('cylinder', GOLD, 0, y, 0, 0.6, 0.18, 0.6);
        p('cylinder', STONE, 0, 2, 0, 1.48, 0.23, 1.48);
        p('cylinder', 0x39525f, 0, 2.13, 0, 1.29, 0.04, 1.29);
        for (let i = 0; i < 12; i++) {
          const a = i * Math.PI / 6;
          p('box', GOLD, Math.sin(a) * 1.02, 2.17, Math.cos(a) * 1.02, 0.09, 0.06, 0.38, 0, a);
        }
        p('pyramid', GOLD, -0.21, 2.71, 0, 0.44, 1.38, 0.22, 0, 0, 0.39);
        break;
      case 'armor': {
        p('box', WOOD, 0, 0.12, 0, 1.8, 0.24, 1.4);
        p('cylinder', WOOD, 0, 1.65, 0, 0.12, 3.2, 0.12);
        p('sphere', IRON, 0, 2.35, 0, 0.57, 0.75, 0.3);
        p('sphere', IRON, 0, 3.35, 0, 0.4, 0.49, 0.38);
        p('box', 0x171a28, 0, 3.39, 0.36, 0.6, 0.12, 0.06);
        p('box', GOLD, 0, 3.31, 0.39, 0.075, 0.39, 0.055);
        p('box', 0x771e36, 0, 2.22, -0.27, 1.29, 1.48, 0.11);
        p('cylinder', GOLD, 0, 1.84, 0, 0.47, 0.12, 0.33);
        for (const side of [-1, 1]) {
          p('sphere', IRON, side * 0.65, 2.75, 0, 0.33, 0.25, 0.36);
          p('cylinder', GOLD, side * 0.65, 2.67, 0, 0.34, 0.095, 0.37);
          p('cylinder', IRON, side * 0.72, 2.1, 0, 0.18, 1.2, 0.18, 0, 0, side * 0.2);
          p('sphere', IRON, side * 0.85, 1.5, 0.03, 0.19, 0.22, 0.22);
          p('cylinder', IRON, side * 0.27, 0.96, 0, 0.17, 1.2, 0.17);
          p('sphere', IRON, side * 0.27, 0.4, 0.12, 0.24, 0.21, 0.36);
          p('sphere', IRON, side * 0.27, 1.06, 0.12, 0.21, 0.23, 0.16);
        }
        p('sphere', 0x9d263d, 0, 3.93, -0.2, 0.13, 0.32, 0.56, -0.1);
        p('sphere', 0x771e36, 0, 3.66, -0.58, 0.13, 0.5, 0.18, 0.38);
        p('sphere', GOLD, 0, 2.4, 0.31, 0.16, 0.2, 0.08);
        break;
      }
      case 'barrels':
        for (let i = 0; i < 3; i++) {
          const x = i === 2 ? 0 : (i - 0.5) * 1.2;
          const y = i === 2 ? 1.74 : 0.58;
          p('cylinder', WOOD, x, y, 0, 0.56, 1.15, 0.56);
          for (const height of [-0.37, 0.37]) p('ring', IRON, x, y + height, 0, 0.57, 0.57, 0.57, Math.PI / 2);
          p('cylinder', WOOD_LIGHT, x, y + 0.585, 0, 0.5, 0.04, 0.5);
        }
        break;
      case 'flag':
        p('box', STONE, 0, 0.18, 0, 1.3, 0.36, 1.3);
        p('cylinder', IRON, 0, 3, 0, 0.08, 5.9, 0.08);
        p('sphere', GOLD, 0, 6.05, 0, 0.14, 0.2, 0.14);
        p('box', GOLD, 0.9, 5.25, 0, 2.1, 0.09, 0.09);
        p('box', 0x984956, 1, 4.23, 0.03, 1.85, 1.95, 0.055, 0, 0, -0.08);
        p('box', GOLD, 1, 4.35, 0.07, 0.11, 1.1, 0.025);
        p('box', GOLD, 1, 4.35, 0.07, 0.65, 0.11, 0.025);
        break;
      case 'candelabra':
        p('cylinder', GOLD, 0, 0.12, 0, 0.55, 0.24, 0.55);
        p('cylinder', GOLD, 0, 1.6, 0, 0.09, 3, 0.09);
        p('box', GOLD, 0, 2.7, 0, 1.9, 0.1, 0.1);
        for (const side of [-1, 0, 1]) {
          const h = side === 0 ? 3.5 : 3;
          p('cylinder', GOLD, side * 0.85, (h + 2.7) / 2, 0, 0.06, h - 2.7, 0.06);
          p('cylinder', PAPER, side * 0.85, h + 0.2, 0, 0.12, 0.5, 0.12);
          p('sphere', 0xffcc77, side * 0.85, h + 0.59, 0, 0.11, 0.24, 0.11, 0, 0, 0, 0.85);
        }
        break;
      case 'coffin':
        p('box', 0x514b49, 0, 0.45, 0, 1.4, 0.8, 3.1);
        p('box', 0x7c7162, 0, 0.91, 0, 1.52, 0.16, 3.25);
        p('box', GOLD, 0, 1.01, 0, 0.13, 0.07, 1.7);
        p('box', GOLD, 0, 1.01, -0.4, 0.75, 0.07, 0.13);
        for (const side of [-1, 1]) for (const z of [-0.9, 0.9]) p('ring', IRON, side * 0.76, 0.5, z, 0.2, 0.14, 0.15, 0, Math.PI / 2);
        break;
      case 'fence':
        for (const side of [-1, 1]) {
          p('box', STONE, side * 2, 1.4, 0, 0.48, 2.8, 0.55);
          p('pyramid', STONE, side * 2, 3, 0, 0.43, 0.45, 0.43, 0, Math.PI / 4);
        }
        for (const y of [0.6, 2.2]) p('box', IRON, 0, y, 0, 4, 0.08, 0.08);
        for (let i = -3; i <= 3; i++) {
          p('cylinder', IRON, i * 0.5, 1.35, 0, 0.045, 2.7, 0.045);
          p('cone', IRON, i * 0.5, 2.87, 0, 0.13, 0.35, 0.13);
        }
        break;
      case 'ghost-lamp':
      case 'mine-lamp': {
        const ghost = kind === 'ghost-lamp';
        p('box', STONE, 0, 0.12, 0, 0.85, 0.24, 0.85);
        p('cylinder', IRON, 0, 2.1, 0, 0.08, 4.1, 0.08);
        p('box', IRON, 0.46, 4.1, 0, 1.05, 0.12, 0.12);
        p('pyramid', IRON, 0.88, 3.95, 0, 0.55, 0.55, 0.55, 0, Math.PI / 4);
        p('sphere', ghost ? 0x9df9d1 : 0xffce79, 0.88, 3.45, 0, 0.26, 0.4, 0.26, 0, 0, 0, 0.75);
        for (const dx of [-0.32, 0.32]) p('box', IRON, 0.88 + dx, 3.48, 0, 0.05, 0.8, 0.05);
        p('box', IRON, 0.88, 3.05, 0, 0.75, 0.1, 0.7);
        break;
      }
      case 'fountain':
        p('cylinder', STONE, 0, 0.12, 0, 2, 0.24, 2);
        p('bowl', STONE, 0, 0.22, 0, 1.8, 1.1, 1.8);
        p('cylinder', 0x6aafb3, 0, 0.83, 0, 1.62, 0.03, 1.62, 0, 0, 0, 0.12);
        p('cylinder', STONE, 0, 1.5, 0, 0.2, 2, 0.2);
        p('bowl', STONE, 0, 2.1, 0, 0.85, 0.8, 0.85);
        p('sphere', 0x95e0df, 0, 2.83, 0, 0.15, 0.45, 0.15, 0, 0, 0, 0.4);
        for (let i = 0; i < 8; i++) {
          const a = i * Math.PI / 4;
          p('cylinder', 0x91cdd4, Math.cos(a) * 0.65, 1.62, Math.sin(a) * 0.65, 0.025, 1.25, 0.025, 0, 0, 0, 0.2);
        }
        break;
      case 'bench':
        for (const x of [-1.1, 1.1]) {
          p('box', IRON, x, 0.5, 0, 0.13, 1, 0.95);
          p('box', IRON, x, 1.33, -0.4, 0.12, 1.5, 0.12);
          p('box', IRON, x, 1.3, 0.15, 0.12, 0.12, 0.9);
        }
        for (const z of [-0.27, 0, 0.27]) p('box', WOOD_LIGHT, 0, 1, z, 2.8, 0.14, 0.22);
        for (const y of [1.45, 1.8]) p('box', WOOD_LIGHT, 0, y, -0.42, 2.8, 0.23, 0.12);
        break;
      case 'planter':
        p('cylinder', 0x975f46, 0, 0.12, 0, 0.64, 0.24, 0.64);
        p('bowl', 0xb68a6f, 0, 0.2, 0, 1.2, 1.8, 1.2);
        p('sphere', GREEN, 0, 1.5, 0, 1.3, 0.75, 1.3);
        for (let i = 0; i < 7; i++) {
          const a = i * 2.4;
          p('sphere', i % 2 ? 0xe79ab4 : 0xc8648c, Math.cos(a) * 0.9, 1.8 + (i % 3) * 0.17, Math.sin(a) * 0.9, 0.32, 0.25, 0.32);
        }
        break;
      case 'toolbox':
        p('box', WOOD, 0, 0.47, 0, 2, 0.9, 1.1);
        p('box', WOOD_LIGHT, 0, 0.96, 0, 2.15, 0.15, 1.2);
        for (const side of [-1, 1]) p('box', IRON, side * 0.7, 0.6, 0, 0.12, 1.1, 1.22);
        p('box', IRON, 0, 1.28, 0, 0.7, 0.1, 0.13);
        for (const side of [-1, 1]) p('box', IRON, side * 0.3, 1.13, 0, 0.1, 0.3, 0.13);
        p('box', IRON, 0.58, 1.26, 0.22, 0.14, 0.12, 1.6, 0.1, 0.45);
        break;
      case 'pickaxe-rack':
        for (const side of [-1, 1]) p('box', WOOD, side * 1.2, 1.25, 0, 0.16, 2.5, 0.25);
        p('box', WOOD, 0, 1.8, 0, 2.65, 0.16, 0.25);
        for (const side of [-1, 0, 1]) {
          p('cylinder', WOOD_LIGHT, side * 0.85, 1.3, 0.2, 0.065, 2.3, 0.065, 0, 0, side * 0.12);
          p('box', IRON, side * 1.0, 2.4, 0.2, 1, 0.2, 0.18, 0, 0, side * 0.2);
          p('pyramid', IRON, side * 1.0 + 0.6, 2.35, 0.2, 0.15, 0.45, 0.15, 0, 0, -Math.PI / 2);
        }
        break;
      case 'mine-brace':
        for (const side of [-1, 1]) {
          p('box', WOOD, side * 1.4, 2.8, 0, 0.4, 5.6, 0.5);
          p('box', WOOD_LIGHT, side * 1.1, 4.6, 0, 0.25, 1.75, 0.3, 0, 0, side * 0.55);
        }
        p('box', WOOD, 0, 5.5, 0, 3.8, 0.45, 0.65);
        p('box', IRON, 0, 5.56, 0.35, 0.65, 0.22, 0.07);
        break;
      case 'fallen-log':
        p('cylinder', WOOD, 0, 0.6, 0, 0.58, 3.7, 0.58, 0, 0, Math.PI / 2);
        for (const side of [-1, 1]) {
          p('cylinder', WOOD_LIGHT, side * 1.87, 0.6, 0, 0.5, 0.04, 0.5, 0, 0, Math.PI / 2);
          p('ring', 0x624c36, side * 1.9, 0.6, 0, 0.28, 0.28, 0.28, 0, Math.PI / 2);
        }
        for (let i = 0; i < 4; i++) p('sphere', GREEN, -1.1 + i * 0.7, 1.06, 0, 0.45, 0.18, 0.42);
        p('cylinder', WOOD, 0.5, 1.14, 0, 0.18, 1.3, 0.18, 0, 0, -0.5);
        break;
      case 'fern':
        p('sphere', 0x225c51, 0, 0.18, 0, 0.68, 0.31, 0.68);
        for (let stem = 0; stem < 7; stem++) {
          const a = stem * Math.PI * 2 / 7;
          for (let leaf = 0; leaf < 4; leaf++) {
            const y = 0.3 + leaf * 0.4;
            const r = 0.25 + leaf * 0.25;
            p('leaf', stem % 2 ? 0x62b58f : 0x438b77, Math.cos(a) * r, y, Math.sin(a) * r,
              1.1 - leaf * 0.12, 0.9, 1, 0, -a, -0.53, 0.12);
          }
        }
        break;
      case 'spore-lamp':
        p('cylinder', 0x578d7e, 0, 1.4, 0, 0.22, 2.8, 0.22, 0, 0, -0.12);
        p('bowl', 0x8c79ba, 0.17, 2.8, 0, 1.15, 1.15, 1.15, Math.PI);
        p('sphere', 0x93efc6, 0.17, 2.25, 0, 0.65, 0.34, 0.65, 0, 0, 0, 0.5);
        for (let i = 0; i < 8; i++) {
          const a = i * 2.4;
          p('sphere', 0xc2f7d5, Math.cos(a) * 1.1, 1.3 + (i % 3) * 0.4, Math.sin(a) * 1.1, 0.07, 0.1, 0.07, 0, 0, 0, 0.7);
        }
        break;
      case 'crates':
        for (let i = 0; i < 3; i++) {
          const x = i === 2 ? -0.1 : (i - 0.5) * 1.55;
          const y = i === 2 ? 2.04 : 0.7;
          p('box', WOOD, x, y, 0, 1.4, 1.35, 1.4);
          for (const s of [-1, 1]) {
            p('box', WOOD_LIGHT, x + s * 0.59, y, 0.73, 0.15, 1.35, 0.1);
            p('box', WOOD_LIGHT, x, y + s * 0.59, 0.73, 1.3, 0.15, 0.1);
          }
          p('box', WOOD_LIGHT, x, y, 0.8, 0.15, 1.65, 0.08, 0, 0, -Math.PI / 4);
        }
        break;
      case 'rope-reel':
        p('cylinder', WOOD, 0, 0.9, 0, 0.44, 1.8, 0.44, 0, 0, Math.PI / 2);
        for (const side of [-1, 1]) {
          p('cylinder', WOOD_LIGHT, side * 1, 0.9, 0, 0.9, 0.18, 0.9, 0, 0, Math.PI / 2);
          p('sphere', IRON, side * 1.12, 0.9, 0, 0.12, 0.12, 0.12);
        }
        for (let i = 0; i < 8; i++) p('ring', 0xc5ac7e, -0.78 + i * 0.22, 0.9, 0, 0.62, 0.62, 0.62, 0, Math.PI / 2);
        break;
      case 'anchor':
        p('cylinder', IRON, 0, 1.6, 0, 0.1, 2.7, 0.1);
        p('ring', IRON, 0, 3.2, 0, 0.36, 0.36, 0.36);
        p('box', WOOD, 0, 2.65, 0, 1.5, 0.18, 0.25);
        for (const side of [-1, 1]) {
          p('cylinder', IRON, side * 0.55, 0.6, 0, 0.13, 1.7, 0.13, 0, 0, -side * 0.8);
          p('pyramid', IRON, side * 1.1, 1.15, 0, 0.37, 0.65, 0.23, 0, 0, -side * 0.55);
        }
        break;
      case 'crane':
        p('box', WOOD, 0, 0.12, 0, 2.2, 0.24, 2.2);
        p('box', WOOD, -0.6, 3.2, 0, 0.4, 6.4, 0.4);
        p('box', WOOD_LIGHT, 0.5, 6, 0, 3.8, 0.27, 0.4);
        p('box', WOOD_LIGHT, 0.15, 5.15, 0, 0.22, 2.6, 0.3, 0, 0, -0.65);
        p('cylinder', IRON, 1.8, 4.1, 0, 0.045, 3.6, 0.045);
        p('ring', IRON, 1.8, 2.2, 0, 0.25, 0.25, 0.25);
        p('box', WOOD, -0.6, 1.3, 0.45, 0.8, 0.8, 0.3);
        p('cylinder', IRON, -0.6, 1.3, 0.74, 0.52, 0.2, 0.52, Math.PI / 2);
        break;
      case 'tent':
        p('box', 0x8399a1, 0, 0.12, 0, 3.5, 0.24, 3.8);
        p('box', 0xa1bac6, -0.8, 1.25, 0, 0.07, 2.65, 3.7, 0, 0, -0.57);
        p('box', 0xa1bac6, 0.8, 1.25, 0, 0.07, 2.65, 3.7, 0, 0, 0.57);
        p('box', WOOD, 0, 1.22, 1.7, 0.07, 2.45, 0.07);
        p('box', WOOD, 0, 2.39, 0, 0.08, 0.08, 3.95);
        for (const side of [-1, 1]) p('box', 0xdce7e5, side * 1.65, 0.2, 0, 0.5, 0.24, 4);
        break;
      case 'pine':
        p('cylinder', WOOD, 0, 2.4, 0, 0.22, 4.8, 0.22);
        for (let i = 0; i < 3; i++) {
          p('cone', 0x45695c, 0, 2.15 + i * 1.45, 0, 1.8 - i * 0.43, 2.7, 1.8 - i * 0.43);
          p('cone', 0xd5e5e4, 0, 2.55 + i * 1.45, 0, 1.3 - i * 0.3, 1.95, 1.3 - i * 0.3);
        }
        break;
      case 'signpost':
        p('box', WOOD, 0, 1.75, 0, 0.17, 3.5, 0.17);
        for (let i = 0; i < 2; i++) {
          const side = i ? -1 : 1;
          p('box', WOOD_LIGHT, side * 0.25, 2.8 - i * 0.7, 0, 1.7, 0.46, 0.12, 0, 0, side * 0.08);
          p('pyramid', WOOD_LIGHT, side * 1.2, 2.8 - i * 0.7, 0, 0.35, 0.5, 0.1, 0, 0, -side * Math.PI / 2);
          p('box', PAPER, side * 0.25, 2.8 - i * 0.7, 0.075, 0.65, 0.07, 0.02);
        }
        p('sphere', 0xd5e5e4, 0, 0.06, 0, 0.85, 0.22, 0.75);
        break;
      case 'stele':
        p('box', 0xa8916a, 0, 0.15, 0, 2.2, 0.3, 1.3);
        p('box', 0xcbb087, 0, 2.15, 0, 1.5, 4, 0.6);
        p('pyramid', GOLD, 0, 4.4, 0, 1.07, 0.55, 0.43, 0, Math.PI / 4);
        for (let i = 0; i < 5; i++) {
          p('box', 0x826b4b, (i % 2 ? -1 : 1) * 0.2, 0.9 + i * 0.58, 0.315, 0.5, 0.08, 0.02);
          p('box', 0x826b4b, 0.12, 0.9 + i * 0.58, 0.32, 0.07, 0.3, 0.02);
        }
        break;
      case 'urn':
        for (let i = 0; i < 3; i++) {
          const x = i === 2 ? 0.2 : (i - 0.5) * 1.2;
          const z = i === 2 ? 0.8 : 0;
          const s = i === 2 ? 0.65 : 1;
          p('urn', i % 2 ? 0xb87750 : 0xd5aa74, x, 0, z, s, s, s);
          p('ring', GOLD, x, 0.8 * s, z, 0.61 * s, 0.61 * s, 0.61 * s, Math.PI / 2);
          for (const side of [-1, 1]) p('ring', 0xb87750, x + side * 0.57 * s, 1.1 * s, z, 0.2 * s, 0.3 * s, 0.2 * s);
        }
        break;
      case 'buried-statue':
        p('sphere', 0xaaa592, 0, 0.12, 0, 1.6, 0.4, 1.4);
        p('box', STONE, 0, 0.9, 0, 1.45, 1.7, 0.9, 0, 0, -0.12);
        p('sphere', STONE, 0.15, 2.15, 0, 0.61, 0.77, 0.55);
        p('pyramid', 0x9f9986, 0.15, 2.95, 0, 0.65, 0.55, 0.6);
        p('box', 0x807d71, 0.15, 2.25, 0.52, 0.5, 0.08, 0.05);
        p('box', STONE, -0.98, 1.08, 0, 0.4, 1.6, 0.4, 0, 0, -0.35);
        break;
      case 'armillary':
        p('cylinder', STONE, 0, 0.16, 0, 1.2, 0.32, 1.2);
        p('cylinder', STONE, 0, 1.12, 0, 0.26, 1.9, 0.26);
        p('sphere', 0x9384c1, 0, 2.9, 0, 0.49, 0.49, 0.49, 0, 0, 0, 0.2);
        for (let i = 0; i < 3; i++) p('ring', GOLD, 0, 2.9, 0, 1.35, 1.35, 1.35, i * 0.7, i * 0.8, 0.3, 0.1);
        p('sphere', PAPER, 1.1, 3.4, 0.3, 0.17, 0.17, 0.17, 0, 0, 0, 0.25);
        break;
      case 'altar':
        p('box', STONE, 0, 0.15, 0, 2.8, 0.3, 2);
        p('box', 0x8e879c, 0, 0.85, 0, 2.15, 1.15, 1.5);
        p('box', STONE, 0, 1.55, 0, 2.65, 0.28, 1.95);
        p('box', GOLD, 0, 0.92, 0.78, 0.75, 0.08, 0.04);
        p('box', GOLD, 0, 0.92, 0.78, 0.08, 0.65, 0.04);
        p('bowl', GOLD, 0, 1.72, 0, 0.6, 0.65, 0.6);
        p('sphere', 0xc4acf5, 0, 2.25, 0, 0.26, 0.44, 0.26, 0, 0, 0, 0.5);
        break;
      case 'scrolls':
        p('box', 0x8d819f, 0, 0.6, 0, 1.9, 1.2, 1.4);
        p('box', GOLD, 0, 1.25, 0, 2.15, 0.13, 1.65);
        for (let i = 0; i < 3; i++) {
          const x = (i - 1) * 0.42;
          const y = 1.8 + (i % 2) * 0.65;
          const z = (i - 1) * 0.8;
          p('box', PAPER, x, y, z, 1.2, 0.05, 1.2, 0.12, i * 0.25);
          for (const side of [-1, 1]) p('cylinder', PAPER, x, y + 0.05, z + side * 0.6, 0.12, 1.35, 0.12, 0, 0, Math.PI / 2);
          for (let line = 0; line < 3; line++) p('box', 0x8f78b2, x, y + 0.04, z - 0.28 + line * 0.2, 0.68, 0.025, 0.04);
        }
        break;
      case 'crystal-plinth':
        p('cylinder', STONE, 0, 0.17, 0, 1, 0.34, 1);
        p('box', 0x8d829e, 0, 0.85, 0, 1, 1.35, 1);
        p('ring', GOLD, 0, 1.52, 0, 0.75, 0.75, 0.75, Math.PI / 2);
        for (let i = 0; i < 3; i++) {
          const a = i * Math.PI * 2 / 3 + index * 0.1;
          p('pyramid', i % 2 ? 0x82d9d4 : 0xb8a2e4, Math.cos(a) * 0.42, 2.3 + (i % 2) * 0.25, Math.sin(a) * 0.42,
            0.32, 1.3, 0.32, 0, a, 0.15, 0.4);
          p('pyramid', i % 2 ? 0x82d9d4 : 0xb8a2e4, Math.cos(a) * 0.42, 1.55 + (i % 2) * 0.25, Math.sin(a) * 0.42,
            0.32, 0.3, 0.32, Math.PI, a, -0.15, 0.4);
        }
        break;
      case 'telescope':
        for (let leg = 0; leg < 3; leg++) {
          const a = leg * Math.PI * 2 / 3;
          p('cylinder', WOOD, Math.cos(a) * 0.55, 1.15, Math.sin(a) * 0.55, 0.07, 2.55, 0.07, -Math.sin(a) * 0.44, 0, Math.cos(a) * 0.44);
        }
        p('cylinder', IRON, 0, 2.43, 0, 0.15, 0.56, 0.15);
        p('cylinder', GOLD, 0, 2.8, 0, 0.28, 2.6, 0.28, Math.PI * 0.34);
        p('cylinder', 0x8bc5cf, 0, 3.43, 1.16, 0.24, 0.05, 0.24, Math.PI * 0.34, 0, 0, 0.2);
        p('ring', IRON, 0, 2.8, 0, 0.36, 0.36, 0.36, Math.PI * 0.34);
        break;
    }
  }

  dispose(): void {
    for (const geometry of this.geometries.values()) geometry.dispose();
    for (const material of this.materials.values()) material.dispose();
    this.geometries.clear();
    this.materials.clear();
  }
}
