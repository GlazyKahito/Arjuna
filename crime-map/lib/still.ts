import * as THREE from "three";
import type { LngLat } from "./geo.ts";
import { BAYS, PACES, add, animate, box, mesh, motorcycle, paint, person, seeded, surfaces, tree, vehicle, type Dress, type Pose } from "./still-models.ts";
import { CLIP, type Look, type Still } from "./track.ts";

/*
 * Draws a made-up camera image for a step in a simulated incident. The streets
 * and building outlines are the real ones at that spot. "Simulated image" is
 * part of the picture itself, so it stays on any copy.
 */

export type StillRequest = Still & {
  /** Same id, same picture. */
  id: string;
  at: LngLat;
  street: string;
  look: Look;
  /** Local date and time, for the stamp. */
  date: string;
  clock: string;
  /** Hour of the day, 0 to 24, or null when unknown. */
  hour: number | null;
};

const WIDTH = 960;
const HEIGHT = 540;
const REACH = 130; // metres of street drawn around the subject
const ORIGIN = { lng: 72.88, lat: 19.06 }; // buildings.json counts millionths of a degree from here

const COLOURS: Record<string, string> = {
  white: "#d9d9d4", blue: "#2f5fa8", maroon: "#7a2431", yellow: "#d3a52c", green: "#3f7a4c", grey: "#7b7f86", orange: "#cc6a2b",
  black: "#1d1e21", "dark blue": "#27344f", khaki: "#8d7d5c", red: "#a92b28", silver: "#a9adb1",
};
const PASSERS = ["#a5533f", "#4f7390", "#c9c4b4", "#6b5a86", "#4d7d6a", "#b58b3a", "#5c5f66"];

/* --------------------------------------------------------- Who is in the shot */

/** Positions here run x to the left of the direction of travel and z along it, in metres. */
type Cast = { suspect: THREE.Object3D | null; label: string; focus: [x: number, z: number]; facade: boolean; reach: number; /** Seen from the front only, because a vehicle stands behind. */ front: boolean; /** Moves everybody to where they are `seconds` into the clip. The still is its middle. */ act: (seconds: number) => void };
/** Seconds from the middle of a clip. */
type Act = (after: number, seconds: number) => void;

const KERB = 4.3;
const LANE = 1.9;

