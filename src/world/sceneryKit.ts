import * as THREE from 'three';
import type { TrackSegmentSpec } from '../core/types';
import { getSceneryForWorld, type SceneryId } from './sceneryCatalog';

type Shape = 'box' | 'pillar' | 'cone' | 'sphere' | 'boulder' | 'cap' | 'ring' | 'crystal' | 'sail' | 'aurora';
type Vec3 = readonly [number, number, number];
type Paint = (shape: Shape, color: number, position: Vec3, scale: Vec3, rotation?: Vec3, glow?: number, opacity?: number) => void;

interface Batch {
  geometry: THREE.BufferGeometry;
  material: THREE.MeshStandardMaterial;
  instances: { matrix: THREE.Matrix4; color: number; glow: number }[];
  name: string;
  interior: boolean;
}

// Reserve the first 5.8 m for the small props. Beyond that band, terrain can rise
// into hills, pillars and larger landmarks without burying a prop on the next segment.
const TERRAIN: Record<Exclude<SceneryId, 'original'>, [number, number]> = {
  graveyard: [0x30483e, 0x495752],
  'rose-garden': [0x4d7742, 0xa99379],
  'frozen-mine': [0x7895a9, 0xb0d6e1],
  'mushroom-grotto': [0x244451, 0x31595a],
  'sunset-harbor': [0x86573c, 0xb17743],
  'aurora-peaks': [0xb0cad9, 0xd3e6f0],
  'sand-ruins': [0xcaa468, 0xdcbc7b],
  'astral-temple': [0x63577e, 0xb19678],
};

// Three applies instanceColor to diffuse light only. Tint a shared white emitter
// with that same colour so different gems and lanterns can use one draw call.
const GLOW_INTENSITY = 0.45;

export function useSceneryGlow(material: THREE.MeshStandardMaterial): void {
  material.emissive.setHex(0xffffff);
  material.emissiveIntensity = GLOW_INTENSITY;
  material.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <emissivemap_fragment>',
      '#include <emissivemap_fragment>\n totalEmissiveRadiance *= diffuseColor.rgb;',
    );
  };
}

export function sceneryTint(target: THREE.Color, color: number, glow: number): THREE.Color {
  // Preserve the difference between a faint reflection and a bright spark.
  target.setHex(color);
  return glow ? target.multiplyScalar((1 + glow) / (1 + GLOW_INTENSITY)) : target;
}

// Keep trim, fittings and supports together when scaling the whole landmark.
function landmark(paint: Paint, x: number, y: number, z: number, size: number): Paint {
  return (shape, color, [px, py, pz], [sx, sy, sz], rotation, glow, opacity) => {
    paint(shape, color, [x + px * size, y + py * size, z + pz * size],
      [sx * size, sy * size, sz * size], rotation, glow, opacity);
  };
}

/** Side scenery is cosmetic: its entire geometry stays beyond the wall-jump envelope. */
export class SceneryKit {
  private readonly geometryPool = new Map<Shape, THREE.BufferGeometry>();
  private readonly materialPool = new Map<string, THREE.MeshStandardMaterial>();
  private readonly scratch = new THREE.Object3D();
  private readonly bounds = new THREE.Box3();
  private readonly tint = new THREE.Color();

