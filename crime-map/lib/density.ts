import type { LngLat } from "./geo.ts";

/** Heatmap radius in pixels at each zoom level the map is tuned for. */
export const DENSITY_STOPS: [zoom: number, radius: number][] = [[9, 7], [10, 10], [11, 15], [12, 22], [13, 32], [14, 46], [16, 80]];

/** Height of MapLibre's heatmap kernel at its centre. */
const KERNEL = 0.3989;
/** With fewer incidents than this at the peak, the darkest colour is not used. */
const LEAST_PEAK = 4;

/**
 * Heatmap intensity that puts the densest spot at the top of the colour ramp for one zoom level.
 * Points are counted in cells a third of the radius wide, then smoothed with MapLibre's Gaussian.
 */
export function densityIntensity(points: LngLat[], zoom: number, radius: number): number {
  const cell = radius / 3;
  const scale = (512 * 2 ** zoom) / 360 / cell;
  const cells = new Map<string, number>();
  for (const { lng, lat } of points) {
    const key = `${Math.round(lng * scale)},${Math.round((lat * scale) / Math.cos((lat * Math.PI) / 180))}`;
    cells.set(key, (cells.get(key) ?? 0) + 1);
  }
  let peak = LEAST_PEAK;
  for (const key of cells.keys()) {
    const [x, y] = key.split(",").map(Number);
    let sum = 0;
    for (let i = -3; i <= 3; i++) for (let j = -3; j <= 3; j++) {
      const count = cells.get(`${x + i},${y + j}`);
      if (count) sum += count * Math.exp(-(i * i + j * j) / 2);
    }
    peak = Math.max(peak, sum);
  }
  return 1 / (KERNEL * peak);
}