function cast(stage: THREE.Group, { id, shot, leaves, pillion, look, changed, hour }: StillRequest, night: boolean, random: () => number): Cast {
  const own: Dress = { shirt: COLOURS[changed ? look.changed : look.shirt], trousers: COLOURS[look.trousers] };
  const ownVehicle = COLOURS[look.vehicle] ?? COLOURS.black;
  const passer = (): Dress => ({ shirt: PASSERS[Math.floor(random() * PASSERS.length)], trousers: random() < 0.5 ? "#33363d" : "#5b5446" });
  // One victim and one set of friends for the whole case, whatever the step.
  const same = seeded(`others ${id.split(":")[0]}`);
  const someone = (): Dress => ({ shirt: PASSERS[Math.floor(same() * PASSERS.length)], trousers: same() < 0.5 ? "#33363d" : "#5b5446" });
  const victim = someone(), second = someone(), third = someone();
  const from = <T,>(list: T[]) => list[Math.floor(random() * list.length)];
  const officer: Dress = { shirt: "#a48a5a", trousers: "#8f7647", cap: "#39301f" };
  const put = <T extends THREE.Object3D>(o: T, x: number, z: number, turn = 0): T => { o.rotation.y = turn; return add(stage, o, x, 0, z); };
  const stand = (pose: Pose, dress: Dress, x: number, z: number, turn = 0) => put(person(pose, dress), x, z, turn);
  const jeep = (x: number, z: number) => put(vehicle("jeep", "#e4e6e6", night), x, z);
  const ownCar = (x: number, z: number) => put(vehicle("car", ownVehicle, night), x, z);
  const ride = (x: number, z: number, two: boolean, reaching = false) => {
    const bike = motorcycle(ownVehicle, night);
    add(bike, person("ride", { ...own, helmet: "#26282c" }), 0, -0.02, -0.2);
    if (two) add(bike, person(reaching ? "reach" : "pillion", { shirt: "#6d7075", trousers: "#2c3038" }), 0, 0.03, -0.62);
    return put(bike, x, z);
  };
  /** Moves from one value to another between two times. */
  const ease = (t: number, from: number, to: number, a: number, b: number) => { const k = Math.max(0, Math.min(1, (t - from) / (to - from))); return a + (b - a) * k * k * (3 - 2 * k); };
  const act = (own: Act | undefined, led: Set<THREE.Object3D>) => {
    const homes = stage.children.map((o) => ({ o, x: o.position.x, z: o.position.z }));
    return (seconds: number) => {
      const after = seconds - CLIP / 2;
      for (const { o, x, z } of homes) {
        if (led.has(o)) continue;
        animate(o, seconds + x * 3);
        const pace = PACES[o.userData.rig?.pose as Pose];
        if (pace) o.position.set(x + Math.sin(o.rotation.y) * pace * after, 0, z + Math.cos(o.rotation.y) * pace * after);
      }
      own?.(after, seconds);
    };
  };
  const some = (count: number, near: number, far: number) => {
    for (let i = 0; i < count; i++) {
      const z = (random() < 0.5 ? -1 : 1) * (near + random() * (far - near));
      stand(random() < 0.6 ? "walk" : "stand", passer(), KERB + (random() - 0.3) * 1.6, z, random() < 0.5 ? 0 : Math.PI);
    }
  };
  const result = (suspect: THREE.Object3D | null, focus: Cast["focus"], { move, led = suspect ? [suspect] : [], ...extra }: Partial<Omit<Cast, "act">> & { move?: Act; led?: THREE.Object3D[] } = {}): Cast =>
    ({ suspect, label: "Suspect", focus, facade: false, reach: 1, front: false, ...extra, act: act(move, new Set(move ? led : [])) });

  switch (shot) {
    case "wait":
      stand("phone", { ...victim, bag: "#3d5a80" }, KERB, 0.7, 0.4);
      stand("stand", second, KERB + 1, 1.6, 2.4);
      stand("stand", third, KERB + 1.1, 0.2, 0.9);
      some(3, 4, 14);
      {
        const suspect = stand("stand", own, KERB - 0.2, -0.75, 0.25);
        return result(suspect, [KERB, 0], { move: (after, t) => { const walking = after < 0; suspect.position.z = -0.75 + Math.min(0, after) * 1.1; animate(suspect, t, walking ? "walk" : "stand"); } });
      }
    case "take":
      {
        const robbed = stand("walk", victim, KERB, 0.55), suspect = stand("reach", own, KERB - 0.1, -0.35);
        const bag = add(stage, box(0.3, 0.4, 0.17, paint("#3d5a80")), KERB, 1.27, 0.35);
        some(2, 5, 14);
        // Closes in from behind, lifts the bag, then turns and goes the other way.
        return result(suspect, [KERB, 0], { led: [suspect, robbed, bag], move: (after, t) => {
          robbed.position.z = 0.55 + after * 0.7;
          animate(robbed, t * 0.6);
          const gone = Math.max(0, after - 0.5);
          suspect.position.z = after < 0.5 ? robbed.position.z - ease(after, -2.5, -0.3, 2.6, 0.9) : 0 - gone * 1.4;
          suspect.rotation.y = ease(after, 0.5, 0.9, 0, Math.PI);
          animate(suspect, t, after > -0.4 && after < 0.5 ? "reach" : "walk");
          if (after < 0.1) bag.position.set(KERB, 1.27, robbed.position.z - 0.2);
          else bag.position.set(suspect.position.x + 0.27, after < 0.5 ? 1.1 : 0.75, suspect.position.z + (after < 0.5 ? 0.45 : 0));
        } });
      }
    case "demand":
      {
        const robbed = stand("reach", victim, KERB, 0.95, Math.PI), suspect = stand("reach", own, KERB - 0.12, -0.35);
        const phone = add(stage, box(0.08, 0.16, 0.02, paint("#15171a", 0.3)), KERB, 1.2, 0.6);
        return result(suspect, [KERB, 0.2], { led: [suspect, robbed, phone], move: (after, t) => {
          animate(robbed, t, after < -0.8 ? "raised" : after < 0.8 ? "reach" : "stand");
          animate(suspect, t, after < 1.2 ? "reach" : "run");
          const away = Math.max(0, after - 1.2);
          suspect.rotation.y = ease(after, 1.1, 1.4, 0, Math.PI);
          suspect.position.z = -0.35 - away * 2.8;
          phone.visible = after > -0.8;
          phone.position.set(KERB - 0.05, after > 1.2 ? 0.95 : 1.2, after > 1.2 ? suspect.position.z : ease(after, -0.3, 0.7, 0.55, 0.12));
        } });
      }
    case "approach":
      stand("stand", victim, KERB, 0.75, Math.PI);
      some(1, 8, 15);
      {
        const suspect = stand("argue", own, KERB - 0.05, -0.45);
        return result(suspect, [KERB, 0], { move: (after, t) => { suspect.position.z = -0.45 + Math.min(0, after + 0.6) * 1.25; animate(suspect, t, after < -0.6 ? "walk" : "argue"); } });
      }
    case "alarm":
      stand("phone", victim, KERB, 0, 0.6);
      stand("raised", second, KERB - 0.9, 1.1, 0.9);
      stand("stand", third, KERB + 0.9, 1.3, 3.6);
      some(2, 4, 12);
      return result(null, [KERB, 0.5]);
    case "parked":
      ["#8c2a2a", "#20242b", "#2f4f86", "#20242b"].forEach((c, i) => { put(motorcycle(c, false), KERB - 0.7, i * 0.95 - 1.5, 1.25).rotation.z = 0.07; });
      {
        // Tries one after another.
        const suspect = stand("reach", own, KERB - 1.95, 0.3, 1.1);
        return result(suspect, [KERB - 1, 0], { move: (after, t) => {
          const at = after < -1 ? ease(after, -1.7, -1, -0.65, 0.3) : ease(after, 0.8, 1.5, 0.3, 1.25);
          const walking = (after > -1.7 && after < -1) || (after > 0.8 && after < 1.5);
          suspect.position.z = at;
          suspect.rotation.y = walking ? 0 : 1.1;
          animate(suspect, t * (walking ? 1 : 3), walking ? "walk" : "reach");
        } });
      }
    case "start":
      ["#8c2a2a", "#2f4f86"].forEach((c, i) => put(motorcycle(c, false), KERB - 0.5, i - 2.6, 1.25));
      {
        const bike = ride(LANE + 0.3, 0.8, false);
        return result(bike, [LANE + 0.6, 0.2], { move: (after) => { bike.position.z = after < 0 ? 0.8 + after * 0.35 : 0.8 + after * 0.35 + after * after * 0.9; } });
      }
    case "watch":
      {
        const suspect = stand("stand", own, KERB - 1.2, -0.6, 1.3);
        return result(suspect, [KERB, 0.2], { facade: true, move: (after, t) => {
          const walking = after < -0.8;
          suspect.position.z = -0.6 + Math.min(0, after + 0.8) * 1.2;
          suspect.rotation.y = walking ? 0 : 1.3 + Math.sin(t * 1.3) * 0.35;
          animate(suspect, t, walking ? "walk" : "stand");
        } });
      }
    case "window":
      {
        const suspect = stand("reach", own, KERB + 1.25, 0.1, Math.PI / 2);
        return result(suspect, [KERB + 0.8, 0], { facade: true, move: (after, t) => {
          const inside = after > 1;
          suspect.position.x = after < -1 ? KERB + 1.25 + (after + 1) * 1.1 : KERB + 1.25 + ease(after, 1, 2.2, 0, 1.3);
          suspect.position.y = ease(after, 1, 1.7, 0, 0.75);
          animate(suspect, t * (inside ? 1 : 4), after < -1 ? "walk" : inside ? "crouch" : "reach");
        } });
      }
    case "rucksack":
      return result(stand("walk", { ...own, bag: "#2c2f33" }, KERB, 0, -0.35), [KERB, 0.2], { facade: true });
    case "riders":
      stand("walk", victim, KERB - 0.6, 4.1);
      some(1, 9, 15);
      {
        const bike = ride(LANE, -0.4, true);
        return result(bike, [LANE + 0.9, 1.5], { move: (after) => { bike.position.z = -0.4 + after * 1.7; } });
      }
    case "snatch":
      {
        const robbed = stand("raised", victim, KERB - 0.75, 0.35, -0.5), bike = ride(LANE + 0.45, 0.4, true, true);
        some(2, 6, 14);
        return result(bike, [LANE + 0.9, 0.4], { led: [bike, robbed], move: (after, t) => {
          bike.position.z = 0.4 + after * (after < 0 ? 2.6 : 4.4);
          robbed.position.z = 0.35 + (after < 0 ? after * 0.9 : Math.min(after, 1.2) * 1.4);
          robbed.rotation.y = after < 0 ? 0 : -0.5;
          animate(robbed, t, after < 0 ? "walk" : after < 1.2 ? "run" : "raised");
        } });
      }
    case "group":
    case "shop": {
      ownCar(LANE, -3.2);
      const others: [number, number, number][] = shot === "shop" ? [[KERB + 1, 0.8, 1.6], [KERB + 1.1, -0.9, 1.4], [KERB, 1.7, -1.2]] : [[KERB + 0.4, 0.9, 1.2], [KERB - 0.5, 1.5, 0.7], [KERB + 0.9, -0.2, 1.4]];
      for (const [x, z, turn] of others) stand("walk", { shirt: "#4a4d54", trousers: "#2b2e35" }, x, z, turn);
      return result(stand("walk", own, KERB - 0.2, 0.1, 1.2), [KERB - 0.3, -0.4], { facade: true, reach: 1.25, front: true });
    }
    case "meet":
    case "envelope":
      {
        const payer = stand(shot === "meet" ? "stand" : "reach", victim, KERB, 0.75, Math.PI);
        const envelope = shot === "envelope" ? add(stage, box(0.22, 0.14, 0.02, paint("#e6dcc0")), KERB + 0.12, 1.22, 0.22) : null;
        ownCar(LANE - 0.4, -3.6);
        const suspect = stand(shot === "meet" ? "stand" : "reach", own, KERB - 0.05, -0.5);
        return result(suspect, [KERB - 0.2, -0.3], { front: true, led: envelope ? [suspect, payer, envelope] : [suspect], move: (after, t) => {
          if (!envelope) { suspect.position.z = -0.5 + Math.min(0, after) * 1.2; animate(suspect, t, after < 0 ? "walk" : "argue"); return; }
          const leaving = Math.max(0, after - 1);
          animate(payer, t, after < 0.8 ? "reach" : "stand");
          animate(suspect, t, leaving ? "walk" : "reach");
          suspect.rotation.y = ease(after, 0.9, 1.3, 0, Math.PI);
          suspect.position.z = -0.5 - leaving * 1.3;
          envelope.position.set(KERB + (leaving ? 0.2 : 0.12), leaving ? 0.85 : 1.22, leaving ? suspect.position.z : ease(after, -0.8, 0.6, 0.45, 0.02));
        } });
      }
    case "crowd":
    case "stones":
      for (let i = 0; i < 12; i++) {
        const far = i % 2 === 1;
        stand(random() < 0.6 ? "argue" : "raised", passer(), random() * 5.4 - 0.6, (far ? 2 : -2.4) + random() * 2.4, far ? Math.PI : 0);
      }
      {
        const suspect = stand(shot === "stones" ? "raised" : "argue", own, LANE + 0.6, -0.3);
        const stones = shot === "stones" ? [0, 1, 2].map(() => add(stage, mesh(new THREE.IcosahedronGeometry(0.07), paint("#77726a")), LANE + 0.6, 1.9, 0)) : [];
        return result(suspect, [LANE + 0.6, 0], { reach: 1.35, led: [suspect, ...stones], move: (_, t) => {
          animate(suspect, t);
          stones.forEach((stone, i) => { const f = (t + i * 0.55) % 1.65; stone.visible = f < 1.2; stone.position.set(LANE + 0.6 - f * i * 0.6, 1.9 + 2.6 * f - 3.6 * f * f, f * 6); });
        } });
      }
    case "argument":
      stand("argue", victim, KERB, 0.85, Math.PI);
      return result(stand("argue", own, KERB - 0.05, -0.4), [KERB, 0.1]);
    case "flees":
      some(1, 9, 14);
      return result(stand("run", own, KERB - 0.7, 0.6), [KERB - 0.3, 0.4]);
    case "helped":
      stand("sit", victim, KERB + 0.3, 0.2, -1);
      stand("crouch", second, KERB - 0.5, 0.35, 1.3);
      stand("phone", third, KERB + 0.2, 1.5, 3.4);
      return result(null, [KERB, 0.5]);
    case "officers":
      jeep(LANE - 0.3, -2.4);
      stand("stand", officer, KERB, 0.5, 0.4);
      stand("phone", officer, KERB + 0.9, 1.3, 3.3);
      stand("argue", second, KERB + 0.2, 1.7, 3.2);
      some(2, 5, 12);
      return result(null, [KERB - 0.7, 0], { reach: 1.15, front: true });
    case "scatter":
      jeep(LANE - 1, -4);
      stand("run", officer, LANE, -0.9);
      stand("run", officer, LANE + 1.1, -1.7);
      for (let i = 0; i < 6; i++) stand("run", passer(), random() * 5, 2.6 + random() * 5, random() - 0.5);
      return result(stand("run", own, LANE + 1.2, 1.5), [LANE + 0.9, 0.7], { reach: 1.3, front: true });
    case "call":
      if (leaves === "by car") ownCar(LANE + 0.3, -2.6);
      else if (leaves === "by motorcycle") put(motorcycle(ownVehicle, false), KERB - 1, -1.1);
      some(1, 7, 13);
      return result(stand("phone", own, KERB, 0.4, -0.9), [KERB - 0.2, 0], { front: true });
    case "changed":
      return result(stand("walk", own, KERB + 0.2, 0, -0.7), [KERB, 0], { facade: true });
    case "detained":
      jeep(LANE - 0.2, -2.5);
      stand("stand", officer, KERB - 0.5, -0.15, 0.5);
      stand("stand", officer, KERB + 0.68, 0.3, -0.7);
      return result(stand("held", own, KERB, 0.6, -0.4), [KERB - 0.5, 0], { reach: 1.05, front: true });
    case "move": {
      some(3, 5, 15);
      if (random() < 0.7) put(vehicle("rickshaw", "", night), -LANE, 6 + random() * 5, Math.PI);
      if (leaves === "on foot") return result(stand("walk", own, KERB - 0.4, 0), [KERB - 0.6, 0]);
      const car = leaves === "by car";
      const wheels = car ? ownCar(LANE, 0) : ride(LANE, 0, pillion);
      return result(wheels, [LANE, 0], { ...(car && { label: "Suspect's car", reach: 1.25 }), move: (after) => { wheels.position.z = after * 4.2; } });
    }
    case "street": {
      // An ordinary street, worked out from the time alone, so going back shows what was there before.
      const quiet = hour !== null && hour < 5 ? 0.35 : night ? 0.8 : 1.2;
      type Goer = { o: THREE.Object3D; speed: number; from: number; way: number; gap: number };
      const goers: Goer[] = [];
      const goer = (o: THREE.Object3D, speed: number, way: number, gap: number) => goers.push({ o, speed, way, gap, from: random() * gap });
      for (let i = 0; i < Math.round(9 * quiet); i++) {
        const way = random() < 0.5 ? 1 : -1;
        goer(stand("walk", passer(), (random() < 0.7 ? 1 : -1) * (KERB + (random() - 0.3) * 1.3), 0, way > 0 ? 0 : Math.PI), 1 + random() * 0.5, way, 60 + random() * 50);
      }
      for (let i = 0; i < Math.round(5 * quiet); i++) {
        const way = random() < 0.5 ? 1 : -1, kind = random();
        const o = kind < 0.4 ? add(stage, motorcycle(from(PASSERS), night)) : add(stage, vehicle(kind < 0.7 ? "rickshaw" : "car", from(["#b9bcbf", "#7d2226", "#2d4260", "#d8d8d3"]), night));
        if (kind < 0.4) add(o, person("ride", { ...passer(), helmet: "#26282c" }), 0, -0.02, -0.2);
        o.position.x = way * LANE;
        o.rotation.y = way > 0 ? 0 : Math.PI;
        goer(o, 5 + random() * 3, way, 170 + random() * 160);
      }
      const walkers = goers.map((g) => g.o);
      return result(null, [0, 0], { reach: 2.1, led: walkers, move: (_, t) => {
        for (const { o, speed, from, way, gap } of goers) { const run = (from + t * speed) % gap; o.position.z = way * (run - 34); o.visible = run < 68; animate(o, t * speed); }
      } });
    }
  }
}

