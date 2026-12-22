import type { Camera } from "./cameras.ts";
import type { StillRequest } from "./still.ts";

const LOOK = { shirt: "", trousers: "", changed: "", changes: false, vehicle: "", vehicleKind: "" };
const day = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short" });

/** The ordinary street in front of a camera. Its film is a function of the time alone, so going back shows the same thing again. */
export function cameraShot(camera: Camera, street: string, when: Date): StillRequest {
  const heading = camera.bearing ?? 0;
  const angle = (heading * Math.PI) / 180, up = 16 / 111_195;
  return {
    shot: "street", source: `Camera ${camera.id}`, camera: { lng: camera.lng, lat: camera.lat }, heading, leaves: "on foot", pillion: false, changed: false,
    id: `camera:${camera.id}`, at: { lng: camera.lng + (up * Math.sin(angle)) / Math.cos((camera.lat * Math.PI) / 180), lat: camera.lat + up * Math.cos(angle) },
    street, look: LOOK, date: day.format(when), clock: "", hour: when.getHours() + when.getMinutes() / 60,
  };
}
