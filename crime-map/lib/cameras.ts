import type { LngLat } from "./geo.ts";

/** public/geo/cameras.json. `npm run cameras` refreshes the real ones from OpenStreetMap. */
export type Camera = LngLat & {
  id: string;
  /** Direction it faces, in degrees from north, when known. */
  bearing?: number;
  /** Placeholders only: nobody publishes whether a real camera is working. */
  online?: boolean;
  /** OpenStreetMap record, such as "node/123". Only real cameras have one. */
  osm?: string;
  /** What the OpenStreetMap record says, when it says it. */
  type?: string;
  mount?: string;
  operator?: string;
  indoor?: boolean;
};

const REACH = 55;
const SPREAD = 32;

/** The patch of street a camera looks at, as a ring of longitude, latitude pairs. */
export function viewOf(camera: Camera, bearing: number): [number, number][] {
  const point = (degrees: number): [number, number] => {
    const angle = (degrees * Math.PI) / 180;
    const up = REACH / 111_195;
    return [camera.lng + (up * Math.sin(angle)) / Math.cos((camera.lat * Math.PI) / 180), camera.lat + up * Math.cos(angle)];
  };
  const edge = Array.from({ length: 9 }, (_, i) => point(bearing - SPREAD + (i * SPREAD) / 4));
  return [[camera.lng, camera.lat], ...edge, [camera.lng, camera.lat]];
}
