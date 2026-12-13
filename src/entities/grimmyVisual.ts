import * as THREE from 'three';
import { equipReaper } from '../player/characterDetails';
import { PLAYER_MAX_X } from '../core/constants';
import type { ModelLibrary } from '../assets/modelLoader';

interface SpectralWisp {
  mesh: THREE.Mesh;
  mat: THREE.MeshBasicMaterial;
  vel: THREE.Vector3;
  life: number;
  maxLife: number;
}

export interface GrimmyStageOpts {
  introRemaining?: number; // 0..1.8s start-of-run taunt facing player!
  bossFlyoverProgress?: number; // 0..1 overhead swoop in stage-5 climax (<=0 inactive)
  tauntFlybyProgress?: number; // 0..1 periodic wall-flank mocking flyby (<=0 inactive)
  tauntFlybySide?: -1 | 1;
  wavePhase?: 'IDLE' | 'TELEGRAPH' | 'ACTIVE';
  waveLaneX?: number;
  hasRoof?: boolean;
  taunting?: boolean;
}

export class GrimmyVisual {
  public readonly root = new THREE.Group();
  private readonly modelPivot = new THREE.Group();
  private readonly mantleClasp: ReturnType<typeof equipReaper>;
  private readonly mixer: THREE.AnimationMixer;
  private readonly actions = new Map<string, THREE.AnimationAction>();
  private readonly glowLight: THREE.PointLight;
  private readonly slashArc: THREE.Mesh;
  private readonly slashMat: THREE.MeshBasicMaterial;
  private readonly trailGroup = new THREE.Group();
  private readonly wispGeo = new THREE.SphereGeometry(0.18, 8, 6);
  private readonly wisps: SpectralWisp[] = [];
  private wispCursor = 0;
  private wispCooldown = 0;
  private currentClip = '';
  private smoothX = 0;
  private smoothY = 0.5;
  private smoothYaw = Math.PI;
  private smoothPitch = 0;
  private slashFxTimer = 0;
  private recoilTimer = 0;
  private closeGlintTimer = 0;

