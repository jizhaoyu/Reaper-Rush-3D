import { describe, expect, it } from 'vitest';
import { SEGMENT_LENGTH } from '../src/core/constants';
import type { TrackSegmentSpec } from '../src/core/types';
import { ADVENTURE_LEVELS } from '../src/world/levelBlueprints';
import { buildSignatureSetPiece } from '../src/world/levelSetPieces';
import {
  estimateCourseSpeed,
  hasFloorAtPosition,
  TrackGenerator,
  validateSegmentReachability,
  validateTrackLaneTransitions,
} from '../src/world/trackGenerator';

const seeds = [1, 101, 2026, 7777];
const aids = new Set(['boost_pad', 'jump_pad', 'glider_gate', 'stumble_crate']);
const demandingTraps = new Set([
  'guillotine', 'wall_spike', 'laser_bar', 'spiked_roller',
  'rolling_boulder', 'falling_ceiling', 'stalactite',
]);

function isDemanding(seg: TrackSegmentSpec): boolean {
  const hazards = seg.traps.filter((trap) => !aids.has(trap.kind));
  return !seg.isFinish && (seg.floor !== 'solid' ||
    hazards.some((trap) => demandingTraps.has(trap.kind)) ||
    new Set(hazards.map((trap) => trap.zOffset)).size >= 3 || hazards.length >= 4);
}

function isRecovery(seg: TrackSegmentSpec): boolean {
  return seg.floor === 'solid' && seg.traps.every((trap) =>
    trap.kind === 'boost_pad' || trap.kind === 'stumble_crate');
}

function adventure(world: TrackSegmentSpec['world'], stage: number, seed: number): TrackSegmentSpec[] {
  const gen = new TrackGenerator({ mode: 'adventure', world, stage, seed });
  const result: TrackSegmentSpec[] = [];
  for (let i = 0; i < 80; i++) {
    const seg = gen.nextSegment();
    result.push(seg);
    if (seg.isFinish) break;
  }
  return result;
}

