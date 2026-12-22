"use client";

import { useEffect, useRef, useState } from "react";
import * as maplibregl from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import { blackAndWhite } from "@/lib/basemap";
import { ALERT, MAP_STYLE } from "@/lib/config";
import type { Case, EngineCamera } from "@/lib/engine";
import { pinchToZoom } from "@/lib/pinch";

maplibregl.setWorkerUrl(new URL("maplibre-gl/dist/maplibre-gl-worker.mjs", import.meta.url).toString());

type Props = { cameras: EngineCamera[]; names: Record<string, string>; cases: Case[]; t: number };

/** Where the demo's cameras stand, and where the people being followed are. */
export default function DemoMap({ cameras, names, cases, t }: Props) {
  const container = useRef<HTMLDivElement>(null);
  const [map, setMap] = useState<maplibregl.Map | null>(null);
  const [failed, setFailed] = useState(false);
  const places = cameras.map((c) => `${c.id},${c.lon},${c.lat}`).join(" ");
  const label = useRef(names);

  useEffect(() => {
    const at = places.split(" ").map((p) => p.split(",")).map(([id, lon, lat]) => ({ id, at: [+lon, +lat] as [number, number] }));
    const bounds = at.reduce((b, c) => b.extend(c.at), new maplibregl.LngLatBounds(at[0].at, at[0].at));
    let m: maplibregl.Map;
    try {
      m = new maplibregl.Map({ container: container.current!, style: MAP_STYLE, transformStyle: (_, next) => blackAndWhite(next), bounds, fitBoundsOptions: { padding: 48 }, dragRotate: false, pitchWithRotate: false, attributionControl: { compact: true } });
    } catch {
      queueMicrotask(() => setFailed(true));
      return;
    }
    pinchToZoom(m);
    for (const c of at) {
      // Cameras can stand a few metres apart, so labels point away from the nearest neighbour.
      const near = at.filter((o) => o !== c).sort((a, b) => Math.hypot(a.at[0] - c.at[0], a.at[1] - c.at[1]) - Math.hypot(b.at[0] - c.at[0], b.at[1] - c.at[1]))[0];
      const el = document.createElement("div");
      el.className = "demo-cam";
      el.textContent = label.current[c.id] ?? c.id;
      new maplibregl.Marker({ element: el, anchor: near && near.at[0] > c.at[0] ? "right" : "left" }).setLngLat(c.at).addTo(m);
    }
    queueMicrotask(() => setMap(m));
    return () => { setMap(null); m.remove(); };
  }, [places]);

  useEffect(() => {
    if (!map) return;
    const markers = cases.filter((c) => c.status === "tracking" && c.where).map((c) => {
      const el = document.createElement("div");
      el.className = "suspect"; // the same red dot as on the crime map
      el.style.opacity = t - c.where!.t > 2 ? "0.5" : "1";
      const tag = document.createElement("span");
      tag.textContent = `Case ${c.id}`;
      el.append(tag);
      return new maplibregl.Marker({ element: el }).setLngLat([c.where!.lon, c.where!.lat]).addTo(map);
    });
    return () => markers.forEach((m) => m.remove());
  }, [map, cases, t]);

  return failed ? <p className="p-4 muted">The map needs WebGL, which this browser does not have.</p> : <div ref={container} className="map-canvas" style={{ ["--alert" as string]: ALERT }} />;
}
