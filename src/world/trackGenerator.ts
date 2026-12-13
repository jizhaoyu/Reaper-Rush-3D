import { ENDLESS_SPEED_PROFILE, PHYSICS, PLAYER_MAX_X, SEGMENT_LENGTH, TRACK_HALF_WIDTH, TRACK_LANES } from '../core/constants';
import type {
  CoinPlacement,
  FloorPattern,
  GameMode,
  PowerupKind,
  PowerupPlacement,
  RoofMode,
  TrackSegmentSpec,
  TrapKind,
  TrapPlacement,
  WorldId,
} from '../core/types';
import { getAdventureLevel } from './levelBlueprints';
import { buildSignatureSetPiece } from './levelSetPieces';

/** Shared floor-cut boundaries (derived from expanded TRACK_WIDTH = 13.0m) used by both physics & renderer */
export const FLOOR_CUTS = {
  LIP_LENGTH: 3.2,
  SIDE_GAP_EDGE: 2.05, // gap_left has floor for x > -2.05; gap_right has floor for x < +2.05
  CENTER_GAP_HALF: 2.15, // gap_center leaves open chasm for |x| < 2.15
  NARROW_CENTER_HALF: 2.35, // narrow_center bridge covers |x| <= 2.35 (4.7m wide)
} as const;

class SeededRng {
  private s: number;
  constructor(seed: number) {
    this.s = seed >>> 0 || 1;
  }
  next(): number {
    let t = (this.s += 0x6d2b79f5);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }
  int(min: number, max: number): number {
    return min + Math.floor(this.next() * (max - min + 1));
  }
  pick<T>(arr: readonly T[]): T {
    return arr[Math.floor(this.next() * arr.length)];
  }
}

export interface GeneratorOptions {
  mode: GameMode;
  world: WorldId;
  stage: number;
  seed?: number;
  /** Adventure-only length in [24, 10000]m, floored to an integer; invalid values keep the blueprint. */
  targetLengthMeters?: number;
}

type SegmentArchetype =
  | 'spring_vault'
  | 'sky_trampoline_chain'
  | 'wall_zigzag_canyon'
  | 'gauntlet_weave'
  | 'high_low_rhythm'
  | 'pendulum_alley'
  | 'crossbow_corridor'
  | 'crusher_run'
  | 'boulder_avalanche'
  | 'flame_rhythm'
  | 'split_bridge'
  | 'narrow_ridge'
  | 'chasm_wallrun'
  | 'barrel_chaos'
  | 'fortress_slalom'
  | 'guillotine_gauntlet'
  | 'wall_spike_zigzag'
  | 'laser_crossfire'
  | 'roller_crush'
  | 'recovery_run';

const WORLD_TRAP_POOL: Record<WorldId, TrapKind[]> = {
  manor: ['sawblade', 'mace', 'spikes', 'falling_ceiling', 'barrel', 'low_beam', 'jump_pad', 'boost_pad', 'stumble_crate'],
  caves: ['flame_vent', 'rolling_boulder', 'stalactite', 'beartrap', 'barrel', 'low_beam', 'jump_pad', 'boost_pad', 'stumble_crate'],
  stakes: ['crossbow', 'sawblade', 'mace', 'low_beam', 'spikes', 'barrel', 'jump_pad', 'boost_pad', 'stumble_crate'],
  trials: ['guillotine', 'wall_spike', 'laser_bar', 'spiked_roller', 'sawblade', 'mace', 'spikes', 'crossbow', 'jump_pad', 'boost_pad'],
};

interface LanePassageState {
  distance: number;
  lanes: number[];
}

interface LanePassageResult {
  state: LanePassageState;
  blockedOffset?: number;
}

interface ActionPassageState {
  distance: number;
  action: 'slide' | 'jump';
}

function traceActionPassage(seg: TrackSegmentSpec, speed: number, entry?: ActionPassageState): {
  state?: ActionPassageState;
  blockedOffset?: number;
} {
  if (seg.floor === 'gap_full' || seg.floor === 'glider_chasm' || seg.isFinish) return {};
  const offsets = [...new Set(seg.traps.map((t) => t.zOffset))].sort((a, b) => a - b);
  let state = entry;
  for (const offset of offsets) {
    const row = seg.traps.filter((t) => Math.abs(t.zOffset - offset) < 0.2);
    const requiresSlide = row.some((t) => t.kind === 'low_beam' || t.kind === 'crossbow');
    const floorLanes = TRACK_LANES.filter((x) => hasFloorAtPosition(seg, x, offset));
    const requiresJump = row.some((t) => t.kind === 'spiked_roller') ||
      (floorLanes.length > 0 && floorLanes.every((x) => row.some((t) =>
        (t.kind === 'spikes' || t.kind === 'flame_vent' || t.kind === 'beartrap' || t.kind === 'stumble_crate' || t.kind === 'jump_pad') &&
        Math.abs(t.x - x) < (t.span ?? 1.4)
      )));
    if (!requiresSlide && !requiresJump) continue;
    if (requiresSlide && requiresJump) return { state, blockedOffset: offset };
    const action = requiresSlide ? 'slide' as const : 'jump' as const;
    const distance = -seg.zStart + offset;
    if (state && state.action !== action) {
      const recoveryTime = state.action === 'slide' ? PHYSICS.SLIDE_DURATION + 0.1 : 0.82;
      if ((distance - state.distance - 1.8) / Math.max(1, speed) < recoveryTime) {
        return { state, blockedOffset: offset };
      }
    }
    state = { distance, action };
  }
  return { state };
}

const LANE_BLOCKERS = new Set<TrapKind>([
  'sawblade', 'mace', 'falling_ceiling', 'rolling_boulder', 'stalactite', 'guillotine', 'laser_bar',
]);

const PRESSURE_TRAPS = new Set<TrapKind>([
  'guillotine', 'wall_spike', 'laser_bar', 'spiked_roller',
  'rolling_boulder', 'falling_ceiling', 'stalactite',
]);

/** Count the demands players actually receive, regardless of the segment's source. */
function isHighPressureSegment(seg: TrackSegmentSpec): boolean {
  if (seg.isFinish) return false;
  if (seg.floor !== 'solid') return true;
  const hazards = seg.traps.filter((t) =>
    t.kind !== 'boost_pad' && t.kind !== 'jump_pad' && t.kind !== 'glider_gate' && t.kind !== 'stumble_crate');
  return hazards.some((t) => PRESSURE_TRAPS.has(t.kind)) || hazards.length >= 4 ||
    new Set(hazards.map((t) => t.zOffset)).size >= 3;
}

/** Baseline speed at this point in the course, using the same progression as ParkourPhysics. */
export function estimateCourseSpeed(mode: GameMode, world: WorldId, stage: number, distance: number): number {
  const lvl = mode === 'adventure' ? getAdventureLevel(world, stage) : undefined;
  const profile = ENDLESS_SPEED_PROFILE[world];
  const base = lvl?.baseSpeed ?? profile.base;
  const max = lvl?.maxSpeed ?? profile.max;
  const progress = mode === 'endless'
    ? 1 - Math.exp(-distance / PHYSICS.ENDLESS_RAMP_DISTANCE)
    : Math.min(1, distance / 2200);
  const excess = mode === 'endless' ? Math.pow(Math.max(0, distance - 750) / 260, 0.72) * 1.45 : 0;
  return base + (max - base) * progress + excess;
}

/**
 * Conservative lane-route check, including steering time and a small reaction allowance.
 * Moving traps use their placement lane; their live phase and airborne manoeuvres are not simulated.
 * Wall-only/glider chasms retain their separate geometric checks below.
 */
function traceLanePassage(
  seg: TrackSegmentSpec,
  speed: number,
  entry: LanePassageState = { distance: -seg.zStart, lanes: [0, 1, 2] }
): LanePassageResult {
  if (seg.floor === 'gap_full' || seg.floor === 'glider_chasm' || seg.isFinish) {
    return { state: { distance: -seg.zStart + seg.length, lanes: [0, 1, 2] } };
  }
  const blockerRows = seg.traps.filter((t) => LANE_BLOCKERS.has(t.kind));
  const offsets = [...new Set(blockerRows.map((t) => t.zOffset))];
  if (seg.floor !== 'solid') {
    offsets.push(FLOOR_CUTS.LIP_LENGTH + 0.1, seg.length - FLOOR_CUTS.LIP_LENGTH - 0.1);
  }
  offsets.sort((a, b) => a - b);
  let state = entry;
  const agility = speed > 18 ? 1 + Math.min(1.5, (speed - 18) * 0.032) : 1;
  const accel = PHYSICS.LATERAL_ACCEL * agility;
  const maxLateral = PHYSICS.LATERAL_MAX_SPEED * agility;
  for (const offset of offsets) {
    const safe = [0, 1, 2].filter((lane) => {
      if (!hasFloorAtPosition(seg, TRACK_LANES[lane], offset)) return false;
      return !blockerRows.some((t) =>
        Math.abs(t.zOffset - offset) < 1.4 &&
        Math.abs(t.x - TRACK_LANES[lane]) < (t.kind === 'laser_bar' ? 0.85 : t.span ?? 1.55)
      );
    });
    // Unconstrained rows must not erase accumulated steering time through open space.
    if (safe.length === 3) continue;
    const distance = -seg.zStart + offset;
    const travelTime = Math.max(0, distance - state.distance - 1.8) / Math.max(1, speed);
    const lanes = safe.filter((dest) => state.lanes.some((source) => {
      if (source === dest) return true;
      // A split bridge's two side lanes cannot be connected by a grounded cross-chasm move.
      if (seg.floor === 'gap_center' && source !== 1 && dest !== 1 &&
          state.distance >= -seg.zStart + FLOOR_CUTS.LIP_LENGTH) return false;
      const dx = Math.abs(TRACK_LANES[dest] - TRACK_LANES[source]);
      // Rest-to-rest steering includes braking; this avoids assuming instant direction reversals.
      const accelerationDistance = maxLateral * maxLateral / accel;
      const steeringTime = dx <= accelerationDistance
        ? 2 * Math.sqrt(dx / accel)
        : dx / maxLateral + maxLateral / accel;
      return travelTime >= 0.14 + steeringTime;
    }));
    if (lanes.length === 0) return { state, blockedOffset: offset };
    state = { distance, lanes };
  }
  return { state };
}

/** Check static lane continuity through adjacent segments at a given forward speed. */
export function validateTrackLaneTransitions(segments: readonly TrackSegmentSpec[], forwardSpeed: number): boolean {
  if (segments.length === 0) return true;
  let state: LanePassageState = { distance: -segments[0].zStart, lanes: [0, 1, 2] };
  let actionState: ActionPassageState | undefined;
  for (const seg of segments) {
    const result = traceLanePassage(seg, forwardSpeed, state);
    if (result.blockedOffset !== undefined) return false;
    state = result.state;
    const actions = traceActionPassage(seg, forwardSpeed, actionState);
    if (actions.blockedOffset !== undefined) return false;
    actionState = actions.state;
  }
  return true;
}

