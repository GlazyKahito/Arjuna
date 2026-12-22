"use client";

import { useEffect, useRef, useState } from "react";
import * as maplibregl from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import { blackAndWhite } from "@/lib/basemap";
import type { Camera } from "@/lib/cameras";
import { ALERT, MAP_BOUNDS, MAP_STYLE } from "@/lib/config";
import type { Prediction, Seen } from "@/lib/engine";
import { pinchToZoom } from "@/lib/pinch";

maplibregl.setWorkerUrl(new URL("maplibre-gl/dist/maplibre-gl-worker.mjs", import.meta.url).toString());

type Props = { cameras: Camera[]; seen: Seen[]; result: Prediction | null; onPick: (cam: string) => void };
const collect = (features: GeoJSON.Feature[]): GeoJSON.FeatureCollection => ({ type: "FeatureCollection", features });
const line = (coordinates: [number, number][]): GeoJSON.Feature => ({ type: "Feature", properties: {}, geometry: { type: "LineString", coordinates } });
const point = (coordinates: [number, number], properties: GeoJSON.GeoJsonProperties = {}): GeoJSON.Feature => ({ type: "Feature", properties, geometry: { type: "Point", coordinates } });

/** All cameras as dots, where they may be now in red, and the next cameras numbered. */
export default function PredictorMap({ cameras, seen, result, onPick }: Props) {
  const container = useRef<HTMLDivElement>(null);
  const [map, setMap] = useState<maplibregl.Map | null>(null);
  const [failed, setFailed] = useState(false);
  const pick = useRef(onPick);
  useEffect(() => { pick.current = onPick; }, [onPick]);

  useEffect(() => {
    let m: maplibregl.Map;
    try {
      m = new maplibregl.Map({ container: container.current!, style: MAP_STYLE, transformStyle: (_, next) => blackAndWhite(next), bounds: MAP_BOUNDS, dragRotate: false, pitchWithRotate: false, attributionControl: { compact: true } });
    } catch {
      queueMicrotask(() => setFailed(true));
      return;
    }
    pinchToZoom(m);
    m.addControl(new maplibregl.NavigationControl({ showCompass: false }), "bottom-right");
    m.on("load", () => {
      for (const id of ["area", "trail", "cams"]) m.addSource(id, { type: "geojson", data: collect([]) });
      const label = m.getStyle().layers.find((l) => l.type === "symbol" && l.layout?.["text-field"])?.id;
      m.addLayer({ id: "area", type: "circle", source: "area", paint: { "circle-color": ALERT, "circle-opacity": ["get", "shade"], "circle-blur": 0.6, "circle-radius": ["interpolate", ["exponential", 2], ["zoom"], 12, 3, 17, 40] } }, label);
      m.addLayer({ id: "trail", type: "line", source: "trail", layout: { "line-cap": "round", "line-join": "round" }, paint: { "line-color": ALERT, "line-width": 4, "line-dasharray": [0, 2] } });
      m.addLayer({ id: "cams", type: "circle", source: "cams", paint: { "circle-color": ["case", ["get", "off"], "#a3a3a3", "#171717"], "circle-radius": ["interpolate", ["linear"], ["zoom"], 12, 3.5, 16, 8], "circle-stroke-color": "#fff", "circle-stroke-width": 1.5 } });
      m.on("click", (e) => {
        const box: [maplibregl.PointLike, maplibregl.PointLike] = [[e.point.x - 10, e.point.y - 10], [e.point.x + 10, e.point.y + 10]];
        const near = m.queryRenderedFeatures(box, { layers: ["cams"] }).filter((f) => !f.properties.off)
          .map((f) => ({ id: String(f.properties.id), at: m.project((f.geometry as GeoJSON.Point).coordinates as [number, number]) }))
          .sort((a, b) => a.at.dist(e.point) - b.at.dist(e.point))[0];
        if (near) pick.current(near.id);
      });
      m.on("mouseenter", "cams", () => { m.getCanvas().style.cursor = "pointer"; });
      m.on("mouseleave", "cams", () => { m.getCanvas().style.cursor = ""; });
      setMap(m);
    });
    return () => { setMap(null); m.remove(); };
  }, []);

  useEffect(() => {
    if (!map) return;
    const set = (id: string, features: GeoJSON.Feature[]) => (map.getSource(id) as maplibregl.GeoJSONSource).setData(collect(features));
    set("cams", cameras.map((c) => point([c.lng, c.lat], { id: c.id, off: c.online === false })));
    const most = Math.max(...(result?.area ?? []).map(([, , w]) => w), 1e-9);
    set("area", (result?.area ?? []).map(([lng, lat, w]) => point([lng, lat], { shade: 0.1 + 0.4 * Math.sqrt(w / most) })));
    set("trail", (result?.trail ?? []).filter((way) => way.length > 1).map(line));
    const at = Object.fromEntries(cameras.map((c) => [c.id, [c.lng, c.lat] as [number, number]]));
    const put = (className: string, text: string, where: [number, number]) => {
      const el = document.createElement("div");
      el.className = className;
      el.textContent = text;
      return new maplibregl.Marker({ element: el }).setLngLat(where).addTo(map);
    };
    const last = seen.at(-1);
    const markers = [
      ...(result?.cameras ?? []).slice(0, 5).filter((c) => at[c.id] && c.id !== last?.cam).map((c) => put("next-cam", String(result!.cameras.indexOf(c) + 1), at[c.id])),
      ...(last && at[last.cam] ? [put("next-cam last", "Last seen", at[last.cam])] : []),
    ];
    return () => markers.forEach((m) => m.remove());
  }, [map, cameras, seen, result]);

  const last = seen.at(-1)?.cam;
  useEffect(() => {
    const c = cameras.find((v) => v.id === last);
    if (map && c && !map.getBounds().contains([c.lng, c.lat])) map.easeTo({ center: [c.lng, c.lat] });
  }, [map, cameras, last]);

  return failed ? <p className="p-4 muted">The map needs WebGL, which this browser does not have.</p> : <div ref={container} className="map-canvas" />;
}