  addToSegment(group: THREE.Group, spec: TrackSegmentSpec, id: SceneryId): void {
    const scenery = getSceneryForWorld(spec.world, id);
    if (!scenery) return;
    const batches = new Map<string, Batch>();
    let interior = false;
    const paint: Paint = (shape, color, position, scale, rotation = [0, 0, 0], glow = 0, opacity = 1) => {
      const geometry = this.geometry(shape);
      const doubleSided = shape === 'sail' || shape === 'aurora';
      const materialKey = `${glow > 0}:${opacity}:${doubleSided}`;
      let material = this.materialPool.get(materialKey);
      if (!material) {
        material = new THREE.MeshStandardMaterial({
          roughness: glow > 0 ? 0.40 : 0.88, metalness: glow > 0 ? 0.15 : 0,
          transparent: opacity < 1, opacity, depthWrite: opacity === 1,
          side: doubleSided ? THREE.DoubleSide : THREE.FrontSide,
          forceSinglePass: opacity < 1,
        });
        if (glow) useSceneryGlow(material);
        this.materialPool.set(materialKey, material);
      }
      this.scratch.position.set(...position);
      this.scratch.scale.set(...scale);
      this.scratch.rotation.set(...rotation);
      this.scratch.updateMatrix();
      // Rotated branches/rings may extend beyond their nominal radius; reserve a real AABB clearance.
      this.bounds.copy(geometry.boundingBox!).applyMatrix4(this.scratch.matrix);
      if (interior) {
        // Ceiling accents use a separate vertical clearance so side scenery can never drift into the run.
        if (this.bounds.min.y < 8.6) this.scratch.position.y += 8.6 - this.bounds.min.y;
      } else {
        if (position[0] > 0 && this.bounds.min.x <= 8.1) this.scratch.position.x += 8.1 - this.bounds.min.x;
        if (position[0] < 0 && this.bounds.max.x >= -8.1) this.scratch.position.x -= this.bounds.max.x + 8.1;
      }
      this.scratch.updateMatrix();
      const key = `${interior ? 'interior' : 'exterior'}:${shape}:${materialKey}`;
      let batch = batches.get(key);
      if (!batch) {
        batch = { geometry, material, instances: [], name: `${interior ? 'scenery-interior' : 'scenery'}:${id}:${shape}`, interior };
        batches.set(key, batch);
      }
      batch.instances.push({ matrix: this.scratch.matrix.clone(), color, glow });
    };

    const z = spec.zStart - spec.length * 0.5;
    const [ground, rim] = TERRAIN[scenery.id];
    const width = id === 'sunset-harbor' ? 12 : 23;
    const depth = id === 'sunset-harbor' ? 1.2 : 8;
    for (const side of [-1, 1]) {
      paint('box', ground, [side * (8.1 + width / 2), -depth / 2, z], [width, depth, spec.length]);
      paint('box', rim, [side * 8.21, -0.05, z], [0.22, 0.24, spec.length]);
    }
    switch (id) {
      case 'graveyard': this.graveyard(paint, z, spec.index); break;
      case 'rose-garden': this.roseGarden(paint, z, spec.index); break;
      case 'frozen-mine': this.frozenMine(paint, z, spec.index); break;
      case 'mushroom-grotto': this.mushroomGrotto(paint, z, spec.index); break;
      case 'sunset-harbor': this.sunsetHarbor(paint, z, spec.index); break;
      case 'aurora-peaks': this.auroraPeaks(paint, z, spec.index); break;
      case 'sand-ruins': this.sandRuins(paint, z, spec.index); break;
      case 'astral-temple': this.astralTemple(paint, z, spec.index); break;
    }
    if (spec.hasRoof) {
      interior = true;
      this.ceilingAccents(paint, spec, id);
    }

    for (const batch of batches.values()) {
      const mesh = new THREE.InstancedMesh(batch.geometry, batch.material, batch.instances.length);
      mesh.name = batch.name;
      mesh.userData.sceneryId = id;
      mesh.userData.sceneryInterior = batch.interior;
      batch.instances.forEach(({ matrix, color, glow }, index) => {
        mesh.setMatrixAt(index, matrix);
        mesh.setColorAt(index, sceneryTint(this.tint, color, glow));
      });
      mesh.instanceMatrix.needsUpdate = true;
      mesh.receiveShadow = !batch.material.transparent;
      mesh.computeBoundingSphere();
      group.add(mesh);
    }
  }

