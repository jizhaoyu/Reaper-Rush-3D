import { afterEach, describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import { ModelLibrary } from '../src/assets/modelLoader';
import type { ProceduralTexturePack } from '../src/assets/textures';
import type { TrackSegmentSpec, WorldId } from '../src/core/types';
import type { SceneryId } from '../src/world/sceneryCatalog';
import { TrackRenderer, type RenderedSegment } from '../src/world/trackRenderer';
import { hasFloorAtPosition } from '../src/world/trackGenerator';
import { TRACK_LANES } from '../src/core/constants';

// Canvas architecture is unrelated to prop mounting. Keep actual renderer pools,
// procedural props, model fallbacks, traps, coins and finish portal meshes running.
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

const SCENES: readonly (readonly [WorldId, SceneryId])[] = [
  ['manor', 'original'], ['caves', 'original'], ['stakes', 'original'], ['trials', 'original'],
  ['manor', 'graveyard'], ['manor', 'rose-garden'],
  ['caves', 'frozen-mine'], ['caves', 'mushroom-grotto'],
  ['stakes', 'sunset-harbor'], ['stakes', 'aurora-peaks'],
  ['trials', 'sand-ruins'], ['trials', 'astral-temple'],
];

const cleanup: (() => void)[] = [];
afterEach(() => {
  for (const dispose of cleanup.splice(0)) dispose();
});

function rendererFixture(): { renderer: TrackRenderer; dispose: () => void } {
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
  let disposed = false;
  const dispose = () => {
    if (disposed) return;
    disposed = true;
    renderer.dispose();
    models.dispose();
    texture.dispose();
  };
  cleanup.push(dispose);
  return { renderer, dispose };
}

function segment(world: WorldId, index = 1, hasRoof = false): TrackSegmentSpec {
  return {
    index, world, zStart: -index * 24, length: 24, floor: 'solid',
    hasLeftWall: hasRoof, hasRightWall: hasRoof, hasRoof, isFinish: true,
    traps: [{ id: 'route-spikes', kind: 'spikes', x: -2, y: 0, zOffset: 18, phase: 0 }],
    coins: [{ id: 'route-coin', x: 2, y: 0.85, zOffset: 12, gold: false }],
    powerups: [{ id: 'route-orb', kind: 'magnet', x: 2, y: 0.85, zOffset: 12 }],
  };
}

function propMeshes(group: THREE.Group): THREE.InstancedMesh[] {
  const meshes: THREE.InstancedMesh[] = [];
  group.traverse((object) => {
    if (object instanceof THREE.InstancedMesh && object.userData.sceneryProp === true) meshes.push(object);
  });
  return meshes;
}

function floorMaterial(rendered: RenderedSegment): THREE.MeshStandardMaterial {
  const floor = rendered.group.children.find((object) =>
    object instanceof THREE.Mesh && !(object instanceof THREE.InstancedMesh) && object.position.y === -0.36,
  );
  expect(floor).toBeInstanceOf(THREE.Mesh);
  return (floor as THREE.Mesh).material as THREE.MeshStandardMaterial;
}

describe('场景道具与真实赛道渲染器集成', () => {
  it.each(['solid', 'gap_left', 'gap_right', 'gap_center', 'narrow_center', 'gap_full', 'glider_chasm'] as const)(
    '%s 缺口警示和落点只标在实际断开的部分，标记本身不伸入坑内', (floor) => {
      const { renderer } = rendererFixture();
      const spec = { ...segment('manor'), floor };
      const { group } = renderer.mountSegment(spec);
      for (const name of ['gap-edge', 'landing-edge']) {
        const marks = group.children.filter(m => m.name === name).map(m => new THREE.Box3().setFromObject(m));
        for (const x of TRACK_LANES) {
          expect(marks.some(b => x > b.min.x && x < b.max.x)).toBe(!hasFloorAtPosition(spec, x, 12));
        }
        for (const b of marks) {
          for (const z of [b.min.z + 0.001, b.max.z - 0.001]) {
            expect(hasFloorAtPosition(spec, (b.min.x + b.max.x) / 2, spec.zStart - z)).toBe(true);
          }
        }
      }
    }
  );

  it('精简布景只移除路边小物件，保留风貌、机关、拾取和终点', () => {
    const { renderer } = rendererFixture();
    renderer.setScenery('rose-garden');
    const spec = segment('manor');
    const full = renderer.mountSegment(spec);
    renderer.clear();
    renderer.reducedScenery = true;
    const lean = renderer.mountSegment(spec);
    expect(propMeshes(lean.group)).toHaveLength(0);
    expect(lean.group.children.some(m => m.userData.sceneryId === 'rose-garden')).toBe(true);
    expect(floorMaterial(lean)).toBe(floorMaterial(full));
    expect(lean.finishPortalZ).toBe(full.finishPortalZ);
    expect(lean.traps.map(t => t.spec)).toEqual(spec.traps);
    const pickups = renderer.updateAnimationsAndCollect(0, 1/120, 2, 0, spec.zStart - 12, 0);
    expect(pickups.powerupsCollected[0].kind).toBe('magnet');
    expect(pickups.coinsCollected).toHaveLength(1);
  });

  it('经典四世界及八种风貌在开顶和封顶段都挂载道具，保留路线、机关、收集物和终点', () => {
    const { renderer } = rendererFixture();
    for (const [world, id] of SCENES) {
      for (const hasRoof of [false, true]) {
        renderer.clear();
        renderer.setScenery(id);
        const spec = segment(world, hasRoof ? 2 : 1, hasRoof);
        const before = structuredClone(spec);
        const rendered = renderer.mountSegment(spec);
        expect(propMeshes(rendered.group).length, `${world}/${id}/${hasRoof}`).toBeGreaterThan(0);
        expect(spec).toEqual(before);
        expect(rendered.traps.map((trap) => trap.spec)).toEqual(before.traps);
        expect(rendered.coins.map((coin) => coin.id)).toEqual(['route-coin']);
        expect(rendered.powerups.map((orb) => orb.id)).toEqual(['route-orb']);
        expect(rendered.finishPortalZ).toBeCloseTo(spec.zStart - 13.2);
        expect(renderer.getSegmentAtZ(spec.zStart - 12)).toBe(spec);
        const collected = renderer.updateAnimationsAndCollect(0, 1 / 120, 2, 0, spec.zStart - 12, 0);
        expect(collected.coinsCollected).toHaveLength(1);
        expect(collected.powerupsCollected.map((orb) => orb.kind)).toEqual(['magnet']);
      }
    }
  });

  it('清段释放道具实例并保留可复用资源，最终销毁只释放每个共享资源一次', () => {
    const { renderer, dispose } = rendererFixture();
    const first = renderer.mountSegment(segment('manor'));
    const props = propMeshes(first.group);
    expect(props.length).toBeGreaterThan(0);
    const instances = props.map((mesh) => vi.spyOn(mesh, 'dispose'));
    const resources = new Set<THREE.BufferGeometry | THREE.Material>();
    for (const mesh of props) {
      resources.add(mesh.geometry);
      for (const material of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) resources.add(material);
    }
    const releases = [...resources].map((resource) => vi.spyOn(resource, 'dispose'));
    renderer.clear();
    expect(renderer.activeSegments).toHaveLength(0);
    expect(renderer.worldGroup.children).toHaveLength(0);
    instances.forEach((spy) => expect(spy).toHaveBeenCalledTimes(1));
    releases.forEach((spy) => expect(spy).not.toHaveBeenCalled());

    const repeated = propMeshes(renderer.mountSegment(segment('manor', 2)).group);
    expect(repeated.length).toBeGreaterThan(0);
    expect(repeated.every((mesh) => resources.has(mesh.geometry))).toBe(true);
    dispose();
    releases.forEach((spy) => expect(spy).toHaveBeenCalledTimes(1));
  });

  it('冷色洞穴往返经典场景后恢复原材质，跨世界风貌也回退经典并继续生成道具', () => {
    const { renderer } = rendererFixture();
    const mount = (id: SceneryId) => {
      renderer.clear();
      renderer.setScenery(id);
      return renderer.mountSegment(segment('caves'));
    };
    const original = floorMaterial(mount('original'));
    const originalColor = original.color.clone();
    const originalMap = original.map;
    const frozen = floorMaterial(mount('frozen-mine'));
    expect(frozen).not.toBe(original);
    expect(frozen.color.equals(originalColor)).toBe(false);
    expect(frozen.map).not.toBe(originalMap);
    expect(original.color.equals(originalColor)).toBe(true);
    expect(original.map).toBe(originalMap);

    const restored = mount('original');
    expect(floorMaterial(restored)).toBe(original);
    const foreign = mount('rose-garden');
    expect(floorMaterial(foreign)).toBe(original);
    expect(propMeshes(foreign.group).length).toBeGreaterThan(0);
    expect(propMeshes(foreign.group).map((mesh) => mesh.name)).toEqual(propMeshes(restored.group).map((mesh) => mesh.name));
  });
});
