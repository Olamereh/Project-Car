import * as THREE from "three";
import * as CANNON from "cannon-es";

// --- CENTRAL GAME CONFIGURATION ---
const GAME_CONFIG = {
  starDurationSec: 60,        // 1 minute per star
  levelDurationSec: 6 * 60,   // 6 minutes overall limit
  copsLowStars: 3,            // 1–2 stars
  copsHighStars: 5,           // 3–5 stars
  worldLimit: 185,
  avenues: [-110, 0, 110],
  takedownMinKmh: 110,
  takedownBasePoints: 250,
  levelClearBonus: 2000
};

const errBox = document.getElementById("errBox");
const speedEl = document.getElementById("speed");
const timeOfDayEl = document.getElementById("timeOfDay");
const stateEl = document.getElementById("state");
const wantedEl = document.getElementById("wanted");
const starTimerEl = document.getElementById("starTimer");
const levelTimerEl = document.getElementById("levelTimer");
const scoreEl = document.getElementById("score");
const takedownsEl = document.getElementById("takedowns");
const audioStatusEl = document.getElementById("audioStatus");
const nitroFillEl = document.getElementById("nitroFill");
const radarCanvas = document.getElementById("radar");
const radarCtx = radarCanvas ? radarCanvas.getContext("2d") : null;

// Modal / Overlay elements
const modalOverlay = document.getElementById("modalOverlay");
const modalBadge = document.getElementById("modalBadge");
const modalTitle = document.getElementById("modalTitle");
const modalSubtitle = document.getElementById("modalSubtitle");
const summaryGrid = document.getElementById("summaryGrid");
const sumScoreEl = document.getElementById("sumScore");
const sumTakedownsEl = document.getElementById("sumTakedowns");
const sumStarsEl = document.getElementById("sumStars");
const sumTimeEl = document.getElementById("sumTime");
const modalActionBtn = document.getElementById("modalActionBtn");

function showErr(msg) {
  if (!errBox) return;
  errBox.style.display = "block";
  errBox.textContent = msg;
}
window.addEventListener("error", (e) => {
  showErr(`Runtime Error: ${e.message}\n${e.filename || ""}:${e.lineno || ""}`);
});
window.addEventListener("unhandledrejection", (e) => {
  showErr(`Promise Error: ${e.reason?.message || e.reason}`);
});

const toastEl = document.createElement("div");
toastEl.style.cssText = `
  position: fixed;
  top: 14%;
  left: 50%;
  transform: translateX(-50%);
  background: rgba(14, 116, 144, 0.9);
  border: 1px solid #38bdf8;
  color: #f0f9ff;
  padding: 8px 18px;
  border-radius: 999px;
  font-size: 0.88rem;
  font-weight: 700;
  opacity: 0;
  transition: opacity 0.25s ease;
  pointer-events: none;
  z-index: 35;
  white-space: nowrap;
`;
document.body.appendChild(toastEl);

let toastTimeout = null;
function showToast(text, isDanger = false) {
  toastEl.textContent = text;
  toastEl.style.background = isDanger ? "rgba(153, 27, 27, 0.92)" : "rgba(14, 116, 144, 0.92)";
  toastEl.style.borderColor = isDanger ? "#f87171" : "#38bdf8";
  toastEl.style.opacity = "1";
  clearTimeout(toastTimeout);
  toastTimeout = setTimeout(() => {
    toastEl.style.opacity = "0";
  }, 1900);
}

// --- 1. SCENE & DAY/SUNSET/NIGHT ATMOSPHERE ---
const scene = new THREE.Scene();
const fog = new THREE.FogExp2(0x3a1c3d, 0.0056);
scene.fog = fog;

const camera = new THREE.PerspectiveCamera(62, innerWidth / innerHeight, 0.1, 380);
const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setSize(innerWidth, innerHeight);
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.15;
document.body.appendChild(renderer.domElement);

const hemiLight = new THREE.HemisphereLight(0xff9e6d, 0x1e1b4b, 0.9);
scene.add(hemiLight);

const sunLight = new THREE.DirectionalLight(0xff7b47, 2.2);
sunLight.position.set(-65, 36, -75);
sunLight.castShadow = true;
sunLight.shadow.mapSize.set(2048, 2048);
sunLight.shadow.camera.near = 10;
sunLight.shadow.camera.far = 280;
Object.assign(sunLight.shadow.camera, { left: -120, right: 120, top: 120, bottom: -120 });
scene.add(sunLight);

const skyOrbMat = new THREE.MeshBasicMaterial({ color: 0xff9d5c });
const skyOrb = new THREE.Mesh(new THREE.SphereGeometry(15, 24, 24), skyOrbMat);
skyOrb.position.set(-140, 34, -195);
scene.add(skyOrb);

const starGeo = new THREE.BufferGeometry();
const starCount = 450;
const starPos = new Float32Array(starCount * 3);
for (let i = 0; i < starCount; i++) {
  const angle = Math.random() * Math.PI * 2;
  const dist = 120 + Math.random() * 190;
  starPos[i * 3] = Math.cos(angle) * dist;
  starPos[i * 3 + 1] = 45 + Math.random() * 120;
  starPos[i * 3 + 2] = Math.sin(angle) * dist;
}
starGeo.setAttribute("position", new THREE.BufferAttribute(starPos, 3));
const starMat = new THREE.PointsMaterial({ color: 0xe2e8f0, size: 1.1, transparent: true, opacity: 0.25 });
scene.add(new THREE.Points(starGeo, starMat));

const TIME_MODES = [
  {
    name: "Sunset",
    sky: new THREE.Color(0x281738),
    fog: new THREE.Color(0x3a1c3d),
    hemiSky: new THREE.Color(0xff9e6d),
    hemiGround: new THREE.Color(0x1e1b4b),
    hemiInt: 0.9,
    sunCol: new THREE.Color(0xff7b47),
    sunInt: 2.2,
    orbCol: new THREE.Color(0xff9d5c),
    orbY: 32,
    nightFactor: 0.45
  },
  {
    name: "Night",
    sky: new THREE.Color(0x070b19),
    fog: new THREE.Color(0x0b1124),
    hemiSky: new THREE.Color(0x38bdf8),
    hemiGround: new THREE.Color(0x090d16),
    hemiInt: 0.48,
    sunCol: new THREE.Color(0x60a5fa),
    sunInt: 0.65,
    orbCol: new THREE.Color(0xe2e8f0),
    orbY: 68,
    nightFactor: 1.0
  },
  {
    name: "Day",
    sky: new THREE.Color(0x38bdf8),
    fog: new THREE.Color(0x7dd3fc),
    hemiSky: new THREE.Color(0xe0f2fe),
    hemiGround: new THREE.Color(0x334155),
    hemiInt: 1.15,
    sunCol: new THREE.Color(0xfffbeb),
    sunInt: 2.6,
    orbCol: new THREE.Color(0xfef08a),
    orbY: 95,
    nightFactor: 0.0
  }
];

let timeModeIndex = 0;
let autoCycleSky = true;
let currentNightFactor = 0.45;

function cycleTimeOfDay() {
  autoCycleSky = false;
  timeModeIndex = (timeModeIndex + 1) % TIME_MODES.length;
  showToast(`Sky: ${TIME_MODES[timeModeIndex].name}`);
}

// --- 2. MULTI-BLOCK CITY, OVERPASS BRIDGE & STREETLAMPS ---
const world = new CANNON.World({ gravity: new CANNON.Vec3(0, -18, 0) });
world.broadphase = new CANNON.SAPBroadphase(world);
world.allowSleep = false;

const groundMat = new CANNON.Material("ground");
const carMat = new CANNON.Material("car");
world.addContactMaterial(
  new CANNON.ContactMaterial(carMat, groundMat, { friction: 0.0, restitution: 0.05 })
);

const groundBody = new CANNON.Body({ mass: 0, material: groundMat, shape: new CANNON.Plane() });
groundBody.quaternion.setFromEuler(-Math.PI / 2, 0, 0);
world.addBody(groundBody);

const groundMesh = new THREE.Mesh(
  new THREE.PlaneGeometry(460, 460),
  new THREE.MeshStandardMaterial({ color: 0x161620, roughness: 0.88, metalness: 0.08 })
);
groundMesh.rotation.x = -Math.PI / 2;
groundMesh.receiveShadow = true;
scene.add(groundMesh);