  private ceilingAccents(p: Paint, spec: TrackSegmentSpec, id: SceneryId): void {
    for (const offset of [5.3, 17.2]) {
      const z = spec.zStart - offset;
      switch (id) {
        case 'sand-ruins': {
          // A sun seal and carved hanging tablets distinguish the sandstone vault from the astral armillary.
          p('ring', 0xebbc58, [0, 10.5, z], [1.45, 1.45, 1.45], undefined, 0.42);
          p('sphere', 0xf4d589, [0, 10.5, z], [0.65, 0.65, 0.18], undefined, 0.55);
          for (const side of [-1, 1]) {
            p('pillar', 0x9b7448, [side * 3.5, 12.5, z], [0.045, 2.4, 0.045]);
            p('box', 0xd0a267, [side * 3.5, 10.45, z], [1.65, 1.65, 0.36], [0, 0, Math.PI / 4]);
            p('box', 0xf0cc7b, [side * 3.5, 10.45, z + 0.2], [0.13, 1.08, 0.05], undefined, 0.4);
            p('box', 0xf0cc7b, [side * 3.5, 10.45, z + 0.2], [0.78, 0.13, 0.05], undefined, 0.4);
            p('cone', 0xe6bd76, [side * 3.5, 9.14, z], [0.34, 0.7, 0.34], [Math.PI, Math.PI / 4, 0]);
          }
          for (let i = 0; i < 8; i++) {
            const angle = i * Math.PI / 4;
            p('box', 0xe5b65e, [Math.cos(angle) * 1.8, 10.5 + Math.sin(angle) * 1.8, z],
              [0.12, 0.38, 0.13], [0, 0, angle - Math.PI / 2], 0.35);
          }
          break;
        }
        case 'astral-temple': {
          p('sphere', 0xaf98e0, [0, 10.95, z], [0.76, 0.76, 0.76], undefined, 0.55);
          p('ring', 0xe4ca84, [0, 10.95, z], [2.05, 2.05, 2.05], [0.3, 0.2, 0.2], 0.65);
          p('ring', 0xb8a5f1, [0, 10.95, z], [1.75, 1.75, 1.75], [1.2, -0.5, 0.7], 0.8);
          p('ring', 0x9edff2, [0, 10.95, z], [2.15, 2.15, 2.15], [0.6, 1.15, -0.6], 0.65);
          for (const side of [-1, 1]) {
            p('crystal', 0xb59cde, [side * 3.7, 10.05, z + side * 1.2], [0.48, 1.2, 0.48], [0, 0.35, side * 0.2], 0.7);
            p('crystal', 0x91cde8, [side * 4.4, 10.65, z + side * 1.2], [0.3, 0.82, 0.3], [0, 0, -side * 0.3], 0.65);
            p('sphere', 0xe9cc8d, [side * 1.85, 10.4, z + side * 0.4], [0.19, 0.19, 0.19], undefined, 0.7);
          }
          break;
        }
        case 'frozen-mine':
          for (const side of [-1, 1]) {
            for (let i = 0; i < 4; i++) {
              p('crystal', i % 2 ? 0xc9f5ff : 0x82cfe9, [side * (2.5 + i * 0.65), 10.3 + (i % 2) * 0.4, z + i * 0.35],
                [0.26 + i * 0.035, 1.1 + (i % 2) * 0.25, 0.35], [0, i * 0.3, side * 0.17], 0.5);
            }
          }
          break;
        case 'mushroom-grotto':
          for (const side of [-1, 1]) {
            p('cap', 0x7e6fc0, [side * 3.7, 10.7, z], [1.2, 0.7, 1.2], undefined, 0.4);
            p('pillar', 0x8bdac1, [side * 3.7, 10.1, z], [0.15, 1.2, 0.15], undefined, 0.3);
            p('ring', 0x71ebbd, [side * 3.7, 10.75, z], [1.16, 1.16, 1.16], [Math.PI / 2, 0, 0], 0.9);
            for (let i = 0; i < 6; i++) p('sphere', 0xa3edd4, [side * (2.4 + (i % 3) * 0.8), 9.0 + i * 0.28, z + Math.sin(i * 2.4) * 1.8],
              [0.07, 0.1, 0.07], undefined, 1.2);
          }
          break;
        case 'graveyard':
          for (const side of [-1, 1]) {
            p('box', 0x8cae9b, [side * 3.8, 10.3, z], [0.25, 2.5, 0.3]);
            p('box', 0x8cae9b, [side * 3.8, 10.65, z], [1.35, 0.25, 0.3]);
            p('sphere', 0xb6ffcf, [side * 3.8, 8.95, z], [0.15, 0.23, 0.15], undefined, 0.8);
          }
          break;
        case 'rose-garden':
          for (const side of [-1, 1]) {
            p('ring', 0x658b6d, [side * 3.9, 10.3, z], [1.0, 1.3, 0.8], undefined, 0.05);
            for (let i = 0; i < 5; i++) {
              const angle = i * Math.PI * 0.4;
              p('boulder', i % 2 ? 0xefacc8 : 0xc96e98, [side * 3.9 + Math.cos(angle) * 0.75, 10.3 + Math.sin(angle) * 0.9, z],
                [0.4, 0.32, 0.4], undefined, 0.12);
            }
          }
          break;
        case 'sunset-harbor':
          for (const side of [-1, 1]) {
            p('box', 0x94765c, [side * 3.6, 11.6, z], [2.2, 0.12, 0.12]);
            p('sail', 0xe7c28c, [side * 3.6, 10.4, z], [1.7, 2.3, 1], [0, side * 0.2, side * 0.08]);
            p('sphere', 0xf7d49d, [side * 3.6, 9.05, z], [0.18, 0.25, 0.18], undefined, 0.7);
          }
          break;
        case 'aurora-peaks':
          for (const side of [-1, 1]) {
            p('aurora', 0x6dd9bd, [side * 3.5, 10.6, z], [2.8, 2.1, 1], [0, 0.2, side * 0.1], 0.75, 0.3);
            for (let i = 0; i < 3; i++) p('crystal', 0xb8e9f6, [side * (2.5 + i * 0.7), 9.4 + (i % 2) * 0.4, z],
              [0.18, 0.65, 0.18], [0, 0.2, side * 0.1], 0.35);
          }
          break;
      }
    }
  }

