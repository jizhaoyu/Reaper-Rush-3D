import { describe, expect, it, vi } from 'vitest';
import type { BufferGeometry, Material } from 'three';
import { emblemLayers, emblemSvg } from '../src/assets/pickupEmblems';
import { POWERUP_META } from '../src/core/constants';
import type { PowerupKind } from '../src/core/types';
import { PickupModels } from '../src/world/pickupModels';

const kinds = Object.keys(POWERUP_META) as PowerupKind[];

describe('拾取道具模型和图鉴', () => {
  it('12 种道具使用不同轮廓，每层图案均在图鉴画布内', () => {
    expect(kinds).toHaveLength(12);
    const silhouettes = new Set<string>();
    for (const kind of kinds) {
      const layers = emblemLayers(kind);
      const svg = emblemSvg(kind);
      expect(svg).toContain('viewBox="0 0 64 64"');
      expect(layers.length).toBeGreaterThan(0);
      expect(svg.match(/<polygon /g)).toHaveLength(layers.length);
      for (const { color, coords } of layers) {
        expect(coords.length).toBeGreaterThanOrEqual(6);
        expect(coords.length % 2).toBe(0);
        expect(coords.every(value => value >= 0 && value <= 64)).toBe(true);
        expect(svg).toContain(`fill="#${color.toString(16).padStart(6, '0')}"`);
        expect(svg).toContain(`points="${coords.join(' ')}"`);
      }
      silhouettes.add(JSON.stringify(layers.map(layer => layer.coords)));
    }
    expect(silhouettes.size).toBe(kinds.length);
  });

  it('每种浮雕均有独立的三维轮廓、有效顶点和对应色环', () => {
    const models = new PickupModels();
    const shapes = new Set<string>();
    try {
      for (const kind of kinds) {
        const { core, ring } = models.create(kind);
        expect(ring.material.color.getHex()).toBe(POWERUP_META[kind].hex);
        expect(core.material.vertexColors).toBe(true);
        expect(core.geometry.attributes.color.count).toBe(core.geometry.attributes.position.count);
        shapes.add(core.geometry.attributes.position.array.join(','));
        for (const geometry of [core.geometry, ring.geometry]) {
          const vertices = geometry.attributes.position.count;
          expect(vertices).toBeGreaterThan(0);
          expect((geometry.index?.count ?? vertices) % 3).toBe(0);
          if (geometry.index) expect(geometry.index.array.every(i => i < vertices)).toBe(true);
          for (const attr of Object.values(geometry.attributes)) {
            expect(attr.count).toBe(vertices);
            expect(attr.array.every(Number.isFinite), kind).toBe(true);
          }
          geometry.computeBoundingBox();
          expect(geometry.boundingBox!.max.z).toBeGreaterThan(geometry.boundingBox!.min.z);
        }
      }
      expect(shapes.size).toBe(kinds.length);
    } finally {
      models.dispose();
    }
  });

  it('同种实例独立运动，复用几何和材质，销毁时每个资源只释放一次', () => {
    const models = new PickupModels();
    const resources = new Set<BufferGeometry | Material>();
    for (const kind of kinds) {
      const first = models.create(kind);
      const second = models.create(kind);
      for (const part of ['core', 'ring'] as const) {
        expect(first[part].geometry).toBe(second[part].geometry);
        expect(first[part].material).toBe(second[part].material);
        first[part].position.x = 5;
        first[part].rotation.z = 1;
        expect(second[part].position.x).toBe(0);
        expect(second[part].rotation.z).toBe(0);
        resources.add(first[part].geometry);
        resources.add(first[part].material);
      }
    }
    const releases = [...resources].map(resource => vi.spyOn(resource, 'dispose'));
    models.dispose();
    for (const release of releases) expect(release).toHaveBeenCalledTimes(1);
  });
});