const roadMat = new THREE.MeshStandardMaterial({
  color: 0x242634,
  roughness: 0.75,
  polygonOffset: true,
  polygonOffsetFactor: -1
});
const stripeMat = new THREE.MeshBasicMaterial({
  color: 0xfbbf24,
  polygonOffset: true,
  polygonOffsetFactor: -2
});
const stripeNSGeo = new THREE.PlaneGeometry(0.28, 3.6);
stripeNSGeo.rotateX(-Math.PI / 2);
const stripeEWGeo = new THREE.PlaneGeometry(3.6, 0.28);
stripeEWGeo.rotateX(-Math.PI / 2);

const ROAD_LEN = 380;
const ROAD_W = 14;

for (const coord of GAME_CONFIG.avenues) {
  const ns = new THREE.Mesh(new THREE.PlaneGeometry(ROAD_W, ROAD_LEN), roadMat);
  ns.rotation.x = -Math.PI / 2;
  ns.position.set(coord, 0.01, 0);
  ns.receiveShadow = true;
  scene.add(ns);

  const ew = new THREE.Mesh(new THREE.PlaneGeometry(ROAD_LEN, ROAD_W), roadMat);
  ew.rotation.x = -Math.PI / 2;
  ew.position.set(0, 0.012, coord);
  ew.receiveShadow = true;
  scene.add(ew);

  for (let t = -180; t <= 180; t += 8) {
    const nearIntersection = GAME_CONFIG.avenues.some((a) => Math.abs(t - a) < 8);
    if (nearIntersection) continue;
    const s1 = new THREE.Mesh(stripeNSGeo, stripeMat);
    s1.position.set(coord, 0.02, t);
    scene.add(s1);

    const s2 = new THREE.Mesh(stripeEWGeo, stripeMat);
    s2.position.set(t, 0.02, coord);
    scene.add(s2);
  }
}

function addBox(size, pos, euler, color, mass = 0) {
  const body = new CANNON.Body({
    mass,
    material: groundMat,
    shape: new CANNON.Box(new CANNON.Vec3(size[0] / 2, size[1] / 2, size[2] / 2))
  });
  body.position.set(pos[0], pos[1], pos[2]);
  if (euler) body.quaternion.setFromEuler(euler[0], euler[1], euler[2]);
  world.addBody(body);
  const mesh = new THREE.Mesh(
    new THREE.BoxGeometry(size[0], size[1], size[2]),
    new THREE.MeshStandardMaterial({ color, roughness: 0.55, metalness: 0.12 })
  );
  mesh.position.copy(body.position);
  mesh.quaternion.copy(body.quaternion);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  scene.add(mesh);
  return { body, mesh };
}

// Elevated Highway Overpass Bridge (z = -110)
const BRIDGE_Z = -110;
const BRIDGE_H = 6.2;
const BRIDGE_DECK_LEN = 54;
const BRIDGE_W = 14.5;
const RAMP_LEN = 36;
const RAMP_ANGLE = Math.atan2(BRIDGE_H, RAMP_LEN);

addBox([BRIDGE_DECK_LEN, 0.7, BRIDGE_W], [0, BRIDGE_H - 0.35, BRIDGE_Z], null, 0x2b3040);

for (let bx = -22; bx <= 22; bx += 7) {
  const bStripe = new THREE.Mesh(stripeEWGeo, stripeMat);
  bStripe.position.set(bx, BRIDGE_H + 0.02, BRIDGE_Z);
  scene.add(bStripe);
}

addBox([BRIDGE_DECK_LEN, 0.9, 0.55], [0, BRIDGE_H + 0.45, BRIDGE_Z - BRIDGE_W / 2 + 0.28], null, 0x64748b);
addBox([BRIDGE_DECK_LEN, 0.9, 0.55], [0, BRIDGE_H + 0.45, BRIDGE_Z + BRIDGE_W / 2 - 0.28], null, 0x64748b);

const westRampX = -(BRIDGE_DECK_LEN / 2 + RAMP_LEN / 2 - 0.4);
const eastRampX = BRIDGE_DECK_LEN / 2 + RAMP_LEN / 2 - 0.4;
addBox([RAMP_LEN, 0.7, BRIDGE_W], [westRampX, BRIDGE_H / 2 - 0.35, BRIDGE_Z], [0, 0, RAMP_ANGLE], 0x334155);
addBox([RAMP_LEN, 0.7, BRIDGE_W], [eastRampX, BRIDGE_H / 2 - 0.35, BRIDGE_Z], [0, 0, -RAMP_ANGLE], 0x334155);

for (const px of [-24, -11, 11, 24]) {
  for (const pzSide of [-5.8, 5.8]) {
    addBox([1.3, BRIDGE_H - 0.5, 1.3], [px, (BRIDGE_H - 0.5) / 2, BRIDGE_Z + pzSide], null, 0x475569);
  }
}

const archMat = new THREE.MeshStandardMaterial({ color: 0xf97316, metalness: 0.6, roughness: 0.25 });
for (const pzSide of [-BRIDGE_W / 2 + 0.3, BRIDGE_W / 2 - 0.3]) {
  const topBeam = new THREE.Mesh(new THREE.BoxGeometry(36, 0.55, 0.55), archMat);
  topBeam.position.set(0, BRIDGE_H + 4.4, BRIDGE_Z + pzSide);
  scene.add(topBeam);
  for (const ax of [-18, 18]) {
    const leg = new THREE.Mesh(new THREE.BoxGeometry(0.65, 4.6, 0.65), archMat);
    leg.position.set(ax, BRIDGE_H + 2.2, BRIDGE_Z + pzSide);
    scene.add(leg);
  }
}

// Stunt ramps
addBox([6.5, 0.36, 9.5], [0, 0.55, -55], [0.15, 0, 0], 0xf97316);
addBox([9.5, 0.36, 6.5], [60, 0.55, 0], [0, 0, 0.15], 0xf97316);
addBox([6.5, 0.36, 9.5], [-110, 0.55, 55], [-0.15, 0, 0], 0xf97316);

// Multi-block city towers + plaza trees
const blockCenters = [-155, -55, 55, 155];
const towerPalette = [0x27293d, 0x1e2235, 0x2d263b, 0x222638, 0x1d2033, 0x252438];
const windowMats = [];

blockCenters.forEach((bx, ix) => {
  blockCenters.forEach((bz, iz) => {
    const seed = (ix * 7 + iz * 13) % 6;
    const h = 16 + ((ix * 5 + iz * 9) % 24);
    const w = 18 + (seed % 3) * 4;
    const d = 18 + ((seed + 1) % 3) * 4;
    const col = towerPalette[seed];

    addBox([w, h, d], [bx, h / 2, bz], null, col);

    const trim = new THREE.Mesh(
      new THREE.BoxGeometry(w + 0.14, 0.38, d + 0.14),
      new THREE.MeshBasicMaterial({ color: seed % 2 === 0 ? 0xfdba74 : 0x38bdf8 })
    );
    trim.position.set(bx, h - 1.2, bz);
    scene.add(trim);

    const wMat = new THREE.MeshBasicMaterial({
      color: seed % 2 === 0 ? 0xfef08a : 0xbae6fd,
      transparent: true,
      opacity: 0.45
    });
    windowMats.push(wMat);

    for (let wy = 4; wy < h - 3; wy += 4.2) {
      const band = new THREE.Mesh(new THREE.BoxGeometry(w + 0.08, 0.9, d + 0.08), wMat);
      band.position.set(bx, wy, bz);
      scene.add(band);
    }

    const trunkMat = new THREE.MeshStandardMaterial({ color: 0x451a03, roughness: 0.9 });
    const leafMat = new THREE.MeshStandardMaterial({ color: 0x15803d, roughness: 0.7 });
    for (const [ox, oz] of [[-w / 2 - 3.5, -d / 2 - 3.5], [w / 2 + 3.5, d / 2 + 3.5]]) {
      const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.3, 2.6, 7), trunkMat);
      trunk.position.set(bx + ox, 1.3, bz + oz);
      scene.add(trunk);

      const crown = new THREE.Mesh(new THREE.ConeGeometry(1.7, 3.6, 8), leafMat);
      crown.position.set(bx + ox, 3.8, bz + oz);
      crown.castShadow = true;
      scene.add(crown);
    }
  });
});