/* ------------------------------------------------------------- The street */

type Places = { buildings: number[][]; roads: number[][] };
let places: Promise<Places> | undefined;

function loadPlaces(): Promise<Places> {
  const get = async (name: string) => {
    const res = await fetch(`/geo/${name}.json`);
    if (!res.ok) throw new Error(`${name} answered ${res.status}`);
    return res.json();
  };
  if (!places) {
    places = Promise.all([get("buildings"), get("vidyavihar")]).then(([buildings, { roads }]) => ({ buildings, roads }));
    places.catch(() => { places = undefined; });
  }
  return places;
}

/** Metres east and south of the subject. */
type Flat = { x: number; z: number };

function contains(ring: Flat[], p: Flat): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const a = ring[i], b = ring[j];
    if (a.z > p.z !== b.z > p.z && p.x < ((b.x - a.x) * (p.z - a.z)) / (b.z - a.z) + a.x) inside = !inside;
  }
  return inside;
}

/** Distance from a point to a line between two others. */
function gap(p: Flat, a: Flat, b: Flat): number {
  const dx = b.x - a.x, dz = b.z - a.z, length = dx * dx + dz * dz;
  const t = length ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.z - a.z) * dz) / length)) : 0;
  return Math.hypot(p.x - a.x - dx * t, p.z - a.z - dz * t);
}

