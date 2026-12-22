import type { Place } from "./types";

export type LngLat = { lng: number; lat: number };

export type Station = LngLat & {
  name: string;
  phone: string;
  mobile: string;
  /** Empty when the official directory prints an address that is not valid. */
  email: string;
  /** True when the sources for its position disagree or only show it roughly. */
  unverified: boolean;
};

/** public/geo/streets.json. A stretch is [street, area, ward, flat lng/lat list]; -1 means none. */
export type StreetData = {
  streets: string[];
  areas: [string, number, number][];
  wards: string[];
  stretches: [number, number, number, number[]][];
};

const DEGREE = 111_195;

/** Distance in metres. Accurate to well under 1% across a city. */
export function distance(a: LngLat, b: LngLat): number {
  const x = (a.lng - b.lng) * Math.cos((((a.lat + b.lat) / 2) * Math.PI) / 180);
  return Math.hypot(x, a.lat - b.lat) * DEGREE;
}

export function nearestStations(at: LngLat, stations: Station[], count = 3): { station: Station; metres: number }[] {
  return stations
    .map((station) => ({ station, metres: distance(at, station) }))
    .sort((a, b) => a.metres - b.metres)
    .slice(0, count);
}

export const formatDistance = (metres: number) =>
  metres < 1000 ? `${Math.round(metres / 10) * 10} m` : `${(metres / 1000).toFixed(1)} km`;

/** A point further than this from every named street is not given one. */
const STREET_REACH = 50;
const AREA_REACH = 1500;
const CELL = 0.002;

/** Finds the named street, neighbourhood and ward for any point. */
export class Locator {
  readonly data: StreetData;
  private readonly grid = new Map<string, number[]>();

  constructor(data: StreetData) {
    this.data = data;
    data.stretches.forEach(([, , , line], index) => {
      const cells = new Set<string>();
      for (let i = 0; i + 3 < line.length; i += 2) {
        const [x0, x1] = [line[i], line[i + 2]].map((v) => Math.floor(v / CELL)).sort((a, b) => a - b);
        const [y0, y1] = [line[i + 1], line[i + 3]].map((v) => Math.floor(v / CELL)).sort((a, b) => a - b);
        for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) cells.add(`${x},${y}`);
      }
      for (const key of cells) {
        const cell = this.grid.get(key);
        if (cell) cell.push(index);
        else this.grid.set(key, [index]);
      }
    });
  }

  private nearestStretch(at: LngLat, reach: number): { index: number; metres: number } | null {
    const cx = Math.floor(at.lng / CELL);
    const cy = Math.floor(at.lat / CELL);
    let best: { index: number; metres: number } | null = null;
    for (let x = cx - reach; x <= cx + reach; x++) {
      for (let y = cy - reach; y <= cy + reach; y++) {
        for (const index of this.grid.get(`${x},${y}`) ?? []) {
          const metres = distanceToLine(at, this.data.stretches[index][3]);
          if (!best || metres < best.metres) best = { index, metres };
        }
      }
    }
    return best;
  }

  locate(at: LngLat): Place {
    const { streets, areas, wards, stretches } = this.data;
    const near = this.nearestStretch(at, 1);
    if (near && near.metres <= STREET_REACH) {
      const [street, area, ward] = stretches[near.index];
      return { street: streets[street], stretch: near.index, area: areas[area]?.[0] ?? "", ward: wards[ward] };
    }
    let area = "";
    let closest = AREA_REACH;
    for (const [name, lng, lat] of areas) {
      const metres = distance(at, { lng, lat });
      if (metres < closest) { closest = metres; area = name; }
    }
    const wider = near ?? this.nearestStretch(at, 4);
    return { street: "", stretch: null, area, ward: wider ? wards[stretches[wider.index][2]] : "" };
  }
}

function distanceToLine(at: LngLat, line: number[]): number {
  const kx = Math.cos((at.lat * Math.PI) / 180) * DEGREE;
  let best = Infinity;
  for (let i = 0; i + 3 < line.length; i += 2) {
    const ax = (line[i] - at.lng) * kx;
    const ay = (line[i + 1] - at.lat) * DEGREE;
    const dx = (line[i + 2] - line[i]) * kx;
    const dy = (line[i + 3] - line[i + 1]) * DEGREE;
    const length = dx * dx + dy * dy;
    const t = length ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / length)) : 0;
    best = Math.min(best, Math.hypot(ax + t * dx, ay + t * dy));
  }
  return best;
}