// Streetlamps
const lampPoleMat = new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.6 });
const lampBulbMat = new THREE.MeshBasicMaterial({ color: 0xfef08a });
const lampPoolMat = new THREE.MeshBasicMaterial({
  color: 0xfde047,
  transparent: true,
  opacity: 0.14,
  depthWrite: false
});
const poleGeo = new THREE.CylinderGeometry(0.11, 0.14, 6.2, 8);
const bulbGeo = new THREE.SphereGeometry(0.3, 10, 10);
const poolGeo = new THREE.CircleGeometry(4.2, 16);
poolGeo.rotateX(-Math.PI / 2);

for (const coord of GAME_CONFIG.avenues) {
  for (let pos = -165; pos <= 165; pos += 36) {
    if (GAME_CONFIG.avenues.some((a) => Math.abs(pos - a) < 12)) continue;
    if (coord === BRIDGE_Z && Math.abs(pos) < 68) continue;

    for (const side of [-8.2, 8.2]) {
      const pole = new THREE.Mesh(poleGeo, lampPoleMat);
      pole.position.set(coord + side, 3.1, pos);
      scene.add(pole);

      const bulb = new THREE.Mesh(bulbGeo, lampBulbMat);
      bulb.position.set(coord + side * 0.88, 6.2, pos);
      scene.add(bulb);

      const pool = new THREE.Mesh(poolGeo, lampPoolMat);
      pool.position.set(coord + side * 0.55, 0.03, pos);
      scene.add(pool);
    }
  }
}

// --- 3. TRAFFIC LIGHTS ---
const CYCLE = 22;
function lightState(axis, t) {
  const c = t % CYCLE;
  const start = axis === "z" ? 0 : 11;
  const k = c - start;
  if (k >= 0 && k < 8) return "green";
  if (k >= 8 && k < 10) return "yellow";
  return "red";
}

const lampColors = { red: 0xff2a2a, yellow: 0xffc41f, green: 0x2dff7a };
const lights = [];
const poleSpecs = [
  [8.2, 8.2, 0, 1, "z"], [-8.2, -8.2, 0, -1, "z"],
  [-8.2, 8.2, -1, 0, "x"], [8.2, -8.2, 1, 0, "x"]
];
for (const [px, pz, fx, fz, axis] of poleSpecs) {
  addBox([0.3, 5, 0.3], [px, 2.5, pz], null, 0x2b2d3f);
  const head = new THREE.Mesh(
    new THREE.BoxGeometry(fx ? 0.7 : 0.9, 2.3, fz ? 0.7 : 0.9),
    new THREE.MeshStandardMaterial({ color: 0x14151f, roughness: 0.6 })
  );
  head.position.set(px, 5.4, pz);
  head.castShadow = true;
  scene.add(head);
  const lamps = {};
  [["red", 6.15], ["yellow", 5.4], ["green", 4.65]].forEach(([name, y]) => {
    const m = new THREE.Mesh(
      new THREE.SphereGeometry(0.26, 14, 14),
      new THREE.MeshBasicMaterial({ color: 0x222222 })
    );
    m.position.set(px + fx * 0.38, y, pz + fz * 0.38);
    scene.add(m);
    lamps[name] = m;
  });
  lights.push({ axis, lamps });
}
function updateLights(t) {
  for (const L of lights) {
    const s = lightState(L.axis, t);
    for (const name of ["red", "yellow", "green"]) {
      L.lamps[name].material.color.setHex(name === s ? lampColors[name] : 0x222222);
    }
  }
}

// --- 4. PLAYER SPORTS COUPE ---
const carRadius = 0.75;
const carBody = new CANNON.Body({ mass: 1000, material: carMat, fixedRotation: true });
carBody.addShape(new CANNON.Sphere(carRadius));
carBody.addShape(new CANNON.Box(new CANNON.Vec3(1.04, 0.3, 2.25)), new CANNON.Vec3(0, 0.55, 0));
carBody.collisionFilterGroup = 2;
carBody.collisionFilterMask = 1 | 4;
world.addBody(carBody);

const carGroup = new THREE.Group();
scene.add(carGroup);
const chassisVisual = new THREE.Group();
carGroup.add(chassisVisual);

const bodyPaint = new THREE.MeshStandardMaterial({ color: 0xf97316, metalness: 0.55, roughness: 0.22 });
const carbonMat = new THREE.MeshStandardMaterial({ color: 0x0f172a, metalness: 0.75, roughness: 0.2 });

const lowerBody = new THREE.Mesh(new THREE.BoxGeometry(2.08, 0.48, 4.55), bodyPaint);
lowerBody.position.y = -0.12;
lowerBody.castShadow = true;
chassisVisual.add(lowerBody);

const hoodSlope = new THREE.Mesh(new THREE.BoxGeometry(1.94, 0.22, 1.65), bodyPaint);
hoodSlope.position.set(0, 0.14, -1.25);
hoodSlope.rotation.x = 0.08;
chassisVisual.add(hoodSlope);

const cabin = new THREE.Mesh(new THREE.BoxGeometry(1.66, 0.44, 1.95), carbonMat);
cabin.position.set(0, 0.36, 0.18);
cabin.castShadow = true;
chassisVisual.add(cabin);

const wingBlade = new THREE.Mesh(new THREE.BoxGeometry(2.04, 0.08, 0.34), carbonMat);
wingBlade.position.set(0, 0.46, 2.02);
chassisVisual.add(wingBlade);
for (const sx of [-0.68, 0.68]) {
  const strut = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.32, 0.22), carbonMat);
  strut.position.set(sx, 0.28, 2.02);
  chassisVisual.add(strut);
}

const headLightMat = new THREE.MeshBasicMaterial({ color: 0xfffbeb });
for (const s of [-0.72, 0.72]) {
  const hl = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.11, 0.08), headLightMat);
  hl.position.set(s, -0.06, -2.29);
  chassisVisual.add(hl);
}

const headBeam = new THREE.SpotLight(0xfffbeb, 0, 52, Math.PI / 5, 0.45, 1.2);
headBeam.position.set(0, 0.25, -2.1);
const headBeamTarget = new THREE.Object3D();
headBeamTarget.position.set(0, -0.4, -16);
chassisVisual.add(headBeam);
chassisVisual.add(headBeamTarget);
headBeam.target = headBeamTarget;

const tailLightMat = new THREE.MeshBasicMaterial({ color: 0x7f1d1d });
const tailBar = new THREE.Mesh(new THREE.BoxGeometry(1.88, 0.12, 0.08), tailLightMat);
tailBar.position.set(0, -0.02, 2.29);
chassisVisual.add(tailBar);

const flameMat = new THREE.MeshBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.9 });
const flameGeo = new THREE.ConeGeometry(0.18, 1.15, 10);
flameGeo.rotateX(Math.PI / 2);
const nitroFlames = [];
for (const ex of [-0.52, 0.52]) {
  const f = new THREE.Mesh(flameGeo, flameMat);
  f.position.set(ex, -0.18, 2.75);
  f.visible = false;
  chassisVisual.add(f);
  nitroFlames.push(f);
}

const wheelGeo = new THREE.CylinderGeometry(0.42, 0.42, 0.34, 18);
wheelGeo.rotateZ(Math.PI / 2);
const wheelMat = new THREE.MeshStandardMaterial({ color: 0x090d16, roughness: 0.85 });
const wheelPivots = [];
const wheelSpinners = [];
for (const [wx, wy, wz] of [[-1.08, -0.33, -1.45], [1.08, -0.33, -1.45], [-1.08, -0.33, 1.45], [1.08, -0.33, 1.45]]) {
  const pivot = new THREE.Group();
  pivot.position.set(wx, wy, wz);
  const spinner = new THREE.Mesh(wheelGeo, wheelMat);
  spinner.castShadow = true;
  pivot.add(spinner);
  carGroup.add(pivot);
  wheelPivots.push(pivot);
  wheelSpinners.push(spinner);
}

const skidMarks = [];
const skidPoolSize = 200;
const skidGeo = new THREE.PlaneGeometry(0.32, 0.85);
skidGeo.rotateX(-Math.PI / 2);
for (let i = 0; i < skidPoolSize; i++) {
  const m = new THREE.Mesh(
    skidGeo,
    new THREE.MeshBasicMaterial({ color: 0x050508, transparent: true, opacity: 0.42, depthWrite: false })
  );
  m.visible = false;
  scene.add(m);
  skidMarks.push(m);
}
let skidIdx = 0;
function dropSkidMark(p, yaw) {
  const m = skidMarks[skidIdx];
  skidIdx = (skidIdx + 1) % skidPoolSize;
  m.position.set(p.x, Math.max(0.025, p.y - 0.39), p.z);
  m.rotation.set(0, yaw, 0);
  m.visible = true;
}
function clearSkidMarks() {
  for (const m of skidMarks) m.visible = false;
  skidIdx = 0;
}

