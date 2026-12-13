import { describe, it, expect } from 'vitest';
import { ParkourPhysics } from '../src/player/parkourPhysics';
import { PHYSICS, PLAYER_MAX_X, createDefaultSave } from '../src/core/constants';
import type { PlayerInputFrame, SkillLevels } from '../src/core/types';

const IDLE_INPUT: PlayerInputFrame = {
  moveX: 0,
  jumpPressed: false,
  jumpHeld: false,
  slidePressed: false,
  slideHeld: false,
};

function makePhysics(skillOverrides: Partial<SkillLevels> = {}): ParkourPhysics {
  const skills = { ...createDefaultSave().skills, ...skillOverrides };
  return new ParkourPhysics(skills, 16, 30);
}

describe('ParkourPhysics State Machine', () => {
  it('steers continuously with inertia and clamps cleanly within corridor bounds', () => {
    const p = makePhysics();
    for (let i = 0; i < 60; i++) {
      p.step(PHYSICS.FIXED_DT, { ...IDLE_INPUT, moveX: 1 }, { hasFloor: true, hasLeftWall: true, hasRightWall: true });
    }
    expect(p.x).toBeGreaterThan(2.8);
    expect(p.x).toBeLessThanOrEqual(PLAYER_MAX_X + 0.01);
    expect(p.roll).toBeLessThan(0); // banking into right turn
  });

  it('executes jump, coyote time, and double jump cleanly', () => {
    const p = makePhysics({ doubleJump: 2 });
    // Step briefly off floor (within coyote window 110ms)
    for (let i = 0; i < 6; i++) {
      p.step(PHYSICS.FIXED_DT, IDLE_INPUT, { hasFloor: false, hasLeftWall: false, hasRightWall: false });
    }
    p.step(PHYSICS.FIXED_DT, { ...IDLE_INPUT, jumpPressed: true, jumpHeld: true }, { hasFloor: false, hasLeftWall: false, hasRightWall: false });
    expect(p.action).toBe('JUMP');
    expect(p.vy).toBeGreaterThan(10);

    // Advance airborne then trigger Double Jump
    for (let i = 0; i < 20; i++) {
      p.step(PHYSICS.FIXED_DT, IDLE_INPUT, { hasFloor: false, hasLeftWall: false, hasRightWall: false });
    }
    p.step(PHYSICS.FIXED_DT, { ...IDLE_INPUT, jumpPressed: true, jumpHeld: true }, { hasFloor: false, hasLeftWall: false, hasRightWall: false });
    expect(p.action).toBe('DOUBLE_JUMP');
    expect(p.vy).toBeGreaterThan(10);
  });

  it('compresses hitbox height during slide and recovers after slide duration', () => {
    const p = makePhysics();
    p.step(PHYSICS.FIXED_DT, { ...IDLE_INPUT, slidePressed: true, slideHeld: true }, { hasFloor: true, hasLeftWall: true, hasRightWall: true });
    expect(p.action).toBe('SLIDE');
    expect(p.getColliderHeight()).toBeCloseTo(PHYSICS.SLIDE_HEIGHT, 2);

    // Run past slide duration
    for (let i = 0; i < 95; i++) {
      p.step(PHYSICS.FIXED_DT, IDLE_INPUT, { hasFloor: true, hasLeftWall: true, hasRightWall: true });
    }
    expect(p.action).toBe('RUN');
    expect(p.getColliderHeight()).toBeCloseTo(PHYSICS.STAND_HEIGHT, 2);
  });

  it('keeps the slide hitbox below a low beam after timeout and stands on the first clear step', () => {
    const p = makePhysics();
    const lowBeam = { hasFloor: true, hasLeftWall: false, hasRightWall: false, standingBlocked: true };
    p.step(PHYSICS.FIXED_DT, { ...IDLE_INPUT, slidePressed: true }, lowBeam);

    for (let i = 1; i < 84; i++) p.step(PHYSICS.FIXED_DT, IDLE_INPUT, lowBeam);

    expect(p.action).toBe('SLIDE');
    expect(p.getColliderHeight()).toBe(PHYSICS.SLIDE_HEIGHT);
    expect(p.grounded).toBe(true);
    expect(p.y).toBe(0);

    const exit = p.step(PHYSICS.FIXED_DT, IDLE_INPUT, { ...lowBeam, standingBlocked: false });
    expect(p.action).toBe('RUN');
    expect(p.getColliderHeight()).toBe(PHYSICS.STAND_HEIGHT);
    expect(exit.slid).toBe(false);
    expect(exit.jumped).toBe(false);
  });

  it('caps automatic low-beam slide extension at about 300ms', () => {
    const p = makePhysics();
    const lowBeam = { hasFloor: true, hasLeftWall: false, hasRightWall: false, standingBlocked: true };
    p.step(PHYSICS.FIXED_DT, { ...IDLE_INPUT, slidePressed: true }, lowBeam);

    for (let i = 1; i < 112; i++) p.step(PHYSICS.FIXED_DT, IDLE_INPUT, lowBeam);
    // 112 fixed steps are 0.933s: the normal 0.64s slide plus under 0.3s grace.
    expect(p.action).toBe('SLIDE');

    p.step(PHYSICS.FIXED_DT, IDLE_INPUT, lowBeam);
    expect(p.action).toBe('RUN');
    expect(p.getColliderHeight()).toBe(PHYSICS.STAND_HEIGHT);
    for (let i = 0; i < 120; i++) p.step(PHYSICS.FIXED_DT, IDLE_INPUT, lowBeam);
    expect(p.action).toBe('RUN');
  });

  it('retains the original slide duration when there is room to stand', () => {
    const p = makePhysics();
    const floor = { hasFloor: true, hasLeftWall: false, hasRightWall: false };
    p.step(PHYSICS.FIXED_DT, { ...IDLE_INPUT, slidePressed: true }, floor);
    for (let i = 1; i < 76; i++) p.step(PHYSICS.FIXED_DT, IDLE_INPUT, floor);
    expect(p.action).toBe('SLIDE');

    p.step(PHYSICS.FIXED_DT, IDLE_INPUT, floor);
    expect(p.action).toBe('RUN');
    expect(p.getColliderHeight()).toBe(PHYSICS.STAND_HEIGHT);
  });

  it.each([24, 84])('buffers a jump under a low beam after %i slide steps and launches only after clearance', (slideSteps) => {
    const p = makePhysics({ doubleJump: 1 });
    const lowBeam = { hasFloor: true, hasLeftWall: false, hasRightWall: false, standingBlocked: true };
    p.step(PHYSICS.FIXED_DT, { ...IDLE_INPUT, slidePressed: true }, lowBeam);
    for (let i = 1; i < slideSteps; i++) p.step(PHYSICS.FIXED_DT, IDLE_INPUT, lowBeam);

    const blockedJump = p.step(PHYSICS.FIXED_DT, { ...IDLE_INPUT, jumpPressed: true, jumpHeld: true }, lowBeam);
    expect(blockedJump.jumped).toBe(false);
    expect(blockedJump.doubleJumped).toBe(false);
    expect(p.action).toBe('SLIDE');
    expect(p.grounded).toBe(true);
    expect(p.y).toBe(0);
    expect(p.vy).toBe(0);

    const clearJump = p.step(PHYSICS.FIXED_DT, { ...IDLE_INPUT, jumpHeld: true }, { ...lowBeam, standingBlocked: false });
    expect(clearJump.jumped).toBe(true);
    expect(p.action).toBe('JUMP');
    expect(p.grounded).toBe(false);
    expect(p.y).toBeGreaterThan(0);
  });

  it('does not execute a buffered landing jump while standing clearance is blocked', () => {
    const p = makePhysics();
    p.grounded = false;
    p.doubleJumpAvailable = false;
    p.action = 'JUMP';
    p.y = 0.02;
    p.vy = -6;

    const landing = p.step(
      PHYSICS.FIXED_DT,
      { ...IDLE_INPUT, jumpPressed: true, jumpHeld: true },
      { hasFloor: true, hasLeftWall: false, hasRightWall: false, standingBlocked: true }
    );
    expect(landing.landed).toBe(true);
    expect(landing.jumped).toBe(false);
    expect(p.grounded).toBe(true);
    expect(p.y).toBe(0);
    expect(p.vy).toBe(0);
  });

  it('engages wall run on side wall and launches opposite wall bounce', () => {
    const p = makePhysics();
    p.x = -(PLAYER_MAX_X - 0.18);
    p.y = 1.4;
    p.vy = 2.0;
    p.grounded = false;
    p.action = 'JUMP';

    p.step(PHYSICS.FIXED_DT, { ...IDLE_INPUT, moveX: -1, jumpHeld: true }, { hasFloor: false, hasLeftWall: true, hasRightWall: false });
    expect(p.action).toBe('WALL_RUN_L');

    // Jump off left wall -> bounces right (+vx) and upward (+vy)
    p.step(PHYSICS.FIXED_DT, { ...IDLE_INPUT, jumpPressed: true, jumpHeld: true }, { hasFloor: false, hasLeftWall: true, hasRightWall: false });
    expect(p.action).toBe('JUMP');
    expect(p.vx).toBeGreaterThan(7);
    expect(p.vy).toBeGreaterThan(10);
  });

  it('launches Fred skyward on jump_pad and rescues pit fall with safetySpring (with no chickenFlap hover)', () => {
    const p = makePhysics({ safetySpring: 1 });
    p.y = 0.2;
    p.vy = 0;
    p.grounded = true;

    // Trigger jump pad -> strong vertical launch & refreshed double jump
    p.triggerJumpPad();
    expect(p.vy).toBeGreaterThanOrEqual(PHYSICS.JUMP_PAD_VELOCITY - 0.1);
    expect(p.grounded).toBe(false);
    expect(p.doubleJumpAvailable).toBe(true);

    // Holding jump while falling without glider gate must NOT enter GLIDE (chickenFlap removed!)
    p.y = 3.0;
    p.vy = -12.0;
    p.action = 'JUMP';
    for (let i = 0; i < 15; i++) {
      p.step(PHYSICS.FIXED_DT, { ...IDLE_INPUT, jumpHeld: true }, { hasFloor: false, hasLeftWall: false, hasRightWall: false });
    }
    expect(p.action).not.toBe('GLIDE');

    // Simulate falling into deep pit -> safetySpring launches Fred back up!
    p.y = PHYSICS.PIT_DEATH_Y - 0.2;
    p.vy = -10;
    const outcome = p.step(PHYSICS.FIXED_DT, IDLE_INPUT, { hasFloor: false, hasLeftWall: false, hasRightWall: false });
    expect(outcome.springRescued).toBe(true);
    expect(outcome.fellInPit).toBe(false);
    expect(p.vy).toBeGreaterThan(14);
    expect(p.springsRemaining).toBe(0);

    // Second pit fall with 0 springs triggers pit death
    p.y = PHYSICS.PIT_DEATH_Y - 0.2;
    p.vy = -10;
    const outcome2 = p.step(PHYSICS.FIXED_DT, IDLE_INPUT, { hasFloor: false, hasLeftWall: false, hasRightWall: false });
    expect(outcome2.fellInPit).toBe(true);
  });

  it('prevents infinite same-wall levitation and caps wall chains per jump', () => {
    const p = makePhysics();
    p.x = -(PLAYER_MAX_X - 0.15);
    p.y = 1.6;
    p.vy = 2.0;
    p.grounded = false;
    p.action = 'JUMP';

    // Attach to left wall and hold moveX=-1 + jumpHeld indefinitely with no floor underneath
    let reattachedSameWall = false;
    let detachedOnce = false;
    for (let i = 0; i < 360; i++) {
      const res = p.step(
        PHYSICS.FIXED_DT,
        { ...IDLE_INPUT, moveX: -1, jumpHeld: true },
        { hasFloor: false, hasLeftWall: true, hasRightWall: true }
      );
      const act = p.action as string;
      if (i > 10 && act !== 'WALL_RUN_L') {
        detachedOnce = true;
      }
      if (detachedOnce && res.wallAttached && act === 'WALL_RUN_L') {
        reattachedSameWall = true;
      }
      if (res.fellInPit) break;
    }
    expect(detachedOnce).toBe(true);
    expect(reattachedSameWall).toBe(false);
    expect(p.action).toBe('DEAD'); // Must eventually fall instead of hovering forever!
  });

  it('climbs smoothly upward along tall walls, supports L<->R wall chains, and honors wall-coyote kick', () => {
    const p = makePhysics();
    p.x = -(PLAYER_MAX_X - 0.25);
    p.y = 1.0;
    p.vy = 2.0;
    p.grounded = false;
    p.action = 'JUMP';

    // Latch onto left wall -> upward climb surge & magnetic hug
    const attach = p.step(
      PHYSICS.FIXED_DT,
      { ...IDLE_INPUT, moveX: -1, jumpHeld: true },
      { hasFloor: false, hasLeftWall: true, hasRightWall: true }
    );
    expect(attach.wallAttached).toBe(true);
    expect(p.action).toBe('WALL_RUN_L');
    expect(p.wallChainCount).toBe(1);

    // Hold climb along tall wall for 0.6s -> climbs smoothly well above 2.6m!
    for (let i = 0; i < 72; i++) {
      p.step(
        PHYSICS.FIXED_DT,
        { ...IDLE_INPUT, moveX: -1, jumpHeld: true },
        { hasFloor: false, hasLeftWall: true, hasRightWall: true }
      );
    }
    expect(p.y).toBeGreaterThan(2.6);
    expect(p.wallBlend).toBeGreaterThan(0.85);

    // Kick off left wall -> wallKickTimer activates and RIGHT wall has zero cooldown for instant chain!
    const kick = p.step(
      PHYSICS.FIXED_DT,
      { ...IDLE_INPUT, jumpPressed: true, jumpHeld: true },
      { hasFloor: false, hasLeftWall: true, hasRightWall: true }
    );
    expect(kick.wallBounced).toBe(true);
    expect(p.wallKickTimer).toBeGreaterThan(0.25);
    expect(p.lastWallKickSide).toBe(-1);

    // Cross quickly to right wall and latch immediately (chain #2!)
    p.x = PLAYER_MAX_X - 0.15;
    const chainAttach = p.step(
      PHYSICS.FIXED_DT,
      { ...IDLE_INPUT, moveX: 1, jumpHeld: true },
      { hasFloor: false, hasLeftWall: true, hasRightWall: true }
    );
    expect(chainAttach.wallAttached).toBe(true);
    expect(p.action).toBe('WALL_RUN_R');
    expect(p.wallChainCount).toBe(2);

    // End of wall triggers wall-coyote grace -> jumping 60ms later still executes a clean wall-kick!
    p.step(PHYSICS.FIXED_DT, IDLE_INPUT, { hasFloor: false, hasLeftWall: false, hasRightWall: false });
    expect(p.action).toBe('JUMP');
    for (let i = 0; i < 6; i++) {
      p.step(PHYSICS.FIXED_DT, IDLE_INPUT, { hasFloor: false, hasLeftWall: false, hasRightWall: false });
    }
    const coyoteKick = p.step(
      PHYSICS.FIXED_DT,
      { ...IDLE_INPUT, jumpPressed: true, jumpHeld: true },
      { hasFloor: false, hasLeftWall: false, hasRightWall: false }
    );
    expect(coyoteKick.wallBounced).toBe(true);
    expect(p.vx).toBeLessThan(-10);
  });

  it('eases downward fall velocity smoothly into upward wall climb with zero single-frame jolt', () => {
    const p = makePhysics();
    p.x = -(PLAYER_MAX_X - 0.15);
    p.y = 2.0;
    p.vy = -6.0;
    p.grounded = false;
    p.action = 'JUMP';

    const attach = p.step(
      PHYSICS.FIXED_DT,
      { ...IDLE_INPUT, moveX: -1, jumpHeld: true },
      { hasFloor: false, hasLeftWall: true, hasRightWall: true }
    );
    expect(attach.wallAttached).toBe(true);
    // Should ease smoothly rather than teleporting straight from -6.0 to +6.4 in 8ms!
    expect(p.vy).toBeLessThan(3.5);

    // Within 0.12s of smooth catch-and-surge, upward climb velocity reaches athletic surge without jolt
    for (let i = 0; i < 14; i++) {
      p.step(
        PHYSICS.FIXED_DT,
        { ...IDLE_INPUT, moveX: -1, jumpHeld: true },
        { hasFloor: false, hasLeftWall: true, hasRightWall: true }
      );
    }
    expect(p.vy).toBeGreaterThan(4.0);
  });

  it('preserves smooth cross-hall glide momentum after a wall-kick even without holding opposite steer', () => {
    const p = makePhysics();
    p.x = -PLAYER_MAX_X;
    p.y = 2.4;
    p.vy = 3.0;
    p.grounded = false;
    p.action = 'WALL_RUN_L';
    p.wallSide = -1;
    p.wallRunTimer = 1.2;

    const kick = p.step(
      PHYSICS.FIXED_DT,
      { ...IDLE_INPUT, jumpPressed: true, jumpHeld: true },
      { hasFloor: false, hasLeftWall: true, hasRightWall: true }
    );
    expect(kick.wallBounced).toBe(true);

    // Let Fred glide for 0.36s with zero horizontal input — low wall-kick damping carries him > 4.0m across the hall!
    const startX = p.x;
    for (let i = 0; i < 44; i++) {
      p.step(PHYSICS.FIXED_DT, IDLE_INPUT, { hasFloor: false, hasLeftWall: true, hasRightWall: true });
    }
    expect(p.x - startX).toBeGreaterThan(4.0);
  });

  it('activates magnet, double_coins, and fury_dash powerup timers and boosts magnet radius & sprint speed', () => {
    const p = makePhysics();
    expect(p.getMagnetRadius()).toBe(0);

    p.triggerPowerup('magnet');
    expect(p.magnetBoostTimer).toBeCloseTo(PHYSICS.MAGNET_ORB_DURATION, 2);
    expect(p.getMagnetRadius()).toBeGreaterThanOrEqual(11.5);

    p.triggerPowerup('double_coins');
    expect(p.doubleCoinsTimer).toBeCloseTo(PHYSICS.DOUBLE_COINS_ORB_DURATION, 2);

    p.stumbleTimer = 0.5;
    p.action = 'STUMBLE';
    p.triggerPowerup('fury_dash');
    expect(p.furyDashTimer).toBeCloseTo(PHYSICS.FURY_DASH_DURATION, 2);
    expect(p.stumbleTimer).toBe(0);
    for (let i = 0; i < 40; i++) {
      p.step(PHYSICS.FIXED_DT, IDLE_INPUT, { hasFloor: true, hasLeftWall: false, hasRightWall: false });
    }
    expect(p.forwardSpeed).toBeGreaterThan(p.baseSpeed * 1.25);
  });

  it('chains jump -> fast-fall slam -> instant slide on landing and cancels wall-run via fast-fall', () => {
    const p = makePhysics();
    // 1. Jump into air, ascend briefly, then trigger fast-fall slam while holding slide
    p.step(PHYSICS.FIXED_DT, { ...IDLE_INPUT, jumpPressed: true, jumpHeld: true }, { hasFloor: true, hasLeftWall: false, hasRightWall: false });
    for (let i = 0; i < 18; i++) {
      p.step(PHYSICS.FIXED_DT, IDLE_INPUT, { hasFloor: false, hasLeftWall: false, hasRightWall: false });
    }
    const slam = p.step(PHYSICS.FIXED_DT, { ...IDLE_INPUT, slidePressed: true, slideHeld: true }, { hasFloor: false, hasLeftWall: false, hasRightWall: false });
    expect(slam.fastFell).toBe(true);
    expect(p.vy).toBeLessThanOrEqual(PHYSICS.FAST_FALL_VELOCITY + 0.1);

    // Land while holding slide -> seamless instant SLIDE with heavy impact speed!
    let landedInSlide = false;
    for (let i = 0; i < 60; i++) {
      const res = p.step(PHYSICS.FIXED_DT, { ...IDLE_INPUT, slideHeld: true }, { hasFloor: true, hasLeftWall: false, hasRightWall: false });
      if (res.landed) {
        expect(res.landingImpactSpeed).toBeGreaterThan(18);
        expect(res.slid).toBe(true);
        expect(p.action).toBe('SLIDE');
        expect(p.getColliderHeight()).toBeCloseTo(PHYSICS.SLIDE_HEIGHT, 2);
        landedInSlide = true;
        break;
      }
    }
    expect(landedInSlide).toBe(true);

    // Slide-to-jump cancel works immediately with zero deadframe
    const cancelJump = p.step(PHYSICS.FIXED_DT, { ...IDLE_INPUT, jumpPressed: true, jumpHeld: true }, { hasFloor: true, hasLeftWall: false, hasRightWall: false });
    expect(cancelJump.jumped).toBe(true);
    expect(p.action).toBe('JUMP');

    // 2. Wall-run -> fast-fall slam cleanly detaches from wall and sets cooldown
    p.x = -(PLAYER_MAX_X - 0.15);
    p.y = 2.0;
    p.vy = 2.0;
    p.grounded = false;
    p.action = 'WALL_RUN_L';
    p.wallSide = -1;
    p.wallRunTimer = 1.0;
    const wallCancel = p.step(PHYSICS.FIXED_DT, { ...IDLE_INPUT, slidePressed: true, slideHeld: true }, { hasFloor: false, hasLeftWall: true, hasRightWall: false });
    expect(wallCancel.fastFell).toBe(true);
    expect(p.action).toBe('JUMP');
    expect(p.wallSide).toBe(0);
  });

  it('auto-latches onto opposite wall via pre-clamp impact velocity even after releasing steer, and buffers pre-landing jump', () => {
    const p = makePhysics({ doubleJump: 1 });
    p.x = -PLAYER_MAX_X;
    p.y = 2.5;
    p.vy = 3.0;
    p.grounded = false;
    p.action = 'WALL_RUN_L';
    p.wallSide = -1;
    p.wallRunTimer = 1.1;

    p.step(PHYSICS.FIXED_DT, { ...IDLE_INPUT, jumpPressed: true, jumpHeld: true }, { hasFloor: false, hasLeftWall: true, hasRightWall: true });
    // Steer across the hall until approaching the right wall, then release steering before contact!
    let attachedRight = false;
    for (let i = 0; i < 140; i++) {
      const steer = p.x < 4.9 ? { ...IDLE_INPUT, moveX: 1 } : IDLE_INPUT;
      const res = p.step(PHYSICS.FIXED_DT, steer, { hasFloor: false, hasLeftWall: true, hasRightWall: true });
      if (res.wallAttached) {
        expect(p.action).toBe('WALL_RUN_R');
        attachedRight = true;
        break;
      }
    }
    expect(attachedRight).toBe(true);

    // Pre-landing jump buffer: spend doubleJump, fall just above floor, buffer jump 60ms before touchdown -> instant landing frame jump!
    const p2 = makePhysics({ doubleJump: 1 });
    p2.grounded = false;
    p2.doubleJumpAvailable = false;
    p2.y = 0.7;
    p2.vy = -12.0;
    p2.action = 'DOUBLE_JUMP';
    p2.step(PHYSICS.FIXED_DT, { ...IDLE_INPUT, jumpPressed: true, jumpHeld: true }, { hasFloor: true, hasLeftWall: false, hasRightWall: false });
    let bouncedFrame = false;
    for (let i = 0; i < 15; i++) {
      const r = p2.step(PHYSICS.FIXED_DT, IDLE_INPUT, { hasFloor: true, hasLeftWall: false, hasRightWall: false });
      if (r.landed) {
        expect(r.jumped).toBe(true);
        expect(p2.action).toBe('JUMP');
        bouncedFrame = true;
        break;
      }
    }
    expect(bouncedFrame).toBe(true);
  });

  it('restores safetySpring rescue onto actual lastSafeX lane without halving into center gap', () => {
    const p = makePhysics({ safetySpring: 1 });
    p.x = 4.05;
    p.y = 0;
    p.grounded = true;
    p.step(PHYSICS.FIXED_DT, IDLE_INPUT, { hasFloor: true, hasLeftWall: false, hasRightWall: false });

    p.y = PHYSICS.PIT_DEATH_Y - 0.1;
    p.vy = -8;
    const res = p.step(PHYSICS.FIXED_DT, IDLE_INPUT, { hasFloor: false, hasLeftWall: false, hasRightWall: false });
    expect(res.springRescued).toBe(true);
    expect(p.x).toBeCloseTo(4.05, 2);
  });

  it('uses stumbleGraceTimer rather than fatal invulnTimer when stumbling so spikes stay lethal', () => {
    const p = makePhysics();
    p.triggerStumble(0);
    expect(p.action).toBe('STUMBLE');
    expect(p.stumbleGraceTimer).toBeGreaterThan(0.5);
    expect(p.invulnTimer).toBe(0);

    // Consecutive stumble is suppressed during stumbleGraceTimer
    const beforeStumbleTimer = p.stumbleTimer;
    p.step(0.1, IDLE_INPUT, { hasFloor: true, hasLeftWall: false, hasRightWall: false });
    p.triggerStumble(5.0);
    expect(p.stumbleTimer).toBeLessThan(beforeStumbleTimer);

    // True shield save still grants fatal invulnTimer
    const armored = makePhysics({ shield: 1 });
    expect(armored.consumeShieldIfAvailable()).toBe(true);
    expect(armored.invulnTimer).toBeGreaterThan(0.5);
  });

  it('accelerates progressively in Endless Mode with no hard speed cap while scaling lateral agility', () => {
    const endless = new ParkourPhysics(createDefaultSave().skills, 12.4, 22.8, true);
    expect(endless.forwardSpeed).toBeCloseTo(12.4, 2);
    expect(endless.getEndlessDifficultyTier()).toBe(1);

    const floorContact = { hasFloor: true, hasLeftWall: false, hasRightWall: false };
    endless.distance = 450;
    for (let i = 0; i < 120; i++) endless.step(PHYSICS.FIXED_DT, IDLE_INPUT, floorContact);
    const speedMid = endless.forwardSpeed;
    expect(speedMid).toBeGreaterThan(15.5);

    endless.distance = 3000;
    for (let i = 0; i < 240; i++) endless.step(PHYSICS.FIXED_DT, IDLE_INPUT, floorContact);
    const speed3k = endless.forwardSpeed;
    expect(endless.getEndlessDifficultyTier()).toBeGreaterThanOrEqual(7);
    expect(speed3k).toBeGreaterThan(26.8);

    // Continues climbing past 10000m and 30000m with ZERO upper speed limit!
    endless.distance = 10000;
    for (let i = 0; i < 240; i++) endless.step(PHYSICS.FIXED_DT, IDLE_INPUT, floorContact);
    const speed10k = endless.forwardSpeed;
    expect(speed10k).toBeGreaterThan(speed3k + 8);

    endless.distance = 30000;
    for (let i = 0; i < 240; i++) endless.step(PHYSICS.FIXED_DT, IDLE_INPUT, floorContact);
    expect(endless.forwardSpeed).toBeGreaterThan(speed10k + 12);
  });

  it('cancels glider & high wall-run cleanly with fast-fall tap into instant floor slide', () => {
    const p = makePhysics();
    p.y = 3.2;
    p.triggerGliderGate();
    expect(p.action).toBe('GLIDE');
    expect(p.gliderGateTimer).toBeGreaterThan(3.0);

    // Step briefly in glide, then tap Slide once (without holding slideHeld) -> cancels glider & fast-falls
    p.step(PHYSICS.FIXED_DT, IDLE_INPUT, { hasFloor: false, hasLeftWall: false, hasRightWall: false });
    const cancelGlide = p.step(
      PHYSICS.FIXED_DT,
      { ...IDLE_INPUT, slidePressed: true, slideHeld: false },
      { hasFloor: false, hasLeftWall: false, hasRightWall: false }
    );
    expect(cancelGlide.fastFell).toBe(true);
    expect(p.gliderGateTimer).toBe(0);
    expect(p.action).toBe('JUMP');
    expect(p.vy).toBeLessThanOrEqual(PHYSICS.FAST_FALL_VELOCITY + 0.1);

    // Touchdown within slam-to-slide buffer transitions smoothly into instant SLIDE
    let slidFromGlide = false;
    for (let i = 0; i < 30; i++) {
      const r = p.step(PHYSICS.FIXED_DT, IDLE_INPUT, { hasFloor: true, hasLeftWall: false, hasRightWall: false });
      if (r.landed) {
        expect(r.slid).toBe(true);
        expect(p.action).toBe('SLIDE');
        slidFromGlide = true;
        break;
      }
    }
    expect(slidFromGlide).toBe(true);

    // High wall-run (3.4m) fast-fall tap peels cleanly and lands straight into SLIDE without re-attaching
    const pw = makePhysics();
    pw.x = -(PLAYER_MAX_X - 0.1);
    pw.y = 3.4;
    pw.vy = 2.0;
    pw.grounded = false;
    pw.action = 'WALL_RUN_L';
    pw.wallSide = -1;
    pw.wallRunTimer = 1.0;

    const wallDrop = pw.step(
      PHYSICS.FIXED_DT,
      { ...IDLE_INPUT, slidePressed: true, slideHeld: false },
      { hasFloor: true, hasLeftWall: true, hasRightWall: false }
    );
    expect(wallDrop.fastFell).toBe(true);
    expect(pw.action).toBe('JUMP');
    expect(pw.vx).toBeGreaterThan(4.0);

    let slidFromWall = false;
    for (let i = 0; i < 30; i++) {
      const r = pw.step(PHYSICS.FIXED_DT, IDLE_INPUT, { hasFloor: true, hasLeftWall: true, hasRightWall: false });
      if (r.landed) {
        expect(r.slid).toBe(true);
        expect(pw.action).toBe('SLIDE');
        slidFromWall = true;
        break;
      }
    }
    expect(slidFromWall).toBe(true);
  });

  it('clears coyote/wall-coyote/jump-buffer cleanly across jump pads and landings', () => {
    const p = makePhysics({ doubleJump: 2 });
    const floor = { hasFloor: true, hasLeftWall: false, hasRightWall: false };

    // Grounded jump pad trigger clears coyoteTimer so an immediate air jump triggers DOUBLE_JUMP rather than downgrading vy
    p.step(PHYSICS.FIXED_DT, IDLE_INPUT, floor);
    p.triggerJumpPad();
    expect(p.vy).toBeCloseTo(PHYSICS.JUMP_PAD_VELOCITY, 2);

    // Next frame with idle input must NOT consume doubleJumpAvailable
    p.step(PHYSICS.FIXED_DT, IDLE_INPUT, { hasFloor: false, hasLeftWall: false, hasRightWall: false });
    expect(p.doubleJumpAvailable).toBe(true);

    // Pressing jump on ascent executes DOUBLE_JUMP cleanly
    const airJump = p.step(
      PHYSICS.FIXED_DT,
      { ...IDLE_INPUT, jumpPressed: true, jumpHeld: true },
      { hasFloor: false, hasLeftWall: false, hasRightWall: false }
    );
    expect(airJump.doubleJumped).toBe(true);
    expect(p.action).toBe('DOUBLE_JUMP');

    // Leaving a wall creates wall-coyote, which clears cleanly upon floor touchdown so floor jump doesn't sideways-kick
    const p2 = makePhysics();
    p2.x = -PLAYER_MAX_X;
    p2.y = 0.4;
    p2.vy = -4.0;
    p2.grounded = false;
    p2.action = 'WALL_RUN_L';
    p2.wallSide = -1;
    p2.wallRunTimer = 0.8;
    p2.step(PHYSICS.FIXED_DT, IDLE_INPUT, { hasFloor: false, hasLeftWall: false, hasRightWall: false });
    p2.y = 0.01;
    p2.vy = -4.0;
    p2.step(PHYSICS.FIXED_DT, IDLE_INPUT, floor);
    expect(p2.grounded).toBe(true);

    const floorJump = p2.step(PHYSICS.FIXED_DT, { ...IDLE_INPUT, jumpPressed: true, jumpHeld: true }, floor);
    expect(floorJump.jumped).toBe(true);
    expect(floorJump.wallBounced).toBe(false);
    expect(p2.vx).toBeCloseTo(0, 2);
  });

  it('tracks shield Lv.2+ auto-recharge progress and emits shieldRecharged after interval', () => {
    const lv2 = makePhysics({ shield: 2 });
    const floor = { hasFloor: true, hasLeftWall: false, hasRightWall: false };
    expect(lv2.shieldCharges).toBe(1);
    expect(lv2.getShieldRechargeProgress()).toBe(0);

    // Run 100m first before breaking shield -> full 450m recharge starts from break distance!
    for (let i = 0; i < 800; i++) lv2.step(PHYSICS.FIXED_DT, IDLE_INPUT, floor);
    expect(lv2.consumeShieldIfAvailable()).toBe(true);
    expect(lv2.shieldCharges).toBe(0);
    expect(lv2.getShieldRechargeProgress()).toBeGreaterThan(0);
    expect(lv2.getShieldRechargeProgress()).toBeLessThan(0.1);

    // Advance halfway (~225m)
    for (let i = 0; i < 1680; i++) lv2.step(PHYSICS.FIXED_DT, IDLE_INPUT, floor);
    const midProg = lv2.getShieldRechargeProgress();
    expect(midProg).toBeGreaterThan(0.35);
    expect(midProg).toBeLessThan(0.85);

    // Finish remaining distance -> shieldRecharged fires once and progress returns to 0
    let recharged = false;
    for (let i = 0; i < 2200; i++) {
      const r = lv2.step(PHYSICS.FIXED_DT, IDLE_INPUT, floor);
      if (r.shieldRecharged) {
        recharged = true;
        break;
      }
    }
    expect(recharged).toBe(true);
    expect(lv2.shieldCharges).toBe(1);
    expect(lv2.getShieldRechargeProgress()).toBe(0);
  });

  it('activates all 5 new tactical stage powerups and supports totem rescue via reviveFromFatal', () => {
    const p = makePhysics();
    const air = { hasFloor: false, hasLeftWall: false, hasRightWall: false };

    // 1. shield_orb grants +1 charge up to cap (2)
    p.triggerPowerup('shield_orb');
    p.triggerPowerup('shield_orb');
    p.triggerPowerup('shield_orb');
    expect(p.shieldCharges).toBe(PHYSICS.SHIELD_ORB_MAX_CHARGES);

    // 2. chrono_hourglass slows traps cleanly
    p.triggerPowerup('chrono_hourglass');
    expect(p.chronoTimer).toBeCloseTo(PHYSICS.CHRONO_ORB_DURATION, 2);
    expect(p.getTrapTimeScale()).toBeCloseTo(PHYSICS.CHRONO_TRAP_TIME_SCALE, 2);

    // 3. ghost_cloak grants phasing state
    p.triggerPowerup('ghost_cloak');
    expect(p.ghostCloakTimer).toBeCloseTo(PHYSICS.GHOST_CLOAK_DURATION, 2);
    expect(p.isTrapPhasing()).toBe(true);

    // 4. sky_wings lifts upward and allows infinite mid-air wing flaps even after doubleJumpAvailable = false
    p.triggerPowerup('sky_wings');
    expect(p.skyWingsTimer).toBeCloseTo(PHYSICS.SKY_WINGS_DURATION, 2);
    expect(p.vy).toBeGreaterThanOrEqual(11);
    p.doubleJumpAvailable = false;
    p.vy = -5;
    const flap = p.step(PHYSICS.FIXED_DT, { ...IDLE_INPUT, jumpPressed: true, jumpHeld: true }, air);
    expect(flap.doubleJumped).toBe(true);
    expect(p.vy).toBeGreaterThan(10);

    // 5. shockwave_bomb boosts and grants invulnerability grace
    p.invulnTimer = 0;
    p.triggerPowerup('shockwave_bomb');
    expect(p.boostTimer).toBeGreaterThanOrEqual(PHYSICS.SHOCKWAVE_BOOST_DURATION);
    expect(p.invulnTimer).toBeGreaterThanOrEqual(1.0);

    // 6. reviveFromFatal restores safe lane & aerial bounce with generous 2.4s invuln
    p.x = 4.5;
    p.y = -4.2;
    p.invulnTimer = 0;
    p.reviveFromFatal();
    expect(p.x).toBeCloseTo(p.getSafeX(), 2);
    expect(p.y).toBeGreaterThan(0);
    expect(p.vy).toBeGreaterThan(8);
    expect(p.invulnTimer).toBeGreaterThanOrEqual(2.3);
  });

  it('allows responsive stumble-cancel into slide/jump after flinch, crisp counter-steering, and variable short-hop height', () => {
    const floor = { hasFloor: true, hasLeftWall: false, hasRightWall: false };
    const air = { hasFloor: false, hasLeftWall: false, hasRightWall: false };

    // 1. Stumble cancel: after brief 120ms flinch on Lv.0 stumble (0.75s), player can immediately Slide instead of being locked out!
    const ps = makePhysics({ fastRecovery: 0 });
    ps.triggerStumble(0);
    expect(ps.action).toBe('STUMBLE');
    for (let i = 0; i < 16; i++) {
      ps.step(PHYSICS.FIXED_DT, IDLE_INPUT, floor);
    }
    const cancelSlide = ps.step(PHYSICS.FIXED_DT, { ...IDLE_INPUT, slidePressed: true, slideHeld: true }, floor);
    expect(cancelSlide.slid).toBe(true);
    expect(ps.action).toBe('SLIDE');
    expect(ps.stumbleTimer).toBe(0);

    // 2. Counter-steer snap: braking from +vx to -vx decelerates more than 2x faster than neutral friction/accel
    const pr = makePhysics();
    pr.vx = 12.0;
    pr.step(0.05, { ...IDLE_INPUT, moveX: -1 }, floor);
    // Normal accel over 0.05s is 68*0.05 = 3.4; counter-steer applies 2.35x -> > 7.5 reduction
    expect(pr.vx).toBeLessThan(4.5);

    // 3. Variable jump height: releasing jump early gives lower apex than holding jump
    const fullJump = makePhysics();
    fullJump.step(PHYSICS.FIXED_DT, { ...IDLE_INPUT, jumpPressed: true, jumpHeld: true }, floor);
    let maxFullY = 0;
    for (let i = 0; i < 60; i++) {
      fullJump.step(PHYSICS.FIXED_DT, { ...IDLE_INPUT, jumpHeld: true }, air);
      if (fullJump.y > maxFullY) maxFullY = fullJump.y;
    }

    const shortHop = makePhysics();
    shortHop.step(PHYSICS.FIXED_DT, { ...IDLE_INPUT, jumpPressed: true, jumpHeld: false }, floor);
    let maxShortY = 0;
    for (let i = 0; i < 60; i++) {
      shortHop.step(PHYSICS.FIXED_DT, IDLE_INPUT, air);
      if (shortHop.y > maxShortY) maxShortY = shortHop.y;
    }
    expect(maxFullY).toBeGreaterThan(maxShortY + 0.45);
    expect(maxShortY).toBeGreaterThan(1.3);
  });

  it('triggers a single light bird-wing flap on 3rd jump press after double jump, then obeys gravity & fast-fall cancel', () => {
    const floor = { hasFloor: true, hasLeftWall: false, hasRightWall: false };
    const air = { hasFloor: false, hasLeftWall: false, hasRightWall: false };
    const p = makePhysics({ doubleJump: 1 });

    // 1st press: ground jump
    const j1 = p.step(PHYSICS.FIXED_DT, { ...IDLE_INPUT, jumpPressed: true, jumpHeld: true }, floor);
    expect(j1.jumped).toBe(true);
    expect(p.birdFlapAvailable).toBe(false);

    // Ascend briefly; pressing jump again triggers 2nd jump (DOUBLE_JUMP) & unlocks bird flap!
    for (let i = 0; i < 16; i++) p.step(PHYSICS.FIXED_DT, IDLE_INPUT, air);
    const j2 = p.step(PHYSICS.FIXED_DT, { ...IDLE_INPUT, jumpPressed: true, jumpHeld: true }, air);
    expect(j2.doubleJumped).toBe(true);
    expect(p.action).toBe('DOUBLE_JUMP');
    expect(p.birdFlapAvailable).toBe(true);

    // Let velocity start falling slightly after double-jump peak
    for (let i = 0; i < 48; i++) p.step(PHYSICS.FIXED_DT, IDLE_INPUT, air);
    const vyBeforeFlap = p.vy;
    expect(vyBeforeFlap).toBeLessThan(0);

    // 3rd press: Bird Flap gives a gentle upward lift (not a rocket double-jump) and enters BIRD_FLAP!
    const j3 = p.step(PHYSICS.FIXED_DT, { ...IDLE_INPUT, jumpPressed: true, jumpHeld: true }, air);
    expect(j3.birdFlapped).toBe(true);
    expect(p.action).toBe('BIRD_FLAP');
    expect(p.birdFlapAvailable).toBe(false);
    expect(p.vy).toBeGreaterThan(5.5);
    expect(p.vy).toBeLessThan(9.5);

    // 4th press in same air cycle does NOT flap again
    for (let i = 0; i < 6; i++) p.step(PHYSICS.FIXED_DT, IDLE_INPUT, air);
    const j4 = p.step(PHYSICS.FIXED_DT, { ...IDLE_INPUT, jumpPressed: true, jumpHeld: true }, air);
    expect(j4.birdFlapped).toBe(false);

    // Tapping slide cancels BIRD_FLAP into crisp fast-fall slam
    const cancel = p.step(PHYSICS.FIXED_DT, { ...IDLE_INPUT, slidePressed: true, slideHeld: false }, air);
    expect(cancel.fastFell).toBe(true);
    expect(p.birdFlapTimer).toBe(0);
    expect(p.action).toBe('JUMP');
  });
});
