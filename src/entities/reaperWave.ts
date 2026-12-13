import * as THREE from 'three';
import { TRACK_LANES } from '../core/constants';

export type ReaperWavePhase = 'IDLE' | 'TELEGRAPH' | 'ACTIVE';

export interface ReaperWaveStepResult {
  telegraphedLaneX: number | null;
  launched: boolean;
  hitPlayer: boolean;
  dodgedPos?: { x: number; y: number; z: number };
}

/**
 * Grimmy's active telegraphed spectral scythe slash wave:
 *  - Every ~12-16s (after 130m in Endless or Stage >= 2 Adventure), Grimmy locks one of the 3 lanes
 *    and projects a 1.3s pulsing red laser warning carpet ahead of Fred.
 *  - Then launches a fast glowing crescent scythe blade sweeping along that lane (height 0..1.55m).
 *  - Sidestepping OR jumping cleanly over it dodges safely and awards a Near-Miss trick!
 */
export class ReaperWaveManager {
  public readonly group = new THREE.Group();
  public phase: ReaperWavePhase = 'IDLE';
  public laneX = 0;
  public waveZ = 0;

  private timer = 0;
  private cooldown = 11.0;
  private dodgedAwarded = false;
  private hitConsumed = false;
  private elapsed = 0;
  private random: () => number = Math.random;

  private readonly telegraphMesh: THREE.Mesh;
  private readonly telegraphMat: THREE.MeshBasicMaterial;
  private readonly bladeGroup = new THREE.Group();
  private readonly bladeMesh: THREE.Mesh;
  private readonly bladeMat: THREE.MeshBasicMaterial;
  private readonly innerRing: THREE.Mesh;
  private readonly innerRingMat: THREE.MeshBasicMaterial;