  constructor(models: ModelLibrary) {
    const { scene, animations } = models.instantiate('grimmy', true);
    scene.traverse((obj) => {
      if ((obj as THREE.Mesh).isMesh) {
        (obj as THREE.Mesh).castShadow = true;
      }
    });
    this.mantleClasp = equipReaper(scene);
    this.modelPivot.add(scene);
    this.root.add(this.modelPivot);

    // Pre-allocated ghostly cyan-violet cloak vapor trail pool (zero GC!)
    for (let i = 0; i < 16; i++) {
      const mat = new THREE.MeshBasicMaterial({
        color: i % 2 === 0 ? 0x52ffcf : 0x9b5de5,
        transparent: true,
        opacity: 0,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      const mesh = new THREE.Mesh(this.wispGeo, mat);
      mesh.visible = false;
      this.trailGroup.add(mesh);
      this.wisps.push({ mesh, mat, vel: new THREE.Vector3(), life: 0, maxLife: 0.45 });
    }
    this.root.add(this.trailGroup);

    this.glowLight = new THREE.PointLight(0x63ffc6, 2.2, 8.5);
    this.glowLight.position.set(0, 1.55, 0);
    this.root.add(this.glowLight);

    // Ethereal crescent reaping slash trail shown during ScytheSlash & Boss Flyover!
    this.slashMat = new THREE.MeshBasicMaterial({
      color: 0x72ffe6,
      transparent: true,
      opacity: 0,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.slashArc = new THREE.Mesh(
      new THREE.RingGeometry(0.95, 1.75, 24, 1, -Math.PI * 0.15, Math.PI * 1.05),
      this.slashMat
    );
    this.slashArc.position.set(0, 1.12, -0.82);
    this.slashArc.rotation.set(Math.PI * 0.42, 0.25, 0);
    this.slashArc.visible = false;
    this.root.add(this.slashArc);

    this.mixer = new THREE.AnimationMixer(scene);
    for (const clip of animations) {
      this.actions.set(clip.name, this.mixer.clipAction(clip));
    }

    this.playClip('ChaseFloat');
  }

  setFacingForGameplay(isGameplay: boolean): void {
    this.smoothYaw = isGameplay ? Math.PI : -0.25;
    this.modelPivot.rotation.y = this.smoothYaw;
  }

  resetForRun(playerZ = 0): void {
    this.smoothX = 1.45;
    this.smoothY = 1.15;
    this.smoothYaw = -0.18;
    this.smoothPitch = 0;
    this.slashFxTimer = 0;
    this.recoilTimer = 0;
    this.closeGlintTimer = 1.2;
    this.wispCooldown = 0;
    this.slashArc.visible = false;
    this.modelPivot.rotation.set(0, this.smoothYaw, 0);
    this.root.position.set(this.smoothX, this.smoothY, playerZ - 5.2);
    this.root.visible = true;
    for (const w of this.wisps) {
      w.life = 0;
      w.mesh.visible = false;
    }
  }

  playClip(
    name: 'ChaseFloat' | 'ScytheSlash' | 'IdleHover' | 'Lunge' | 'TauntLaugh',
    fade = 0.12
  ): void {
    const next = this.actions.get(name) ?? this.actions.get('ChaseFloat');
    if (!next || this.currentClip === name) return;
    const prev = this.actions.get(this.currentClip);
    next.stopFading();
    next.reset();
    next.setLoop(name === 'ScytheSlash' ? THREE.LoopOnce : THREE.LoopRepeat, Infinity);
    next.clampWhenFinished = name === 'ScytheSlash';
    next.timeScale = name === 'ScytheSlash' ? 1.55 : name === 'Lunge' ? 1.45 : 1.15;
    next.play();
    if (prev) prev.crossFadeTo(next, fade, false);
    this.currentClip = name;
    if (name === 'ScytheSlash') {
      this.slashFxTimer = 0.55;
    }
  }

  triggerSlashArc(): void {
    this.slashFxTimer = 0.55;
  }

  /** Visually staggers Grimmy backward with a spectral wisp burst when repelled by Fred! */
  triggerRecoil(duration = 0.65): void {
    this.recoilTimer = Math.max(this.recoilTimer, duration);
    for (let i = 0; i < 6; i++) {
      const w = this.wisps[this.wispCursor];
      this.wispCursor = (this.wispCursor + 1) % this.wisps.length;
      w.mesh.position.set((Math.random() - 0.5) * 0.75, 0.55 + Math.random() * 0.9, (Math.random() - 0.5) * 0.4);
      w.vel.set((Math.random() - 0.5) * 3.8, 1.4 + Math.random() * 2.2, 4.2 + Math.random() * 2.5);
      w.maxLife = 0.45;
      w.life = w.maxLife;
      w.mesh.scale.setScalar(1.35);
      w.mesh.visible = true;
    }
  }

  updateChase(
    playerX: number,
    playerY: number,
    playerZ: number,
    chaseDistance: number,
    slashing: boolean,
    dt: number,
    elapsed: number,
    tauntingOrOpts: boolean | GrimmyStageOpts = false
  ): void {
    const opts: GrimmyStageOpts =
      typeof tauntingOrOpts === 'boolean' ? { taunting: tauntingOrOpts } : tauntingOrOpts;
    const taunting = Boolean(opts.taunting);
    const introRem = opts.introRemaining ?? 0;
    const flyU = opts.bossFlyoverProgress ?? 0;
    const tauntFlyU = opts.tauntFlybyProgress ?? 0;
    const tauntSide = opts.tauntFlybySide ?? 1;
    const wavePhase = opts.wavePhase ?? 'IDLE';
    const waveLaneX = opts.waveLaneX ?? 0;

    if (this.recoilTimer > 0) {
      this.recoilTimer = Math.max(0, this.recoilTimer - dt);
    }
    if (this.closeGlintTimer > 0) {
      this.closeGlintTimer = Math.max(0, this.closeGlintTimer - dt);
    }

    let targetX = playerX;
    let targetY = Math.max(0.15, playerY * 0.45 + 0.25) + Math.sin(elapsed * 4.6) * 0.16;
    let targetZ = playerZ + chaseDistance;
    let targetYaw = Math.PI; // facing -Z chasing Fred
    let targetPitch = 0;
    let targetClip: 'ChaseFloat' | 'ScytheSlash' | 'IdleHover' | 'Lunge' | 'TauntLaugh' = 'ChaseFloat';
    let visible = chaseDistance < 12.2;

    if (slashing) {
      targetClip = 'ScytheSlash';
      targetYaw = Math.PI;
      visible = true;
    } else if (taunting) {
      targetClip = 'TauntLaugh';
      targetYaw = 0; // face camera gloating over Fred!
      visible = true;
    } else if (introRem > 0) {
      // STAGE 1: 1.8s Intro Taunt — faces +Z looking straight at Fred & camera, laughs, then flanks smoothly out at x=+3.8m!
      const u = 1.0 - Math.max(0, Math.min(1, introRem / 1.8));
      visible = true;
      targetClip = u < 0.68 ? 'TauntLaugh' : 'ChaseFloat';
      if (u < 0.62) {
        const k = u / 0.62;
        targetX = 1.45 + Math.sin(k * Math.PI) * 0.65;
        targetY = 1.15 + Math.sin(elapsed * 5.2) * 0.18;
        targetZ = playerZ - 5.2 + k * 0.8;
        targetYaw = -0.18; // faces +Z directly toward Fred & player!
      } else {
        // Arc out to the right flank (+3.85m) and swoop behind the camera cleanly (zero near-plane clip!)
        const k = (u - 0.62) / 0.38;
        const ease = k * k * (3 - 2 * k);
        targetX = 1.45 + Math.sin(ease * Math.PI) * 2.55;
        targetY = 1.15 + ease * 0.55;
        targetZ = playerZ - 4.4 + ease * 12.2;
        targetYaw = -0.18 + ease * (Math.PI + 0.18);
      }
    } else if (this.recoilTimer > 0) {
      // Visible Knockback Stagger: Grimmy pitches back inside camera edge before dropping behind
      visible = true;
      const recU = this.recoilTimer / 0.65;
      const side = playerX >= 0 ? -1 : 1;
      targetX = Math.max(-4.9, Math.min(4.9, playerX + side * 2.35));
      targetY = Math.max(0.55, playerY * 0.4 + 0.72) + Math.sin(elapsed * 22) * 0.08;
      targetZ = playerZ + Math.min(chaseDistance, 5.25) + (1 - recU) * 1.15;
      targetYaw = Math.PI + side * 0.35;
      targetPitch = -0.34 * Math.min(1, recU * 1.4);
      targetClip = 'TauntLaugh';
    } else if (wavePhase === 'TELEGRAPH' || wavePhase === 'ACTIVE') {
      // Choreographed Scythe Cast: Grimmy swoops beside locked lane so player sees him hurl the scythe wave!
      visible = true;
      const castSide = waveLaneX >= 0 ? -1 : 1;
      targetX = Math.max(-4.95, Math.min(4.95, waveLaneX + castSide * 2.25));
      targetY = Math.max(1.15, playerY * 0.55 + 1.05) + Math.sin(elapsed * 8.0) * 0.14;
      targetZ = playerZ + (wavePhase === 'TELEGRAPH' ? 3.15 : 2.25);
      targetYaw = Math.PI - castSide * 0.32;
      targetPitch = wavePhase === 'TELEGRAPH' ? 0.18 : 0.08;
      targetClip = wavePhase === 'ACTIVE' ? 'ScytheSlash' : 'Lunge';
    } else if (flyU > 0 && flyU < 1) {
      // STAGE 3: Stage-5 Climax Overhead Boss Flyover — strictly roof-clamped to NEVER clip cathedral rafters!
      visible = true;
      const safeCeilingY = Math.min(opts.hasRoof ? 8.6 : 11.0, Math.max(5.2, playerY + 3.8));
      const arc = Math.sin(flyU * Math.PI);
      targetX = -4.2 + flyU * 8.4;
      targetY = safeCeilingY - arc * 0.75;
      targetZ = playerZ - 11.0 + flyU * 14.0;
      targetYaw = Math.PI * 0.35;
      targetClip = flyU > 0.35 && flyU < 0.72 ? 'Lunge' : 'ChaseFloat';
      if (flyU > 0.42 && flyU < 0.48 && this.slashFxTimer <= 0.05) {
        this.slashFxTimer = 0.55;
      }
    } else if (tauntFlyU > 0 && tauntFlyU < 1) {
      // Periodic Side-Wall Stalk Swoop: Grimmy rockets ahead along upper flank ledge & jeers back at Fred!
      visible = true;
      const arc = Math.sin(tauntFlyU * Math.PI);
      targetX = tauntSide * (4.45 - arc * 0.85);
      targetY = Math.min(opts.hasRoof ? 5.6 : 6.4, 2.15 + arc * 1.35);
      targetZ = playerZ + 5.6 - arc * 11.5; // swoops from behind camera ahead to -5.9m then drops back!
      targetYaw = tauntSide * (Math.PI * 0.32);
      targetClip = arc > 0.55 ? 'TauntLaugh' : 'Lunge';
    } else if (chaseDistance < 10.2) {
      // Widened Shoulder Flank Pursuit: stays cleanly inside 7.25m chase FOV whenever within 10.2m!
      visible = true;
      const closeness = Math.max(0, Math.min(1, (10.2 - chaseDistance) / 8.8));
      const flankSign = playerX >= 0 ? -1 : 1;
      const flankOffset = flankSign * (1.70 + (1.0 - closeness) * 1.15);
      const maxFlankX = Math.max(4.5, PLAYER_MAX_X - 0.85);
      targetX = Math.max(-maxFlankX, Math.min(maxFlankX, playerX + flankOffset));
      targetY = Math.max(0.28, playerY * 0.55 + 0.44) + Math.sin(elapsed * 5.2) * 0.14;
      targetZ = playerZ + Math.min(chaseDistance, 5.45);
      targetYaw = Math.PI + flankSign * 0.24 * (1 - closeness * 0.4);
      targetClip = chaseDistance < 3.4 ? 'Lunge' : 'ChaseFloat';
      if (chaseDistance < 3.4 && this.closeGlintTimer <= 0 && this.slashFxTimer <= 0) {
        this.slashFxTimer = 0.42;
        this.closeGlintTimer = 1.65;
      }
    }

    const prevX = this.smoothX;
    const damp = introRem > 0 || (flyU > 0 && flyU < 1) || (tauntFlyU > 0 && tauntFlyU < 1) || wavePhase !== 'IDLE' ? 11.0 : 8.5;
    this.smoothX += (targetX - this.smoothX) * Math.min(1, dt * damp);
    this.smoothY += (targetY - this.smoothY) * Math.min(1, dt * 8.0);
    this.smoothYaw += (targetYaw - this.smoothYaw) * Math.min(1, dt * 9.0);
    this.smoothPitch += (targetPitch - this.smoothPitch) * Math.min(1, dt * 10.0);

    const latVel = (this.smoothX - prevX) / Math.max(0.001, dt);
    const targetBank = Math.max(-0.28, Math.min(0.28, -latVel * 0.03));
    this.modelPivot.rotation.z += (targetBank - this.modelPivot.rotation.z) * Math.min(1, dt * 8);
    this.modelPivot.rotation.x = this.smoothPitch;
    this.modelPivot.rotation.y = this.smoothYaw;

    this.root.position.set(this.smoothX, this.smoothY, targetZ);
    this.root.visible = visible;

    this.playClip(targetClip);

    // Update ethereal crescent scythe trail
    if (this.slashFxTimer > 0) {
      this.slashFxTimer = Math.max(0, this.slashFxTimer - dt);
      const u = 1.0 - this.slashFxTimer / 0.55;
      this.slashArc.visible = u > 0.15 && u < 0.96;
      const sweep = Math.sin(Math.min(1, (u - 0.15) / 0.81) * Math.PI);
      this.slashMat.opacity = sweep * 0.78;
      this.slashArc.rotation.z = -1.2 + u * 2.8;
      this.slashArc.scale.setScalar(0.88 + u * 0.48);
    } else {
      this.slashArc.visible = false;
    }

    this.glowLight.intensity = slashing
      ? 4.8
      : wavePhase === 'TELEGRAPH' || wavePhase === 'ACTIVE'
        ? 4.2 + Math.sin(elapsed * 20) * 0.65
        : targetClip === 'Lunge' || introRem > 0 || tauntFlyU > 0
          ? 3.4 + Math.sin(elapsed * 14) * 0.45
          : 2.0 + Math.sin(elapsed * 6.0) * 0.4;

    // Emit & advance spectral robe vapor wisps in local Grimmy space so trail billows behind his cloak!
    this.wispCooldown -= dt;
    if (visible && this.wispCooldown <= 0) {
      this.wispCooldown = targetClip === 'Lunge' ? 0.032 : 0.055;
      const w = this.wisps[this.wispCursor];
      this.wispCursor = (this.wispCursor + 1) % this.wisps.length;
      w.mesh.position.set((Math.random() - 0.5) * 0.55, 0.38 + Math.random() * 0.85, 0.22);
      w.vel.set((Math.random() - 0.5) * 0.9, 0.65 + Math.random() * 0.8, targetYaw === 0 ? -2.2 : 2.8);
      w.maxLife = 0.38 + Math.random() * 0.14;
      w.life = w.maxLife;
      w.mesh.scale.setScalar(targetClip === 'Lunge' ? 1.15 : 0.85);
      w.mesh.visible = true;
    }
    for (const w of this.wisps) {
      if (w.life <= 0) continue;
      w.life -= dt;
      if (w.life <= 0) {
        w.mesh.visible = false;
        continue;
      }
      w.mesh.position.addScaledVector(w.vel, dt);
      const u = w.life / w.maxLife;
      w.mesh.scale.setScalar(0.45 + (1.0 - u) * 1.35);
      w.mat.opacity = u * 0.48;
    }

    this.mixer.update(dt);
  }

  updateMenuShowcase(dt: number, elapsed: number): void {
    this.setFacingForGameplay(false);
    this.root.visible = true;
    this.slashArc.visible = false;
    this.slashFxTimer = 0;
    for (const w of this.wisps) {
      w.life = 0;
      w.mesh.visible = false;
    }
    this.modelPivot.rotation.z = Math.sin(elapsed * 1.4) * 0.04;
    this.root.position.set(-1.35, 0.35 + Math.sin(elapsed * 2.8) * 0.15, -1.15);
    this.modelPivot.rotation.y = 0.45 + Math.sin(elapsed * 1.1) * 0.18;
    this.glowLight.intensity = 2.4 + Math.sin(elapsed * 3.8) * 0.5;
    this.playClip('IdleHover');
    this.mixer.update(dt);
  }

  dispose(): void {
    this.mixer.stopAllAction();
    this.mantleClasp?.geometry.dispose();
    this.mantleClasp?.material.dispose();
    this.wispGeo.dispose();
    for (const w of this.wisps) {
      w.mat.dispose();
    }
    this.slashArc.geometry.dispose();
    this.slashMat.dispose();
  }
}
