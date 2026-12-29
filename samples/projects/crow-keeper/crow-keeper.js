import * as THREE from './lib/three.module.js';

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(70, window.innerWidth / window.innerHeight, 0.05, 220);
const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.setSize(window.innerWidth, window.innerHeight);
document.body.appendChild(renderer.domElement);

const PUMPKINS = 8;
const NEEDED = 4;
const MAGAZINE = 6;
const WAVES = [
  { crows: 6, every: 2.6, speed: 5.5, arc: 1.2 },
  { crows: 9, every: 2.0, speed: 6.5, arc: 1.8 },
  { crows: 12, every: 1.6, speed: 7.2, arc: 2.4 },
];

/* ------------------------------ the farm ------------------------------ */

const mat = (color, extra) => new THREE.MeshLambertMaterial({ color, flatShading: true, ...extra });
const add = (parent, geometry, material, x = 0, y = 0, z = 0) => {
  const mesh = new THREE.Mesh(geometry, material);
  mesh.position.set(x, y, z);
  parent.add(mesh);
  return mesh;
};

scene.fog = new THREE.Fog(0xf3c388, 35, 130);
scene.add(new THREE.HemisphereLight(0xffe3b8, 0x8a5a34, 2));
const sun = new THREE.DirectionalLight(0xffd9a0, 2.4);
sun.position.set(-30, 28, -45);
scene.add(sun);

function buildSky() {
  const dome = new THREE.SphereGeometry(180, 24, 16);
  const position = dome.attributes.position;
  const colors = new Float32Array(position.count * 3);
  const stops = [new THREE.Color(0xf6c78a), new THREE.Color(0xf0a76c), new THREE.Color(0x7fb2b5)];
  const color = new THREE.Color();
  for (let i = 0; i < position.count; i++) {
    const h = Math.max(0, position.getY(i) / 180);
    if (h < 0.25) color.lerpColors(stops[0], stops[1], h / 0.25);
    else color.lerpColors(stops[1], stops[2], Math.min(1, (h - 0.25) / 0.45));
    color.toArray(colors, i * 3);
  }
  dome.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  scene.add(new THREE.Mesh(dome, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide, fog: false, depthWrite: false })));
  const disc = add(scene, new THREE.CircleGeometry(9, 32), new THREE.MeshBasicMaterial({ color: 0xfff1c9, fog: false }), -75, 40, -125);
  disc.lookAt(0, 0, 0);
  const cloud = new THREE.MeshBasicMaterial({ color: 0xffe9cf, fog: false });
  for (let i = 0; i < 14; i++) {
    const a = i * 2.4;
    const puff = add(scene, new THREE.IcosahedronGeometry(6, 1), cloud, Math.cos(a) * 140, 42 + (i % 5) * 9, Math.sin(a) * 140);
    puff.scale.set(2.6 + (i % 3), 0.5, 1.4);
    puff.rotation.y = Math.PI / 2 - a;
  }
}