describe('Course rhythm', () => {
  it('teaches the same seeded ordinary layouts with fewer hazards before restoring their final-act combinations', () => {
    let learningHazards = 0;
    let finaleHazards = 0;
    // Segment 2 has no authored landmark in manor-4. A 64m course puts it in the final act;
    // the normal course puts the identical seeded choice in its learning act.
    for (let seed = 1; seed <= 64; seed++) {
      for (const finale of [false, true]) {
        const generator = new TrackGenerator({
          mode: 'adventure', world: 'manor', stage: 4, seed,
          ...(finale ? { targetLengthMeters: 64 } : {}),
        });
        generator.nextSegment();
        generator.nextSegment();
        const segment = generator.nextSegment();
        const hazards = segment.traps.filter((trap) => !aids.has(trap.kind)).length;
        if (finale) finaleHazards += hazards;
        else learningHazards += hazards;
      }
    }
    expect(learningHazards).toBeGreaterThan(0);
    expect(finaleHazards).toBeGreaterThan(learningHazards);
  });

  it('shares the two-segment pressure budget between handcrafted landmarks and random adventure sections', () => {
    for (const level of ADVENTURE_LEVELS) {
      for (const seed of seeds) {
        let streak = 0;
        for (const seg of adventure(level.world, level.stage, seed)) {
          streak = isDemanding(seg) ? streak + 1 : 0;
          expect(streak, `${level.id} seed=${seed} segment=${seg.index}`).toBeLessThanOrEqual(2);
        }
      }
    }
  });

  it('reserves recovery around complete 48m wall-switch landmarks without breaking either half', () => {
    for (const [world, stage, first] of [
      ['manor', 4, 7], ['caves', 4, 8], ['stakes', 4, 9],
    ] as const) {
      for (const seed of seeds) {
        const segments = adventure(world, stage, seed);
        expect(isRecovery(segments[first - 1]), `${world} seed=${seed} approach`).toBe(true);
        expect(isRecovery(segments[first + 2]), `${world} seed=${seed} landing`).toBe(true);
        for (const idx of [first, first + 1]) {
          expect(segments[idx].floor).toBe('gap_full');
          expect(segments[idx].hasLeftWall).toBe(true);
          expect(segments[idx].hasRightWall).toBe(true);
          expect(segments[idx].setPieceTitle).toBeTruthy();
        }
      }
    }
  });

  it('provides a real breather before the final adventure act while retaining the learning opening and final obstacles', () => {
    for (const level of ADVENTURE_LEVELS) {
      for (const seed of seeds) {
        const segments = adventure(level.world, level.stage, seed);
        const finish = segments.at(-1)!;
        expect(finish.isFinish, `${level.id} seed=${seed} finish`).toBe(true);
        expect(-finish.zStart).toBe(Math.ceil(level.lengthMeters / SEGMENT_LENGTH) * SEGMENT_LENGTH);
        expect(segments[0].traps).toHaveLength(0);
        expect(segments[1].floor).toBe('solid');
        expect(segments[1].traps.filter((trap) => !aids.has(trap.kind)).length).toBeLessThanOrEqual(1);
        const breather = segments.filter((seg) =>
          seg.index >= Math.floor(segments.length * 0.6) && seg.index < segments.length * 0.75);
        expect(breather.some(isRecovery), `${level.id} seed=${seed} before finale`).toBe(true);
        expect(segments.some((seg) =>
          seg.index >= segments.length * 0.75 && !seg.isFinish && !isRecovery(seg)),
        `${level.id} seed=${seed} finale`).toBe(true);
      }
    }
  });

  it('keeps every authored landmark, glider entrance and speed-aware passage deterministic across all stages', () => {
    for (const level of ADVENTURE_LEVELS) {
      for (const seed of seeds) {
        const segments = adventure(level.world, level.stage, seed);
        expect(adventure(level.world, level.stage, seed)).toEqual(segments);
        let previous: TrackSegmentSpec | undefined;
        for (const seg of segments) {
          const signature = buildSignatureSetPiece(level.world, level.stage, seg.index, seg.zStart, seg.hasRoof);
          if (signature && !seg.isFinish) {
            expect(seg.setPieceTitle).toBe(signature.setPieceTitle);
            // Existing timed-passage repairs can restore a partial bridge's landing strip.
            if (signature.floor === 'gap_full' || signature.floor === 'glider_chasm') {
              expect(seg.floor).toBe(signature.floor);
            }
            expect(seg.hasLeftWall).toBe(signature.hasLeftWall);
            expect(seg.hasRightWall).toBe(signature.hasRightWall);
          }
          if (seg.floor === 'glider_chasm') {
            expect(seg.traps.some((trap) => trap.kind === 'glider_gate' && trap.zOffset <= 3.2)).toBe(true);
            expect(previous!.floor).not.toBe('gap_full');
            expect(previous!.floor).not.toBe('glider_chasm');
            expect(hasFloorAtPosition(previous!, 0, previous!.length - 1)).toBe(true);
          }
          const speed = estimateCourseSpeed('adventure', level.world, level.stage, -seg.zStart + seg.length) * 1.24;
          expect(validateSegmentReachability(seg, speed), `${level.id}:${seg.index}`).toBe(true);
          if (previous) expect(validateTrackLaneTransitions([previous, seg], speed)).toBe(true);
          previous = seg;
        }
      }
    }
  });

  it('continues to cap pressure and supply real recovery as every endless world accelerates', () => {
    for (const world of ['manor', 'caves', 'stakes', 'trials'] as const) {
      for (const seed of seeds) {
        const generator = new TrackGenerator({ mode: 'endless', world, stage: 1, seed });
        let streak = 0;
        let recoveries = 0;
        for (let i = 0; i < 220; i++) {
          const seg = generator.nextSegment();
          streak = isDemanding(seg) ? streak + 1 : 0;
          const budget = i * SEGMENT_LENGTH >= 1000 ? 3 : 2;
          expect(streak, `${world} seed=${seed} segment=${i}`).toBeLessThanOrEqual(budget);
          if (i >= 4 && isRecovery(seg)) recoveries++;
        }
        expect(recoveries).toBeGreaterThanOrEqual(20);
      }
    }
  });
});