// --- 5. TRAFFIC CARS ---
const lanes = [
  { axis: "z", s: -1, off: 3.5, heading: 0 },
  { axis: "z", s: 1, off: -3.5, heading: Math.PI },
  { axis: "x", s: 1, off: 3.5, heading: -Math.PI / 2 },
  { axis: "x", s: -1, off: -3.5, heading: Math.PI / 2 }
];
const trafficColors = [0x38bdf8, 0xa78bfa, 0xf472b6, 0x34d399, 0xfacc15, 0xe5e7eb, 0xef4444, 0x60a5fa];
const traffic = [];
let colorIdx = 0;
for (const lane of lanes) {
  for (let j = 0; j < 2; j++) {
    const color = trafficColors[colorIdx++ % trafficColors.length];
    const g = new THREE.Group();
    const b = new THREE.Mesh(
      new THREE.BoxGeometry(2.0, 0.7, 4.2),
      new THREE.MeshStandardMaterial({ color, metalness: 0.4, roughness: 0.35 })
    );
    b.position.y = 0.2;
    b.castShadow = true;
    g.add(b);
    const c = new THREE.Mesh(
      new THREE.BoxGeometry(1.65, 0.5, 2.0),
      new THREE.MeshStandardMaterial({ color: 0x0f172a, metalness: 0.7, roughness: 0.2 })
    );
    c.position.set(0, 0.75, 0.1);
    g.add(c);
    const hl = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.12, 0.06), new THREE.MeshBasicMaterial({ color: 0xfffbeb }));
    hl.position.set(0, 0.25, -2.12);
    g.add(hl);
    const tl = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.12, 0.06), new THREE.MeshBasicMaterial({ color: 0xb91c1c }));
    tl.position.set(0, 0.25, 2.12);
    g.add(tl);
    g.rotation.y = lane.heading;
    scene.add(g);

    const body = new CANNON.Body({
      type: CANNON.Body.KINEMATIC,
      material: groundMat,
      shape: new CANNON.Box(new CANNON.Vec3(1.0, 0.55, 2.1))
    });
    body.quaternion.setFromEuler(0, lane.heading, 0);
    world.addBody(body);

    const p = -lane.s * (40 + j * 80);
    traffic.push({ ...lane, p, v: 0, cruise: 9 + Math.random() * 4, mesh: g, body });
  }
}

// --- 6. POLICE PURSUIT + ROADBLOCKS ---
let wantedStars = 1;
let peakStars = 1;
let starElapsed = 0;
let levelElapsed = 0;
let gameMode = "start"; // "start" | "playing" | "paused" | "cleared" | "busted"
let score = 0;
let takedowns = 0;
let nitro = 100;
let spikePenaltyTimer = 0;

function desiredPoliceCount(stars) {
  return stars <= 2 ? GAME_CONFIG.copsLowStars : GAME_CONFIG.copsHighStars;
}

const policePool = [];
const spawnAngles = [0, 1.25, 2.5, 3.75, 5.0];

for (let i = 0; i < GAME_CONFIG.copsHighStars; i++) {
  const g = new THREE.Group();

  const hull = new THREE.Mesh(
    new THREE.BoxGeometry(2.05, 0.56, 4.45),
    new THREE.MeshStandardMaterial({ color: 0x111827, metalness: 0.55, roughness: 0.28 })
  );
  hull.position.y = 0.2;
  hull.castShadow = true;
  g.add(hull);

  const stripe = new THREE.Mesh(
    new THREE.BoxGeometry(2.09, 0.24, 1.85),
    new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.4 })
  );
  stripe.position.y = 0.22;
  g.add(stripe);

  const roof = new THREE.Mesh(
    new THREE.BoxGeometry(1.68, 0.44, 1.95),
    new THREE.MeshStandardMaterial({ color: 0x0f172a, metalness: 0.75, roughness: 0.18 })
  );
  roof.position.set(0, 0.66, 0.1);
  roof.castShadow = true;
  g.add(roof);

  const pushBar = new THREE.Mesh(
    new THREE.BoxGeometry(1.75, 0.34, 0.22),
    new THREE.MeshStandardMaterial({ color: 0x94a3b8, metalness: 0.8, roughness: 0.25 })
  );
  pushBar.position.set(0, 0.18, -2.28);
  g.add(pushBar);

  const redBeacon = new THREE.Mesh(
    new THREE.BoxGeometry(0.62, 0.18, 0.26),
    new THREE.MeshBasicMaterial({ color: 0xff1e1e })
  );
  redBeacon.position.set(-0.42, 0.96, 0.1);
  g.add(redBeacon);

  const blueBeacon = new THREE.Mesh(
    new THREE.BoxGeometry(0.62, 0.18, 0.26),
    new THREE.MeshBasicMaterial({ color: 0x2563eb })
  );
  blueBeacon.position.set(0.42, 0.96, 0.1);
  g.add(blueBeacon);

  const body = new CANNON.Body({
    mass: 1100,
    material: carMat,
    fixedRotation: true
  });
  body.addShape(new CANNON.Sphere(0.75));
  body.addShape(new CANNON.Box(new CANNON.Vec3(1.02, 0.3, 2.2)), new CANNON.Vec3(0, 0.55, 0));
  body.collisionFilterGroup = 4;
  body.collisionFilterMask = 1 | 2;
  world.addBody(body);

  g.visible = false;
  scene.add(g);

  policePool.push({
    index: i,
    active: false,
    disabledTimer: 0,
    takedownCooldown: 0,
    heading: 0,
    speed: 0,
    mesh: g,
    body,
    redBeacon,
    blueBeacon
  });
}

function placePoliceAroundPlayer(unit, slotIdx) {
  const angle = spawnAngles[slotIdx % spawnAngles.length] + slotIdx * 0.4;
  const dist = 38 + slotIdx * 8;
  const limit = GAME_CONFIG.worldLimit - 12;
  const px = Math.max(-limit, Math.min(limit, carBody.position.x + Math.cos(angle) * dist));
  const pz = Math.max(-limit, Math.min(limit, carBody.position.z + Math.sin(angle) * dist));
  unit.body.position.set(px, Math.max(1.0, carBody.position.y + 0.5), pz);
  unit.body.velocity.set(0, 0, 0);
  unit.heading = Math.atan2(-(carBody.position.x - px), -(carBody.position.z - pz));
  unit.speed = 13;
  unit.disabledTimer = 0;
}

function setPoliceActive(unit, active, slotIdx) {
  unit.active = active;
  unit.mesh.visible = active;
  if (active) {
    unit.body.collisionFilterMask = 1 | 2;
    placePoliceAroundPlayer(unit, slotIdx);
  } else {
    unit.body.position.set(0, -60, 0);
    unit.body.velocity.set(0, 0, 0);
    unit.body.collisionFilterMask = 0;
  }
}

function syncPoliceRoster() {
  const targetCount = gameMode === "cleared" ? 0 : desiredPoliceCount(wantedStars);
  let activeSlot = 0;
  for (let i = 0; i < policePool.length; i++) {
    const shouldBeActive = i < targetCount;
    if (shouldBeActive && !policePool[i].active) {
      setPoliceActive(policePool[i], true, activeSlot);
    } else if (!shouldBeActive && policePool[i].active) {
      setPoliceActive(policePool[i], false, 0);
    }
    if (shouldBeActive) activeSlot++;
  }
}

// Roadblocks & Spike Strips (activate at 3–5 stars)
const roadblocks = [];
const roadblockConfigs = [
  { x: 0, z: -78, rotY: 0 },
  { x: 0, z: 78, rotY: 0 },
  { x: -78, z: 0, rotY: Math.PI / 2 },
  { x: 78, z: 0, rotY: Math.PI / 2 }
];