/** Whether a building stands on, or within `room` metres of, the line between two points. */
function blocks(ring: Flat[], a: Flat, b: Flat, room: number): boolean {
  for (let i = 0; i <= 8; i++) {
    const p = { x: a.x + ((b.x - a.x) * i) / 8, z: a.z + ((b.z - a.z) * i) / 8 };
    if (contains(ring, p) || ring.some((v, k) => gap(p, v, ring[(k + 1) % ring.length]) < room)) return true;
  }
  return false;
}

function geometryOf(positions: number[], uvs: number[]): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  g.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
  g.computeVertexNormals();
  return g;
}

const FLOOR = 3.2;
const STREET_LEVEL = 3.6;
const WALLS = ["#e8dcc4", "#d9cfc0", "#cfd3d2", "#e3cdb4", "#c9d0c0", "#d8c3ba"];

function building(ring: Flat[], height: number, colour: string, night: boolean): THREE.Group {
  const k = surfaces();
  const g = new THREE.Group();
  const band = (from: number, to: number, map: THREE.Texture, light: THREE.Texture, tint: string, up: number) => {
    const positions: number[] = [], uvs: number[] = [];
    const across = FLOOR * BAYS;
    let run = 0;
    ring.forEach((a, i) => {
      const b = ring[(i + 1) % ring.length];
      const length = Math.hypot(b.x - a.x, b.z - a.z);
      const [u0, u1, v] = [run / across, (run + length) / across, (to - from) / up];
      positions.push(a.x, from, a.z, b.x, from, b.z, b.x, to, b.z, a.x, from, a.z, b.x, to, b.z, a.x, to, a.z);
      uvs.push(u0, 0, u1, 0, u1, v, u0, 0, u1, v, u0, v);
      run += length;
    });
    g.add(mesh(geometryOf(positions, uvs), new THREE.MeshStandardMaterial({ map, color: tint, roughness: 0.95, side: THREE.DoubleSide, emissive: "#fff", emissiveMap: light, emissiveIntensity: night ? 0.75 : 0 })));
  };
  const low = Math.min(STREET_LEVEL, height);
  band(0, low, k.shops, k.shopsLit, "#fff", STREET_LEVEL);
  if (height > low) band(low, height, k.walls, k.wallsLit, colour, FLOOR * BAYS);
  const roof = mesh(new THREE.ShapeGeometry(new THREE.Shape(ring.map((p) => new THREE.Vector2(p.x, -p.z)))), new THREE.MeshStandardMaterial({ color: "#8f8a80", side: THREE.DoubleSide }));
  roof.rotation.x = -Math.PI / 2;
  roof.position.y = height;
  g.add(roof);
  return g;
}