  private geometry(shape: Shape): THREE.BufferGeometry {
    const cached = this.geometryPool.get(shape);
    if (cached) return cached;
    let geometry: THREE.BufferGeometry;
    switch (shape) {
      case 'box': geometry = new THREE.BoxGeometry(1, 1, 1); break;
      case 'pillar': geometry = new THREE.CylinderGeometry(1, 1, 1, 8); break;
      case 'cone': geometry = new THREE.ConeGeometry(1, 1, 4); break;
      case 'sphere': geometry = new THREE.SphereGeometry(1, 10, 6); break;
      case 'boulder': geometry = new THREE.DodecahedronGeometry(1); break;
      case 'cap': geometry = new THREE.SphereGeometry(1, 16, 6, 0, Math.PI * 2, 0, Math.PI / 2); break;
      case 'ring': geometry = new THREE.TorusGeometry(1, 0.055, 6, 28); break;
      case 'crystal': geometry = new THREE.OctahedronGeometry(1); break;
      case 'sail': {
        const panel = new THREE.PlaneGeometry(1, 1, 6, 6);
        const positions = panel.getAttribute('position');
        for (let i = 0; i < positions.count; i++) {
          const x = positions.getX(i);
          const y = positions.getY(i);
          positions.setX(i, x * (1 + 0.4 * y));
          positions.setZ(i, 0.7 * (1 - 4 * x * x) * (1 - 4 * y * y));
        }
        panel.computeVertexNormals();
        geometry = panel;
        break;
      }
      case 'aurora': {
        const ribbon = new THREE.PlaneGeometry(1, 1, 28, 1);
        const positions = ribbon.getAttribute('position');
        for (let i = 0; i < positions.count; i++) {
          const x = positions.getX(i);
          positions.setY(i, positions.getY(i) + Math.sin(x * Math.PI * 5) * 0.11 + Math.cos(x * Math.PI * 9) * 0.045);
        }
        ribbon.computeVertexNormals();
        geometry = ribbon;
        break;
      }
    }
    geometry.computeBoundingBox();
    this.geometryPool.set(shape, geometry);
    return geometry;
  }

  private graveyard(p: Paint, z: number, index: number): void {
    for (const side of [-1, 1]) {
      const offset = 2.5 * Math.sin(index * 1.7 + side);
      for (let i = 0; i < 5; i++) {
        const x = side * (14.3 + (i % 2) * 2.5);
        const tz = z - 8 + i * 4 + offset * 0.7;
        const height = 1.5 + ((i + index) % 3) * 0.35;
        p('box', 0x889a8c, [x, height / 2, tz], [0.65, height, 0.4], [0, side * 0.13, side * 0.09]);
        p('box', 0x889a8c, [x, height * 0.72, tz], [1.6, 0.38, 0.4], [0, side * 0.13, side * 0.09]);
        p('box', 0x65786a, [x, 0.12, tz + 0.7], [1.9, 0.24, 2.4]);
        p('sphere', 0x8fffc8, [x, height + 0.45, tz], [0.12, 0.19, 0.12], undefined, 1.5);
      }
      const plot = index + (side > 0 ? 1 : 0);
      if (plot % 3 !== 1) {
        const height = 0.98 + Math.sin(index * 2.3 + side * 1.8) * 0.29;
        const tree = landmark(p, side * (20.4 + offset * 0.65), 0, z - 6 + offset, height);
        // Grow limbs from shared joints instead of leaving disconnected floating tips.
        const limb = (start: Vec3, end: Vec3, radius: number) => {
          const [x, y, z] = start;
          const dx = end[0] - x, dy = end[1] - y, dz = end[2] - z;
          const length = Math.hypot(dx, dy, dz);
          tree('pillar', 0x303a32, [x + dx / 2, y + dy / 2, z + dz / 2],
            [radius, length + radius, radius], [Math.atan2(dz, dy), 0, -Math.asin(dx / length)]);
        };
        const fork: Vec3 = [0.55 * side, 4.8, 0];
        const crown: Vec3 = [-0.7 * side, 8.4, 0.7];
        limb([0, 0, 0], fork, 0.54);
        limb(fork, crown, 0.35);
        limb(crown, [0.3 * side, 11.4, 0.2], 0.19);
        limb(crown, [-2.8 * side, 10, 1.1], 0.13);
        for (const branch of [-1, 1]) {
          const elbow: Vec3 = [branch * 2.9, 6.8 + branch * 0.6, branch * 1.4];
          limb(fork, elbow, 0.25);
          limb(elbow, [branch * 3.4, 9 + branch * 0.7, branch * 1.7], 0.13);
          limb(elbow, [branch * 5, 7.5, branch * 1.2], 0.1);
        }
      }
      if (plot % 2 === 0) continue;
      // A tall roofline keeps the mausoleum readable above the existing low side parapets.
      p('box', 0x718579, [side * 22, 3.2, z + 3], [6, 6.4, 6]);
      p('cone', 0x415a50, [side * 22, 7.6, z + 3], [5.2, 3.2, 5.2], [0, Math.PI / 4, 0]);
      p('box', 0x203e36, [side * 22, 2.8, z + 6.04], [2.4, 5.2, 0.1]);
      for (const column of [-1, 1]) {
        p('pillar', 0x96a297, [side * 22 + column * 2, 3.2, z + 6], [0.4, 6.4, 0.4]);
        p('box', 0x94d1b5, [side * 18.94, 3.8, z + 3 + column * 1.25], [0.13, 2.45, 0.64], undefined, 0.4);
      }
      p('box', 0x56695d, [side * 22, 6.27, z + 3], [6.75, 0.4, 6.75]);
      p('box', 0xadc1a6, [side * 22, 10.3, z + 3], [0.4, 3.1, 0.4]);
      p('box', 0xadc1a6, [side * 22, 10.8, z + 3], [1.8, 0.4, 0.4]);
    }
  }