function buildGround() {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 512;
  const c = canvas.getContext('2d');
  c.fillStyle = '#b98a4a';
  c.fillRect(0, 0, 512, 512);
  for (let i = 0; i < 1400; i++) {
    c.fillStyle = ['#a87a3e', '#c89b58', '#9c8a42', '#d3a862'][i % 4];
    c.fillRect(Math.random() * 512, Math.random() * 512, 2 + Math.random() * 5, 2);
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.repeat.set(14, 14);
  const field = add(scene, new THREE.CircleGeometry(120, 48), new THREE.MeshLambertMaterial({ map: texture }));
  field.rotation.x = -Math.PI / 2;
  const soil = add(scene, new THREE.CircleGeometry(5.6, 28), mat(0x6d4329), 0, 0.015, 0);
  soil.rotation.x = -Math.PI / 2;
  for (let i = -4; i <= 4; i++) {
    const row = add(scene, new THREE.CylinderGeometry(0.28, 0.28, 2 * Math.sqrt(30 - i * i * 1.4), 6), mat(0x7e5032), i * 1.15, -0.09, 0);
    row.rotation.x = Math.PI / 2;
  }
}

function buildCorn() {
  // One stalk is a stem with four bent leaves and a cob, drawn 520 times.
  const points = [];
  const tri = (...p) => points.push(...p);
  for (let i = 0; i < 4; i++) {
    const a = i * Math.PI / 2 + 0.4;
    const x = Math.cos(a), z = Math.sin(a), y = 0.5 + i * 0.35;
    tri(0, y, 0, x * 0.5 - z * 0.07, y + 0.5, z * 0.5 + x * 0.07, x * 0.5 + z * 0.07, y + 0.5, z * 0.5 - x * 0.07);
    tri(x * 0.5 - z * 0.07, y + 0.5, z * 0.5 + x * 0.07, x * 0.95, y + 0.2, z * 0.95, x * 0.5 + z * 0.07, y + 0.5, z * 0.5 - x * 0.07);
    tri(-z * 0.04, 0, x * 0.04, z * 0.04, 0, -x * 0.04, 0, 2.5, 0);
  }
  const stalk = new THREE.BufferGeometry();
  stalk.setAttribute('position', new THREE.Float32BufferAttribute(points, 3));
  stalk.computeVertexNormals();
  const count = 520;
  const corn = new THREE.InstancedMesh(stalk, new THREE.MeshLambertMaterial({ color: 0xffffff, side: THREE.DoubleSide }), count);
  const pose = new THREE.Object3D();
  const color = new THREE.Color();
  for (let i = 0; i < count; i++) {
    const a = i * 2.39996;
    const r = 19 + Math.sqrt(i / count) * 15;
    pose.position.set(Math.cos(a) * r, 0, Math.sin(a) * r);
    pose.rotation.y = i;
    pose.scale.setScalar(0.85 + (i * 7 % 10) / 22);
    pose.updateMatrix();
    corn.setMatrixAt(i, pose.matrix);
    corn.setColorAt(i, color.setHSL(0.11 + (i % 5) * 0.012, 0.6, 0.4 + (i % 3) * 0.05));
  }
  scene.add(corn);
}

let sails;
function buildLandmarks() {
  const red = mat(0xa9402f), cream = mat(0xf3e2c2), slate = mat(0x4d4a52), wood = mat(0x8a5c38), straw = mat(0xe0b354);

  const barn = new THREE.Group();
  barn.position.set(14, 0, -42);
  barn.rotation.y = -0.35;
  add(barn, new THREE.BoxGeometry(11, 7, 14), red, 0, 3.5, 0);
  add(barn, new THREE.CylinderGeometry(7.2, 7.2, 15, 3).rotateX(-Math.PI / 2).scale(1, 0.6, 1), slate, 0, 9.1, 0);
  add(barn, new THREE.BoxGeometry(4, 4.6, 0.3), cream, 0, 2.3, 7);
  add(barn, new THREE.BoxGeometry(3.4, 4, 0.4), red, 0, 2.1, 7);
  scene.add(barn);

  const mill = new THREE.Group();
  mill.position.set(-26, 0, -40);
  add(mill, new THREE.CylinderGeometry(2, 3.4, 13, 8), cream, 0, 6.5, 0);
  add(mill, new THREE.ConeGeometry(2.6, 3, 8), red, 0, 14.4, 0);
  sails = new THREE.Group();
  sails.position.set(0, 12, 2.9);
  for (let i = 0; i < 4; i++) {
    const arm = new THREE.Group();
    arm.rotation.z = i * Math.PI / 2;
    add(arm, new THREE.BoxGeometry(0.25, 7, 0.15), wood, 0, 3.5, 0);
    add(arm, new THREE.BoxGeometry(1.5, 5, 0.06), cream, 0.8, 4.2, 0);
    sails.add(arm);
  }
  mill.add(sails);
  mill.rotation.y = 0.5;
  scene.add(mill);

  const hills = mat(0xb9824a);
  for (let i = 0; i < 9; i++) {
    const a = i / 9 * Math.PI * 2;
    const hill = add(scene, new THREE.SphereGeometry(26, 10, 6), hills, Math.cos(a) * 98, -6, Math.sin(a) * 98);
    hill.scale.set(1.5, 0.55 + (i % 3) * 0.16, 1);
    hill.rotation.y = -a + Math.PI / 2;
  }

  for (const [x, z, turn] of [[-10, 5, 0.4], [-11.4, 6.2, 0.4], [11, 7, -0.6], [9, -11, 1]]) {
    const bale = add(scene, new THREE.CylinderGeometry(0.85, 0.85, 1.2, 14), straw, x, 0.85, z);
    bale.rotation.set(Math.PI / 2, 0, turn);
  }

  const posts = new THREE.InstancedMesh(new THREE.BoxGeometry(0.18, 1.3, 0.18), wood, 44);
  const rails = new THREE.InstancedMesh(new THREE.BoxGeometry(2.45, 0.13, 0.07), wood, 88);
  const pose = new THREE.Object3D();
  for (let i = 0; i < 44; i++) {
    const a = i / 44 * Math.PI * 2, b = (i + 0.5) / 44 * Math.PI * 2;
    pose.rotation.set(0, -a, 0);
    pose.position.set(Math.cos(a) * 17, 0.65, Math.sin(a) * 17);
    pose.updateMatrix();
    posts.setMatrixAt(i, pose.matrix);
    for (let k = 0; k < 2; k++) {
      pose.rotation.set(0, Math.PI / 2 - b, 0);
      pose.position.set(Math.cos(b) * 17, 0.5 + k * 0.45, Math.sin(b) * 17);
      pose.updateMatrix();
      rails.setMatrixAt(i * 2 + k, pose.matrix);
    }
  }
  scene.add(posts, rails);

  const scarecrow = new THREE.Group();
  scarecrow.position.set(0, 0, 0);
  add(scarecrow, new THREE.CylinderGeometry(0.06, 0.08, 2.6, 6), wood, 0, 1.3, 0);
  add(scarecrow, new THREE.CylinderGeometry(0.05, 0.05, 2, 6), wood, 0, 1.75, 0).rotation.z = Math.PI / 2;
  add(scarecrow, new THREE.CylinderGeometry(0.3, 0.42, 1, 8), mat(0x3f6a86), 0, 1.5, 0);
  add(scarecrow, new THREE.IcosahedronGeometry(0.28, 1), straw, 0, 2.3, 0);
  add(scarecrow, new THREE.CylinderGeometry(0.5, 0.5, 0.05, 12), wood, 0, 2.48, 0);
  add(scarecrow, new THREE.CylinderGeometry(0.2, 0.28, 0.35, 10), wood, 0, 2.65, 0);
  scene.add(scarecrow);
}

buildSky();
buildGround();
buildCorn();
buildLandmarks();

/* ------------------------------ the cast ------------------------------ */

const pumpkinShape = new THREE.SphereGeometry(0.42, 16, 10);
for (let i = 0, p = pumpkinShape.attributes.position; i < p.count; i++) {
  const ribs = 1 - 0.1 * Math.abs(Math.cos(Math.atan2(p.getZ(i), p.getX(i)) * 4));
  p.setXYZ(i, p.getX(i) * ribs, p.getY(i) * 0.78, p.getZ(i) * ribs);
}
pumpkinShape.computeVertexNormals();
const orange = new THREE.MeshLambertMaterial({ color: 0xf07b22 });
const green = mat(0x5a7a35);
const pumpkins = Array.from({ length: PUMPKINS }, (_, i) => {
  const mesh = new THREE.Group();
  add(mesh, pumpkinShape, orange);
  add(mesh, new THREE.CylinderGeometry(0.04, 0.07, 0.2, 5), green, 0, 0.38, 0).rotation.z = 0.3;
  scene.add(mesh);
  const a = i / PUMPKINS * Math.PI * 2;
  const r = i % 2 ? 2.2 : 3.9;
  return { mesh, home: new THREE.Vector3(Math.cos(a) * r, 0.33, Math.sin(a) * r), thief: null, falling: 0, stolen: false };
});

const featherBlack = mat(0x2b2733), beakGold = mat(0xf2b035), eyeWhite = new THREE.MeshBasicMaterial({ color: 0xffffff });
const wingShape = new THREE.BufferGeometry();
wingShape.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, -0.22, 1.05, 0.05, -0.05, 0, 0, 0.3, 1.05, 0.05, -0.05, 0.85, 0, 0.35, 0, 0, 0.3], 3));
wingShape.computeVertexNormals();
const wingBlack = new THREE.MeshLambertMaterial({ color: 0x3a3446, side: THREE.DoubleSide });