/** Flat strips along lines, `half` metres to each side, at height `y`. */
function strips(lines: Flat[][], half: number, y: number, material: THREE.Material, size: number): THREE.Mesh {
  const positions: number[] = [], uvs: number[] = [];
  const corner = (x: number, z: number) => { positions.push(x, y, z); uvs.push(x / size, z / size); };
  for (const line of lines) {
    for (let i = 1; i < line.length; i++) {
      const [a, b] = [line[i - 1], line[i]];
      const length = Math.hypot(b.x - a.x, b.z - a.z);
      if (!length) continue;
      const nx = (-(b.z - a.z) / length) * half, nz = ((b.x - a.x) / length) * half;
      corner(a.x + nx, a.z + nz); corner(b.x + nx, b.z + nz); corner(b.x - nx, b.z - nz);
      corner(a.x + nx, a.z + nz); corner(b.x - nx, b.z - nz); corner(a.x - nx, a.z - nz);
    }
    // Round joints, so bends have no gaps.
    for (const p of line) {
      for (let i = 0; i < 10; i++) {
        const s = (i / 5) * Math.PI, e = ((i + 1) / 5) * Math.PI;
        corner(p.x, p.z);
        corner(p.x + half * Math.cos(e), p.z + half * Math.sin(e));
        corner(p.x + half * Math.cos(s), p.z + half * Math.sin(s));
      }
    }
  }
  const geometry = geometryOf(positions, uvs);
  // The corners run either way round, but the ground always faces up.
  const normals = geometry.getAttribute("normal");
  for (let i = 0; i < normals.count; i++) normals.setXYZ(i, 0, 1, 0);
  const m = new THREE.Mesh(geometry, material);
  m.receiveShadow = true;
  return m;
}

/** The road under a position, and which way along it a heading runs. */
function roadAt(lines: Flat[][], degrees: number): Flat & { heading: number } {
  const want = (degrees * Math.PI) / 180;
  let best = { away: Infinity, heading: want, x: 0, z: 0 };
  for (const line of lines) {
    for (let i = 1; i < line.length; i++) {
      const [a, b] = [line[i - 1], line[i]];
      const dx = b.x - a.x, dz = b.z - a.z, length = dx * dx + dz * dz;
      if (length < 4) continue;
      const t = Math.max(0, Math.min(1, -(a.x * dx + a.z * dz) / length));
      const x = a.x + dx * t, z = a.z + dz * t;
      let heading = Math.atan2(dx, -dz);
      if (Math.cos(heading - want) < 0) heading += Math.PI;
      // Where roads meet, take the one that fits the direction of travel.
      const away = Math.hypot(x, z) + (1 - Math.cos(heading - want)) * 6;
      if (away < best.away) best = { away, heading, x, z };
    }
  }
  return best;
}

/* ------------------------------------------------------------- The picture */

function light(scene: THREE.Scene, hour: number, night: boolean, base: Flat, focus: Flat, lamps: Flat[]) {
  const low = !night && (hour < 7.5 || hour > 17.2);
  const sky = night ? "#0c1017" : low ? "#c9b79f" : "#b9c5cc";
  scene.background = new THREE.Color(sky);
  scene.fog = new THREE.Fog(sky, night ? 14 : 40, night ? 95 : 190);
  scene.add(new THREE.HemisphereLight(night ? "#5a6e92" : "#dfe9f2", night ? "#2a241c" : "#8b7f6c", night ? 0.75 : 1.5));
  const sun = new THREE.DirectionalLight(night ? "#8fa4cc" : low ? "#ffc98a" : "#fff3df", night ? 0.35 : low ? 2.4 : 3);
  const turn = ((hour - 12) / 6) * (Math.PI / 2) * 0.92;
  sun.position.set(base.x - Math.sin(turn) * 60, Math.max(16, Math.cos(turn) * 70), base.z + 28);
  sun.target.position.set(base.x, 0, base.z);
  sun.castShadow = !night;
  sun.shadow.mapSize.set(2048, 2048);
  Object.assign(sun.shadow.camera, { left: -34, right: 34, top: 34, bottom: -34, near: 1, far: 190 });
  sun.shadow.bias = -0.0006;
  sun.shadow.normalBias = 0.03;
  scene.add(sun, sun.target);
  if (!night) return;
  lamps.slice(0, 4).forEach((p, i) => {
    const spot = new THREE.SpotLight("#ffd79a", i ? 240 : 170, 34, 1.05, 0.75, 1.7);
    spot.position.set(p.x, 7, p.z);
    spot.target.position.set(i ? p.x : focus.x, 0, i ? p.z : focus.z);
    spot.castShadow = i === 0;
    spot.shadow.mapSize.set(1024, 1024);
    spot.shadow.bias = -0.0008;
    spot.shadow.normalBias = 0.03;
    scene.add(spot, spot.target);
  });
}

let renderer: THREE.WebGLRenderer | null = null;

type Built = { night: boolean; random: () => number; players: Cast; /** Draws the moment `seconds` into the clip. */ shoot: (seconds: number) => HTMLCanvasElement; outline: () => Edges | null; strike: () => void };

