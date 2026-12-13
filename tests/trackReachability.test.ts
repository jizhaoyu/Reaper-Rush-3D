import { describe, it, expect } from 'vitest';
import { POWERUP_META, TRACK_LANES, TRACK_WIDTH } from '../src/core/constants';
import { ADVENTURE_LEVELS, getAdventureLevel } from '../src/world/levelBlueprints';
import {
  TrackGenerator,
  hasFloorAtPosition,
  isPowerupPlacementSafe,
  validateSegmentReachability,
  validateTrackLaneTransitions,
  estimateCourseSpeed,
} from '../src/world/trackGenerator';
import type { TrackSegmentSpec, TrapKind, WorldId } from '../src/core/types';

describe('Adventure Blueprints & Track Reachability Validator', () => {
  it('rejects a rapid left-to-right lane reversal that has an opening at every individual row', () => {
    const seg: TrackSegmentSpec = {
      index: 0, world: 'manor', zStart: 0, length: 24, floor: 'solid',
      hasLeftWall: false, hasRightWall: false, hasRoof: false, coins: [],
      traps: [
        { id: 'a0', kind: 'guillotine', x: TRACK_LANES[1], y: 0, zOffset: 9, phase: 0 },
        { id: 'a1', kind: 'guillotine', x: TRACK_LANES[2], y: 0, zOffset: 9, phase: 0 },
        { id: 'b0', kind: 'guillotine', x: TRACK_LANES[0], y: 0, zOffset: 15, phase: 0 },
        { id: 'b1', kind: 'guillotine', x: TRACK_LANES[1], y: 0, zOffset: 15, phase: 0 },
      ],
    };
    expect(validateSegmentReachability(seg)).toBe(true);
    expect(validateSegmentReachability(seg, 30)).toBe(false);
    expect(validateSegmentReachability(seg, 4)).toBe(true);
  });

  it('preserves a fast straight safe lane instead of deleting every closely spaced obstacle row', () => {
    const seg: TrackSegmentSpec = {
      index: 0, world: 'manor', zStart: 0, length: 24, floor: 'solid',
      hasLeftWall: false, hasRightWall: false, hasRoof: false, coins: [],
      traps: [6, 12, 18].flatMap((zOffset) => [0, 2].map((li) => ({
        id: `t-${li}-${zOffset}`, kind: 'guillotine' as const,
        x: TRACK_LANES[li], y: 0, zOffset, phase: 0,
      }))),
    };
    expect(validateSegmentReachability(seg, 80)).toBe(true);
  });

  it('rejects full-width slide-to-jump changes before there is time to recover from a slide', () => {
    const seg: TrackSegmentSpec = {
      index: 0, world: 'manor', zStart: 0, length: 24, floor: 'solid',
      hasLeftWall: false, hasRightWall: false, hasRoof: false, coins: [],
      traps: [
        { id: 'beam', kind: 'low_beam', x: 0, y: 1.05, zOffset: 8, phase: 0 },
        ...TRACK_LANES.map((x, i) => ({
          id: `spike-${i}`, kind: 'spikes' as const, x, y: 0, zOffset: 17, phase: 0,
        })),
      ],
    };
    expect(validateSegmentReachability(seg, 30)).toBe(false);
    expect(validateSegmentReachability(seg, 9)).toBe(true);
  });

  it('keeps neighbouring generated corridors connected at their planned speed including deep endless tiers', () => {
    for (const world of ['manor', 'caves', 'stakes', 'trials'] as const) {
      const gen = new TrackGenerator({ mode: 'endless', world, stage: 1, seed: 7421 });
      let previous: TrackSegmentSpec | undefined;
      for (let i = 0; i < 220; i++) {
        const seg = gen.nextSegment();
        const speed = estimateCourseSpeed('endless', world, 1, -seg.zStart + seg.length) * 1.24;
        expect(validateSegmentReachability(seg, speed), `${world}:${i} timed passage`).toBe(true);
        if (previous) {
          expect(validateTrackLaneTransitions([previous, seg], speed), `${world}:${i} seam`).toBe(true);
        }
        previous = seg;
      }
    }
  });

  it('defines 50 distinct adventure levels (12 per classic world + 14 trials stages)', () => {
    expect(ADVENTURE_LEVELS.length).toBe(50);
    expect(TRACK_WIDTH).toBeGreaterThanOrEqual(10.5);
    const classicWorlds: WorldId[] = ['manor', 'caves', 'stakes'];
    for (const w of classicWorlds) {
      for (let stage = 1; stage <= 12; stage++) {
        const lvl = getAdventureLevel(w, stage);
        expect(lvl).toBeDefined();
        expect(lvl!.lengthMeters).toBeGreaterThanOrEqual(450);
        expect(lvl!.maxSpeed).toBeGreaterThan(lvl!.baseSpeed);
      }
    }

    // All 14 trials levels exist and each features a distinct obstacle profile.
    const trapProfiles = new Set<string>();
    for (let stage = 1; stage <= 14; stage++) {
      const lvl = getAdventureLevel('trials', stage);
      expect(lvl).toBeDefined();
      expect(lvl!.lengthMeters).toBeGreaterThanOrEqual(500);
      expect(lvl!.maxSpeed).toBeGreaterThan(lvl!.baseSpeed);
      trapProfiles.add([...lvl!.featuredTraps].sort().join(','));
    }
    expect(trapProfiles.size).toBe(14);
  });

  it('includes roofless open-air levels across all 3 worlds and alternates roofed/open zones in mixed stages', () => {
    // Stage 1 in manor & caves and all stakes stages are open-air (no roof)
    for (const [world, stage] of [
      ['manor', 1],
      ['manor', 4],
      ['caves', 1],
      ['caves', 4],
      ['stakes', 1],
    ] as const) {
      const gen = new TrackGenerator({ mode: 'adventure', world, stage });
      for (let i = 0; i < 8; i++) {
        const seg = gen.nextSegment();
        expect(seg.hasRoof).toBe(false);
      }
    }

    // Vaulted stages use tall roofed architecture on main segments
    const vaultedGen = new TrackGenerator({ mode: 'adventure', world: 'manor', stage: 3 });
    expect(vaultedGen.nextSegment().hasRoof).toBe(true);

    // Mixed stages transition between open-air and tall vaulted zones
    const mixedGen = new TrackGenerator({ mode: 'adventure', world: 'manor', stage: 2 });
    const flags = Array.from({ length: 8 }, () => mixedGen.nextSegment().hasRoof);
    expect(flags.some((f) => !f)).toBe(true);
    expect(flags.some((f) => f)).toBe(true);
  });

  it('flags an impossible full-row lethal blockade as unreachable and repairs it', () => {
    const impossible: TrackSegmentSpec = {
      index: 4,
      world: 'manor',
      zStart: -96,
      length: 24,
      floor: 'solid',
      hasLeftWall: false,
      hasRightWall: false,
      hasRoof: false,
      traps: [
        { id: 't1', kind: 'sawblade', x: TRACK_LANES[0], y: 1.0, zOffset: 12, phase: 0 },
        { id: 't2', kind: 'sawblade', x: TRACK_LANES[1], y: 1.0, zOffset: 12, phase: 0 },
        { id: 't3', kind: 'sawblade', x: TRACK_LANES[2], y: 1.0, zOffset: 12, phase: 0 },
      ],
      coins: [],
    };
    expect(validateSegmentReachability(impossible)).toBe(false);
  });

  it('generates 160 endless segments across all 4 worlds with geometric passages and aligned floor cuts', () => {
    const worlds: WorldId[] = ['manor', 'caves', 'stakes', 'trials'];
    for (const w of worlds) {
      const gen = new TrackGenerator({ mode: 'endless', world: w, stage: 1, seed: 1337 });
      for (let i = 0; i < 40; i++) {
        const seg = gen.nextSegment();
        expect(validateSegmentReachability(seg)).toBe(true);
        if (seg.floor === 'gap_left') {
          expect(hasFloorAtPosition(seg, TRACK_LANES[0], 12)).toBe(false);
          expect(hasFloorAtPosition(seg, TRACK_LANES[1], 12)).toBe(true);
        }
        if (seg.floor === 'narrow_center') {
          expect(hasFloorAtPosition(seg, TRACK_LANES[1], 12)).toBe(true);
          expect(hasFloorAtPosition(seg, TRACK_LANES[0], 12)).toBe(false);
        }
      }
    }
  });

  it('produces a deterministic finish portal segment at the target length in adventure mode', () => {
    const gen = new TrackGenerator({ mode: 'adventure', world: 'stakes', stage: 3, seed: 703 });
    let foundFinish = false;
    for (let i = 0; i < 60; i++) {
      const seg = gen.nextSegment();
      expect(validateSegmentReachability(seg)).toBe(true);
      if (seg.isFinish) {
        foundFinish = true;
        break;
      }
    }
    expect(foundFinish).toBe(true);
  });

  it('validates geometric passages across all adventure stages and preserves each stage’s signature set-pieces', () => {
    for (const lvl of ADVENTURE_LEVELS) {
      const gen = new TrackGenerator({ mode: 'adventure', world: lvl.world, stage: lvl.stage, seed: lvl.seed });
      let foundFinish = false;
      let setPieceCount = 0;
      for (let i = 0; i < 80; i++) {
        const seg = gen.nextSegment();
        expect(validateSegmentReachability(seg)).toBe(true);
        if (seg.setPieceTitle) setPieceCount++;
        if (seg.isFinish) {
          foundFinish = true;
          break;
        }
      }
      expect(foundFinish).toBe(true);
      expect(setPieceCount).toBeGreaterThanOrEqual(3);
    }
  });

  it('strictly honors roofMode across all stages and pairs vaulted corridors with enclosed walls', () => {
    for (const lvl of ADVENTURE_LEVELS) {
      const gen = new TrackGenerator({ mode: 'adventure', world: lvl.world, stage: lvl.stage, seed: lvl.seed });
      let sawOpen = false;
      let sawVaulted = false;
      let gatehouseCount = 0;
      let viaductCount = 0;
      let prevGatehouse = false;

      for (let i = 0; i < 80; i++) {
        const seg = gen.nextSegment();
        if (seg.isFinish) break;

        if (lvl.roofMode === 'open') {
          expect(seg.hasRoof).toBe(false);
        } else if (lvl.roofMode === 'vaulted') {
          expect(seg.hasRoof).toBe(true);
        }

        if (seg.hasRoof) {
          sawVaulted = true;
          expect(seg.hasLeftWall).toBe(true);
          expect(seg.hasRightWall).toBe(true);
        } else {
          sawOpen = true;
          if (!seg.hasLeftWall && !seg.hasRightWall) {
            viaductCount++;
          }
        }

        if (seg.isGatehouse) {
          gatehouseCount++;
          expect(prevGatehouse).toBe(false);
        }
        prevGatehouse = Boolean(seg.isGatehouse);
      }

      if (lvl.roofMode === 'mixed') {
        expect(sawOpen).toBe(true);
        expect(sawVaulted).toBe(true);
      }
      if (lvl.roofMode !== 'vaulted') {
        expect(viaductCount).toBeGreaterThanOrEqual(2);
      }
      expect(gatehouseCount).toBeGreaterThanOrEqual(2);
    }

    // Endless mode across all 4 worlds maintains dramatic open viaduct vs vaulted vs gatehouse pacing
    for (const world of ['manor', 'caves', 'stakes', 'trials'] as const) {
      const endless = new TrackGenerator({ mode: 'endless', world, stage: 1, seed: 2026 });
      let viaducts = 0;
      let gatehouses = 0;
      let prevGatehouse = false;
      let prevChasm = false;
      let prevRoof: boolean | null = null;
      for (let i = 0; i < 30; i++) {
        const seg = endless.nextSegment();
        expect(validateSegmentReachability(seg)).toBe(true);
        if (seg.hasRoof) {
          expect(seg.hasLeftWall).toBe(true);
          expect(seg.hasRightWall).toBe(true);
        } else if (!seg.hasLeftWall && !seg.hasRightWall) {
          viaducts++;
        }
        const rendersGatehouse = Boolean(seg.isGatehouse) || (prevRoof !== null && prevRoof !== seg.hasRoof);
        if (rendersGatehouse) {
          gatehouses++;
          expect(prevGatehouse).toBe(false);
        }
        const isChasm = seg.floor === 'gap_full' || seg.floor === 'glider_chasm';
        if (isChasm) {
          expect(prevChasm).toBe(false);
        }
        prevChasm = isChasm;
        prevGatehouse = rendersGatehouse;
        prevRoof = seg.hasRoof;
      }
      expect(viaducts).toBeGreaterThanOrEqual(4);
      expect(gatehouses).toBeGreaterThanOrEqual(3);
    }
  });

  it('generates distinct randomized obstacle layouts across different seeds and emits jump_pad & powerup segments', () => {
    const g1 = new TrackGenerator({ mode: 'endless', world: 'manor', stage: 1, seed: 1001 });
    const g2 = new TrackGenerator({ mode: 'endless', world: 'manor', stage: 1, seed: 9009 });
    const segs1 = Array.from({ length: 18 }, () => g1.nextSegment());
    const segs2 = Array.from({ length: 18 }, () => g2.nextSegment());
    const sig = (segs: typeof segs1) => segs.map((s) => `${s.floor}:${s.traps.map((t) => t.kind).join(',')}`).join('|');
    expect(sig(segs1)).not.toBe(sig(segs2));
    expect([...segs1, ...segs2].some((s) => s.traps.some((t) => t.kind === 'jump_pad'))).toBe(true);
    expect([...segs1, ...segs2].some((s) => (s.powerups?.length ?? 0) > 0)).toBe(true);
  });

  it('flags impossible low_beam + ground spikes overlap on all lanes as unreachable', () => {
    const conflict: TrackSegmentSpec = {
      index: 5,
      world: 'manor',
      zStart: -120,
      length: 24,
      floor: 'solid',
      hasLeftWall: false,
      hasRightWall: false,
      hasRoof: false,
      traps: [
        { id: 'lb', kind: 'low_beam', x: 0, y: 1.05, zOffset: 10, phase: 0 },
        { id: 'sp0', kind: 'spikes', x: TRACK_LANES[0], y: 0, zOffset: 10, phase: 0 },
        { id: 'sp1', kind: 'spikes', x: TRACK_LANES[1], y: 0, zOffset: 10, phase: 0 },
        { id: 'sp2', kind: 'spikes', x: TRACK_LANES[2], y: 0, zOffset: 10, phase: 0 },
      ],
      coins: [],
    };
    expect(validateSegmentReachability(conflict)).toBe(false);
  });

  it('never places back-to-back glider_chasm segments and respects early stage trap progression', () => {
    // Check all 15 adventure stages for no consecutive glider_chasm and clean stage-1 trap filtering
    for (const lvl of ADVENTURE_LEVELS) {
      const gen = new TrackGenerator({ mode: 'adventure', world: lvl.world, stage: lvl.stage, seed: lvl.seed });
      let prevFloor: string = 'solid';
      for (let i = 0; i < 60; i++) {
        const seg = gen.nextSegment();
        if (seg.floor === 'glider_chasm') {
          expect(prevFloor).not.toBe('glider_chasm');
          expect(prevFloor).not.toBe('gap_full');
        }
        if (lvl.stage === 1 && !seg.setPieceTitle) {
          for (const t of seg.traps) {
            if (lvl.world === 'manor') {
              expect(['mace', 'barrel', 'rolling_boulder', 'crossbow']).not.toContain(t.kind);
            }
            if (lvl.world === 'caves') {
              expect(['rolling_boulder', 'stalactite', 'mace', 'crossbow']).not.toContain(t.kind);
            }
          }
        }
        prevFloor = seg.floor;
        if (seg.isFinish) break;
      }
    }
  });

  it('keeps coin sightlines out of ground hazards and places powerup orbs on fair reachable paths', () => {
    const worlds: WorldId[] = ['manor', 'caves', 'stakes'];
    const allSegs: TrackSegmentSpec[] = [];

    for (const w of worlds) {
      const endless = new TrackGenerator({ mode: 'endless', world: w, stage: 1, seed: 4242 });
      for (let i = 0; i < 40; i++) {
        allSegs.push(endless.nextSegment());
      }
    }
    for (const lvl of ADVENTURE_LEVELS) {
      const gen = new TrackGenerator({ mode: 'adventure', world: lvl.world, stage: lvl.stage, seed: lvl.seed });
      for (let i = 0; i < 60; i++) {
        const s = gen.nextSegment();
        allSegs.push(s);
        if (s.isFinish) break;
      }
    }

    for (const seg of allSegs) {
      for (const c of seg.coins) {
        // Low-hanging coins (< 1.3m) must not sit inside lethal/stumble ground hazards
        if (c.y < 1.3) {
          const buriedInTrap = seg.traps.some(
            (t) =>
              (t.kind === 'spikes' ||
                t.kind === 'flame_vent' ||
                t.kind === 'beartrap' ||
                t.kind === 'barrel' ||
                t.kind === 'stumble_crate') &&
              Math.abs(t.x - c.x) < 1.1 &&
              Math.abs(t.zOffset - c.zOffset) < 1.2
          );
          expect(buriedInTrap).toBe(false);
        }
      }

      for (const pw of seg.powerups ?? []) {
        expect(isPowerupPlacementSafe(seg, pw)).toBe(true);
        const hasJumpPad = seg.traps.some((t) => t.kind === 'jump_pad');
        const onFloor = hasFloorAtPosition(seg, pw.x, pw.zOffset);
        const onLeftWall = seg.hasLeftWall && pw.x < -4.5;
        const onRightWall = seg.hasRightWall && pw.x > 4.5;
        expect(onFloor || onLeftWall || onRightWall || hasJumpPad).toBe(true);

        if (pw.y < 2.2) {
          const blockedAtOrb = seg.traps.some(
            (t) =>
              t.kind !== 'boost_pad' &&
              t.kind !== 'jump_pad' &&
              t.kind !== 'glider_gate' &&
              t.kind !== 'low_beam' &&
              Math.abs(t.x - pw.x) < 1.4 &&
              Math.abs(t.zOffset - pw.zOffset) < 2.0
          );
          expect(blockedAtOrb).toBe(false);
        }
      }
    }
  });

  it('guarantees fair rhythmic openings (idx 0..1) and seam-safe traps across all stages & 4 Endless worlds', () => {
    const fatalTraps = new Set<TrapKind>([
      'sawblade',
      'mace',
      'spikes',
      'falling_ceiling',
      'flame_vent',
      'rolling_boulder',
      'stalactite',
      'crossbow',
      'guillotine',
      'wall_spike',
      'laser_bar',
      'spiked_roller',
    ]);

    const checkRunOpeningAndSeams = (gen: TrackGenerator, maxSegs: number) => {
      const seg0 = gen.nextSegment();
      expect(seg0.index).toBe(0);
      expect(seg0.floor).toBe('solid');
      expect(seg0.traps.length).toBe(0);
      expect(seg0.coins.length).toBeGreaterThanOrEqual(4);

      const seg1 = gen.nextSegment();
      expect(seg1.index).toBe(1);
      expect(seg1.floor).toBe('solid');
      expect(seg1.coins.length).toBeGreaterThanOrEqual(4);
      for (const t of seg1.traps) {
        expect(t.zOffset).toBeGreaterThanOrEqual(8.0);
        expect(fatalTraps.has(t.kind)).toBe(false);
      }

      for (let i = 2; i < maxSegs; i++) {
        const seg = gen.nextSegment();
        expect(validateSegmentReachability(seg)).toBe(true);
        for (const t of seg.traps) {
          if (fatalTraps.has(t.kind)) {
            expect(t.zOffset).toBeGreaterThanOrEqual(5.5);
          }
          if (t.kind === 'rolling_boulder') {
            expect(t.zOffset).toBeGreaterThanOrEqual(10.0);
          }
        }
        if (seg.isFinish) break;
      }
    };

    for (const lvl of ADVENTURE_LEVELS) {
      checkRunOpeningAndSeams(
        new TrackGenerator({ mode: 'adventure', world: lvl.world, stage: lvl.stage, seed: lvl.seed }),
        80
      );
    }

    const worlds: WorldId[] = ['manor', 'caves', 'stakes', 'trials'];
    for (const w of worlds) {
      for (const seed of [101, 2026, 7777]) {
        checkRunOpeningAndSeams(new TrackGenerator({ mode: 'endless', world: w, stage: 1, seed }), 30);
      }
    }
  });

  it('showcases each Trials stage signature mechanic crisply early and maintains >=3 signature set-pieces', () => {
    const expectedEarlyTraps: Record<number, TrapKind[]> = {
      1: ['guillotine'],
      2: ['wall_spike'],
      3: ['laser_bar'],
      4: ['spiked_roller'],
      5: ['flame_vent', 'rolling_boulder', 'stalactite', 'spiked_roller'],
      6: ['glider_gate', 'wall_spike'],
      7: ['guillotine', 'laser_bar', 'spiked_roller'],
    };

    for (let stage = 1; stage <= 7; stage++) {
      const lvl = getAdventureLevel('trials', stage)!;
      const gen = new TrackGenerator({ mode: 'adventure', world: 'trials', stage, seed: lvl.seed });
      const segs: TrackSegmentSpec[] = [];
      for (let i = 0; i < 80; i++) {
        const s = gen.nextSegment();
        segs.push(s);
        if (s.isFinish) break;
      }

      const setPieces = segs.filter((s) => Boolean(s.setPieceTitle));
      expect(setPieces.length).toBeGreaterThanOrEqual(3);

      // Early showcase within the first 4 segments (idx <= 3)
      const earlyTraps = new Set(segs.slice(0, 4).flatMap((s) => s.traps.map((t) => t.kind)));
      for (const reqTrap of expectedEarlyTraps[stage]) {
        expect(earlyTraps.has(reqTrap)).toBe(true);
      }

      // Signature traps across the full stage include every featured hazard
      const allStageTraps = new Set(segs.flatMap((s) => s.traps.map((t) => t.kind)));
      for (const reqTrap of expectedEarlyTraps[stage]) {
        expect(allStageTraps.has(reqTrap)).toBe(true);
      }
    }
  });

  it('guides Fred cleanly past laser_bar hubs, glider_gates, spiked_rollers, and deep Endless 80-segment runs with safe powerups & breathers', () => {
    const checkSightlinesAndPowerups = (segs: TrackSegmentSpec[]) => {
      for (const seg of segs) {
        expect(validateSegmentReachability(seg)).toBe(true);

        // No coin baits directly inside a laser_bar 2.35m central totem hub unless vaulted high above via jump_pad
        const hasJumpPad = seg.traps.some((t) => t.kind === 'jump_pad');
        for (const t of seg.traps) {
          if (t.kind === 'laser_bar') {
            for (const c of seg.coins) {
              if (Math.abs(c.x - t.x) < 0.7 && Math.abs(c.zOffset - t.zOffset) < 0.8) {
                expect(hasJumpPad && c.y >= 3.2).toBe(true);
              }
            }
          }
          if (t.kind === 'spiked_roller') {
            const hasJumpCoinOverRoller = seg.coins.some(
              (c) => Math.abs(c.zOffset - t.zOffset) <= 1.5 && c.y >= 2.1
            );
            expect(hasJumpCoinOverRoller).toBe(true);
          }
          if (t.kind === 'wall_spike') {
            const wallSideX = t.x < 0 ? -5.95 : 5.95;
            for (const c of seg.coins) {
              const hitsWallSpike =
                Math.abs(c.x - wallSideX) < 1.05 &&
                Math.abs(c.y - t.y) < 0.92 &&
                Math.abs(c.zOffset - t.zOffset) < 1.08;
              expect(hitsWallSpike).toBe(false);
            }
          }
          if (t.kind === 'crossbow') {
            for (const c of seg.coins) {
              if (Math.abs(c.x) < 4.5 && Math.abs(c.zOffset - t.zOffset) < 0.9) {
                // Ground-lane coins near a crossbow bolt (y=1.15..1.50) must cue either slide (< 0.72) or jump (>= 1.65)
                expect(c.y <= 0.72 || c.y >= 1.65).toBe(true);
              }
            }
          }
          if (t.kind === 'guillotine') {
            for (const c of seg.coins) {
              const insideGuillotine =
                Math.abs(c.x - t.x) < 1.1 && Math.abs(c.zOffset - t.zOffset) < 0.7 && c.y < 2.6;
              expect(insideGuillotine).toBe(false);
            }
          }
        }

        if (seg.floor === 'glider_chasm') {
          expect(seg.coins.length).toBeGreaterThanOrEqual(5);
          const minZ = Math.min(...seg.coins.map((c) => c.zOffset));
          expect(minZ).toBeLessThanOrEqual(3.5);
        }

        for (const pw of seg.powerups ?? []) {
          expect(isPowerupPlacementSafe(seg, pw)).toBe(true);
        }
      }
    };

    for (const lvl of ADVENTURE_LEVELS) {
      const gen = new TrackGenerator({ mode: 'adventure', world: lvl.world, stage: lvl.stage, seed: lvl.seed });
      const segs: TrackSegmentSpec[] = [];
      for (let i = 0; i < 80; i++) {
        const s = gen.nextSegment();
        segs.push(s);
        if (s.isFinish) break;
      }
      checkSightlinesAndPowerups(segs);
    }

    const worlds: WorldId[] = ['manor', 'caves', 'stakes', 'trials'];
    const spawnedKinds = new Set<string>();
    for (const w of worlds) {
      for (const seed of [1001, 2026, 8888]) {
        const endless = new TrackGenerator({ mode: 'endless', world: w, stage: 1, seed });
        const segs = Array.from({ length: 110 }, () => endless.nextSegment());
        checkSightlinesAndPowerups(segs);
        for (const s of segs) {
          for (const pw of s.powerups ?? []) {
            spawnedKinds.add(pw.kind);
          }
        }

        // Verify rhythmic breather segments continue cleanly even at Tier 5+ deep Endless
        const breatherCount = segs.filter(
          (s) =>
            s.index >= 4 &&
            s.floor === 'solid' &&
            s.traps.every((t) => t.kind === 'boost_pad' || t.kind === 'stumble_crate')
        ).length;
        expect(breatherCount).toBeGreaterThanOrEqual(8);
      }
    }

    expect(spawnedKinds).toEqual(new Set(Object.keys(POWERUP_META)));
  });
});
