import * as THREE from 'three';
import { SKIN_CATALOG } from '../core/constants';
import type { ParkourActionState, SkinId } from '../core/types';
import type { ModelLibrary } from '../assets/modelLoader';
import { equipRunner } from './characterDetails';

export interface LimbCutJoint {
  localPos: THREE.Vector3;
  outwardNormal: THREE.Vector3;
  radius: number;
  hasBone: boolean;
}

export interface LimbSnapshot {
  name: string;
  mesh: THREE.Object3D;
  worldPos: THREE.Vector3;
  worldQuat: THREE.Quaternion;
  worldScale: THREE.Vector3;
  isAccessory?: boolean;
  halfHeight?: number;
  cutJoints?: LimbCutJoint[];
}

const LEGACY_LIMB_NODE_NAMES = [
  'Fred_Head',
  'Fred_Torso',
  'Fred_ArmL',
  'Fred_ArmR',
  'Fred_LegL',
  'Fred_LegR',
] as const;

const LIMB_NODE_NAMES = [
  'Fred_Head',
  'Fred_Chest',
  'Fred_Hips',
  'Fred_UpperArmL',
  'Fred_ForearmL',
  'Fred_UpperArmR',
  'Fred_ForearmR',
  'Fred_ThighL',
  'Fred_ShinL',
  'Fred_ThighR',
  'Fred_ShinR',
] as const;

interface SkinnedLimbGroupSpec {
  name: (typeof LEGACY_LIMB_NODE_NAMES)[number];
  boneName: string;
  meshPatterns: string[];
}

const SKINNED_LIMB_GROUPS: SkinnedLimbGroupSpec[] = [
  {
    name: 'Fred_Head',
    boneName: 'head',
    meshPatterns: ['Fred_Head', 'Fred_Hair', 'Fred_Eyes', 'Fred_Eyelashes', 'Fred_Ears', 'Fred_Brows', 'Fred_Bandaid', 'Fred_Teeth', 'Fred_Tongue'],
  },
  {
    name: 'Fred_Torso',
    boneName: 'chest',
    meshPatterns: ['Fred_Polo', 'Fred_Neck', 'Fred_Belt', 'Fred_Jeans_Cloth', 'Fred_Jeans_Pockets'],
  },
  {
    name: 'Fred_ArmL',
    boneName: 'upper_arm.L',
    meshPatterns: ['Fred_ArmHand_L'],
  },
  {
    name: 'Fred_ArmR',
    boneName: 'upper_arm.R',
    meshPatterns: ['Fred_ArmHand_R'],
  },
  {
    name: 'Fred_LegL',
    boneName: 'shin.L',
    meshPatterns: ['Fred_Sneaker_Sole_L', 'Fred_Sneaker_Upper_L'],
  },
  {
    name: 'Fred_LegR',
    boneName: 'shin.R',
    meshPatterns: ['Fred_Sneaker_Sole_R', 'Fred_Sneaker_Upper_R'],
  },
];

const SKIN_PREFIXES: Record<SkinId, string> = {
  classic: 'Skin_Classic_',
  pirate: 'Skin_Pirate_',
  ninja: 'Skin_Ninja_',
  punk: 'Skin_Punk_',
  knight: 'Skin_Knight_',
};

const PHASE_SYNC_CLIPS = new Set(['Run', 'WallRunL', 'WallRunR', 'WallClimbL', 'WallClimbR']);

export interface WallAnimTelemetry {
  wallSide: -1 | 0 | 1;
  wallBlend: number;
  wallClimbPitch: number;
  vy: number;
  wallKickTimer: number;
  lastWallKickSide: -1 | 0 | 1;
}

export class FredAvatar {
  public readonly root = new THREE.Group();
  public readonly modelPivot = new THREE.Group();
  private readonly modelScene: THREE.Object3D;
  private readonly runnerGear: ReturnType<typeof equipRunner>;
  private readonly gliderObj: THREE.Object3D;
  private readonly shieldGroup = new THREE.Group();
  private readonly shieldUniforms = { uTime: { value: 0 } };
  private readonly shieldSphere: THREE.Mesh;
  private readonly shieldRingOuter: THREE.Mesh;
  private readonly shieldRingInner: THREE.Mesh;
  private readonly furyGroup = new THREE.Group();
  private readonly furyCone: THREE.Mesh;
  private readonly furyRing: THREE.Mesh;
  private readonly furyMat: THREE.MeshBasicMaterial;
  private readonly ghostAura: THREE.Mesh;
  private readonly ghostAuraMat: THREE.MeshBasicMaterial;
  private readonly chronoRing: THREE.Mesh;
  private readonly chronoRingMat: THREE.MeshBasicMaterial;
  private readonly dropShadow: THREE.Mesh;
  private readonly dropShadowMat: THREE.MeshBasicMaterial;
  private readonly landingRing: THREE.Mesh;
  private readonly landingRingMat: THREE.MeshBasicMaterial;
  private readonly mixer: THREE.AnimationMixer;
  private readonly actions = new Map<string, THREE.AnimationAction>();
  private readonly keepClipSet = new Set<string>();
  private currentClipName = '';
  private activeWallBlendSide: -1 | 0 | 1 = 0;
  private wallClimbMix = 0.0;
  private currentSkin: SkinId = 'classic';
  private shirtMaterials: THREE.MeshStandardMaterial[] = [];
  private pantsMaterials: THREE.MeshStandardMaterial[] = [];
  private bodyMaterials: THREE.MeshStandardMaterial[] = [];
  private clonedMaterials: THREE.Material[] = [];
  private classicBodyMaps = new Map<THREE.MeshStandardMaterial, THREE.Texture | null>();
  private readonly skinBodyTextures: Partial<Record<Exclude<SkinId, 'classic'>, THREE.Texture>> = {};
  private squashY = 1.0;
  private squashVel = 0.0;
  private carveYaw = Math.PI;
  private gliderOpen = 0.0;
  private animClock = 0.0;
  private skinReactTimer = 0.0;
  private showcaseUserYaw = 0.0;
  private showcaseTargetYaw = 0.0;
  private showcaseInteractCooldown = 0.0;