function build(r: StillRequest, { buildings, roads }: Places): Built {
  const random = seeded(r.id);
  const hour = r.hour ?? 13;
  const night = hour < 6.2 || hour >= 18.6;
  const cos = Math.cos((r.at.lat * Math.PI) / 180);
  const metres = (lng: number, lat: number): Flat => ({ x: (lng - r.at.lng) * cos * 111_195, z: -(lat - r.at.lat) * 111_195 });
  const near = (line: Flat[]) => line.some((p) => Math.hypot(p.x, p.z) < REACH);
  const pairs = (flat: number[], to: (a: number, b: number) => Flat) => Array.from({ length: flat.length / 2 }, (_, i) => to(flat[i * 2], flat[i * 2 + 1]));

  const lines = roads.map((flat) => pairs(flat, metres)).filter(near);
  const rings = buildings.flatMap(([height, ...flat]) => {
    const ring = pairs(flat, (a, b) => metres(ORIGIN.lng + a / 1e6, ORIGIN.lat + b / 1e6));
    return near(ring) ? [{ ring, height, tone: seeded(`${flat[0]}${flat[1]}`)() }] : [];
  });

  // Streets are only on file around Vidyavihar. Elsewhere a camera gets a plain one in front of it.
  if (!lines.some((line) => line.some((p, i) => i > 0 && gap({ x: 0, z: 0 }, line[i - 1], p) < 30))) {
    const way = (r.heading * Math.PI) / 180, side = { x: Math.cos(way) * 5, z: Math.sin(way) * 5 };
    lines.push([-120, 120].map((m) => ({ x: side.x + Math.sin(way) * m, z: side.z - Math.cos(way) * m })));
  }

  const { heading, x, z } = roadAt(lines, r.heading);
  const base = { x, z };
  const ahead = { x: Math.sin(heading), z: -Math.cos(heading) }, left = { x: -Math.cos(heading), z: -Math.sin(heading) };
  const world = (toLeft: number, along: number): Flat => ({ x: base.x + left.x * toLeft + ahead.x * along, z: base.z + left.z * toLeft + ahead.z * along });

  const scene = new THREE.Scene();
  const stage = new THREE.Group();
  const players = cast(stage, r, night, random);

  // A street camera looks from where it stands. Otherwise take the clearest of several places nearby.
  const fixed = r.camera ? metres(r.camera.lng, r.camera.lat) : null;
  if (fixed) {
    // Right under the camera only the tops of heads show, so catch them a few metres further on.
    for (let i = 0; i < 12 && Math.hypot(fixed.x - base.x, fixed.z - base.z) < 9; i++) { base.x += ahead.x; base.z += ahead.z; }
  }
  const focus = world(...players.focus);
  const inTheWay = (p: Flat) => rings.filter(({ ring }) => blocks(ring, p, focus, 0.4)).length;
  const around = [[-5.6, 6.2], [-5.6, -6.2], [-3, 8], [-3, -8], [-7.5, 3], [-7.5, -3]].filter(([, along]) => along > 0 || !players.front)
    .map(([a, b]) => world(players.focus[0] + a * players.reach, players.focus[1] + b * players.reach));
  if (random() < 0.5) around.reverse();
  // From far off a person would be a speck, so a distant camera is drawn as if zoomed in.
  const off = fixed ? Math.hypot(fixed.x - focus.x, fixed.z - focus.z) : 0, zoom = Math.min(1, 20 / (off || 1));
  const eye = fixed ? { x: focus.x + (fixed.x - focus.x) * zoom, z: focus.z + (fixed.z - focus.z) * zoom } : around.reduce((a, b) => (inTheWay(b) < inTheWay(a) ? b : a));

  stage.position.set(base.x, 0, base.z);
  stage.rotation.y = Math.PI - heading;
  scene.add(stage);

  // Ground, pavements and roads.
  const k = surfaces();
  const ground = (map: THREE.Texture) => new THREE.MeshStandardMaterial({ map, roughness: 0.96, side: THREE.DoubleSide });
  const wide = REACH * 1.6;
  scene.add(
    strips([[{ x: -wide, z: 0 }, { x: wide, z: 0 }]], wide, -0.03, ground(k.ground), 7),
    strips(lines, 5.4, 0, ground(k.paving), 5),
    strips(lines, 3.6, 0.03, ground(k.asphalt), 6),
  );
  const dashes = lines.flatMap((line) => line.slice(1).flatMap((b, i) => {
    const a = line[i], length = Math.hypot(b.x - a.x, b.z - a.z);
    const on = (m: number): Flat => ({ x: a.x + ((b.x - a.x) * m) / length, z: a.z + ((b.z - a.z) * m) / length });
    return Array.from({ length: Math.floor(length / 6) }, (_, n) => [on(n * 6 + 1.5), on(n * 6 + 4)]);
  }));
  if (dashes.length) scene.add(strips(dashes, 0.06, 0.045, new THREE.MeshStandardMaterial({ color: "#bdbab0", side: THREE.DoubleSide }), 4));

  // Buildings. One in the way is left out, because a real camera would not be put behind it.
  for (const { ring, height, tone } of rings) {
    if (blocks(ring, eye, focus, 1.2) || blocks(ring, world(0, -5), world(KERB + 0.5, 5), 0.6)) continue;
    // The map gives most buildings one default height, so those get a likely one.
    const tall = height > 5 ? height : STREET_LEVEL + (1 + Math.floor(tone * 5)) * FLOOR;
    scene.add(building(ring, tall, WALLS[Math.floor(tone * 997) % WALLS.length], night));
  }
  if (players.facade) {
    const corners = [[2, -7], [2, 7], [9, 7], [9, -7]].map(([a, b]) => world(KERB + a, b));
    scene.add(building(corners, STREET_LEVEL + 2 * FLOOR, WALLS[Math.floor(random() * WALLS.length)], night));
  }

  // Trees, lamps and parked vehicles, clear of the shot.
  const onRoad = (p: Flat) => lines.some((l) => l.some((q, i) => i > 0 && gap(p, l[i - 1], q) < 3.7));
  const clear = (p: Flat, room: number) => gap(p, eye, focus) > room && Math.hypot(p.x - eye.x, p.z - eye.z) > 5 && !rings.some(({ ring }) => contains(ring, p));
  /** Branches reach far out, and near the camera they would cover everything. */
  const treeRoom = (p: Flat) => clear(p, 4.5) && Math.hypot(p.x - eye.x, p.z - eye.z) > 9;
  const place = (o: THREE.Object3D, p: Flat) => { o.position.set(p.x, 0, p.z); o.rotation.y = Math.PI - heading; scene.add(o); };
  for (const along of [-46, -30, -16, 13, 27, 43]) {
    for (const side of [1, -1]) {
      const p = world(side * 5.1, along + random() * 5);
      if (random() < 0.62 && treeRoom(p) && !onRoad(p)) place(tree(random), p);
    }
  }
  // Where the map has no building, a compound wall with planting behind it, as along most of these roads.
  const bare = (p: Flat) => !onRoad(p) && !rings.some(({ ring }) => contains(ring, p) || ring.some((v, i) => gap(p, v, ring[(i + 1) % ring.length]) < 2.5));
  for (const side of [1, -1]) {
    for (let along = -62; along <= 62; along += 4) {
      const p = world(side * 7.4, along);
      const ends = [world(side * 7.4, along - 2), world(side * 7.4, along + 2)];
      if ((players.facade && side > 0 && Math.abs(along) < 10) || !ends.every((e) => bare(e) && !onRoad(e)) || !clear(p, 2.6) || ends.some((e) => gap(e, eye, focus) < 1)) continue;
      const wall = new THREE.Group();
      add(wall, box(0.22, 1.9, 4, paint(random() < 0.5 ? "#b9ae9b" : "#a9a497", 0.95)), 0, 0.95, 0);
      add(wall, box(0.34, 0.1, 4, paint("#8c867a", 0.95)), 0, 1.94, 0);
      place(wall, p);
      const behind = world(side * (10 + random() * 4), along);
      if (random() < 0.55 && treeRoom(behind)) place(tree(random), behind);
    }
  }
  const lamps: Flat[] = [world(players.focus[0] - 3.4, players.focus[1] + 1.5)];
  for (const along of [-34, -9, 11, 36]) {
    const p = world(-4.6, along);
    if (!clear(p, 0.8)) continue;
    const pole = new THREE.Group();
    const metal = paint("#6c7073", 0.5, 0.5);
    add(pole, mesh(new THREE.CylinderGeometry(0.06, 0.09, 6.4, 8), metal), 0, 3.2, 0);
    add(pole, mesh(new THREE.CylinderGeometry(0.04, 0.04, 1.8, 6), metal), 0.85, 6.4, 0).rotation.z = Math.PI / 2;
    add(pole, box(0.5, 0.1, 0.2, new THREE.MeshStandardMaterial({ color: "#e9e4d2", emissive: "#ffdf9e", emissiveIntensity: night ? 6 : 0 })), 1.7, 6.36, 0).castShadow = false;
    place(pole, p);
    lamps.push(world(-2.9, along));
  }
  for (const along of [-15, -21, 15, 22, 29]) {
    const [there, kind, side, colour] = [random() > 0.45, random() < 0.5 ? "rickshaw" as const : "car" as const, random() < 0.5 ? 2.7 : -2.7, Math.floor(random() * 4)];
    const p = world(side, along);
    if (there && gap(p, eye, focus) > 3.4) place(vehicle(kind, ["#b9bcbf", "#7d2226", "#2d4260", "#d8d8d3"][colour], false), p);
  }
  light(scene, hour, night, base, focus, lamps);

  // Zoomed so people are about the same size from any distance.
  const away = Math.hypot(eye.x - focus.x, eye.z - focus.z, 3);
  const angle = (2 * Math.atan((2.7 * players.reach) / away) * 180) / Math.PI;
  const camera = new THREE.PerspectiveCamera(Math.min(62, Math.max(17, angle)), WIDTH / HEIGHT, 0.3, 320);
  camera.position.set(eye.x, r.source === "Body camera" ? 2 : fixed ? 5.4 : 3.7, eye.z);
  camera.lookAt(focus.x, 0.95, focus.z);

  if (!renderer) {
    renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
    renderer.shadowMap.enabled = true;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.setSize(WIDTH, HEIGHT, false);
  }
  const stageTo = renderer;
  // Follows the suspect's vehicle, and leans a little towards somebody on foot, as an operator would.
  const wheels = players.suspect && !players.suspect.userData.rig;
  const home = players.suspect?.position.clone();
  const shoot = (seconds: number) => {
    players.act(seconds);
    let [toLeft, along] = players.focus;
    if (players.suspect && home) {
      const share = wheels ? 0.85 : 0.35;
      toLeft += (players.suspect.position.x - home.x) * share;
      along += (players.suspect.position.z - home.z) * share;
    }
    const look = world(toLeft, along);
    camera.lookAt(look.x, 0.95, look.z);
    stageTo.toneMappingExposure = night ? 1.25 : 0.98;
    stageTo.render(scene, camera);
    return stageTo.domElement;
  };
  // Free what was made for this place. The shared textures stay for the next one.
  const strike = () => scene.traverse((o) => {
    if (o instanceof THREE.Mesh) { o.geometry.dispose(); (o.material as THREE.Material).dispose(); }
    if (o instanceof THREE.DirectionalLight || o instanceof THREE.SpotLight) o.dispose();
  });
  return { night, random, players, shoot, strike, outline: () => players.suspect && frame(players.suspect, camera) };
}

