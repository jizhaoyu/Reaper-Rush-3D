import { PHYSICS } from './constants';

export interface LoopCallbacks {
  onFrame?: (dt: number) => void;
  onFixedUpdate: (dt: number) => void;
  onRender: (alpha: number, realDt: number) => void;
}

export class FixedStepGameLoop {
  private rafId: number | null = null;
  private lastTime = 0;
  private accumulator = 0;
  private running = false;
  private renderInterval = 0;
  private renderBudget = 0;
  private renderElapsed = 0;
  private renderPending = true;
  public timeScale = 1.0;
  public fps = 60;
  private fpsSamples = 0;
  private fpsTimer = 0;

  constructor(private readonly callbacks: LoopCallbacks) {}

  /** Limit drawing only; fixed-step simulation keeps running at its normal rate. Zero uses the display refresh rate. */
  setRenderFps(fps: number): void {
    const interval = Number.isFinite(fps) && fps > 0 ? 1 / fps : 0;
    if (interval === this.renderInterval) return;
    this.renderInterval = interval;
    this.renderBudget = 0;
    this.renderPending = true;
  }

  start(): void {
    if (this.running) return;
    this.running = true;
    this.resetClock();
    this.rafId = requestAnimationFrame(this.tick);
  }

  /** Reset frame clock & sub-step accumulator (call on tab-resume or unpause to prevent dt spikes). */
  resetClock(): void {
    this.lastTime = typeof performance !== 'undefined' ? performance.now() : 0;
    this.accumulator = 0;
    this.renderBudget = 0;
    this.renderElapsed = 0;
    this.renderPending = true;
    this.fpsSamples = 0;
    this.fpsTimer = 0;
  }

  stop(): void {
    this.running = false;
    this.accumulator = 0;
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
  }

  private tick = (now: number): void => {
    if (!this.running) return;
    const rawDt = Math.min(0.05, Math.max(0.0001, (now - this.lastTime) / 1000));
    this.lastTime = now;
    // Controls must keep polling while simulation is paused or rendering is throttled.
    this.callbacks.onFrame?.(rawDt);
    if (!this.running) return;

    this.fpsTimer += rawDt;
    this.renderElapsed += rawDt;
    this.renderBudget += rawDt;

    if (this.timeScale <= 0) {
      this.accumulator = 0;
    } else {
      this.accumulator += rawDt * this.timeScale;
      const step = PHYSICS.FIXED_DT;
      let guard = 0;
      while (this.accumulator + 1e-12 >= step && guard < 8) {
        this.callbacks.onFixedUpdate(step);
        if (!this.running) return;
        if (this.timeScale <= 0) {
          this.accumulator = 0;
          break;
        }
        this.accumulator = Math.max(0, this.accumulator - step);
        guard++;
      }
      if (guard >= 8 && this.accumulator > step) {
        this.accumulator = step * 0.5;
      }
    }

    if (this.renderPending || this.renderInterval === 0 || this.renderBudget + 1e-9 >= this.renderInterval) {
      const alpha = Math.min(1, this.accumulator / PHYSICS.FIXED_DT);
      const elapsed = this.renderElapsed;
      this.renderElapsed = 0;
      // A slow display may miss several drawing slots; never repay them as a later GPU burst.
      this.renderBudget = this.renderInterval > 0
        ? Math.max(0, this.renderBudget - this.renderInterval) % this.renderInterval
        : 0;
      this.renderPending = false;
      this.fpsSamples++;
      // Rendering at 15/30 fps must still animate the complete elapsed real time.
      this.callbacks.onRender(alpha, elapsed);
      if (!this.running) return;
    }
    if (this.fpsTimer >= 0.4) {
      this.fps = Math.round(this.fpsSamples / this.fpsTimer);
      this.fpsSamples = 0;
      this.fpsTimer = 0;
    }
    if (this.running) this.rafId = requestAnimationFrame(this.tick);
  };
}