/**
 * Check geometric passage conflicts, optionally adding conservative steering/action timing.
 * This does not simulate live trap phases or prove a full airborne physics trajectory.
 */
export function validateSegmentReachability(seg: TrackSegmentSpec, forwardSpeed?: number): boolean {
  if (seg.isFinish) return true;

  if (seg.floor === 'glider_chasm') {
    return seg.traps.some((t) => t.kind === 'glider_gate' && t.zOffset <= 5);
  }

  const hasEntryJumpPad = seg.traps.some(
    (t) => t.kind === 'jump_pad' && t.zOffset <= 4.5 && hasFloorAtPosition(seg, t.x, t.zOffset)
  );
  if (seg.floor === 'gap_full' && !seg.hasLeftWall && !seg.hasRightWall && !hasEntryJumpPad) {
    return false;
  }

  const laneFloorOk = [true, true, true];
  if (seg.floor === 'gap_left') laneFloorOk[0] = false;
  if (seg.floor === 'gap_center') laneFloorOk[1] = false;
  if (seg.floor === 'gap_right') laneFloorOk[2] = false;
  if (seg.floor === 'narrow_center') {
    laneFloorOk[0] = false;
    laneFloorOk[2] = false;
  }

  for (let z = 2; z <= seg.length - 2; z += 1.5) {
    const sliceTraps = seg.traps.filter((t) => Math.abs(t.zOffset - z) < 2.2);
    if (sliceTraps.length === 0) continue;

    // On wall-only chasms without a jump pad, ensure wall_spike never seals off every reachable wall simultaneously
    if (seg.floor === 'gap_full' && !hasEntryJumpPad) {
      const leftWallBlockedMid =
        !seg.hasLeftWall ||
        sliceTraps.some((t) => t.kind === 'wall_spike' && t.x < 0 && t.y > 2.0 && t.y < 3.3);
      const rightWallBlockedMid =
        !seg.hasRightWall ||
        sliceTraps.some((t) => t.kind === 'wall_spike' && t.x > 0 && t.y > 2.0 && t.y < 3.3);
      if (leftWallBlockedMid && rightWallBlockedMid) {
        return false;
      }
    }

    // If a grounded jump_pad sits 1.5..10.5m before this slice, Fred can cleanly vault over floor traps!
    const hasUpstreamJumpPad = seg.traps.some(
      (t) =>
        t.kind === 'jump_pad' &&
        t.zOffset < z - 1.5 &&
        t.zOffset > z - 10.5 &&
        hasFloorAtPosition(seg, t.x, t.zOffset)
    );
    if (hasUpstreamJumpPad) continue;

    const hasLowBeamOverlap = sliceTraps.some(
      (t) => t.kind === 'low_beam' && Math.abs(t.zOffset - z) < 1.5
    );
    const hasCrossbowOverlap = sliceTraps.some(
      (t) => t.kind === 'crossbow' && Math.abs(t.zOffset - z) < 1.4
    );

    let anyLanePassable = false;
    for (let li = 0; li < 3; li++) {
      const canUseLane =
        laneFloorOk[li] ||
        (li === 0 && seg.hasLeftWall) ||
        (li === 2 && seg.hasRightWall);
      if (!canUseLane) continue;

      const lx = TRACK_LANES[li];
      let blockedUnavoidably = false;
      for (const trap of sliceTraps) {
        if (
          trap.kind === 'boost_pad' ||
          trap.kind === 'jump_pad' ||
          trap.kind === 'glider_gate' ||
          trap.kind === 'stumble_crate' ||
          trap.kind === 'low_beam' ||
          trap.kind === 'beartrap' ||
          trap.kind === 'barrel' ||
          trap.kind === 'crossbow' ||
          trap.kind === 'wall_spike'
        ) {
          continue;
        }
        // Spiked roller sweeps across all lanes at y <= 0.96m, conflicting with low_beam or crossbow at the same Z
        if (trap.kind === 'spiked_roller') {
          if ((hasLowBeamOverlap || hasCrossbowOverlap) && Math.abs(trap.zOffset - z) < 1.5) {
            blockedUnavoidably = true;
            break;
          }
          continue;
        }
        // Laser bar central totem hub (2.35m) blocks its core column; rotating beam conflicts with low_beam
        if (trap.kind === 'laser_bar') {
          const distHub = Math.abs(trap.x - lx);
          if (distHub < 0.85 || (hasLowBeamOverlap && distHub < 2.55 && Math.abs(trap.zOffset - z) < 1.5)) {
            blockedUnavoidably = true;
            break;
          }
          continue;
        }
        // Low beam or crossbow + ground hazard at the exact same z slice creates an impossible slide+jump conflict
        if (
          (hasLowBeamOverlap || hasCrossbowOverlap) &&
          (trap.kind === 'spikes' || trap.kind === 'flame_vent') &&
          Math.abs(trap.zOffset - z) < 1.5 &&
          Math.abs(trap.x - lx) < (trap.span ?? 1.4)
        ) {
          blockedUnavoidably = true;
          break;
        }

        const isFullHeightBlocker =
          trap.kind === 'sawblade' ||
          trap.kind === 'mace' ||
          trap.kind === 'falling_ceiling' ||
          trap.kind === 'rolling_boulder' ||
          trap.kind === 'stalactite' ||
          trap.kind === 'guillotine';

        if (!isFullHeightBlocker) continue;
        const hitRadius = trap.span ?? 1.55;
        if (Math.abs(trap.x - lx) < hitRadius) {
          blockedUnavoidably = true;
          break;
        }
      }

      if (!blockedUnavoidably) {
        anyLanePassable = true;
        break;
      }
    }

    if (!anyLanePassable) {
      return false;
    }
  }

  return forwardSpeed === undefined ||
    (traceLanePassage(seg, forwardSpeed).blockedOffset === undefined &&
      traceActionPassage(seg, forwardSpeed).blockedOffset === undefined);
}

export function isPowerupPlacementSafe(seg: TrackSegmentSpec, pw: PowerupPlacement): boolean {
  if (seg.floor === 'glider_chasm') return false;

  const isWallMounted =
    (seg.hasLeftWall && pw.x < -4.5 && pw.y >= 1.8) ||
    (seg.hasRightWall && pw.x > 4.5 && pw.y >= 1.8);
  const hasUpstreamJumpPad = seg.traps.some(
    (t) =>
      t.kind === 'jump_pad' &&
      t.zOffset < pw.zOffset - 1.5 &&
      t.zOffset > pw.zOffset - 11.5 &&
      hasFloorAtPosition(seg, t.x, t.zOffset)
  );

  // Never spawn orbs directly on or near chasm lips (< 4.5m from seam) unless airborne off wall/jump pad
  if (seg.floor === 'gap_full') {
    if (!isWallMounted && !(hasUpstreamJumpPad && pw.y >= 3.2)) return false;
  } else if (seg.floor !== 'solid' && !isWallMounted && !(hasUpstreamJumpPad && pw.y >= 3.2)) {
    if (pw.zOffset < 4.5 || pw.zOffset > seg.length - 4.5) return false;
    if (
      !hasFloorAtPosition(seg, pw.x, pw.zOffset) ||
      !hasFloorAtPosition(seg, pw.x, pw.zOffset - 1.2) ||
      !hasFloorAtPosition(seg, pw.x, pw.zOffset + 1.2)
    ) {
      return false;
    }
  }

  if (pw.y < 2.2) {
    if (!isWallMounted && !hasFloorAtPosition(seg, pw.x, pw.zOffset)) return false;
    const blocked = seg.traps.some((t) => {
      if (t.kind === 'boost_pad' || t.kind === 'jump_pad' || t.kind === 'glider_gate' || t.kind === 'low_beam') {
        return false;
      }
      if ((t.kind === 'sawblade' || t.kind === 'spiked_roller') && Math.abs(t.zOffset - pw.zOffset) < 3.4) {
        return true;
      }
      if (t.kind === 'laser_bar' && Math.abs(t.x - pw.x) < 2.95 && Math.abs(t.zOffset - pw.zOffset) < 3.4) {
        return true;
      }
      if (t.kind === 'mace' && Math.abs(t.x - pw.x) < 2.8 && Math.abs(t.zOffset - pw.zOffset) < 3.4) {
        return true;
      }
      if (t.kind === 'crossbow' && Math.abs(t.zOffset - pw.zOffset) < 2.6) {
        return true;
      }
      if (
        t.kind === 'rolling_boulder' &&
        Math.abs(t.x - pw.x) < 1.8 &&
        pw.zOffset <= t.zOffset + 1.6 &&
        pw.zOffset >= t.zOffset - 8.2
      ) {
        return true;
      }
      return Math.abs(t.x - pw.x) < 1.85 && Math.abs(t.zOffset - pw.zOffset) < 3.2;
    });
    if (blocked) return false;
  } else {
    const blockedAir = seg.traps.some((t) => {
      if (t.kind === 'wall_spike') {
        return Math.sign(t.x) === Math.sign(pw.x) && Math.abs(t.zOffset - pw.zOffset) < 2.4 && Math.abs(t.y - pw.y) < 1.4;
      }
      if (t.kind === 'mace') {
        return Math.abs(t.x - pw.x) < 2.6 && Math.abs(t.zOffset - pw.zOffset) < 2.5 && pw.y < 3.4;
      }
      return false;
    });
    if (blockedAir) return false;
  }

  return true;
}

/** Keep the coin guide intact and give the pickup its own silhouette on the same route. */
function separatePickupFromCoins(seg: TrackSegmentSpec, pickup: PowerupPlacement): boolean {
  for (const offset of [0, 1.3, -1.3, 1.8, -1.8, 2.3, -2.3]) {
    const zOffset = pickup.zOffset + offset;
    if (zOffset < 2 || zOffset > seg.length - 2) continue;
    if (seg.coins.some(coin =>
      Math.hypot(coin.x - pickup.x, coin.y - pickup.y, coin.zOffset - zOffset) < 1.2
    )) continue;
    if (offset !== 0 && !isPowerupPlacementSafe(seg, { ...pickup, zOffset })) continue;
    pickup.zOffset = zOffset;
    return true;
  }
  return false;
}

export class TrackGenerator {
  private rng: SeededRng;
  private segIndex = 0;
  private lastArchetype: SegmentArchetype | null = null;
  private lastFloor: FloorPattern = 'solid';
  private segmentsSinceChasm = 99;
  private consecutiveIntense = 0;
  private prevIsGatehouse = false;
  private prevHasRoof: boolean | null = null;
  private readonly mode: GameMode;
  private readonly world: WorldId;
  private readonly stage: number;
  private readonly roofMode: RoofMode;
  private readonly targetLength: number;
  private readonly adventureBreatherIndex: number;
  private readonly trapPool: TrapKind[];
  private lanePassage: LanePassageState = { distance: 0, lanes: [1] };
  private actionPassage: ActionPassageState | undefined;

