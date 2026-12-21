"use client";

import { useEffect, useRef, useState } from "react";
import * as maplibregl from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import { blackAndWhite } from "@/lib/basemap";
import { DENSITY_STOPS, densityIntensity } from "@/lib/density";
import { viewOf, type Camera } from "@/lib/cameras";
import { ALERT, GROUPS, HEAT_RAMP, MAP_BOUNDS, MAP_STYLE, STREET_RAMP } from "@/lib/config";
import type { LngLat, Station, StreetData } from "@/lib/geo";
import type { Incident } from "@/lib/types";
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "./ui/empty";

maplibregl.setWorkerUrl(new URL("maplibre-gl/dist/maplibre-gl-worker.mjs", import.meta.url).toString());

export type Bounds = { west: number; south: number; east: number; north: number };
export type MapMode = "incidents" | "heatmap" | "streets";
export type Pin = LngLat & { radius: number };

type Props = {
  incidents: Incident[];
  streets: StreetData;
  /** Incidents on each stretch, by stretch index. */
  stretchCounts: Map<number, number>;
  stations: Station[];
  cameras: Camera[];
  /** Cameras that saw the suspect being replayed. */
  seenBy: string[];
  /** While one suspect's movements are shown, the other incidents are hidden. */
  tracking: boolean;
  /** Leans the map over and raises the buildings. */
  tilted: boolean;
  mode: MapMode;
  /** Points to ring on the map. */
  selected: LngLat[];
  pin: Pin | null;
  /** While true, the next click places the pin. */
  placing: boolean;
  /** The map fills the page, so the wheel always zooms it. */
  wide: boolean;
  /** Area to move to. A new array moves the map; clicks on the map never do. */
  focus: Bounds | null;
  onIncidents: (ids: string[]) => void;
  onStretch: (index: number) => void;
  onStation: (name: string) => void;
  onCamera: (id: string) => void;
  /** The map once it is ready, and null when it goes away. */
  onMap: (map: maplibregl.Map | null) => void;
  onPin: (at: LngLat) => void;
  onBounds: (bounds: Bounds) => void;
};

/** From this zoom the map stops merging neighbours and marks each scene. */
const STREET_ZOOM = 14;
/** Real cameras show at every zoom, and so does one that saw the suspect. */
const CAMERAS_NEAR: maplibregl.FilterSpecification = [">=", ["zoom"], ["case", ["any", ["get", "real"], ["get", "seen"]], 11, 15]];
/** Room for the controls that lie over the map. */
const FRAME = { top: 48, right: 36, bottom: 36, left: 24 };
const EMPTY: GeoJSON.FeatureCollection = { type: "FeatureCollection", features: [] };
const collection = (features: GeoJSON.Feature[]): GeoJSON.FeatureCollection => ({ type: "FeatureCollection", features });
const point = (at: LngLat, properties: GeoJSON.GeoJsonProperties = {}): GeoJSON.Feature => ({
  type: "Feature",
  geometry: { type: "Point", coordinates: [at.lng, at.lat] },
  properties,
});
const mapped = (incidents: Incident[]) => incidents.filter((i): i is Incident & LngLat => i.lat !== null && i.lng !== null);

/**
 * One feature per address. Records often share a point exactly; drawn as
 * separate dots, all but the top one would be hidden.
 */
function toPlaces(incidents: Incident[]): { data: GeoJSON.FeatureCollection; ids: Map<string, string[]> } {
  const places = new Map<string, (Incident & LngLat)[]>();
  for (const i of mapped(incidents)) {
    const key = `${i.lng},${i.lat}`;
    const here = places.get(key);
    if (here) here.push(i);
    else places.set(key, [i]);
  }
  const ids = new Map<string, string[]>();
  const features = [...places].map(([key, here]) => {
    ids.set(key, here.map((i) => i.id));
    const counts = Object.fromEntries(GROUPS.map((g) => [g.id, here.filter((i) => i.group === g.id).length]));
    return point(here[0], { ...counts, key, total: here.length, group: here[0].group });
  });
  return { data: collection(features), ids };
}

function toStretches(streets: StreetData, counts: Map<number, number>): GeoJSON.FeatureCollection {
  return collection(
    [...counts].map(([index, count]) => {
      const flat = streets.stretches[index][3];
      const coordinates = Array.from({ length: flat.length / 2 }, (_, i) => [flat[i * 2], flat[i * 2 + 1]]);
      return { type: "Feature", geometry: { type: "LineString", coordinates }, properties: { index, count } };
    }),
  );
}

