import { describe, expect, it } from 'vitest';
import { SEGMENT_LENGTH } from '../src/core/constants';
import type { TrackSegmentSpec, WorldId } from '../src/core/types';
import { getAdventureLevel } from '../src/world/levelBlueprints';
import { buildSignatureSetPiece } from '../src/world/levelSetPieces';
import {
  estimateCourseSpeed,
  hasFloorAtPosition,
  TrackGenerator,
  validateSegmentReachability,
  validateTrackLaneTransitions,
} from '../src/world/trackGenerator';

const expanded = (['manor', 'caves', 'stakes', 'trials'] as const).flatMap((world) =>
  Array.from({ length: 7 }, (_, i) => ({ world, stage: i + (world === 'trials' ? 8 : 6) })));

function authored(world: WorldId, stage: number): TrackSegmentSpec[] {
  const level = getAdventureLevel(world, stage);
  return Array.from({ length: 55 }, (_, index) => {
    const hasRoof = level?.roofMode === 'vaulted' || (level?.roofMode === 'mixed' && index % 4 < 2);
    return buildSignatureSetPiece(world, stage, index, -index * SEGMENT_LENGTH, hasRoof);
  }).filter((seg): seg is TrackSegmentSpec => Boolean(seg?.setPieceTitle));
}

function structuralSignature(segments: TrackSegmentSpec[]): string {
  // Ignore names, IDs and animation phases: renaming a copied course must still fail uniqueness.
  return JSON.stringify(segments.map((seg) => ({
    floor: seg.floor,
    walls: [seg.hasLeftWall, seg.hasRightWall],
    traps: seg.traps.map(({ kind, x, y, zOffset }) => ({ kind, x, y, zOffset })),
    coins: seg.coins.map(({ x, y, zOffset }) => ({ x, y, zOffset })),
  })));
}