  private roseGarden(p: Paint, z: number, index: number): void {
    for (const side of [-1, 1]) {
      const treeZ = z - 4 + Math.sin(index * 2.1 + side) * 3;
      for (let i = 0; i < 4; i++) {
        const x = side * (14.9 + (i % 2) * 0.8);
        const tz = z - 8 + i * 5;
        p('boulder', 0x386c45, [x, 0.6, tz], [1.8, 0.9, 1.7]);
        for (let flower = 0; flower < 4; flower++) {
          p('boulder', flower % 2 ? 0xf1b4c0 : 0xcc5a81,
            [x + Math.cos(flower * 2.4) * 0.9, 1.35, tz + Math.sin(flower * 2.4) * 0.9], [0.46, 0.4, 0.44]);
        }
      }
      p('pillar', 0x79594a, [side * 17, 3.5, treeZ], [0.4, 7, 0.4]);
      for (let i = 0; i < 5; i++) {
        const angle = i * Math.PI * 0.4 + index * 0.2;
        p('boulder', i % 2 ? 0xedb0c1 : 0xd982a0,
          [side * 17 + Math.cos(angle) * 2, 7.8 + Math.sin(angle * 2) * 0.6, treeZ + Math.sin(angle) * 2],
          [2.6, 2.1, 2.3]);
      }
      if ((index + (side > 0 ? 1 : 0)) % 2 === 0) {
        p('ring', 0xc7c4a1, [side * 16.5, 3.6, z + 8], [2.5, 3.6, 0.8]);
        for (const column of [-1, 1]) p('pillar', 0xe1d6b6, [side * 16.5 + column * 2.4, 1.5, z + 8], [0.14, 3, 0.14]);
        for (let i = 0; i < 7; i++) {
          const a = Math.PI * i / 6;
          const pos: Vec3 = [side * 16.5 + 2.5 * Math.cos(a), 3.6 + 3.6 * Math.sin(a), z + 8];
          p('boulder', 0x48743d, pos, [0.67, 0.67, 0.68]);
          p('boulder', i % 2 ? 0xf5b8ce : 0xa93261, [pos[0], pos[1], pos[2] + 0.52], [0.47, 0.46, 0.47]);
        }
        continue;
      }
      const pavilionX = side * 23;
      p('pillar', 0xc9c4a2, [pavilionX, 0.25, z + 3], [5, 0.5, 5]);
      for (let i = 0; i < 6; i++) {
        const angle = i * Math.PI / 3;
        p('pillar', 0xe1d6b6, [pavilionX + Math.cos(angle) * 3.6, 3.8, z + 3 + Math.sin(angle) * 3.6], [0.26, 7.2, 0.26]);
      }
      p('cap', 0x648b7f, [pavilionX, 7.3, z + 3], [4.6, 2.6, 4.6]);
      p('pillar', 0xdbb475, [pavilionX, 7.27, z + 3], [4.65, 0.29, 4.65]);
      p('sphere', 0xe8c885, [pavilionX, 10.1, z + 3], [0.3, 0.6, 0.3]);
    }
  }

