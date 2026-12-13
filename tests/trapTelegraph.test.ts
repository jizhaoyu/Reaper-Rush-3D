import { afterEach, describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import { PHYSICS } from '../src/core/constants';
import type { TrackSegmentSpec, TrapKind, TrapPlacement } from '../src/core/types';
import { ModelLibrary } from '../src/assets/modelLoader';
import type { ProceduralTexturePack } from '../src/assets/textures';
import { TrackRenderer, type TrapRuntime } from '../src/world/trackRenderer';

// Canvas generation belongs to architecture; keep actual trap meshes, shared pools,
// animation, and collision code running without a browser or a WebGL context.
vi.mock('../src/world/worldArchitecture', async (importOriginal) => ({
  ...await importOriginal<typeof import('../src/world/worldArchitecture')>(),
  WorldArchitectureKit: class {
    updateAnimatedTextures(): void {}
    dispose(): void {}
  },
}));

const cleanup: (() => void)[] = [];
afterEach(() => {
  for (const dispose of cleanup.splice(0)) dispose();
});

function fixture(kind: TrapKind, phase = 0, y = 0): {
  renderer: TrackRenderer;
  trap: TrapRuntime;
  dispose: () => void;
} {
  const models = new ModelLibrary();
  const texture = new THREE.CanvasTexture({ width: 1, height: 1 } as HTMLCanvasElement);
  const textures = {
    boostTex: texture, hazardStripTex: texture, jumpPadTex: texture,
    ironMetal: texture, ironMetalBump: texture,
  } as ProceduralTexturePack;
  const renderer = new TrackRenderer(models, textures);
  const spec: TrapPlacement = { id: kind, kind, x: 0, y, zOffset: 12, phase };
  const segment: TrackSegmentSpec = {
    index: 0, world: 'manor', zStart: 0, length: 24, floor: 'solid',
    hasLeftWall: false, hasRightWall: false, hasRoof: true,
    traps: [spec], coins: [],
  };
  const group = new THREE.Group();
  const stone = new THREE.MeshStandardMaterial();
  const builder = renderer as unknown as {
    buildTrapMesh(spec: TrapPlacement, segment: TrackSegmentSpec, mats: object, group: THREE.Group): TrapRuntime;
  };
  const trap = builder.buildTrapMesh(spec, segment, {
    pillarMat: stone, caveArchStoneMat: stone, caveArchTrimMat: stone,
  }, group);
  group.add(trap.group);
  renderer.activeSegments = [{
    spec: segment, group, traps: [trap], coins: [], powerups: [],
    portalRings: [], banners: [], ambientMovers: [],
  }];
  let disposed = false;
  const dispose = (): void => {
    if (disposed) return;
    disposed = true;
    renderer.dispose(); models.dispose(); texture.dispose(); stone.dispose();
  };
  cleanup.push(dispose);
  return { renderer, trap, dispose };
}

function animate(renderer: TrackRenderer, trapSeconds: number, playerZ = -2): void {
  renderer.updateAnimationsAndCollect(trapSeconds, 1 / 120, 0, 0, playerZ, 0);
}

function warningColor(trap: TrapRuntime, part = 'warn'): number {
  return ((trap.animParts[part] as THREE.Mesh).material as THREE.MeshBasicMaterial).color.getHex();
}

describe('Dynamic trap telegraphs', () => {
  it('warns before the next flame ignition, then turns red only with the lethal jet', () => {
    const { renderer, trap } = fixture('flame_vent', -0.85);
    animate(renderer, 0);
    expect(trap.animParts.warn.visible).toBe(true);
    expect(trap.animParts.pilot.visible).toBe(true);
    expect(warningColor(trap)).toBe(0xffb326);
    expect(renderer.checkTrapCollisions(0, 0, -12, PHYSICS.STAND_HEIGHT).hitFatal).toBeNull();

    animate(renderer, 0.6);
    expect(trap.animParts.jet.visible).toBe(true);
    expect(warningColor(trap)).toBe(0xff3b1f);
    expect(renderer.checkTrapCollisions(0, 0, -12, PHYSICS.STAND_HEIGHT).hitFatal).toBe('BURNED');
  });

  it('does not show an ignition warning immediately after the flame has gone out', () => {
    const { renderer, trap } = fixture('flame_vent', Math.PI + 0.2);
    animate(renderer, 0);
    expect(trap.activeHazard).toBe(false);
    expect(trap.animParts.warn.visible).toBe(false);
    expect(trap.animParts.pilot.visible).toBe(false);
  });

  it('keeps the flame warning on the same slowed clock as its collision and jet', () => {
    const { renderer, trap } = fixture('flame_vent', -0.85);
    renderer.updateAnimationsAndCollect(20, 1 / 120, 0, 0, -2, 0, 0.25, 0.2);
    expect(trap.animParts.pilot.visible).toBe(true);
    expect(trap.animParts.jet.visible).toBe(false);
    expect(trap.activeHazard).toBe(false);
    expect(warningColor(trap)).toBe(0xffb326);
  });

  it('matches both ignition and extinction boundaries without extending the lethal flame window', () => {
    const { renderer, trap } = fixture('flame_vent');
    for (const sample of [
      { phase: -0.001, active: false, warning: true, color: 0xffb326 },
      { phase: 0.001, active: true, warning: true, color: 0xff3b1f },
      { phase: Math.PI - 0.001, active: true, warning: true, color: 0xff3b1f },
      { phase: Math.PI + 0.001, active: false, warning: false, color: 0xffb326 },
    ]) {
      trap.spec.phase = sample.phase;
      animate(renderer, 0);
      expect(trap.activeHazard).toBe(sample.active);
      expect(trap.animParts.jet.visible).toBe(sample.active);
      expect(trap.animParts.warn.visible).toBe(sample.warning);
      expect(warningColor(trap)).toBe(sample.color);
      expect(renderer.checkTrapCollisions(0, 0, -12, PHYSICS.STAND_HEIGHT).hitFatal)
        .toBe(sample.active ? 'BURNED' : null);
    }
  });

  it('distinguishes a descending guillotine from the same safe height while rising', () => {
    const descending = fixture('guillotine', 2.0);
    const rising = fixture('guillotine', Math.PI - 2.0);
    animate(descending.renderer, 0);
    animate(rising.renderer, 0);
    expect(descending.trap.liveY).toBeCloseTo(rising.trap.liveY);
    expect(descending.trap.animParts.warn.visible).toBe(true);
    expect(warningColor(descending.trap)).toBe(0xffb326);
    expect(rising.trap.animParts.warn.visible).toBe(false);
    expect(descending.renderer.checkTrapCollisions(0, 0, -12, PHYSICS.STAND_HEIGHT).hitFatal).toBeNull();
  });

  it('turns the guillotine red exactly when its existing blade collider reaches standing height', () => {
    const safe = fixture('guillotine', 2.80);
    const dangerous = fixture('guillotine', 2.83);
    animate(safe.renderer, 0);
    animate(dangerous.renderer, 0);
    expect(warningColor(safe.trap)).toBe(0xffb326);
    expect(safe.renderer.checkTrapCollisions(0, 0, -12, PHYSICS.STAND_HEIGHT).hitFatal).toBeNull();
    expect(warningColor(dangerous.trap)).toBe(0xff3b1f);
    expect(dangerous.renderer.checkTrapCollisions(0, 0, -12, PHYSICS.STAND_HEIGHT).hitFatal).toBe('SLICED');
  });

  it('keeps simultaneous amber and red guillotines independent when they share materials', () => {
    const { renderer, trap } = fixture('guillotine', 2);
    const segment = renderer.activeSegments[0];
    const builder = renderer as unknown as {
      buildTrapMesh(spec: TrapPlacement, segment: TrackSegmentSpec, mats: object, group: THREE.Group): TrapRuntime;
    };
    const dangerous = builder.buildTrapMesh({ ...trap.spec, id: 'dangerous', phase: 4 }, segment.spec, {}, segment.group);
    segment.traps.push(dangerous);
    animate(renderer, 0);
    expect(warningColor(trap)).toBe(0xffb326);
    expect(warningColor(dangerous)).toBe(0xff3b1f);
  });

  it('projects the roller sweep in its travel direction while retaining the live lethal marker', () => {
    const right = fixture('spiked_roller', 0);
    const left = fixture('spiked_roller', Math.PI);
    animate(right.renderer, 0);
    animate(left.renderer, 0);
    expect(right.trap.animParts.warn).toBeDefined();
    expect(right.trap.animParts.sweepPreview).toBeDefined();
    expect(warningColor(right.trap)).toBe(0xff3b1f);
    expect(warningColor(right.trap, 'sweepPreview')).toBe(0xffb326);
    expect(right.trap.animParts.sweepPreview.position.x).toBeGreaterThan(2.5);
    expect(left.trap.animParts.sweepPreview.position.x).toBeLessThan(-2.5);
    expect(right.renderer.checkTrapCollisions(0, 0, -12, PHYSICS.STAND_HEIGHT).hitFatal).toBe('CRUSHED');
    expect(right.renderer.checkTrapCollisions(0, 0.97, -12, PHYSICS.STAND_HEIGHT).hitFatal).toBeNull();
  });

  it('retains an amber ceiling marker until the existing crusher collider reaches the runner', () => {
    const { renderer, trap } = fixture('falling_ceiling', 0, 6);
    animate(renderer, 0, 8);
    expect(warningColor(trap)).toBe(0xffb326);
    animate(renderer, 0, 3);
    expect(warningColor(trap)).toBe(0xffb326);
    animate(renderer, 0, -2);
    expect(warningColor(trap)).toBe(0xff3b1f);
  });

  it('warns about falling cave spikes before their descent and turns red at standing-height impact', () => {
    const { renderer, trap } = fixture('stalactite', 0, 6);
    animate(renderer, 0, 14);
    expect(trap.animParts.warn.visible).toBe(false);
    animate(renderer, 0, 8);
    expect(trap.animParts.warn.visible).toBe(true);
    expect(warningColor(trap)).toBe(0xffb326);
    expect(trap.liveY).toBe(6);
    for (let frame = 0; frame < 42; frame++) animate(renderer, frame / 120, 2);
    expect(warningColor(trap)).toBe(0xff3b1f);
    expect(renderer.checkTrapCollisions(0, 0, -12, PHYSICS.STAND_HEIGHT).hitFatal).toBe('IMPALED');
  });

  it('retains pooled sweep geometry and materials during pruning and disposes them with the renderer', () => {
    const { renderer, trap, dispose } = fixture('spiked_roller');
    const preview = trap.animParts.sweepPreview as THREE.Mesh<THREE.BufferGeometry, THREE.Material>;
    const freed: string[] = [];
    preview.geometry.addEventListener('dispose', () => freed.push('geometry'));
    preview.material.addEventListener('dispose', () => freed.push('material'));
    renderer.clear();
    expect(freed).toEqual([]);
    dispose();
    expect(freed.sort()).toEqual(['geometry', 'material']);
  });
});

describe('Standing clearance under low beams', () => {
  it('matches the collision volume at the approach and exit edges across the full track', () => {
    const { renderer, trap } = fixture('low_beam', 0, 1.05);
    const cases = [
      { x: 0, y: 0, z: -11.449, want: false },
      { x: 0, y: 0, z: -11.451, want: true },
      { x: -5.8, y: 0, z: -12, want: true },
      { x: 5.8, y: 0, z: -12, want: true },
      { x: 0, y: 0, z: -12.549, want: true },
      { x: 0, y: 0, z: -12.551, want: false },
      { x: 0, y: 1.78, z: -12, want: false },
      { x: 0, y: 1.779, z: -12, want: true },
      { x: 0, y: -0.581, z: -12, want: false },
      { x: 0, y: -0.579, z: -12, want: true },
    ];
    for (const position of cases) {
      expect(renderer.isStandingBlocked(position.x, position.y, position.z), JSON.stringify(position)).toBe(position.want);
      expect(renderer.checkTrapCollisions(position.x, position.y, position.z, PHYSICS.STAND_HEIGHT).hitStumble).toBe(position.want);
      trap.spec.triggered = false;
    }
    expect(renderer.checkTrapCollisions(0, 0, -12, PHYSICS.SLIDE_HEIGHT, true).hitStumble).toBe(false);
  });

  it('releases clearance when a beam has been triggered, shattered, or disabled', () => {
    const { renderer, trap } = fixture('low_beam', 0, 1.05);
    expect(renderer.isStandingBlocked(0, 0, -12)).toBe(true);
    expect(renderer.checkTrapCollisions(0, 0, -12, PHYSICS.STAND_HEIGHT).hitStumble).toBe(true);
    expect(renderer.isStandingBlocked(0, 0, -12)).toBe(false);
    trap.spec.triggered = false;
    trap.shattered = true;
    expect(renderer.isStandingBlocked(0, 0, -12)).toBe(false);
    trap.shattered = false;
    trap.activeHazard = false;
    expect(renderer.isStandingBlocked(0, 0, -12)).toBe(false);
  });
});
