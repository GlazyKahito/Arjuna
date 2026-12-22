"use client";

import { Marker, type GeoJSONSource, type Map as MapInstance } from "maplibre-gl";
import { Pause, Play, Radio } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { clockAt } from "@/lib/dates";
import type { LngLat } from "@/lib/geo";
import { liveAt, minuteAfter, secondOf, stepAt, trackAt, trackEnd, type Track } from "@/lib/track";
import type { Incident } from "@/lib/types";
import { Button } from "./ui/button";
import { Slider } from "./ui/slider";

/** `from` is the minute to start at. A new object restarts from there. */
export type Playback = { mode: "live" | "playing" | "paused"; from: number };
export type Suspect = { incident: Incident & LngLat; track: Track };

const SPEEDS = [1, 2, 4, 0.5];
/** Live positions run on the page clock, so a suspect is in the same place in every view. */
const liveSeconds = (now: number) => 60 + now / 1000;

const line = (coordinates: [number, number][]): GeoJSON.Feature => ({ type: "Feature", geometry: { type: "LineString", coordinates }, properties: {} });
const collect = (features: GeoJSON.Feature[]): GeoJSON.FeatureCollection => ({ type: "FeatureCollection", features });
const draw = (map: MapInstance, id: string, features: GeoJSON.Feature[]) => (map.getSource(id) as GeoJSONSource).setData(collect(features));
/** False once the map itself has been taken off the page, when its sources are gone too. */
const alive = (map: MapInstance) => map.getCanvas().isConnected;
const calm = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;

function marker(tag: "div" | "button", label: string) {
  const element = document.createElement(tag);
  element.className = "suspect";
  const text = document.createElement("span");
  text.textContent = label;
  element.append(text);
  return { element, text };
}

type PlayerProps = {
  map: MapInstance;
  incident: Incident & LngLat;
  track: Track;
  playback: Playback;
  /** Step now on screen. */
  step: number;
  streetAt: (at: LngLat) => string;
  onPlayback: (next: Playback) => void;
  onStep: (index: number) => void;
  /** Told on every frame how far the clip of the step is, for the footage beside the map. */
  onSecond: (second: number) => void;
};