  constructor() {
    this.telegraphMat = new THREE.MeshBasicMaterial({
      color: 0xff2846,
      transparent: true,
      opacity: 0.45,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    this.telegraphMesh = new THREE.Mesh(new THREE.PlaneGeometry(2.3, 44), this.telegraphMat);
    this.telegraphMesh.rotation.x = -Math.PI * 0.5;
    this.telegraphMesh.position.y = 0.06;
    this.telegraphMesh.visible = false;

    this.bladeMat = new THREE.MeshBasicMaterial({
      color: 0x4effd6,
      transparent: true,
      opacity: 0.92,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    this.bladeMesh = new THREE.Mesh(new THREE.TorusGeometry(1.15, 0.16, 10, 28, Math.PI * 1.15), this.bladeMat);
    this.bladeMesh.rotation.z = -Math.PI * 0.08;
    this.innerRingMat = new THREE.MeshBasicMaterial({
      color: 0xff3b6e,
      transparent: true,
      opacity: 0.42,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    this.innerRing = new THREE.Mesh(
      new THREE.PlaneGeometry(2.35, 1.35),
      this.innerRingMat
    );
    this.innerRing.position.y = 0.65;
    this.bladeGroup.add(this.bladeMesh, this.innerRing);
    this.bladeGroup.visible = false;

    this.group.add(this.telegraphMesh, this.bladeGroup);
  }

  reset(initialCooldown = 6.5, random: () => number = Math.random): void {
    this.random = random;
    this.elapsed = 0;
    this.laneX = 0;
    this.waveZ = 0;
    this.phase = 'IDLE';
    this.timer = 0;
    this.cooldown = initialCooldown;
    this.dodgedAwarded = false;
    this.hitConsumed = false;
    this.telegraphMesh.visible = false;
    this.bladeGroup.visible = false;
  }

  /** Immediately shatter an active ReaperWave when blocked by Shield / Ghost Cloak / Fury Dash. */
  deflectWave(): void {
    if (this.phase !== 'ACTIVE') return;
    this.hitConsumed = true;
    this.dodgedAwarded = true;
    this.bladeGroup.visible = false;
    this.telegraphMesh.visible = false;
    this.phase = 'IDLE';
    this.cooldown = Math.max(7.5, this.cooldown);
  }

  update(
    dt: number,
    enabled: boolean,
    playerX: number,
    playerY: number,
    playerZ: number,
    forwardSpeed: number,
    grimmyDist: number,
    canAttack: boolean,
    trapTimeScale = 1.0,
    endlessTier = 1
  ): ReaperWaveStepResult {
    const out: ReaperWaveStepResult = {
      telegraphedLaneX: null,
      launched: false,
      hitPlayer: false,
    };
    const effDt = dt * trapTimeScale;
    this.elapsed += effDt;

    if (!enabled) {
      this.telegraphMesh.visible = false;
      this.bladeGroup.visible = false;
      return out;
    }

    if (this.phase === 'IDLE') {
      this.telegraphMesh.visible = false;
      this.bladeGroup.visible = false;
      if (canAttack) {
        this.cooldown -= effDt;
        if (this.cooldown <= 0) {
          // Pick closest lane so the warning is exciting and relevant!
          let bestLane: number = TRACK_LANES[1];
          let bestD = Infinity;
          for (const lx of TRACK_LANES) {
            const d = Math.abs(lx - playerX);
            if (d < bestD) {
              bestD = d;
              bestLane = lx;
            }
          }
          this.laneX = bestLane;
          this.phase = 'TELEGRAPH';
          this.timer = Math.max(0.72, 1.32 - Math.max(0, endlessTier - 1) * 0.055);
          this.dodgedAwarded = false;
          this.hitConsumed = false;
          out.telegraphedLaneX = this.laneX;
        }
      }
      return out;
    }

    if (this.phase === 'TELEGRAPH') {
      this.timer -= effDt;
      this.telegraphMesh.visible = true;
      this.telegraphMesh.position.set(this.laneX, 0.06, playerZ - 14.0);
      this.telegraphMat.opacity = 0.28 + Math.abs(Math.sin(this.elapsed * 18.0)) * 0.45;
      this.bladeGroup.visible = false;

      if (this.timer <= 0) {
        this.phase = 'ACTIVE';
        this.waveZ = playerZ + Math.max(4.0, Math.min(12.0, grimmyDist + 1.5));
        this.timer = 1.45;
        this.telegraphMesh.visible = true;
        out.launched = true;
      }
      return out;
    }

    // ACTIVE sweeping forward along target lane!
    this.timer -= effDt;
    const waveSpeed = forwardSpeed + 18.0 + Math.max(0, endlessTier - 1) * 2.2;
    this.waveZ -= waveSpeed * effDt;

    this.telegraphMesh.visible = this.timer > 0.45;
    this.telegraphMesh.position.set(this.laneX, 0.06, playerZ - 16.0);
    this.telegraphMat.opacity = 0.25;

    this.bladeGroup.visible = true;
    this.bladeGroup.position.set(this.laneX, 0.88, this.waveZ);
    this.bladeMesh.rotation.y += dt * 14.0;
    this.bladeGroup.scale.setScalar(1.0 + Math.sin(this.elapsed * 22) * 0.07);

    const dx = Math.abs(playerX - this.laneX);
    const dz = Math.abs(playerZ - this.waveZ);
    if (!this.hitConsumed && dz < 0.95 && dx < 1.05 && playerY < 1.50) {
      this.hitConsumed = true;
      out.hitPlayer = true;
    } else if (!this.hitConsumed && !this.dodgedAwarded && this.waveZ < playerZ - 1.35) {
      this.dodgedAwarded = true;
      if (dx < 4.5 || playerY >= 1.50) {
        out.dodgedPos = { x: playerX, y: playerY, z: playerZ };
      }
    }

    if (this.timer <= 0 || this.waveZ < playerZ - 36.0) {
      this.phase = 'IDLE';
      this.cooldown = Math.max(5.5, 14.0 - Math.max(0, endlessTier - 1) * 1.05) + this.random() * 3.5;
      this.telegraphMesh.visible = false;
      this.bladeGroup.visible = false;
    }

    return out;
  }

  dispose(): void {
    this.telegraphMesh.geometry.dispose();
    this.telegraphMat.dispose();
    this.bladeMesh.geometry.dispose();
    this.bladeMat.dispose();
    this.innerRing.geometry.dispose();
    this.innerRingMat.dispose();
  }
}