function makeCrow() {
  const mesh = new THREE.Group();
  add(mesh, new THREE.IcosahedronGeometry(0.3, 1), featherBlack).scale.set(0.85, 0.8, 1.5);
  add(mesh, new THREE.IcosahedronGeometry(0.2, 1), featherBlack, 0, 0.16, -0.44);
  add(mesh, new THREE.ConeGeometry(0.08, 0.34, 5), beakGold, 0, 0.12, -0.74).rotation.x = -Math.PI / 2;
  add(mesh, new THREE.ConeGeometry(0.2, 0.5, 4), featherBlack, 0, 0, 0.6).rotation.x = -Math.PI / 2;
  for (const side of [-1, 1]) add(mesh, new THREE.SphereGeometry(0.045, 8, 6), eyeWhite, side * 0.13, 0.22, -0.56);
  const wings = [-1, 1].map((side) => {
    const wing = add(mesh, wingShape, wingBlack, side * 0.16, 0.08, 0);
    wing.scale.x = side;
    return wing;
  });
  scene.add(mesh);
  return { mesh, wings, state: 'gone', target: null, health: 0, speed: 0, timer: 0, velocity: new THREE.Vector3() };
}
const crows = Array.from({ length: 12 }, makeCrow);

const corkShape = new THREE.CylinderGeometry(0.05, 0.065, 0.14, 8).rotateX(Math.PI / 2);
const corks = Array.from({ length: 8 }, () => {
  const mesh = add(scene, corkShape, mat(0xdcae76));
  mesh.visible = false;
  return { mesh, life: 0, velocity: new THREE.Vector3() };
});