function circle(pin: Pin): GeoJSON.Feature {
  const dy = pin.radius / 111_195;
  const dx = dy / Math.cos((pin.lat * Math.PI) / 180);
  const ring = Array.from({ length: 65 }, (_, i) => {
    const angle = (i / 64) * 2 * Math.PI;
    return [pin.lng + dx * Math.cos(angle), pin.lat + dy * Math.sin(angle)];
  });
  return { type: "Feature", geometry: { type: "Polygon", coordinates: [ring] }, properties: {} };
}

/** Spreads the colour ramp over the data, so the densest spot is darkest at every zoom level. */
function densityScale(points: LngLat[]): maplibregl.ExpressionSpecification {
  const stops = DENSITY_STOPS.flatMap(([zoom, radius]) => [zoom, densityIntensity(points, zoom, radius)]);
  return ["interpolate", ["linear"], ["zoom"], ...stops] as maplibregl.ExpressionSpecification;
}

/** Colour by count, stretched so the busiest street in view of the filters is darkest. */
export function streetSteps(max: number): number[] {
  return [...new Set(STREET_RAMP.map((_, i) => 1 + Math.ceil((i * (max - 1)) / (STREET_RAMP.length - 1))))];
}

function streetColour(max: number): maplibregl.ExpressionSpecification | string {
  const steps = streetSteps(max);
  if (steps.length === 1) return STREET_RAMP[2];
  const colour = (i: number) => STREET_RAMP[Math.round((i * (STREET_RAMP.length - 1)) / (steps.length - 1))];
  return ["step", ["get", "count"], colour(0), ...steps.slice(1).flatMap((s, i) => [s, colour(i + 1)])] as unknown as maplibregl.ExpressionSpecification;
}

/** A navy shield, drawn here so it needs no image file. */
function shield(): ImageData {
  const size = 48;
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = size;
  const c = canvas.getContext("2d")!;
  c.beginPath();
  c.moveTo(24, 3);
  c.lineTo(42, 9);
  c.lineTo(42, 24);
  c.quadraticCurveTo(41, 38, 24, 45);
  c.quadraticCurveTo(7, 38, 6, 24);
  c.lineTo(6, 9);
  c.closePath();
  c.fillStyle = "#0d0d0d";
  c.fill();
  c.lineWidth = 4;
  c.strokeStyle = "#fff";
  c.stroke();
  c.beginPath();
  for (let i = 0; i < 10; i++) {
    const r = i % 2 ? 4.5 : 11;
    const a = (i * Math.PI) / 5 - Math.PI / 2;
    c.lineTo(24 + r * Math.cos(a), 23 + r * Math.sin(a));
  }
  c.closePath();
  c.fillStyle = "#fff";
  c.fill();
  return c.getImageData(0, 0, size, size);
}

/** A red cross with a white edge: a crime scene. */
function cross(): ImageData {
  const size = 48;
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = size;
  const c = canvas.getContext("2d")!;
  c.lineCap = "round";
  for (const [width, colour] of [[17, "#fff"], [9, ALERT]] as const) {
    c.lineWidth = width;
    c.strokeStyle = colour;
    c.beginPath();
    c.moveTo(11, 11); c.lineTo(37, 37);
    c.moveTo(37, 11); c.lineTo(11, 37);
    c.stroke();
  }
  return c.getImageData(0, 0, size, size);
}

/** A camera badge: filled when it is a real one, outlined when it is a placeholder. */
function cameraBadge(fill: string, ink: string, off = false): ImageData {
  const size = 44;
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = size;
  const c = canvas.getContext("2d")!;
  c.beginPath();
  c.roundRect(3, 3, 38, 38, 9);
  c.fillStyle = fill;
  c.fill();
  c.lineWidth = 3;
  c.strokeStyle = fill === "#fff" ? ink : "#fff";
  c.stroke();
  c.fillStyle = ink;
  c.beginPath();
  c.roundRect(10, 15, 15, 14, 3);
  c.moveTo(27, 20); c.lineTo(34, 15); c.lineTo(34, 29); c.lineTo(27, 24);
  c.closePath();
  c.fill();
  if (off) {
    c.lineWidth = 4;
    c.strokeStyle = ink;
    c.beginPath(); c.moveTo(10, 34); c.lineTo(34, 10); c.stroke();
  }
  return c.getImageData(0, 0, size, size);
}

