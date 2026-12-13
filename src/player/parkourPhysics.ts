import { PHYSICS, PLAYER_MAX_X } from '../core/constants';
import type { ParkourActionState, PlayerInputFrame, PowerupKind, SkillLevels } from '../core/types';

export interface FloorContactInfo {
  hasFloor: boolean;
  hasLeftWall: boolean;
  hasRightWall: boolean;
  floorY?: number;
  standingBlocked?: boolean;
}

export interface PhysicsStepOutcome {
  jumped: boolean;
  doubleJumped: boolean;
  birdFlapped: boolean;
  wallAttached: boolean;
  wallBounced: boolean;
  slid: boolean;
  fastFell: boolean;
  landed: boolean;
  landingImpactSpeed: number;
  springRescued: boolean;
  fellInPit: boolean;
  shieldRecharged: boolean;
}

export class ParkourPhysics {
  public x = 0;
  public y = 0;
  public z = 0; // Runs into -Z
  public vx = 0;
  public vy = 0;
  public forwardSpeed: number;
  public distance = 0;
  public roll = 0; // Visual body lean angle (rad)
  public grounded = true;
  public action: ParkourActionState = 'RUN';

  public doubleJumpAvailable = true;
  public birdFlapAvailable = false;
  public birdFlapTimer = 0;
  public slideTimer = 0;
  public stumbleTimer = 0;
  public stumbleDuration = 0.75;
  public stumbleLockTimer = 0;
  public boostTimer = 0;
  public gliderGateTimer = 0;
  public invulnTimer = 0;
  /** Anti-stunlock grace after non-fatal stumble; never grants immunity to fatal traps like spikes. */
  public stumbleGraceTimer = 0;
  public magnetBoostTimer = 0;
  public doubleCoinsTimer = 0;
  public furyDashTimer = 0;
  public chronoTimer = 0;
  public ghostCloakTimer = 0;
  public skyWingsTimer = 0;
  public comboHeartTimer = 0;
  public wardBellTimer = 0;
  public gripBootsTimer = 0;
  public wallRunTimer = 0;
  public wallCooldown = 0; // Mirrors active/max cooldown for external inspection
  public glideTimeUsed = 0;

  // Fluid wall-climbing & wall-kick continuity telemetry
  public wallSide: -1 | 0 | 1 = 0;
  public wallBlend = 0; // Smooth 0..1 attachment blend
  public wallClimbPitch = 0; // Smooth climb pitch driven by vertical speed on wall
  public lastWallKickSide: -1 | 0 | 1 = 0;
  public wallKickTimer = 0;
  public wallChainCount = 0;

  public shieldCharges = 0;
  public springsRemaining = 0;
  private nextShieldRechargeDist = 999999;

  private coyoteTimer = 0;
  private jumpBufferTimer = 0;
  private slideBufferTimer = 0;
  private slideClearanceElapsed = 0;
  private fastFallSlamActive = false;
  private wallCoyoteTimer = 0;
  private wallCoyoteSide: -1 | 0 | 1 = 0;
  private wallCooldownL = 0;
  private wallCooldownR = 0;
  /** Anti-levitation lock: prevents re-attaching to the SAME wall before touching floor or bouncing off opposite wall */
  private lastWallSideUntilGround: -1 | 0 | 1 = 0;
  private wallDoubleJumpRefreshed = false;
  private wallDetachHold = 0;
  private wallEntryEaseTimer = 0;
  private wallEntryTargetVy = 0;
  private lastSafeX = 0;

  constructor(
    public readonly skills: SkillLevels,
    public readonly baseSpeed = PHYSICS.BASE_RUN_SPEED,
    public readonly maxSpeed = PHYSICS.MAX_RUN_SPEED,
    public readonly isEndless = false
  ) {
    this.forwardSpeed = baseSpeed;
    this.shieldCharges = skills.shield >= 1 ? 1 : 0;
    this.springsRemaining = skills.safetySpring;
    if (skills.shield === 2) {
      this.nextShieldRechargeDist = 450;
    } else if (skills.shield >= 3) {
      this.nextShieldRechargeDist = 320;
    }
  }

  getColliderHeight(): number {
    return this.action === 'SLIDE' ? PHYSICS.SLIDE_HEIGHT : PHYSICS.STAND_HEIGHT;
  }

  /** Normalized base speed progression 0..1 toward tier-1 target speed */
  getSpeedProgress(): number {
    if (this.maxSpeed <= this.baseSpeed) return 1;
    return Math.min(
      1,
      this.isEndless
        ? 1 - Math.exp(-this.distance / PHYSICS.ENDLESS_RAMP_DISTANCE)
        : this.distance / 2200
    );
  }

  /** Limitless progressive Endless difficulty tier (Tier 1, 2, 3... with no upper cap) */
  getEndlessDifficultyTier(): number {
    return this.isEndless ? 1 + Math.floor(this.distance / PHYSICS.ENDLESS_TIER_INTERVAL_M) : 1;
  }

  getTrapTimeScale(): number {
    return this.chronoTimer > 0 ? PHYSICS.CHRONO_TRAP_TIME_SCALE : 1.0;
  }

  isTrapPhasing(): boolean {
    return this.ghostCloakTimer > 0 || this.furyDashTimer > 0;
  }

  deflectsReaperWave(): boolean {
    return this.wardBellTimer > 0 || this.isTrapPhasing();
  }

  canStumble(): boolean {
    return this.invulnTimer <= 0 && this.stumbleGraceTimer <= 0 && this.gripBootsTimer <= 0;
  }

  getSafeX(): number {
    return this.lastSafeX;
  }