const FEATHERS = 48;
const feathers = new THREE.InstancedMesh(new THREE.PlaneGeometry(0.09, 0.26), new THREE.MeshBasicMaterial({ color: 0x2b2733, side: THREE.DoubleSide }), FEATHERS);
feathers.frustumCulled = false;
scene.add(feathers);
const plumage = Array.from({ length: FEATHERS }, () => ({ life: 0, at: new THREE.Vector3(), velocity: new THREE.Vector3() }));
let nextFeather = 0;
function burst(at) {
  for (let i = 0; i < 12; i++) {
    const f = plumage[nextFeather++ % FEATHERS];
    f.life = 1.4;
    f.at.copy(at);
    f.velocity.set(Math.random() - 0.5, Math.random() * 0.7, Math.random() - 0.5).multiplyScalar(5);
  }
}

/* ------------------------------ signs --------------------------------- */

function board(width, height, pixels) {
  const canvas = document.createElement('canvas');
  canvas.width = pixels;
  canvas.height = pixels * height / width;
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 4;
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(width, height), new THREE.MeshBasicMaterial({ map, fog: false }));
  let current = null;
  const write = (lines, base, frame) => {
    const text = JSON.stringify(lines);
    if (text === current) return;
    current = text;
    const c = canvas.getContext('2d');
    c.fillStyle = base;
    c.fillRect(0, 0, canvas.width, canvas.height);
    c.strokeStyle = frame;
    c.lineWidth = 16;
    c.strokeRect(8, 8, canvas.width - 16, canvas.height - 16);
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    for (const [string, x, y, size, color] of lines) {
      c.font = `bold ${size}px "Trebuchet MS", Verdana, sans-serif`;
      c.fillStyle = color;
      c.fillText(string, x * canvas.width, y * canvas.height, canvas.width * 0.92);
    }
    map.needsUpdate = true;
  };
  return { mesh, write };
}

