// Refreshes the real cameras in public/geo/cameras.json from OpenStreetMap: npm run cameras
// Placeholder cameras stay, except where a real one now covers the spot.
import { readFile, writeFile } from "node:fs/promises";

const FILE = new URL("../public/geo/cameras.json", import.meta.url);
const CITY = "18.89,72.775,19.272,72.985"; // south, west, north, east
const SERVERS = [
  "https://overpass-api.de/api/interpreter",
  "https://maps.mail.ru/osm/tools/overpass/api/interpreter",
  "https://overpass.private.coffee/api/interpreter",
];
const query = `[out:json][timeout:40];(nwr["man_made"="surveillance"](${CITY});nwr["surveillance:type"="camera"](${CITY}););out center tags;`;

async function mapped() {
  for (const server of SERVERS) {
    try {
      const res = await fetch(server, { method: "POST", headers: { "User-Agent": "map-data-check/1.0" }, body: new URLSearchParams({ data: query }), signal: AbortSignal.timeout(50_000) });
      if (!res.ok) throw new Error(`answered ${res.status}`);
      const { elements, remark } = JSON.parse(await res.text());
      if (remark || !elements?.length) throw new Error(remark ?? "gave no cameras");
      return elements;
    } catch (e) {
      console.warn(`${new URL(server).host}: ${e.message}`);
    }
  }
  throw new Error("No OpenStreetMap server answered. The camera file is unchanged.");
}

const metres = (a, b) => Math.hypot((a.lng - b.lng) * Math.cos((a.lat * Math.PI) / 180), a.lat - b.lat) * 111_195;

const real = (await mapped())
  .filter((x) => !x.tags["surveillance:type"] || x.tags["surveillance:type"] === "camera")
  .sort((a, b) => a.id - b.id)
  .map((x, i) => {
    const t = x.tags;
    const bearing = /^\d+(\.\d+)?$/.test(t["camera:direction"] ?? t.direction ?? "") ? Math.round(+(t["camera:direction"] ?? t.direction)) % 360 : undefined;
    return {
      id: `OSM-${String(i + 1).padStart(3, "0")}`,
      lng: +(x.lon ?? x.center.lon).toFixed(6),
      lat: +(x.lat ?? x.center.lat).toFixed(6),
      bearing,
      osm: `${x.type}/${x.id}`,
      type: t["camera:type"],
      mount: t["camera:mount"],
      operator: t.operator,
      indoor: t.surveillance === "indoor" || undefined,
    };
  });
const placeholders = JSON.parse(await readFile(FILE, "utf8")).filter((c) => !c.osm && real.every((r) => metres(r, c) > 120));
await writeFile(FILE, JSON.stringify([...real, ...placeholders]));
console.log(`${real.length} cameras from OpenStreetMap, ${placeholders.length} placeholders.`);
