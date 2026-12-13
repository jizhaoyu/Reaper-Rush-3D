import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

// Dimensions are in millimetres in each GLB bone's bind space. Batch the
// coloured pieces per joint so hinges, trim and stitching need no extra draws.
const leather = 0x34233a;
const brass = 0xffb43a;
const red = 0xe62531;
const ivory = 0xffe8a4;

function paint(geometry: THREE.BufferGeometry, hex: number): THREE.BufferGeometry {
  const color = new THREE.Color(hex);
  const count = geometry.getAttribute('position').count;
  const colors = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) color.toArray(colors, i * 3);
  geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  return geometry;
}

function accessory(name: string, pieces: THREE.BufferGeometry[], gloss = false) {
  const geometry = mergeGeometries(pieces).scale(0.001, 0.001, 0.001);
  const material = new THREE.MeshStandardMaterial({
    vertexColors: true, roughness: gloss ? 0.32 : 0.74, metalness: gloss ? 0.28 : 0.02,
  });
  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = name;
  return mesh;
}

function goggles() {
  const pieces = [
    paint(new THREE.TorusGeometry(203, 14, 8, 40).rotateX(Math.PI / 2)
      .scale(1, 1.8, 1.06).rotateX(-0.13).translate(0, 244, -53), leather),
    paint(new THREE.BoxGeometry(77, 20, 22).translate(0, 279, 170), brass),
    paint(new THREE.BoxGeometry(88, 52, 16).translate(0, 216, -277), brass),
    paint(new THREE.BoxGeometry(58, 30, 18).translate(0, 216, -280), leather),
  ];
  for (const side of [-1, 1]) {
    const lens = [
      paint(new THREE.CylinderGeometry(76, 80, 48, 24).rotateX(Math.PI / 2), leather),
      paint(new THREE.TorusGeometry(65, 10, 8, 24).translate(0, 0, 25), brass),
      paint(new THREE.SphereGeometry(57, 20, 12).scale(1, 1, 0.33).translate(0, 0, 24), 0x086481),
      paint(new THREE.TorusGeometry(41, 4, 5, 12, 1.32).rotateZ(1.35).translate(0, 0, 37), 0x87f5ff),
      paint(new THREE.SphereGeometry(8, 8, 6).translate(27, -19, 40), 0xb1fdff),
      paint(new THREE.BoxGeometry(24, 43, 48).translate(side * 76, 0, -8), brass),
    ];
    for (const part of lens) {
      pieces.push(part.rotateX(-0.17).rotateY(side * 0.42).translate(side * 86, 278, 149));
    }
  }
  return accessory('Skin_Classic_Goggles', pieces, true);
}

function collar() {
  // Folded fabric flares out over the shoulders and drops into a V at
  // the front. The last two rings roll back under the hem to hide its edge.
  const folds = [
    // radius, height, front drop, colour
    [69, 50, 5, 0x82172e], [93, 76, 30, 0xeb333a],
    [117, 70, 35, 0xff4a40], [134, 46, 39, red],
    [122, 34, 37, 0x93112a], [142, 27, 49, 0xdf182b],
    [148, 13, 61, red], [147, 10, 66, ivory],
    [147, 5, 70, ivory], [145, 3, 72, 0x96142c],
    [137, -4, 75, 0xb5152a], [99, -7, 63, 0x750e29],
  ].reverse();
  const wrap = new THREE.LatheGeometry(folds.map(([r, y]) => new THREE.Vector2(r, y)), 40);
  const positions = wrap.getAttribute('position');
  paint(wrap, red);
  const colors = wrap.getAttribute('color');
  for (let i = 0; i < positions.count; i++) {
    const [r, y, drop, hex] = folds[i % folds.length];
    const x = positions.getX(i);
    const z = positions.getZ(i);
    const front = Math.max(0, z / r);
    const fold = Math.sin(x * 0.028 + y * 0.046);
    positions.setXYZ(i, x, y - drop * 0.64 * front ** 4 + fold * 8, z - 18 + front * 10);
    const color = new THREE.Color(hex);
    colors.setXYZ(i, color.r, color.g, color.b);
  }
  wrap.computeVertexNormals();
  // LatheGeometry duplicates the seam at the front. The two copies need
  // identical normals after deforming the cloth or the chest has a dark split.
  const normals = wrap.getAttribute('normal');
  const first = new THREE.Vector3();
  const last = new THREE.Vector3();
  for (let i = 0; i < folds.length; i++) {
    const j = normals.count - folds.length + i;
    first.fromBufferAttribute(normals, i).add(last.fromBufferAttribute(normals, j)).normalize();
    normals.setXYZ(i, first.x, first.y, first.z);
    normals.setXYZ(j, first.x, first.y, first.z);
  }
  const pieces = [
    wrap,
    paint(new THREE.SphereGeometry(49, 12, 8).scale(1.2, 0.87, 0.76).rotateZ(-0.4).translate(-62, 27, -143), red),
    paint(new THREE.TorusGeometry(37, 16, 8, 14).rotateY(1.52).rotateZ(-0.42).translate(-62, 27, -143), 0xbf152c),
  ];
  return accessory('Skin_Classic_Collar', pieces);
}

