import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { describe, expect, it, vi } from 'vitest';
import { ModelLibrary } from '../src/assets/modelLoader';
import { SKIN_CATALOG } from '../src/core/constants';
import { GrimmyVisual } from '../src/entities/grimmyVisual';
import { equipReaper, equipRunner } from '../src/player/characterDetails';
import { FredAvatar } from '../src/player/fredAvatar';

// Keep the bundled bones, animation tracks and outfit hierarchy; Node has no bitmap decoder.
async function characterLibrary(key: 'fred' | 'grimmy') {
  const bytes = readFileSync(new URL(`../public/models/${key}.glb`, import.meta.url));
  const loader = new GLTFLoader().register(() => ({
    name: 'TestTextures', loadTexture: async () => new THREE.Texture(),
  }));
  const { scene, animations } = await loader.parseAsync(Uint8Array.from(bytes).buffer, '');
  const models = new ModelLibrary();
  vi.spyOn(models, 'instantiate').mockImplementation((id) =>
    id === key ? { scene, animations } : { scene: new THREE.Group(), animations: [] });
  return models;
}

function meshByName(root: THREE.Object3D, name: string) {
  const mesh = root.getObjectByName(name);
  expect(mesh).toBeInstanceOf(THREE.Mesh);
  return mesh as THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>;
}

describe('角色配件与游戏 GLB 骨骼', () => {
  it('换装只显示当前皮肤的配件，经典配件跟随对应关节并复用两侧护腕', async () => {
    const avatar = new FredAvatar(await characterLibrary('fred'));
    const glasses = meshByName(avatar.root, 'Skin_Classic_Goggles');
    const collar = meshByName(avatar.root, 'Skin_Classic_Collar');
    const scarf = meshByName(avatar.root, 'Skin_Classic_Scarf');
    const cuffs = ['forearmL', 'forearmR'].map((arm) =>
      meshByName(avatar.root.getObjectByName(arm)!, 'Skin_Classic_Wristband'));
    expect(glasses.parent?.name).toBe('Head');
    expect(collar.parent?.name).toBe('UpperChest');
    expect(scarf.parent).toBe(collar.parent);
    expect(cuffs[0].geometry).toBe(cuffs[1].geometry);
    expect(cuffs[0].material).toBe(cuffs[1].material);

    for (const { id } of SKIN_CATALOG) {
      avatar.setSkin(id);
      const visible: string[] = [];
      avatar.root.traverseVisible((o) => {
        if (o.name.startsWith('Skin_')) visible.push(o.name);
      });
      expect(visible.length).toBeGreaterThan(0);
      expect(visible.every((name) => name.split('_')[1].toLowerCase() === id)).toBe(true);
    }
    avatar.setSkin('classic');
    const position = scarf.geometry.getAttribute('position');
    const fixed = new THREE.Vector3().fromBufferAttribute(position, 1);
    const tip = new THREE.Vector3().fromBufferAttribute(position, position.count - 1);
    const nextTip = new THREE.Vector3();
    for (const action of ['RUN', 'JUMP', 'SLIDE', 'WALL_RUN_L', 'GLIDE'] as const) {
      for (let frame = 0; frame < 15; frame++) {
        avatar.syncGameplayState(action, 15, 0, false, action === 'GLIDE', 0, 1 / 60);
      }
      expect(new THREE.Vector3().fromBufferAttribute(position, 1)).toEqual(fixed);
      nextTip.fromBufferAttribute(position, position.count - 1).applyQuaternion(scarf.quaternion);
      expect(nextTip.distanceTo(tip)).toBeGreaterThan(0.01);
      expect(nextTip.y).toBeGreaterThan(tip.y);
      expect(scarf.parent!.localToWorld(nextTip.add(scarf.position)).y).toBeGreaterThan(0);
    }
    const resources = [glasses, collar, scarf, cuffs[0]].flatMap((mesh) =>
      [vi.spyOn(mesh.geometry, 'dispose'), vi.spyOn(mesh.material, 'dispose')]);
    avatar.dispose();
    for (const release of resources) expect(release).toHaveBeenCalledTimes(1);
  });

  it('追逐者胸饰与披肩共用头部关节，销毁时释放网格和材质', async () => {
    const reaper = new GrimmyVisual(await characterLibrary('grimmy'));
    const clasp = meshByName(reaper.root, 'Grimmy_MantleClasp');
    expect(clasp.parent?.name).toBe('Head');
    const geometry = vi.spyOn(clasp.geometry, 'dispose');
    const material = vi.spyOn(clasp.material, 'dispose');
    reaper.dispose();
    expect(geometry).toHaveBeenCalledTimes(1);
    expect(material).toHaveBeenCalledTimes(1);
  });

  it('缺少对应骨骼时保留原模型', () => {
    const scene = new THREE.Group();
    expect(equipRunner(scene)).toBeUndefined();
    expect(equipReaper(scene)).toBeUndefined();
    expect(scene.children).toHaveLength(0);
  });
});
