import * as THREE from 'three';
import type { GraphicsQuality, WorldId } from '../core/types';
import type { SceneryId } from '../world/sceneryCatalog';

interface AirMotion {
  color: number;
  wind: number;
  lift: number;
  size: number;
}

const SCENERY_AIR: Record<Exclude<SceneryId, 'original'>, AirMotion> = {
  graveyard:          { color: 0x8fffd4, wind: 0.08, lift: 0.45, size: 0.22 },
  'rose-garden':      { color: 0xff98bd, wind: 1.15, lift: -1.4, size: 0.26 },
  'frozen-mine':      { color: 0xddfaff, wind: 0.45, lift: -1.2, size: 0.18 },
  'mushroom-grotto':  { color: 0x7dffe6, wind: 0.16, lift: 1.35, size: 0.24 },
  'sunset-harbor':    { color: 0xffca83, wind: 2.15, lift: 0.2, size: 0.14 },
  'aurora-peaks':     { color: 0xe2f2ff, wind: 1.85, lift: -1.9, size: 0.20 },
  'sand-ruins':       { color: 0xffdb99, wind: 3.15, lift: 0.1, size: 0.14 },
  'astral-temple':    { color: 0xdac0ff, wind: 0.15, lift: 0.78, size: 0.26 },
};

function makeParticleGlowTexture(): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const size = 32;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  const c = size * 0.5;
  const grad = ctx.createRadialGradient(c, c, 0, c, c, c);
  grad.addColorStop(0.0, 'rgba(255, 255, 255, 1.0)');
  grad.addColorStop(0.32, 'rgba(255, 255, 255, 0.78)');
  grad.addColorStop(0.72, 'rgba(255, 255, 255, 0.18)');
  grad.addColorStop(1.0, 'rgba(255, 255, 255, 0.0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makeAtmosphericWispTexture(): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const size = 64;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  // Multi-lobe soft atmospheric mist/heat-haze cloudlet (zero hard circular edge!)
  const lobes: [number, number, number, number][] = [
    [32, 32, 26, 0.42],
    [22, 35, 18, 0.24],
    [42, 30, 18, 0.24],
    [32, 24, 17, 0.20],
  ];
  for (const [x, y, r, a] of lobes) {
    const grad = ctx.createRadialGradient(x, y, 0, x, y, r);
    grad.addColorStop(0.0, `rgba(255, 255, 255, ${a})`);
    grad.addColorStop(0.55, `rgba(255, 255, 255, ${a * 0.35})`);
    grad.addColorStop(1.0, 'rgba(255, 255, 255, 0.0)');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * World-specific zero-GC dual-layer GPU Points atmospheric particles:
 *  - Grizzly Manor: faint suspended dust and thin moonlit mist
 *  - Danger Caves: rising volcanic ember sparks, cinders & glowing heat haze wisps
 *  - High Stakes: fine windborne dust and drifting cool cloud-sea vapor
 */
export class AmbientWorldFx {
  public readonly points: THREE.Points;
  private readonly mat: THREE.PointsMaterial;
  private readonly spriteTex: THREE.CanvasTexture | null;

  private readonly hazePoints: THREE.Points;
  private readonly hazeMat: THREE.PointsMaterial;
  private readonly hazeTex: THREE.CanvasTexture | null;

  private readonly maxCount = 176;
  private activeCount = 176;
  private readonly positions: Float32Array;
  private readonly colors: Float32Array;
  private readonly driftX: Float32Array;
  private readonly driftY: Float32Array;
  private readonly driftZ: Float32Array;
  private readonly phase: Float32Array;

  private readonly maxHazeCount = 44;
  private activeHazeCount = 44;
  private readonly hazePositions: Float32Array;
  private readonly hazeColors: Float32Array;
  private readonly hazeDriftX: Float32Array;
  private readonly hazeDriftY: Float32Array;
  private readonly hazeDriftZ: Float32Array;

  private world: WorldId = 'manor';
  private air?: AirMotion;
  private elapsed = 0;

  constructor() {
    this.positions = new Float32Array(this.maxCount * 3);
    this.colors = new Float32Array(this.maxCount * 3);
    this.driftX = new Float32Array(this.maxCount);
    this.driftY = new Float32Array(this.maxCount);
    this.driftZ = new Float32Array(this.maxCount);
    this.phase = new Float32Array(this.maxCount);

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(this.positions, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(this.colors, 3));
    this.spriteTex = makeParticleGlowTexture();
    this.mat = new THREE.PointsMaterial({
      color: 0xffffff,
      map: this.spriteTex ?? undefined,
      vertexColors: true,
      size: 0.14,
      transparent: true,
      opacity: 0.34,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.points = new THREE.Points(geo, this.mat);
    this.points.frustumCulled = false;

    this.hazePositions = new Float32Array(this.maxHazeCount * 3);
    this.hazeColors = new Float32Array(this.maxHazeCount * 3);
    this.hazeDriftX = new Float32Array(this.maxHazeCount);
    this.hazeDriftY = new Float32Array(this.maxHazeCount);
    this.hazeDriftZ = new Float32Array(this.maxHazeCount);

    const hazeGeo = new THREE.BufferGeometry();
    hazeGeo.setAttribute('position', new THREE.BufferAttribute(this.hazePositions, 3));
    hazeGeo.setAttribute('color', new THREE.BufferAttribute(this.hazeColors, 3));
    this.hazeTex = makeAtmosphericWispTexture();
    this.hazeMat = new THREE.PointsMaterial({
      color: 0xffffff,
      map: this.hazeTex ?? undefined,
      vertexColors: true,
      size: 3.4,
      transparent: true,
      opacity: 0.07,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.hazePoints = new THREE.Points(hazeGeo, this.hazeMat);
    this.hazePoints.frustumCulled = false;
    this.points.add(this.hazePoints);

    this.seedAll(0);
  }

  setQuality(quality: GraphicsQuality): void {
    this.activeCount = quality === 'medium' ? 76 : this.maxCount;
    this.activeHazeCount = quality === 'medium' ? 18 : this.maxHazeCount;
    this.points.geometry.setDrawRange(0, this.activeCount);
    this.hazePoints.geometry.setDrawRange(0, this.activeHazeCount);
  }

  configureWorld(world: WorldId, centerZ = 0, scenery: SceneryId = 'original'): void {
    this.air = scenery === 'original' ? undefined : SCENERY_AIR[scenery];
    // Use neutral dust as the base for coloured particles, including in the two cold caves.
    this.world = this.air ? 'stakes' : world;
    this.mat.color.setHex(this.air?.color ?? 0xffffff);
    this.hazeMat.color.copy(this.mat.color);
    if (this.air) {
      this.mat.size = this.air.size;
      this.mat.opacity = 0.64;
      this.hazeMat.size = 4.6;
      this.hazeMat.opacity = scenery === 'graveyard' ? 0.16 : 0.085;
    } else if (world === 'caves') {
      this.mat.size = 0.18;
      this.mat.opacity = 0.44;
      this.hazeMat.size = 3.8;
      this.hazeMat.opacity = 0.095;
    } else if (world === 'stakes') {
      this.mat.size = 0.155;
      this.mat.opacity = 0.39;
      this.hazeMat.size = 4.0;
      this.hazeMat.opacity = 0.075;
    } else if (world === 'trials') {
      this.mat.size = 0.17;
      this.mat.opacity = 0.42;
      this.hazeMat.size = 3.8;
      this.hazeMat.opacity = 0.085;
    } else {
      this.mat.size = 0.14;
      this.mat.opacity = 0.34;
      this.hazeMat.size = 3.3;
      this.hazeMat.opacity = 0.07;
    }
    this.seedAll(centerZ);
  }

  private writeParticleColor(i: number): void {
    const ix = i * 3;
    const band = i % 5;
    if (this.world === 'caves') {
      if (band === 0) {
        // White-gold superheated ember spark
        this.colors[ix] = 1.0;
        this.colors[ix + 1] = 0.90;
        this.colors[ix + 2] = 0.45;
      } else if (band <= 2) {
        // Bright molten orange spark
        this.colors[ix] = 1.0;
        this.colors[ix + 1] = 0.48;
        this.colors[ix + 2] = 0.12;
      } else {
        // Deep volcanic crimson cinder
        this.colors[ix] = 0.96;
        this.colors[ix + 1] = 0.24;
        this.colors[ix + 2] = 0.08;
      }
    } else if (this.world === 'stakes') {
      if (band === 0) {
        // Quiet neutral dust; no brilliant white snow crystals.
        this.colors[ix] = 0.64;
        this.colors[ix + 1] = 0.68;
        this.colors[ix + 2] = 0.71;
      } else if (band <= 3) {
        this.colors[ix] = 0.55;
        this.colors[ix + 1] = 0.61;
        this.colors[ix + 2] = 0.64;
      } else {
        this.colors[ix] = 0.59;
        this.colors[ix + 1] = 0.64;
        this.colors[ix + 2] = 0.67;
      }
    } else if (this.world === 'trials') {
      if (band === 0) {
        this.colors[ix] = 0.68;
        this.colors[ix + 1] = 0.70;
        this.colors[ix + 2] = 0.61;
      } else if (band <= 3) {
        this.colors[ix] = 0.52;
        this.colors[ix + 1] = 0.59;
        this.colors[ix + 2] = 0.50;
      } else {
        this.colors[ix] = 0.55;
        this.colors[ix + 1] = 0.61;
        this.colors[ix + 2] = 0.57;
      }
    } else {
      if (band === 0) {
        // Dust catching a little torchlight rather than a self-lit firefly.
        this.colors[ix] = 0.75;
        this.colors[ix + 1] = 0.69;
        this.colors[ix + 2] = 0.58;
      } else if (band <= 3) {
        this.colors[ix] = 0.61;
        this.colors[ix + 1] = 0.65;
        this.colors[ix + 2] = 0.68;
      } else {
        this.colors[ix] = 0.56;
        this.colors[ix + 1] = 0.60;
        this.colors[ix + 2] = 0.62;
      }
    }
  }

  private writeHazeColor(i: number): void {
    const ix = i * 3;
    const warm = (i & 1) === 0;
    if (this.world === 'caves') {
      this.hazeColors[ix] = warm ? 1.0 : 0.82;
      this.hazeColors[ix + 1] = warm ? 0.36 : 0.18;
      this.hazeColors[ix + 2] = warm ? 0.10 : 0.08;
    } else if (this.world === 'stakes') {
      this.hazeColors[ix] = warm ? 0.55 : 0.58;
      this.hazeColors[ix + 1] = warm ? 0.61 : 0.64;
      this.hazeColors[ix + 2] = warm ? 0.65 : 0.67;
    } else if (this.world === 'trials') {
      this.hazeColors[ix] = warm ? 0.54 : 0.56;
      this.hazeColors[ix + 1] = warm ? 0.61 : 0.60;
      this.hazeColors[ix + 2] = warm ? 0.52 : 0.55;
    } else {
      this.hazeColors[ix] = warm ? 0.62 : 0.54;
      this.hazeColors[ix + 1] = warm ? 0.60 : 0.59;
      this.hazeColors[ix + 2] = warm ? 0.54 : 0.62;
    }
  }

  private seedParticle(i: number, minZ: number, maxZ: number): void {
    this.positions[i * 3] = (Math.random() - 0.5) * 34.0;
    this.positions[i * 3 + 1] =
      this.world === 'caves'
        ? -4.8 + Math.random() * 14.5
        : this.world === 'stakes'
        ? 1.5 + Math.random() * 14.5
        : 0.4 + Math.random() * 12.5;
    this.positions[i * 3 + 2] = minZ + Math.random() * (maxZ - minZ);
    this.phase[i] = Math.random() * Math.PI * 2;

    if (this.air) {
      this.driftX[i] = this.air.wind + (Math.random() - 0.5) * 0.85;
      this.driftY[i] = this.air.lift * (0.65 + Math.random() * 0.7);
      this.driftZ[i] = Math.random() * 1.5;
    } else if (this.world === 'caves') {
      this.driftX[i] = (Math.random() - 0.5) * 1.6;
      this.driftY[i] = 2.6 + Math.random() * 4.2;
      this.driftZ[i] = (Math.random() - 0.5) * 1.4;
    } else if (this.world === 'stakes') {
      this.driftX[i] = (Math.random() - 0.5) * 1.0;
      this.driftY[i] = -0.12 + Math.random() * 0.26; // Suspended windborne dust, not falling snow.
      this.driftZ[i] = 1.5 + Math.random() * 3.5;
    } else {
      this.driftX[i] = (Math.random() - 0.5) * 0.75;
      this.driftY[i] = -0.22 + Math.random() * 0.55;
      this.driftZ[i] = (Math.random() - 0.5) * 0.95;
    }
  }

  private seedHaze(i: number, minZ: number, maxZ: number): void {
    // Keep thick mist wisps slightly flanking the central lane so track visibility stays crisp!
    const side = (i & 1) === 0 ? -1 : 1;
    this.hazePositions[i * 3] = side * (3.5 + Math.random() * 14.5);
    this.hazePositions[i * 3 + 1] =
      this.world === 'caves' ? -4.2 + Math.random() * 9.5 : -2.2 + Math.random() * 7.8;
    this.hazePositions[i * 3 + 2] = minZ + Math.random() * (maxZ - minZ);

    if (this.world === 'caves') {
      this.hazeDriftX[i] = (Math.random() - 0.5) * 0.9;
      this.hazeDriftY[i] = 1.2 + Math.random() * 1.6;
      this.hazeDriftZ[i] = (Math.random() - 0.5) * 0.8;
    } else if (this.world === 'stakes') {
      this.hazeDriftX[i] = (Math.random() - 0.5) * 1.8;
      this.hazeDriftY[i] = (Math.random() - 0.5) * 0.35;
      this.hazeDriftZ[i] = 2.8 + Math.random() * 4.5;
    } else {
      this.hazeDriftX[i] = (Math.random() - 0.5) * 0.65;
      this.hazeDriftY[i] = (Math.random() - 0.5) * 0.25;
      this.hazeDriftZ[i] = (Math.random() - 0.5) * 0.65;
    }
  }

  private seedAll(centerZ: number): void {
    for (let i = 0; i < this.maxCount; i++) {
      this.seedParticle(i, centerZ - 48, centerZ + 8);
      this.writeParticleColor(i);
    }
    this.points.geometry.attributes.position.needsUpdate = true;
    this.points.geometry.attributes.color.needsUpdate = true;

    for (let i = 0; i < this.maxHazeCount; i++) {
      this.seedHaze(i, centerZ - 54, centerZ + 6);
      this.writeHazeColor(i);
    }
    this.hazePoints.geometry.attributes.position.needsUpdate = true;
    this.hazePoints.geometry.attributes.color.needsUpdate = true;
  }

  update(dt: number, playerZ: number): void {
    if (!this.points.visible) return;
    this.elapsed += dt;
    const minZ = playerZ - 48;
    const maxZ = playerZ + 8;
    const swirlAmp = this.world === 'caves' ? 1.45 : this.world === 'stakes' ? 0.36 : 0.28;
    const swirlFreq = this.world === 'caves' ? 3.8 : 1.75;

    for (let i = 0; i < this.activeCount; i++) {
      const ix = i * 3;
      const p = this.phase[i] + this.elapsed * swirlFreq;
      this.positions[ix] += (this.driftX[i] + Math.sin(p) * swirlAmp) * dt;
      this.positions[ix + 1] += (this.driftY[i] + Math.cos(p * 0.7) * swirlAmp * 0.32) * dt;
      this.positions[ix + 2] += this.driftZ[i] * dt;

      if (
        this.positions[ix + 2] > maxZ ||
        this.positions[ix + 2] < minZ - 10 ||
        this.positions[ix + 1] > 16.5 ||
        this.positions[ix + 1] < -6.2 ||
        Math.abs(this.positions[ix]) > 22
      ) {
        this.seedParticle(i, playerZ - 48, playerZ - 14);
      }
    }
    this.points.geometry.attributes.position.needsUpdate = true;

    const hazeMinZ = playerZ - 54;
    const hazeMaxZ = playerZ + 6;
    for (let i = 0; i < this.activeHazeCount; i++) {
      const ix = i * 3;
      this.hazePositions[ix] += this.hazeDriftX[i] * dt;
      this.hazePositions[ix + 1] += this.hazeDriftY[i] * dt;
      this.hazePositions[ix + 2] += this.hazeDriftZ[i] * dt;

      if (
        this.hazePositions[ix + 2] > hazeMaxZ ||
        this.hazePositions[ix + 2] < hazeMinZ - 12 ||
        this.hazePositions[ix + 1] > 11 ||
        this.hazePositions[ix + 1] < -6.5 ||
        Math.abs(this.hazePositions[ix]) > 24
      ) {
        this.seedHaze(i, playerZ - 54, playerZ - 18);
      }
    }
    this.hazePoints.geometry.attributes.position.needsUpdate = true;
  }

  dispose(): void {
    this.points.geometry.dispose();
    this.mat.dispose();
    this.spriteTex?.dispose();
    this.hazePoints.geometry.dispose();
    this.hazeMat.dispose();
    this.hazeTex?.dispose();
  }
}
