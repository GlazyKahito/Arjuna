"use client";

import { ImageOff } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import type { Film as Drawn, StillRequest } from "@/lib/still";
import { CLIP } from "@/lib/track";
import { cn } from "@/lib/utils";

type Props = {
  request: StillRequest;
  /** What is happening, for people who cannot see it. */
  label: string;
  /** Holds the picture still. */
  paused?: boolean;
  /** Second of the film to show, asked for each frame. Without it the clip plays over and over. */
  secondNow?: () => number | null;
  /** Time in the stamp, asked for each frame. */
  clockNow?: () => string;
  /** Changing it draws a paused film again. */
  moment?: number;
  className?: string;
};

const FRAME = 1000 / 24;

/** Simulated camera footage. It is drawn while it plays, and only while it is on screen. */
export function Film({ request, label, paused = false, secondNow, clockNow, moment, className }: Props) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [state, setState] = useState<"loading" | "ready" | "failed">("loading");
  const latest = useRef({ paused, secondNow, clockNow, redraw: true });
  useEffect(() => { latest.current = { paused, secondNow, clockNow, redraw: true }; }, [paused, secondNow, clockNow, moment]);

  useEffect(() => {
    const on = canvas.current?.getContext("2d");
    if (!on) return;
    const calm = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    let film: Drawn | null = null, wanted = true, frame = 0, drawn = -Infinity, seen = true, played = 0, before = 0;
    latest.current.redraw = true;
    const watch = new IntersectionObserver(([e]) => { seen = e.isIntersecting; });
    watch.observe(on.canvas);
    const tick = (now: number) => {
      frame = requestAnimationFrame(tick);
      if (!film || !seen || now - drawn < FRAME - 4) return;
      const { paused, secondNow, clockNow, redraw } = latest.current;
      if ((paused || (calm && !secondNow)) && !redraw) { before = now; return; }
      if (!paused) played += Math.min(now - before, 100) / 1000;
      before = drawn = now;
      latest.current.redraw = false;
      film.draw(on, secondNow?.() ?? (calm ? CLIP / 2 : played % CLIP), clockNow?.());
    };
    import("@/lib/still").then(({ filmFor }) => filmFor(request)).then(
      (made) => { if (!wanted) { made.close(); return; } film = made; before = performance.now(); setState("ready"); frame = requestAnimationFrame(tick); },
      (e) => { console.error("Camera film:", e); if (wanted) setState("failed"); },
    );
    return () => { wanted = false; cancelAnimationFrame(frame); watch.disconnect(); film?.close(); };
  }, [request]);

  return (
    <span className={cn("relative block aspect-video overflow-hidden bg-[#1b2330]", className)}>
      <canvas ref={canvas} width={960} height={540} role="img" aria-label={label} className="block size-full" />
      {state !== "ready" && (
        <span className="absolute inset-0 flex items-center justify-center gap-2 text-xs text-white/60" role="status">
          {state === "failed" ? <><ImageOff className="size-4" /> No footage</> : "Loading footage"}
        </span>
      )}
    </span>
  );
}

