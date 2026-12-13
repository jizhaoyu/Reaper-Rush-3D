import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import { GLTFLoader, type GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { ModelLibrary } from '../src/assets/modelLoader';

describe('ModelLibrary staged readiness', () => {
  let pending: Map<string, { resolve: (gltf: GLTF) => void; reject: (error: unknown) => void }>;
  let requested: string[];

  beforeEach(() => {
    pending = new Map();
    requested = [];
    // Only the network/parser boundary is replaced; model tuning, caches, fallback and cloning stay real.
    vi.spyOn(GLTFLoader.prototype, 'load').mockImplementation((url, onLoad, _progress, onError) => {
      requested.push(url);
      pending.set(url, { resolve: onLoad, reject: (error) => onError?.(error) });
    });
  });

  afterEach(() => vi.restoreAllMocks());

  function complete(url: string, scene = new THREE.Group()): void {
    scene.name = url.split('/').at(-1)!.replace('.glb', '');
    pending.get(url)!.resolve({
      scene,
      scenes: [scene],
      animations: [],
      cameras: [],
      asset: { version: '2.0' },
      parser: {} as GLTF['parser'],
      userData: {},
    });
  }

  it('makes the menu ready while track models are still pending', async () => {
    const library = new ModelLibrary();
    const menuReady = library.preloadMenu();
    expect(requested).toHaveLength(5);
    for (const url of requested) complete(url);
    await menuReady;

    const trackReady = library.preloadTrack();
    expect(requested).toHaveLength(20);
    expect(library.getLoadedGlbKeys().sort()).toEqual(['fred', 'gothic_arch', 'grimmy', 'spire_tower', 'torch']);
    expect(library.instantiate('fred', true).scene.name).toBe('fred');
    expect(library.getLoadedGlbKeys()).not.toContain('sawblade');
    for (const url of requested.slice(5)) complete(url);
    await trackReady;
    expect(library.getLoadedGlbKeys()).toHaveLength(20);
    expect(library.instantiate('sawblade').scene.name).toBe('sawblade');
    library.dispose();
  });

  it('shares in-flight and ready models across repeated stage and full preloads', async () => {
    const library = new ModelLibrary();
    const menuReady = library.preloadMenu();
    const trackReady = library.preloadTrack();
    const allReady = library.preloadAll();
    for (const url of requested) complete(url);
    await Promise.all([menuReady, trackReady, allReady]);
    await Promise.all([library.preloadMenu(), library.preloadTrack(), library.preloadAll()]);

    expect(requested).toHaveLength(20);
    expect(new Set(requested).size).toBe(20);
    expect(library.getLoadedGlbKeys()).toHaveLength(20);
    library.dispose();
  });

  it('keeps compatibility preloads ordered so menu assets are requested before traps', async () => {
    const library = new ModelLibrary();
    const ready = library.preloadAll();
    expect(requested).toHaveLength(5);
    expect(requested.every((url) => !url.endsWith('/sawblade.glb'))).toBe(true);
    for (const url of requested) complete(url);
    // Allow the menu Promise.all and preloadAll continuation to request the next stage.
    for (let i = 0; i < 5; i++) await Promise.resolve();
    expect(requested).toHaveLength(20);
    for (const url of requested.slice(5)) complete(url);
    await ready;
    expect(library.getLoadedGlbKeys()).toHaveLength(20);
    library.dispose();
  });

  it('keeps a failed track asset playable through its procedural fallback', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const library = new ModelLibrary();
    const ready = library.preloadTrack();
    for (const url of requested) {
      if (url.endsWith('/sawblade.glb')) pending.get(url)!.reject(new Error('network unavailable'));
      else complete(url);
    }
    await ready;
    await library.preloadTrack();

    expect(requested).toHaveLength(15);
    expect(library.getLoadedGlbKeys()).not.toContain('sawblade');
    const fallback = library.instantiate('sawblade').scene;
    expect(fallback.children.some((object) => (object as THREE.Mesh).isMesh)).toBe(true);
    library.dispose();
  });

  it('releases a late response after disposal instead of restoring a dead cache', async () => {
    const library = new ModelLibrary();
    const ready = library.preloadMenu();
    const geometry = new THREE.BoxGeometry();
    const material = new THREE.MeshStandardMaterial();
    let releasedGeometry = false;
    let releasedMaterial = false;
    geometry.addEventListener('dispose', () => { releasedGeometry = true; });
    material.addEventListener('dispose', () => { releasedMaterial = true; });
    const lateScene = new THREE.Group();
    lateScene.add(new THREE.Mesh(geometry, material));
    library.dispose();
    for (const [index, url] of requested.entries()) complete(url, index === 0 ? lateScene : new THREE.Group());
    await ready;

    expect(library.getLoadedGlbKeys()).toEqual([]);
    expect(releasedGeometry).toBe(true);
    expect(releasedMaterial).toBe(true);
  });
});