  private frozenMine(p: Paint, z: number, index: number): void {
    for (const side of [-1, 1]) {
      p('boulder', 0x547792, [side * 24, -2, z], [7, 4, 17]);
      for (let i = 0; i < 6; i++) {
        const x = side * (19.7 + (i % 3) * 2.1);
        const tz = z - 9 + i * 3.4;
        const height = 5.4 + ((i + index + (side > 0 ? 1 : 0)) % 4) * 2.5;
        p('crystal', i % 2 ? 0xb6e7ef : 0x6faece, [x, height * 0.45, tz], [1.3, height * 0.7, 1.3], [0.08, i * 0.6, side * 0.13], 0.25);
        p('boulder', 0xd2e7eb, [x, 0, tz], [1.8, 0.6, 1.7]);
      }
      for (const rail of [14, 16]) p('box', 0x4c6977, [side * rail, 0.1, z], [0.15, 0.17, 24]);
      for (let i = 0; i < 8; i++) p('box', 0x56616a, [side * 15, 0.03, z - 10.5 + i * 3], [3.4, 0.12, 0.4]);
      const cartZ = z + 6 * Math.sin(index * 2.3 + side);
      p('box', 0x537385, [side * 15, 1.36, cartZ], [2.3, 1.4, 2.7]);
      for (const offset of [-1, 1]) {
        p('pillar', 0x3f5665, [side * 15 + offset, 0.47, cartZ - 0.8], [0.3, 0.15, 0.3], [0, 0, Math.PI / 2]);
        p('pillar', 0x3f5665, [side * 15 + offset, 0.47, cartZ + 0.8], [0.3, 0.15, 0.3], [0, 0, Math.PI / 2]);
      }
      p('crystal', 0xa5e9f4, [side * 15, 2.3, cartZ], [0.8, 1.5, 0.8], [0.2, 0.3, 0.3], 0.4);
      p('crystal', 0x7faecf, [side * 27, 10, z - 2 + side * 4], [5, 15, 4], [0.04, 0.2, -side * 0.1], 0.15);
    }
  }

  private mushroomGrotto(p: Paint, z: number, index: number): void {
    for (const side of [-1, 1]) {
      p('boulder', 0x345b62, [side * 22, -1.5, z], [8, 2.3, 14]);
      const count = 2 + ((index + (side > 0 ? 2 : 0)) % 3);
      for (let i = 0; i < count; i++) {
        const phase = index * 2.8 + i * 4.3 + side * 1.2;
        const height = 8.3 + 5.3 * Math.sin(phase);
        const x = side * (16.6 + (i % 2) * 8 + 1.6 * Math.cos(phase * 1.7));
        const tz = z - 12 + (i + 0.5) * 24 / count + Math.sin(phase * 0.7);
        const radius = 1.3 + height * 0.19;
        const stem = 0.33 + height * 0.024;
        const lean = 0.1 * Math.sin(phase * 1.3);
        const tip = x - height * Math.tan(lean);
        p('pillar', 0x80b8a4, [(x + tip) / 2, height / 2, tz], [stem, height / Math.cos(lean) + 0.24, stem], [0, 0, lean], 0.1);
        p('cap', (i + index + side) % 2 ? 0x9762cd : 0x31b69a, [tip, height, tz], [radius, radius * 0.59, radius], undefined, 0.4);
        p('pillar', 0x58baa2, [tip, height, tz], [radius * 0.95, 0.16, radius * 0.95], undefined, 0.16);
        p('ring', 0x78f9d0, [tip, height + 0.05, tz], [radius * 0.94, radius * 0.94, radius * 0.94], [Math.PI / 2, 0, 0], 0.9);
        for (let spot = 0; spot < 4; spot++) {
          const angle = spot * Math.PI / 2;
          p('sphere', 0xb9e9df, [tip + Math.cos(angle) * radius * 0.65, height + radius * 0.44, tz + Math.sin(angle) * radius * 0.65], [0.25, 0.15, 0.25], undefined, 0.55);
        }
      }
      for (let i = 0; i < 24; i++) {
        const phase = i * 2.399 + index * 0.6;
        p('sphere', i % 2 ? 0x72f1bc : 0xb9a0ff,
          [side * (10 + (i % 6) * 1.7), 1.7 + (i % 8) * 1.5, z + Math.sin(phase) * 11],
          [0.065, 0.065, 0.065], undefined, 1.4);
      }
    }
  }