// The popgun hangs off the camera, with the tally chalked on a slate at its side.
const gun = new THREE.Group();
gun.position.set(0.3, -0.27, -0.52);
gun.scale.setScalar(0.8);
add(gun, new THREE.CylinderGeometry(0.028, 0.034, 0.5, 10).rotateX(Math.PI / 2), mat(0xb9402e), 0, 0.03, -0.12);
add(gun, new THREE.CylinderGeometry(0.042, 0.042, 0.05, 10).rotateX(Math.PI / 2), mat(0xf2b035), 0, 0.03, -0.36);
add(gun, new THREE.BoxGeometry(0.05, 0.08, 0.28), mat(0x8a5c38), 0, -0.02, 0.08);
add(gun, new THREE.BoxGeometry(0.045, 0.15, 0.06), mat(0x6d4329), 0, -0.1, 0.14).rotation.x = 0.35;
const plunger = add(gun, new THREE.CylinderGeometry(0.012, 0.012, 0.16, 6).rotateX(Math.PI / 2), mat(0xf3e2c2), 0, 0.03, 0.2);
camera.add(gun);
scene.add(camera);
const slate = board(0.3, 0.2, 384);
slate.mesh.position.set(-0.68, 0.04, -0.22);
slate.mesh.rotation.set(-0.3, 0.3, 0);
gun.add(slate.mesh);

// A small ring floats far enough out to sit on the target, not on the gun.
const sight = add(camera, new THREE.RingGeometry(0.1, 0.135, 24), new THREE.MeshBasicMaterial({ color: 0xfff0d0, fog: false, depthTest: false, transparent: true, opacity: 0.85 }), 0, 0, -9);
sight.renderOrder = 4;

const sign = board(3.6, 2, 1024);
sign.mesh.position.set(0, 2.05, 2.9);
scene.add(sign.mesh);
const signPosts = [-1.3, 1.3].map((x) => add(scene, new THREE.BoxGeometry(0.14, 2.4, 0.1), mat(0x8a5c38), x, 1.1, 2.82));

const CREAM = '#fff0d0', GOLD = '#ffc65a';
const signs = {
  ready: () => [['Crow Keeper', 0.5, 0.2, 120, GOLD], ['Keep at least four pumpkins', 0.5, 0.42, 50, CREAM], ['through three flocks.', 0.5, 0.54, 50, CREAM], ['A thief that is hit drops its loot.', 0.5, 0.7, 44, CREAM], ['Click or press Space', 0.5, 0.87, 54, GOLD]],
  won: () => [['Harvest saved', 0.5, 0.24, 112, GOLD], [`${state.left} of ${PUMPKINS} pumpkins kept`, 0.5, 0.5, 58, CREAM], [`${state.hits} crows sent home`, 0.5, 0.65, 50, CREAM], ['Click or Space to play again', 0.5, 0.86, 50, GOLD]],
  lost: () => [['Picked clean', 0.5, 0.24, 112, GOLD], ['Fewer than four pumpkins left.', 0.5, 0.5, 54, CREAM], [`You reached flock ${state.wave + 1} of ${WAVES.length}`, 0.5, 0.65, 50, CREAM], ['Click or Space to try again', 0.5, 0.86, 50, GOLD]],
};

/* ------------------------------ sound --------------------------------- */

let sound;
function noise(frequency, endFrequency, length, shape = 'square', volume = 0.05) {
  try {
    sound = sound || new AudioContext();
    const o = sound.createOscillator(), g = sound.createGain(), t = sound.currentTime;
    o.type = shape;
    o.frequency.setValueAtTime(frequency, t);
    o.frequency.exponentialRampToValueAtTime(endFrequency, t + length);
    g.gain.setValueAtTime(volume, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + length);
    o.connect(g).connect(sound.destination);
    o.start();
    o.stop(t + length);
  } catch { /* Sound is optional. */ }
}

/* ------------------------------ rules --------------------------------- */

const state = {
  phase: 'ready', wave: 0, sent: 0, spawnIn: 0, breather: 0, ammo: MAGAZINE, reloading: 0, left: PUMPKINS, hits: 0, sinceEnd: 0,
  yaw: 0, pitch: 0, x: 0, z: 7.5, crows, pumpkins, camera,
};
window.game = state;
const keys = {};
const forward = new THREE.Vector3();
const vector = new THREE.Vector3();