  getMagnetRadius(): number {
    const base = this.skills.magnet <= 0 ? 0 : [0, 4.2, 6.5, 9.2][Math.min(3, this.skills.magnet)];
    return this.magnetBoostTimer > 0 ? Math.max(base + 3.0, 11.5) : base;
  }

  triggerPowerup(kind: PowerupKind): void {
    if (kind === 'magnet') {
      this.magnetBoostTimer = PHYSICS.MAGNET_ORB_DURATION;
    } else if (kind === 'double_coins') {
      this.doubleCoinsTimer = PHYSICS.DOUBLE_COINS_ORB_DURATION;
    } else if (kind === 'fury_dash') {
      this.furyDashTimer = PHYSICS.FURY_DASH_DURATION;
      this.boostTimer = Math.max(this.boostTimer, PHYSICS.FURY_DASH_DURATION);
      this.stumbleTimer = 0;
      this.stumbleLockTimer = 0;
    } else if (kind === 'shield_orb') {
      this.shieldCharges = Math.min(PHYSICS.SHIELD_ORB_MAX_CHARGES, this.shieldCharges + 1);
      this.invulnTimer = Math.max(this.invulnTimer, 0.55);
    } else if (kind === 'chrono_hourglass') {
      this.chronoTimer = PHYSICS.CHRONO_ORB_DURATION;
    } else if (kind === 'ghost_cloak') {
      this.ghostCloakTimer = PHYSICS.GHOST_CLOAK_DURATION;
      this.stumbleTimer = 0;
      this.stumbleLockTimer = 0;
    } else if (kind === 'sky_wings') {
      this.skyWingsTimer = PHYSICS.SKY_WINGS_DURATION;
      this.vy = Math.max(this.vy, 11.4);
      this.grounded = false;
      this.coyoteTimer = 0;
      this.wallSide = 0;
      this.wallRunTimer = 0;
      this.slideTimer = 0;
      this.stumbleTimer = 0;
      this.stumbleLockTimer = 0;
      this.fastFallSlamActive = false;
      this.doubleJumpAvailable = true;
      this.birdFlapAvailable = false;
      this.birdFlapTimer = 0;
      this.action = 'GLIDE';
    } else if (kind === 'shockwave_bomb') {
      this.boostTimer = Math.max(this.boostTimer, PHYSICS.SHOCKWAVE_BOOST_DURATION);
      this.invulnTimer = Math.max(this.invulnTimer, 1.15);
      this.stumbleTimer = 0;
      this.stumbleLockTimer = 0;
    } else if (kind === 'spring_coil') {
      this.springsRemaining = Math.min(PHYSICS.SPRING_COIL_MAX_CHARGES, this.springsRemaining + 1);
    } else if (kind === 'combo_heart') {
      this.comboHeartTimer = PHYSICS.COMBO_HEART_DURATION;
    } else if (kind === 'ward_bell') {
      this.wardBellTimer = PHYSICS.WARD_BELL_DURATION;
    } else if (kind === 'grip_boots') {
      this.gripBootsTimer = PHYSICS.GRIP_BOOTS_DURATION;
      this.stumbleTimer = 0;
      this.stumbleLockTimer = 0;
      if (this.action === 'STUMBLE') this.action = this.grounded ? 'RUN' : 'JUMP';
    }
  }

  reviveFromFatal(): void {
    this.x = this.lastSafeX;
    this.y = Math.max(2.2, this.y + 1.5);
    this.vy = 11.0;
    this.vx = 0;
    this.grounded = false;
    this.wallSide = 0;
    this.wallRunTimer = 0;
    this.wallKickTimer = 0;
    this.wallCoyoteTimer = 0;
    this.wallCoyoteSide = 0;
    this.wallChainCount = 0;
    this.lastWallSideUntilGround = 0;
    this.slideTimer = 0;
    this.slideBufferTimer = 0;
    this.stumbleTimer = 0;
    this.stumbleLockTimer = 0;
    this.fastFallSlamActive = false;
    this.doubleJumpAvailable = true;
    this.birdFlapAvailable = false;
    this.birdFlapTimer = 0;
    this.action = 'DOUBLE_JUMP';
    this.invulnTimer = Math.max(this.invulnTimer, 2.4);
    this.stumbleGraceTimer = Math.max(this.stumbleGraceTimer, 1.6);
  }

  triggerBoost(): void {
    this.boostTimer = PHYSICS.BOOST_DURATION;
  }

  triggerJumpPad(): void {
    this.vy = PHYSICS.JUMP_PAD_VELOCITY;
    this.grounded = false;
    this.coyoteTimer = 0;
    this.jumpBufferTimer = 0;
    this.wallSide = 0;
    this.wallRunTimer = 0;
    this.wallCoyoteTimer = 0;
    this.wallCoyoteSide = 0;
    this.wallChainCount = 0;
    this.lastWallSideUntilGround = 0;
    this.wallDoubleJumpRefreshed = false;
    this.doubleJumpAvailable = true;
    this.birdFlapAvailable = false;
    this.birdFlapTimer = 0;
    this.slideTimer = 0;
    this.slideBufferTimer = 0;
    this.fastFallSlamActive = false;
    this.action = 'DOUBLE_JUMP';
  }

  triggerGliderGate(): void {
    this.gliderGateTimer = PHYSICS.GLIDER_GATE_DURATION;
    this.vy = Math.max(this.vy, 5.5);
    this.grounded = false;
    this.coyoteTimer = 0;
    this.jumpBufferTimer = 0;
    this.birdFlapAvailable = false;
    this.birdFlapTimer = 0;
    this.wallSide = 0;
    this.wallRunTimer = 0;
    this.wallCoyoteTimer = 0;
    this.wallCoyoteSide = 0;
    this.slideTimer = 0;
    this.slideBufferTimer = 0;
    this.fastFallSlamActive = false;
    this.action = 'GLIDE';
  }

