import type { WorldId } from './types';

// Keep save validation and archive loading independent of the larger constants module.
export const WORLD_STAGE_COUNTS: Readonly<Record<WorldId, number>> = {
  manor: 12,
  caves: 12,
  stakes: 12,
  trials: 14,
};

export function getWorldStageCount(world: WorldId): number {
  return WORLD_STAGE_COUNTS[world];
}