for (const cfg of roadblockConfigs) {
  const group = new THREE.Group();
  group.position.set(cfg.x, 0, cfg.z);
  group.rotation.y = cfg.rotY;

  const leftBarrier = new THREE.Mesh(
    new THREE.BoxGeometry(4.4, 1.1, 1.2),
    new THREE.MeshStandardMaterial({ color: 0xef4444, roughness: 0.4 })
  );
  leftBarrier.position.set(-4.3, 0.55, 0);
  leftBarrier.castShadow = true;
  group.add(leftBarrier);

  const rightBarrier = new THREE.Mesh(
    new THREE.BoxGeometry(4.4, 1.1, 1.2),
    new THREE.MeshStandardMaterial({ color: 0x2563eb, roughness: 0.4 })
  );
  rightBarrier.position.set(4.3, 0.55, 0);
  rightBarrier.castShadow = true;
  group.add(rightBarrier);

  const spikeStrip = new THREE.Mesh(
    new THREE.BoxGeometry(4.2, 0.14, 0.9),
    new THREE.MeshStandardMaterial({ color: 0xfacc15, metalness: 0.7, roughness: 0.3 })
  );
  spikeStrip.position.set(0, 0.07, 0);
  group.add(spikeStrip);

  group.visible = false;
  scene.add(group);

  const bLeft = new CANNON.Body({
    mass: 0,
    material: groundMat,
    shape: new CANNON.Box(new CANNON.Vec3(2.2, 0.65, 0.6))
  });
  const bRight = new CANNON.Body({
    mass: 0,
    material: groundMat,
    shape: new CANNON.Box(new CANNON.Vec3(2.2, 0.65, 0.6))
  });
  world.addBody(bLeft);
  world.addBody(bRight);

  roadblocks.push({ ...cfg, active: false, group, bLeft, bRight, spikeCooldown: 0 });
}

function syncRoadblocks(dt) {
  const active = gameMode === "playing" && wantedStars >= 3;
  for (const rb of roadblocks) {
    if (rb.spikeCooldown > 0) rb.spikeCooldown = Math.max(0, rb.spikeCooldown - dt);
    rb.active = active;
    rb.group.visible = active;

    if (active) {
      const cos = Math.cos(rb.rotY);
      const sin = Math.sin(rb.rotY);
      rb.bLeft.position.set(rb.x - 4.3 * cos, 0.65, rb.z + 4.3 * sin);
      rb.bLeft.quaternion.setFromEuler(0, rb.rotY, 0);
      rb.bLeft.collisionFilterMask = 1 | 2;

      rb.bRight.position.set(rb.x + 4.3 * cos, 0.65, rb.z - 4.3 * sin);
      rb.bRight.quaternion.setFromEuler(0, rb.rotY, 0);
      rb.bRight.collisionFilterMask = 1 | 2;

      const dist = Math.hypot(carBody.position.x - rb.x, carBody.position.z - rb.z);
      if (dist < 2.4 && rb.spikeCooldown <= 0 && carBody.position.y < 1.3) {
        rb.spikeCooldown = 5.0;
        spikePenaltyTimer = 4.5;
        showToast("SPIKE STRIP HIT! Tires Shredded (4.5s)", true);
      }
    } else {
      rb.bLeft.position.set(0, -60, 0);
      rb.bLeft.collisionFilterMask = 0;
      rb.bRight.position.set(0, -60, 0);
      rb.bRight.collisionFilterMask = 0;
    }
  }
}

// --- 7. MODAL / OVERLAY CONTROLLER ---
function formatStars(n) {
  return `${"★".repeat(n)}${"☆".repeat(5 - n)} (${n})`;
}

function formatClock(sec) {
  const clamped = Math.max(0, Math.ceil(sec));
  const mins = Math.floor(clamped / 60);
  const secs = clamped % 60;
  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
}

function showModal(mode) {
  if (!modalOverlay) return;
  modalOverlay.style.display = "flex";

  if (mode === "start") {
    modalBadge.textContent = "FINAL EDITION";
    modalTitle.textContent = "SUNSET STRIP PURSUIT";
    modalSubtitle.innerHTML =
      "Survive 6 minutes across 5 wanted stars.<br />1–2★: 3 Police Units  •  3–5★: 5 Units + Roadblocks";
    summaryGrid.style.display = "none";
    modalActionBtn.textContent = "Start Pursuit";
  } else if (mode === "paused") {
    modalBadge.textContent = "GAME PAUSED";
    modalTitle.textContent = "PURSUIT ON HOLD";
    modalSubtitle.textContent = "Press P, Esc, or click Resume to jump back in.";
    summaryGrid.style.display = "none";
    modalActionBtn.textContent = "Resume Pursuit";
  } else if (mode === "cleared" || mode === "busted") {
    const isWin = mode === "cleared";
    modalBadge.textContent = isWin ? "LEVEL COMPLETE" : "CAUGHT BY POLICE";
    modalTitle.textContent = isWin ? "YOU HAVE CLEARED THIS LEVEL!" : "BUSTED!";
    modalSubtitle.textContent = isWin
      ? "You outlasted the 6-minute city-wide lockdown."
      : "Police boxed you in. Hit Play Again for another run.";
    sumScoreEl.textContent = String(Math.floor(score));
    sumTakedownsEl.textContent = String(takedowns);
    sumStarsEl.textContent = `${peakStars}★`;
    sumTimeEl.textContent = formatClock(levelElapsed);
    summaryGrid.style.display = "grid";
    modalActionBtn.textContent = "Play Again (R)";
  }
}

function hideModal() {
  if (modalOverlay) modalOverlay.style.display = "none";
}

function togglePause() {
  if (gameMode === "playing") {
    gameMode = "paused";
    showModal("paused");
  } else if (gameMode === "paused") {
    gameMode = "playing";
    hideModal();
  }
}

modalActionBtn?.addEventListener("click", () => {
  startAudio();
  if (gameMode === "start") {
    gameMode = "playing";
    hideModal();
  } else if (gameMode === "paused") {
    gameMode = "playing";
    hideModal();
  } else {
    resetGame(true);
  }
});

// --- 8. TRAFFIC & POLICE UPDATES ---
const AXIS = { x: "x", z: "z" };
function updateTraffic(dt, t) {
  for (const c of traffic) {
    let target = c.cruise;

    const toLine = -9 - c.p * c.s;
    if (toLine > -0.5 && toLine < 30) {
      const light = lightState(c.axis, t);
      const canStop = toLine > (c.v * c.v) / 12;
      if (light === "red" || (light === "yellow" && canStop)) {
        target = toLine <= 1.2 ? 0 : Math.min(target, Math.max(0, toLine - 1) * 1.1);
      }
    }
    for (const o of traffic) {
      if (o === c || o.axis !== c.axis || o.s !== c.s) continue;
      const gap = (o.p - c.p) * c.s;
      if (gap > 0 && gap < 16) target = Math.min(target, Math.max(0, gap - 6));
    }
    for (const p of policePool) {
      if (!p.active) continue;
      const toCopX = p.body.position.x - c.body.position.x;
      const toCopZ = p.body.position.z - c.body.position.z;
      const ahead = c.axis === "z" ? toCopZ * c.s : toCopX * c.s;
      const latDist = Math.abs(c.axis === "z" ? toCopX : toCopZ);
      if (ahead > 0 && ahead < 14 && latDist < 2.5) {
        target = Math.min(target, Math.max(0, ahead - 6));
      }
    }
    const pp = carBody.position[AXIS[c.axis]];
    const lat = carBody.position[c.axis === "z" ? "x" : "z"] - c.off;
    const gapP = (pp - c.p) * c.s;
    if (Math.abs(lat) < 2.4 && gapP > 0 && gapP < 16) target = Math.min(target, Math.max(0, gapP - 6));

    const dv = target - c.v;
    c.v += Math.max(-11 * dt, Math.min(5 * dt, dv));

    const vel = c.v * c.s;
    c.body.velocity.set(c.axis === "x" ? vel : 0, 0, c.axis === "z" ? vel : 0);
  }
}

function syncTraffic() {
  for (const c of traffic) {
    c.p = c.body.position[c.axis];
    if (c.p * c.s > 175) {
      c.p = -175 * c.s;
      c.body.position[c.axis] = c.p;
    }
    c.body.position.y = 0.65;
    c.body.position[c.axis === "z" ? "x" : "z"] = c.off;
    c.mesh.position.set(c.body.position.x, 0.4, c.body.position.z);
  }
}
for (const c of traffic) {
  c.body.position.set(c.axis === "x" ? c.p : c.off, 0.65, c.axis === "z" ? c.p : c.off);
  c.mesh.position.set(c.body.position.x, 0.4, c.body.position.z);
}