  constructor(opts: GeneratorOptions) {
    this.mode = opts.mode;
    this.world = opts.world;
    this.stage = opts.stage;
    const lvl = opts.mode === 'adventure' ? getAdventureLevel(opts.world, opts.stage) : undefined;
    // Allow explicit deterministic seed (unit tests), otherwise genuinely random per run!
    const seed = opts.seed ?? Math.floor((Date.now() ^ (Math.random() * 0x7fffffff)) >>> 0);
    this.rng = new SeededRng(seed);
    const targetLength = opts.targetLengthMeters;
    this.targetLength = opts.mode === 'adventure' && typeof targetLength === 'number' &&
      Number.isFinite(targetLength) && targetLength >= SEGMENT_LENGTH && targetLength <= 10000
      ? Math.floor(targetLength)
      : lvl?.lengthMeters ?? Number.POSITIVE_INFINITY;
    this.trapPool = lvl?.featuredTraps?.length ? lvl.featuredTraps : WORLD_TRAP_POOL[opts.world];
    this.roofMode = lvl?.roofMode ?? (opts.world === 'stakes' ? 'open' : 'mixed');
    // Place the pause before the final act in an ordinary slot, preserving every authored landmark.
    let breatherIndex = Math.max(4, Math.floor(Math.ceil(this.targetLength / SEGMENT_LENGTH) * 0.64));
    while (this.mode === 'adventure' && this.peekAdventureSetPiece(breatherIndex)) breatherIndex++;
    this.adventureBreatherIndex = breatherIndex;
  }

  nextSegment(): TrackSegmentSpec {
    const idx = this.segIndex++;
    const zStart = -idx * SEGMENT_LENGTH;
    const distStart = idx * SEGMENT_LENGTH;
    const hasRoof = this.resolveHasRoof(idx);

    // 1. Short crisp intro (1.5 segments -> segment 0 clear, segment 1 already has a lively warm-up jump/slide!)
    if (idx === 0) {
      const coins: CoinPlacement[] = [];
      for (let k = 0; k < 5; k++) {
        coins.push({
          id: `c-${idx}-${k}`,
          x: 0,
          y: 0.95,
          zOffset: 4 + k * 4,
          gold: k === 4,
        });
      }
      const seg: TrackSegmentSpec = {
        index: idx,
        world: this.world,
        zStart,
        length: SEGMENT_LENGTH,
        floor: 'solid',
        hasLeftWall: hasRoof,
        hasRightWall: hasRoof,
        hasRoof,
        traps: [],
        coins,
        // Stagger the choices around the gold trail. Grimmy crosses the right lane later in the intro.
        powerups: [
          { id: 'pw-intro-right', kind: 'grip_boots', x: TRACK_LANES[2], y: 1.1, zOffset: 8 },
          // Clear the foreground coin in the chase camera while remaining in reach at ground level.
          { id: 'pw-intro-center', kind: 'combo_heart', x: TRACK_LANES[1], y: 1.9, zOffset: 14 },
          { id: 'pw-intro-left', kind: 'spring_coil', x: TRACK_LANES[0], y: 1.1, zOffset: 20 },
        ],
      };
      this.recordSegmentState(seg);
      return seg;
    }

    if (idx === 1 && distStart < this.targetLength) {
      const startLane = this.rng.pick([0, 1, 2] as const);
      const otherLane = startLane === 1 ? this.rng.pick([0, 2] as const) : 1;
      const warmTrap: TrapKind = this.rng.next() < 0.5 ? 'low_beam' : 'stumble_crate';
      const traps: TrapPlacement[] = [
        warmTrap === 'low_beam'
          ? { id: `t-1-0`, kind: 'low_beam', x: 0, y: 1.05, zOffset: 10.5, phase: 0, span: TRACK_HALF_WIDTH }
          : { id: `t-1-0`, kind: 'stumble_crate', x: TRACK_LANES[startLane], y: 0, zOffset: 10.5, phase: 0 },
        { id: `t-1-1`, kind: 'boost_pad', x: TRACK_LANES[otherLane], y: 0.05, zOffset: 19.0, phase: 0 },
      ];
      const coins: CoinPlacement[] =
        warmTrap === 'low_beam'
          ? [
              { id: `c-1-0`, x: TRACK_LANES[otherLane], y: 0.95, zOffset: 5.0, gold: false },
              { id: `c-1-1`, x: TRACK_LANES[otherLane], y: 0.45, zOffset: 8.6, gold: false },
              { id: `c-1-2`, x: TRACK_LANES[otherLane], y: 0.45, zOffset: 10.5, gold: false },
              { id: `c-1-3`, x: TRACK_LANES[otherLane], y: 0.45, zOffset: 12.4, gold: false },
              { id: `c-1-4`, x: TRACK_LANES[otherLane], y: 0.95, zOffset: 16.0, gold: false },
              { id: `c-1-5`, x: TRACK_LANES[otherLane], y: 1.0, zOffset: 19.2, gold: true },
            ]
          : [
              { id: `c-1-0`, x: TRACK_LANES[otherLane], y: 0.95, zOffset: 5.0, gold: false },
              { id: `c-1-1`, x: TRACK_LANES[otherLane], y: 0.95, zOffset: 9.5, gold: false },
              { id: `c-1-2`, x: TRACK_LANES[otherLane], y: 0.95, zOffset: 14.0, gold: false },
              { id: `c-1-3`, x: TRACK_LANES[otherLane], y: 1.0, zOffset: 19.0, gold: true },
            ];
      const seg: TrackSegmentSpec = {
        index: idx,
        world: this.world,
        zStart,
        length: SEGMENT_LENGTH,
        floor: 'solid',
        hasLeftWall: hasRoof,
        hasRightWall: hasRoof,
        hasRoof,
        traps,
        coins,
      };
      this.recordSegmentState(seg);
      return seg;
    }

    // 2. Adventure finish portal segment
    if (this.mode === 'adventure' && distStart >= this.targetLength) {
      const coins: CoinPlacement[] = [];
      for (let k = 0; k < 5; k++) {
        coins.push({
          id: `c-fin-${idx}-${k}`,
          x: 0,
          y: 1.0,
          zOffset: 3 + k * 3,
          gold: true,
        });
      }
      const seg: TrackSegmentSpec = {
        index: idx,
        world: this.world,
        zStart,
        length: SEGMENT_LENGTH,
        floor: 'solid',
        hasLeftWall: hasRoof,
        hasRightWall: hasRoof,
        hasRoof: false,
        isFinish: true,
        traps: [],
        coins,
      };
      this.recordSegmentState(seg);
      return seg;
    }

    // 2.5 Marquee Adventure Set-Pieces (preserving iconic stage landmarks, then randomizing traps/lanes inside all other segments!)
    if (this.mode === 'adventure') {
      const setPiece = buildSignatureSetPiece(this.world, this.stage, idx, zStart, hasRoof);
      if (setPiece && validateSegmentReachability(setPiece)) {
        this.recordSegmentState(setPiece);
        return setPiece;
      }
    }

    // 3. Learning -> combinations -> a clear pause -> finale, with one shared pressure budget.
    const stageBase = this.mode === 'adventure' ? 0.14 + (this.stage - 1) * 0.14 : 0.24;
    const endlessTier = this.mode === 'endless' ? 1 + Math.floor(distStart / 500) : 1;
    const rawDiff =
      this.mode === 'endless'
        ? stageBase + idx * 0.032 + Math.max(0, endlessTier - 1) * 0.12
        : Math.min(0.95, stageBase + idx * 0.022);
    const maxPunishStreak = this.mode === 'endless' && endlessTier >= 3 ? 3 : 2;
    const upcomingPressure = this.upcomingSignaturePressure(idx + 1, maxPunishStreak);
    const nextSignature = this.peekAdventureSetPiece(idx + 1);
    const needsRecovery =
      idx >= 4 &&
      (this.lastFloor === 'gap_full' ||
        this.lastFloor === 'glider_chasm' ||
        this.consecutiveIntense >= maxPunishStreak ||
        upcomingPressure >= maxPunishStreak ||
        (upcomingPressure > 0 && this.consecutiveIntense + upcomingPressure >= maxPunishStreak) ||
        nextSignature?.floor === 'glider_chasm' ||
        idx === this.adventureBreatherIndex ||
        (this.mode === 'endless' && endlessTier >= 3 ? idx % 7 === 6 : idx % 5 === 4));
    const isBreatherWave = needsRecovery || (idx >= 4 && (this.mode === 'endless' && endlessTier >= 3 ? idx % 6 === 0 : idx % 4 === 0));
    const adventureProgress = distStart / this.targetLength;
    const actDifficulty = this.mode === 'adventure' && adventureProgress < 0.2
      ? Math.min(0.38, rawDiff)
      : this.mode === 'adventure' && adventureProgress >= 0.72
      ? Math.min(0.95, rawDiff + 0.12)
      : rawDiff;
    const difficulty = isBreatherWave ? Math.max(0.18, actDifficulty * 0.45) : actDifficulty;

    // 4. Glider Chasm every ~7 segments in sky/trials stages with glider_gate unlocked (never back-to-back!)
    if (
      !needsRecovery &&
      (this.world === 'stakes' || this.world === 'trials') &&
      this.trapPool.includes('glider_gate') &&
      idx >= 5 &&
      idx % 7 === 5 &&
      this.lastFloor === 'solid' &&
      this.segmentsSinceChasm >= 2 &&
      !this.isNextAdventureChasm(idx + 1)
    ) {
      const gliderSeg = this.buildGliderChasmSegment(idx, zStart);
      this.recordSegmentState(gliderSeg);
      return gliderSeg;
    }

    // 5. Pick a rich randomized tactical archetype (never repeats back-to-back, inserts recovery breathers!)
    const archetype = needsRecovery ? 'recovery_run' : this.chooseArchetype(idx, hasRoof, difficulty);
    this.lastArchetype = archetype;
    const seg = this.buildArchetypeSegment(archetype, idx, zStart, hasRoof, difficulty);

    // 5.5 Add variety in deep Endless; geometric and timed lane checks prune conflicting rows afterwards.
    if (this.mode === 'endless' && difficulty > 1.0 && seg.floor === 'solid' && archetype !== 'recovery_run') {
      const extraCount = Math.min(3, Math.floor((difficulty - 0.85) * 2.2));
      const basePool = WORLD_TRAP_POOL[this.world].filter(
        (k) =>
          k !== 'boost_pad' &&
          k !== 'jump_pad' &&
          k !== 'glider_gate' &&
          k !== 'low_beam' &&
          k !== 'wall_spike' &&
          k !== 'crossbow' &&
          k !== 'sawblade' &&
          k !== 'laser_bar' &&
          k !== 'spiked_roller'
      );
      if (basePool.length > 0) {
        for (let ei = 0; ei < extraCount; ei++) {
          const extraKind = this.rng.pick(basePool);
          const extraLane = this.rng.pick([0, 1, 2] as const);
          const rawZ = 7.0 + ei * 6.0;
          const extraZ = extraKind === 'rolling_boulder' ? Math.max(11.5, rawZ) : rawZ;
          const lx = TRACK_LANES[extraLane];
          const tooClose = seg.traps.some(
            (t) =>
              Math.abs(t.zOffset - extraZ) < 2.6 &&
              (t.kind === 'low_beam' || t.kind === 'crossbow' || Math.abs(t.x - lx) < 2.0)
          );
          const overlapsLowCoin = seg.coins.some(
            (c) => c.y < 1.55 && Math.abs(c.x - lx) < 1.65 && Math.abs(c.zOffset - extraZ) < 1.85
          );
          if (!tooClose && !overlapsLowCoin) {
            seg.traps.push({
              id: `t-end-${idx}-${ei}`,
              kind: extraKind,
              x: lx,
              y: extraKind === 'falling_ceiling' || extraKind === 'stalactite' ? 5.0 : extraKind === 'mace' ? 4.5 : 0,
              zOffset: extraZ,
              phase: this.rng.next() * Math.PI * 2,
            });
          }
        }
      }
    }

    // Repair geometric conflicts; time-aware steering/action checks follow in recordSegmentState.
    while (!validateSegmentReachability(seg) && seg.traps.length > 0) {
      seg.traps.pop();
    }
    if (seg.powerups && seg.powerups.length > 0) {
      seg.powerups = seg.powerups.filter((pw) => isPowerupPlacementSafe(seg, pw));
      if (seg.powerups.length === 0) {
        delete seg.powerups;
      }
    }

    this.recordSegmentState(seg);
    return seg;
  }