  private sunsetHarbor(p: Paint, z: number, index: number): void {
    for (const side of [-1, 1]) {
      for (let i = 0; i < 4; i++) {
        p('box', 0x584c47, [side * (10 + i * 2.8), -4, z - 6], [0.45, 6, 0.45]);
        p('box', 0x584c47, [side * (10 + i * 2.8), -4, z + 6], [0.45, 6, 0.45]);
      }
      const phase = index * 1.83 + side * 1.4;
      const mastZ = z - 4 + Math.sin(phase * 1.2) * 4;
      p('pillar', 0x8d7661, [side * 14, 5.2, mastZ], [0.22, 12, 0.22]);
      p('box', 0xae8a62, [side * 15.5, 9, mastZ], [3.9, 0.15, 0.15]);
      p('sail', 0xf0c798, [side * 15.6, 6.8, mastZ], [3.2, 4.1, 1], [0, side * 0.35, side * 0.06]);
      for (let i = 0; i < 3; i++) p('box', 0xa38160, [side * (i === 2 ? 16 : 15 + i * 2), i === 2 ? 2.25 : 0.75, z + 6], [1.6, 1.5, 1.6]);
      if ((index + (side > 0 ? 0 : 2)) % 4 !== 1) continue;
      // Ellipsoid envelope, suspended gondola and hoop ribs make the airship legible in silhouette.
      const ship = landmark(p, side * (24 + 4 * Math.sin(phase)), 15 + 3 * Math.cos(phase),
        z + 5 * Math.sin(phase * 0.75), 1.02 + 0.23 * Math.sin(phase * 2.4));
      ship('sphere', side > 0 ? 0xe3b98a : 0xd9977e, [0, 0, 0], [4.5, 4.1, 9.5]);
      for (const offset of [-4.5, 0, 4.5]) {
        const rib = Math.sqrt(1 - (offset / 9.5) ** 2);
        ship('ring', 0x9d7057, [0, 0, offset], [4.5 * rib, 4.1 * rib, 4.1 * rib]);
      }
      for (const dx of [-1.5, 1.5]) {
        for (const dz of [-2.4, 2.4]) ship('pillar', 0x655852, [dx, -4.7, dz], [0.07, 3.4, 0.07]);
        for (const dz of [-1.7, 0, 1.7]) ship('box', 0xffc479, [dx * 1.28, -6.6, dz], [0.12, 0.75, 1.1], undefined, 0.25);
      }
      ship('box', 0x654354, [0, -6.9, 0], [3.8, 2.2, 6]);
      ship('box', 0xf2c983, [0, -5.85, 0], [4.2, 0.3, 6.4]);
      ship('sail', 0xac4556, [0, 1.3, 9], [5, 4, 1], [0, Math.PI / 2, 0]);
    }
  }

  private auroraPeaks(p: Paint, z: number, index: number): void {
    for (const side of [-1, 1]) {
      for (let i = 0; i < 4; i++) {
        const height = 13 + ((i + index) % 3) * 4;
        const x = side * (18 + (i % 2) * 7);
        const tz = z - 11 + i * 7;
        p('cone', 0x627f9b, [x, height * 0.5 - 3, tz], [6, height, 6], [0, Math.PI / 4, 0]);
        p('cone', 0xd7e9ee, [x, height * 0.78 - 3, tz], [2.65, height * 0.44, 2.65], [0, Math.PI / 4, 0]);
        p('crystal', 0x92cbe0, [side * (10.5 + (i % 2) * 2), 1.4, tz], [1, 3.5, 1.3], [0, 0.1 * i, side * 0.1], 0.15);
      }
      // Separate wavy ribbons preserve depth against the peaks without filling the running sightline.
      for (let layer = 0; layer < 3; layer++) {
        const color = [0x52e8c0, 0x65bde8, 0x9c8ee0][layer];
        p('aurora', color, [side * (27 + layer * 2), 23 + layer * 2, z], [36, 7, 1],
          [0, side * Math.PI / 2, 0.05 * (layer - 1)], 0.8, 0.20);
      }
      p('boulder', 0xc7e2e9, [side * 12, -0.7, z], [3.4, 1.5, 12]);
    }
  }