function start() {
  Object.assign(state, { phase: 'playing', wave: 0, sent: 0, spawnIn: 1, breather: 0, ammo: MAGAZINE, reloading: 0, left: PUMPKINS, hits: 0, yaw: 0, pitch: 0, x: 0, z: 7.5 });
  for (const p of pumpkins) {
    p.thief = null;
    p.falling = 0;
    p.stolen = false;
    p.mesh.visible = true;
    p.mesh.position.copy(p.home);
  }
  for (const crow of crows) { crow.state = 'gone'; crow.mesh.visible = false; }
}

function end(phase) {
  state.phase = phase;
  state.sinceEnd = 0;
  for (const crow of crows) if (crow.state === 'tumbling') { crow.state = 'gone'; crow.mesh.visible = false; crow.mesh.rotation.set(0, 0, 0); }
  // Bring the sign round to wherever the player is facing.
  sign.mesh.position.set(state.x - Math.sin(state.yaw) * 4.2, 2, state.z - Math.cos(state.yaw) * 4.2);
  sign.mesh.rotation.y = state.yaw;
}

function spawnCrow(wave) {
  const crow = crows.find((c) => c.state === 'gone');
  const free = pumpkins.filter((p) => !p.stolen && !p.thief && !p.falling);
  if (!crow || !free.length) return false;
  const angle = (Math.random() * 2 - 1) * wave.arc;
  const big = state.sent === wave.crows - 1;
  crow.mesh.position.set(Math.sin(angle) * 42, 11 + Math.random() * 7, -Math.cos(angle) * 42);
  crow.mesh.scale.setScalar(big ? 2.1 : 1.25);
  crow.mesh.visible = true;
  Object.assign(crow, { state: 'coming', target: free[Math.floor(Math.random() * free.length)], health: big ? 3 : 1, speed: wave.speed * (big ? 0.75 : 1), timer: 0 });
  crow.target.thief = crow;
  noise(big ? 260 : 420, 210, 0.25, 'sawtooth', 0.03);
  return true;
}

function updateCrows(dt) {
  for (const crow of crows) {
    if (crow.state === 'gone') continue;
    const { mesh, target } = crow;
    crow.timer += dt;
    let flap = 11;
    if (crow.state === 'coming') {
      vector.copy(target.home).setY(0.95).sub(mesh.position);
      const distance = vector.length();
      if (distance < 0.25) { crow.state = 'pecking'; crow.timer = 0; }
      vector.multiplyScalar(1 / Math.max(distance, 0.01));
      mesh.rotation.y = Math.atan2(-vector.x, -vector.z);
      mesh.position.addScaledVector(vector, Math.min(distance, crow.speed * dt));
      mesh.position.x += Math.sin(crow.timer * 2.2) * dt * Math.min(1.6, distance / 6);
    } else if (crow.state === 'pecking') {
      flap = 4;
      mesh.rotation.x = Math.sin(crow.timer * 14) * 0.25 - 0.2;
      if (crow.timer > 2) { crow.state = 'leaving'; mesh.rotation.x = 0; vector.copy(mesh.position).setY(0).normalize(); crow.velocity.set(vector.x * 4.6, 2, vector.z * 4.6); }
    } else if (crow.state === 'leaving') {
      flap = 15;
      mesh.position.addScaledVector(crow.velocity, dt);
      mesh.rotation.y = Math.atan2(-crow.velocity.x, -crow.velocity.z);
      target.mesh.position.copy(mesh.position).y -= 0.75 * mesh.scale.x;
      if (Math.hypot(mesh.position.x, mesh.position.z) > 40) {
        target.stolen = true;
        target.mesh.visible = false;
        target.thief = null;
        crow.state = 'gone';
        mesh.visible = false;
        state.left--;
        noise(300, 90, 0.5, 'triangle', 0.08);
        if (state.left < NEEDED) end('lost');
      }
    } else { // tumbling after a hit
      crow.velocity.y -= 9 * dt;
      mesh.position.addScaledVector(crow.velocity, dt);
      mesh.rotation.z += dt * 9;
      if (mesh.position.y < 0) { crow.state = 'gone'; mesh.visible = false; mesh.rotation.set(0, 0, 0); }
    }
    const beat = Math.sin(crow.timer * flap) * 0.7;
    crow.wings[0].rotation.z = -beat;
    crow.wings[1].rotation.z = beat;
  }
  for (const p of pumpkins) {
    if (!p.falling) continue;
    p.falling += dt;
    p.mesh.position.y -= p.falling * 9 * dt;
    if (p.mesh.position.y < p.home.y) { p.falling = 0; p.mesh.position.copy(p.home); }
  }
}