  private recordSegmentState(seg: TrackSegmentSpec): void {
    this.prepareTimedPassage(seg);
    // Timing repairs can remove a jump pad that used to make an airborne orb reachable.
    if (seg.powerups) {
      seg.powerups = seg.powerups.filter((pw) => isPowerupPlacementSafe(seg, pw) && separatePickupFromCoins(seg, pw));
      if (seg.powerups.length === 0) delete seg.powerups;
    }
    this.lastFloor = seg.floor;
    if (seg.floor === 'gap_full' || seg.floor === 'glider_chasm') {
      this.segmentsSinceChasm = 0;
    } else {
      this.segmentsSinceChasm++;
    }
    this.consecutiveIntense = isHighPressureSegment(seg) ? this.consecutiveIntense + 1 : 0;
    const isRoofTransition = this.prevHasRoof !== null && this.prevHasRoof !== seg.hasRoof;
    this.prevIsGatehouse = Boolean(seg.isGatehouse) || isRoofTransition;
    this.prevHasRoof = seg.hasRoof;
  }

  private prepareTimedPassage(seg: TrackSegmentSpec): void {
    // Reserve room for an ordinary boost and the next segment's speed ramp, without capping Endless speed.
    const speed = estimateCourseSpeed(this.mode, this.world, this.stage, -seg.zStart + seg.length * 3) *
      PHYSICS.BOOST_MULTIPLIER;
    let lanes = traceLanePassage(seg, speed, this.lanePassage);
    let actions = traceActionPassage(seg, speed, this.actionPassage);
    while (lanes.blockedOffset !== undefined || actions.blockedOffset !== undefined) {
      const offset = lanes.blockedOffset ?? actions.blockedOffset!;
      const oldCount = seg.traps.length;
      seg.traps = seg.traps.filter((t) => {
        if (Math.abs(t.zOffset - offset) >= 1.4) return true;
        return lanes.blockedOffset !== undefined && !LANE_BLOCKERS.has(t.kind);
      });
      if (seg.traps.length === oldCount) {
        // An abrupt floor narrowing can itself require an impossible seam change; keep its scenery,
        // but restore a landing strip rather than pretending a shield makes a ground route reachable.
        seg.floor = 'solid';
      }
      lanes = traceLanePassage(seg, speed, this.lanePassage);
      actions = traceActionPassage(seg, speed, this.actionPassage);
    }
    this.lanePassage = lanes.state;
    this.actionPassage = actions.state;
  }

  private peekAdventureSetPiece(nextIdx: number): TrackSegmentSpec | null {
    if (this.mode !== 'adventure') return null;
    const nextDist = nextIdx * SEGMENT_LENGTH;
    if (nextDist >= this.targetLength) return null;
    return buildSignatureSetPiece(
      this.world,
      this.stage,
      nextIdx,
      -nextIdx * SEGMENT_LENGTH,
      this.resolveHasRoof(nextIdx)
    );
  }

  private upcomingSignaturePressure(nextIdx: number, budget: number): number {
    let count = 0;
    while (count < budget) {
      const signature = this.peekAdventureSetPiece(nextIdx + count);
      if (!signature || !isHighPressureSegment(signature)) break;
      count++;
    }
    return count;
  }

  private isNextAdventureChasm(nextIdx: number): boolean {
    const nextSp = this.peekAdventureSetPiece(nextIdx);
    return Boolean(nextSp && (nextSp.floor === 'gap_full' || nextSp.floor === 'glider_chasm'));
  }

  private isNextAdventureGatehouse(nextIdx: number): boolean {
    const nextSp = this.peekAdventureSetPiece(nextIdx);
    return Boolean(nextSp?.isGatehouse);
  }

  private chooseArchetype(idx: number, hasRoof: boolean, difficulty: number): SegmentArchetype {
    const isEndless = this.mode === 'endless';
    const hasTrap = (k: TrapKind) => isEndless || this.trapPool.includes(k);

    // Ensure Trials 3/5/6/7 introduce their signature mechanic right at segment 2 before segment 3's marquee set-piece
    if (!isEndless && this.world === 'trials' && idx === 2) {
      if (this.stage === 3 && hasTrap('laser_bar')) return 'laser_crossfire';
      if (this.stage === 5 && hasTrap('flame_vent')) return 'flame_rhythm';
      if (this.stage === 6 && hasTrap('wall_spike')) return 'wall_spike_zigzag';
      if (this.stage === 7 && hasTrap('guillotine')) return 'guillotine_gauntlet';
    }

    const candidates: SegmentArchetype[] = [
      'gauntlet_weave',
      'high_low_rhythm',
      'spring_vault',
      'spring_vault',
      'sky_trampoline_chain',
      'fortress_slalom',
    ];

    if (hasTrap('barrel')) {
      candidates.push('barrel_chaos');
    }
    if (idx >= 3 && this.lastFloor === 'solid') {
      candidates.push('split_bridge', 'wall_zigzag_canyon');
      if (!hasRoof) {
        candidates.push('narrow_ridge');
      }
    }
    if (
      idx >= 4 &&
      difficulty > 0.36 &&
      (isEndless || this.stage >= 2) &&
      this.lastFloor === 'solid' &&
      this.segmentsSinceChasm >= 2 &&
      !this.isNextAdventureChasm(idx + 1)
    ) {
      candidates.push('chasm_wallrun');
    }
    if (hasTrap('mace')) {
      candidates.push('pendulum_alley');
    }
    if (hasTrap('crossbow')) {
      candidates.push('crossbow_corridor');
    }
    if ((hasRoof && isEndless) || hasTrap('falling_ceiling') || hasTrap('stalactite')) {
      candidates.push('crusher_run');
    }
    if (hasTrap('rolling_boulder')) {
      candidates.push('boulder_avalanche');
    }
    if (hasTrap('flame_vent')) {
      candidates.push('flame_rhythm');
    }
    if (hasTrap('guillotine')) {
      candidates.push('guillotine_gauntlet', 'guillotine_gauntlet');
    }
    if (hasTrap('wall_spike') && idx >= 3 && this.lastFloor === 'solid' && this.segmentsSinceChasm >= 1) {
      candidates.push('wall_spike_zigzag', 'wall_spike_zigzag');
    }
    if (hasTrap('laser_bar')) {
      candidates.push('laser_crossfire', 'laser_crossfire');
    }
    if (hasTrap('spiked_roller')) {
      candidates.push('roller_crush', 'roller_crush');
    }

    const noRepeat = candidates.filter((a) => a !== this.lastArchetype);
    return this.rng.pick(noRepeat.length > 0 ? noRepeat : candidates);
  }