  constructor(models: ModelLibrary) {
    const { scene, animations } = models.instantiate('fred', true);
    this.modelScene = scene;

    // Clone materials on Fred so skin tinting / 2K outfit texture swapping never mutates cached template
    this.modelScene.traverse((obj) => {
      if ((obj as THREE.Mesh).isMesh) {
        const mesh = obj as THREE.Mesh;
        mesh.castShadow = true;
        const isCosmetic = mesh.name.startsWith('Skin_');
        const cloneMat = (m: THREE.Material) => {
          const cloned = m.clone();
          this.clonedMaterials.push(cloned);
          if (cloned instanceof THREE.MeshStandardMaterial) {
            if (cloned.name.includes('Fred_Shirt')) this.shirtMaterials.push(cloned);
            if (cloned.name.includes('Fred_Jeans')) this.pantsMaterials.push(cloned);
            if (!isCosmetic && cloned.map) {
              this.bodyMaterials.push(cloned);
              this.classicBodyMaps.set(cloned, cloned.map);
            }
          }
          return cloned;
        };
        if (Array.isArray(mesh.material)) {
          mesh.material = mesh.material.map(cloneMat);
        } else if (mesh.material) {
          mesh.material = cloneMat(mesh.material);
        }
      }
    });

    // Preload 2K per-skin outfit recolor textures (matching glTF flipY=false + sRGB colorSpace!)
    if (this.bodyMaterials.length > 0 && typeof Image !== 'undefined') {
      const loader = new THREE.TextureLoader();
      const skins: Exclude<SkinId, 'classic'>[] = ['pirate', 'ninja', 'punk', 'knight'];
      for (const sk of skins) {
        const tex = loader.load(`./textures/skins/fred_${sk}.jpg`, () => {
          if (this.currentSkin === sk) {
            for (const m of this.bodyMaterials) {
              m.needsUpdate = true;
            }
          }
        });
        tex.flipY = false;
        tex.colorSpace = THREE.SRGBColorSpace;
        tex.anisotropy = 8;
        this.skinBodyTextures[sk] = tex;
      }
    }

    this.runnerGear = equipRunner(this.modelScene);
    this.modelPivot.add(this.modelScene);
    this.root.add(this.modelPivot);

    // Attach glider wings to modelPivot (shown during High Stakes glider gate or Chicken Flap)
    const gliderInst = models.instantiate('glider', false);
    this.gliderObj = gliderInst.scene;
    this.gliderObj.position.set(0, 1.32, -0.25);
    this.gliderObj.visible = false;
    this.modelPivot.add(this.gliderObj);

    // Crystal-clear Fresnel Rim Energy Shield + Dual Holographic Orbit Rings (0% haze over Fred's 2K skins!)
    const shieldShaderMat = new THREE.ShaderMaterial({
      uniforms: this.shieldUniforms,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.FrontSide,
      vertexShader: `
        varying vec3 vNormal;
        varying vec3 vViewDir;
        varying vec3 vLocalPos;
        void main() {
          vLocalPos = position;
          vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
          vNormal = normalize(normalMatrix * normal);
          vViewDir = normalize(-mvPos.xyz);
          gl_Position = projectionMatrix * mvPos;
        }
      `,
      fragmentShader: `
        uniform float uTime;
        varying vec3 vNormal;
        varying vec3 vViewDir;
        varying vec3 vLocalPos;
        void main() {
          float ndv = clamp(abs(dot(normalize(vNormal), normalize(vViewDir))), 0.0, 1.0);
          float fresnel = pow(1.0 - ndv, 3.2);
          float shimmer = 0.80 + 0.20 * sin(vLocalPos.y * 16.0 - uTime * 5.2);
          float rim = smoothstep(0.10, 0.92, fresnel) * shimmer;
          vec3 cyanCol = vec3(0.22, 0.92, 1.0);
          vec3 goldCol = vec3(1.0, 0.85, 0.38);
          vec3 col = mix(cyanCol, goldCol, pow(1.0 - ndv, 5.0));
          gl_FragColor = vec4(col * rim * 0.95, rim * 0.62);
        }
      `,
    });
    this.shieldSphere = new THREE.Mesh(new THREE.SphereGeometry(1.04, 28, 20), shieldShaderMat);
    this.shieldRingOuter = new THREE.Mesh(
      new THREE.TorusGeometry(0.95, 0.022, 8, 40),
      new THREE.MeshBasicMaterial({
        color: 0x5af4ff,
        transparent: true,
        opacity: 0.72,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      })
    );
    this.shieldRingOuter.rotation.x = Math.PI * 0.42;
    this.shieldRingInner = new THREE.Mesh(
      new THREE.TorusGeometry(0.86, 0.015, 8, 36),
      new THREE.MeshBasicMaterial({
        color: 0xffd864,
        transparent: true,
        opacity: 0.65,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      })
    );
    this.shieldRingInner.rotation.x = -Math.PI * 0.36;
    this.shieldGroup.position.set(0, 0.92, 0);
    this.shieldGroup.add(this.shieldSphere, this.shieldRingOuter, this.shieldRingInner);
    this.shieldGroup.visible = false;
    this.root.add(this.shieldGroup);

    // Blazing Fury-Dash comet ring aura
    this.furyMat = new THREE.MeshBasicMaterial({
      color: 0xff5a1f,
      transparent: true,
      opacity: 0.72,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    this.furyCone = new THREE.Mesh(new THREE.ConeGeometry(0.95, 1.85, 16, 1, true), this.furyMat);
    this.furyCone.rotation.x = -Math.PI * 0.5;
    this.furyCone.position.set(0, 0.92, -0.35);
    this.furyRing = new THREE.Mesh(
      new THREE.TorusGeometry(0.92, 0.045, 8, 28),
      new THREE.MeshBasicMaterial({ color: 0xffdf68, transparent: true, opacity: 0.85, blending: THREE.AdditiveBlending, depthWrite: false })
    );
    this.furyRing.position.set(0, 0.92, -0.7);
    this.furyGroup.add(this.furyCone, this.furyRing);
    this.furyGroup.visible = false;
    this.root.add(this.furyGroup);

    // Translucent Phantom Ghost Cloak Aura
    this.ghostAuraMat = new THREE.MeshBasicMaterial({
      color: 0x5effe4,
      transparent: true,
      opacity: 0.34,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.ghostAura = new THREE.Mesh(new THREE.SphereGeometry(0.95, 18, 14), this.ghostAuraMat);
    this.ghostAura.position.set(0, 0.92, 0);
    this.ghostAura.visible = false;
    this.root.add(this.ghostAura);

    // Time-warp Chrono Hourglass Halo Ring
    this.chronoRingMat = new THREE.MeshBasicMaterial({
      color: 0xc89eff,
      transparent: true,
      opacity: 0.68,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.chronoRing = new THREE.Mesh(new THREE.TorusGeometry(0.84, 0.036, 8, 28), this.chronoRingMat);
    this.chronoRing.rotation.x = Math.PI * 0.5;
    this.chronoRing.position.set(0, 0.94, 0);
    this.chronoRing.visible = false;
    this.root.add(this.chronoRing);

    // Dynamic Ground Contact Drop-Shadow Blob (instant depth-judgment over pits, spikes & spring vaults!)
    this.dropShadowMat = new THREE.MeshBasicMaterial({
      map: this.createSoftShadowTexture(),
      color: 0x090512,
      transparent: true,
      opacity: 0.54,
      depthWrite: false,
    });
    this.dropShadow = new THREE.Mesh(new THREE.CircleGeometry(0.64, 24), this.dropShadowMat);
    this.dropShadow.rotation.x = -Math.PI * 0.5;
    this.dropShadow.position.set(0, 0.035, 0);
    this.dropShadow.renderOrder = 1;
    this.root.add(this.dropShadow);

    this.landingRingMat = new THREE.MeshBasicMaterial({
      color: 0x62f5ff,
      transparent: true,
      opacity: 0.0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.landingRing = new THREE.Mesh(new THREE.RingGeometry(0.46, 0.58, 24), this.landingRingMat);
    this.landingRing.rotation.x = -Math.PI * 0.5;
    this.landingRing.position.set(0, 0.042, 0);
    this.landingRing.visible = false;
    this.landingRing.renderOrder = 2;
    this.root.add(this.landingRing);

    // Bind Blender NLA AnimationClips
    this.mixer = new THREE.AnimationMixer(this.modelScene);
    for (const clip of animations) {
      const action = this.mixer.clipAction(clip);
      if (clip.name === 'Jump' || clip.name === 'Slide') {
        action.setLoop(THREE.LoopRepeat, Infinity);
      } else if (
        clip.name === 'WallKickL' ||
        clip.name === 'WallKickR' ||
        clip.name === 'Stumble' ||
        clip.name === 'BirdFlap'
      ) {
        action.setLoop(THREE.LoopOnce, 1);
        action.clampWhenFinished = true;
      }
      this.actions.set(clip.name, action);
    }

    this.setSkin('classic');
    this.playClip('Idle', 0);
  }

  setFacingForGameplay(isGameplay: boolean): void {
    // Blender -Y -> Three.js +Z; rotate PI to face -Z running forward
    this.carveYaw = isGameplay ? Math.PI : 0;
    this.modelPivot.rotation.y = this.carveYaw;
  }

  triggerImpulse(targetScaleY: number, velKick = 0): void {
    this.squashY = Math.max(0.68, Math.min(1.30, targetScaleY));
    this.squashVel = (this.squashY - 1.0) * 4.5 + velKick;
  }

  triggerSkinReaction(): void {
    this.skinReactTimer = 0.85;
    this.triggerImpulse(1.16);
  }

  private createSoftShadowTexture(): THREE.CanvasTexture | null {
    if (typeof document === 'undefined') return null;
    const size = 64;
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    const c = size * 0.5;
    const g = ctx.createRadialGradient(c, c, 3, c, c, c);
    g.addColorStop(0.0, 'rgba(255, 255, 255, 1.0)');
    g.addColorStop(0.55, 'rgba(255, 255, 255, 0.52)');
    g.addColorStop(1.0, 'rgba(255, 255, 255, 0.0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, size, size);
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }

  updateGroundShadow(playerY: number, hasFloor: boolean): void {
    if (!hasFloor || playerY < -0.25) {
      this.dropShadow.visible = false;
      this.landingRing.visible = false;
      return;
    }
    this.dropShadow.visible = true;
    const h = Math.max(0, playerY);
    this.dropShadow.position.set(0, -playerY + 0.035, 0);
    const sc = Math.max(0.32, 1.0 - h * 0.105);
    this.dropShadow.scale.set(sc, sc, 1);
    this.dropShadowMat.opacity = Math.max(0.14, 0.56 - h * 0.072);

    if (h > 0.55) {
      this.landingRing.visible = true;
      this.landingRing.position.set(0, -playerY + 0.042, 0);
      const ringScale = Math.max(0.75, 1.12 - h * 0.06);
      this.landingRing.scale.set(ringScale, ringScale, 1);
      this.landingRingMat.opacity = Math.min(0.42, (h - 0.55) * 0.16);
    } else {
      this.landingRing.visible = false;
    }
  }

  nudgeShowcaseYaw(deltaRad: number): void {
    this.showcaseTargetYaw += deltaRad;
    this.showcaseInteractCooldown = 3.8;
  }

  flipShowcaseView(): void {
    this.showcaseTargetYaw += Math.PI;
    this.showcaseInteractCooldown = 5.0;
    this.triggerImpulse(1.10);
  }

  resetShowcaseYaw(): void {
    this.showcaseTargetYaw = 0;
    this.showcaseUserYaw = 0;
    this.showcaseInteractCooldown = 0;
  }

  setSkin(skin: SkinId): void {
    this.currentSkin = skin;
    const meta = SKIN_CATALOG.find((s) => s.id === skin) ?? SKIN_CATALOG[0];

    this.modelScene.traverse((obj) => {
      if (!obj.name.startsWith('Skin_')) return;
      obj.visible = obj.name.startsWith(SKIN_PREFIXES[skin]);
    });

    for (const m of this.bodyMaterials) {
      const targetTex = skin === 'classic' ? (this.classicBodyMaps.get(m) ?? null) : (this.skinBodyTextures[skin] ?? this.classicBodyMaps.get(m) ?? null);
      if (m.map !== targetTex) {
        m.map = targetTex;
        m.needsUpdate = true;
      }
    }
    for (const m of this.shirtMaterials) {
      m.color.setHex(meta.shirtHex);
    }
    for (const m of this.pantsMaterials) {
      m.color.setHex(meta.pantsHex);
    }
  }

  getSkin(): SkinId {
    return this.currentSkin;
  }

  setVisible(visible: boolean): void {
    this.root.visible = visible;
  }

  private fadeOutInactive(keep: Set<string>, fadeSec: number): void {
    for (const [name, action] of this.actions) {
      if (keep.has(name)) continue;
      if (action.isRunning() || action.getEffectiveWeight() > 0.001) {
        action.stopFading();
        if (fadeSec > 0) {
          action.fadeOut(fadeSec);
        } else {
          action.stop();
        }
      }
    }
  }

  private getCurrentStridePhase(): number {
    const ref = this.actions.get(this.currentClipName);
    if (!ref || !PHASE_SYNC_CLIPS.has(this.currentClipName)) return 0;
    const dur = ref.getClip().duration || 1;
    return (((ref.time % dur) + dur) % dur) / dur;
  }

  /** Normalized [0..1) animation phase for stride-synced footsteps (returns -1 when not running/wall-running). */
  getNormalizedStridePhase(): number {
    const ref = this.actions.get(this.currentClipName);
    if (!ref || !PHASE_SYNC_CLIPS.has(this.currentClipName)) return -1;
    const dur = ref.getClip().duration;
    if (!dur || dur <= 0.001) return -1;
    return (((ref.time % dur) + dur) % dur) / dur;
  }

  playClip(clipName: string, fadeSec = 0.11, timeScale = 1.0, syncPhase = false): void {
    const next = this.actions.get(clipName) ?? this.actions.get('Idle');
    if (!next) return;
    next.timeScale = timeScale;
    const wasWallBlend = this.activeWallBlendSide !== 0;
    this.activeWallBlendSide = 0;

    if (!wasWallBlend && this.currentClipName === clipName) return;

    const normPhase = syncPhase && PHASE_SYNC_CLIPS.has(clipName) ? this.getCurrentStridePhase() : -1;
    this.keepClipSet.clear();
    this.keepClipSet.add(clipName);
    this.fadeOutInactive(this.keepClipSet, fadeSec);

    next.stopFading();
    next.enabled = true;
    if (!next.isRunning() || next.loop === THREE.LoopOnce) {
      next.reset();
    }
    if (normPhase >= 0) {
      const nextDur = next.getClip().duration || 1;
      next.time = normPhase * nextDur;
    }
    next.play();
    if (fadeSec > 0) {
      next.fadeIn(fadeSec);
    } else {
      next.setEffectiveWeight(1);
    }
    this.currentClipName = clipName;
  }

  /**
   * True continuous phase-locked 1D BlendSpace between WallRun & WallClimb.
   * Both clips advance at the exact same normalized stride phase while weights glide seamlessly
   * with vertical climb rate — eliminating binary clip switching & stride pops!
   */
  private updateWallBlendSpace(side: -1 | 1, climbWeight: number, timeScale: number, dt: number): void {
    const runName = side < 0 ? 'WallRunL' : 'WallRunR';
    const climbName = side < 0 ? 'WallClimbL' : 'WallClimbR';
    const runAct = this.actions.get(runName);
    const climbAct = this.actions.get(climbName);
    if (!runAct || !climbAct) {
      this.playClip(runName, 0.14, timeScale, true);
      return;
    }

    const clamped = Math.max(0, Math.min(1, climbWeight));
    if (this.activeWallBlendSide !== side) {
      // Smoothly enter BlendSpace on this wall, inheriting exact Run/opposite-wall stride phase!
      const normPhase = this.getCurrentStridePhase();
      this.wallClimbMix = clamped;
      this.keepClipSet.clear();
      this.keepClipSet.add(runName);
      this.keepClipSet.add(climbName);
      this.fadeOutInactive(this.keepClipSet, 0.14);

      const runDur = runAct.getClip().duration || 1;
      const climbDur = climbAct.getClip().duration || 1;

      runAct.stopFading();
      runAct.enabled = true;
      runAct.reset();
      runAct.time = normPhase * runDur;
      runAct.timeScale = timeScale;
      runAct.setEffectiveWeight(0.001);
      runAct.play();

      climbAct.stopFading();
      climbAct.enabled = true;
      climbAct.reset();
      climbAct.time = normPhase * climbDur;
      climbAct.timeScale = timeScale;
      climbAct.setEffectiveWeight(0.001);
      climbAct.play();

      this.activeWallBlendSide = side;
      this.currentClipName = climbName;
    } else {
      this.wallClimbMix += (clamped - this.wallClimbMix) * Math.min(1, dt * 8.5);
    }

    // Lock both animations to identical cycle speed & continuous target weight sum = 1.0
    const runDur = runAct.getClip().duration || 1;
    const climbDur = climbAct.getClip().duration || 1;
    runAct.timeScale = timeScale;
    climbAct.timeScale = timeScale * (climbDur / runDur);

    const wClimbTarget = this.wallClimbMix;
    const wRunTarget = 1.0 - wClimbTarget;
    const blendAlpha = Math.min(1, dt * 11.0);
    const nextRunW = runAct.getEffectiveWeight() + (wRunTarget - runAct.getEffectiveWeight()) * blendAlpha;
    const nextClimbW = climbAct.getEffectiveWeight() + (wClimbTarget - climbAct.getEffectiveWeight()) * blendAlpha;
    const sum = nextRunW + nextClimbW;
    if (sum > 0.001) {
      // Ramp gently up to full unity weight on entry so crossfade from Jump/Run stays buttery smooth
      const unity = Math.min(1, sum + dt * 7.5);
      runAct.setEffectiveWeight((nextRunW / sum) * unity);
      climbAct.setEffectiveWeight((nextClimbW / sum) * unity);
    }
    this.currentClipName = wClimbTarget >= 0.45 ? climbName : runName;
  }

  syncGameplayState(
    action: ParkourActionState,
    forwardSpeed: number,
    roll: number,
    hasShield: boolean,
    showGliderWings: boolean,
    invulnTimer: number,
    dt: number,
    wall?: WallAnimTelemetry,
    furyActive = false,
    ghostActive = false,
    chronoActive = false,
    stumbleDuration = 0.70
  ): void {
    const speedRatio = Math.max(0.85, Math.min(2.15, forwardSpeed / 12.2));
    const wallSpeed3D = Math.hypot(forwardSpeed, Math.max(0, wall?.vy ?? 0) * 1.15);
    const wallCadence = Math.max(0.92, Math.min(2.05, wallSpeed3D / 11.8)) * 1.32;
    const rawClimbT = Math.max(0, Math.min(1, ((wall?.vy ?? 0) - 0.3) / 4.2));
    const climbWeight = rawClimbT * rawClimbT * (3 - 2 * rawClimbT);

    switch (action) {
      case 'RUN':
        this.playClip('Run', 0.13, speedRatio * 1.48, true);
        break;
      case 'JUMP':
        if (wall && wall.wallKickTimer > 0 && wall.lastWallKickSide !== 0) {
          const kickClip = wall.lastWallKickSide < 0 ? 'WallKickL' : 'WallKickR';
          this.playClip(this.actions.has(kickClip) ? kickClip : 'Jump', 0.08, 1.32);
        } else {
          this.playClip('Jump', 0.12, 1.12);
        }
        break;
      case 'DOUBLE_JUMP':
        this.playClip('DoubleJump', 0.06, 1.92);
        break;
      case 'BIRD_FLAP':
        this.playClip(this.actions.has('BirdFlap') ? 'BirdFlap' : 'Glide', 0.045, 1.05);
        break;
      case 'SLIDE':
        this.playClip('Slide', 0.045, 1.22);
        break;
      case 'WALL_RUN_L':
        this.updateWallBlendSpace(-1, climbWeight, wallCadence, dt);
        break;
      case 'WALL_RUN_R':
        this.updateWallBlendSpace(1, climbWeight, wallCadence, dt);
        break;
      case 'GLIDE':
        this.playClip('Glide', 0.11, 1.6);
        break;
      case 'STUMBLE': {
        const clipDur = this.actions.get('Stumble')?.getClip().duration ?? 0.70;
        this.playClip('Stumble', 0.045, clipDur / Math.max(0.24, stumbleDuration));
        break;
      }
      case 'VICTORY':
        this.playClip('Victory', 0.14, 1.15);
        break;
      default:
        break;
    }

    // Damped elastic squash-and-stretch spring (preserves silhouette volume)
    this.animClock += dt;
    const springK = 155;
    const damp = 14;
    const stepDt = Math.min(dt, 0.05);
    const acc = (1.0 - this.squashY) * springK - this.squashVel * damp;
    this.squashVel += acc * stepDt;
    const minSquash = action === 'SLIDE' || action === 'STUMBLE' ? 0.93 : 0.68;
    this.squashY = Math.max(minSquash, Math.min(1.30, this.squashY + this.squashVel * stepDt));
    const invXZ = 1.0 / Math.sqrt(this.squashY);
    this.modelPivot.scale.set(invXZ, this.squashY, invXZ);

    // Physical wall-foot planting offset & trajectory-tangent climb pitch (sneakers flush on ±5.50m masonry!)
    const wallBlend = wall?.wallBlend ?? 0;
    const wallSide = wall?.wallSide ?? 0;
    const targetWallOffsetX = wallSide * 0.44 * wallBlend;
    this.modelPivot.position.x += (targetWallOffsetX - this.modelPivot.position.x) * Math.min(1, dt * 13);
    const targetClimbPitch = -(wall?.wallClimbPitch ?? 0) * 0.72 * wallBlend;
    this.modelScene.rotation.x += (targetClimbPitch - this.modelScene.rotation.x) * Math.min(1, dt * 10);

    // Note: modelPivot faces -Z via Ry(PI), which mirrors local Z roll — negate roll so:
    //  - Right turn (roll < 0) leans head RIGHT (+X) into the turn
    //  - Left wall climb (roll < 0) plants sneakers on LEFT wall (-X) and leans torso AWAY (+X) into the hall!
    if (action !== 'VICTORY') {
      const yawScale = 0.40 * (1.0 - wallBlend * 0.85);
      const targetYaw = Math.PI - roll * yawScale;
      this.carveYaw += (targetYaw - this.carveYaw) * Math.min(1, dt * 12);
      this.modelPivot.rotation.y = this.carveYaw;
      this.modelPivot.rotation.z = -roll;
    } else {
      this.modelPivot.rotation.z *= Math.max(0, 1 - dt * 10);
      this.modelPivot.position.x *= Math.max(0, 1 - dt * 10);
      this.modelScene.rotation.x *= Math.max(0, 1 - dt * 10);
    }

    // Smooth glider deploy & aerodynamic bank
    const gliderTarget = showGliderWings ? 1.0 : 0.0;
    this.gliderOpen += (gliderTarget - this.gliderOpen) * Math.min(1, dt * 14);
    this.gliderObj.visible = this.gliderOpen > 0.02;
    if (this.gliderObj.visible) {
      const s = Math.max(0.05, this.gliderOpen);
      this.gliderObj.scale.set(s, s, s);
      this.gliderObj.rotation.z = -roll * 0.85;
      this.gliderObj.rotation.x = 0.08 + Math.sin(this.animClock * 8.0) * 0.04;
    }

    this.shieldGroup.visible = hasShield;
    if (hasShield) {
      this.shieldUniforms.uTime.value += dt;
      const pulse = 1.0 + Math.sin(this.shieldUniforms.uTime.value * 4.5) * 0.025;
      this.shieldGroup.scale.setScalar(pulse);
      this.shieldRingOuter.rotation.z += dt * 2.1;
      this.shieldRingOuter.rotation.y += dt * 1.1;
      this.shieldRingInner.rotation.z -= dt * 2.8;
      this.shieldRingInner.rotation.y -= dt * 1.4;
    }

    this.furyGroup.visible = furyActive;
    if (furyActive) {
      this.furyGroup.rotation.z += dt * 7.5;
      this.furyMat.opacity = 0.58 + Math.sin(this.animClock * 20.0) * 0.16;
    }

    this.ghostAura.visible = ghostActive;
    if (ghostActive) {
      const gp = 0.94 + Math.sin(this.animClock * 11.0) * 0.08;
      this.ghostAura.scale.set(gp * 0.86, gp * 1.15, gp * 0.86);
      this.ghostAuraMat.opacity = 0.28 + Math.sin(this.animClock * 15.0) * 0.12;
    }

    this.chronoRing.visible = chronoActive;
    if (chronoActive) {
      this.chronoRing.rotation.z -= dt * 2.4;
      const cp = 0.96 + Math.sin(this.animClock * 6.0) * 0.07;
      this.chronoRing.scale.setScalar(cp);
    }

    // Brief invulnerability flicker after shield/spring save (never hide during fury dash or ghost phase!)
    if (invulnTimer > 0 && !furyActive && !ghostActive) {
      this.modelPivot.visible = Math.floor(invulnTimer * 18) % 2 === 0;
    } else {
      this.modelPivot.visible = true;
    }

    this.runnerGear?.update(dt, forwardSpeed);
    this.mixer.update(dt);
  }

  updateMenuShowcase(dt: number, elapsed: number): void {
    this.modelPivot.visible = true;
    this.modelPivot.position.set(0, 0, 0);
    this.modelScene.rotation.x = 0;
    this.gliderObj.visible = false;
    this.gliderOpen = 0;
    this.shieldGroup.visible = false;
    this.furyGroup.visible = false;
    this.dropShadow.visible = true;
    this.dropShadow.position.set(0, 0.035, 0);
    this.dropShadow.scale.set(1.05, 1.05, 1);
    this.dropShadowMat.opacity = 0.42;
    this.landingRing.visible = false;
    this.ghostAura.visible = false;
    this.chronoRing.visible = false;
    this.modelPivot.rotation.z = 0;

    // Smooth 360-degree user orbit interpolation in Shop & Menu!
    if (this.showcaseInteractCooldown > 0) {
      this.showcaseInteractCooldown = Math.max(0, this.showcaseInteractCooldown - dt);
    }
    this.showcaseUserYaw += (this.showcaseTargetYaw - this.showcaseUserYaw) * Math.min(1, dt * 9.5);
    const idleSway = this.showcaseInteractCooldown > 0 ? 0 : Math.sin(elapsed * 0.65) * 0.28;

    // Elastic spring settle in menu too (powers shop skin-switch pop!)
    const acc = (1.0 - this.squashY) * 140 - this.squashVel * 13;
    this.squashVel += acc * Math.min(dt, 0.05);
    this.squashY = Math.max(0.78, Math.min(1.24, this.squashY + this.squashVel * Math.min(dt, 0.05)));
    const invXZ = 1.0 / Math.sqrt(this.squashY);
    this.modelPivot.scale.set(invXZ, this.squashY, invXZ);

    if (this.skinReactTimer > 0) {
      this.skinReactTimer = Math.max(0, this.skinReactTimer - dt);
      const u = 1.0 - this.skinReactTimer / 0.85;
      this.modelPivot.rotation.y = this.showcaseUserYaw + idleSway + Math.sin(u * Math.PI) * 0.35;
      this.playClip('Victory', 0.10, 1.25);
    } else {
      this.modelPivot.rotation.y = this.showcaseUserYaw + idleSway;
      this.playClip('Idle', 0.18, 1.0);
    }
    this.runnerGear?.update(dt, 0);
    this.mixer.update(dt);
  }

  /**
   * Sample exact world-space transforms & cloned rigid meshes for every Fred body part
   * at the instant of death so DeathSystem takes over with zero visual pop!
   * Supports both legacy rigid nodes (Fred_Head..Fred_LegR) and high-detail SkinnedMesh rigs!
   */
  extractLimbSnapshots(): LimbSnapshot[] {
    this.root.updateMatrixWorld(true);
    const out: LimbSnapshot[] = [];

    // 1. Legacy rigid limb nodes path
    for (const name of LEGACY_LIMB_NODE_NAMES) {
      const node = this.modelScene.getObjectByName(name);
      if (!node) continue;
      const worldPos = new THREE.Vector3();
      const worldQuat = new THREE.Quaternion();
      const worldScale = new THREE.Vector3();
      node.getWorldPosition(worldPos);
      node.getWorldQuaternion(worldQuat);
      node.getWorldScale(worldScale);

      const clone = node.clone(true);
      clone.position.set(0, 0, 0);
      clone.quaternion.identity();
      clone.scale.set(1, 1, 1);
      this.cloneChildMaterials(clone);
      out.push({ name, mesh: clone, worldPos, worldQuat, worldScale });
    }
    if (out.length > 0) return out;

    // 2. High-detail SkinnedMesh rig path: bake live posed vertices into 6 flying rigid-body limb groups!
    const allSkinned: THREE.SkinnedMesh[] = [];
    this.modelScene.traverse((obj) => {
      if ((obj as THREE.SkinnedMesh).isSkinnedMesh && obj.visible) {
        allSkinned.push(obj as THREE.SkinnedMesh);
      }
    });

    const tmpV = new THREE.Vector3();
    for (const spec of SKINNED_LIMB_GROUPS) {
      const matched = allSkinned.filter((sm) =>
        spec.meshPatterns.some((pat) => sm.name.includes(pat))
      );
      if (matched.length === 0) continue;

      const pivotObj = this.modelScene.getObjectByName(spec.boneName) ?? matched[0];
      const worldPos = new THREE.Vector3();
      pivotObj.getWorldPosition(worldPos);

      const group = new THREE.Group();
      for (const sm of matched) {
        sm.skeleton.update();
        const bakedGeo = sm.geometry.clone();
        const posAttr = bakedGeo.getAttribute('position');
        if (posAttr) {
          for (let i = 0; i < posAttr.count; i++) {
            tmpV.fromBufferAttribute(posAttr, i);
            sm.applyBoneTransform(i, tmpV);
            tmpV.applyMatrix4(sm.matrixWorld).sub(worldPos);
            posAttr.setXYZ(i, tmpV.x, tmpV.y, tmpV.z);
          }
          posAttr.needsUpdate = true;
          bakedGeo.computeBoundingSphere();
        }
        const bakedMat = Array.isArray(sm.material)
          ? sm.material.map((m) => m.clone())
          : sm.material.clone();
        const staticMesh = new THREE.Mesh(bakedGeo, bakedMat);
        group.add(staticMesh);
      }

      out.push({
        name: spec.name,
        mesh: group,
        worldPos,
        worldQuat: new THREE.Quaternion(),
        worldScale: new THREE.Vector3(1, 1, 1),
      });
    }
    if (out.length > 0) return out;

    // 3. Single-mesh high-detail AI SkinnedMesh fallback: split live-posed triangles by strongest bone weight
    //    into 11 anatomical rigid limb chunks (Head, Chest, Hips, UpperArms, Forearms, Thighs, Shins+Boots)
    //    with exact cross-bucket seam centroids so DeathSystem caps hollow cuts with flesh & bone stumps!
    const primaryMesh = allSkinned.find((sm) => !sm.name.startsWith('Skin_')) ?? allSkinned[0];
    if (!primaryMesh) return out;

    primaryMesh.skeleton.update();
    const geom = primaryMesh.geometry;
    const posAttr = geom.getAttribute('position');
    const uvAttr = geom.getAttribute('uv');
    const skinIdxAttr = geom.getAttribute('skinIndex');
    const skinWtAttr = geom.getAttribute('skinWeight');
    if (!posAttr || !skinIdxAttr) return out;

    const bones = primaryMesh.skeleton.bones;
    const classifyBone = (boneIdx: number): (typeof LIMB_NODE_NAMES)[number] => {
      const bn = (bones[boneIdx]?.name ?? '').toLowerCase();
      if (bn.includes('head') || bn.includes('neck')) return 'Fred_Head';
      const isL = bn.endsWith('.l') || bn.includes('_l');
      const isR = bn.endsWith('.r') || bn.includes('_r');
      if (bn.includes('forearm') || bn.includes('hand')) {
        return isL ? 'Fred_ForearmL' : 'Fred_ForearmR';
      }
      if (bn.includes('upper_arm') || bn.includes('arm')) {
        return isL ? 'Fred_UpperArmL' : 'Fred_UpperArmR';
      }
      if (bn.includes('shin') || bn.includes('foot') || bn.includes('toe')) {
        return isL ? 'Fred_ShinL' : 'Fred_ShinR';
      }
      if (bn.includes('thigh')) {
        return isL ? 'Fred_ThighL' : 'Fred_ThighR';
      }
      if (bn.includes('hips') || bn === 'root') return 'Fred_Hips';
      if (isL && bn.includes('shoulder')) return 'Fred_Chest';
      if (isR && bn.includes('shoulder')) return 'Fred_Chest';
      return 'Fred_Chest';
    };

    const getDominantBoneIndex = (vi: number): number => {
      if (!skinWtAttr) return Math.round(skinIdxAttr.getX(vi));
      const w0 = skinWtAttr.getX(vi);
      const w1 = skinWtAttr.getY(vi);
      const w2 = skinWtAttr.getZ(vi);
      const w3 = skinWtAttr.getW(vi);
      let bestIdx = skinIdxAttr.getX(vi);
      let bestW = w0;
      if (w1 > bestW) {
        bestW = w1;
        bestIdx = skinIdxAttr.getY(vi);
      }
      if (w2 > bestW) {
        bestW = w2;
        bestIdx = skinIdxAttr.getZ(vi);
      }
      if (w3 > bestW) {
        bestIdx = skinIdxAttr.getW(vi);
      }
      return Math.round(bestIdx);
    };

    // Bake all skinned vertices into world space once
    const vCount = posAttr.count;
    const worldPts = new Float32Array(vCount * 3);
    const vertBucket: (typeof LIMB_NODE_NAMES)[number][] = new Array(vCount);
    for (let i = 0; i < vCount; i++) {
      tmpV.fromBufferAttribute(posAttr, i);
      primaryMesh.applyBoneTransform(i, tmpV);
      tmpV.applyMatrix4(primaryMesh.matrixWorld);
      worldPts[i * 3] = tmpV.x;
      worldPts[i * 3 + 1] = tmpV.y;
      worldPts[i * 3 + 2] = tmpV.z;
      vertBucket[i] = classifyBone(getDominantBoneIndex(i));
    }

    const bucketPos: Record<string, number[]> = {};
    const bucketUv: Record<string, number[]> = {};
    // Track seam boundary points per (chunkName -> neighborChunk -> coords[]) so every severed joint gets an exact wound cap
    const seamBuckets: Record<string, Record<string, number[]>> = {};
    for (const nm of LIMB_NODE_NAMES) {
      bucketPos[nm] = [];
      bucketUv[nm] = [];
      seamBuckets[nm] = {};
    }

    const indexAttr = geom.getIndex();
    const triCount = indexAttr ? Math.floor(indexAttr.count / 3) : Math.floor(vCount / 3);
    for (let t = 0; t < triCount; t++) {
      const i0 = indexAttr ? indexAttr.getX(t * 3) : t * 3;
      const i1 = indexAttr ? indexAttr.getX(t * 3 + 1) : t * 3 + 1;
      const i2 = indexAttr ? indexAttr.getX(t * 3 + 2) : t * 3 + 2;
      const b0 = vertBucket[i0];
      const b1 = vertBucket[i1];
      const b2 = vertBucket[i2];
      const bp = bucketPos[b0];
      const bu = bucketUv[b0];
      for (const vi of [i0, i1, i2]) {
        bp.push(worldPts[vi * 3], worldPts[vi * 3 + 1], worldPts[vi * 3 + 2]);
        if (uvAttr) {
          bu.push(uvAttr.getX(vi), uvAttr.getY(vi));
        }
      }

      if (b0 !== b1 || b1 !== b2 || b0 !== b2) {
        const triVerts: [number, (typeof LIMB_NODE_NAMES)[number]][] = [
          [i0, b0],
          [i1, b1],
          [i2, b2],
        ];
        for (const [va, ba] of triVerts) {
          for (const [, bb] of triVerts) {
            if (ba !== bb) {
              const sb = (seamBuckets[ba][bb] ??= []);
              sb.push(worldPts[va * 3], worldPts[va * 3 + 1], worldPts[va * 3 + 2]);
            }
          }
        }
      }
    }

    const baseMat = Array.isArray(primaryMesh.material) ? primaryMesh.material[0] : primaryMesh.material;
    for (const nm of LIMB_NODE_NAMES) {
      const bp = bucketPos[nm];
      if (bp.length < 9) continue;
      const nVerts = bp.length / 3;
      let cx = 0;
      let cy = 0;
      let cz = 0;
      let minY = Number.POSITIVE_INFINITY;
      let maxY = Number.NEGATIVE_INFINITY;
      for (let i = 0; i < bp.length; i += 3) {
        const vx = bp[i];
        const vy = bp[i + 1];
        const vz = bp[i + 2];
        cx += vx;
        cy += vy;
        cz += vz;
        if (vy < minY) minY = vy;
        if (vy > maxY) maxY = vy;
      }
      cx /= nVerts;
      cy /= nVerts;
      cz /= nVerts;
      const localPos = new Float32Array(bp.length);
      for (let i = 0; i < bp.length; i += 3) {
        localPos[i] = bp[i] - cx;
        localPos[i + 1] = bp[i + 1] - cy;
        localPos[i + 2] = bp[i + 2] - cz;
      }
      const chunkGeo = new THREE.BufferGeometry();
      chunkGeo.setAttribute('position', new THREE.BufferAttribute(localPos, 3));
      // Compute crisp normals directly in posed world space (fixes rest-pose inverted normals on severed limbs)
      chunkGeo.computeVertexNormals();
      if (bucketUv[nm].length === nVerts * 2) {
        chunkGeo.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(bucketUv[nm]), 2));
      }
      chunkGeo.computeBoundingSphere();
      const chunkMat = baseMat ? baseMat.clone() : new THREE.MeshStandardMaterial();
      chunkMat.side = THREE.DoubleSide;
      const chunkMesh = new THREE.Mesh(chunkGeo, chunkMat);

      // Compute exact wound seam caps & outward normals pointing out from severed joints
      const cutJoints: LimbCutJoint[] = [];
      for (const pts of Object.values(seamBuckets[nm])) {
        if (pts.length < 6) continue;
        const sc = pts.length / 3;
        let sx = 0;
        let sy = 0;
        let sz = 0;
        for (let k = 0; k < pts.length; k += 3) {
          sx += pts[k];
          sy += pts[k + 1];
          sz += pts[k + 2];
        }
        sx = sx / sc - cx;
        sy = sy / sc - cy;
        sz = sz / sc - cz;

        let avgDist = 0;
        for (let k = 0; k < pts.length; k += 3) {
          const dx = pts[k] - cx - sx;
          const dy = pts[k + 1] - cy - sy;
          const dz = pts[k + 2] - cz - sz;
          avgDist += Math.hypot(dx, dy, dz);
        }
        avgDist /= sc;
        const radius = Math.max(0.055, Math.min(0.18, avgDist * 0.92));
        const outwardNormal = new THREE.Vector3(sx, sy, sz);
        if (outwardNormal.lengthSq() < 1e-5) {
          outwardNormal.set(0, 1, 0);
        } else {
          outwardNormal.normalize();
        }
        const boneEligible =
          nm !== 'Fred_Chest' || sy < 0 || Math.abs(sx) > 0.10;
        cutJoints.push({
          localPos: new THREE.Vector3(sx, sy, sz),
          outwardNormal,
          radius,
          hasBone: boneEligible,
        });
      }

      const halfHeight = Math.max(0.07, Math.min(0.26, (maxY - minY) * 0.42));
      out.push({
        name: nm,
        mesh: chunkMesh,
        worldPos: new THREE.Vector3(cx, cy, cz),
        worldQuat: new THREE.Quaternion(),
        worldScale: new THREE.Vector3(1, 1, 1),
        isAccessory: false,
        halfHeight,
        cutJoints,
      });
    }

    // 4. Bake any currently worn 3D Skin_* accessories (knight helm/cape, pirate hat, ninja swords, punk mohawk/glasses)
    //    so equipped cosmetics also blast apart & tumble dynamically on death!
    const accessoryMeshes: THREE.Mesh[] = [];
    this.modelScene.traverse((obj) => {
      if ((obj as THREE.Mesh).isMesh && obj.visible && obj.name.startsWith('Skin_')) {
        accessoryMeshes.push(obj as THREE.Mesh);
      }
    });
    for (const acc of accessoryMeshes) {
      const isSkinned = (acc as THREE.SkinnedMesh).isSkinnedMesh;
      if (isSkinned) {
        (acc as THREE.SkinnedMesh).skeleton.update();
      }
      const accGeo = acc.geometry;
      const aPos = accGeo.getAttribute('position');
      if (!aPos || aPos.count === 0) continue;

      const bakedWorld = new Float32Array(aPos.count * 3);
      let cx = 0;
      let cy = 0;
      let cz = 0;
      for (let i = 0; i < aPos.count; i++) {
        tmpV.fromBufferAttribute(aPos, i);
        if (isSkinned) {
          (acc as THREE.SkinnedMesh).applyBoneTransform(i, tmpV);
        }
        tmpV.applyMatrix4(acc.matrixWorld);
        bakedWorld[i * 3] = tmpV.x;
        bakedWorld[i * 3 + 1] = tmpV.y;
        bakedWorld[i * 3 + 2] = tmpV.z;
        cx += tmpV.x;
        cy += tmpV.y;
        cz += tmpV.z;
      }
      cx /= aPos.count;
      cy /= aPos.count;
      cz /= aPos.count;

      const bakedGeo = accGeo.clone();
      const bakedPos = bakedGeo.getAttribute('position');
      for (let i = 0; i < aPos.count; i++) {
        bakedPos.setXYZ(
          i,
          bakedWorld[i * 3] - cx,
          bakedWorld[i * 3 + 1] - cy,
          bakedWorld[i * 3 + 2] - cz
        );
      }
      bakedPos.needsUpdate = true;
      bakedGeo.computeVertexNormals();
      bakedGeo.computeBoundingSphere();

      const clonedMat = Array.isArray(acc.material)
        ? acc.material.map((m) => m.clone())
        : acc.material.clone();
      const propMesh = new THREE.Mesh(bakedGeo, clonedMat);
      out.push({
        name: acc.name,
        mesh: propMesh,
        worldPos: new THREE.Vector3(cx, cy, cz),
        worldQuat: new THREE.Quaternion(),
        worldScale: new THREE.Vector3(1, 1, 1),
        isAccessory: true,
        halfHeight: 0.14,
      });
    }
    return out;
  }

  private cloneChildMaterials(root: THREE.Object3D): void {
    root.traverse((c) => {
      if ((c as THREE.Mesh).isMesh) {
        const m = c as THREE.Mesh;
        if (Array.isArray(m.material)) {
          m.material = m.material.map((mat) => mat.clone());
        } else if (m.material) {
          m.material = m.material.clone();
        }
      }
    });
  }

  dispose(): void {
    this.mixer.stopAllAction();
    this.runnerGear?.dispose();
    for (const m of this.clonedMaterials) {
      m.dispose();
    }
    this.clonedMaterials = [];
    for (const tex of Object.values(this.skinBodyTextures)) {
      tex?.dispose();
    }
    this.shieldSphere.geometry.dispose();
    (this.shieldSphere.material as THREE.Material).dispose();
    this.shieldRingOuter.geometry.dispose();
    (this.shieldRingOuter.material as THREE.Material).dispose();
    this.shieldRingInner.geometry.dispose();
    (this.shieldRingInner.material as THREE.Material).dispose();
    this.furyCone.geometry.dispose();
    this.furyMat.dispose();
    this.furyRing.geometry.dispose();
    (this.furyRing.material as THREE.Material).dispose();
    this.ghostAura.geometry.dispose();
    this.ghostAuraMat.dispose();
    this.chronoRing.geometry.dispose();
    this.chronoRingMat.dispose();
    this.dropShadow.geometry.dispose();
    this.dropShadowMat.map?.dispose();
    this.dropShadowMat.dispose();
    this.landingRing.geometry.dispose();
    this.landingRingMat.dispose();
  }
}