/** Draws one suspect's movements and plays them back. Give it the incident's id as key. */
export function TrackPlayer({ map, incident, track, playback, step, streetAt, onPlayback, onStep, onSecond }: PlayerProps) {
  const end = trackEnd(track);
  const canLive = track.live.length > 0;
  const { mode } = playback;
  const [speed, setSpeed] = useState(1);
  const [shown, setShown] = useState(playback.from);
  const [where, setWhere] = useState("");
  const minute = useRef(playback.from);
  const suspect = useRef<{ marker: Marker; text: HTMLElement; element: HTMLElement } | null>(null);
  const latest = useRef({ onPlayback, onStep, onSecond, streetAt });
  useEffect(() => { latest.current = { onPlayback, onStep, onSecond, streetAt }; });

  useEffect(() => {
    const { element, text } = marker("div", "");
    suspect.current = { marker: new Marker({ element }).setLngLat([incident.lng, incident.lat]).addTo(map), text, element };
    draw(map, "scene", [{ type: "Feature", geometry: { type: "Point", coordinates: [incident.lng, incident.lat] }, properties: { label: `${clockAt(incident.time, 0)} ${incident.offence}` } }]);
    // The details have just taken some of the map's width.
    map.resize();
    const now = liveAt(track, liveSeconds(performance.now()));
    const box = [...track.points.map(([lng, lat]) => [lng, lat]), ...(now?.done ?? [])].reduce(([w, s, e, n], [lng, lat]) => [Math.min(w, lng), Math.min(s, lat), Math.max(e, lng), Math.max(n, lat)], [Infinity, Infinity, -Infinity, -Infinity]);
    map.fitBounds(box as [number, number, number, number], { padding: { top: 84, right: 64, bottom: 128, left: 64 }, maxZoom: 16.5, duration: calm() ? 0 : 900 });
    return () => {
      suspect.current?.marker.remove();
      if (alive(map)) for (const id of ["scene", "trail", "ahead", "stops"]) draw(map, id, []);
    };
  }, [map, incident, track]);

  // Numbered stops along the way. The ones still to come are faint.
  useEffect(() => {
    draw(map, "stops", track.events.flatMap((e, i) =>
      e.at.lng === incident.lng && e.at.lat === incident.lat ? [] : [{ type: "Feature" as const, geometry: { type: "Point" as const, coordinates: [e.at.lng, e.at.lat] }, properties: { n: i + 1, label: `${clockAt(incident.time, e.minute)} ${e.title}`, reached: i <= step, now: i === step } }]));
  }, [map, incident, track, step]);

  useEffect(() => {
    let frame = 0;
    let before = performance.now();
    let drawn = -Infinity;
    let stepped = -1;
    let userMoved = false;
    minute.current = playback.from;
    const moved = (e: { originalEvent?: unknown }) => { if (e.originalEvent) userMoved = true; };
    map.on("movestart", moved);

    const tick = (now: number) => {
      if (!alive(map)) return;
      if (mode === "playing") minute.current = minuteAfter(track, minute.current, (Math.min(now - before, 100) / 1000) * speed);
      latest.current.onSecond(secondOf(track, minute.current));
      before = now;
      const live = mode === "live" ? liveAt(track, liveSeconds(now)) : null;
      const replay = trackAt(track, live ? end : minute.current);
      const at = live?.at ?? replay.at;
      const redraw = now - drawn > (mode === "live" ? 500 : 90);
      if (!live || !calm() || redraw) suspect.current?.marker.setLngLat([at.lng, at.lat]);
      if (redraw || mode === "paused") {
        drawn = now;
        draw(map, "trail", [line([...replay.done, ...(live?.done ?? [])])]);
        draw(map, "ahead", live ? [] : [line(replay.ahead)]);
        const index = live ? track.events.length : stepAt(track, minute.current);
        if (index !== stepped) { stepped = index; latest.current.onStep(index); }
        setShown(live ? end : minute.current);
        setWhere(latest.current.streetAt(at));
        const { text, element } = suspect.current ?? {};
        if (text) text.textContent = live ? "Live" : clockAt(incident.time, minute.current);
        element?.classList.toggle("is-live", Boolean(live));
        if (!userMoved && mode !== "paused" && !map.isMoving() && !map.getBounds().contains([at.lng, at.lat])) map.panTo([at.lng, at.lat]);
      }
      if (mode === "playing" && minute.current >= end) { latest.current.onPlayback({ mode: canLive ? "live" : "paused", from: end }); return; }
      if (mode !== "paused") frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => { cancelAnimationFrame(frame); map.off("movestart", moved); };
  }, [map, incident, track, playback, mode, speed, end, canLive]);

  const event = track.events[Math.min(step, track.events.length - 1)];
  const play = () => onPlayback(mode === "playing" ? { mode: "paused", from: minute.current } : { mode: "playing", from: mode === "live" || shown >= end ? 0 : shown });
  return (
    <section className="player" aria-label="Replay of the suspect's movements">
      <Button size="icon-lg" className="rounded-full" aria-label={mode === "playing" ? "Pause" : "Replay from here"} onClick={play}>{mode === "playing" ? <Pause /> : <Play />}</Button>
      <div className="player-main">
        <p className="player-step">
          <strong>{mode === "live" ? "Moving now" : event.title}</strong>
          <span>{mode === "live" ? where : event.street}</span>
        </p>
        <div className="player-track">
          <Slider
            aria-label="Time in the replay"
            min={0} max={end} step={0.05} value={[shown]}
            onValueChange={([v]) => onPlayback({ mode: "paused", from: v })}
          />
          {track.events.map((e, i) => <i key={i} style={{ left: `${(e.minute / end) * 100}%` }} />)}
        </div>
      </div>
      {mode !== "live" && <output className="num player-clock">{clockAt(incident.time, shown)}</output>}
      <Button variant="outline" size="sm" className="num w-11 rounded-full" aria-label={`Speed ${speed} times. Change speed`} onClick={() => { onPlayback({ mode, from: minute.current }); setSpeed(SPEEDS[(SPEEDS.indexOf(speed) + 1) % SPEEDS.length]); }}>{speed}×</Button>
      {canLive && (
        <Button variant={mode === "live" ? "secondary" : "outline"} size="sm" className="rounded-full" aria-pressed={mode === "live"} onClick={() => onPlayback({ mode: "live", from: end })}>
          <Radio className="text-(--alert)" /> Live
        </Button>
      )}
    </section>
  );
}

/** Moving dots for suspects still at large, on the main map. */
export function LiveSuspects({ map, suspects, onOpen }: { map: MapInstance; suspects: Suspect[]; onOpen: (incident: Incident) => void }) {
  const open = useRef(onOpen);
  useEffect(() => { open.current = onOpen; });

  useEffect(() => {
    const dots = suspects.map(({ incident, track }) => {
      const { element } = marker("button", incident.offence);
      element.classList.add("is-live");
      element.setAttribute("aria-label", `Suspect in ${incident.offence.toLowerCase()}, ${incident.caseNumber}. Open.`);
      element.addEventListener("click", (e) => { e.stopPropagation(); open.current(incident); });
      return { track, marker: new Marker({ element }).setLngLat([incident.lng, incident.lat]).addTo(map) };
    });
    let frame = 0;
    let drawn = -Infinity;
    const tick = (now: number) => {
      if (!alive(map)) return;
      const redraw = now - drawn > 1000;
      const places = dots.map((d) => liveAt(d.track, liveSeconds(now))!);
      if (redraw || !calm()) places.forEach(({ at }, i) => dots[i].marker.setLngLat([at.lng, at.lat]));
      if (redraw) {
        drawn = now;
        draw(map, "live-trails", places.map(({ done }, i) => line([...dots[i].track.points.map(([lng, lat]): [number, number] => [lng, lat]), ...done])));
      }
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(frame);
      dots.forEach((d) => d.marker.remove());
      if (alive(map)) draw(map, "live-trails", []);
    };
  }, [map, suspects]);

  return null;
}
