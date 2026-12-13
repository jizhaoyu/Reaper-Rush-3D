import { afterEach, describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import { ModelLibrary } from '../src/assets/modelLoader';
import type { ProceduralTexturePack } from '../src/assets/textures';
import type { TrackSegmentSpec } from '../src/core/types';
import { TrackRenderer } from '../src/world/trackRenderer';

// Only unrelated architectural canvas drawing/decoration is omitted. Segment
// mounting, real model fallback, coin GPU matrices, orb meshes and collection run normally.
vi.mock('../src/world/worldArchitecture', async (importOriginal) => ({
  ...await importOriginal<typeof import('../src/world/worldArchitecture')>(),
  WorldArchitectureKit: class {
    private readonly texture = new THREE.CanvasTexture({ width: 1, height: 1 } as HTMLCanvasElement);
    readonly manorStoneTex = this.texture;
    readonly stakesStoneTex = this.texture;
    readonly stoneBumpTex = this.texture;
    readonly basaltTex = this.texture;
    readonly basaltBumpTex = this.texture;
    readonly slateTex = this.texture;
    buildFloorSubstructure(): void {}
    buildArchitecturalWall(): void {}
    buildOpenEdgeParapet(): void {}
    buildGatehouse(): void {}
    buildVaultedRoof(): void {}
    buildOpenAirVista(): void {}
    flushBatches(): void {}
    updateAnimatedTextures(): void {}
    dispose(): void { this.texture.dispose(); }
  },
}));

const cleanup: (() => void)[] = [];
afterEach(() => {
  for (const dispose of cleanup.splice(0)) dispose();
});

function rendererFixture(): TrackRenderer {
  const texture = new THREE.CanvasTexture({ width: 1, height: 1 } as HTMLCanvasElement);
  const textures: ProceduralTexturePack = {
    manorFloor: texture, manorFloorBump: texture, manorWall: texture, manorWallBump: texture,
    cavesFloor: texture, cavesFloorBump: texture, cavesWall: texture, cavesWallBump: texture,
    lavaTex: texture, stakesFloor: texture, stakesFloorBump: texture,
    stakesWall: texture, stakesWallBump: texture, trialsFloor: texture,
    trialsFloorBump: texture, trialsWall: texture, trialsWallBump: texture,
    boostTex: texture, hazardStripTex: texture, jumpPadTex: texture,
    woodBeam: texture, woodBeamBump: texture, ironMetal: texture, ironMetalBump: texture,
  };
  const models = new ModelLibrary();
  const renderer = new TrackRenderer(models, textures);
  cleanup.push(() => { renderer.dispose(); models.dispose(); texture.dispose(); });
  return renderer;
}

function snapshot(): TrackSegmentSpec {
  return {
    index: 1, world: 'manor', zStart: 0, length: 24, floor: 'solid',
    hasLeftWall: false, hasRightWall: false, hasRoof: true, traps: [],
    coins: [
      { id: 'past-coin', x: -2, y: 0.85, zOffset: 12, gold: true, collected: true },
      { id: 'fresh-coin', x: 2, y: 0.85, zOffset: 12, gold: false, collected: false },
    ],
    powerups: [
      { id: 'past-orb', kind: 'magnet', x: -2, y: 0.85, zOffset: 12, collected: true },
      { id: 'fresh-orb', kind: 'shield_orb', x: 2, y: 0.85, zOffset: 12, collected: false },
    ],
  };
}

function coinBatches(group: THREE.Group): THREE.InstancedMesh[] {
  const result: THREE.InstancedMesh[] = [];
  group.traverse((object) => {
    if ((object as THREE.InstancedMesh).isInstancedMesh && !object.userData.sceneryProp) {
      result.push(object as THREE.InstancedMesh);
    }
  });
  return result;
}

describe('Collected snapshot restoration', () => {
  it('hides restored coins in their initial GPU matrices and hides restored orb groups before the first update', () => {
    const renderer = rendererFixture();
    const segment = renderer.mountSegment(snapshot());
    expect(segment.coins[0].collected).toBe(true);
    expect(segment.coins[0].mesh.visible).toBe(false);
    expect(segment.coins[1].collected).toBe(false);
    expect(segment.coins[1].mesh.visible).toBe(true);
    expect(segment.powerups[0].collected).toBe(true);
    expect(segment.powerups[0].group.visible).toBe(false);
    expect(segment.powerups[1].group.visible).toBe(true);

    const batches = coinBatches(segment.group);
    expect(batches.length).toBeGreaterThan(0);
    const matrix = new THREE.Matrix4();
    for (const batch of batches) {
      batch.getMatrixAt(0, matrix);
      expect(matrix.determinant()).toBe(0);
      batch.getMatrixAt(1, matrix);
      expect(matrix.determinant()).toBeGreaterThan(0);
    }
  });

  it('ignores restored items while new items remain collectible exactly once', () => {
    const renderer = rendererFixture();
    const segment = renderer.mountSegment(snapshot());
    const revisit = renderer.updateAnimationsAndCollect(0, 1 / 120, -2, 0, -12, 0);
    expect(revisit.coinsCollected).toEqual([]);
    expect(revisit.powerupsCollected).toEqual([]);
    const fresh = renderer.updateAnimationsAndCollect(0, 1 / 120, 2, 0, -12, 0);
    expect(fresh.coinsCollected.map((coin) => coin.gold)).toEqual([false]);
    expect(fresh.powerupsCollected.map((orb) => orb.kind)).toEqual(['shield_orb']);
    const repeat = renderer.updateAnimationsAndCollect(0.2, 1 / 120, 2, 0, -12, 20);
    expect(repeat.coinsCollected).toEqual([]);
    expect(repeat.powerupsCollected).toEqual([]);
    expect(segment.coins.every((coin) => coin.collected && !coin.mesh.visible)).toBe(true);
    expect(segment.powerups.every((orb) => orb.collected && !orb.group.visible)).toBe(true);
    expect(segment.coins[0].mesh.position.y).toBe(0.85);
    expect(segment.powerups[0].core.rotation.y).toBe(0);
  });

  it('keeps an entirely collected restored segment invisible and inactive even with a magnet', () => {
    const renderer = rendererFixture();
    const spec = snapshot();
    for (const coin of spec.coins) coin.collected = true;
    for (const orb of spec.powerups!) orb.collected = true;
    const segment = renderer.mountSegment(spec);
    const batches = coinBatches(segment.group);
    expect(batches.length).toBeGreaterThan(0);
    expect(batches.every((batch) => !batch.visible)).toBe(true);
    expect(segment.powerups.every((orb) => !orb.group.visible)).toBe(true);
    for (let frame = 0; frame < 3; frame++) {
      const result = renderer.updateAnimationsAndCollect(frame, 1, 0, 0, -12, 20);
      expect(result.coinsCollected).toEqual([]);
      expect(result.powerupsCollected).toEqual([]);
    }
  });

  it('preserves collection for generated placements without a collected field', () => {
    const renderer = rendererFixture();
    const spec = snapshot();
    spec.coins = [{ id: 'default-coin', x: 0, y: 0.85, zOffset: 12, gold: false }];
    spec.powerups = [{ id: 'default-orb', kind: 'magnet', x: 0, y: 0.85, zOffset: 12 }];
    const segment = renderer.mountSegment(spec);
    expect(segment.coins[0].mesh.visible).toBe(true);
    expect(segment.powerups[0].group.visible).toBe(true);
    const result = renderer.updateAnimationsAndCollect(0, 1 / 120, 0, 0, -12, 0);
    expect(result.coinsCollected).toHaveLength(1);
    expect(result.powerupsCollected.map((orb) => orb.kind)).toEqual(['magnet']);
  });
});