/** A cluster: a red ring with the total in the middle. The split by crime group is in its label. */
function clusterElement(counts: number[], action: string, onOpen: () => void): HTMLButtonElement {
  const total = counts.reduce((a, b) => a + b, 0);
  const size = Math.round(Math.min(56, 26 + Math.sqrt(total) * 1.3));
  const c = size / 2;

  const button = document.createElement("button");
  button.type = "button";
  button.className = "cluster";
  button.setAttribute(
    "aria-label",
    `${total} incidents: ${GROUPS.map((g, i) => `${counts[i]} ${g.label.toLowerCase()}`).join(", ")}. ${action}.`,
  );
  button.title = GROUPS.map((g, i) => `${g.label}: ${counts[i].toLocaleString("en")}`).join("\n");
  const label = total >= 10_000 ? `${Math.round(total / 1000)}K` : total.toLocaleString("en");
  // Only numbers and our own colour go into this markup, never source text.
  button.innerHTML = `<svg width="${size}" height="${size}" viewBox="0 0 ${size} ${size}" aria-hidden="true"><circle cx="${c}" cy="${c}" r="${c}" fill="#fff"/><circle cx="${c}" cy="${c}" r="${c - 3}" fill="none" stroke="${ALERT}" stroke-width="2.5"/><text x="${c}" y="${c}" dy="0.35em" text-anchor="middle">${label}</text></svg>`;
  button.addEventListener("click", (e) => { e.stopPropagation(); onOpen(); });
  return button;
}

