import { describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import type { TrackSegmentSpec, WorldId } from '../src/core/types';
import { SceneryKit } from '../src/world/sceneryKit';

const SCENES = [
  ['graveyard', 'manor'], ['rose-garden', 'manor'],
  ['frozen-mine', 'caves'], ['mushroom-grotto', 'caves'],
  ['sunset-harbor', 'stakes'], ['aurora-peaks', 'stakes'],
  ['sand-ruins', 'trials'], ['astral-temple', 'trials'],
] as const;

function segment(world: WorldId, index = 0, hasRoof = false): TrackSegmentSpec {
  return {
    index, world, zStart: -index * 24, length: 24, floor: 'solid',
    hasLeftWall: hasRoof, hasRightWall: hasRoof, hasRoof,
    traps: [], coins: [],
  };
}

describe('scenery geometry', () => {
  it.each(SCENES)('%s leaves the run and wall-jump envelope clear across segments', (id, world) => {
    const kit = new SceneryKit();
    for (const index of [0, 1, 23]) {
      const group = new THREE.Group();
      const spec = segment(world, index, index === 1);
      const before = JSON.stringify(spec);
      kit.addToSegment(group, spec, id);
      expect(JSON.stringify(spec)).toBe(before);
      group.updateMatrixWorld(true);
      let instanceCount = 0;
      group.traverse((object) => {
        if (!(object instanceof THREE.InstancedMesh)) return;
        if (object.userData.sceneryInterior) return;
        object.geometry.computeBoundingBox();
        for (let i = 0; i < object.count; i++) {
          const matrix = new THREE.Matrix4();
          object.getMatrixAt(i, matrix);
          matrix.premultiply(object.matrixWorld);
          const bounds = object.geometry.boundingBox!.clone().applyMatrix4(matrix);
          expect(bounds.max.x < -7.8 || bounds.min.x > 7.8).toBe(true);
          expect(Number.isFinite(bounds.min.y + bounds.max.z)).toBe(true);
          instanceCount++;
        }
      });
      expect(instanceCount).toBeGreaterThan(10);
    }
    kit.dispose();
  });

  it.each(SCENES)('%s provides roof-visible decoration above the entire jumping envelope', (id, world) => {
    const kit = new SceneryKit();
    const roofed = new THREE.Group();
    const open = new THREE.Group();
    const spec = segment(world, 2, true);
    const before = JSON.stringify(spec);
    kit.addToSegment(roofed, spec, id);
    kit.addToSegment(open, segment(world, 3), id);
    expect(JSON.stringify(spec)).toBe(before);
    roofed.updateMatrixWorld(true);
    let count = 0;
    roofed.traverse((object) => {
      if (!(object instanceof THREE.InstancedMesh) || !object.userData.sceneryInterior) return;
      object.geometry.computeBoundingBox();
      for (let i = 0; i < object.count; i++) {
        const matrix = new THREE.Matrix4();
        object.getMatrixAt(i, matrix);
        matrix.premultiply(object.matrixWorld);
        const bounds = object.geometry.boundingBox!.clone().applyMatrix4(matrix);
        expect(bounds.min.y).toBeGreaterThanOrEqual(8.5);
        // Interior accents must actually be inside the corridor, rather than hidden behind side walls.
        expect(bounds.min.x).toBeGreaterThan(-6.3);
        expect(bounds.max.x).toBeLessThan(6.3);
        count++;
      }
    });
    expect(count).toBeGreaterThan(5);
    expect(open.children.some((child) => child.userData.sceneryInterior)).toBe(false);
    kit.dispose();
  });

  it('leaves the original scenery untouched', () => {
    const kit = new SceneryKit();
    const group = new THREE.Group();
    kit.addToSegment(group, segment('manor'), 'original');
    expect(group.children).toHaveLength(0);
    kit.dispose();
  });

  it('shares geometry and materials across segments and releases each shared resource once', () => {
    const kit = new SceneryKit();
    const first = new THREE.Group();
    const second = new THREE.Group();
    kit.addToSegment(first, segment('stakes'), 'aurora-peaks');
    kit.addToSegment(second, segment('stakes', 1), 'aurora-peaks');
    const resources = (group: THREE.Group) => {
      const geometry = new Set<THREE.BufferGeometry>();
      const materials = new Set<THREE.Material>();
      group.traverse((object) => {
        if (!(object instanceof THREE.Mesh)) return;
        geometry.add(object.geometry);
        for (const material of Array.isArray(object.material) ? object.material : [object.material]) materials.add(material);
      });
      return [...geometry, ...materials];
    };
    const firstResources = resources(first);
    expect(firstResources.length).toBeGreaterThan(0);
    expect(resources(second).every((resource) => firstResources.includes(resource))).toBe(true);
    const disposal = firstResources.map((resource) => vi.spyOn(resource, 'dispose'));
    first.traverse((object) => {
      if (object instanceof THREE.InstancedMesh) object.dispose();
    });
    disposal.forEach((spy) => expect(spy).not.toHaveBeenCalled());
    kit.dispose();
    disposal.forEach((spy) => expect(spy).toHaveBeenCalledTimes(1));
    kit.dispose();
    disposal.forEach((spy) => expect(spy).toHaveBeenCalledTimes(1));
  });
});
