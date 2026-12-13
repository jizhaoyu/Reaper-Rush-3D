import * as THREE from 'three';

interface StreakParticle {
  mesh: THREE.Mesh;
  mat: THREE.MeshBasicMaterial;
  vx: number;
  vy: number;
  vz: number;
  life: number;
  maxLife: number;
  baseScale: number;
  gravity: number;
}

interface PuffParticle {
  sprite: THREE.Sprite;
  mat: THREE.SpriteMaterial;
  vx: number;
  vy: number;
  vz: number;
  life: number;
  maxLife: number;
  startScale: number;
  endScale: number;
  baseOpacity: number;
  gravity: number;
}

const TMP_DIR = new THREE.Vector3();
const TMP_UP = new THREE.Vector3(0, 1, 0);
const Z_AXIS = new THREE.Vector3(0, 0, 1);

function createSoftPuffTexture(): THREE.CanvasTexture {
  const size = 64;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const half = size * 0.5;
  const grad = ctx.createRadialGradient(half, half, 2, half, half, half);
  grad.addColorStop(0.0, 'rgba(255, 250, 245, 0.92)');
  grad.addColorStop(0.42, 'rgba(232, 224, 244, 0.48)');
  grad.addColorStop(0.78, 'rgba(205, 198, 226, 0.14)');
  grad.addColorStop(1.0, 'rgba(205, 198, 226, 0.0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Zero-GC pooled stylized parkour VFX:
 *  - Velocity-aligned glowing spark streaks (additive, slender & tapered)
 *  - Soft radial feathered masonry dust puffs (per-sprite opacity fade, zero blocky squares!)
 */
export class ParkourFx {
  public readonly group = new THREE.Group();
  private readonly streaks: StreakParticle[] = [];
  private readonly puffs: PuffParticle[] = [];
  private streakCursor = 0;
  private puffCursor = 0;

  private readonly streakGeo = new THREE.BoxGeometry(0.052, 0.052, 0.52);
  private readonly puffTex: THREE.CanvasTexture;

  constructor(streakPool = 56, puffPool = 44) {
    this.puffTex = createSoftPuffTexture();

    for (let i = 0; i < streakPool; i++) {
      const mat = new THREE.MeshBasicMaterial({
        color: 0xffcf5c,
        transparent: true,
        opacity: 0.95,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      const mesh = new THREE.Mesh(this.streakGeo, mat);
      mesh.visible = false;
      this.group.add(mesh);
      this.streaks.push({
        mesh,
        mat,
        vx: 0,
        vy: 0,
        vz: 0,
        life: 0,
        maxLife: 0.28,
        baseScale: 1,
        gravity: 12,
      });
    }

    for (let i = 0; i < puffPool; i++) {
      const mat = new THREE.SpriteMaterial({
        map: this.puffTex,
        color: 0xe6e0f5,
        transparent: true,
        opacity: 0.5,
        depthWrite: false,
      });
      const sprite = new THREE.Sprite(mat);
      sprite.visible = false;
      this.group.add(sprite);
      this.puffs.push({
        sprite,
        mat,
        vx: 0,
        vy: 0,
        vz: 0,
        life: 0,
        maxLife: 0.36,
        startScale: 0.25,
        endScale: 0.72,
        baseOpacity: 0.52,
        gravity: 2.2,
      });
    }
  }

  clear(): void {
    for (const s of this.streaks) {
      s.life = 0;
      s.mesh.visible = false;
    }
    for (const p of this.puffs) {
      p.life = 0;
      p.sprite.visible = false;
    }
  }

  private spawnStreak(
    x: number,
    y: number,
    z: number,
    vx: number,
    vy: number,
    vz: number,
    maxLife: number,
    scale: number,
    gravity: number,
    colorHex: number
  ): void {
    const s = this.streaks[this.streakCursor];
    this.streakCursor = (this.streakCursor + 1) % this.streaks.length;
    s.mat.color.setHex(colorHex);
    s.mat.opacity = 0.95;
    s.mesh.position.set(x, y, z);
    s.mesh.scale.set(scale, scale, scale);
    s.mesh.visible = true;
    s.vx = vx;
    s.vy = vy;
    s.vz = vz;
    s.life = maxLife;
    s.maxLife = maxLife;
    s.baseScale = scale;
    s.gravity = gravity;
    this.orientStreak(s);
  }

  private spawnPuff(
    x: number,
    y: number,
    z: number,
    vx: number,
    vy: number,
    vz: number,
    maxLife: number,
    startScale: number,
    endScale: number,
    opacity: number,
    gravity: number,
    colorHex = 0xe4def2
  ): void {
    const p = this.puffs[this.puffCursor];
    this.puffCursor = (this.puffCursor + 1) % this.puffs.length;
    p.mat.color.setHex(colorHex);
    p.mat.opacity = opacity;
    p.sprite.position.set(x, y, z);
    p.sprite.scale.set(startScale, startScale, 1);
    p.sprite.visible = true;
    p.vx = vx;
    p.vy = vy;
    p.vz = vz;
    p.life = maxLife;
    p.maxLife = maxLife;
    p.startScale = startScale;
    p.endScale = endScale;
    p.baseOpacity = opacity;
    p.gravity = gravity;
  }

  private orientStreak(s: StreakParticle): void {
    const len = Math.hypot(s.vx, s.vy, s.vz);
    if (len > 0.05) {
      TMP_DIR.set(s.vx / len, s.vy / len, s.vz / len);
      s.mesh.quaternion.setFromUnitVectors(Z_AXIS, TMP_DIR);
    } else {
      s.mesh.quaternion.setFromUnitVectors(Z_AXIS, TMP_UP);
    }
  }

  emitWallScrape(x: number, y: number, z: number, wallSide: -1 | 1): void {
    const wallX = x + wallSide * 0.44;
    const inward = -wallSide;
    // Soft feathered masonry dust wisp right behind sneaker contact point
    this.spawnPuff(
      wallX,
      y + 0.12 + Math.random() * 0.38,
      z + 0.22,
      inward * (0.55 + Math.random() * 0.95),
      0.35 + Math.random() * 0.85,
      2.6 + Math.random() * 2.4,
      0.34,
      0.28,
      0.82,
      0.56,
      1.5,
      0xeae2f8
    );
    // Crisp velocity-aligned golden friction spark streak trailing off sneakers
    this.spawnStreak(
      wallX,
      y + 0.14 + Math.random() * 0.52,
      z + 0.12,
      inward * (1.2 + Math.random() * 2.0),
      0.8 + Math.random() * 2.1,
      5.2 + Math.random() * 4.5,
      0.24,
      0.92 + Math.random() * 0.38,
      10.5,
      0xffe07a
    );
  }

  emitWallKickBurst(x: number, y: number, z: number, wallSide: -1 | 1): void {
    const wallX = x + wallSide * 0.48;
    const inward = -wallSide;
    for (let i = 0; i < 6; i++) {
      this.spawnStreak(
        wallX,
        y + 0.22 + Math.random() * 0.75,
        z + (Math.random() - 0.5) * 0.35,
        inward * (3.0 + Math.random() * 5.2),
        1.2 + (Math.random() - 0.25) * 4.2,
        2.0 + (Math.random() - 0.3) * 4.0,
        0.28,
        0.92 + Math.random() * 0.35,
        13.5,
        i % 3 === 0 ? 0x72f4ff : 0xffd262
      );
    }
    for (let i = 0; i < 5; i++) {
      this.spawnPuff(
        wallX,
        y + 0.2 + Math.random() * 0.65,
        z + (Math.random() - 0.5) * 0.3,
        inward * (1.1 + Math.random() * 2.2),
        (Math.random() - 0.15) * 2.0,
        1.5 + Math.random() * 2.2,
        0.38,
        0.26,
        0.88,
        0.48,
        2.0,
        0xeae4f8
      );
    }
  }

  emitFloorPuff(x: number, y: number, z: number, count = 6, kind: 'spark' | 'dust' | 'cyan' = 'dust'): void {
    for (let i = 0; i < count; i++) {
      const a = (Math.PI * 2 * i) / count + Math.random() * 0.4;
      const spd = 1.4 + Math.random() * 2.4;
      if (kind === 'dust') {
        this.spawnPuff(
          x + Math.cos(a) * 0.22,
          y + 0.12,
          z + Math.sin(a) * 0.22,
          Math.cos(a) * spd * 0.75,
          0.6 + Math.random() * 1.2,
          Math.sin(a) * spd + 1.6,
          0.36,
          0.22,
          0.74,
          0.44,
          2.0
        );
      } else {
        this.spawnStreak(
          x + Math.cos(a) * 0.2,
          y + 0.12,
          z + Math.sin(a) * 0.2,
          Math.cos(a) * spd * 1.15,
          1.2 + Math.random() * 2.4,
          Math.sin(a) * spd + 2.8,
          0.26,
          0.85,
          12.0,
          kind === 'cyan' ? 0x68f2ff : 0xffcf5c
        );
      }
    }
  }

  emitWingFlapBurst(x: number, y: number, z: number): void {
    // Symmetric airy feather puffs & crisp downdraft wisps under both spread arms!
    for (const side of [-1, 1] as const) {
      for (let i = 0; i < 4; i++) {
        const wingX = x + side * (0.42 + i * 0.14);
        this.spawnPuff(
          wingX,
          y + 0.92 + Math.random() * 0.18,
          z + (Math.random() - 0.5) * 0.22,
          side * (1.2 + Math.random() * 1.4),
          -(1.8 + Math.random() * 1.6),
          1.8 + Math.random() * 1.4,
          0.34,
          0.20,
          0.76,
          0.56,
          -1.5,
          0xeef9ff
        );
      }
      this.spawnStreak(
        x + side * 0.52,
        y + 0.95,
        z,
        side * 2.6,
        -2.8,
        2.0,
        0.24,
        0.95,
        3.5,
        0x8beeff
      );
    }
  }

  emitStumbleDust(x: number, y: number, z: number): void {
    for (let i = 0; i < 8; i++) {
      const a = (Math.PI * 2 * i) / 8 + Math.random() * 0.35;
      const spd = 1.8 + Math.random() * 2.2;
      this.spawnPuff(
        x + Math.cos(a) * 0.26,
        y + 0.14,
        z + Math.sin(a) * 0.24,
        Math.cos(a) * spd,
        0.9 + Math.random() * 1.5,
        Math.sin(a) * spd + 2.6,
        0.42,
        0.26,
        0.88,
        0.52,
        2.4
      );
    }
  }

  emitNearMissArc(x: number, y: number, z: number): void {
    for (let i = 0; i < 10; i++) {
      const a = (Math.PI * 2 * i) / 10 + Math.random() * 0.35;
      const spd = 3.2 + Math.random() * 4.5;
      this.spawnStreak(
        x + Math.cos(a) * 0.35,
        y + 0.72 + Math.sin(a) * 0.35,
        z,
        Math.cos(a) * spd,
        Math.sin(a) * spd + 1.2,
        2.5 + Math.random() * 3.8,
        0.26,
        1.05 + Math.random() * 0.35,
        6.0,
        i % 2 === 0 ? 0x56f4ff : 0xffdf68
      );
    }
  }

  emitCoinBurst(x: number, y: number, z: number, gold: boolean): void {
    const count = gold ? 7 : 4;
    const col = gold ? 0xffe055 : 0xd8f6ff;
    for (let i = 0; i < count; i++) {
      const a = (Math.PI * 2 * i) / count + Math.random() * 0.4;
      const spd = 2.2 + Math.random() * 2.8;
      this.spawnStreak(
        x,
        y,
        z,
        Math.cos(a) * spd,
        1.4 + Math.random() * 2.6,
        Math.sin(a) * spd + 1.2,
        0.22,
        gold ? 0.85 : 0.62,
        9.5,
        col
      );
    }
  }

  emitCrateSplinter(x: number, y: number, z: number): void {
    for (let i = 0; i < 10; i++) {
      const a = (Math.PI * 2 * i) / 10 + Math.random() * 0.3;
      this.spawnStreak(
        x + (Math.random() - 0.5) * 0.45,
        y + 0.45,
        z,
        Math.cos(a) * (3.2 + Math.random() * 3.8),
        2.6 + Math.random() * 4.2,
        Math.sin(a) * 2.5 - 2.0,
        0.38,
        1.25,
        16.0,
        i % 3 === 0 ? 0xf2b86d : 0xc87f3a
      );
    }
    this.emitFloorPuff(x, y + 0.3, z, 6, 'dust');
  }

  emitExplosionBurst(x: number, y: number, z: number): void {
    // Fiery radial plasma streaks + billowing ember smoke for powder barrels!
    for (let i = 0; i < 14; i++) {
      const a = (Math.PI * 2 * i) / 14 + Math.random() * 0.25;
      const spd = 4.2 + Math.random() * 5.6;
      const col = i % 3 === 0 ? 0xffe478 : i % 3 === 1 ? 0xff7b1c : 0xff2f24;
      this.spawnStreak(
        x + Math.cos(a) * 0.25,
        y + 0.45,
        z + Math.sin(a) * 0.25,
        Math.cos(a) * spd,
        2.8 + Math.random() * 5.2,
        Math.sin(a) * spd + 1.5,
        0.38,
        1.35 + Math.random() * 0.45,
        11.5,
        col
      );
    }
    for (let i = 0; i < 8; i++) {
      const a = (Math.PI * 2 * i) / 8 + Math.random() * 0.35;
      const spd = 1.8 + Math.random() * 2.8;
      this.spawnPuff(
        x + Math.cos(a) * 0.2,
        y + 0.35,
        z + Math.sin(a) * 0.2,
        Math.cos(a) * spd,
        1.8 + Math.random() * 2.4,
        Math.sin(a) * spd + 1.0,
        0.48,
        0.42,
        1.45,
        0.68,
        -1.2,
        i % 2 === 0 ? 0xffa042 : 0x56465c
      );
    }
  }

  emitShieldBurst(x: number, y: number, z: number): void {
    for (let i = 0; i < 14; i++) {
      const a = (Math.PI * 2 * i) / 14 + Math.random() * 0.25;
      const spd = 4.0 + Math.random() * 4.6;
      this.spawnStreak(
        x + Math.cos(a) * 0.42,
        y + (Math.random() - 0.5) * 0.45,
        z + Math.sin(a) * 0.42,
        Math.cos(a) * spd,
        (Math.random() - 0.15) * 3.8,
        Math.sin(a) * spd + 1.2,
        0.34,
        1.15 + Math.random() * 0.3,
        6.5,
        i % 3 === 0 ? 0xffe478 : 0x5af4ff
      );
    }
    this.emitFloorPuff(x, y, z, 6, 'cyan');
  }

  emitMilestoneBurst(x: number, y: number, z: number): void {
    for (let i = 0; i < 14; i++) {
      const a = (Math.PI * 2 * i) / 14 + Math.random() * 0.2;
      const spd = 3.8 + Math.random() * 4.2;
      this.spawnStreak(
        x + Math.cos(a) * 0.35,
        y + 0.3 + Math.random() * 0.4,
        z + Math.sin(a) * 0.35,
        Math.cos(a) * spd,
        2.6 + Math.random() * 3.4,
        Math.sin(a) * spd + 1.4,
        0.38,
        1.22 + Math.random() * 0.25,
        8.5,
        i % 3 === 0 ? 0x5af4ff : 0xffe055
      );
    }
  }

  emitTrickBurst(x: number, y: number, z: number, kind: 'slide_under' | 'vault_over' | 'wall_chain' | 'spring_vault'): void {
    const colA = kind === 'slide_under' ? 0x68f2ff : kind === 'vault_over' ? 0xffdf68 : 0x8dff9a;
    const colB = 0xffffff;
    for (let i = 0; i < 8; i++) {
      const a = (Math.PI * 2 * i) / 8 + Math.random() * 0.3;
      const spd = 2.6 + Math.random() * 3.2;
      this.spawnStreak(
        x + Math.cos(a) * 0.28,
        y + 0.55 + Math.sin(a) * 0.25,
        z,
        Math.cos(a) * spd,
        1.4 + Math.random() * 2.4,
        Math.sin(a) * spd + 2.0,
        0.24,
        0.92,
        8.0,
        i % 2 === 0 ? colA : colB
      );
    }
  }

  emitFastFallSlam(x: number, y: number, z: number): void {
    for (let i = 0; i < 10; i++) {
      const a = (Math.PI * 2 * i) / 10;
      const spd = 3.2 + Math.random() * 2.6;
      this.spawnPuff(
        x + Math.cos(a) * 0.32,
        y + 0.08,
        z + Math.sin(a) * 0.32,
        Math.cos(a) * spd,
        0.45 + Math.random() * 0.7,
        Math.sin(a) * spd + 1.4,
        0.34,
        0.26,
        0.96,
        0.54,
        1.6,
        0xf2ecfa
      );
    }
    this.emitFloorPuff(x, y, z, 6, 'spark');
  }

  emitImpactSparks(x: number, y: number, z: number, kind: 'beam' | 'beartrap'): void {
    const colA = kind === 'beam' ? 0xffe668 : 0xd8f2ff;
    const colB = kind === 'beam' ? 0xff9b2e : 0xff5a5a;
    for (let i = 0; i < 10; i++) {
      const a = (Math.PI * 2 * i) / 10 + Math.random() * 0.3;
      const spd = 2.8 + Math.random() * 4.0;
      this.spawnStreak(
        x + Math.cos(a) * 0.22,
        y,
        z + Math.sin(a) * 0.18,
        Math.cos(a) * spd,
        (kind === 'beam' ? 1.4 : 2.6) + Math.random() * 3.0,
        Math.sin(a) * spd + 1.6,
        0.30,
        1.05,
        12.5,
        i % 2 === 0 ? colA : colB
      );
    }
  }

  emitShockwaveBlast(x: number, y: number, z: number): void {
    for (let i = 0; i < 20; i++) {
      const a = (Math.PI * 2 * i) / 20;
      const spd = 8.0 + Math.random() * 6.0;
      this.spawnStreak(
        x,
        y + 0.6,
        z,
        Math.cos(a) * spd,
        1.2 + Math.random() * 3.2,
        Math.sin(a) * spd - 4.0,
        0.42,
        1.45,
        4.0,
        i % 2 === 0 ? 0xffc636 : 0xff5e29
      );
    }
    this.emitFloorPuff(x, y, z, 10, 'spark');
  }

  emitReviveBurst(x: number, y: number, z: number): void {
    for (let i = 0; i < 18; i++) {
      const a = (Math.PI * 2 * i) / 18;
      const spd = 4.2 + Math.random() * 3.5;
      this.spawnStreak(
        x + Math.cos(a) * 0.3,
        y + 0.4,
        z + Math.sin(a) * 0.3,
        Math.cos(a) * spd,
        4.0 + Math.random() * 4.5,
        Math.sin(a) * spd,
        0.52,
        1.35,
        7.5,
        i % 2 === 0 ? 0xff70b8 : 0xffe46b
      );
    }
    this.emitFloorPuff(x, y, z, 10, 'cyan');
  }

  update(dt: number): void {
    for (const s of this.streaks) {
      if (s.life <= 0) continue;
      s.life -= dt;
      if (s.life <= 0) {
        s.mesh.visible = false;
        continue;
      }
      s.vy -= s.gravity * dt;
      s.mesh.position.x += s.vx * dt;
      s.mesh.position.y += s.vy * dt;
      s.mesh.position.z += s.vz * dt;
      const ratio = s.life / s.maxLife;
      const spdScale = Math.min(1.85, 0.55 + Math.hypot(s.vx, s.vy, s.vz) * 0.11);
      s.mesh.scale.set(
        s.baseScale * (0.35 + 0.65 * ratio),
        s.baseScale * (0.35 + 0.65 * ratio),
        s.baseScale * spdScale * (0.3 + 0.7 * ratio)
      );
      s.mat.opacity = ratio * 0.95;
      this.orientStreak(s);
    }

    for (const p of this.puffs) {
      if (p.life <= 0) continue;
      p.life -= dt;
      if (p.life <= 0) {
        p.sprite.visible = false;
        continue;
      }
      p.vy -= p.gravity * dt;
      p.sprite.position.x += p.vx * dt;
      p.sprite.position.y += p.vy * dt;
      p.sprite.position.z += p.vz * dt;
      const t = 1.0 - p.life / p.maxLife;
      const sc = p.startScale + (p.endScale - p.startScale) * t;
      p.sprite.scale.set(sc, sc, 1);
      // Smooth ease-in-out alpha fade (zero hard pop!)
      const fade = (1.0 - t) * (1.0 - t);
      p.mat.opacity = p.baseOpacity * fade;
    }
  }

  dispose(): void {
    this.clear();
    this.streakGeo.dispose();
    this.puffTex.dispose();
    for (const s of this.streaks) {
      s.mat.dispose();
    }
    for (const p of this.puffs) {
      p.mat.dispose();
    }
  }
}
