import type { Object3D } from 'three';
import type { TrackSegmentSpec } from '../core/types';
import type { RenderedSegment, TrapRuntime } from '../world/trackRenderer';
import { ParkourPhysics } from './parkourPhysics';

interface TransformState {
  position: number[];
  quaternion: number[];
  scale: number[];
  visible: boolean;
}

interface TrapState {
  id: string;
  liveX: number;
  liveY: number;
  liveZ: number;
  activeHazard: boolean;
  shattered: boolean;
  closestMargin: number;
  hadPassWindow: boolean;
  nearMissAwarded: boolean;
  group: TransformState;
  parts: Record<string, TransformState>;
}

export interface FailureCheckpoint {
  player: ParkourPhysics;
  elapsed: number;
  trapClock: number;
  segments: TrackSegmentSpec[];
  traps: TrapState[];
}

// Copy every own physics field, including private input/coyote timers. Replaying only
// position/velocity changes jump availability and would teach a different obstacle.
function clonePlayer(player: ParkourPhysics): ParkourPhysics {
  return Object.assign(new ParkourPhysics({ ...player.skills }, player.baseSpeed, player.maxSpeed, player.isEndless),
    player, { skills: { ...player.skills } });
}

function captureTransform(object: Object3D): TransformState {
  return { position: object.position.toArray(), quaternion: object.quaternion.toArray(),
    scale: object.scale.toArray(), visible: object.visible };
}

function restoreTransform(object: Object3D, state: TransformState): void {
  object.position.fromArray(state.position);
  object.quaternion.fromArray(state.quaternion);
  object.scale.fromArray(state.scale);
  object.visible = state.visible;
}

export function captureFailureCheckpoint(player: ParkourPhysics, rendered: RenderedSegment[], elapsed: number, trapClock: number): FailureCheckpoint {
  const nearby = rendered.filter(segment => segment.spec.zStart >= player.z - 96 &&
    segment.spec.zStart - segment.spec.length <= player.z + 24);
  return {
    player: clonePlayer(player), elapsed, trapClock,
    segments: nearby.map(segment => {
      const spec = structuredClone(segment.spec);
      spec.coins.forEach((coin, index) => { coin.collected = segment.coins[index]?.collected ?? coin.collected; });
      spec.powerups?.forEach((powerup, index) => { powerup.collected = segment.powerups[index]?.collected ?? powerup.collected; });
      return spec;
    }),
    traps: nearby.flatMap(segment => segment.traps.map(trap => ({
      id: trap.spec.id, liveX: trap.liveX, liveY: trap.liveY, liveZ: trap.liveZ,
      activeHazard: trap.activeHazard, shattered: trap.shattered,
      closestMargin: trap.closestMargin, hadPassWindow: trap.hadPassWindow, nearMissAwarded: trap.nearMissAwarded,
      group: captureTransform(trap.group),
      parts: Object.fromEntries(Object.entries(trap.animParts).map(([key, part]) => [key, captureTransform(part)])),
    }))),
  };
}

export function restoreFailureTraps(segments: RenderedSegment[], checkpoint: FailureCheckpoint): void {
  const states = new Map(checkpoint.traps.map(state => [state.id, state]));
  for (const segment of segments) for (const trap of segment.traps) {
    const state = states.get(trap.spec.id);
    if (!state) continue;
    for (const key of ['liveX', 'liveY', 'liveZ', 'activeHazard', 'shattered', 'closestMargin', 'hadPassWindow', 'nearMissAwarded'] as const) {
      (trap as TrapRuntime)[key] = state[key] as never;
    }
    restoreTransform(trap.group, state.group);
    for (const [key, part] of Object.entries(state.parts)) {
      if (trap.animParts[key]) restoreTransform(trap.animParts[key], part);
    }
  }
}

/** A bounded, in-memory history; never serialized into the player's save. */
export class FailurePracticeHistory {
  private checkpoints: FailureCheckpoint[] = [];
  get size(): number { return this.checkpoints.length; }
  clear(): void { this.checkpoints = []; }
  shouldRecord(distance: number): boolean {
    return !this.checkpoints.length || distance - this.checkpoints[this.checkpoints.length - 1].player.distance >= 4;
  }
  record(checkpoint: FailureCheckpoint): void {
    if (!this.shouldRecord(checkpoint.player.distance)) return;
    this.checkpoints.push(checkpoint);
    this.checkpoints = this.checkpoints.filter(item => item.player.distance >= checkpoint.player.distance - 56);
  }
  forFailure(distance: number): FailureCheckpoint | null {
    const before = this.checkpoints.filter(item => item.player.distance < distance - 3);
    if (!before.length) return null;
    const target = distance - 30;
    return before.reduce((best, item) => Math.abs(item.player.distance - target) < Math.abs(best.player.distance - target) ? item : best);
  }
}

export class FailurePracticeSession {
  public streak = 0;
  public complete = false;
  public readonly finishDistance: number;
  constructor(public readonly checkpoint: FailureCheckpoint, public readonly failureDistance: number) {
    this.finishDistance = failureDistance + 10;
  }
  createPlayer(): ParkourPhysics { return clonePlayer(this.checkpoint.player); }
  observe(distance: number, hit: boolean): 'running' | 'failed' | 'passed' | 'complete' {
    if (this.complete) return 'complete';
    if (hit) { this.streak = 0; return 'failed'; }
    if (distance < this.finishDistance) return 'running';
    this.streak++;
    this.complete = this.streak >= 3;
    return this.complete ? 'complete' : 'passed';
  }
}