describe('Expanded adventure landmarks', () => {
  it('gives each of the 28 additions its own early, middle and late obstacle/coin compositions', () => {
    const signatures = new Set<string>();
    const titles = new Set<string>();
    for (const { world, stage } of expanded) {
      const pieces = authored(world, stage);
      expect(pieces.length, `${world}-${stage} landmarks`).toBeGreaterThanOrEqual(4);
      expect(pieces[0].index).toBeLessThanOrEqual(6);
      expect(pieces.at(-1)!.index).toBeGreaterThanOrEqual(36);
      for (const piece of pieces) {
        expect(titles.has(piece.setPieceTitle!)).toBe(false);
        titles.add(piece.setPieceTitle!);
        expect(piece.coins.length).toBeGreaterThanOrEqual(4);
        expect(piece.coins.some((coin) => coin.gold)).toBe(true);
      }
      const signature = structuralSignature(pieces);
      expect(signatures.has(signature), `${world}-${stage} copied composition`).toBe(false);
      signatures.add(signature);
      expect(buildSignatureSetPiece(world, stage, 0, 0, false)).toBeNull();
      expect(buildSignatureSetPiece(world, stage, 1, -24, false)).toBeNull();
    }
  });

  it('authors reachable passages and grounded, seam-safe approaches instead of relying on repairs', () => {
    for (const { world, stage } of expanded) {
      const pieces = authored(world, stage);
      expect(pieces.length).toBeGreaterThanOrEqual(4);
      for (const piece of pieces) {
        const speed = estimateCourseSpeed('adventure', world, stage, -piece.zStart + 72) * 1.24;
        expect(validateSegmentReachability(piece, speed), `${world}-${stage}:${piece.index}`).toBe(true);
        expect(piece.floor).not.toBe('gap_full');
        if (piece.hasRoof) {
          expect(piece.hasLeftWall).toBe(true);
          expect(piece.hasRightWall).toBe(true);
        }
        for (const trap of piece.traps) {
          if (trap.kind === 'glider_gate') {
            expect(trap.zOffset).toBeLessThanOrEqual(3.2);
            expect(getAdventureLevel(world, stage)?.roofMode).toBe('open');
            expect(piece.hasRoof).toBe(false);
          } else {
            expect(trap.zOffset).toBeGreaterThanOrEqual(trap.kind === 'rolling_boulder' ? 10 : 5.5);
          }
        }
        const approach = buildSignatureSetPiece(world, stage, piece.index - 1, piece.zStart + 24, piece.hasRoof);
        expect(approach?.floor, `${world}-${stage} approach`).toBe('solid');
        expect(approach?.traps).toHaveLength(0);
        expect(hasFloorAtPosition(approach!, 0, 23)).toBe(true);
      }
    }
  });

  it('guides coins around live saw sweeps and laser hubs, under arrows and over rollers', () => {
    for (const { world, stage } of expanded) {
      for (const piece of authored(world, stage)) {
        for (const coin of piece.coins) {
          for (const trap of piece.traps) {
            if (trap.kind === 'sawblade' && Math.abs(coin.zOffset - trap.zOffset) < 1 && coin.y < 1.3) {
              expect(Math.abs(coin.x), `${world}-${stage} live saw sweep`).toBeGreaterThan(5.4);
            }
            if (trap.kind === 'laser_bar' && Math.abs(coin.zOffset - trap.zOffset) < 0.8) {
              expect(Math.abs(coin.x - trap.x), `${world}-${stage} laser hub`).toBeGreaterThan(0.7);
            }
            if ((trap.kind === 'crossbow' || trap.kind === 'low_beam') &&
              Math.abs(coin.zOffset - trap.zOffset) < 0.9 && Math.abs(coin.x) < 4.5) {
              expect(coin.y <= 0.72 || coin.y >= 1.65, `${world}-${stage} slide cue`).toBe(true);
            }
            if (trap.kind === 'wall_spike') {
              const sideX = Math.sign(trap.x) * 5.95;
              const intersects = Math.abs(coin.x - sideX) < 1.05 && Math.abs(coin.y - trap.y) < 0.92 &&
                Math.abs(coin.zOffset - trap.zOffset) < 1.08;
              expect(intersects, `${world}-${stage} wall spike bait`).toBe(false);
            }
          }
        }
        for (const roller of piece.traps.filter((trap) => trap.kind === 'spiked_roller')) {
          expect(piece.coins.some((coin) => Math.abs(coin.zOffset - roller.zOffset) <= 1.5 && coin.y >= 2.1)).toBe(true);
        }
      }
    }
  });

  it('retains authored core mechanisms, roofs and timing through complete courses across different seeds', () => {
    for (const { world, stage } of expanded) {
      const layoutVariants = new Set<string>();
      for (const seed of [1, 101, 2026, 7777]) {
        const generator = new TrackGenerator({ mode: 'adventure', world, stage, seed });
        const segments: TrackSegmentSpec[] = [];
        let retained = 0;
        for (let i = 0; i < 70; i++) {
          const seg = generator.nextSegment();
          segments.push(seg);
          const raw = buildSignatureSetPiece(world, stage, seg.index, seg.zStart, seg.hasRoof);
          if (raw?.setPieceTitle && !seg.isFinish) {
            retained++;
            expect(seg.setPieceTitle).toBe(raw.setPieceTitle);
            expect(seg.floor, `${world}-${stage}:${i} floor`).toBe(raw.floor);
            expect(seg.traps, `${world}-${stage}:${i} pruned mechanism`).toEqual(raw.traps);
          }
          const speed = estimateCourseSpeed('adventure', world, stage, -seg.zStart + 24) * 1.24;
          expect(validateSegmentReachability(seg, speed), `${world}-${stage}:${i} timed`).toBe(true);
          if (segments.length > 1) {
            expect(validateTrackLaneTransitions(segments.slice(-2), speed), `${world}-${stage}:${i} seam`).toBe(true);
          }
          if (seg.isFinish) break;
        }
        expect(segments.at(-1)?.isFinish).toBe(true);
        expect(retained).toBeGreaterThanOrEqual(4);
        layoutVariants.add(structuralSignature(segments.filter((seg) => !seg.setPieceTitle)));
      }
      expect(layoutVariants.size, `${world}-${stage} ordinary variation`).toBeGreaterThan(1);
    }
  });
});