function updatePolice(dt, t) {
  syncPoliceRoster();
  if (gameMode !== "playing") return;

  const flashOn = Math.floor(t * 9) % 2 === 0;
  const baseTopSpeed = 24 + wantedStars * 2.6;
  const turnSpeed = 2.1 + wantedStars * 0.22;

  for (let i = 0; i < policePool.length; i++) {
    const p = policePool[i];
    if (!p.active) continue;

    if (p.takedownCooldown > 0) p.takedownCooldown = Math.max(0, p.takedownCooldown - dt);

    if (p.disabledTimer > 0) {
      p.disabledTimer = Math.max(0, p.disabledTimer - dt);
      p.body.velocity.x *= 0.9;
      p.body.velocity.z *= 0.9;
      p.redBeacon.material.color.setHex(0x333333);
      p.blueBeacon.material.color.setHex(0x333333);
      if (p.disabledTimer === 0) placePoliceAroundPlayer(p, i);
      continue;
    }

    p.redBeacon.material.color.setHex(flashOn ? 0xff2a2a : 0x450a0a);
    p.blueBeacon.material.color.setHex(!flashOn ? 0x38bdf8 : 0x0c2d57);

    const flankAngle = (i / Math.max(1, desiredPoliceCount(wantedStars))) * Math.PI * 2 + t * 0.4;
    const goalX = carBody.position.x + Math.cos(flankAngle) * 2.2;
    const goalZ = carBody.position.z + Math.sin(flankAngle) * 2.2;

    const dx = goalX - p.body.position.x;
    const dz = goalZ - p.body.position.z;
    const distToGoal = Math.hypot(dx, dz);

    const desiredHeading = Math.atan2(-dx, -dz);
    let diff = desiredHeading - p.heading;
    while (diff > Math.PI) diff -= Math.PI * 2;
    while (diff < -Math.PI) diff += Math.PI * 2;

    p.heading += Math.max(-turnSpeed * dt, Math.min(turnSpeed * dt, diff));

    const desiredSpeed = distToGoal > 5 ? baseTopSpeed : Math.max(8, baseTopSpeed * 0.65);
    p.speed += (desiredSpeed - p.speed) * (1 - Math.exp(-3.5 * dt));

    const fx = -Math.sin(p.heading);
    const fz = -Math.cos(p.heading);
    p.body.velocity.x = fx * p.speed;
    p.body.velocity.z = fz * p.speed;
    p.body.quaternion.setFromEuler(0, p.heading, 0);

    const distToPlayer = Math.hypot(
      carBody.position.x - p.body.position.x,
      carBody.position.z - p.body.position.z
    );

    if (distToPlayer > 145) placePoliceAroundPlayer(p, i);

    const playerSpeedKmh = Math.hypot(carBody.velocity.x, carBody.velocity.z) * 3.6;

    if (distToPlayer < 3.6 && playerSpeedKmh > GAME_CONFIG.takedownMinKmh && p.takedownCooldown <= 0) {
      p.disabledTimer = 6.0;
      p.takedownCooldown = 7.0;
      takedowns++;
      const pts = GAME_CONFIG.takedownBasePoints * wantedStars;
      score += pts;
      nitro = Math.min(100, nitro + 25);
      showToast(`COP TAKEDOWN! +${pts} pts & +25% Nitro`);
      continue;
    }

    if (distToPlayer < 3.5 && playerSpeedKmh < 12 && Math.abs(carBody.position.y - p.body.position.y) < 1.8) {
      gameMode = "busted";
      showModal("busted");
    }
  }
}

function syncPoliceVisuals() {
  for (const p of policePool) {
    if (!p.active) continue;
    p.mesh.position.set(p.body.position.x, p.body.position.y, p.body.position.z);
    p.mesh.rotation.y = p.heading;
  }
}

// --- 9. MINI-MAP RADAR ---
function drawRadar() {
  if (!radarCtx) return;
  const w = radarCanvas.width;
  const h = radarCanvas.height;
  const cx = w / 2;
  const cy = h / 2;
  const radius = cx - 4;
  const scale = 0.65;

  radarCtx.clearRect(0, 0, w, h);
  radarCtx.save();
  radarCtx.beginPath();
  radarCtx.arc(cx, cy, radius, 0, Math.PI * 2);
  radarCtx.clip();

  radarCtx.fillStyle = "rgba(15, 12, 24, 0.88)";
  radarCtx.fillRect(0, 0, w, h);

  radarCtx.translate(cx, cy);
  radarCtx.rotate(carHeading);

  radarCtx.fillStyle = "#334155";
  for (const coord of GAME_CONFIG.avenues) {
    const rx = (coord - carBody.position.x) * scale;
    const rz = (coord - carBody.position.z) * scale;
    radarCtx.fillRect(rx - 4.5, -260, 9, 520);
    radarCtx.fillRect(-260, rz - 4.5, 520, 9);
  }

  const bx = (0 - carBody.position.x) * scale;
  const bz = (BRIDGE_Z - carBody.position.z) * scale;
  radarCtx.strokeStyle = "#fb923c";
  radarCtx.lineWidth = 2;
  radarCtx.strokeRect(bx - 42 * scale, bz - 7.5 * scale, 84 * scale, 15 * scale);

  for (const rb of roadblocks) {
    if (!rb.active) continue;
    const rx = (rb.x - carBody.position.x) * scale;
    const rz = (rb.z - carBody.position.z) * scale;
    radarCtx.fillStyle = "#facc15";
    radarCtx.fillRect(rx - 4, rz - 4, 8, 8);
  }

  radarCtx.fillStyle = "#94a3b8";
  for (const c of traffic) {
    const tx = (c.body.position.x - carBody.position.x) * scale;
    const tz = (c.body.position.z - carBody.position.z) * scale;
    radarCtx.beginPath();
    radarCtx.arc(tx, tz, 2.4, 0, Math.PI * 2);
    radarCtx.fill();
  }

  for (const p of policePool) {
    if (!p.active || p.disabledTimer > 0) continue;
    const px = (p.body.position.x - carBody.position.x) * scale;
    const pz = (p.body.position.z - carBody.position.z) * scale;
    radarCtx.fillStyle = Math.floor(clock * 8) % 2 === 0 ? "#ef4444" : "#38bdf8";
    radarCtx.beginPath();
    radarCtx.arc(px, pz, 3.8, 0, Math.PI * 2);
    radarCtx.fill();
  }

  radarCtx.restore();

  radarCtx.save();
  radarCtx.translate(cx, cy);
  radarCtx.fillStyle = "#fb923c";
  radarCtx.beginPath();
  radarCtx.moveTo(0, -6);
  radarCtx.lineTo(4.5, 5);
  radarCtx.lineTo(0, 2.5);
  radarCtx.lineTo(-4.5, 5);
  radarCtx.closePath();
  radarCtx.fill();
  radarCtx.restore();
}

// --- 10. DRIVING STATE & CONTROLS ---
let carHeading = 0;
let forwardSpeed = 0;
let steerAngle = 0;
let bodyPitch = 0;
let bodyRoll = 0;

function resetGame(startImmediately = false) {
  carBody.position.set(3.5, 1.0, 60);
  carBody.velocity.set(0, 0, 0);
  carHeading = 0;
  forwardSpeed = 0;
  steerAngle = 0;

  wantedStars = 1;
  peakStars = 1;
  starElapsed = 0;
  levelElapsed = 0;
  score = 0;
  takedowns = 0;
  nitro = 100;
  spikePenaltyTimer = 0;

  clearSkidMarks();
  for (let i = 0; i < policePool.length; i++) {
    setPoliceActive(policePool[i], false, 0);
  }
  syncPoliceRoster();

  if (startImmediately) {
    gameMode = "playing";
    hideModal();
  } else {
    gameMode = "start";
    showModal("start");
  }
}
resetGame(false);

const keys = Object.create(null);
addEventListener("keydown", (e) => {
  if (["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", " "].includes(e.key)) e.preventDefault();
  const k = e.key.toLowerCase();
  if ((k === "p" || k === "escape") && !keys[k]) {
    togglePause();
  }
  if (k === "t" && !keys["t"] && gameMode === "playing") {
    cycleTimeOfDay();
  }
  if (k === "r" && !keys["r"]) {
    resetGame(true);
  }
  keys[k] = true;
});
addEventListener("keyup", (e) => {
  keys[e.key.toLowerCase()] = false;
});
addEventListener("blur", () => {
  for (const k of Object.keys(keys)) keys[k] = false;
});

