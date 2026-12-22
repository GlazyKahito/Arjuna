import * as THREE from "three";

/* Plain models for the simulated camera images. The people stand for nobody. */

/** Small seeded generator, so a picture is the same every time. */
export function seeded(text: string) {
  let h = 2166136261;
  for (const c of text) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  return () => {
    h = (h + 0x6d2b79f5) | 0;
    let t = Math.imul(h ^ (h >>> 15), 1 | h);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/* ---------------------------------------------------------------- Surfaces */

type Paint = (c: CanvasRenderingContext2D, random: () => number) => void;

function canvasTexture(size: number, paintOn: Paint): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = size;
  paintOn(canvas.getContext("2d")!, seeded(`texture${size}`));
  const texture = new THREE.CanvasTexture(canvas);
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.anisotropy = 8;
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

const speckle = (base: string, spread: number, patches: number): Paint => (c, random) => {
  c.fillStyle = base;
  c.fillRect(0, 0, 512, 512);
  for (let i = 0; i < patches; i++) {
    c.fillStyle = `rgba(${random() < 0.5 ? "0,0,0" : "255,255,255"},${random() * 0.05})`;
    c.beginPath();
    c.ellipse(random() * 512, random() * 512, 20 + random() * 70, 10 + random() * 40, random() * 3, 0, 7);
    c.fill();
  }
  for (let i = 0; i < 9000; i++) {
    c.fillStyle = `rgba(${random() < 0.55 ? "0,0,0" : "255,255,255"},${random() * spread})`;
    c.fillRect(random() * 512, random() * 512, 2, 2);
  }
};

/** Bays across one copy of a wall texture. */
export const BAYS = 4;

/** Upper floors: four by four windows. `lit` draws only the light coming out of them. */
const windows = (lit: boolean): Paint => (c, random) => {
  const bay = 1024 / BAYS;
  c.fillStyle = lit ? "#000" : "#e9e4da";
  c.fillRect(0, 0, 1024, 1024);
  for (let y = 0; y < BAYS; y++) {
    for (let x = 0; x < BAYS; x++) {
      const [left, top, w, h] = [x * bay + bay * 0.24, y * bay + bay * 0.22, bay * 0.52, bay * 0.46];
      const on = random() < 0.34, unit = random() < 0.35, tone = random();
      const stains = Array.from({ length: 4 }, () => [random(), random(), random()]);
      if (lit) {
        if (on) { c.fillStyle = tone < 0.6 ? "#c98f45" : "#a9b8bd"; c.fillRect(left, top, w, h); }
        continue;
      }
      c.fillStyle = "#cfc8bb"; c.fillRect(left - 9, top - 9, w + 18, h + 18);
      c.fillStyle = tone < 0.5 ? "#39444c" : "#4d5a61"; c.fillRect(left, top, w, h);
      c.fillStyle = "rgba(255,255,255,.12)"; c.fillRect(left, top, w * 0.45, h);
      c.strokeStyle = "#8b8779"; c.lineWidth = 5;
      for (let i = 0; i <= 4; i++) { c.beginPath(); c.moveTo(left + (w * i) / 4, top); c.lineTo(left + (w * i) / 4, top + h); c.stroke(); }
      c.fillStyle = "#b9b2a3"; c.fillRect(left - 18, top + h + 6, w + 36, 12);
      if (unit) {
        c.fillStyle = "#dedcd6"; c.fillRect(left + w * 0.2, top + h + 22, 62, 38);
        c.fillStyle = "#8a8a86"; c.beginPath(); c.arc(left + w * 0.2 + 24, top + h + 41, 14, 0, 7); c.fill();
      }
      // Rain stains below the sill.
      c.fillStyle = "rgba(60,55,45,.10)";
      for (const [a, b, d] of stains) c.fillRect(left + a * w, top + h + 18, 5 + b * 10, 30 + d * 60);
    }
  }
  if (!lit) for (let y = 0; y < BAYS; y++) { c.fillStyle = "rgba(70,62,50,.28)"; c.fillRect(0, (y + 1) * bay - 12, 1024, 9); }
};

/** Street level: shutters, open shops, a doorway. The boards carry no names. */
const shops = (lit: boolean): Paint => (c, random) => {
  c.fillStyle = lit ? "#000" : "#bdb5a6";
  c.fillRect(0, 0, 1024, 1024);
  const boards = ["#2f6d86", "#a83f35", "#c7962f", "#4b6b45"];
  ["shutter", "open", "shutter", "door"].forEach((kind, i) => {
    const left = i * 256 + 14, w = 228;
    if (kind === "door") {
      if (lit) return;
      c.fillStyle = "#6d5643"; c.fillRect(left + 60, 380, 108, 644);
      c.fillStyle = "#55422f"; c.fillRect(left + 72, 410, 84, 260);
      return;
    }
    c.fillStyle = lit ? (kind === "open" ? "#8d8468" : "#000") : boards[i];
    c.fillRect(left, 90, w, 170);
    if (!lit) { c.fillStyle = "rgba(255,255,255,.55)"; for (let k = 0; k < 5; k++) c.fillRect(left + 24 + k * 38, 150, 16 + random() * 18, 44); }
    if (kind === "open") {
      c.fillStyle = lit ? "#d6b06a" : "#4c4336"; c.fillRect(left, 290, w, 734);
      for (let r = 0; r < 4; r++) {
        for (let k = 0; k < 7; k++) {
          c.fillStyle = lit ? `rgba(60,30,10,${random() * 0.7})` : boards[Math.floor(random() * 4)];
          c.fillRect(left + 8 + k * 31, 350 + r * 150, 24, 80 + random() * 40);
        }
      }
    } else if (!lit) {
      c.fillStyle = "#8b9196"; c.fillRect(left, 290, w, 734);
      c.fillStyle = "rgba(40,45,50,.35)";
      for (let y = 300; y < 1024; y += 26) c.fillRect(left, y, w, 7);
    }
  });
};

const paving: Paint = (c, random) => {
  speckle("#a29b8f", 0.12, 20)(c, random);
  c.strokeStyle = "rgba(60,55,48,.35)";
  c.lineWidth = 3;
  for (let i = 0; i <= 512; i += 64) { c.strokeRect(0, i, 512, 64); c.strokeRect(i, 0, 64, 512); }
};

type Kit = Record<"asphalt" | "paving" | "ground" | "walls" | "wallsLit" | "shops" | "shopsLit", THREE.Texture>;
let kit: Kit | null = null;
/** Textures, painted once and shared by every picture. */
export function surfaces(): Kit {
  kit ??= {
    asphalt: canvasTexture(512, speckle("#5d5d5f", 0.16, 0)),
    paving: canvasTexture(512, paving),
    ground: canvasTexture(512, speckle("#767264", 0.2, 0)),
    walls: canvasTexture(1024, windows(false)),
    wallsLit: canvasTexture(1024, windows(true)),
    shops: canvasTexture(1024, shops(false)),
    shopsLit: canvasTexture(1024, shops(true)),
  };
  return kit;
}

/* ----------------------------------------------------------------- Helpers */

export const paint = (color: string, roughness = 0.85, metalness = 0) => new THREE.MeshStandardMaterial({ color, roughness, metalness });
const glow = (color: string, light: string, strength: number) => new THREE.MeshStandardMaterial({ color, emissive: light, emissiveIntensity: strength });

export function add<T extends THREE.Object3D>(parent: THREE.Object3D, child: T, x = 0, y = 0, z = 0): T {
  child.position.set(x, y, z);
  parent.add(child);
  return child;
}

export function mesh(geometry: THREE.BufferGeometry, material: THREE.Material): THREE.Mesh {
  const m = new THREE.Mesh(geometry, material);
  m.castShadow = m.receiveShadow = true;
  return m;
}
export const box = (w: number, h: number, d: number, material: THREE.Material) => mesh(new THREE.BoxGeometry(w, h, d), material);

/* ------------------------------------------------------------------ People */

type Pair = [left: number, right: number];
type Posture = { legs?: Pair; knees?: Pair; arms?: Pair; elbows?: Pair; lean?: number; drop?: number };
export type Pose = "stand" | "walk" | "run" | "reach" | "phone" | "raised" | "argue" | "crouch" | "sit" | "ride" | "pillion" | "held";

/** Joint angles in radians. Positive swings forward. */
const POSES: Record<Pose, Posture> = {
  stand: { arms: [0.08, 0.02], elbows: [0.15, 0.2] },
  walk: { legs: [0.42, -0.38], knees: [0.12, 0.35], arms: [-0.4, 0.42], elbows: [0.25, 0.45], lean: 0.06 },
  run: { legs: [0.85, -0.6], knees: [0.6, 1.1], arms: [-0.8, 0.9], elbows: [1.4, 1.4], lean: 0.24 },
  reach: { legs: [0.3, -0.2], knees: [0.1, 0.1], arms: [1.25, 0.25], elbows: [0.25, 0.4], lean: 0.2 },
  phone: { arms: [0.1, 0.75], elbows: [0.2, 2.2] },
  raised: { legs: [0.1, -0.1], arms: [2.6, 0.3], elbows: [0.3, 0.5] },
  argue: { legs: [0.2, -0.15], arms: [0.9, 0.6], elbows: [0.9, 1.1], lean: 0.08 },
  crouch: { legs: [1.1, 0.8], knees: [1.6, 1.5], arms: [0.9, 1], elbows: [0.6, 0.6], lean: 0.45, drop: 0.36 },
  sit: { legs: [1.35, 1.45], knees: [1.4, 1.5], arms: [0.5, 0.5], elbows: [0.7, 0.7], drop: 0.62 },
  ride: { legs: [1.15, 1.15], knees: [1.35, 1.35], arms: [0.82, 0.82], elbows: [0.12, 0.12], lean: 0.32 },
  pillion: { legs: [1.2, 1.2], knees: [1.45, 1.45], arms: [0.6, 0.6], elbows: [0.9, 0.9], lean: 0.05 },
  held: { arms: [-0.35, -0.35], elbows: [0.1, 0.1], lean: 0.12 },
};

export type Dress = { shirt: string; trousers: string; bag?: string; helmet?: string; cap?: string };

type Joints = THREE.Object3D[];
type Rig = { pose: Pose; legs: Joints; knees: Joints; arms: Joints; elbows: Joints; lean: number };

/** How fast a pose carries a figure forward, in metres a second. */
export const PACES: Partial<Record<Pose, number>> = { walk: 1.25, run: 3.2 };

/** Puts a figure as it is after some seconds in its pose, or in another one. The legs keep up with the ground. */
export function animate(figure: THREE.Object3D, seconds: number, as?: Pose) {
  const rig = figure.userData.rig as Rig | undefined;
  if (!rig) return;
  const pose = as ?? rig.pose;
  const p = POSES[pose];
  const { legs = [0, 0], knees = [0, 0], arms = [0, 0], elbows = [0, 0] } = p;
  const pace = PACES[pose];
  const beat = seconds * (pose === "run" ? 9.5 : 5.6);
  for (const i of [0, 1] as const) {
    const swing = Math.sin(beat + i * Math.PI);
    const talk = pose === "argue" || pose === "raised" ? Math.sin(seconds * 6 + i * 1.7) * 0.32 : Math.sin(seconds * 1.4 + i) * 0.04;
    const [leg, knee, arm, elbow] = pace
      ? [swing * (pose === "run" ? 0.8 : 0.45), 0.1 + Math.max(0, Math.cos(beat + i * Math.PI)) * (pose === "run" ? 1.3 : 0.6), -swing * (pose === "run" ? 0.85 : 0.4), elbows[i]]
      : [legs[i], knees[i], arms[i] + (pose === "ride" ? 0 : talk), elbows[i]];
    rig.legs[i].rotation.x = -leg;
    rig.knees[i].rotation.x = knee;
    rig.arms[i].rotation.x = -arm - rig.lean;
    rig.elbows[i].rotation.x = -elbow;
  }
}

/** A figure 1.75 m tall, facing along z. */
export function person(pose: Pose, dress: Dress): THREE.Group {
  const { legs = [0, 0], knees = [0, 0], arms = [0, 0], elbows = [0, 0], lean = 0, drop = 0 } = POSES[pose];
  const [cloth, cotton, skin, dark] = [paint(dress.shirt), paint(dress.trousers), paint("#8a6550"), paint("#201b19")];
  const root = new THREE.Group();
  const rig: Rig = { pose, legs: [], knees: [], arms: [], elbows: [], lean };
  root.userData.rig = rig;
  const hips = add(root, new THREE.Group(), 0, 0.93 - drop, 0);
  const limb = (parent: THREE.Object3D, x: number, y: number, turn: number, radius: number, length: number, material: THREE.Material) => {
    const joint = add(parent, new THREE.Group(), x, y, 0);
    joint.rotation.x = turn;
    add(joint, mesh(new THREE.CapsuleGeometry(radius, length - radius, 6, 14), material), 0, -length / 2, 0);
    return joint;
  };
  for (const i of [0, 1]) {
    const thigh = limb(hips, i ? -0.1 : 0.1, 0, -legs[i], 0.082, 0.45, cotton);
    const shin = limb(thigh, 0, -0.43, knees[i], 0.062, 0.44, cotton);
    rig.legs.push(thigh); rig.knees.push(shin);
    const shoe = add(shin, mesh(new THREE.CapsuleGeometry(0.048, 0.15, 4, 10), dark), 0, -0.45, 0.05);
    shoe.rotation.x = Math.PI / 2;
  }
  const trunk = add(hips, new THREE.Group());
  trunk.rotation.x = lean;
  add(trunk, mesh(new THREE.CapsuleGeometry(0.165, 0.3, 8, 20), cloth), 0, 0.32, 0).scale.set(1.18, 1, 0.74);
  add(trunk, mesh(new THREE.CapsuleGeometry(0.14, 0.06, 6, 16), cotton), 0, 0.03, 0).scale.set(1.14, 1, 0.8);
  add(trunk, mesh(new THREE.CylinderGeometry(0.052, 0.06, 0.12, 12), skin), 0, 0.6, 0);
  add(trunk, mesh(new THREE.SphereGeometry(0.108, 20, 16), skin), 0, 0.74, 0.01).scale.set(0.9, 1.16, 1);
  const top = dress.helmet ? paint(dress.helmet, 0.3) : dress.cap ? paint(dress.cap) : dark;
  const hair = add(trunk, mesh(new THREE.SphereGeometry(dress.helmet ? 0.15 : 0.116, 20, 14, 0, Math.PI * 2, 0, Math.PI * (dress.helmet ? 0.68 : 0.5)), top), 0, 0.77, -0.012);
  hair.rotation.x = -0.18;
  if (dress.cap) add(trunk, box(0.15, 0.014, 0.1, top), 0, 0.79, 0.13).rotation.x = 0.15;
  for (const i of [0, 1]) {
    const shoulder = limb(trunk, i ? -0.225 : 0.225, 0.52, -arms[i] - lean, 0.052, 0.3, cloth);
    shoulder.rotation.z = i ? -0.09 : 0.09;
    const fore = limb(shoulder, 0, -0.28, -elbows[i], 0.042, 0.27, skin);
    rig.arms.push(shoulder); rig.elbows.push(fore);
    add(fore, mesh(new THREE.SphereGeometry(0.047, 10, 8), skin), 0, -0.29, 0);
  }
  if (dress.bag) add(trunk, box(0.3, 0.4, 0.17, paint(dress.bag)), 0, 0.34, -0.2).rotation.x = 0.05;
  return root;
}

/* ---------------------------------------------------------------- Vehicles */

function wheel(radius: number, width: number): THREE.Group {
  const g = new THREE.Group();
  add(g, mesh(new THREE.TorusGeometry(radius - width / 2, width / 2, 10, 28), paint("#17181a", 0.95))).rotation.y = Math.PI / 2;
  add(g, mesh(new THREE.CylinderGeometry(radius * 0.5, radius * 0.5, width * 0.7, 18), paint("#8d9196", 0.4, 0.6))).rotation.z = Math.PI / 2;
  return g;
}

export function motorcycle(color: string, night: boolean): THREE.Group {
  const g = new THREE.Group();
  const [body, dark, metal] = [paint(color, 0.35, 0.2), paint("#1f2023", 0.7), paint("#8f9397", 0.35, 0.7)];
  const flat = Math.PI / 2;
  add(g, wheel(0.31, 0.1), 0, 0.31, 0.66);
  add(g, wheel(0.31, 0.12), 0, 0.31, -0.62);
  add(g, mesh(new THREE.CapsuleGeometry(0.15, 0.28, 8, 16), body), 0, 0.82, 0.16).rotation.x = flat - 0.12;
  add(g, box(0.24, 0.09, 0.72, dark), 0, 0.82, -0.36);
  add(g, mesh(new THREE.CapsuleGeometry(0.09, 0.3, 6, 12), body), 0, 0.74, -0.56).rotation.x = flat + 0.2;
  add(g, box(0.26, 0.34, 0.42, metal), 0, 0.46, 0.05);
  add(g, mesh(new THREE.CylinderGeometry(0.035, 0.035, 0.72, 8), metal), 0, 0.62, 0.56).rotation.x = -0.36;
  add(g, mesh(new THREE.CylinderGeometry(0.018, 0.018, 0.66, 8), dark), 0, 1.02, 0.4).rotation.z = flat;
  add(g, mesh(new THREE.CylinderGeometry(0.045, 0.055, 0.7, 10), metal), -0.17, 0.34, -0.42).rotation.x = flat - 0.1;
  add(g, mesh(new THREE.SphereGeometry(0.1, 14, 10), glow("#f5f0dc", "#fff2c9", night ? 5 : 0.3)), 0, 0.9, 0.62).castShadow = false;
  add(g, box(0.1, 0.06, 0.03, glow("#7c1013", "#ff2020", night ? 2.4 : 0.2)), 0, 0.72, -0.83);
  add(g, box(0.2, 0.12, 0.01, paint("#cfcfca")), 0, 0.56, -0.86); // A blank plate.
  return g;
}

/** Side outlines, as distance along the vehicle and height. */
const OUTLINE = {
  car: [[-2, 0.35], [-2.02, 0.85], [-1.55, 0.95], [-1.05, 1.42], [0.35, 1.45], [1.05, 0.98], [1.85, 0.84], [2, 0.6], [1.98, 0.35]],
  jeep: [[-2.1, 0.45], [-2.12, 1.05], [-1.98, 1.85], [0.45, 1.87], [0.95, 1.18], [2, 1.05], [2.08, 0.75], [2.05, 0.45]],
  rickshaw: [[-1.25, 0.32], [-1.28, 0.95], [-1.1, 1.62], [0.45, 1.66], [0.85, 1.05], [1.2, 0.8], [1.25, 0.42], [0.9, 0.3]],
};

/** A side outline given width, with rounded edges. */
function extrude(points: number[][], half: number, material: THREE.Material): THREE.Mesh {
  const shape = new THREE.Shape(points.map(([z, y]) => new THREE.Vector2(z, y)));
  const m = mesh(new THREE.ExtrudeGeometry(shape, { depth: half * 2 - 0.12, bevelEnabled: true, bevelSize: 0.06, bevelThickness: 0.06, bevelSegments: 4 }), material);
  // Drawn along x, so turn it to run along z.
  m.rotation.y = -Math.PI / 2;
  m.position.x = half - 0.06;
  return m;
}

export function vehicle(kind: keyof typeof OUTLINE, color: string, night: boolean): THREE.Group {
  const g = new THREE.Group();
  const half = { car: 0.8, jeep: 0.84, rickshaw: 0.6 }[kind];
  const glass = paint("#161c21", 0.12, 0.4);
  if (kind === "rickshaw") {
    g.add(extrude(OUTLINE.rickshaw, half, paint("#1d1d1c", 0.6)));
    g.add(extrude([[-1.27, 0.34], [-1.3, 0.9], [0.95, 0.9], [1.24, 0.76], [1.27, 0.42], [0.9, 0.31]], half + 0.02, paint("#d0a021", 0.5)));
    add(g, box(half * 2 + 0.1, 0.5, 0.75, glass), 0, 1.22, -0.35);
    add(g, box(half * 1.5, 0.5, 0.04, glass), 0, 1.33, 0.72).rotation.x = -0.55;
    add(g, wheel(0.24, 0.1), 0, 0.24, 0.95);
    for (const x of [-half, half]) add(g, wheel(0.24, 0.1), x * 0.95, 0.24, -0.8);
    return g;
  }
  const car = kind === "car";
  g.add(extrude(OUTLINE[kind], half, paint(color, 0.3, 0.25)));
  g.add(extrude(car ? [[-1.35, 0.98], [-0.98, 1.34], [0.28, 1.36], [0.85, 0.98]] : [[-1.85, 1.2], [-1.78, 1.68], [0.36, 1.7], [0.72, 1.2]], half + 0.012, glass));
  add(g, box(half * 1.62, 0.52, 0.05, glass), 0, car ? 1.24 : 1.52, 0.72).rotation.x = car ? -0.95 : -0.62;
  add(g, box(half * 1.6, 0.48, 0.05, glass), 0, car ? 1.2 : 1.5, car ? -1.33 : -2.06).rotation.x = car ? 0.78 : 0.1;
  const radius = car ? 0.31 : 0.38;
  for (const z of [1.25, -1.25]) for (const x of [-half, half]) add(g, wheel(radius, 0.2), x * 0.93, radius, z);
  for (const x of [-0.58, 0.58]) {
    add(g, box(0.3, 0.13, 0.05, glow("#f3f1e6", "#fff4d2", night ? 5 : 0.3)), x, 0.74, car ? 2.02 : 2.1);
    add(g, box(0.24, 0.14, 0.05, glow("#8c1518", "#ff2323", night ? 2.2 : 0.15)), x, 0.78, car ? -2.07 : -2.18);
  }
  if (!car) {
    g.add(extrude([[-2.13, 0.86], [-2.13, 1.02], [2.09, 0.9], [2.09, 0.8]], half + 0.018, paint("#1f3f86")));
    add(g, box(0.62, 0.13, 0.2, glow("#2a4fae", "#3b6dff", 3)), -0.3, 1.99, -0.1);
    add(g, box(0.62, 0.13, 0.2, glow("#a01e22", "#ff3030", 3)), 0.3, 1.99, -0.1);
  }
  return g;
}

export function tree(random: () => number): THREE.Group {
  const g = new THREE.Group();
  const height = 3 + random() * 1.6;
  add(g, mesh(new THREE.CylinderGeometry(0.12, 0.2, height, 8), paint("#5a4838")), 0, height / 2, 0);
  for (let i = 0; i < 9; i++) {
    const leaves = mesh(new THREE.IcosahedronGeometry(0.9 + random() * 0.8, 2), paint(["#4c6636", "#3f5a31", "#5a7440"][i % 3], 1));
    add(g, leaves, (random() - 0.5) * 2.6, height + 0.3 + random() * 1.8, (random() - 0.5) * 2.6).scale.y = 0.75;
  }
  return g;
}
