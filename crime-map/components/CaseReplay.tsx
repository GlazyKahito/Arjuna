"use client";

import { Images, Play } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import type { Camera } from "@/lib/cameras";
import { clockAt } from "@/lib/dates";
import { distance, formatDistance, type LngLat } from "@/lib/geo";
import type { Track } from "@/lib/track";
import type { Incident } from "@/lib/types";
import { StillButton, StillViewer, shotsOf } from "./Stills";
import type { Playback } from "./TrackPlayer";
import { Button } from "./ui/button";

type Props = {
  incident: Incident & LngLat;
  track: Track;
  cameras: Camera[];
  simulated: boolean;
  step: number;
  playback: Playback;
  /** False until someone plays or picks a step, so a case opens at its first step. */
  started: boolean;
  onPlayback: (next: Playback) => void;
};

/** What happened, one line a step. The step on the map opens up with its details. Choosing another shows that moment on the map. */
export function CaseReplay({ incident, track, cameras, simulated, step, playback, started, onPlayback }: Props) {
  const list = useRef<HTMLOListElement>(null);
  const [viewing, setViewing] = useState<number | null>(null);
  const shots = useMemo(() => shotsOf(incident, track), [incident, track]);
  const { mode } = playback;

  // Keeps the current step in sight by moving the details alone, never the page or the map.
  useEffect(() => {
    const row = list.current?.children[step] as HTMLElement | undefined;
    const pane = row?.closest<HTMLElement>(".details");
    if (!started || !row || !pane || pane.scrollHeight <= pane.clientHeight) return;
    const top = row.getBoundingClientRect().top - pane.getBoundingClientRect().top;
    const inSight = top >= 60 && top <= pane.clientHeight - 160;
    // Scrolling to where it already is stops a scroll that was still on its way to another step.
    pane.scrollTo({ top: inSight ? pane.scrollTop : pane.scrollTop + top - pane.clientHeight / 3, behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches || inSight ? "auto" : "smooth" });
  }, [step, started]);

  const show = (index: number) => onPlayback(index < track.events.length ? { mode: "paused", from: track.events[index].minute } : { mode: "live", from: 0 });
  const { look } = track;
  return (
    <section>
      <div className="section-head">
        <h3>What happened</h3>
        <div className="flex gap-2">
          {shots.length > 0 && <Button variant="outline" size="sm" className="rounded-full" onClick={() => setViewing(Math.max(0, shots.findIndex((s) => s.step === step)))}><Images /> {shots.length} images</Button>}
          <Button size="sm" className="rounded-full" onClick={() => onPlayback({ mode: "playing", from: 0 })}><Play /> Replay</Button>
        </div>
      </div>
      {look && <p className="text-muted-foreground">{look.shirt[0].toUpperCase() + look.shirt.slice(1)} shirt, {look.trousers} trousers{look.vehicle && `, ${look.vehicle} ${look.vehicleKind}`}.{look.changes && ` Later in a ${look.changed} shirt.`}</p>}
      {simulated && <p className="muted mt-1">The people, movements{shots.length > 0 && ", images"} and live position are simulated.</p>}
      <ol ref={list} className="steps">
        {track.events.map((e, i) => {
          const now = i === step;
          const shot = shots.findIndex((s) => s.step === i);
          const camera = cameras.find((c) => c.id === e.camera);
          const away = distance(incident, e.at);
          return (
            <li key={i} className={now ? "now" : i < step ? "past" : undefined}>
              <button type="button" aria-current={now ? "step" : undefined} onClick={() => show(i)}>
                <time className="num">{clockAt(incident.time, e.minute)}</time>
                <i>{i + 1}</i>
                <span>{e.title}{now && <small>{e.detail}</small>}</span>
              </button>
              {now && (
                <div className="step-more">
                  {shot >= 0 && <StillButton shot={shots[shot]} onOpen={() => setViewing(shot)} />}
                  <p>{e.street}{away < 5 ? ", at the scene" : `, ${formatDistance(away)} from the scene`}</p>
                  {camera && <p>{camera.osm ? "Real" : "Placeholder"} camera {camera.id}</p>}
                </div>
              )}
            </li>
          );
        })}
        {track.live.length > 0 && (
          <li className={mode === "live" ? "now" : undefined}>
            <button type="button" aria-current={mode === "live" ? "step" : undefined} onClick={() => show(track.events.length)}>
              <time>Now</time><i><b className="live-dot" /></i><span>Still at large</span>
            </button>
          </li>
        )}
      </ol>
      {viewing !== null && (
        <StillViewer
          shots={shots}
          index={viewing}
          incident={incident}
          onIndex={(i) => { setViewing(i); show(shots[i].step); }}
          onClose={() => setViewing(null)}
        />
      )}
    </section>
  );
}