document.querySelectorAll("#touch button").forEach((btn) => {
  const k = btn.dataset.k.toLowerCase();
  const set = (v) => {
    if (k === "p" && v && !keys["p"]) togglePause();
    if (k === "t" && v && !keys["t"] && gameMode === "playing") cycleTimeOfDay();
    keys[k] = v;
    btn.classList.toggle("on", v);
  };
  btn.addEventListener("pointerdown", (e) => {
    e.preventDefault();
    set(true);
  });
  for (const ev of ["pointerup", "pointerleave", "pointercancel"]) {
    btn.addEventListener(ev, () => set(false));
  }
});

addEventListener("resize", () => {
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(innerWidth, innerHeight);
});

// --- AUDIO ---
let audio = null;
let muted = false;
function initAudio() {
  if (audio) return;
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return;
  const ctx = new AC();
  const master = ctx.createGain();
  master.gain.value = 0.22;
  master.connect(ctx.destination);

  const o1 = ctx.createOscillator();
  o1.type = "sawtooth";
  const o2 = ctx.createOscillator();
  o2.type = "triangle";
  const lp = ctx.createBiquadFilter();
  lp.type = "lowpass";
  lp.frequency.value = 600;
  const eng = ctx.createGain();
  eng.gain.value = 0.2;
  o1.connect(lp);
  o2.connect(lp);
  lp.connect(eng);
  eng.connect(master);
  o1.start();
  o2.start();

  const buf = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
  const data = buf.getChannelData(0);
  for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
  const noise = ctx.createBufferSource();
  noise.buffer = buf;
  noise.loop = true;
  const bp = ctx.createBiquadFilter();
  bp.type = "bandpass";
  bp.frequency.value = 1800;
  bp.Q.value = 1.2;
  const skid = ctx.createGain();
  skid.gain.value = 0;
  noise.connect(bp);
  bp.connect(skid);
  skid.connect(master);
  noise.start();

  const sirenOsc = ctx.createOscillator();
  sirenOsc.type = "sine";
  sirenOsc.frequency.value = 620;
  const sirenGain = ctx.createGain();
  sirenGain.gain.value = 0;
  sirenOsc.connect(sirenGain);
  sirenGain.connect(master);
  sirenOsc.start();

  audio = { ctx, master, o1, o2, lp, eng, skid, sirenOsc, sirenGain };
}
function startAudio() {
  initAudio();
  if (audio && audio.ctx.state === "suspended") audio.ctx.resume();
}
for (const ev of ["pointerdown", "keydown", "touchend", "click"]) addEventListener(ev, startAudio);
addEventListener("keydown", (e) => {
  if (e.key.toLowerCase() === "m") {
    muted = !muted;
    if (audio) audio.master.gain.value = muted ? 0 : 0.22;
    if (audioStatusEl) audioStatusEl.textContent = muted ? "MUTED" : "ON";
  }
});

const gearTop = [35, 72, 115, 175];
function updateAudio(speed, gas, boosting, grounded, skidding, t) {
  if (!audio) return;
  const now = audio.ctx.currentTime;
  const activeRun = gameMode === "playing";

  if (!activeRun) {
    audio.eng.gain.setTargetAtTime(0.04, now, 0.1);
    audio.skid.gain.setTargetAtTime(0, now, 0.05);
    audio.sirenGain.gain.setTargetAtTime(0, now, 0.08);
    return;
  }

  let g = 0;
  while (g < gearTop.length - 1 && speed > gearTop[g]) g++;
  const lo = g ? gearTop[g - 1] : 0;
  const rpm = Math.min(1, Math.max(0, (speed - lo) / (gearTop[g] - lo)));
  const base = 72 + rpm * 195 + (gas ? 30 : 0) + (boosting ? 45 : 0);
  audio.o1.frequency.setTargetAtTime(base, now, 0.05);
  audio.o2.frequency.setTargetAtTime(base * 2.02, now, 0.05);
  audio.lp.frequency.setTargetAtTime(420 + rpm * 950 + (boosting ? 700 : gas ? 450 : 0), now, 0.08);
  audio.eng.gain.setTargetAtTime(!grounded ? 0.15 : boosting ? 0.68 : gas ? 0.52 : 0.24, now, 0.1);
  audio.skid.gain.setTargetAtTime(skidding ? 0.3 : 0, now, 0.05);

  const sirenActive = desiredPoliceCount(wantedStars) > 0;
  const wailFreq = 580 + Math.sin(t * 5.2) * 180 + wantedStars * 25;
  audio.sirenOsc.frequency.setTargetAtTime(wailFreq, now, 0.05);
  audio.sirenGain.gain.setTargetAtTime(sirenActive ? 0.032 : 0, now, 0.1);
}

// --- 11. ATMOSPHERE UPDATE ---
const bgColor = new THREE.Color(0x281738);
function updateAtmosphere(dt) {
  if (autoCycleSky && gameMode === "playing") {
    timeModeIndex = Math.floor(levelElapsed / 90) % TIME_MODES.length;
  }

  const target = TIME_MODES[timeModeIndex];
  const lerpRate = 1 - Math.exp(-1.8 * dt);

  bgColor.lerp(target.sky, lerpRate);
  scene.background = bgColor;
  fog.color.lerp(target.fog, lerpRate);

  hemiLight.color.lerp(target.hemiSky, lerpRate);
  hemiLight.groundColor.lerp(target.hemiGround, lerpRate);
  hemiLight.intensity += (target.hemiInt - hemiLight.intensity) * lerpRate;

  sunLight.color.lerp(target.sunCol, lerpRate);
  sunLight.intensity += (target.sunInt - sunLight.intensity) * lerpRate;

  skyOrbMat.color.lerp(target.orbCol, lerpRate);
  skyOrb.position.y += (target.orbY - skyOrb.position.y) * lerpRate;

  currentNightFactor += (target.nightFactor - currentNightFactor) * lerpRate;

  starMat.opacity = currentNightFactor * 0.85;
  lampPoolMat.opacity = currentNightFactor * 0.22;
  headBeam.intensity = currentNightFactor * 6.5;

  for (const wMat of windowMats) {
    wMat.opacity = 0.12 + currentNightFactor * 0.65;
  }

  if (timeOfDayEl) timeOfDayEl.textContent = target.name;
}

// --- 12. MAIN LOOP ---
const smoothCamPos = new THREE.Vector3(0, 5, 28);
const smoothLookAt = new THREE.Vector3(0, 1, 12);
const desiredCam = new THREE.Vector3();
const lookTarget = new THREE.Vector3();
const rearWheelWorld = new THREE.Vector3();
const rayFrom = new CANNON.Vec3();
const rayTo = new CANNON.Vec3();
const rayResult = new CANNON.RaycastResult();
let lastTime = performance.now();
let clock = 0;