function compose(r: StillRequest, places: Places): HTMLCanvasElement {
  const set = build(r, places);
  const picture = set.shoot(CLIP / 2);
  const canvas = finish(picture, r, set.night, set.random, set.outline(), set.players.label);
  set.strike();
  return canvas;
}

export type Film = {
  /** Draws one frame on a canvas of FILM_SIZE. `clock` replaces the time in the stamp. */
  draw: (on: CanvasRenderingContext2D, seconds: number, clock?: string) => void;
  close: () => void;
};
export const FILM_SIZE = [WIDTH, HEIGHT] as const;

let grain: HTMLCanvasElement | null = null;
/** One tile of noise, moved about from frame to frame. */
function noise(): HTMLCanvasElement {
  if (grain) return grain;
  grain = document.createElement("canvas");
  grain.width = grain.height = 256;
  const c = grain.getContext("2d")!, pixels = c.createImageData(256, 256), random = seeded("grain");
  for (let i = 0; i < pixels.data.length; i += 4) { const g = random() < 0.5 ? 0 : 255; pixels.data.set([g, g, g, random() * 22], i); }
  c.putImageData(pixels, 0, 0);
  return grain;
}

/** The moving version of a picture. Close it when it is no longer on screen. */
export async function filmFor(request: StillRequest): Promise<Film> {
  const set = build(request, await loadPlaces());
  return {
    draw(on, seconds, clock = request.clock) {
      const picture = set.shoot(seconds);
      on.filter = set.night ? "saturate(0.6) contrast(1.08)" : "saturate(0.8) contrast(1.05)";
      on.drawImage(picture, 0, 0);
      on.filter = "none";
      const [dx, dy] = [Math.random() * 256, Math.random() * 256];
      for (let x = -dx; x < WIDTH; x += 256) for (let y = -dy; y < HEIGHT; y += 256) on.drawImage(noise(), x, y);
      stamp(on, { ...request, clock }, set.outline(), set.players.label, "SIMULATED VIDEO");
    },
    close: set.strike,
  };
}

