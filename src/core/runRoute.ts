import type { GameMode, WorldId } from './types';

/** Keeps only the active run's seed; retries regenerate mutable placements from scratch. */
export class RunRoute {
  private target = '';
  public seed = 0;

  constructor(private readonly random: () => number = Math.random) {}

  begin(mode: GameMode, world: WorldId, stage: number, reuse = false): number {
    const target = `${mode}/${world}/${stage}`;
    if (reuse && target === this.target && this.seed !== 0) return this.seed;
    const candidate = Math.floor(this.random() * 0xffffffff) >>> 0;
    // A new route must change even if the RNG repeats a value (or returns zero).
    this.seed = candidate !== 0 && candidate !== this.seed ? candidate : (this.seed % 0xfffffffe) + 1;
    this.target = target;
    return this.seed;
  }
}