  private buildArchetypeSegment(
    arch: SegmentArchetype,
    idx: number,
    zStart: number,
    hasRoof: boolean,
    difficulty: number
  ): TrackSegmentSpec {
    const traps: TrapPlacement[] = [];
    const coins: CoinPlacement[] = [];
    const powerups: PowerupPlacement[] = [];
    let tSeq = 0;
    const addTrap = (kind: TrapKind, x: number, y: number, zOffset: number, phase = 0, span?: number) => {
      traps.push({
        id: `t-${idx}-${tSeq++}`,
        kind,
        x,
        y,
        zOffset,
        phase,
        ...(span !== undefined ? { span } : {}),
      });
    };
    const addCoinLine = (laneX: number, zList: number[], y = 0.95, goldLast = true) => {
      zList.forEach((zOff, k) => {
        coins.push({
          id: `c-${idx}-${coins.length}`,
          x: laneX,
          y,
          zOffset: zOff,
          gold: goldLast && k === zList.length - 1,
        });
      });
    };

    let floor: FloorPattern = 'solid';
    // Vaulted halls/caverns always enclose both walls cleanly; open-air segments favor sweeping viaduct vistas unless a rampart/gallery needs walls.
    let hasLeftWall = hasRoof;
    let hasRightWall = hasRoof;
    const prevRoof = this.prevHasRoof ?? hasRoof;
    const nextRoof = this.resolveHasRoof(idx + 1);
    const nearRoofTransition = prevRoof !== hasRoof || nextRoof !== hasRoof;
    const canGatehouse =
      !this.prevIsGatehouse && !nearRoofTransition && !this.isNextAdventureGatehouse(idx + 1);
    let isGatehouse = canGatehouse && (idx === 2 || (idx >= 4 && idx % 4 === 2));

    const lanes = [0, 1, 2] as const;

    switch (arch) {
      case 'spring_vault': {
        // 弹簧跳板凌空飞越障碍区（旁道留有常规闪避路径，未踩跳板也不会被全排秒杀！）
        const padLane = this.rng.pick(lanes);
        const hazardKind: TrapKind = this.world === 'caves' ? 'flame_vent' : 'spikes';
        floor = difficulty > 0.68 && this.rng.next() < 0.40 ? 'gap_center' : 'solid';
        const actualPadLane = floor === 'gap_center' ? this.rng.pick([0, 2] as const) : padLane;
        const actualPadX = TRACK_LANES[actualPadLane];
        const groundBypassLane = (actualPadLane + 2) % 3;
        addTrap('jump_pad', actualPadX, 0.05, 5.5, 0);
        // 跳板正前方与邻道布设陷阱，另一侧保留木箱/空道可供地上绕行
        for (const li of lanes) {
          if (floor === 'gap_center' && li === 1) continue;
          if (li === actualPadLane || difficulty > 0.50) {
            if (li === groundBypassLane && difficulty <= 0.60) continue;
            addTrap(hazardKind, TRACK_LANES[li], 0, 11.5, this.rng.next() * Math.PI);
          } else {
            addTrap('stumble_crate', TRACK_LANES[li], 0, 11.5, 0);
          }
        }
        // 高空黄金抛物线金币引导跳板弹道！
        for (let k = 0; k < 5; k++) {
          const u = k / 4;
          coins.push({
            id: `c-${idx}-jp-${k}`,
            x: actualPadX,
            y: 1.9 + Math.sin(u * Math.PI) * 3.1,
            zOffset: 7.0 + k * 2.6,
            gold: k >= 1 && k <= 3,
          });
        }
        if (difficulty <= 0.60 && !(floor === 'gap_center' && groundBypassLane === 1)) {
          addCoinLine(TRACK_LANES[groundBypassLane], [8.5, 14.5], 0.95, false);
        }
        if (idx >= 3 && this.rng.next() < 0.72) {
          powerups.push({
            id: `pw-${idx}-jp`,
            kind: this.pickPowerupKind(traps, floor, difficulty),
            x: actualPadX,
            y: 4.95,
            zOffset: 12.4,
          });
        }
        break;
      }

      case 'gauntlet_weave': {
        // 舒展双拍/三拍蛇形跑酷（前中期 2 排间距 10m 从容变道，高难度升至 3 排 + 连续视觉金币导引线）
        if (!hasRoof && idx >= 3) {
          const wallStyle = this.rng.next();
          if (wallStyle < 0.25) {
            hasLeftWall = true;
            hasRightWall = true;
          } else if (wallStyle < 0.45) {
            hasLeftWall = true;
            hasRightWall = false;
          } else if (wallStyle < 0.65) {
            hasLeftWall = false;
            hasRightWall = true;
          }
        }
        const seqLanes = this.rng.next() < 0.5 ? [0, 1, 2] : [2, 1, 0];
        const zBands = difficulty < 0.42 ? [7.0, 16.5] : [6.2, 12.6, 19.0];
        for (let b = 0; b < zBands.length; b++) {
          const safeLi = seqLanes[b % seqLanes.length];
          const blockedLanes = lanes.filter((l) => l !== safeLi);
          const numBlock = difficulty > 0.58 || (difficulty > 0.32 && b === 1) ? 2 : 1;
          for (let j = 0; j < numBlock; j++) {
            const bl = blockedLanes[j];
            const primaryPool =
              this.world === 'caves'
                ? (['flame_vent', 'beartrap', 'barrel', 'stumble_crate'] as const)
                : (['sawblade', 'spikes', 'stumble_crate', 'barrel'] as const);
            const k: TrapKind =
              j === 0
                ? this.pickFromFeatured(primaryPool, 'spikes')
                : this.pickFromFeatured(['stumble_crate', 'barrel', 'beartrap'] as const, 'stumble_crate');
            addTrap(
              k,
              TRACK_LANES[bl],
              k === 'sawblade' ? 1.05 : 0,
              zBands[b],
              this.rng.next() * Math.PI * 2
            );
          }
          coins.push({
            id: `c-${idx}-w-${b}`,
            x: TRACK_LANES[safeLi],
            y: 0.95,
            zOffset: zBands[b],
            gold: b === zBands.length - 1,
          });
          if (b + 1 < zBands.length) {
            const nextSafeLi = seqLanes[(b + 1) % seqLanes.length];
            coins.push({
              id: `c-${idx}-wm-${b}`,
              x: (TRACK_LANES[safeLi] + TRACK_LANES[nextSafeLi]) * 0.5,
              y: 0.95,
              zOffset: (zBands[b] + zBands[b + 1]) * 0.5,
              gold: false,
            });
          }
        }
        // 可选高墙飞檐奖励弧（不挡地面主通道）
        if (idx >= 3 && (hasLeftWall || hasRightWall) && this.rng.next() < 0.55) {
          const wallX = hasLeftWall ? -(PLAYER_MAX_X - 0.36) : PLAYER_MAX_X - 0.36;
          for (let k = 0; k < 3; k++) {
            coins.push({
              id: `c-${idx}-wh-${k}`,
              x: wallX,
              y: 2.65 + Math.sin((k / 2) * Math.PI) * 1.25,
              zOffset: 7.5 + k * 5.0,
              gold: true,
            });
          }
        }
        break;
      }

      case 'high_low_rhythm': {
        // 上下连招节奏：低梁滑铲 -> 中后段地刺/捕兽夹起跳（清晰俯冲+抛物线金币轨迹）
        const safeL = this.rng.pick(lanes);
        addTrap('low_beam', 0, 1.05, 6.5, 0, TRACK_HALF_WIDTH);
        const midKind: TrapKind = this.world === 'caves' ? 'beartrap' : 'spikes';
        for (const li of lanes) {
          if (difficulty > 0.65 || li !== (safeL + 1) % 3) {
            if (difficulty < 0.35 && li === (safeL + 2) % 3) continue;
            addTrap(midKind, TRACK_LANES[li], 0, 14.0, this.rng.next() * 1.4);
          }
        }
        if (difficulty > 0.62) {
          addTrap('low_beam', 0, 1.05, 20.0, 0, TRACK_HALF_WIDTH);
        } else {
          addTrap('boost_pad', TRACK_LANES[safeL], 0.05, 19.5, 0);
        }
        coins.push(
          { id: `c-${idx}-hl-pre`, x: TRACK_LANES[safeL], y: 0.45, zOffset: 4.2, gold: false },
          { id: `c-${idx}-hl0`, x: TRACK_LANES[safeL], y: 0.45, zOffset: 6.5, gold: false },
          { id: `c-${idx}-hl-rise`, x: TRACK_LANES[safeL], y: 1.45, zOffset: 10.2, gold: false },
          { id: `c-${idx}-hl1`, x: TRACK_LANES[safeL], y: 2.35, zOffset: 14.0, gold: true },
          { id: `c-${idx}-hl2`, x: TRACK_LANES[safeL], y: difficulty > 0.62 ? 0.45 : 0.95, zOffset: 19.5, gold: true }
        );
        break;
      }

      case 'pendulum_alley': {
        // 经典摆锤长廊：中路稳步穿行，高墙飞檐掠金作为高收益进阶路线
        isGatehouse = canGatehouse;
        hasLeftWall = true;
        hasRightWall = true;
        const p0 = this.rng.next() * Math.PI;
        addTrap('mace', TRACK_LANES[0], 4.5, 7.5, p0);
        addTrap('mace', TRACK_LANES[2], 4.5, 16.5, p0 + Math.PI);
        if (difficulty > 0.72) {
          addTrap('stumble_crate', TRACK_LANES[1], 0, 12.0, 0);
        } else {
          addTrap('boost_pad', TRACK_LANES[1], 0.05, 20.0, 0);
        }
        addCoinLine(TRACK_LANES[1], [5, 10.5, 16, 20.5], 0.95, true);
        // 高壁金骷髅币弧（壁跑越过摆锤风险区）
        const bonusWallX = this.rng.next() < 0.5 ? -(PLAYER_MAX_X - 0.36) : PLAYER_MAX_X - 0.36;
        for (let k = 0; k < 4; k++) {
          coins.push({
            id: `c-${idx}-pa-hi-${k}`,
            x: bonusWallX,
            y: 2.85 + Math.sin((k / 3) * Math.PI) * 1.45,
            zOffset: 6.0 + k * 4.2,
            gold: true,
          });
        }
        break;
      }

      case 'crossbow_corridor': {
        // 城墙弩箭廊道（弩箭处精准下蹲滑铲 0.45m 导引 vs 对侧高壁飞檐金币线）
        hasLeftWall = true;
        hasRightWall = true;
        isGatehouse = canGatehouse;
        const startSide = this.rng.next() < 0.5 ? -TRACK_HALF_WIDTH : TRACK_HALF_WIDTH;
        addTrap('crossbow', startSide, 0, 7.5, this.rng.next() * Math.PI);
        const hasSecondCrossbow = difficulty > 0.45;
        if (hasSecondCrossbow) {
          addTrap('crossbow', -startSide, 0, 16.5, this.rng.next() * Math.PI + 1.5);
        }
        const crateL = this.rng.pick(lanes);
        const safeLane = (crateL + 1) % 3;
        addTrap('stumble_crate', TRACK_LANES[crateL], 0, 12.0, 0);
        const lx = TRACK_LANES[safeLane];
        coins.push(
          { id: `c-${idx}-cb-s0`, x: lx, y: 0.45, zOffset: 5.8, gold: false },
          { id: `c-${idx}-cb-s1`, x: lx, y: 0.45, zOffset: 7.5, gold: false },
          { id: `c-${idx}-cb-s2`, x: lx, y: 0.45, zOffset: 9.2, gold: false },
          { id: `c-${idx}-cb-mid`, x: lx, y: 0.95, zOffset: 12.2, gold: false },
          { id: `c-${idx}-cb-s3`, x: lx, y: hasSecondCrossbow ? 0.45 : 0.95, zOffset: 15.2, gold: false },
          { id: `c-${idx}-cb-s4`, x: lx, y: hasSecondCrossbow ? 0.45 : 0.95, zOffset: 17.0, gold: true },
          { id: `c-${idx}-cb-s5`, x: lx, y: 0.95, zOffset: 20.5, gold: false }
        );
        const wallArcX = startSide < 0 ? PLAYER_MAX_X - 0.36 : -(PLAYER_MAX_X - 0.36);
        for (let k = 0; k < 3; k++) {
          coins.push({
            id: `c-${idx}-cb-hi-${k}`,
            x: wallArcX,
            y: 2.55 + Math.sin((k / 2) * Math.PI) * 1.25,
            zOffset: 6.5 + k * 4.8,
            gold: true,
          });
        }
        break;
      }

      case 'crusher_run': {
        // 碎骨铁砧 / 钟乳石下落阵（清晰红光预警 + 连续蛇形金币指引安全大通道）
        const k: TrapKind = this.world === 'caves' && hasRoof ? 'stalactite' : 'falling_ceiling';
        const safe1 = this.rng.pick(lanes);
        const safe2 = this.rng.pick(lanes.filter((l) => l !== safe1));
        for (const li of lanes) {
          if (li !== safe1 && (difficulty > 0.45 || li === (safe1 + 1) % 3)) {
            addTrap(k, TRACK_LANES[li], 5.1, 7.5, 0);
          }
        }
        for (const li of lanes) {
          if (li !== safe2 && (difficulty > 0.62 || li === safe1)) {
            addTrap(k, TRACK_LANES[li], 5.1, 17.0, 0.4);
          }
        }
        const x1 = TRACK_LANES[safe1];
        const x2 = TRACK_LANES[safe2];
        coins.push(
          { id: `c-${idx}-cr0`, x: x1, y: 0.95, zOffset: 4.5, gold: false },
          { id: `c-${idx}-cr1`, x: x1, y: 0.95, zOffset: 7.5, gold: false },
          { id: `c-${idx}-cr2`, x: (x1 + x2) * 0.5, y: 0.95, zOffset: 12.2, gold: false },
          { id: `c-${idx}-cr3`, x: x2, y: 0.95, zOffset: 17.0, gold: true },
          { id: `c-${idx}-cr4`, x: x2, y: 0.95, zOffset: 20.5, gold: true }
        );
        break;
      }

      case 'boulder_avalanche': {
        // 滚石雪崩（z >= 12m 确保滚石不会滚出接缝偷袭，总有一整条清晰安全通道）
        const safeL = this.rng.pick(lanes);
        const rockLanes = lanes.filter((l) => l !== safeL);
        addTrap('rolling_boulder', TRACK_LANES[rockLanes[0]], 0, 12.0, 0);
        if (difficulty > 0.48) {
          addTrap('rolling_boulder', TRACK_LANES[rockLanes[1]], 0, 19.5, 0.7);
          addCoinLine(TRACK_LANES[safeL], [5.5, 10.5, 15.5, 20.5], 0.95, true);
        } else {
          addTrap('jump_pad', TRACK_LANES[safeL], 0.05, 8.5, 0);
          coins.push(
            { id: `c-${idx}-ba0`, x: TRACK_LANES[safeL], y: 0.95, zOffset: 5.5, gold: false },
            { id: `c-${idx}-ba1`, x: TRACK_LANES[safeL], y: 2.6, zOffset: 11.5, gold: false },
            { id: `c-${idx}-ba2`, x: TRACK_LANES[safeL], y: 4.4, zOffset: 15.0, gold: true },
            { id: `c-${idx}-ba3`, x: TRACK_LANES[safeL], y: 2.8, zOffset: 19.0, gold: true }
          );
        }
        break;
      }

      case 'flame_rhythm': {
        // 交替喷火柱（只封 2 道错开喷发，安全道明确标示跳跃弧线避开捕兽夹/木箱）
        const safeL = this.rng.pick(lanes);
        const p = this.rng.next() * Math.PI;
        const trapLanes = lanes.filter((l) => l !== safeL);
        addTrap('flame_vent', TRACK_LANES[trapLanes[0]], 0, 7.5, p);
        addTrap('flame_vent', TRACK_LANES[trapLanes[1]], 0, 14.5, p + Math.PI);
        if (difficulty > 0.50) {
          addTrap('beartrap', TRACK_LANES[safeL], 0, 11.5, 0);
        } else {
          addTrap('stumble_crate', TRACK_LANES[safeL], 0, 11.5, 0);
        }
        coins.push(
          { id: `c-${idx}-fr0`, x: TRACK_LANES[safeL], y: 0.95, zOffset: 5.5, gold: false },
          { id: `c-${idx}-fr1`, x: TRACK_LANES[safeL], y: 2.15, zOffset: 11.5, gold: false },
          { id: `c-${idx}-fr2`, x: TRACK_LANES[safeL], y: 0.95, zOffset: 16.0, gold: false },
          { id: `c-${idx}-fr3`, x: TRACK_LANES[safeL], y: 0.95, zOffset: 20.0, gold: true }
        );
        break;
      }

      case 'split_bridge': {
        // 中空双桥分岔：稳健银币桥 vs 高险高回报黄金加速桥（双桥机关彼此隔离互不误伤！）
        floor = 'gap_center';
        const leftHard = this.rng.next() < 0.5;
        const hardLane = leftHard ? 0 : 2;
        const safeLane = leftHard ? 2 : 0;
        const hardTrap: TrapKind = this.world === 'caves' ? 'flame_vent' : 'spikes';
        addTrap(hardTrap, TRACK_LANES[hardLane], 0, 9.5, this.rng.next() * Math.PI);
        addTrap('boost_pad', TRACK_LANES[hardLane], 0.05, 17.5, 0);
        addTrap(this.pickFromFeatured(['stumble_crate', 'beartrap'] as const, 'stumble_crate'), TRACK_LANES[safeLane], 0, 11.5, 0);
        // 高险桥：跳越火焰/地刺后直达加速板与满排金骷髅币！
        coins.push(
          { id: `c-${idx}-sb-h0`, x: TRACK_LANES[hardLane], y: 1.05, zOffset: 5.5, gold: true },
          { id: `c-${idx}-sb-h1`, x: TRACK_LANES[hardLane], y: 2.45, zOffset: 9.5, gold: true },
          { id: `c-${idx}-sb-h2`, x: TRACK_LANES[hardLane], y: 1.05, zOffset: 14.0, gold: true },
          { id: `c-${idx}-sb-h3`, x: TRACK_LANES[hardLane], y: 1.05, zOffset: 18.0, gold: true }
        );
        if (idx >= 3 && this.rng.next() < 0.45) {
          powerups.push({
            id: `pw-${idx}-sb`,
            kind: this.pickPowerupKind(traps, floor, difficulty),
            x: TRACK_LANES[hardLane],
            y: 1.25,
            zOffset: 14.2,
          });
        }
        // 安全桥：平缓银币引导，障碍轻微
        addCoinLine(TRACK_LANES[safeLane], [6.5, 16.0, 20.0], 0.95, false);
        break;
      }

      case 'narrow_ridge': {
        // 高空独木窄脊 + 低梁滑铲 & 跳板/地刺考验精准中线走位（杜绝把金币埋进尖刺里！）
        floor = 'narrow_center';
        hasLeftWall = false;
        hasRightWall = false;
        addTrap('low_beam', 0, 1.05, 7.5, 0, TRACK_HALF_WIDTH);
        if (this.rng.next() < 0.5) {
          addTrap('jump_pad', 0, 0.05, 12.5, 0);
          addTrap('spikes', 0, 0, 17.5, 0.2);
          coins.push(
            { id: `c-${idx}-nr-a0`, x: 0, y: 0.45, zOffset: 7.5, gold: false },
            { id: `c-${idx}-nr-a1`, x: 0, y: 3.15, zOffset: 14.5, gold: false },
            { id: `c-${idx}-nr-a2`, x: 0, y: 4.75, zOffset: 17.5, gold: true },
            { id: `c-${idx}-nr-a3`, x: 0, y: 3.55, zOffset: 20.5, gold: true }
          );
        } else {
          addTrap('spikes', 0, 0, 15.0, this.rng.next() * Math.PI);
          addTrap('boost_pad', 0, 0.05, 19.5, 0);
          coins.push(
            { id: `c-${idx}-nr-b0`, x: 0, y: 0.45, zOffset: 7.5, gold: false },
            { id: `c-${idx}-nr-b1`, x: 0, y: 0.95, zOffset: 11.2, gold: false },
            { id: `c-${idx}-nr-b2`, x: 0, y: 2.45, zOffset: 15.0, gold: true },
            { id: `c-${idx}-nr-b3`, x: 0, y: 0.95, zOffset: 19.5, gold: true }
          );
        }
        break;
      }

      case 'chasm_wallrun': {
        // 深渊断桥飞檐走壁：缺口侧高墙金弧 vs 安全地板侧稳妥银币路线
        const roll = this.rng.next();
        let wallX = -(PLAYER_MAX_X - 0.38);
        if (roll < 0.36) {
          floor = 'gap_left';
          hasLeftWall = true;
          wallX = -(PLAYER_MAX_X - 0.38);
          const rightTrap = this.pickFromFeatured(['spikes', 'barrel', 'beartrap', 'stumble_crate'] as const, 'spikes');
          addTrap(rightTrap, TRACK_LANES[2], 0, 11.0, this.rng.next() * Math.PI);
          addTrap('low_beam', 0, 1.05, 18.0, 0, TRACK_HALF_WIDTH);
          addCoinLine(TRACK_LANES[1], [6.5, 12.0], 0.95, false);
          coins.push({ id: `c-${idx}-cw-sl`, x: TRACK_LANES[1], y: 0.45, zOffset: 18.0, gold: false });
        } else if (roll < 0.72) {
          floor = 'gap_right';
          hasRightWall = true;
          wallX = PLAYER_MAX_X - 0.38;
          const leftTrap = this.pickFromFeatured(['spikes', 'barrel', 'beartrap', 'stumble_crate'] as const, 'spikes');
          addTrap(leftTrap, TRACK_LANES[0], 0, 11.0, this.rng.next() * Math.PI);
          addTrap('low_beam', 0, 1.05, 18.0, 0, TRACK_HALF_WIDTH);
          addCoinLine(TRACK_LANES[1], [6.5, 12.0], 0.95, false);
          coins.push({ id: `c-${idx}-cw-sl`, x: TRACK_LANES[1], y: 0.45, zOffset: 18.0, gold: false });
        } else {
          floor = 'gap_full';
          hasLeftWall = true;
          hasRightWall = true;
          isGatehouse = canGatehouse;
          wallX = idx % 2 === 0 ? -(PLAYER_MAX_X - 0.38) : PLAYER_MAX_X - 0.38;
          // 入口加弹簧跳板可选：要么墙跑，要么借跳板飞跃！
          if (this.rng.next() < 0.45) {
            addTrap('jump_pad', 0, 0.05, 2.2, 0);
            for (let k = 0; k < 4; k++) {
              const u = k / 3;
              coins.push({
                id: `cwj-${idx}-${k}`,
                x: 0,
                y: 2.3 + Math.sin(u * Math.PI) * 2.6,
                zOffset: 5.5 + k * 4.2,
                gold: k >= 1,
              });
            }
          }
        }
        for (let k = 0; k < 5; k++) {
          coins.push({
            id: `cw-${idx}-${k}`,
            x: wallX,
            y: 2.0 + Math.sin((k / 4) * Math.PI) * 1.55,
            zOffset: 4.5 + k * 3.8,
            gold: k >= 2,
          });
        }
        if (this.rng.next() < 0.45) {
          powerups.push({
            id: `pw-${idx}-cw`,
            kind: this.pickPowerupKind(traps, floor, difficulty),
            x: wallX,
            y: 3.45,
            zOffset: 12.1,
          });
        }
        break;
      }

      case 'sky_trampoline_chain': {
        // 双联弹跳冲天阵：弹簧跳板越过低梁+尖刺带，空中金骷髅币彩虹弧 + 地面保底银币视线！
        const padL = this.rng.pick([0, 1, 2] as const);
        const padX = TRACK_LANES[padL];
        const landL = padL === 1 ? this.rng.pick([0, 2] as const) : 1;
        addTrap('jump_pad', padX, 0.05, 5.0, 0);
        addTrap('low_beam', 0, 1.05, 10.5, 0, TRACK_HALF_WIDTH);
        for (const li of lanes) {
          if (li === landL) continue;
          addTrap(this.world === 'caves' ? 'beartrap' : 'spikes', TRACK_LANES[li], 0, 15.5, this.rng.next() * Math.PI);
        }
        addTrap('boost_pad', TRACK_LANES[landL], 0.05, 19.5, 0);
        // 高空彩虹金骷髅币弧（横跨起跳道 -> 落点道）
        for (let k = 0; k < 5; k++) {
          const u = k / 4;
          coins.push({
            id: `c-${idx}-stc-${k}`,
            x: padX + (TRACK_LANES[landL] - padX) * u,
            y: 2.1 + Math.sin(u * Math.PI) * 3.1,
            zOffset: 6.5 + k * 3.1,
            gold: k >= 1 && k <= 3,
          });
        }
        // 地面保底线路视线指引
        coins.push(
          { id: `c-${idx}-stc-g0`, x: TRACK_LANES[landL], y: 0.45, zOffset: 10.5, gold: false },
          { id: `c-${idx}-stc-g1`, x: TRACK_LANES[landL], y: 0.95, zOffset: 15.5, gold: false }
        );
        if (this.rng.next() < 0.78) {
          powerups.push({
            id: `pw-${idx}-stc`,
            kind: this.pickPowerupKind(traps, floor, difficulty),
            x: (padX + TRACK_LANES[landL]) * 0.5,
            y: 5.0,
            zOffset: 12.7,
          });
        }
        break;
      }

      case 'wall_zigzag_canyon': {
        // 绝壁侧堑飞檐阵：一侧缺口+发光飞檐墙高空金弧，另一侧低梁滑铲+加速地板！
        const leftGap = this.rng.next() < 0.5;
        floor = leftGap ? 'gap_left' : 'gap_right';
        hasLeftWall = hasRoof || leftGap;
        hasRightWall = hasRoof || !leftGap;
        const safeL = leftGap ? 2 : 0;
        const wallX = leftGap ? -(PLAYER_MAX_X - 0.35) : PLAYER_MAX_X - 0.35;
        addTrap('low_beam', 0, 1.05, 9.5, 0, TRACK_HALF_WIDTH);
        addTrap(this.pickGroundTrap(hasRoof), TRACK_LANES[1], 0, 15.5, this.rng.next() * Math.PI);
        addTrap('boost_pad', TRACK_LANES[safeL], 0.05, 19.8, 0);
        for (let k = 0; k < 5; k++) {
          coins.push({
            id: `c-${idx}-wzc-${k}`,
            x: wallX,
            y: 2.35 + Math.sin((k / 4) * Math.PI) * 1.95,
            zOffset: 4.5 + k * 3.8,
            gold: k >= 2,
          });
        }
        if (this.rng.next() < 0.72) {
          powerups.push({
            id: `pw-${idx}-wzc`,
            kind: this.pickPowerupKind(traps, floor, difficulty),
            x: wallX,
            y: 4.15,
            zOffset: 12.1,
          });
        }
        addCoinLine(TRACK_LANES[safeL], [6.5, 9.5, 14.0, 19.8], 0.55, true);
        break;
      }

      case 'barrel_chaos': {
        // 火药木桶 & 木箱大乱斗：明确留出 clearL 洁净安全穿行道与加速板，其余两道高密爆桶/陷阱！
        const clearL = this.rng.pick(lanes);
        const trapLanes = lanes.filter((l) => l !== clearL);
        for (const zOff of [6.0, 13.0, 19.5]) {
          addTrap(
            this.rng.next() < 0.60 ? 'barrel' : 'stumble_crate',
            TRACK_LANES[trapLanes[0]],
            0,
            zOff,
            this.rng.next() * Math.PI
          );
          if (zOff === 13.0) {
            const sideTrap: TrapKind = this.world === 'caves' ? 'beartrap' : 'spikes';
            addTrap(sideTrap, TRACK_LANES[trapLanes[1]], 0, zOff, this.rng.next() * Math.PI);
          } else {
            addTrap('barrel', TRACK_LANES[trapLanes[1]], 0, zOff, this.rng.next() * Math.PI);
          }
        }
        addTrap('boost_pad', TRACK_LANES[clearL], 0.05, 10.0, 0);
        addCoinLine(TRACK_LANES[clearL], [5, 10, 15.5, 20.5], 0.95, true);
        break;
      }

      case 'fortress_slalom': {
        // 堡垒双轨纵深：地面稳健换道绕桩（低危）vs 侧面发光高墙飞檐掠金弧（高回报）！
        const wallLeft = this.rng.next() < 0.5;
        if (wallLeft) hasLeftWall = true;
        else hasRightWall = true;
        const wallSideLane = wallLeft ? 0 : 2;
        const safeStartLane = wallLeft ? 1 : 1;
        const safeExitLane = wallLeft ? 2 : 0;
        const wallX = wallLeft ? -(PLAYER_MAX_X - 0.36) : PLAYER_MAX_X - 0.36;

        addTrap('stumble_crate', TRACK_LANES[wallSideLane], 0, 7.0, 0);
        addTrap(this.world === 'caves' ? 'beartrap' : 'spikes', TRACK_LANES[safeStartLane], 0, 14.5, this.rng.next() * Math.PI);
        addTrap('boost_pad', TRACK_LANES[safeExitLane], 0.05, 19.5, 0);

        // 地面 S 型引导银/金链
        coins.push(
          { id: `c-${idx}-fs-g0`, x: TRACK_LANES[safeStartLane], y: 0.95, zOffset: 5.5, gold: false },
          { id: `c-${idx}-fs-g1`, x: TRACK_LANES[safeExitLane], y: 0.95, zOffset: 10.5, gold: false },
          { id: `c-${idx}-fs-g2`, x: TRACK_LANES[safeExitLane], y: 0.95, zOffset: 15.0, gold: false },
          { id: `c-${idx}-fs-g3`, x: TRACK_LANES[safeExitLane], y: 0.95, zOffset: 19.5, gold: true }
        );
        // 高墙飞檐 4 连金骷髅币弧
        for (let k = 0; k < 4; k++) {
          coins.push({
            id: `c-${idx}-fs-w${k}`,
            x: wallX,
            y: 2.35 + Math.sin((k / 3) * Math.PI) * 1.45,
            zOffset: 5.0 + k * 4.4,
            gold: true,
          });
        }
        break;
      }

      case 'guillotine_gauntlet': {
        const laneOrder = this.rng.next() < 0.5 ? [0, 2, 1] : [2, 0, 1];
        const rows = difficulty < 0.45 ? [7.0, 16.5] : [6.5, 13.0, 19.5];
        const hasBeam = this.trapPool.includes('low_beam') && this.rng.next() < 0.65;
        if (hasBeam) {
          addTrap('low_beam', 0, 1.05, 10.0, 0, TRACK_HALF_WIDTH);
        }
        for (let b = 0; b < rows.length; b++) {
          const safeLi = laneOrder[b % laneOrder.length];
          for (const bl of lanes) {
            if (bl === safeLi) continue;
            if (b === 1 && bl === laneOrder[2] && difficulty < 0.55) continue;
            addTrap('guillotine', TRACK_LANES[bl], 0, rows[b], b * 1.1 + bl * 0.7);
          }
          coins.push({
            id: `c-${idx}-gg-${b}`,
            x: TRACK_LANES[safeLi],
            y: 0.95,
            zOffset: rows[b],
            gold: b === rows.length - 1,
          });
          if (b + 1 < rows.length) {
            const nextSafeLi = laneOrder[(b + 1) % laneOrder.length];
            const midZ = (rows[b] + rows[b + 1]) * 0.5;
            const midX = (TRACK_LANES[safeLi] + TRACK_LANES[nextSafeLi]) * 0.5;
            coins.push({
              id: `c-${idx}-ggm-${b}`,
              x: midX,
              y: hasBeam && Math.abs(midZ - 10.0) < 2.2 ? 0.45 : 0.95,
              zOffset: midZ,
              gold: false,
            });
          }
        }
        break;
      }

      case 'wall_spike_zigzag': {
        const startLeft = this.rng.next() < 0.5;
        const canFullChasm =
          difficulty > 0.35 &&
          this.lastFloor === 'solid' &&
          this.segmentsSinceChasm >= 2 &&
          !this.isNextAdventureChasm(idx + 1);
        floor = canFullChasm ? 'gap_full' : startLeft ? 'gap_left' : 'gap_right';
        hasLeftWall = true;
        hasRightWall = true;
        const firstSign = startLeft ? -1 : 1;
        if (floor === 'gap_full') {
          addTrap('wall_spike', firstSign * TRACK_HALF_WIDTH, 2.65, 15.5, 0);
          const startX = firstSign * (PLAYER_MAX_X - 0.40);
          const endX = -startX;
          for (let k = 0; k < 5; k++) {
            const u = k / 4;
            coins.push({
              id: `c-${idx}-ws-${k}`,
              x: startX + (endX - startX) * u,
              y: 2.95 + Math.sin(u * Math.PI) * 1.85,
              zOffset: 4.5 + k * 4.0,
              gold: true,
            });
          }
        } else {
          // Alternate HIGH wall-spike (with LOW wall-run line) vs LOW wall-spike (with HIGH wall-run line)!
          const highSpike = this.rng.next() < 0.5;
          const spikeY = highSpike ? 3.65 : 1.85;
          addTrap('wall_spike', firstSign * TRACK_HALF_WIDTH, spikeY, 13.0, 0);
          const wallX = firstSign * (PLAYER_MAX_X - 0.36);
          for (let k = 0; k < 5; k++) {
            const u = k / 4;
            coins.push({
              id: `c-${idx}-wsw-${k}`,
              x: wallX,
              y: highSpike
                ? 1.45 + Math.sin(u * Math.PI) * 0.25
                : 3.15 + Math.sin(u * Math.PI) * 1.15,
              zOffset: 4.5 + k * 3.9,
              gold: k >= 2,
            });
          }
          const safeLane = startLeft ? 2 : 0;
          addCoinLine(TRACK_LANES[safeLane], [6.5, 12.5, 18.5], 0.95, true);
        }
        break;
      }

      case 'laser_crossfire': {
        const firstLane = this.rng.pick([0, 2] as const);
        const secondLane = firstLane === 0 ? 2 : 0;
        addTrap('laser_bar', TRACK_LANES[firstLane], 0, 8.0, this.rng.next() * Math.PI);
        if (difficulty >= 0.35) {
          addTrap('laser_bar', TRACK_LANES[secondLane], 0, 17.0, this.rng.next() * Math.PI);
        } else {
          addTrap('boost_pad', TRACK_LANES[1], 0.05, 17.5, 0);
        }
        // Safe center lane sightline completely outside both 2.44m rotating beams + optional inner-wing beam jump coin!
        addCoinLine(TRACK_LANES[1], [5.0, 8.5, 12.5, 16.5, 20.0], 0.95, true);
        coins.push({
          id: `c-${idx}-lc-wing`,
          x: firstLane === 0 ? -1.75 : 1.75,
          y: 1.85,
          zOffset: 8.0,
          gold: true,
        });
        break;
      }

      case 'roller_crush': {
        addTrap('spiked_roller', TRACK_LANES[1], 0, 8.0, this.rng.next() * Math.PI);
        const hasSecondRoller = difficulty >= 0.4;
        if (hasSecondRoller) {
          addTrap('spiked_roller', TRACK_LANES[1], 0, 17.5, this.rng.next() * Math.PI + 1.5);
        } else {
          addTrap('barrel', TRACK_LANES[this.rng.pick([0, 2] as const)], 0, 16.5, 0);
          addTrap('boost_pad', TRACK_LANES[1], 0.05, 17.5, 0);
        }
        // Crisp 5-coin jump parabola over the sweeping spiked roller (rollerTop = 0.96m)
        coins.push(
          { id: `c-${idx}-rc-0`, x: 0, y: 0.95, zOffset: 4.8, gold: false },
          { id: `c-${idx}-rc-1`, x: 0, y: 1.78, zOffset: 6.4, gold: false },
          { id: `c-${idx}-rc-2`, x: 0, y: 2.38, zOffset: 8.0, gold: true },
          { id: `c-${idx}-rc-3`, x: 0, y: 1.78, zOffset: 9.6, gold: false },
          { id: `c-${idx}-rc-4`, x: 0, y: 0.95, zOffset: 12.8, gold: false }
        );
        if (hasSecondRoller) {
          coins.push(
            { id: `c-${idx}-rc-5`, x: 0, y: 1.78, zOffset: 15.9, gold: false },
            { id: `c-${idx}-rc-6`, x: 0, y: 2.38, zOffset: 17.5, gold: true },
            { id: `c-${idx}-rc-7`, x: 0, y: 1.78, zOffset: 19.1, gold: false },
            { id: `c-${idx}-rc-8`, x: 0, y: 0.95, zOffset: 20.8, gold: false }
          );
        } else {
          coins.push({ id: `c-${idx}-rc-b`, x: 0, y: 1.0, zOffset: 17.5, gold: true });
        }
        break;
      }

      case 'recovery_run': {
        // Rhythmic coin-reward breather stretch after intense gauntlets/chasms: solid footing, zero fatal traps!
        floor = 'solid';
        const rewardLane = this.rng.pick(lanes);
        const sideLane = rewardLane === 1 ? 0 : 1;
        const crateLane = (3 - rewardLane - sideLane) as 0 | 1 | 2;
        if (difficulty > 0.55) {
          addTrap('stumble_crate', TRACK_LANES[crateLane], 0, 10.0, 0);
        }
        addTrap('boost_pad', TRACK_LANES[rewardLane], 0.05, 17.5, 0);
        const startX = TRACK_LANES[sideLane];
        const endX = TRACK_LANES[rewardLane];
        for (let k = 0; k < 6; k++) {
          const u = k / 5;
          coins.push({
            id: `c-${idx}-rec-${k}`,
            x: startX + (endX - startX) * Math.min(1, u * 1.35),
            y: 0.95,
            zOffset: 4.5 + k * 3.0,
            gold: k >= 4,
          });
        }
        if ((hasLeftWall || hasRightWall) && this.rng.next() < 0.5) {
          const wallX = hasLeftWall ? -(PLAYER_MAX_X - 0.36) : PLAYER_MAX_X - 0.36;
          for (let k = 0; k < 3; k++) {
            coins.push({
              id: `c-${idx}-recw-${k}`,
              x: wallX,
              y: 2.35 + Math.sin((k / 2) * Math.PI) * 1.1,
              zOffset: 7.0 + k * 4.5,
              gold: true,
            });
          }
        }
        break;
      }
    }

    // Periodic corridor tactical powerup orb if segment didn't already emit a sky-route orb;
    // tougher stages & limitless Endless drop breakthrough items more frequently before intense hazard stretches!
    const densePowerupCadence =
      this.mode === 'endless' || this.world === 'trials' || this.stage >= 3 ? idx % 3 === 2 : idx % 4 === 3;
    if (powerups.length === 0 && idx >= 2 && (densePowerupCadence || arch === 'recovery_run') && floor !== 'gap_full') {
      const candidateZOffsets = [14.5, 10.5, 17.0, 7.5];
      let placed = false;
      for (const zOrb of candidateZOffsets) {
        if (placed) break;
        const safeLaneCandidates = lanes.filter((l) => {
          const lx = TRACK_LANES[l];
          const candidatePw: PowerupPlacement = {
            id: `pw-${idx}-probe`,
            kind: 'magnet',
            x: lx,
            y: 1.25,
            zOffset: zOrb,
          };
          const probeSeg: TrackSegmentSpec = {
            index: idx,
            world: this.world,
            zStart,
            length: SEGMENT_LENGTH,
            floor,
            hasLeftWall,
            hasRightWall,
            hasRoof,
            traps,
            coins,
          };
          return isPowerupPlacementSafe(probeSeg, candidatePw);
        });
        if (safeLaneCandidates.length > 0) {
          const orbLane = this.rng.pick(safeLaneCandidates);
          const nearLowBeam = traps.some(
            (t) => t.kind === 'low_beam' && Math.abs(t.zOffset - zOrb) < 2.6
          );
          powerups.push({
            id: `pw-${idx}-lane`,
            kind: this.pickPowerupKind(traps, floor, difficulty, arch === 'recovery_run'),
            x: TRACK_LANES[orbLane],
            y: nearLowBeam ? 0.58 : 1.25,
            zOffset: zOrb,
          });
          placed = true;
        }
      }
    }

    return {
      index: idx,
      world: this.world,
      zStart,
      length: SEGMENT_LENGTH,
      floor,
      hasLeftWall,
      hasRightWall,
      hasRoof,
      isGatehouse,
      traps,
      coins,
      ...(powerups.length > 0 ? { powerups } : {}),
    };
  }