  triggerStumble(knockbackUp = 0): void {
    if (!this.canStumble()) return;
    const durations = [0.75, 0.55, 0.40, 0.28];
    this.stumbleTimer = durations[Math.min(3, this.skills.fastRecovery)];
    this.stumbleDuration = this.stumbleTimer;
    this.stumbleLockTimer = Math.min(0.11, this.stumbleTimer * 0.35);
    this.slideTimer = 0;
    this.slideBufferTimer = 0;
    this.birdFlapTimer = 0;
    this.fastFallSlamActive = false;
    this.wallSide = 0;
    this.wallRunTimer = 0;
    this.wallCoyoteTimer = 0;
    this.wallCoyoteSide = 0;
    this.action = 'STUMBLE';
    if (knockbackUp > 0) {
      this.vy = Math.max(this.vy, knockbackUp);
      this.grounded = false;
    }
    this.stumbleGraceTimer = 0.72;
  }

  consumeShieldIfAvailable(): boolean {
    if (this.shieldCharges > 0) {
      this.shieldCharges--;
      this.invulnTimer = 0.9;
      if (this.skills.shield >= 2) {
        const interval = this.skills.shield >= 3 ? 320 : 450;
        this.nextShieldRechargeDist = this.distance + interval;
      }
      return true;
    }
    return false;
  }

  getShieldRechargeProgress(): number {
    if (this.skills.shield < 2 || this.shieldCharges >= 1) return 0;
    const interval = this.skills.shield >= 3 ? 320 : 450;
    const remaining = Math.max(0, this.nextShieldRechargeDist - this.distance);
    return Math.max(0.01, Math.min(1, 1 - remaining / interval));
  }