function animate(now) {
  requestAnimationFrame(animate);
  const rawDt = (now - lastTime) / 1000;
  lastTime = now;
  const dt = rawDt > 0 ? Math.min(0.05, rawDt) : 1 / 60;

  updateAtmosphere(dt);

  if (gameMode === "playing") {
    clock += dt;

    if (spikePenaltyTimer > 0) spikePenaltyTimer = Math.max(0, spikePenaltyTimer - dt);

    starElapsed += dt;
    levelElapsed += dt;
    score += dt * (15 * wantedStars);

    if (starElapsed >= GAME_CONFIG.starDurationSec) {
      starElapsed -= GAME_CONFIG.starDurationSec;
      score += 500 * wantedStars;
      if (wantedStars < 5) {
        wantedStars++;
        peakStars = Math.max(peakStars, wantedStars);
        showToast(
          `STAR SURVIVED! Wanted Level ${wantedStars}★ (${wantedStars >= 3 ? "5 Cops + Roadblocks!" : "3 Cops"})`
        );
      }
    }

    if (levelElapsed >= GAME_CONFIG.levelDurationSec) {
      levelElapsed = GAME_CONFIG.levelDurationSec;
      score += GAME_CONFIG.levelClearBonus;
      gameMode = "cleared";
      syncPoliceRoster();
      showModal("cleared");
    }

    const gas = Boolean(keys["w"] || keys["arrowup"]);
    const brake = Boolean(keys["s"] || keys["arrowdown"]);
    const left = Boolean(keys["a"] || keys["arrowleft"]);
    const right = Boolean(keys["d"] || keys["arrowright"]);
    const drift = Boolean(keys[" "]);
    const wantsBoost = Boolean(keys["shift"]);

    const boosting = wantsBoost && gas && nitro > 2 && spikePenaltyTimer <= 0;
    if (boosting) {
      nitro = Math.max(0, nitro - 34 * dt);
    } else {
      nitro = Math.min(100, nitro + (drift ? 16 : 9) * dt);
    }

    for (const f of nitroFlames) {
      f.visible = boosting;
      if (boosting) f.scale.set(1, 0.8 + Math.random() * 0.5, 1);
    }

    const forwardX = -Math.sin(carHeading);
    const forwardZ = -Math.cos(carHeading);

    rayFrom.copy(carBody.position);
    rayTo.set(carBody.position.x, carBody.position.y - (carRadius + 0.35), carBody.position.z);
    rayResult.reset();
    world.raycastClosest(rayFrom, rayTo, { collisionFilterMask: 1, skipBackfaces: true }, rayResult);
    const grounded = rayResult.hasHit || carBody.position.y <= carRadius + 0.18;

    forwardSpeed = carBody.velocity.x * forwardX + carBody.velocity.z * forwardZ;

    const damaged = spikePenaltyTimer > 0;
    const maxSpeed = damaged ? 21 : boosting ? 54 : 40;
    const maxReverse = -14;
    const accel = damaged ? 15 : boosting ? 44 : 27;
    const brakeDecel = 38;
    const coastDrag = 9;

    if (grounded) {
      if (gas) {
        forwardSpeed = Math.min(maxSpeed, forwardSpeed + accel * dt);
      } else if (brake) {
        forwardSpeed = forwardSpeed > 0.5
          ? Math.max(0, forwardSpeed - brakeDecel * dt)
          : Math.max(maxReverse, forwardSpeed - accel * 0.75 * dt);
      } else if (forwardSpeed > 0) {
        forwardSpeed = Math.max(0, forwardSpeed - coastDrag * dt);
      } else if (forwardSpeed < 0) {
        forwardSpeed = Math.min(0, forwardSpeed + coastDrag * dt);
      }
      if (drift && Math.abs(forwardSpeed) > 6) forwardSpeed *= 1 - 0.55 * dt;
    }

    const targetSteer = (left ? 0.45 : 0) - (right ? 0.45 : 0);
    steerAngle += (targetSteer - steerAngle) * (1 - Math.exp(-12 * dt));
    const speedFactor = Math.min(1, Math.abs(forwardSpeed) / 8);
    const reverseSign = forwardSpeed >= -0.05 ? 1 : -1;
    const turnRate = (drift ? 2.65 : 1.95) * steerAngle * speedFactor * reverseSign;
    if (grounded) carHeading += turnRate * dt;

    const fx = -Math.sin(carHeading);
    const fz = -Math.cos(carHeading);
    const grip = damaged ? 2.2 : drift ? 3.2 : 10.5;
    if (grounded) {
      const vx = carBody.velocity.x;
      const vz = carBody.velocity.z;
      const along = vx * fx + vz * fz;
      const keep = Math.exp(-grip * dt);
      carBody.velocity.x = fx * forwardSpeed + (vx - fx * along) * keep;
      carBody.velocity.z = fz * forwardSpeed + (vz - fz * along) * keep;
    }
    carBody.quaternion.setFromEuler(0, carHeading, 0);

    updateTraffic(dt, clock);
    updatePolice(dt, clock);
    syncRoadblocks(dt);
    world.step(1 / 60, dt, 3);

    const bound = GAME_CONFIG.worldLimit;
    if (carBody.position.x < -bound) carBody.position.x = -bound;
    if (carBody.position.x > bound) carBody.position.x = bound;
    if (carBody.position.z < -bound) carBody.position.z = -bound;
    if (carBody.position.z > bound) carBody.position.z = bound;

    syncTraffic();
    syncPoliceVisuals();
    updateLights(clock);

    carGroup.position.set(carBody.position.x, carBody.position.y, carBody.position.z);
    carGroup.rotation.y = carHeading;

    const targetPitch = boosting ? 0.04 : gas ? 0.025 : brake ? -0.03 : 0;
    const targetRoll = -steerAngle * (Math.abs(forwardSpeed) / 40) * 0.09;
    bodyPitch += (targetPitch - bodyPitch) * (1 - Math.exp(-10 * dt));
    bodyRoll += (targetRoll - bodyRoll) * (1 - Math.exp(-10 * dt));
    chassisVisual.rotation.x = bodyPitch;
    chassisVisual.rotation.z = bodyRoll;

    wheelPivots[0].rotation.y = steerAngle;
    wheelPivots[1].rotation.y = steerAngle;
    for (const s of wheelSpinners) s.rotation.x -= (forwardSpeed / 0.42) * dt;
    tailLightMat.color.setHex(brake || drift ? 0xff1e1e : 0x7f1d1d);

    const speedKmh = Math.round(Math.hypot(carBody.velocity.x, carBody.velocity.z) * 3.6);
    const rightX = Math.cos(carHeading);
    const rightZ = -Math.sin(carHeading);
    const lateralSpeed = Math.abs(carBody.velocity.x * rightX + carBody.velocity.z * rightZ);
    const isDrifting = grounded && ((drift && speedKmh > 18) || (lateralSpeed > 4.0 && speedKmh > 25));
    if (isDrifting) {
      for (const idx of [2, 3]) {
        wheelPivots[idx].getWorldPosition(rearWheelWorld);
        dropSkidMark(rearWheelWorld, carHeading);
      }
    }

    const targetFov = 62 + Math.min(22, speedKmh * 0.14) + (boosting ? 5 : 0);
    camera.fov += (targetFov - camera.fov) * (1 - Math.exp(-6 * dt));
    camera.updateProjectionMatrix();

    const camDist = 8.8 + Math.min(3.6, speedKmh * 0.024);
    desiredCam.set(
      carGroup.position.x - fx * camDist,
      Math.max(1.8, carGroup.position.y + 3.4),
      carGroup.position.z - fz * camDist
    );
    smoothCamPos.lerp(desiredCam, 1 - Math.exp(-8 * dt));
    camera.position.copy(smoothCamPos);
    lookTarget.set(carGroup.position.x + fx * 4.5, carGroup.position.y + 0.9, carGroup.position.z + fz * 4.5);
    smoothLookAt.lerp(lookTarget, 1 - Math.exp(-14 * dt));
    camera.lookAt(smoothLookAt);

    const starLeft = Math.max(0, Math.ceil(GAME_CONFIG.starDurationSec - starElapsed));
    const levelLeft = GAME_CONFIG.levelDurationSec - levelElapsed;
    const activeCops = desiredPoliceCount(wantedStars);

    if (speedEl) speedEl.textContent = String(speedKmh);
    if (stateEl) {
      stateEl.textContent = damaged
        ? "Tires Damaged!"
        : boosting
        ? "NITRO BOOST!"
        : !grounded
        ? "Airborne!"
        : isDrifting
        ? `Drifting (${activeCops} Cops)`
        : `Pursuit (${activeCops} Cops)`;
    }
    if (wantedEl) wantedEl.textContent = formatStars(wantedStars);
    if (starTimerEl) starTimerEl.textContent = `${starLeft}s`;
    if (levelTimerEl) levelTimerEl.textContent = formatClock(levelLeft);
    if (scoreEl) scoreEl.textContent = String(Math.floor(score));
    if (takedownsEl) takedownsEl.textContent = String(takedowns);
    if (nitroFillEl) nitroFillEl.style.width = `${Math.round(nitro)}%`;

    updateAudio(speedKmh, gas, boosting, grounded, isDrifting, clock);
  } else {
    // Gentle camera orbit while on Start / Pause / End summary modal
    const orbitAngle = now * 0.00025;
    camera.position.set(
      carGroup.position.x + Math.sin(orbitAngle) * 10,
      carGroup.position.y + 4.2,
      carGroup.position.z + Math.cos(orbitAngle) * 10
    );
    camera.lookAt(carGroup.position.x, carGroup.position.y + 1, carGroup.position.z);
    updateAudio(0, false, false, true, false, clock);
  }

  drawRadar();
  renderer.render(scene, camera);
}
requestAnimationFrame(animate);