  private pickPowerupKind(
    traps: TrapPlacement[] = [],
    floor: FloorPattern = 'solid',
    difficulty = 0.5,
    isRecovery = false
  ): PowerupKind {
    // Context-aware tactical "卡关道具" bias so players get clutch tools tailored to the current choke hazard!
    const hasTimingTrap = traps.some(
      (t) =>
        t.kind === 'guillotine' ||
        t.kind === 'laser_bar' ||
        t.kind === 'mace' ||
        t.kind === 'sawblade' ||
        t.kind === 'crossbow'
    );
    const hasHeavyFloorTrap = traps.some(
      (t) =>
        t.kind === 'spikes' ||
        t.kind === 'spiked_roller' ||
        t.kind === 'rolling_boulder' ||
        t.kind === 'flame_vent' ||
        t.kind === 'wall_spike'
    );

    if (isRecovery) {
      return this.rng.pick([
        'shield_orb',
        'chrono_hourglass',
        'magnet',
        'double_coins',
        'ghost_cloak',
        'spring_coil',
        'ward_bell',
        'combo_heart',
      ] as const);
    }
    if (floor === 'gap_center' || floor === 'gap_left' || floor === 'gap_right' || hasHeavyFloorTrap) {
      return this.rng.pick([
        'sky_wings',
        'shield_orb',
        'shockwave_bomb',
        'ghost_cloak',
        'fury_dash',
        'chrono_hourglass',
        'spring_coil',
      ] as const);
    }
    if (hasTimingTrap || difficulty >= 0.65) {
      return this.rng.pick([
        'chrono_hourglass',
        'ghost_cloak',
        'shockwave_bomb',
        'shield_orb',
        'fury_dash',
        'sky_wings',
        'ward_bell',
        'grip_boots',
        'combo_heart',
      ] as const);
    }
    return this.rng.pick([
      'magnet',
      'double_coins',
      'fury_dash',
      'shield_orb',
      'chrono_hourglass',
      'ghost_cloak',
      'sky_wings',
      'shockwave_bomb',
      'spring_coil',
      'combo_heart',
      'ward_bell',
      'grip_boots',
    ] as const);
  }

