"use client";

import { ChevronLeft, ChevronRight, ImageOff, Maximize2 } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { DRAWN_IMAGES } from "@/lib/config";
import { clockAt, longDate, shortDate, toDay } from "@/lib/dates";
import type { StillRequest } from "@/lib/still";
import type { Track } from "@/lib/track";
import type { Incident } from "@/lib/types";
import { cn } from "@/lib/utils";
import { Button } from "./ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "./ui/dialog";

/** The image for one step. `source` is the address of a real one, or what to draw for a simulated one. */
export type Shot = { step: number; title: string; detail: string; street: string; clock: string; from: string; source: string | StillRequest };

export function shotsOf(incident: Incident, track: Track): Shot[] {
  return track.events.flatMap((e, step): Shot[] => {
    const clock = clockAt(incident.time, e.minute);
    const about = { step, title: e.title, detail: e.detail, street: e.street, clock, from: e.still?.source ?? e.camera ?? "Camera" };
    if (e.image) return [{ ...about, source: e.image }];
    if (!DRAWN_IMAGES || !e.still || !track.look) return [];
    const hour = incident.time ? (+incident.time.slice(0, 2) + (+incident.time.slice(3, 5) + e.minute) / 60) % 24 : null;
    return [{ ...about, source: { ...e.still, id: `${incident.id}:${step}`, at: e.at, street: e.street, look: track.look, date: shortDate(toDay(incident.date)), clock, hour } }];
  });
}

/** Address of an image once it is ready. The drawing code is only fetched when a simulated image is needed. */
function useImage(source: string | StillRequest): { url: string | null; failed: boolean } {
  const key = typeof source === "string" ? source : source.id;
  const [state, setState] = useState<{ key: string; url: string | null; failed: boolean }>({ key, url: null, failed: false });
  useEffect(() => {
    if (typeof source === "string") return;
    let wanted = true;
    import("@/lib/still").then(({ stillFor }) => stillFor(source)).then(
      (url) => { if (wanted) setState({ key, url, failed: false }); },
      (e) => { console.error("Camera image:", e); if (wanted) setState({ key, url: null, failed: true }); },
    );
    return () => { wanted = false; };
  }, [source, key]);
  if (typeof source === "string") return { url: source, failed: false };
  return state.key === key ? state : { url: null, failed: false };
}

const describe = (shot: Shot) => `${typeof shot.source === "string" ? "Camera image" : "Simulated camera image"}, ${shot.clock}: ${shot.title}. ${shot.from}, ${shot.street}.`;

function Picture({ shot, className }: { shot: Shot; className?: string }) {
  const { url, failed } = useImage(shot.source);
  const [broken, setBroken] = useState<string | null>(null);
  const real = typeof shot.source === "string";
  return (
    <span className={cn("block aspect-video overflow-hidden bg-[#1b2330]", className)}>
      {/* eslint-disable-next-line @next/next/no-img-element -- drawn in the browser, so there is nothing for the server to optimise */}
      {url && url !== broken ? <img src={url} alt={describe(shot)} onError={() => setBroken(url)} className={cn("size-full", real ? "object-contain" : "object-cover")} /> : (
        <span className="flex size-full items-center justify-center gap-2 text-xs text-white/60" role="status">
          {failed || url ? <><ImageOff className="size-4" /> No image</> : "Loading image"}
        </span>
      )}
    </span>
  );
}

/** An image in the timeline. Opens the viewer. */
export function StillButton({ shot, onOpen, className }: { shot: Shot; onOpen: () => void; className?: string }) {
  return (
    <button type="button" onClick={onOpen} aria-label={`Enlarge image: ${shot.title}`} className={cn("group/still relative block w-full overflow-hidden rounded-[10px] outline-none focus-visible:ring-[3px] focus-visible:ring-ring", className)}>
      <Picture shot={shot} />
      <span className="absolute top-2 right-2 rounded-sm bg-black/60 p-1.5 text-white opacity-0 group-hover/still:opacity-100 group-focus-visible/still:opacity-100"><Maximize2 className="size-3.5" /></span>
    </button>
  );
}

/** The image for the step now playing, over the map on a phone, where the timeline is out of sight. */
export function StepStill({ incident, track, step }: { incident: Incident; track: Track; step: number }) {
  const shots = useMemo(() => shotsOf(incident, track), [incident, track]);
  const shot = shots.find((s) => s.step === step);
  return shot ? <div className="absolute top-2 left-2 z-3 hidden w-44 overflow-hidden rounded-md shadow-(--raise) max-[760px]:block"><Picture shot={shot} /></div> : null;
}

type ViewerProps = { shots: Shot[]; index: number; incident: Incident; onIndex: (index: number) => void; onClose: () => void };

/** All of a case's images, one at a time, with the arrow keys or the strip below. */
export function StillViewer({ shots, index, incident, onIndex, onClose }: ViewerProps) {
  const shot = shots[index];
  const strip = useRef<HTMLOListElement>(null);
  useEffect(() => { strip.current?.children[index]?.scrollIntoView({ block: "nearest", inline: "center" }); }, [index]);
  const go = (by: number) => { const next = index + by; if (next >= 0 && next < shots.length) onIndex(next); };
  return (
    <Dialog open onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent
        className="max-h-[calc(100dvh-2rem)] grid-cols-[minmax(0,1fr)] gap-3 overflow-y-auto sm:max-w-[min(960px,calc(100vw-4rem))]"
        onKeyDown={(e) => { if (e.key === "ArrowLeft") go(-1); if (e.key === "ArrowRight") go(1); }}
      >
        <div className="pr-10">
          <DialogTitle className="text-base">{shot.title}</DialogTitle>
          <DialogDescription>{shot.detail}</DialogDescription>
        </div>
        <Picture shot={shot} className="rounded-md" />
        <div className="flex items-center gap-3">
          <p className="min-w-0 flex-1">
            <strong className="num font-semibold">{shot.clock}</strong>, {longDate(toDay(incident.date))}
            <span className="block truncate text-xs text-muted-foreground">{shot.from}, {shot.street}</span>
          </p>
          <span className="num text-xs text-muted-foreground">{index + 1} of {shots.length}</span>
          <Button variant="outline" size="icon" aria-label="Previous image" disabled={index === 0} onClick={() => go(-1)}><ChevronLeft /></Button>
          <Button variant="outline" size="icon" aria-label="Next image" disabled={index === shots.length - 1} onClick={() => go(1)}><ChevronRight /></Button>
        </div>
        <ol ref={strip} className="flex gap-2 overflow-x-auto p-1 [scrollbar-width:thin]">
          {shots.map((s, i) => (
            <li key={s.step} className="w-28 flex-none">
              <button type="button" aria-label={`${s.clock}, ${s.title}`} aria-current={i === index || undefined} onClick={() => onIndex(i)} className="block w-full rounded-sm outline-none focus-visible:ring-[3px] focus-visible:ring-ring aria-[current]:ring-2 aria-[current]:ring-(--alert)">
                <Picture shot={s} className="rounded-sm" />
              </button>
            </li>
          ))}
        </ol>
      </DialogContent>
    </Dialog>
  );
}