  private sandRuins(p: Paint, z: number, index: number): void {
    for (const side of [-1, 1]) {
      p('sphere', 0xcba875, [side * 19, -2.6, z], [11, 3.2, 20]);
      p('cone', 0xc19458, [side * 27, 4.4, z - 5], [11, 14, 11], [0, Math.PI / 4, 0]);
      p('cone', 0xefcc80, [side * 27, 11.8, z - 5], [1, 1.3, 1], [0, Math.PI / 4, 0]);
      p('box', 0xcfac71, [side * 11.2, 5.5, z + 5], [1.25, 11, 1.25]);
      p('cone', 0xe3c887, [side * 11.2, 11.8, z + 5], [0.89, 1.6, 0.89], [0, Math.PI / 4, 0]);
      p('box', 0x8e6d46, [side * 11.2, 5.5, z + 5.64], [0.45, 5.7, 0.03]);
      p('box', 0xd4ad6e, [side * 11.2, 0.3, z + 5], [2.6, 0.6, 2.6]);
      for (let i = 0; i < 4; i++) {
        const height = 3.5 + ((i + index) % 3) * 1.3;
        const x = side * (15 + (i % 2) * 3);
        const tz = z - 8 + i * 5;
        p('pillar', 0xc9a26a, [x, height / 2, tz], [0.7, height, 0.7]);
        p('box', 0xe0bd87, [x, height, tz], [1.9, 0.5, 1.9]);
        p('box', 0xb58c55, [x, 0.2, tz], [2, 0.4, 2]);
        p('boulder', 0xd5ad74, [x + side * 1.7, 0.4, tz + 1.5], [1.1, 0.9, 0.8], [0.1, i, 0.2]);
      }
    }
  }

  private astralTemple(p: Paint, z: number, index: number): void {
    for (const side of [-1, 1]) {
      const phase = index * 2.53 + side * 1.25;
      const count = 2 + ((index + (side > 0 ? 1 : 0)) % 2);
      for (let i = 0; i < count; i++) {
        const tz = z - 12 + (i + 0.5) * 24 / count + Math.sin(phase + i);
        const x = side * (15.3 + (i % 2) * 2.6);
        const h = 5.4 + 2.4 * Math.sin(phase * 1.7 + i * 1.3);
        p('pillar', 0xb9b1c4, [x, h / 2, tz], [0.45, h, 0.45]);
        p('ring', 0xd8bb72, [x, h - 0.4, tz], [0.65, 0.65, 0.65], [Math.PI / 2, 0, 0], 0.35);
        p('crystal', 0xb49cda, [x, h + 2.1, tz], [0.8, 2.1, 0.8], [0, i * 0.6 + index * 0.1, 0.15], 0.45);
      }
      if ((index + (side > 0 ? 1 : 0)) % 3 === 0) continue;
      const size = 1.05 + 0.27 * Math.sin(phase);
      const orrery = landmark(p, side * (23.8 + 1.6 * Math.sin(phase * 1.8)), 0, z + 4 * Math.cos(phase), size);
      orrery('boulder', 0x686284, [0, -2, 0], [5, 2.6, 6]);
      orrery('pillar', 0x8f86aa, [0, 0.4, 0], [4.2, 0.8, 4.2]);
      orrery('pillar', 0x9383aa, [0, 3.2, 0], [1.4, 6.4, 1.4]);
      orrery('sphere', 0x7060bb, [0, 11, 0], [2.3, 2.3, 2.3], undefined, 0.18);
      orrery('ring', 0xe0bf75, [0, 11, 0], [5.2, 5.2, 5.2], [0.3, 0.4, phase], 0.4);
      orrery('ring', 0xb6a5df, [0, 11, 0], [4.2, 4.2, 4.2], [1.2, -0.4, 0.6], 0.55);
      orrery('ring', 0x91c1df, [0, 11, 0], [5.8, 5.8, 5.8], [0.2 + 0.45 * Math.cos(phase), 1.1, -0.7], 0.55);
      for (let i = 0; i < 9; i++) {
        const angle = i * 2.399 + index * 0.12;
        orrery('crystal', 0xf0d39c,
          [Math.cos(angle) * 6.5, 11 + Math.sin(angle) * 6, Math.sin(angle * 2) * 3],
          [0.16, 0.32, 0.16], [0, 0, angle], 0.8);
      }
    }
  }

  dispose(): void {
    for (const geometry of this.geometryPool.values()) geometry.dispose();
    for (const material of this.materialPool.values()) material.dispose();
    this.geometryPool.clear();
    this.materialPool.clear();
  }
}
