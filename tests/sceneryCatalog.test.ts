import { describe, expect, it } from 'vitest';
import type { WorldId } from '../src/core/types';
import { SCENERY_CATALOG, getSceneryForWorld, getSceneryTheme } from '../src/world/sceneryCatalog';
import { WORLD_THEMES } from '../src/world/worldThemes';

const worlds: WorldId[] = ['manor', 'caves', 'stakes', 'trials'];
const expectedGroups: Record<WorldId, string[]> = {
  manor: ['graveyard', 'rose-garden'],
  caves: ['frozen-mine', 'mushroom-grotto'],
  stakes: ['sunset-harbor', 'aurora-peaks'],
  trials: ['sand-ruins', 'astral-temple'],
};

describe('Scenery catalogue', () => {
  it('offers two distinct playable scenery choices for each existing world', () => {
    expect(SCENERY_CATALOG).toHaveLength(8);
    expect(new Set(SCENERY_CATALOG.map(({ id }) => id)).size).toBe(8);
    for (const world of worlds) {
      expect(SCENERY_CATALOG.filter((scene) => scene.world === world).map(({ id }) => id)).toEqual(expectedGroups[world]);
    }
    for (const scene of SCENERY_CATALOG) {
      expect(scene.name).toMatch(/[\u4e00-\u9fff]/);
      expect(scene.icon.length).toBeGreaterThan(0);
      expect(scene.description.length).toBeGreaterThan(8);
      expect(scene.accent).toMatch(/^#[0-9a-f]{6}$/i);
    }
  });

  it('resolves a scenery only within its owning world', () => {
    for (const scene of SCENERY_CATALOG) {
      for (const world of worlds) {
        if (world === scene.world) {
          expect(getSceneryForWorld(world, scene.id)).toBe(scene);
          expect(getSceneryTheme(world, scene.id)).toBe(scene.theme);
        } else {
          expect(getSceneryForWorld(world, scene.id)).toBeUndefined();
          expect(getSceneryTheme(world, scene.id)).toBe(WORLD_THEMES[world]);
        }
      }
    }
  });

  it('keeps the original world for default, explicitly original and stale selections', () => {
    for (const world of worlds) {
      for (const id of [undefined, 'original', '', 'removed-scenery', 'toString']) {
        expect(getSceneryForWorld(world, id)).toBeUndefined();
        expect(getSceneryTheme(world, id)).toBe(WORLD_THEMES[world]);
      }
    }
  });

  it('provides recognisable skies without sacrificing track lighting or obstacle visibility', () => {
    const skies = new Set<string>();
    for (const { world, theme } of SCENERY_CATALOG) {
      const sky = [theme.skyTopHex, theme.skyMidHex, theme.skyHorizonHex];
      for (const color of sky) expect(color).toMatch(/^#[0-9a-f]{6}$/i);
      expect(sky).not.toEqual([
        WORLD_THEMES[world].skyTopHex, WORLD_THEMES[world].skyMidHex, WORLD_THEMES[world].skyHorizonHex,
      ]);
      skies.add(sky.join('/'));
      expect(theme.hemiIntensity).toBeGreaterThanOrEqual(1.4);
      expect(theme.dirIntensity).toBeGreaterThanOrEqual(1.8);
      expect(theme.fogNear).toBeGreaterThanOrEqual(60);
      expect(theme.fogFar).toBeGreaterThan(theme.fogNear + 120);
    }
    expect(skies.size).toBe(8);
  });

  it('replaces the cave lava for both the frozen mine and underground mushroom forest', () => {
    expect(getSceneryTheme('caves', 'frozen-mine').hasLavaFloor).toBe(false);
    expect(getSceneryTheme('caves', 'mushroom-grotto').hasLavaFloor).toBe(false);
    expect(WORLD_THEMES.caves.hasLavaFloor).toBe(true);
  });
});
