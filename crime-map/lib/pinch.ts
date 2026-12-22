import type { Map } from "maplibre-gl";

/** Safari's own trackpad event. Other browsers send a pinch as a wheel event with Ctrl, which the map already understands. */
type Gesture = Event & { scale: number; clientX: number; clientY: number };

/** Pinching on a trackpad zooms the map about as far as the fingers move, in Safari too. */
export function pinchToZoom(m: Map) {
  // On a touch screen the map follows the fingers itself.
  if (window.matchMedia("(pointer: coarse)").matches) return;
  const box = m.getCanvasContainer();
  box.addEventListener("wheel", (e) => {
    // The map's own speeds are made for scrolling, and leave a pinch far behind the fingers.
    m.scrollZoom.setZoomRate(e.ctrlKey ? 1 / 50 : 1 / 100);
    m.scrollZoom.setWheelZoomRate(e.ctrlKey ? 1 / 50 : 1 / 450);
  }, { capture: true, passive: true });
  let from = 0;
  box.addEventListener("gesturestart", (e) => { e.preventDefault(); from = m.getZoom(); });
  box.addEventListener("gesturechange", (event) => {
    const e = event as Gesture;
    e.preventDefault();
    const { left, top } = box.getBoundingClientRect();
    m.zoomTo(from + Math.log2(e.scale), { around: m.unproject([e.clientX - left, e.clientY - top]), duration: 0 });
  });
}