type Edges = [left: number, top: number, right: number, bottom: number];

/** Where an object is in the picture. */
function frame(object: THREE.Object3D, camera: THREE.PerspectiveCamera): Edges | null {
  object.updateWorldMatrix(true, true);
  const b = new THREE.Box3().setFromObject(object, true);
  const e: Edges = [Infinity, Infinity, -Infinity, -Infinity];
  for (const x of [b.min.x, b.max.x]) for (const y of [b.min.y, b.max.y]) for (const z of [b.min.z, b.max.z]) {
    const p = new THREE.Vector3(x, y, z).project(camera);
    const px = ((p.x + 1) / 2) * WIDTH, py = ((1 - p.y) / 2) * HEIGHT;
    e[0] = Math.min(e[0], px); e[1] = Math.min(e[1], py); e[2] = Math.max(e[2], px); e[3] = Math.max(e[3], py);
  }
  if (e[2] < 30 || e[0] > WIDTH - 30 || new THREE.Vector3(0, 1, 0).applyMatrix4(object.matrixWorld).project(camera).z > 1) return null;
  return [Math.max(8, e[0] - 4), Math.max(66, e[1] - 4), Math.min(WIDTH - 8, e[2] + 4), Math.min(HEIGHT - 44, e[3] + 4)];
}

/** Adds the camera's softness and grain, the stamp, and the frame around the suspect. */
function finish(source: HTMLCanvasElement, r: StillRequest, night: boolean, random: () => number, suspect: Edges | null, label: string): HTMLCanvasElement {
  const canvas = document.createElement("canvas");
  canvas.width = WIDTH;
  canvas.height = HEIGHT;
  const c = canvas.getContext("2d", { willReadFrequently: true })!;
  c.filter = night ? "blur(0.8px) saturate(0.6) contrast(1.08)" : "blur(0.7px) saturate(0.8) contrast(1.05)";
  c.drawImage(source, 0, 0);
  c.filter = "none";

  const pixels = c.getImageData(0, 0, WIDTH, HEIGHT), d = pixels.data, grain = night ? 26 : 13;
  let s = Math.floor(random() * 1e9) | 1;
  for (let i = 0; i < d.length; i += 4) {
    s ^= s << 13; s ^= s >>> 17; s ^= s << 5;
    const g = ((s & 255) / 255 - 0.5) * grain;
    d[i] += g; d[i + 1] += g; d[i + 2] += g;
  }
  c.putImageData(pixels, 0, 0);
  const shade = c.createRadialGradient(WIDTH / 2, HEIGHT / 2, HEIGHT * 0.45, WIDTH / 2, HEIGHT / 2, WIDTH * 0.62);
  shade.addColorStop(0, "rgba(0,0,0,0)");
  shade.addColorStop(1, "rgba(0,0,0,.42)");
  c.fillStyle = shade;
  c.fillRect(0, 0, WIDTH, HEIGHT);
  stamp(c, r, suspect, label, "SIMULATED IMAGE");
  return canvas;
}

/** The frame around the suspect, and what is written on the picture. */
function stamp(c: CanvasRenderingContext2D, r: StillRequest, suspect: Edges | null, label: string, made: string) {
  c.save();
  if (suspect) {
    const [x0, y0, x1, y1] = suspect, leg = Math.min(20, (x1 - x0) / 3);
    c.strokeStyle = "#ff3b3f";
    c.lineWidth = 3;
    for (const [x, y, dx, dy] of [[x0, y0, 1, 1], [x1, y0, -1, 1], [x0, y1, 1, -1], [x1, y1, -1, -1]]) {
      c.beginPath(); c.moveTo(x + dx * leg, y); c.lineTo(x, y); c.lineTo(x, y + dy * leg); c.stroke();
    }
    c.font = "600 15px sans-serif";
    c.fillStyle = "#d3141c";
    c.fillRect(x0 - 1.5, y0 - 24, c.measureText(label).width + 12, 21);
    c.fillStyle = "#fff";
    c.fillText(label, x0 + 4.5, y0 - 8.5);
  }

  c.font = "600 18px sans-serif";
  c.shadowColor = "rgba(0,0,0,.9)";
  c.shadowBlur = 4;
  c.fillStyle = "#fff";
  c.fillText(r.source, 16, 30);
  c.fillText(r.street.length > 62 ? `${r.street.slice(0, 60)}…` : r.street, 16, HEIGHT - 16);
  c.textAlign = "right";
  c.fillText(`${r.date}  ${r.clock}`, WIDTH - 16, 30);
  c.fillText(made, WIDTH - 16, HEIGHT - 16);
  c.restore();
}

const made = new Map<string, Promise<string>>();
let queue: Promise<unknown> = Promise.resolve();

/** Address of the picture for a step. They are drawn one at a time, so the map stays smooth. */
export function stillFor(request: StillRequest): Promise<string> {
  const known = made.get(request.id);
  if (known) return known;
  const picture = queue.then(async () => {
    const data = await loadPlaces();
    await new Promise((done) => setTimeout(done, 30));
    const canvas = compose(request, data);
    const blob = await new Promise<Blob | null>((done) => canvas.toBlob(done, "image/jpeg", 0.86));
    if (!blob) throw new Error("The picture could not be encoded");
    return URL.createObjectURL(blob);
  });
  made.set(request.id, picture);
  queue = picture.catch(() => { made.delete(request.id); });
  return picture;
}
