import * as THREE from 'three';
import type { DeathCause } from '../core/types';
import type { LimbSnapshot } from '../player/fredAvatar';

interface GibPiece {
  obj: THREE.Object3D;
  vel: THREE.Vector3;
  angVel: THREE.Vector3;
  squashed: boolean;
  halfHeight: number;
  bounced: boolean;
  trailCooldown: number;
  emitStumpTrail: boolean;
  name: string;
}

interface FxParticle {
  mesh: THREE.Mesh;
  vel: THREE.Vector3;
  angVel: THREE.Vector3;
  life: number;
  maxLife: number;
  isSmoke: boolean;
  isBlood: boolean;
  canSplat: boolean;
}

const UP_AXIS = new THREE.Vector3(0, 1, 0);

function hashFloat(i: number, salt: number): number {
  let n = Math.imul(i + 374761393, 668265263) ^ Math.imul(salt + 1442695041, 2246822519);
  n = Math.imul(n ^ (n >>> 13), 1274126177);
  return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
}

/** Sculpts a smooth, wet organic meat/clot lump from an indexed sphere (no flat crystal gem facets!) */
function createOrganicChunkGeo(radius: number, seed: number): THREE.BufferGeometry {
  const geo = new THREE.SphereGeometry(radius, 10, 8);
  const pos = geo.getAttribute('position');
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const len = Math.hypot(x, y, z) || 1;
    const nx = x / len;
    const ny = y / len;
    const nz = z / len;
    // Direction-only harmonic displacement preserves UV seam closure cleanly for smooth wet normals
    const warp =
      0.86 +
      0.24 * Math.sin(nx * 4.2 + seed) * Math.cos(ny * 3.8 - seed * 0.7) +
      0.16 * Math.cos(nz * 5.1 + ny * 3.1 + seed * 1.3);
    pos.setXYZ(i, x * warp, y * (0.78 + 0.25 * warp), z * (1.08 - 0.14 * warp));
  }
  pos.needsUpdate = true;
  geo.computeVertexNormals();
  geo.computeBoundingSphere();
  return geo;
}

/** Smooth teardrop fluid geometry (rounded wet droplet, never a sharp traffic-cone spike!) */
function createTeardropGeo(radius: number): THREE.BufferGeometry {
  const geo = new THREE.SphereGeometry(radius, 8, 7);
  const pos = geo.getAttribute('position');
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const ny = y / radius; // -1..+1
    const pinch = ny < 0 ? 1.0 + Math.abs(ny) * 0.18 : Math.max(0.22, 1.0 - ny * 0.68);
    pos.setXYZ(i, x * pinch, y * 1.45, z * pinch);
  }
  pos.needsUpdate = true;
  geo.computeVertexNormals();
  geo.computeBoundingSphere();
  return geo;
}