export default function CrimeMap(props: Props) {
  const { incidents, streets, stretchCounts, stations, cameras, seenBy, tracking, tilted, mode, selected, pin, placing, wide, focus } = props;
  const container = useRef<HTMLDivElement>(null);
  const [map, setMap] = useState<maplibregl.Map | null>(null);
  const [failed, setFailed] = useState(false);
  const live = useRef(props);
  const placeIds = useRef(new Map<string, string[]>());

  useEffect(() => { live.current = props; });

  useEffect(() => {
    const touch = window.matchMedia("(pointer: coarse)").matches;
    let m: maplibregl.Map;
    try {
      m = new maplibregl.Map({
        container: container.current!,
        style: MAP_STYLE,
        transformStyle: (_, next) => blackAndWhite(next),
        bounds: MAP_BOUNDS,
        dragRotate: false,
        pitchWithRotate: false,
        attributionControl: { compact: false, customAttribution: "Wards: DataMeet" },
        // The map sits on a page that scrolls. One finger moves the page, two move the map.
        cooperativeGestures: touch,
      });
    } catch {
      // WebGL is unavailable. Reported on the next tick to keep the effect pure.
      queueMicrotask(() => setFailed(true));
      return;
    }
    m.touchZoomRotate.disableRotation();
    m.addControl(new maplibregl.NavigationControl({ showCompass: false }), "top-right");

    // The wheel belongs to the page until someone clicks the map.
    const box = m.getContainer();
    const hold = () => m.scrollZoom.enable();
    const release = () => { if (!live.current.wide) m.scrollZoom.disable(); };
    release();
    box.addEventListener("pointerdown", hold);
    box.addEventListener("pointerleave", release);

    let loaded = false;
    m.on("error", (e) => {
      console.error("Map error:", e.error);
      if (!loaded) setFailed(true);
    });

    const report = () => {
      const b = m.getBounds();
      live.current.onBounds({ west: b.getWest(), south: b.getSouth(), east: b.getEast(), north: b.getNorth() });
    };

    const markers = new Map<string, maplibregl.Marker>();
    const drawClusters = () => {
      const street = m.getZoom() >= STREET_ZOOM;
      const sourceId = street ? "places" : "incidents";
      if (!m.getSource(sourceId) || !m.isSourceLoaded(sourceId)) return;
      const keep = new Set<string>();
      if (live.current.mode === "incidents" && !live.current.tracking) {
        for (const f of m.querySourceFeatures(sourceId)) {
          if (street ? f.properties.total < 2 : !f.properties.cluster) continue;
          const id = (street ? f.properties.key : f.properties.cluster_id) as string | number;
          const counts = GROUPS.map((g) => f.properties[g.id] as number);
          // Ids are reused when the data changes, so the counts are part of the key.
          const key = `${id}:${counts.join("-")}`;
          keep.add(key);
          if (markers.has(key)) continue;
          const at = (f.geometry as GeoJSON.Point).coordinates as [number, number];
          const element = clusterElement(counts, street ? "Show details" : "Zoom in", async () => {
            if (live.current.placing) { live.current.onPin({ lng: at[0], lat: at[1] }); return; }
            if (street) { live.current.onIncidents(placeIds.current.get(String(id)) ?? []); return; }
            const source = m.getSource("incidents") as maplibregl.GeoJSONSource;
            m.easeTo({ center: at, zoom: (await source.getClusterExpansionZoom(Number(id))) + 0.3 });
          });
          markers.set(key, new maplibregl.Marker({ element }).setLngLat(at).addTo(m));
        }
      }
      for (const [key, marker] of markers) {
        if (!keep.has(key)) { marker.remove(); markers.delete(key); }
      }
    };

    m.on("load", () => {
      loaded = true;
      // The page may still have been settling when the map was created, so size and frame it again.
      m.resize();
      m.fitBounds(MAP_BOUNDS, { duration: 0, padding: FRAME });
      setFailed(false);
      const firstLabel = m.getStyle().layers.find((l) => l.type === "symbol" && l.layout?.["text-field"])?.id;
      const geojson = (id: string, data: GeoJSON.GeoJSON | string = EMPTY) => m.addSource(id, { type: "geojson", data });
      geojson("wards", `${window.location.origin}/geo/wards.json`);
      for (const id of ["density", "stretches", "places", "stations", "cameras", "views", "pin", "selected", "live-trails", "ahead", "trail", "stops", "scene"]) geojson(id);
      m.addSource("incidents", {
        type: "geojson",
        data: EMPTY,
        cluster: true,
        clusterRadius: 48,
        clusterMaxZoom: STREET_ZOOM - 1,
        clusterProperties: Object.fromEntries(
          GROUPS.map((g) => [g.id, ["+", ["case", ["==", ["get", "group"], g.id], 1, 0]]]),
        ),
      });
      m.addImage("shield", shield(), { pixelRatio: 2 });
      m.addImage("crime-scene", cross(), { pixelRatio: 2 });
      m.addImage("camera-real", cameraBadge("#171717", "#fff"), { pixelRatio: 2 });
      m.addImage("camera-placeholder", cameraBadge("#fff", "#737373"), { pixelRatio: 2 });
      m.addImage("camera-off", cameraBadge("#fff", "#a3a3a3", true), { pixelRatio: 2 });

      // Quietens the base map under the labels, so the incidents carry the colour.
      m.addLayer({ id: "quiet", type: "background", paint: { "background-color": "#fff", "background-opacity": 0 } }, firstLabel);
      m.addLayer(
        { id: "wards", type: "line", source: "wards", paint: { "line-color": "#0d0d0d", "line-opacity": 0.2, "line-width": 1.2, "line-dasharray": [4, 3] } },
        firstLabel,
      );
      m.addLayer(
        {
          id: "density",
          type: "heatmap",
          source: "density",
          layout: { visibility: "none" },
          paint: {
            "heatmap-radius": ["interpolate", ["linear"], ["zoom"], ...DENSITY_STOPS.flat()] as maplibregl.ExpressionSpecification,
            "heatmap-intensity": densityScale([]),
            "heatmap-opacity": ["interpolate", ["linear"], ["zoom"], 11, 0.85, 15, 0.6],
            "heatmap-color": [
              "interpolate", ["linear"], ["heatmap-density"],
              0, "rgba(255,201,194,0)", 0.12, HEAT_RAMP[0], 0.32, HEAT_RAMP[1], 0.55, HEAT_RAMP[2], 0.78, HEAT_RAMP[3], 1, HEAT_RAMP[4],
            ],
          },
        },
        firstLabel,
      );
      m.addLayer(
        {
          id: "stretches-edge", type: "line", source: "stretches",
          layout: { visibility: "none", "line-cap": "round", "line-join": "round" },
          paint: { "line-color": "#fff", "line-width": ["interpolate", ["exponential", 1.4], ["zoom"], 10, 3, 14, 8, 17, 18] },
        },
        firstLabel,
      );
      m.addLayer(
        {
          id: "stretches", type: "line", source: "stretches",
          layout: { visibility: "none", "line-cap": "round", "line-join": "round", "line-sort-key": ["get", "count"] },
          paint: { "line-color": STREET_RAMP[2], "line-width": ["interpolate", ["exponential", 1.4], ["zoom"], 10, 1.8, 14, 5, 17, 13] },
        },
        firstLabel,
      );
      m.addLayer({ id: "pin-area", type: "fill", source: "pin", filter: ["==", ["geometry-type"], "Polygon"], paint: { "fill-color": "#0d0d0d", "fill-opacity": 0.08 } }, firstLabel);
      m.addLayer({ id: "pin-edge", type: "line", source: "pin", filter: ["==", ["geometry-type"], "Polygon"], paint: { "line-color": "#0d0d0d", "line-width": 2 } });

      // Raised buildings, for the tilted view.
      m.addLayer({
        id: "buildings", type: "fill-extrusion", source: "openmaptiles", "source-layer": "building", minzoom: 13,
        layout: { visibility: "none" },
        paint: { "fill-extrusion-color": "#d4d4d4", "fill-extrusion-height": ["coalesce", ["get", "render_height"], 6], "fill-extrusion-base": ["coalesce", ["get", "render_min_height"], 0], "fill-extrusion-opacity": 0.75 },
      }, firstLabel);

      // Movements: round dots on a white bed, so they stay readable over any street.
      const bed: maplibregl.LineLayerSpecification["layout"] = { "line-cap": "round", "line-join": "round" };
      m.addLayer({ id: "live-trails", type: "line", source: "live-trails", layout: bed, paint: { "line-color": ALERT, "line-width": 2.5, "line-dasharray": [0, 2.6], "line-opacity": 0.4 } });
      m.addLayer({ id: "ahead", type: "line", source: "ahead", layout: bed, paint: { "line-color": "#737373", "line-width": 4, "line-dasharray": [0, 2.4], "line-opacity": 0.55 } });
      m.addLayer({ id: "trail-bed", type: "line", source: "trail", layout: bed, paint: { "line-color": "#fff", "line-width": 10, "line-opacity": 0.9 } });
      m.addLayer({ id: "trail", type: "line", source: "trail", layout: bed, paint: { "line-color": ALERT, "line-width": 5, "line-dasharray": [0, 2] } });

      m.addLayer({ id: "views", type: "fill", source: "views", minzoom: 15, paint: { "fill-color": "#171717", "fill-opacity": ["case", ["get", "seen"], 0.3, 0.14] } });
      const scene: maplibregl.SymbolLayerSpecification["layout"] = { "icon-image": "crime-scene", "icon-size": ["interpolate", ["linear"], ["zoom"], 12, 0.34, 14, 0.5, 17, 0.9], "icon-allow-overlap": true, "icon-ignore-placement": true };
      m.addLayer({ id: "points", type: "symbol", source: "incidents", maxzoom: STREET_ZOOM, filter: ["!", ["has", "point_count"]], layout: scene });
      m.addLayer({ id: "places", type: "symbol", source: "places", minzoom: STREET_ZOOM, filter: ["==", ["get", "total"], 1], layout: scene });
      // Close in, the heatmap also shows the incidents that make it up.
      m.addLayer({
        id: "heat-points", type: "symbol", source: "density", minzoom: 14.8, layout: { ...scene, visibility: "none" },
        paint: { "icon-opacity": ["interpolate", ["linear"], ["zoom"], 14.8, 0, 15.4, 1] },
      });
      m.addLayer({
        id: "stretch-count", type: "symbol", source: "stretches", minzoom: 14, filter: [">", ["get", "count"], 1],
        layout: { visibility: "none", "symbol-placement": "line-center", "text-field": ["to-string", ["get", "count"]], "text-font": ["Noto Sans Bold"], "text-size": 14, "text-rotation-alignment": "viewport" },
        paint: { "text-color": STREET_RAMP[4], "text-halo-color": "#fff", "text-halo-width": 3 },
      });
      m.addLayer({
        id: "cameras", type: "symbol", source: "cameras", minzoom: 11,
        layout: {
          "icon-image": ["get", "icon"], "icon-allow-overlap": true, "icon-ignore-placement": true,
          "icon-size": ["interpolate", ["linear"], ["zoom"], 12, ["case", ["get", "real"], 0.4, 0.3], 14.5, ["case", ["get", "real"], 0.62, 0.48], 17, 0.95],
          // Real cameras lie over placeholders.
          "symbol-sort-key": ["case", ["get", "real"], 1, 0],
        },
        paint: { "icon-opacity": ["case", ["get", "dim"], 0.45, 1] },
        // Placeholders would cover the neighbourhood, so they wait until a street fills the screen.
        filter: CAMERAS_NEAR,
      });
      m.addLayer({ id: "cameras-seen", type: "circle", source: "cameras", filter: ["get", "seen"], paint: { "circle-radius": 14, "circle-color": "rgba(0,0,0,0)", "circle-stroke-color": "#171717", "circle-stroke-width": 2.5 } });
      m.addLayer({
        id: "stations", type: "symbol", source: "stations",
        layout: {
          "icon-image": "shield",
          "icon-size": ["interpolate", ["linear"], ["zoom"], 10, 0.44, 12, 0.6, 14.5, 0.9],
          "icon-allow-overlap": true,
          "text-field": ["step", ["zoom"], "", 14, ["concat", ["get", "name"], " police station"]],
          "text-font": ["Noto Sans Bold"], "text-size": 11, "text-anchor": "top", "text-offset": [0, 1.1], "text-optional": true, "text-max-width": 9,
        },
        paint: { "text-color": "#0d0d0d", "text-halo-color": "#fff", "text-halo-width": 1.8 },
      });
      m.addLayer({ id: "pin-point", type: "circle", source: "pin", filter: ["==", ["geometry-type"], "Point"], paint: { "circle-radius": 7, "circle-color": "#0d0d0d", "circle-stroke-color": "#fff", "circle-stroke-width": 3 } });
      m.addLayer({ id: "selected", type: "circle", source: "selected", paint: { "circle-radius": 20, "circle-color": "rgba(0,0,0,0)", "circle-stroke-color": "#0d0d0d", "circle-stroke-width": 3 } });
      m.addLayer({ id: "stops", type: "circle", source: "stops", paint: { "circle-radius": ["case", ["get", "now"], 12, 9.5], "circle-color": ["case", ["get", "now"], ALERT, "#fff"], "circle-stroke-color": ["case", ["get", "reached"], ALERT, "#a3a3a3"], "circle-stroke-width": 2 } });
      m.addLayer({
        id: "stop-numbers", type: "symbol", source: "stops",
        layout: { "text-field": ["to-string", ["get", "n"]], "text-font": ["Noto Sans Bold"], "text-size": 11, "text-allow-overlap": true, "text-ignore-placement": true },
        paint: { "text-color": ["case", ["get", "now"], "#fff", ["get", "reached"], ALERT, "#525252"] },
      });
      m.addLayer({ id: "scene", type: "symbol", source: "scene", layout: { "icon-image": "crime-scene", "icon-size": 1.35, "icon-allow-overlap": true, "icon-ignore-placement": true } });
      setMap(m);
      live.current.onMap(m);
      report();
    });

    const near = (p: maplibregl.Point, layers: string[], reach: number) =>
      m.getLayer("selected") ? m.queryRenderedFeatures([[p.x - reach, p.y - reach], [p.x + reach, p.y + reach]], { layers }) : [];
    m.on("click", (e) => {
      const { placing: isPlacing, tracking: isTracking, onPin, onStation, onCamera, onIncidents, onStretch } = live.current;
      if (isPlacing) { onPin({ lng: e.lngLat.lng, lat: e.lngLat.lat }); return; }
      const spots = near(e.point, ["points", "places", "heat-points"], 8);
      if (spots.length) {
        onIncidents([...new Set(spots.flatMap((f) => placeIds.current.get(f.properties.key) ?? [String(f.properties.id)]))]);
        return;
      }
      const [station] = near(e.point, ["stations"], 2);
      if (station) { onStation(String(station.properties.name)); return; }
      const [camera] = near(e.point, ["cameras"], 3);
      if (camera) { onCamera(String(camera.properties.id)); return; }
      const [stretch] = near(e.point, ["stretches"], 5);
      if (stretch) { onStretch(Number(stretch.properties.index)); return; }
      // A stray click should not end a replay.
      if (!isTracking) onIncidents([]);
    });
    m.on("mousemove", (e) => {
      m.getCanvas().style.cursor = live.current.placing ? "crosshair" : near(e.point, ["points", "places", "heat-points", "stations", "cameras", "stretches"], 5).length ? "pointer" : "";
    });
    m.on("moveend", report);
    m.on("render", drawClusters);

    return () => {
      box.removeEventListener("pointerdown", hold);
      box.removeEventListener("pointerleave", release);
      setMap(null);
      live.current.onMap(null);
      m.remove();
    };
  }, []);

  useEffect(() => {
    if (!map) return;
    const set = (id: string, data: GeoJSON.GeoJSON) => (map.getSource(id) as maplibregl.GeoJSONSource).setData(data);
    const points = collection(mapped(incidents).map((i) => point(i, { id: i.id, group: i.group })));
    set("incidents", points);
    set("density", points);
    const places = toPlaces(incidents);
    placeIds.current = places.ids;
    set("places", places.data);
    set("stretches", toStretches(streets, stretchCounts));
    map.setPaintProperty("density", "heatmap-intensity", densityScale(mapped(incidents)));
    map.setPaintProperty("stretches", "line-color", streetColour(Math.max(1, ...stretchCounts.values())));
  }, [map, incidents, streets, stretchCounts]);

  useEffect(() => {
    (map?.getSource("stations") as maplibregl.GeoJSONSource | undefined)?.setData(collection(stations.map((s) => point(s, { name: s.name }))));
  }, [map, stations]);

  useEffect(() => {
    if (!map) return;
    const seen = new Set(seenBy);
    const set = (id: string, features: GeoJSON.Feature[]) => (map.getSource(id) as maplibregl.GeoJSONSource).setData(collection(features));
    set("cameras", cameras.map((c) => point(c, { id: c.id, real: Boolean(c.osm), seen: seen.has(c.id), dim: tracking && !seen.has(c.id), icon: c.osm ? "camera-real" : c.online === false ? "camera-off" : "camera-placeholder" })));
    set("views", cameras.flatMap((c) => (c.bearing === undefined || c.online === false ? [] : [{ type: "Feature" as const, geometry: { type: "Polygon" as const, coordinates: [viewOf(c, c.bearing)] }, properties: { seen: seen.has(c.id) } }])));
  }, [map, cameras, seenBy, tracking]);

  useEffect(() => {
    if (!map) return;
    map.setLayoutProperty("buildings", "visibility", tilted ? "visible" : "none");
    if (Math.abs(map.getPitch() - (tilted ? 55 : 0)) > 1) map.easeTo({ pitch: tilted ? 55 : 0, bearing: tilted ? -20 : 0, duration: 700 });
  }, [map, tilted]);

  useEffect(() => {
    (map?.getSource("selected") as maplibregl.GeoJSONSource | undefined)?.setData(collection(selected.map((s) => point(s))));
  }, [map, selected]);

  useEffect(() => {
    (map?.getSource("pin") as maplibregl.GeoJSONSource | undefined)?.setData(pin ? collection([circle(pin), point(pin)]) : EMPTY);
  }, [map, pin]);

  useEffect(() => {
    if (!map) return;
    const layers: Record<MapMode, string[]> = { incidents: ["points", "places"], streets: ["stretches-edge", "stretches", "stretch-count"], heatmap: ["density", "heat-points"] };
    for (const [key, ids] of Object.entries(layers)) {
      for (const id of ids) map.setLayoutProperty(id, "visibility", key === mode && !tracking ? "visible" : "none");
    }
    map.triggerRepaint();
  }, [map, mode, tracking]);

  useEffect(() => {
    map?.setPaintProperty("quiet", "background-opacity", mode === "incidents" ? 0 : 0.35);
  }, [map, mode]);

  useEffect(() => {
    if (map) map.getCanvas().style.cursor = placing ? "crosshair" : "";
  }, [map, placing]);

  useEffect(() => {
    if (!map) return;
    if (wide) map.scrollZoom.enable(); else map.scrollZoom.disable();
  }, [map, wide]);

  useEffect(() => {
    if (!map || !focus) return;
    // Opening or closing the details has just changed the width.
    map.resize();
    map.fitBounds([focus.west, focus.south, focus.east, focus.north], { padding: FRAME, maxZoom: 16.5, duration: 900 });
  }, [map, focus]);

  return (
    <>
      <div ref={container} className="map-canvas" role="region" aria-label="Map of incidents. The Table view has the same incidents as text." />
      {failed && (
        <div className="map-message" role="alert">
          <Empty><EmptyHeader><EmptyTitle>The base map did not load</EmptyTitle><EmptyDescription>Check the connection, then reload the page. The Table view still works.</EmptyDescription></EmptyHeader></Empty>
        </div>
      )}
    </>
  );
}
