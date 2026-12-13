import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { emblemLayers } from '../assets/pickupEmblems';
import { POWERUP_META } from '../core/constants';
import type { PowerupKind } from '../core/types';

function emboss(kind: PowerupKind): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const paint = (mesh: THREE.BufferGeometry, hex: number, intensity = 1) => {
    const geometry = mesh.index ? mesh.toNonIndexed() : mesh;
    const color = new THREE.Color(hex).multiplyScalar(intensity);
    const colors = new THREE.BufferAttribute(new Float32Array(geometry.attributes.position.count * 3), 3);
    for (let i = 0; i < colors.count; i++) colors.setXYZ(i, color.r, color.g, color.b);
    geometry.setAttribute('color', colors);
    parts.push(geometry);
  };
  const hex = POWERUP_META[kind].hex;
  paint(new THREE.CylinderGeometry(0.56, 0.48, 0.19, 12).rotateX(Math.PI / 2), 0x141128);
  paint(new THREE.TorusGeometry(0.555, 0.038, 6, 24).translate(0, 0, 0.09), hex, 1.65);
  for (const [i, {color, coords}] of emblemLayers(kind).entries()) {
    const shape = new THREE.Shape();
    for (let n = 0; n < coords.length; n += 2) {
      const x = (coords[n] - 32) / 54;
      const y = (32 - coords[n + 1]) / 54;
      if (n === 0) shape.moveTo(x, y);
      else shape.lineTo(x, y);
    }
    shape.closePath();
    const embossing = new THREE.ExtrudeGeometry(shape, {
      depth: 0.06 + i * 0.023, bevelSegments: 1, bevelSize: 0.009, bevelThickness: 0.012,
    });
    paint(embossing.translate(0, 0, 0.09), color, 1.42);
  }
  const geometry = mergeGeometries(parts);
  for (const part of parts) part.dispose();
  geometry.name = `pickup:${kind}`;
  return geometry;
}

/** Each pickup costs two draw calls. Reuse both meshes' geometry across segments and runs. */
export class PickupModels {
  private readonly cores = new Map<PowerupKind, THREE.BufferGeometry>();
  private readonly halos = new Map<PowerupKind, THREE.MeshBasicMaterial>();
  private readonly enamel = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.32, metalness: 0.18 });
  private readonly arc = new THREE.TorusGeometry(0.69, 0.024, 6, 32, Math.PI * 1.56);

  create(kind: PowerupKind) {
    let face = this.cores.get(kind);
    let halo = this.halos.get(kind);
    if (!face) {
      face = emboss(kind);
      this.cores.set(kind, face);
    }
    if (!halo) {
      halo = new THREE.MeshBasicMaterial({ color: POWERUP_META[kind].hex, toneMapped: false });
      this.halos.set(kind, halo);
    }
    return { core: new THREE.Mesh(face, this.enamel), ring: new THREE.Mesh(this.arc, halo) };
  }

  dispose(): void {
    for (const face of this.cores.values()) face.dispose();
    for (const halo of this.halos.values()) halo.dispose();
    this.cores.clear();
    this.halos.clear();
    this.enamel.dispose();
    this.arc.dispose();
  }
}