function makeBloodPoolTex(): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  const c = size * 0.5;
  ctx.clearRect(0, 0, size, size);

  // Smooth undulating viscous organic blood puddle silhouette (no starfish spikes!)
  ctx.beginPath();
  const steps = 64;
  for (let i = 0; i <= steps; i++) {
    const a = (i / steps) * Math.PI * 2;
    const r =
      68 +
      16 * Math.sin(a * 3.0 + 0.6) +
      11 * Math.cos(a * 5.0 - 1.1) +
      6 * Math.sin(a * 8.0 + 2.3);
    const x = c + Math.cos(a) * r;
    const y = c + Math.sin(a) * r * 0.92;
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.closePath();

  const poolGrad = ctx.createRadialGradient(c - 10, c - 8, 8, c, c, 94);
  poolGrad.addColorStop(0.0, 'rgba(42, 2, 5, 0.98)');
  poolGrad.addColorStop(0.45, 'rgba(98, 5, 11, 0.96)');
  poolGrad.addColorStop(0.84, 'rgba(154, 10, 18, 0.94)');
  poolGrad.addColorStop(1.0, 'rgba(116, 7, 13, 0.88)');
  ctx.fillStyle = poolGrad;
  ctx.fill();

  // Darkened coagulated edge ring + wet liquid specular highlight arc
  ctx.strokeStyle = 'rgba(54, 3, 7, 0.72)';
  ctx.lineWidth = 4;
  ctx.stroke();

  ctx.strokeStyle = 'rgba(255, 188, 188, 0.28)';
  ctx.lineWidth = 3.5;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.arc(c - 12, c - 10, 44, -Math.PI * 0.82, -Math.PI * 0.34);
  ctx.stroke();

  // Natural scattered outer splash droplets around the viscous pool
  for (let i = 0; i < 18; i++) {
    const a = hashFloat(i, 51) * Math.PI * 2;
    const dist = 78 + hashFloat(i, 67) * 38;
    const r = 3.2 + hashFloat(i, 79) * 6.8;
    ctx.fillStyle = i % 3 === 0 ? 'rgba(62, 3, 8, 0.92)' : 'rgba(148, 9, 17, 0.90)';
    ctx.beginPath();
    ctx.ellipse(
      c + Math.cos(a) * dist,
      c + Math.sin(a) * dist,
      r * 1.25,
      r * 0.90,
      a,
      0,
      Math.PI * 2
    );
    ctx.fill();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makeBloodStreakTex(): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const w = 256;
  const h = 128;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  ctx.clearRect(0, 0, w, h);

  // Natural mottled irregular blood splash & tapered splatter smear (no uniform cigars!)
  ctx.beginPath();
  ctx.moveTo(28, 64);
  ctx.bezierCurveTo(22, 34, 72, 24, 126, 40);
  ctx.quadraticCurveTo(182, 48, 224, 58);
  ctx.quadraticCurveTo(202, 72, 152, 76);
  ctx.bezierCurveTo(98, 96, 26, 94, 28, 64);
  ctx.closePath();

  const mainGrad = ctx.createRadialGradient(74, 62, 10, 118, 64, 118);
  mainGrad.addColorStop(0.0, 'rgba(38, 2, 5, 0.98)');
  mainGrad.addColorStop(0.55, 'rgba(104, 6, 12, 0.95)');
  mainGrad.addColorStop(0.88, 'rgba(148, 10, 18, 0.82)');
  mainGrad.addColorStop(1.0, 'rgba(130, 8, 15, 0.0)');
  ctx.fillStyle = mainGrad;
  ctx.fill();

  for (let i = 0; i < 12; i++) {
    const px = 45 + hashFloat(i, 29) * 185;
    const py = 32 + hashFloat(i, 41) * 64;
    const rx = 5 + hashFloat(i, 53) * 14;
    const ry = 3 + hashFloat(i, 61) * 7;
    ctx.fillStyle = i % 3 === 0 ? 'rgba(54, 3, 7, 0.9)' : 'rgba(138, 9, 16, 0.86)';
    ctx.beginPath();
    ctx.ellipse(px, py, rx, ry, (hashFloat(i, 71) - 0.5) * 0.6, 0, Math.PI * 2);
    ctx.fill();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makeFleshSectionTex(): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  const c = size * 0.5;
  const grad = ctx.createRadialGradient(c, c, 4, c, c, c);
  grad.addColorStop(0.0, '#780b12');
  grad.addColorStop(0.45, '#b01822');
  grad.addColorStop(0.82, '#62070d');
  grad.addColorStop(1.0, '#360307');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  // Subtle muscle marbling & dark venous vessels around cut edge
  for (let i = 0; i < 14; i++) {
    const a = (i / 14) * Math.PI * 2;
    ctx.strokeStyle = i % 2 === 0 ? 'rgba(218, 86, 86, 0.28)' : 'rgba(38, 2, 5, 0.45)';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(c + Math.cos(a) * 14, c + Math.sin(a) * 14);
    ctx.lineTo(c + Math.cos(a + 0.15) * 56, c + Math.sin(a + 0.15) * 56);
    ctx.stroke();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export class DeathSystem {
  public readonly group = new THREE.Group();
  private gibs: GibPiece[] = [];
  private particles: FxParticle[] = [];
  private trailPool: FxParticle[] = [];
  private splatMeshes: THREE.Mesh[] = [];
  private trailCursor = 0;
  private splatCursor = 0;

  private dizzyStars = new THREE.Group();
  private readonly dizzyStarGeo = new THREE.OctahedronGeometry(0.14, 0);
  private readonly dizzyStarMat = new THREE.MeshStandardMaterial({
    color: 0xffe042,
    emissive: 0xffa600,
    emissiveIntensity: 0.9,
    roughness: 0.2,
  });

  private readonly tmpStarTarget = new THREE.Vector3();
  private readonly tmpDir = new THREE.Vector3();
  private readonly tmpFocus = new THREE.Vector3();

  public active = false;
  public elapsed = 0;
  public focusPos = new THREE.Vector3();
  public cause: DeathCause = 'SLICED';

  // Sculpted smooth organic gore chunks, rounded fluid droplets & stump geometries
  private readonly clotGeoA = createOrganicChunkGeo(0.068, 1.3);
  private readonly clotGeoB = createOrganicChunkGeo(0.052, 4.7);
  private readonly meatChunkGeo = createOrganicChunkGeo(0.082, 8.9);
  private readonly dropletGeo = createTeardropGeo(0.036);
  private readonly toyGeo = new THREE.BoxGeometry(0.16, 0.16, 0.16);
  private readonly smokeGeo = new THREE.IcosahedronGeometry(0.22, 1);
  private readonly splatPlaneGeo = new THREE.PlaneGeometry(1.15, 1.15);
  private readonly streakPlaneGeo = new THREE.PlaneGeometry(1.35, 0.68);
  private readonly stumpCapGeo = new THREE.CylinderGeometry(1.0, 0.92, 0.045, 12);
  private readonly marrowCollarGeo = new THREE.TorusGeometry(0.95, 0.13, 6, 14);
  private readonly boneStubGeo = new THREE.CylinderGeometry(0.26, 0.34, 0.14, 7);
  private readonly boneTipGeo = new THREE.DodecahedronGeometry(0.28, 0);

  private readonly bloodPoolTex = makeBloodPoolTex();
  private readonly bloodStreakTex = makeBloodStreakTex();
  private readonly fleshSectionTex = makeFleshSectionTex();

  private readonly arterialBloodMat = new THREE.MeshStandardMaterial({
    color: 0x9b0710,
    roughness: 0.08,
    metalness: 0.08,
  });
  private readonly venousClotMat = new THREE.MeshStandardMaterial({
    color: 0x450307,
    roughness: 0.14,
    metalness: 0.06,
  });
  private readonly meatFleshMat = new THREE.MeshStandardMaterial({
    color: 0x741016,
    roughness: 0.24,
    metalness: 0.04,
  });
  private readonly stumpFleshMat = new THREE.MeshStandardMaterial({
    ...(this.fleshSectionTex ? { map: this.fleshSectionTex } : {}),
    color: this.fleshSectionTex ? 0xffffff : 0x8e0f18,
    roughness: 0.11,
    metalness: 0.07,
    side: THREE.DoubleSide,
  });
  private readonly boneMat = new THREE.MeshStandardMaterial({
    color: 0xf0e8d5,
    roughness: 0.48,
    metalness: 0.02,
  });
  private readonly emberSparkMat = new THREE.MeshBasicMaterial({
    color: 0xff7624,
  });
  private readonly smokeMat = new THREE.MeshStandardMaterial({
    color: 0x241f24,
    roughness: 0.95,
    transparent: true,
    opacity: 0.74,
  });
  private readonly bloodPoolMat = new THREE.MeshStandardMaterial({
    ...(this.bloodPoolTex ? { map: this.bloodPoolTex } : {}),
    color: this.bloodPoolTex ? 0xffffff : 0x990b15,
    roughness: 0.07,
    metalness: 0.10,
    transparent: true,
    alphaTest: 0.03,
    depthWrite: false,
  });
  private readonly bloodStreakMat = new THREE.MeshStandardMaterial({
    ...(this.bloodStreakTex ? { map: this.bloodStreakTex } : {}),
    color: this.bloodStreakTex ? 0xffffff : 0x990b15,
    roughness: 0.08,
    metalness: 0.08,
    transparent: true,
    alphaTest: 0.03,
    depthWrite: false,
  });
  private readonly toyMats = [0xffd166, 0x06d6a0, 0x118ab2, 0xef476f, 0x9b5de5].map(
    (c) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.35 })
  );

  private readonly sharedGeos: Set<THREE.BufferGeometry>;
  private readonly sharedMats: Set<THREE.Material>;

  constructor() {
    this.splatPlaneGeo.rotateX(-Math.PI * 0.5);
    this.streakPlaneGeo.rotateX(-Math.PI * 0.5);
    this.marrowCollarGeo.rotateX(Math.PI * 0.5);

    this.sharedGeos = new Set([
      this.clotGeoA,
      this.clotGeoB,
      this.meatChunkGeo,
      this.dropletGeo,
      this.toyGeo,
      this.smokeGeo,
      this.splatPlaneGeo,
      this.streakPlaneGeo,
      this.stumpCapGeo,
      this.marrowCollarGeo,
      this.boneStubGeo,
      this.boneTipGeo,
      this.dizzyStarGeo,
    ]);
    this.sharedMats = new Set<THREE.Material>([
      this.arterialBloodMat,
      this.venousClotMat,
      this.meatFleshMat,
      this.stumpFleshMat,
      this.boneMat,
      this.emberSparkMat,
      this.smokeMat,
      this.bloodPoolMat,
      this.bloodStreakMat,
      this.dizzyStarMat,
      ...this.toyMats,
    ]);

    // Pre-allocate airborne arterial trail droplets & floor impact splatter decals (zero runtime GC!)
    for (let i = 0; i < 36; i++) {
      const m = new THREE.Mesh(
        i % 3 === 0 ? this.clotGeoB : this.dropletGeo,
        i % 2 === 0 ? this.arterialBloodMat : this.venousClotMat
      );
      m.visible = false;
      this.group.add(m);
      this.trailPool.push({
        mesh: m,
        vel: new THREE.Vector3(),
        angVel: new THREE.Vector3(),
        life: 0,
        maxLife: 1.2,
        isSmoke: false,
        isBlood: true,
        canSplat: i % 2 === 0,
      });
    }

    for (let i = 0; i < 32; i++) {
      const decal = new THREE.Mesh(
        i % 3 === 0 ? this.streakPlaneGeo : this.splatPlaneGeo,
        i % 3 === 0 ? this.bloodStreakMat : this.bloodPoolMat
      );
      decal.visible = false;
      this.group.add(decal);
      this.splatMeshes.push(decal);
    }

    // Build orbiting slapstick dizzy stars for Mild Mode
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * Math.PI * 2;
      const star = new THREE.Mesh(this.dizzyStarGeo, this.dizzyStarMat);
      star.position.set(Math.cos(a) * 0.65, 0, Math.sin(a) * 0.65);
      this.dizzyStars.add(star);
    }
    this.dizzyStars.visible = false;
    this.group.add(this.dizzyStars);
  }

  clear(): void {
    for (const g of this.gibs) {
      g.obj.traverse((child) => {
        if ((child as THREE.Mesh).isMesh) {
          const m = child as THREE.Mesh;
          if (m.geometry && !this.sharedGeos.has(m.geometry)) {
            m.geometry.dispose();
          }
          const mats = Array.isArray(m.material) ? m.material : [m.material];
          for (const mat of mats) {
            if (mat && !this.sharedMats.has(mat)) {
              mat.dispose();
            }
          }
        }
      });
      this.group.remove(g.obj);
    }
    for (const p of this.particles) {
      this.group.remove(p.mesh);
    }
    for (const tp of this.trailPool) {
      tp.mesh.visible = false;
    }
    for (const s of this.splatMeshes) {
      s.visible = false;
    }
    this.gibs = [];
    this.particles = [];
    this.trailCursor = 0;
    this.splatCursor = 0;
    this.dizzyStars.visible = false;
    this.active = false;
    this.elapsed = 0;
  }

  private attachWoundStumps(holder: THREE.Object3D, snap: LimbSnapshot): void {
    if (snap.isAccessory || !snap.cutJoints || snap.cutJoints.length === 0) return;

    for (let i = 0; i < snap.cutJoints.length; i++) {
      const j = snap.cutJoints[i];
      const woundGroup = new THREE.Group();
      woundGroup.position.copy(j.localPos);
      woundGroup.quaternion.setFromUnitVectors(UP_AXIS, j.outwardNormal);

      // Ragged crimson muscle cross-section seal + outer coagulated blood collar
      const cap = new THREE.Mesh(this.stumpCapGeo, this.stumpFleshMat);
      cap.scale.set(j.radius, 1, j.radius);
      woundGroup.add(cap);

      const collar = new THREE.Mesh(this.marrowCollarGeo, this.venousClotMat);
      // marrowCollarGeo lies in XZ plane after rotateX(PI/2), so scale X and Z cleanly to j.radius!
      collar.scale.set(j.radius * 0.96, 1.0, j.radius * 0.96);
      woundGroup.add(collar);

      // Protruding fractured bone marrow stub with jagged tip on bone-bearing sever joints
      if (j.hasBone) {
        const boneTilt = ((i & 1) === 0 ? 1 : -1) * 0.14;
        const bone = new THREE.Mesh(this.boneStubGeo, this.boneMat);
        bone.position.set(0, 0.045, 0);
        bone.rotation.z = boneTilt;
        bone.scale.set(j.radius * 1.15, 0.95, j.radius * 1.15);
        woundGroup.add(bone);

        const tip = new THREE.Mesh(this.boneTipGeo, this.boneMat);
        tip.position.set(-Math.sin(boneTilt) * 0.05, 0.105, 0);
        tip.scale.set(j.radius * 0.42, j.radius * 0.55, j.radius * 0.42);
        woundGroup.add(tip);
      }

      holder.add(woundGroup);
    }
  }

  private spawnSplatterDecal(x: number, z: number, velX: number, velZ: number, scaleMult = 1.0): void {
    const idx = this.splatCursor;
    if (idx >= this.splatMeshes.length) return;
    this.splatCursor++;

    const splat = this.splatMeshes[idx];
    const horizSpeed = Math.hypot(velX, velZ);
    const isStreak = idx % 3 === 0 || horizSpeed > 4.2;

    if (isStreak && splat.geometry !== this.streakPlaneGeo) {
      splat.geometry = this.streakPlaneGeo;
      splat.material = this.bloodStreakMat;
    } else if (!isStreak && splat.geometry !== this.splatPlaneGeo) {
      splat.geometry = this.splatPlaneGeo;
      splat.material = this.bloodPoolMat;
    }

    splat.position.set(x, 0.024 + idx * 0.0008, z);
    if (isStreak && horizSpeed > 0.25) {
      splat.rotation.y = Math.atan2(-velZ, velX);
      const stretch = Math.min(1.85, 0.75 + horizSpeed * 0.09) * scaleMult;
      splat.scale.set(stretch, 1, 0.72 + Math.random() * 0.45);
    } else {
      splat.rotation.y = Math.random() * Math.PI * 2;
      const r = (0.55 + Math.random() * 0.95) * scaleMult;
      splat.scale.set(r, 1, r * (0.78 + Math.random() * 0.48));
    }
    splat.visible = true;
  }

  private emitTrailBloodDrop(x: number, y: number, z: number, vx: number, vy: number, vz: number): void {
    const slot = this.trailPool[this.trailCursor % this.trailPool.length];
    this.trailCursor++;
    slot.life = 0;
    slot.maxLife = 0.75 + Math.random() * 0.55;
    slot.mesh.position.set(x, Math.max(0.12, y), z);
    slot.vel.set(
      vx * 0.42 + (Math.random() - 0.5) * 2.4,
      Math.max(-2.0, vy * 0.35 + 1.2 + Math.random() * 1.8),
      vz * 0.42 + (Math.random() - 0.5) * 2.4
    );
    slot.angVel.set((Math.random() - 0.5) * 10, (Math.random() - 0.5) * 10, (Math.random() - 0.5) * 10);
    const sc = 0.55 + Math.random() * 0.75;
    slot.mesh.scale.setScalar(sc);
    slot.mesh.visible = true;
  }

  trigger(
    cause: DeathCause,
    mildMode: boolean,
    limbs: LimbSnapshot[],
    origin: THREE.Vector3,
    forwardSpeed: number
  ): void {
    this.clear();
    this.active = true;
    this.elapsed = 0;
    this.cause = cause;
    this.focusPos.copy(origin);

    const charLimbs = cause === 'BURNED' && !mildMode;

    // 1. Spawn rigid-body anatomical limbs & accessories with severed flesh/bone stump seals
    for (let li = 0; li < limbs.length; li++) {
      const snap = limbs[li];
      const holder = new THREE.Group();
      holder.position.copy(snap.worldPos);
      holder.quaternion.copy(snap.worldQuat);
      holder.scale.copy(snap.worldScale);
      holder.add(snap.mesh);

      if (!mildMode && cause !== 'CRUSHED') {
        this.attachWoundStumps(holder, snap);
      }

      if (charLimbs) {
        snap.mesh.traverse((c) => {
          if ((c as THREE.Mesh).isMesh) {
            const m = c as THREE.Mesh;
            const mats = Array.isArray(m.material) ? m.material : [m.material];
            for (const mat of mats) {
              if (mat instanceof THREE.MeshStandardMaterial) {
                mat.color.setHex(0x1f1819);
                mat.emissive.setHex(0x6e1a05);
                mat.emissiveIntensity = 0.65;
              }
            }
          }
        });
      }

      const vel = new THREE.Vector3(
        (Math.random() - 0.5) * 8.2,
        4.2 + Math.random() * 5.8,
        -forwardSpeed * 0.34 + (Math.random() - 0.5) * 5.5
      );
      const angVel = new THREE.Vector3(
        (Math.random() - 0.5) * 14,
        (Math.random() - 0.5) * 14,
        (Math.random() - 0.5) * 14
      );

      let squashed = false;
      let halfHeight = snap.halfHeight ?? 0.14;
      if (cause === 'CRUSHED') {
        holder.scale.set(1.48, 0.24, 1.48);
        halfHeight = Math.max(0.04, halfHeight * 0.32);
        vel.set((Math.random() - 0.5) * 6.5, 1.4 + Math.random() * 2.4, -forwardSpeed * 0.18 + (Math.random() - 0.5) * 3.5);
        angVel.multiplyScalar(0.35);
        squashed = true;
      } else if (cause === 'SLICED') {
        const splitRight =
          snap.name.includes('Head') ||
          snap.name.includes('ArmL') ||
          snap.name.includes('LegR') ||
          li % 2 === 0;
        vel.x += (splitRight ? 1 : -1) * (4.4 + Math.random() * 2.4);
        vel.y += 2.6 + Math.random() * 2.0;
      } else if (cause === 'IMPALED') {
        const ang = (li / Math.max(1, limbs.length)) * Math.PI * 2 + Math.random() * 0.4;
        vel.x = Math.cos(ang) * (4.0 + Math.random() * 4.5);
        vel.y = 6.2 + Math.random() * 5.0;
        vel.z = Math.sin(ang) * (3.5 + Math.random() * 3.5) - forwardSpeed * 0.22;
      } else if (cause === 'BURNED') {
        vel.y += 4.5 + Math.random() * 2.5;
      } else if (cause === 'FALL') {
        vel.set((Math.random() - 0.5) * 3.0, -4.5, -forwardSpeed * 0.2);
      }

      this.group.add(holder);
      this.gibs.push({
        obj: holder,
        vel,
        angVel,
        squashed,
        halfHeight,
        bounced: false,
        trailCooldown: Math.random() * 0.04,
        emitStumpTrail: !mildMode && !snap.isAccessory && cause !== 'CRUSHED' && cause !== 'FALL',
        name: snap.name,
      });
    }

    // 2. Spawn organic blood clots, arterial droplets, torn meat chunks (or toy blocks / soot smoke)
    const count = mildMode ? 48 : 96;
    for (let i = 0; i < count; i++) {
      let mesh: THREE.Mesh;
      let isSmoke = false;
      let isBlood = false;
      let canSplat = false;

      if (mildMode) {
        mesh = new THREE.Mesh(this.toyGeo, this.toyMats[i % this.toyMats.length]);
        mesh.scale.setScalar(0.6 + Math.random() * 0.85);
      } else if (cause === 'BURNED' && i % 3 !== 0) {
        if (i % 3 === 1) {
          mesh = new THREE.Mesh(this.smokeGeo, this.smokeMat);
          isSmoke = true;
        } else {
          mesh = new THREE.Mesh(this.clotGeoB, this.emberSparkMat);
          mesh.scale.setScalar(0.45 + Math.random() * 0.65);
        }
      } else {
        isBlood = true;
        const kind = i % 5;
        if (kind === 0) {
          // Meaty shredded flesh chunk
          mesh = new THREE.Mesh(this.meatChunkGeo, this.meatFleshMat);
          mesh.scale.set(0.85 + Math.random() * 0.65, 0.72 + Math.random() * 0.55, 0.95 + Math.random() * 0.7);
          canSplat = true;
        } else if (kind === 1 || kind === 2) {
          // Dark coagulated venous clot
          mesh = new THREE.Mesh(i % 2 === 0 ? this.clotGeoA : this.clotGeoB, this.venousClotMat);
          mesh.scale.setScalar(0.65 + Math.random() * 0.9);
          canSplat = kind === 1;
        } else {
          // High-speed stretched arterial blood droplet
          mesh = new THREE.Mesh(this.dropletGeo, this.arterialBloodMat);
          mesh.scale.setScalar(0.7 + Math.random() * 0.85);
        }
      }

      mesh.position.set(
        origin.x + (Math.random() - 0.5) * 0.55,
        Math.max(0.22, origin.y + 0.78 + (Math.random() - 0.5) * 0.7),
        origin.z + (Math.random() - 0.5) * 0.55
      );

      const speed = 3.2 + Math.random() * 11.2;
      const theta = Math.random() * Math.PI * 2;
      const up =
        cause === 'BURNED'
          ? 4.2 + Math.random() * 7.2
          : cause === 'IMPALED'
          ? 4.5 + Math.random() * 8.5
          : cause === 'CRUSHED'
          ? 1.5 + Math.random() * 4.5
          : 2.4 + Math.random() * 7.6;

      const vel = new THREE.Vector3(
        Math.cos(theta) * speed,
        up,
        Math.sin(theta) * speed - forwardSpeed * 0.26
      );
      const angVel = new THREE.Vector3(
        (Math.random() - 0.5) * 13,
        (Math.random() - 0.5) * 13,
        (Math.random() - 0.5) * 13
      );
      this.group.add(mesh);
      this.particles.push({
        mesh,
        vel,
        angVel,
        life: 0,
        maxLife: 1.5 + Math.random() * 1.3,
        isSmoke,
        isBlood,
        canSplat: canSplat && !mildMode && cause !== 'FALL',
      });
    }

    // 3. Initial organic central impact splatter pool & skid streaks (Dark mode, grounded)
    if (!mildMode && cause !== 'FALL') {
      const initialSplats = cause === 'CRUSHED' ? 10 : 7;
      for (let i = 0; i < initialSplats; i++) {
        this.spawnSplatterDecal(
          origin.x + (Math.random() - 0.5) * 1.9,
          origin.z + (Math.random() - 0.5) * 2.4,
          (Math.random() - 0.5) * 5.0,
          -forwardSpeed * 0.35,
          cause === 'CRUSHED' ? 1.28 : 0.95
        );
      }
    }

    // 4. Orbiting dizzy stars in Mild Mode
    if (mildMode) {
      this.dizzyStars.visible = true;
      this.dizzyStars.position.set(origin.x, Math.max(1.2, origin.y + 1.45), origin.z);
    }
  }

  private stepBloodParticle(p: FxParticle, dt: number, gravity: number, floorLimit: number): void {
    p.life += dt;
    if (p.life > p.maxLife) {
      p.mesh.visible = false;
      return;
    }

    if (p.isSmoke) {
      p.vel.y += 2.4 * dt;
      p.mesh.position.addScaledVector(p.vel, dt * 0.45);
      const u = p.life / p.maxLife;
      const sc = u < 0.65 ? 0.8 + u * 1.15 : Math.max(0.05, (1.0 - u) * 3.8);
      p.mesh.scale.setScalar(sc);
      return;
    }

    p.vel.y -= gravity * dt;
    p.mesh.position.addScaledVector(p.vel, dt);

    // Orient airborne droplets & stretch moderately along velocity for fluid motion
    if (p.mesh.geometry === this.dropletGeo) {
      const spdSq = p.vel.lengthSq();
      if (spdSq > 0.4) {
        this.tmpDir.copy(p.vel).normalize();
        p.mesh.quaternion.setFromUnitVectors(UP_AXIS, this.tmpDir);
        const stretch = Math.min(1.65, 0.85 + Math.sqrt(spdSq) * 0.06);
        p.mesh.scale.set(1.0, stretch, 1.0);
      }
    } else {
      p.mesh.rotation.x += p.angVel.x * dt;
      p.mesh.rotation.y += p.angVel.y * dt;
      p.mesh.rotation.z += p.angVel.z * dt;
    }

    if (p.mesh.position.y < floorLimit) {
      if (p.canSplat && p.vel.y < -2.2) {
        p.canSplat = false;
        this.spawnSplatterDecal(p.mesh.position.x, p.mesh.position.z, p.vel.x, p.vel.z, 0.62);
      }
      p.mesh.position.y = floorLimit;
      p.vel.y = -p.vel.y * 0.22;
      p.vel.x *= 0.56;
      p.vel.z *= 0.56;
      p.angVel.multiplyScalar(0.5);
      if (p.mesh.geometry === this.dropletGeo) {
        // Flatten landed blood droplet into a glistening wet puddle speck
        p.mesh.scale.set(1.25, 0.22, 1.25);
        p.mesh.quaternion.identity();
      }
    }
  }

  update(dt: number): void {
    if (!this.active) return;
    this.elapsed += dt;
    const gravity = 24.5;
    const isFall = this.cause === 'FALL';

    let chestFocus: THREE.Object3D | null = null;

    for (const g of this.gibs) {
      g.vel.y -= gravity * dt;
      g.obj.position.addScaledVector(g.vel, dt);
      g.obj.rotation.x += g.angVel.x * dt;
      g.obj.rotation.y += g.angVel.y * dt;
      g.obj.rotation.z += g.angVel.z * dt;

      if (g.name === 'Fred_Chest' || g.name === 'Fred_Hips') {
        chestFocus = g.obj;
      }

      // Emit trailing arterial spray directly from severed wound stumps while airborne!
      if (g.emitStumpTrail && this.elapsed < 1.15 && g.vel.lengthSq() > 3.5) {
        g.trailCooldown -= dt;
        if (g.trailCooldown <= 0) {
          g.trailCooldown = 0.042;
          this.emitTrailBloodDrop(
            g.obj.position.x,
            g.obj.position.y,
            g.obj.position.z,
            g.vel.x,
            g.vel.y,
            g.vel.z
          );
        }
      }

      const floorLimit = isFall ? -24.0 : g.halfHeight;
      if (g.obj.position.y < floorLimit) {
        if (!g.bounced && !isFall && g.emitStumpTrail && g.vel.y < -2.4) {
          g.bounced = true;
          this.spawnSplatterDecal(g.obj.position.x, g.obj.position.z, g.vel.x, g.vel.z, 0.85);
        }
        g.obj.position.y = floorLimit;
        if (Math.abs(g.vel.y) < 0.75) {
          g.vel.y = 0;
        } else {
          g.vel.y = -g.vel.y * (g.squashed ? 0.14 : 0.26);
        }
        g.vel.x *= 0.62;
        g.vel.z *= 0.62;
        g.angVel.multiplyScalar(0.48);
      }
    }

    const chunkFloor = isFall ? -24.0 : 0.055;
    for (const p of this.particles) {
      if (!p.mesh.visible) continue;
      this.stepBloodParticle(p, dt, gravity, chunkFloor);
    }
    for (const tp of this.trailPool) {
      if (!tp.mesh.visible) continue;
      this.stepBloodParticle(tp, dt, gravity, chunkFloor);
    }

    if (chestFocus) {
      this.tmpFocus.copy(chestFocus.position);
      this.focusPos.lerp(this.tmpFocus, Math.min(1, dt * 6));
    }

    if (this.dizzyStars.visible) {
      this.dizzyStars.rotation.y += dt * 4.5;
      if (this.gibs.length > 0) {
        const head = this.gibs[0].obj.position;
        this.tmpStarTarget.set(head.x, head.y + 0.7, head.z);
        this.dizzyStars.position.lerp(this.tmpStarTarget, Math.min(1, dt * 8));
      }
    }
  }

  dispose(): void {
    this.clear();
    for (const g of this.sharedGeos) g.dispose();
    for (const m of this.sharedMats) m.dispose();
    this.bloodPoolTex?.dispose();
    this.bloodStreakTex?.dispose();
    this.fleshSectionTex?.dispose();
  }
}
