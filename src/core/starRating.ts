import { SEGMENT_LENGTH } from './constants';
import type { CoinPlacement, TrackSegmentSpec } from './types';

export const FINISH_APPROACH_MARGIN = 0.8;

/** Shared with the renderer so the displayed distance and rating use the actual victory line. */
export function getFinishPortalZ(segment: Pick<TrackSegmentSpec, 'zStart' | 'length'>): number {
  return segment.zStart - segment.length * 0.55;
}

export function getAdventureFinishDistance(lengthMeters: number): number {
  const zStart = -Math.ceil(lengthMeters / SEGMENT_LENGTH) * SEGMENT_LENGTH;
  return Math.round((-getFinishPortalZ({ zStart, length: SEGMENT_LENGTH }) - FINISH_APPROACH_MARGIN) * 10) / 10;
}

/** Coins beyond the victory line cannot be required for a rating, even when more scenery is streamed. */
export function getRatedCoins(segment: TrackSegmentSpec, finishDistance: number): CoinPlacement[] {
  return segment.coins.filter(coin => -segment.zStart + coin.zOffset <= finishDistance + 1e-9);
}

/** O(course length / segment length), with a fixed bound derived from the adventure blueprint. */
export function countAdventureCoins(nextSegment: () => TrackSegmentSpec, lengthMeters: number): number {
  const finishDistance = getAdventureFinishDistance(lengthMeters);
  const segmentCount = Math.ceil(lengthMeters / SEGMENT_LENGTH) + 1;
  let coins = 0;
  for (let i = 0; i < segmentCount; i++) {
    coins += getRatedCoins(nextSegment(), finishDistance).length;
  }
  return coins;
}

export function getCoinCollectionRatio(collected: number, available: number): number {
  if (available <= 0) return 1;
  return Math.max(0, Math.min(1, collected / available));
}

/** Keep the existing rules: clear + 35% collection + (62% collection or zero stumbles). */
export function calculateStarRating(collected: number, available: number, stumbles: number): number {
  const ratio = getCoinCollectionRatio(collected, available);
  return 1 + Number(ratio >= 0.35) + Number(ratio >= 0.62 || stumbles === 0);
}