function strike(crow) {
  crow.health--;
  burst(crow.mesh.position);
  noise(900, 300, 0.12);
  if (crow.health > 0) return;
  state.hits++;
  if (crow.state === 'leaving') crow.target.falling = 0.01;
  crow.target.thief = null;
  crow.state = 'tumbling';
  crow.velocity.set(0, 3, -1);
}

function fire() {
  if (state.phase !== 'playing') {
    if (state.phase === 'ready' || state.sinceEnd > 1) start();
    return;
  }
  if (state.reloading > 0) return;
  if (state.ammo === 0) return reload();
  const cork = corks.find((c) => c.life <= 0);
  if (!cork) return;
  state.ammo--;
  camera.getWorldDirection(forward);
  camera.getWorldPosition(cork.mesh.position);
  cork.mesh.position.addScaledVector(forward, 0.5).y -= 0.04;
  cork.velocity.copy(forward).multiplyScalar(46);
  cork.velocity.y += 0.6;
  cork.mesh.quaternion.copy(camera.quaternion);
  cork.mesh.visible = true;
  cork.life = 1.5;
  gun.position.z = -0.44;
  noise(520, 140, 0.09);
  if (state.ammo === 0) reload();
}

function reload() {
  if (state.reloading > 0 || state.ammo === MAGAZINE) return;
  state.reloading = 1.1;
  noise(180, 260, 0.2, 'triangle');
}

function updateCorks(dt) {
  for (const cork of corks) {
    if (cork.life <= 0) continue;
    cork.life -= dt;
    // Test several points along the step so a fast cork cannot skip a crow.
    for (let i = 0; i < 4 && cork.life > 0; i++) {
      cork.velocity.y -= 5 * dt / 4;
      cork.mesh.position.addScaledVector(cork.velocity, dt / 4);
      const hit = crows.find((c) => c.state !== 'gone' && c.state !== 'tumbling' && c.mesh.position.distanceTo(cork.mesh.position) < 0.62 * c.mesh.scale.x);
      if (hit) { strike(hit); cork.life = 0; }
    }
    if (cork.mesh.position.y < 0) cork.life = 0;
    cork.mesh.visible = cork.life > 0;
  }
}

function updateWave(dt) {
  const wave = WAVES[state.wave];
  state.spawnIn -= dt;
  if (state.sent < wave.crows) {
    if (state.spawnIn <= 0) {
      if (spawnCrow(wave)) state.sent++;
      state.spawnIn = wave.every;
    }
  } else if (crows.every((c) => c.state === 'gone' || c.state === 'tumbling')) {
    if (state.wave === WAVES.length - 1) return end('won');
    state.breather += dt;
    if (state.breather > 2.5) Object.assign(state, { wave: state.wave + 1, sent: 0, breather: 0, spawnIn: 0.5 });
  }
}

function updateWalk(dt) {
  if (keys.ArrowLeft) state.yaw += 2 * dt;
  if (keys.ArrowRight) state.yaw -= 2 * dt;
  let along = (keys.KeyW ? 1 : 0) - (keys.KeyS ? 1 : 0);
  let across = (keys.KeyD ? 1 : 0) - (keys.KeyA ? 1 : 0);
  const length = Math.hypot(along, across) || 1;
  along *= 4.2 * dt / length;
  across *= 4.2 * dt / length;
  state.x += Math.cos(state.yaw) * across - Math.sin(state.yaw) * along;
  state.z += -Math.sin(state.yaw) * across - Math.cos(state.yaw) * along;
  const r = Math.hypot(state.x, state.z);
  if (r > 15.5) { state.x *= 15.5 / r; state.z *= 15.5 / r; }
  if (r < 0.8) { state.x *= 0.8 / (r || 1); state.z = (state.z || 0.1) * 0.8 / (r || 0.1); }
}