function wristband() {
  const parts = [
    paint(new THREE.CylinderGeometry(55, 54, 65, 16), leather),
    paint(new THREE.CylinderGeometry(56, 56, 36, 16), red),
    paint(new THREE.CylinderGeometry(57, 57, 9, 16).translate(0, 17, 0), ivory),
    paint(new THREE.TorusGeometry(51, 5, 6, 16).rotateX(Math.PI / 2).translate(0, -31, 0), leather),
    paint(new THREE.TorusGeometry(51, 5, 6, 16).rotateX(Math.PI / 2).translate(0, 31, 0), leather),
  ];
  return accessory('Skin_Classic_Wristband', parts);
}

// Both tails use the same dynamic buffer. A crease down the middle catches
// the light and the two contrasting cross-stripes stay woven into the cloth.
function scarfTails() {
  const pieces: THREE.BufferGeometry[] = [];
  for (const side of [-1, 1]) {
    const cloth = new THREE.PlaneGeometry(1, 1, 2, 20);
    const position = cloth.getAttribute('position');
    paint(cloth, red);
    const colors = cloth.getAttribute('color');
    for (let i = 0; i < position.count; i++) {
      const row = Math.floor(i / 3);
      const t = row / 20;
      const edge = (i % 3) - 1;
      const color = new THREE.Color(row === 16 || row === 18 ? ivory : side < 0 ? red : 0xb3102b);
      colors.setXYZ(i, color.r, color.g, color.b);
      const slit = row === 20 && edge === 0 ? 38 : 0;
      position.setXYZ(i, side * 104 * t + edge * (33 + 15 * t),
        -(side < 0 ? 470 : 325) * t + slit, -t * 115 + Math.abs(edge) * 14 + edge * Math.sin(t * 5) * 18);
    }
    cloth.computeVertexNormals();
    pieces.push(cloth);
  }
  const mesh = accessory('Skin_Classic_Scarf', pieces);
  mesh.material.side = THREE.DoubleSide;
  mesh.position.set(-0.062, 0.027, -0.143);
  (mesh.geometry.getAttribute('position') as THREE.BufferAttribute).setUsage(THREE.DynamicDrawUsage);
  mesh.geometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 0.65);
  return mesh;
}

export function equipRunner(scene: THREE.Object3D) {
  const head = scene.getObjectByName('Head');
  const chest = scene.getObjectByName('UpperChest');
  const left = scene.getObjectByName('forearmL');
  const right = scene.getObjectByName('forearmR');
  if (!head || !chest || !left || !right) return;

  const glasses = goggles();
  const cowl = collar();
  const tails = scarfTails();
  const cuff = wristband();
  const otherCuff = cuff.clone();
  cuff.position.set(-0.007, 0.112, -0.001);
  otherCuff.position.set(0.007, 0.112, -0.001);
  cuff.scale.z = otherCuff.scale.z = 0.85;
  head.add(glasses);
  chest.add(cowl, tails);
  left.add(cuff);
  right.add(otherCuff);

  const position = tails.geometry.getAttribute('position');
  const rest = position.clone();
  let phase = 0;
  return {
    update(dt: number, speed: number) {
      if (!tails.visible) return;
      const wind = THREE.MathUtils.clamp(speed / 15, 0, 1);
      // Lift the cloth from the knot rather than stretching the mesh backwards.
      tails.rotation.x = THREE.MathUtils.damp(tails.rotation.x, wind * 0.42, 9, dt);
      phase += dt * (3 + 7 * wind);
      for (let i = 0; i < position.count; i++) {
        const t = -rest.getY(i) / 0.47;
        const wave = Math.sin(phase - t * 6) * t;
        position.setX(i, rest.getX(i) + wave * (0.035 + wind * 0.045));
        position.setZ(i, rest.getZ(i) + wave * 0.04);
      }
      position.needsUpdate = true;
      tails.geometry.computeVertexNormals();
    },
    dispose() {
      for (const part of [glasses, cowl, tails, cuff]) {
        part.geometry.dispose();
        part.material.dispose();
      }
    },
  };
}

export function equipReaper(scene: THREE.Object3D) {
  // The hood and the shoulder mantle are rigidly weighted to Head in the GLB.
  const head = scene.getObjectByName('Head');
  if (!head) return;
  const parts = [
    paint(new THREE.TorusGeometry(51, 9, 7, 8).translate(0, 101, 80), brass),
    paint(new THREE.SphereGeometry(45, 8, 5).scale(1, 1.1, 0.6).translate(0, 101, 84), 0x12dcba),
  ];
  for (const side of [-1, 1]) {
    parts.push(paint(new THREE.SphereGeometry(23, 10, 6).translate(side * 213, 122, 23), brass));
    for (let link = 0; link < 12; link++) {
      const t = link / 11;
      parts.push(paint(new THREE.TorusGeometry(14, 4, 5, 10)
        .rotateY(link % 2 ? 0.9 : -0.35)
        .translate(side * (58 + t * 155), 100 + 22 * t - 64 * Math.sin(Math.PI * t), 84 - t * t * 58), brass));
    }
  }
  const clasp = accessory('Grimmy_MantleClasp', parts, true);
  head.add(clasp);
  return clasp;
}