  step(dt: number, input: PlayerInputFrame, contact: FloorContactInfo): PhysicsStepOutcome {
    const out: PhysicsStepOutcome = {
      jumped: false,
      doubleJumped: false,
      birdFlapped: false,
      wallAttached: false,
      wallBounced: false,
      slid: false,
      fastFell: false,
      landed: false,
      landingImpactSpeed: 0,
      springRescued: false,
      fellInPit: false,
      shieldRecharged: false,
    };

    if (this.action === 'DEAD' || this.action === 'VICTORY') {
      return out;
    }

    const floorY = contact.floorY ?? 0;

    // 1. Timers
    if (this.invulnTimer > 0) this.invulnTimer = Math.max(0, this.invulnTimer - dt);
    if (this.stumbleGraceTimer > 0) this.stumbleGraceTimer = Math.max(0, this.stumbleGraceTimer - dt);
    if (this.boostTimer > 0) this.boostTimer = Math.max(0, this.boostTimer - dt);
    if (this.gliderGateTimer > 0) this.gliderGateTimer = Math.max(0, this.gliderGateTimer - dt);
    if (this.magnetBoostTimer > 0) this.magnetBoostTimer = Math.max(0, this.magnetBoostTimer - dt);
    if (this.doubleCoinsTimer > 0) this.doubleCoinsTimer = Math.max(0, this.doubleCoinsTimer - dt);
    if (this.furyDashTimer > 0) this.furyDashTimer = Math.max(0, this.furyDashTimer - dt);
    if (this.chronoTimer > 0) this.chronoTimer = Math.max(0, this.chronoTimer - dt);
    if (this.ghostCloakTimer > 0) this.ghostCloakTimer = Math.max(0, this.ghostCloakTimer - dt);
    if (this.skyWingsTimer > 0) this.skyWingsTimer = Math.max(0, this.skyWingsTimer - dt);
    if (this.comboHeartTimer > 0) this.comboHeartTimer = Math.max(0, this.comboHeartTimer - dt);
    if (this.wardBellTimer > 0) this.wardBellTimer = Math.max(0, this.wardBellTimer - dt);
    if (this.gripBootsTimer > 0) this.gripBootsTimer = Math.max(0, this.gripBootsTimer - dt);
    if (this.wallCooldownL > 0) this.wallCooldownL = Math.max(0, this.wallCooldownL - dt);
    if (this.wallCooldownR > 0) this.wallCooldownR = Math.max(0, this.wallCooldownR - dt);
    this.wallCooldown = Math.max(this.wallCooldownL, this.wallCooldownR);
    if (this.wallCoyoteTimer > 0) this.wallCoyoteTimer = Math.max(0, this.wallCoyoteTimer - dt);
    if (this.wallKickTimer > 0) this.wallKickTimer = Math.max(0, this.wallKickTimer - dt);
    if (this.stumbleLockTimer > 0) this.stumbleLockTimer = Math.max(0, this.stumbleLockTimer - dt);
    if (this.stumbleTimer > 0) {
      this.stumbleTimer = Math.max(0, this.stumbleTimer - dt);
      if (this.stumbleTimer === 0 && this.action === 'STUMBLE') {
        this.action = this.grounded ? 'RUN' : 'JUMP';
      }
    }
    if (this.birdFlapTimer > 0) {
      this.birdFlapTimer = Math.max(0, this.birdFlapTimer - dt);
      if (this.birdFlapTimer === 0 && this.action === 'BIRD_FLAP') {
        this.action = this.grounded ? 'RUN' : 'JUMP';
      }
    }

    // 2. Speed Progression: Endless Mode accelerates without any hard upper ceiling!
    const isCurrentlyWallRunning = this.action === 'WALL_RUN_L' || this.action === 'WALL_RUN_R';
    const progressRatio = this.getSpeedProgress();
    const endlessExcessM = this.isEndless ? Math.max(0, this.distance - 750) : 0;
    const endlessUnboundedGain = this.isEndless ? Math.pow(endlessExcessM / 260, 0.72) * 1.45 : 0;
    let targetSpeed = this.baseSpeed + (this.maxSpeed - this.baseSpeed) * progressRatio + endlessUnboundedGain;
    if (isCurrentlyWallRunning) targetSpeed *= 1.06;
    if (this.boostTimer > 0) targetSpeed *= this.furyDashTimer > 0 ? PHYSICS.FURY_DASH_MULTIPLIER : PHYSICS.BOOST_MULTIPLIER;
    if (this.gliderGateTimer > 0 || this.skyWingsTimer > 0) targetSpeed *= 1.08;
    if (this.stumbleTimer > 0 && this.furyDashTimer <= 0 && this.ghostCloakTimer <= 0) targetSpeed *= 0.68;
    this.forwardSpeed += (targetSpeed - this.forwardSpeed) * Math.min(1, dt * 5.0);

    const dz = this.forwardSpeed * dt;
    this.z -= dz;
    this.distance += dz;

    // Shield recharge check
    if (this.skills.shield >= 2 && this.distance >= this.nextShieldRechargeDist) {
      const interval = this.skills.shield >= 3 ? 320 : 450;
      this.nextShieldRechargeDist += interval;
      if (this.shieldCharges < 1) {
        this.shieldCharges = 1;
        out.shieldRecharged = true;
      }
    }

    // 3. Continuous Lateral Steering (agility scales smoothly at extreme Endless speeds so dodging stays fair!)
    const airControlBonus = this.skills.doubleJump >= 2 ? 1.12 : 1.0;
    const steerControl = this.grounded ? 1.0 : 0.88 * airControlBonus;
    const highSpeedAgility =
      this.isEndless && this.forwardSpeed > 18
        ? 1.0 + Math.min(1.5, (this.forwardSpeed - 18) * 0.032)
        : 1.0;
    if (isCurrentlyWallRunning) {
      // Magnetic wall hug: keep Fred planted cleanly flush against the tall masonry while climbing!
      const wallSign = this.action === 'WALL_RUN_L' ? -1 : 1;
      const targetWallX = wallSign * PLAYER_MAX_X;
      const pushingAway = wallSign < 0 ? input.moveX > 0.35 : input.moveX < -0.35;
      if (pushingAway) {
        this.wallDetachHold += dt;
        if (this.wallDetachHold >= 0.11) {
          // Deliberate smooth peel-off from wall!
          this.vx = -wallSign * 6.5;
          this.wallCoyoteTimer = PHYSICS.WALL_COYOTE_TIME;
          this.wallCoyoteSide = wallSign;
          this.action = 'JUMP';
          this.wallSide = 0;
          this.wallRunTimer = 0;
          if (wallSign < 0) this.wallCooldownL = 0.24;
          else this.wallCooldownR = 0.24;
          this.wallDetachHold = 0;
        }
      } else {
        this.wallDetachHold = 0;
        this.x += (targetWallX - this.x) * Math.min(1, dt * 18.0);
        this.vx = 0;
      }
    } else {
      this.wallDetachHold = 0;
      if (Math.abs(input.moveX) > 0.01) {
        const reversing = Math.abs(this.vx) > 0.45 && Math.sign(input.moveX) !== Math.sign(this.vx);
        const reverseMult = reversing ? PHYSICS.LATERAL_REVERSE_MULT : 1.0;
        this.vx += input.moveX * PHYSICS.LATERAL_ACCEL * steerControl * highSpeedAgility * reverseMult * dt;
        const cap =
          PHYSICS.LATERAL_MAX_SPEED *
          highSpeedAgility *
          (this.gliderGateTimer > 0 || this.skyWingsTimer > 0 ? 1.15 : 1.0);
        this.vx = Math.max(-cap, Math.min(cap, this.vx));
      } else {
        // Preserve effortless cross-hall ballistic glide right after a wall-kick so L<->R wall chains feel silky!
        const dampRate = this.wallKickTimer > 0 ? PHYSICS.LATERAL_DAMPING * 0.12 : PHYSICS.LATERAL_DAMPING;
        const damp = Math.exp(-dampRate * dt);
        this.vx *= damp;
        if (Math.abs(this.vx) < 0.05) this.vx = 0;
      }
      this.x += this.vx * dt;
    }

    // Preserve pre-clamp impact velocity so cross-hall ballistic glides attach cleanly to the opposite wall!
    const preClampVx = this.vx;
    if (this.x < -PLAYER_MAX_X) {
      this.x = -PLAYER_MAX_X;
      if (this.vx < 0) this.vx = 0;
    } else if (this.x > PLAYER_MAX_X) {
      this.x = PLAYER_MAX_X;
      if (this.vx > 0) this.vx = 0;
    }

    // 4. Jump Buffering, Slide Buffering & Coyote Time
    if (this.grounded) {
      this.coyoteTimer = PHYSICS.COYOTE_TIME;
      this.doubleJumpAvailable = true;
      this.birdFlapAvailable = false;
      this.birdFlapTimer = 0;
      this.glideTimeUsed = 0;
      this.wallRunTimer = 0;
      this.wallSide = 0;
      this.wallChainCount = 0;
      this.lastWallSideUntilGround = 0;
      this.wallDoubleJumpRefreshed = false;
      this.wallCooldownL = 0;
      this.wallCooldownR = 0;
      if (contact.hasFloor) {
        this.lastSafeX = Math.max(-4.2, Math.min(4.2, this.x));
      }
    } else {
      this.coyoteTimer = Math.max(0, this.coyoteTimer - dt);
    }

    if (input.jumpPressed) {
      this.jumpBufferTimer = PHYSICS.JUMP_BUFFER;
    } else {
      this.jumpBufferTimer = Math.max(0, this.jumpBufferTimer - dt);
    }

    if (input.slidePressed) {
      if (this.action !== 'SLIDE' || this.slideTimer < 0.18) {
        this.slideBufferTimer = 0.16;
      }
    } else {
      this.slideBufferTimer = Math.max(0, this.slideBufferTimer - dt);
    }

    // 5. Anti-Levitation Wall-Run Engagement:
    //    - Strictly forbids re-attaching to the SAME wall before landing or bouncing off opposite wall
    //    - Caps wall latches to WALL_MAX_CHAINS_PER_AIR (2) before touching ground
    //    - Prevents climbing past wall crest (WALL_CLIMB_MAX_Y)
    const wallReach = 0.80;
    const nearLeftWall = contact.hasLeftWall && this.x <= -PLAYER_MAX_X + wallReach;
    const nearRightWall = contact.hasRightWall && this.x >= PLAYER_MAX_X - wallReach;
    const isWallRunningNow = this.action === 'WALL_RUN_L' || this.action === 'WALL_RUN_R';

    if (
      !this.grounded &&
      !isWallRunningNow &&
      !this.fastFallSlamActive &&
      this.gliderGateTimer <= 0 &&
      this.stumbleLockTimer <= 0 &&
      this.wallChainCount < PHYSICS.WALL_MAX_CHAINS_PER_AIR &&
      this.y > 0.28 &&
      this.y < PHYSICS.WALL_CLIMB_MAX_Y + 0.55 &&
      this.vy > -19.5
    ) {
      const wantsLeft =
        nearLeftWall &&
        this.wallCooldownL <= 0 &&
        this.lastWallSideUntilGround !== -1 &&
        (input.moveX < -0.10 || preClampVx < -2.4 || (this.wallKickTimer > 0 && this.lastWallKickSide === 1));
      const wantsRight =
        nearRightWall &&
        this.wallCooldownR <= 0 &&
        this.lastWallSideUntilGround !== 1 &&
        (input.moveX > 0.10 || preClampVx > 2.4 || (this.wallKickTimer > 0 && this.lastWallKickSide === -1));

      if (wantsLeft || wantsRight) {
        const side: -1 | 1 = wantsLeft ? -1 : 1;
        this.wallChainCount++;
        const isSecondChain = this.wallChainCount >= 2;
        this.action = wantsLeft ? 'WALL_RUN_L' : 'WALL_RUN_R';
        this.wallSide = side;
        this.lastWallSideUntilGround = side;
        this.wallRunTimer = isSecondChain ? PHYSICS.WALL_RUN_MAX_TIME * 0.78 : PHYSICS.WALL_RUN_MAX_TIME;
        const baseEntry = isSecondChain ? PHYSICS.WALL_CLIMB_ENTRY_VY * 0.65 : PHYSICS.WALL_CLIMB_ENTRY_VY;
        this.wallEntryTargetVy = Math.min(6.4, Math.max(this.vy * 0.45 + 2.2, baseEntry));
        this.vy = this.vy < 0 ? this.vy * 0.25 + this.wallEntryTargetVy * 0.35 : Math.max(this.vy, this.wallEntryTargetVy * 0.65);
        this.wallEntryEaseTimer = 0.12;
        this.vx *= 0.2;
        this.wallKickTimer = 0;
        this.slideBufferTimer = 0;
        this.stumbleTimer = 0;
        this.stumbleLockTimer = 0;
        this.birdFlapTimer = 0;
        this.fastFallSlamActive = false;
        if (!this.wallDoubleJumpRefreshed) {
          this.doubleJumpAvailable = true;
          this.birdFlapAvailable = false;
          this.wallDoubleJumpRefreshed = true;
        }
        out.wallAttached = true;
      }
    }

    // 6. Jump / Wall-Kick (with Wall-Coyote grace!) / Double Jump execution
    if (this.jumpBufferTimer > 0 && !contact.standingBlocked) {
      const activeWallSide: -1 | 0 | 1 =
        this.action === 'WALL_RUN_L'
          ? -1
          : this.action === 'WALL_RUN_R'
          ? 1
          : this.wallCoyoteTimer > 0
          ? this.wallCoyoteSide
          : 0;

      if (activeWallSide !== 0) {
        const pushDir = activeWallSide < 0 ? 1 : -1;
        this.vx = pushDir * PHYSICS.WALL_BOUNCE_VX;
        // Climbing wall-kick retains slight upward momentum for dramatic multi-wall vertical climbs!
        this.vy = Math.max(PHYSICS.WALL_BOUNCE_VY, this.vy * 0.35 + PHYSICS.WALL_BOUNCE_VY);
        this.action = 'JUMP';
        this.wallSide = 0;
        this.wallRunTimer = 0;
        this.wallCoyoteTimer = 0;
        this.wallCoyoteSide = 0;
        this.coyoteTimer = 0;
        // Only cool down the wall we just kicked off so Fred can immediately chain onto the OPPOSITE wall!
        if (activeWallSide < 0) {
          this.wallCooldownL = 0.45;
          this.wallCooldownR = 0;
        } else {
          this.wallCooldownR = 0.45;
          this.wallCooldownL = 0;
        }
        this.lastWallKickSide = activeWallSide;
        this.wallKickTimer = 0.38;
        this.jumpBufferTimer = 0;
        this.slideBufferTimer = 0;
        this.fastFallSlamActive = false;
        if (!this.wallDoubleJumpRefreshed) {
          this.doubleJumpAvailable = true;
          this.birdFlapAvailable = false;
          this.wallDoubleJumpRefreshed = true;
        }
        out.wallBounced = true;
      } else if (this.coyoteTimer > 0 && this.stumbleLockTimer <= 0) {
        this.vy = PHYSICS.JUMP_VELOCITY;
        this.grounded = false;
        this.coyoteTimer = 0;
        this.jumpBufferTimer = 0;
        this.slideTimer = 0;
        this.slideBufferTimer = 0;
        this.stumbleTimer = 0;
        this.stumbleLockTimer = 0;
        this.birdFlapAvailable = false;
        this.birdFlapTimer = 0;
        this.fastFallSlamActive = false;
        this.action = 'JUMP';
        out.jumped = true;
      } else if (this.doubleJumpAvailable && this.skills.doubleJump >= 1 && this.stumbleLockTimer <= 0) {
        const djBoost = [1.0, 1.0, 1.12, 1.22][Math.min(3, this.skills.doubleJump)];
        this.vy = PHYSICS.DOUBLE_JUMP_BASE * djBoost;
        this.doubleJumpAvailable = false;
        this.birdFlapAvailable = true;
        this.birdFlapTimer = 0;
        this.jumpBufferTimer = 0;
        this.wallKickTimer = 0;
        this.slideBufferTimer = 0;
        this.stumbleTimer = 0;
        this.stumbleLockTimer = 0;
        this.fastFallSlamActive = false;
        this.action = 'DOUBLE_JUMP';
        if (this.skills.doubleJump >= 3) {
          this.boostTimer = Math.max(this.boostTimer, 0.35);
        }
        out.doubleJumped = true;
      } else if (this.skyWingsTimer > 0 && this.stumbleLockTimer <= 0) {
        // Sky Wings allows unlimited mid-air wing flaps to soar over long hazard gauntlets!
        this.vy = 11.4;
        this.birdFlapAvailable = false;
        this.birdFlapTimer = 0;
        this.jumpBufferTimer = 0;
        this.wallKickTimer = 0;
        this.slideBufferTimer = 0;
        this.stumbleTimer = 0;
        this.stumbleLockTimer = 0;
        this.fastFallSlamActive = false;
        this.action = 'GLIDE';
        out.doubleJumped = true;
      } else if (
        this.birdFlapAvailable &&
        !this.grounded &&
        this.gliderGateTimer <= 0 &&
        this.stumbleLockTimer <= 0
      ) {
        // 3rd Space/W press after Double Jump: spread bare arms like a bird and gain a light airborne lift!
        this.birdFlapAvailable = false;
        this.birdFlapTimer = PHYSICS.BIRD_FLAP_DURATION;
        this.vy = Math.max(
          this.vy,
          Math.min(PHYSICS.BIRD_FLAP_MAX_VY, Math.max(this.vy + PHYSICS.BIRD_FLAP_ADD_VY, PHYSICS.BIRD_FLAP_MIN_VY))
        );
        this.jumpBufferTimer = 0;
        this.wallKickTimer = 0;
        this.slideBufferTimer = 0;
        this.stumbleTimer = 0;
        this.stumbleLockTimer = 0;
        this.fastFallSlamActive = false;
        this.action = 'BIRD_FLAP';
        out.birdFlapped = true;
      }
    }

    // 7. Slide, Buffered Slide, or Fast-Fall Slam (cancels stumble after 110ms flinch, wall-run & glider cleanly into instant landing slide)
    if (this.grounded && this.stumbleLockTimer <= 0 && this.slideBufferTimer > 0 && this.action !== 'SLIDE') {
      this.slideTimer = PHYSICS.SLIDE_DURATION;
      this.slideClearanceElapsed = 0;
      this.slideBufferTimer = 0;
      this.stumbleTimer = 0;
      this.stumbleLockTimer = 0;
      this.fastFallSlamActive = false;
      this.action = 'SLIDE';
      out.slid = true;
    } else if (input.slidePressed && !this.grounded && this.stumbleLockTimer <= 0) {
      this.stumbleTimer = 0;
      this.stumbleLockTimer = 0;
      const wasFlapping = this.birdFlapTimer > 0 || this.action === 'BIRD_FLAP';
      this.birdFlapTimer = 0;
      const wasGliding = this.gliderGateTimer > 0 || this.action === 'GLIDE';
      const wasWallRunning = this.action === 'WALL_RUN_L' || this.action === 'WALL_RUN_R';
      if (this.vy > PHYSICS.FAST_FALL_VELOCITY + 0.5 || wasGliding || wasWallRunning || wasFlapping) {
        out.fastFell = true;
      }
      this.vy = Math.min(this.vy, PHYSICS.FAST_FALL_VELOCITY);
      this.fastFallSlamActive = true;
      // Generous slam-to-slide buffer so tapping S off wall-run or glider transitions seamlessly into instant slide!
      this.slideBufferTimer = Math.max(this.slideBufferTimer, 0.28);
      if (wasGliding) {
        this.gliderGateTimer = 0;
        this.action = 'JUMP';
      } else if (wasFlapping) {
        this.action = 'JUMP';
      } else if (wasWallRunning) {
        if (this.action === 'WALL_RUN_L') {
          this.wallCooldownL = 0.32;
          this.vx = Math.max(this.vx, 4.8);
        } else {
          this.wallCooldownR = 0.32;
          this.vx = Math.min(this.vx, -4.8);
        }
        this.action = 'JUMP';
        this.wallSide = 0;
        this.wallRunTimer = 0;
        this.wallKickTimer = 0;
        this.wallCoyoteTimer = 0;
        this.wallCoyoteSide = 0;
      }
    }

    if (this.slideTimer > 0 || this.action === 'SLIDE') {
      const remainingSlideTime = this.slideTimer;
      this.slideTimer = Math.max(0, this.slideTimer - dt);
      if (this.slideTimer === 0 && this.action === 'SLIDE') {
        // Count only time beyond the normal slide, so clearance never grants a fresh slide.
        this.slideClearanceElapsed += Math.max(0, dt - remainingSlideTime);
        if (!this.grounded || !contact.standingBlocked || this.slideClearanceElapsed >= PHYSICS.SLIDE_CLEARANCE_GRACE) {
          this.action = this.grounded ? 'RUN' : 'JUMP';
        }
      }
    }

    // 8. Vertical Physics (Smooth Upward-Arc Wall Climbing / Glider / Chicken Flap / Gravity)
    if (this.action === 'WALL_RUN_L' || this.action === 'WALL_RUN_R') {
      const sideSign: -1 | 1 = this.action === 'WALL_RUN_L' ? -1 : 1;
      this.wallSide = sideSign;
      this.wallRunTimer -= dt;
      const stillOnWall = sideSign < 0 ? contact.hasLeftWall && this.x <= -PLAYER_MAX_X + 0.95 : contact.hasRightWall && this.x >= PLAYER_MAX_X - 0.95;

      // Fluid athletic climbing arc:
      // 1) Initial 130ms smooth momentum-catch eases into upward surge with zero jolt!
      // 2) First ~55% climbs smoothly upward along tall walls; remaining ~45% crests gracefully over apex!
      const maxT = this.wallChainCount >= 2 ? PHYSICS.WALL_RUN_MAX_TIME * 0.78 : PHYSICS.WALL_RUN_MAX_TIME;
      const elapsedRatio = 1.0 - Math.max(0, this.wallRunTimer) / maxT;
      const holdingClimb = sideSign < 0 ? input.moveX < -0.1 : input.moveX > 0.1;
      const climbWindow = this.wallChainCount >= 2 ? 0.30 : 0.44;

      if (this.wallEntryEaseTimer > 0) {
        this.wallEntryEaseTimer = Math.max(0, this.wallEntryEaseTimer - dt);
        this.vy += (this.wallEntryTargetVy - this.vy) * Math.min(1, dt * 20.0);
      } else if (elapsedRatio < climbWindow && holdingClimb && this.y < PHYSICS.WALL_CLIMB_MAX_Y) {
        this.vy += (PHYSICS.WALL_CLIMB_HOLD_ACCEL - PHYSICS.GRAVITY * 0.26) * dt;
        this.vy = Math.max(0.4, Math.min(5.6, this.vy));
      } else {
        // Second half of wall-run steadily loses grip and pulls downward under gravity (no hovering!)
        const gravScale = elapsedRatio < 0.65 ? PHYSICS.WALL_RUN_GRAVITY_SCALE : PHYSICS.WALL_RUN_GRAVITY_SCALE * 2.8;
        this.vy -= PHYSICS.GRAVITY * gravScale * dt;
        this.vy = Math.max(this.vy, -5.8);
      }

      if (this.y > PHYSICS.WALL_CLIMB_MAX_Y && this.vy > 0) {
        this.vy *= Math.exp(-10.0 * dt);
      }

      if (this.wallRunTimer <= 0 || !stillOnWall) {
        // Wall-coyote grace only when the wall physically ends while Fred still has grip (not on stamina exhaustion!)
        if (!stillOnWall && this.wallRunTimer > 0) {
          this.wallCoyoteTimer = PHYSICS.WALL_COYOTE_TIME;
          this.wallCoyoteSide = sideSign;
        }
        this.action = 'JUMP';
        this.wallSide = 0;
        // Push gently away from wall on stamina expiry so Fred cannot re-glue to the wall
        if (this.wallRunTimer <= 0) {
          this.vx = -sideSign * 4.2;
        }
        if (sideSign < 0) this.wallCooldownL = 0.50;
        else this.wallCooldownR = 0.50;
      }
    } else if (this.gliderGateTimer > 0) {
      const targetGlideY = 3.2;
      const dy = targetGlideY - this.y;
      this.vy += (dy * 3.5 - this.vy * 2.4) * dt;
      this.action = 'GLIDE';
      this.grounded = false;
    } else if (this.skyWingsTimer > 0 && !this.grounded && !this.fastFallSlamActive) {
      this.vy -= PHYSICS.GRAVITY * dt;
      if (this.vy < PHYSICS.GLIDE_MAX_FALL_SPEED) {
        this.vy = PHYSICS.GLIDE_MAX_FALL_SPEED;
      }
      if (this.action !== 'DOUBLE_JUMP') {
        this.action = 'GLIDE';
      }
    } else if (!this.grounded) {
      const flappingNow = this.birdFlapTimer > 0 && !this.fastFallSlamActive;
      const shortHopCut =
        !input.jumpHeld &&
        this.action === 'JUMP' &&
        this.vy > 3.6 &&
        this.gliderGateTimer <= 0 &&
        this.skyWingsTimer <= 0 &&
        !flappingNow &&
        this.wallKickTimer <= 0 &&
        this.invulnTimer <= 0;
      const gravScale = flappingNow
        ? PHYSICS.BIRD_FLAP_GRAVITY_SCALE
        : shortHopCut
        ? PHYSICS.SHORT_HOP_GRAVITY_MULT
        : 1.0;
      this.vy -= PHYSICS.GRAVITY * gravScale * dt;
      if (flappingNow && this.action !== 'SLIDE') {
        this.action = 'BIRD_FLAP';
      } else if (this.action === 'GLIDE' || (this.action === 'BIRD_FLAP' && !flappingNow)) {
        this.action = 'JUMP';
      }
    }

    // Integrate Y
    const prevY = this.y;
    this.y += this.vy * dt;

    // 9. Floor Landing & Pit Handling
    if (contact.hasFloor) {
      if (this.y <= floorY && prevY >= floorY - 0.55 && this.vy <= 0) {
        if (!this.grounded) {
          out.landed = true;
          out.landingImpactSpeed = Math.abs(this.vy);
        }
        this.y = floorY;
        this.vy = 0;
        this.grounded = true;
        this.birdFlapAvailable = false;
        this.birdFlapTimer = 0;
        this.wallSide = 0;
        this.wallRunTimer = 0;
        this.wallKickTimer = 0;
        this.wallCoyoteTimer = 0;
        this.wallCoyoteSide = 0;
        this.wallChainCount = 0;
        this.lastWallSideUntilGround = 0;
        this.wallDoubleJumpRefreshed = false;
        this.wallCooldownL = 0;
        this.wallCooldownR = 0;
        if (contact.hasFloor) {
          this.lastSafeX = Math.max(-4.2, Math.min(4.2, this.x));
        }

        const chainSlide =
          this.stumbleLockTimer <= 0 && (this.slideBufferTimer > 0 || (this.fastFallSlamActive && input.slideHeld));
        this.fastFallSlamActive = false;

        // Immediate buffered jump on the exact landing frame (zero 1-frame dead delay!)
        if (this.jumpBufferTimer > 0 && this.stumbleLockTimer <= 0 && !contact.standingBlocked) {
          this.vy = PHYSICS.JUMP_VELOCITY;
          this.grounded = false;
          this.coyoteTimer = 0;
          this.jumpBufferTimer = 0;
          this.slideTimer = 0;
          this.slideBufferTimer = 0;
          this.stumbleTimer = 0;
          this.stumbleLockTimer = 0;
          this.action = 'JUMP';
          out.jumped = true;
        } else {
          this.coyoteTimer = PHYSICS.COYOTE_TIME;
          if (chainSlide) {
            this.stumbleTimer = 0;
            this.stumbleLockTimer = 0;
            this.slideTimer = PHYSICS.SLIDE_DURATION;
            this.slideClearanceElapsed = 0;
            this.slideBufferTimer = 0;
            this.action = 'SLIDE';
            out.slid = true;
          } else if (this.stumbleTimer > 0) {
            this.action = 'STUMBLE';
          } else if (this.slideTimer > 0 || this.action === 'SLIDE') {
            this.action = 'SLIDE';
          } else {
            this.action = 'RUN';
          }
        }
      } else if (this.grounded && this.y > floorY + 0.05) {
        this.grounded = false;
      }
    } else {
      if (this.grounded) {
        this.grounded = false;
        if (this.action === 'RUN' || this.action === 'SLIDE') {
          this.action = 'JUMP';
          this.slideTimer = 0;
        }
      }
    }

    // Pit death / Safety Spring Rescue
    if (this.y < PHYSICS.PIT_DEATH_Y) {
      if (this.springsRemaining > 0) {
        this.springsRemaining--;
        this.y = 0.25;
        this.vy = 16.8;
        this.x = this.lastSafeX;
        this.vx = 0;
        this.grounded = false;
        this.wallSide = 0;
        this.wallRunTimer = 0;
        this.wallKickTimer = 0;
        this.wallChainCount = 0;
        this.lastWallSideUntilGround = 0;
        this.slideTimer = 0;
        this.slideBufferTimer = 0;
        this.stumbleTimer = 0;
        this.stumbleLockTimer = 0;
        this.fastFallSlamActive = false;
        this.doubleJumpAvailable = true;
        this.birdFlapAvailable = false;
        this.birdFlapTimer = 0;
        this.action = 'DOUBLE_JUMP';
        this.invulnTimer = this.skills.safetySpring >= 3 ? 1.5 : 0.9;
        out.springRescued = true;
      } else {
        this.action = 'DEAD';
        out.fellInPit = true;
      }
    }

    // 10. Smooth Single-Authority Banking Roll, Wall Attachment Blend & Trajectory-Tangent Climb Pitch
    const onWall = this.action === 'WALL_RUN_L' || this.action === 'WALL_RUN_R';
    const targetBlend = onWall ? 1.0 : 0.0;
    this.wallBlend += (targetBlend - this.wallBlend) * Math.min(1, dt * 11.0);

    const trajAngle = Math.atan2(this.vy, Math.max(10, this.forwardSpeed));
    const targetClimbPitch = onWall ? Math.max(-0.24, Math.min(0.42, trajAngle)) : 0.0;
    this.wallClimbPitch += (targetClimbPitch - this.wallClimbPitch) * Math.min(1, dt * 9.5);

    // Calibrated ±0.44 rad (~±25°) procedural roll pairs cleanly with Blender skeleton ±23° bank (~48° athletic wall angle!)
    let targetRoll = -(this.vx / PHYSICS.LATERAL_MAX_SPEED) * 0.25;
    if (this.action === 'WALL_RUN_L') targetRoll = -0.44;
    if (this.action === 'WALL_RUN_R') targetRoll = 0.44;
    this.roll += (targetRoll - this.roll) * Math.min(1, dt * 10.5);

    return out;
  }
}