/* ------------------------------ input --------------------------------- */

window.addEventListener('keydown', (e) => {
  keys[e.code] = true;
  if (e.code === 'Space') e.preventDefault();
  if (e.repeat) return;
  if (e.code === 'Space') fire();
  if (e.code === 'KeyR') state.phase === 'playing' ? reload() : start();
});
window.addEventListener('keyup', (e) => { keys[e.code] = false; });
window.addEventListener('blur', () => Object.keys(keys).forEach((k) => { keys[k] = false; }));
renderer.domElement.addEventListener('mousedown', (e) => {
  if (e.button !== 0) return;
  if (!document.pointerLockElement) renderer.domElement.requestPointerLock();
  fire();
});
window.addEventListener('mousemove', (e) => {
  if (document.pointerLockElement !== renderer.domElement) return;
  state.yaw -= e.movementX * 0.0022;
  state.pitch = THREE.MathUtils.clamp(state.pitch - e.movementY * 0.0022, -1.3, 1.4);
});
window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
});

/* ------------------------------ loop ---------------------------------- */

for (const p of pumpkins) p.mesh.position.copy(p.home);
for (const crow of crows) crow.mesh.visible = false;
let lastTime = null;
const featherPose = new THREE.Object3D();

function animate(time) {
  const dt = Math.min((time - (lastTime ?? time)) / 1000, 0.05);
  lastTime = time;
  if (state.phase === 'playing') {
    updateWalk(dt);
    updateWave(dt);
    updateCrows(dt);
  } else state.sinceEnd += dt;
  sight.visible = slate.mesh.visible = gun.visible = state.phase === 'playing';
  updateCorks(dt);
  if (state.reloading > 0 && (state.reloading -= dt) <= 0) state.ammo = MAGAZINE;

  plumage.forEach((f, i) => {
    f.life -= dt;
    f.velocity.multiplyScalar(Math.exp(-2.5 * dt)).y -= 2 * dt;
    f.at.addScaledVector(f.velocity, dt);
    featherPose.position.copy(f.at);
    featherPose.rotation.set(f.life * 5 + i, i, f.life * 3);
    featherPose.scale.setScalar(Math.max(0, Math.min(1, f.life * 2)));
    featherPose.updateMatrix();
    feathers.setMatrixAt(i, featherPose.matrix);
  });
  feathers.instanceMatrix.needsUpdate = true;
  sails.rotation.z = time * 0.0004;

  camera.position.set(state.x, 1.65, state.z);
  camera.rotation.set(state.pitch, state.yaw, 0, 'YXZ');
  gun.position.z += (-0.52 - gun.position.z) * Math.min(1, dt * 12);
  gun.rotation.x = state.reloading > 0 ? -Math.sin(Math.min(1, state.reloading / 1.1) * Math.PI) * 0.6 : 0;
  plunger.position.z = 0.2 + (state.reloading > 0 ? 0.06 : 0);

  const playing = state.phase === 'playing';
  sign.mesh.visible = !playing;
  signPosts.forEach((post) => { post.visible = state.phase === 'ready'; });
  if (!playing) sign.write(signs[state.phase](), '#5b3521', '#e0b354');
  slate.write([
    [state.breather > 0 ? 'Next flock coming' : `Flock ${state.wave + 1} of ${WAVES.length}`, 0.5, 0.2, 40, GOLD],
    [`${state.left} pumpkins`, 0.5, 0.5, 50, state.left > NEEDED ? CREAM : '#ff8f70'],
    [state.reloading > 0 ? 'Reloading' : `${'●'.repeat(state.ammo)}${'○'.repeat(MAGAZINE - state.ammo)}`, 0.5, 0.8, 46, CREAM],
  ], '#2c3530', '#8a5c38');
  renderer.render(scene, camera);
}
renderer.setAnimationLoop(animate);
