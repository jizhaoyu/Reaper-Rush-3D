import { describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import type { TrackSegmentSpec, WorldId } from '../src/core/types';
import type { SceneryId } from '../src/world/sceneryCatalog';
import { SceneryPropKit } from '../src/world/sceneryProps';
import { SceneryKit } from '../src/world/sceneryKit';

const TARGETS: readonly [WorldId, SceneryId][] = [
  ['manor', 'original'], ['caves', 'original'], ['stakes', 'original'], ['trials', 'original'],
  ['manor', 'graveyard'], ['manor', 'rose-garden'], ['caves', 'frozen-mine'], ['caves', 'mushroom-grotto'],
  ['stakes', 'sunset-harbor'], ['stakes', 'aurora-peaks'], ['trials', 'sand-ruins'], ['trials', 'astral-temple'],
];

function segment(world: WorldId, index: number): TrackSegmentSpec {
  return {
    index, world, zStart: -index * 24, length: 24, floor: 'solid', hasRoof: index % 2 === 0,
    hasLeftWall: false, hasRightWall: false, traps: [], coins: [],
  };
}

function instances(group: THREE.Group): THREE.InstancedMesh[] {
  const meshes: THREE.InstancedMesh[] = [];
  group.traverse((object) => {
    if (object instanceof THREE.InstancedMesh) meshes.push(object);
  });
  return meshes;
}

function instanceBounds(mesh: THREE.InstancedMesh): THREE.Box3[] {
  mesh.geometry.computeBoundingBox();
  return Array.from({ length: mesh.count }, (_, index) => {
    const matrix = new THREE.Matrix4();
    mesh.getMatrixAt(index, matrix);
    return mesh.geometry.boundingBox!.clone().applyMatrix4(matrix);
  });
}

describe('scenery props', () => {
  it.each(TARGETS)('%s / %s keeps the scenery in a small number of batches with a floor below each prop', (world, id) => {
    const props = new SceneryPropKit();
    const scenery = new SceneryKit();
    // Exercise the full five-prop rotation with and without ceiling decorations.
    for (let index = 0; index < 10; index++) {
      const group = new THREE.Group();
      const spec = segment(world, index);
      scenery.addToSegment(group, spec, id);
      props.addToSegment(group, spec, id);
      const meshes = instances(group);
      expect(meshes.length).toBeLessThanOrEqual(id === 'original' ? 12 : 23);
      const surfaces = meshes.filter((m) => m.userData.sceneryPropSupport || m.userData.sceneryId)
        .flatMap(instanceBounds).filter((b) => Math.abs(b.max.y) < 0.001);
      const bases = meshes.filter((m) => m.userData.sceneryProp && !m.userData.sceneryPropSupport)
        .flatMap(instanceBounds).filter((b) => b.min.y <= 0.1);
      expect(bases.length).toBeGreaterThanOrEqual(4);
      for (const base of bases) {
        expect(surfaces.some((s) => s.min.x <= base.min.x && s.max.x >= base.max.x
          && s.min.z <= base.min.z && s.max.z >= base.max.z)).toBe(true);
      }
    }
    props.dispose();
    scenery.dispose();
  });

  it.each(TARGETS)('%s / %s decorates every segment outside the running envelope without changing the course', (world, id) => {
    const kit = new SceneryPropKit();
    const layouts = new Set<string>();
    for (let index = 0; index < 5; index++) {
      const spec = segment(world, index);
      const original = JSON.stringify(spec);
      const group = new THREE.Group();
      kit.addToSegment(group, spec, id);
      expect(JSON.stringify(spec)).toBe(original);
      const meshes = instances(group);
      expect(meshes.length).toBeGreaterThan(2);
      const layout: string[] = [];
      for (const mesh of meshes) {
        expect(mesh.name.startsWith('scenery-prop:')).toBe(true);
        expect(mesh.userData.sceneryProp).toBe(true);
        mesh.geometry.computeBoundingBox();
        for (let i = 0; i < mesh.count; i++) {
          const matrix = new THREE.Matrix4();
          mesh.getMatrixAt(i, matrix);
          const bounds = mesh.geometry.boundingBox!.clone().applyMatrix4(matrix);
          expect(bounds.max.x <= -8.09 || bounds.min.x >= 8.09).toBe(true);
          expect(Number.isFinite(bounds.max.y)).toBe(true);
          layout.push(`${mesh.name}:${matrix.elements[12].toFixed(2)}:${(matrix.elements[14] - spec.zStart).toFixed(2)}`);
        }
      }
      layouts.add(layout.join('|'));
    }
    expect(layouts.size).toBe(5);
    kit.dispose();
  });

  it('makes at least 36 recognizable prop assemblies appear across the available scenery', () => {
    const kit = new SceneryPropKit();
    const kinds = new Set<string>();
    for (const [world, id] of TARGETS) {
      for (let index = 0; index < 12; index++) {
        const group = new THREE.Group();
        kit.addToSegment(group, segment(world, index), id);
        for (const mesh of instances(group)) for (const kind of mesh.userData.propKinds) kinds.add(kind);
      }
    }
    expect(kinds.size).toBeGreaterThanOrEqual(36);
    for (const required of ['armor', 'coffin', 'fountain', 'pickaxe-rack', 'fern', 'anchor', 'tent', 'urn', 'armillary', 'scrolls',
      'clock', 'windmill', 'ore-cart', 'sundial']) {
      expect(kinds.has(required)).toBe(true);
    }
    kit.dispose();
  });

  it.each<WorldId>(['manor', 'caves', 'stakes', 'trials'])('%s original props rest on supported platforms outside the walls', (world) => {
    const kit = new SceneryPropKit();
    const group = new THREE.Group();
    kit.addToSegment(group, segment(world, 3), 'original');
    const meshes = instances(group);
    const supports = meshes.filter((mesh) => mesh.userData.sceneryPropSupport).flatMap(instanceBounds);
    const surfaces = supports.filter((bounds) => Math.abs(bounds.max.y) < 0.001);
    const grounded = meshes.filter((mesh) => !mesh.userData.sceneryPropSupport).flatMap(instanceBounds)
      .filter((bounds) => bounds.min.y <= 0.12);
    expect(surfaces).toHaveLength(4);
    expect(supports.some((bounds) => bounds.min.y < -3)).toBe(true);
    for (const surface of surfaces) {
      expect(surface.max.x <= -8.119 || surface.min.x >= 8.119).toBe(true);
      expect(Math.min(Math.abs(surface.min.x), Math.abs(surface.max.x))).toBeCloseTo(8.12, 4);
      expect(grounded.some((bounds) => bounds.min.x >= surface.min.x && bounds.max.x <= surface.max.x
        && bounds.min.z >= surface.min.z && bounds.max.z <= surface.max.z)).toBe(true);
    }
    for (const bounds of grounded) {
      expect(surfaces.some((surface) => bounds.min.x >= surface.min.x && bounds.max.x <= surface.max.x
        && bounds.min.z >= surface.min.z && bounds.max.z <= surface.max.z)).toBe(true);
    }
    kit.dispose();
  });

  it('supports a cross-world scenery fallback without adding redundant platforms to themed terrain', () => {
    const kit = new SceneryPropKit();
    const fallback = new THREE.Group();
    kit.addToSegment(fallback, segment('manor', 2), 'astral-temple');
    expect(instances(fallback).some((mesh) => mesh.userData.sceneryPropSupport)).toBe(true);
    for (const [world, id] of TARGETS.filter(([, id]) => id !== 'original')) {
      const themed = new THREE.Group();
      kit.addToSegment(themed, segment(world, 2), id);
      expect(instances(themed).some((mesh) => mesh.userData.sceneryPropSupport)).toBe(false);
    }
    kit.dispose();
  });

  it.each<[WorldId, SceneryId]>([['stakes', 'sunset-harbor'], ['manor', 'original']])('%s / %s renders the same deterministic segment twice with shared resources and releases them once', (world, id) => {
    const kit = new SceneryPropKit();
    const first = new THREE.Group();
    const second = new THREE.Group();
    kit.addToSegment(first, segment(world, 8), id);
    kit.addToSegment(second, segment(world, 8), id);
    const a = instances(first);
    const b = instances(second);
    expect(a.length).toBe(b.length);
    for (let i = 0; i < a.length; i++) {
      expect(a[i].geometry).toBe(b[i].geometry);
      expect(a[i].material).toBe(b[i].material);
      expect(Array.from(a[i].instanceMatrix.array)).toEqual(Array.from(b[i].instanceMatrix.array));
      expect(a[i].instanceColor?.array).toEqual(b[i].instanceColor?.array);
    }
    const resources = new Set(a.flatMap((mesh) => [mesh.geometry, ...(Array.isArray(mesh.material) ? mesh.material : [mesh.material])]));
    const spies = [...resources].map((resource) => vi.spyOn(resource, 'dispose'));
    a.forEach((mesh) => mesh.dispose());
    spies.forEach((spy) => expect(spy).not.toHaveBeenCalled());
    kit.dispose();
    kit.dispose();
    spies.forEach((spy) => expect(spy).toHaveBeenCalledTimes(1));
  });
});