  private pickFromFeatured(candidates: readonly TrapKind[], fallback: TrapKind): TrapKind {
    if (this.mode === 'endless') {
      return this.rng.pick(candidates);
    }
    const allowed = candidates.filter((k) => this.trapPool.includes(k));
    return allowed.length > 0 ? this.rng.pick(allowed) : fallback;
  }

  private pickGroundTrap(hasRoof: boolean): TrapKind {
    const pool = this.trapPool.filter(
      (k) =>
        k !== 'glider_gate' &&
        k !== 'boost_pad' &&
        k !== 'jump_pad' &&
        k !== 'crossbow' &&
        k !== 'low_beam' &&
        k !== 'wall_spike' &&
        (hasRoof || (k !== 'stalactite' && k !== 'falling_ceiling'))
    );
    return pool.length > 0 ? this.rng.pick(pool) : 'spikes';
  }

  private resolveHasRoof(idx: number): boolean {
    if (this.roofMode === 'open') return false;
    if (this.roofMode === 'vaulted') return true;
    return Math.floor(idx / 3) % 2 === 1;
  }

  private buildGliderChasmSegment(idx: number, zStart: number): TrackSegmentSpec {
    const zList = [2.5, 5.5, 9.0, 13.0, 17.0, 21.0];
    const yList = [1.35, 2.05, 2.75, 3.15, 3.20, 3.05];
    const coins: CoinPlacement[] = zList.map((zOffset, k) => ({
      id: `cg-${idx}-${k}`,
      x: Math.min(1, k / 2) * Math.sin(k * 0.85) * 2.8,
      y: yList[k],
      zOffset,
      gold: k >= 2,
    }));
    return {
      index: idx,
      world: this.world,
      zStart,
      length: SEGMENT_LENGTH,
      floor: 'glider_chasm',
      hasLeftWall: false,
      hasRightWall: false,
      hasRoof: false,
      isGatehouse: !this.prevIsGatehouse && !this.isNextAdventureGatehouse(idx + 1),
      traps: [
        {
          id: `t-glider-${idx}`,
          kind: 'glider_gate',
          x: 0,
          y: 0,
          zOffset: 2.5,
          phase: 0,
        },
      ],
      coins,
    };
  }
}

export function hasFloorAtPosition(seg: TrackSegmentSpec, x: number, localZ: number): boolean {
  if (seg.floor === 'solid') return true;
  if (localZ < FLOOR_CUTS.LIP_LENGTH || localZ > seg.length - FLOOR_CUTS.LIP_LENGTH) return true;

  switch (seg.floor) {
    case 'gap_left':
      return x > -FLOOR_CUTS.SIDE_GAP_EDGE;
    case 'gap_right':
      return x < FLOOR_CUTS.SIDE_GAP_EDGE;
    case 'gap_center':
      return Math.abs(x) > FLOOR_CUTS.CENTER_GAP_HALF;
    case 'narrow_center':
      return Math.abs(x) <= FLOOR_CUTS.NARROW_CENTER_HALF;
    case 'gap_full':
    case 'glider_chasm':
      return false;
  }
}
