"use client";

import { Check, Pause, Play, RotateCcw, X } from "lucide-react";
import dynamic from "next/dynamic";
import { useCallback, useEffect, useRef, useState, type MouseEvent } from "react";
import { filmClock, sureness, type Case, type EngineAlert, type EngineState, type Sighting } from "@/lib/engine";
import { cn } from "@/lib/utils";
import { MenuButton, Shell } from "./Shell";
import { Badge } from "./ui/badge";
import { Button } from "./ui/button";
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "./ui/empty";
import { Spinner } from "./ui/spinner";

const DemoMap = dynamic(() => import("./DemoMap"), { ssr: false });

const API = "/api/guardrails";
/** Plain names for the MEVA cameras. Others show their own id. */
const NAMES: Record<string, string> = { G436: "Road", G341: "Bus stop", G424: "Car parks", G336: "Drive" };
const nameOf = (cam: string) => NAMES[cam] ?? cam;
const post = (path: string) => fetch(`${API}/${path}`, { method: "POST" });
const judge = (c: Case, s: Sighting, same: boolean) => `cases/${c.id}/judge?cam=${encodeURIComponent(s.cam)}&track=${s.track}&same=${same}`;

type Act = (path: string) => Promise<Response | null>;

/** One camera, a few pictures a second. A click follows whoever is there. */
function Feed({ cam, session, moving, mark, onPick }: { cam: string; session: string; moving: boolean; mark: "here" | "expected" | null; onPick: (cam: string, x: number, y: number) => void }) {
  const [n, setN] = useState(0);
  const [ready, setReady] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  const next = (wait: number) => { clearTimeout(timer.current); timer.current = setTimeout(() => setN((v) => v + 1), wait); };
  const click = (e: MouseEvent<HTMLImageElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    onPick(cam, (e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height);
  };
  return (
    <figure className={cn("demo-feed", mark)}>
      {/* eslint-disable-next-line @next/next/no-img-element -- a live picture, new several times a second */}
      <img src={`${API}/view/${cam}?${session}-${n}`} alt={`${nameOf(cam)} camera, with a box around each person and vehicle`} onClick={click}
        onLoad={() => { setReady(true); next(moving ? 150 : 600); }} onError={() => next(1000)} className={cn(!ready && "opacity-0")} />
      <figcaption>{nameOf(cam)}{mark && <span>{mark === "here" ? "Seen here" : "Expected here"}</span>}</figcaption>
    </figure>
  );
}

function Crop({ s, session, children }: { s: Sighting; session: string; children?: React.ReactNode }) {
  return (
    <li className="w-22 flex-none">
      {/* eslint-disable-next-line @next/next/no-img-element -- a picture from the engine on this computer */}
      <img src={`${API}/crop/${s.cam}/${s.track}?${session}-${Math.round(s.last)}`} alt="" className="h-28 w-full rounded-sm bg-muted object-contain" />
      <span className="mt-1 block truncate text-xs font-medium">{nameOf(s.cam)}</span>
      <span className="num block text-xs text-muted-foreground">{filmClock(s.first)} to {filmClock(s.last)}</span>
      {children}
    </li>
  );
}

function CaseCard({ c, session, act }: { c: Case; session: string; act: Act }) {
  const following = c.status === "tracking";
  // The engine keeps its own estimate after a Yes, so remember here who said it.
  const [confirmed, setConfirmed] = useState<string[]>([]);
  const yes = async (s: Sighting) => { if ((await act(judge(c, s, true)))?.ok) setConfirmed((v) => [...v, `${s.cam}-${s.track}`]); };
  return (
    <section>
      <div className="section-head">
        <h2>Case {c.id}, {c.kind}</h2>
        {following ? <Button variant="outline" size="sm" onClick={() => act(`cases/${c.id}/close`)}>Stop following</Button> : <span className="muted">Closed</span>}
      </div>
      <ul className="flex gap-2 overflow-x-auto pb-1" aria-label="Where they were seen">
        {c.trail.map((s, i) => (
          <Crop key={`${s.cam}-${s.track}`} s={s} session={session}>
            {i === 0 ? <span className="muted">Marked by you</span> : <>
              <span className="muted block">{confirmed.includes(`${s.cam}-${s.track}`) ? "Confirmed by you" : sureness(s.p)}</span>
              {following && <Button variant="outline" size="xs" className="mt-1" onClick={() => act(judge(c, s, false))}><X /> Wrong</Button>}
            </>}
          </Crop>
        ))}
      </ul>
      {following && c.maybe.length > 0 && <>
        <h3 className="mt-3 mb-2 text-xs font-semibold">Is this the same {c.kind}?</h3>
        <ul className="flex gap-2 overflow-x-auto pb-1">
          {c.maybe.map((s) => (
            <Crop key={`${s.cam}-${s.track}`} s={s} session={session}>
              <span className="muted block">{sureness(s.p)}</span>
              <span className="mt-1 flex gap-1">
                <Button size="xs" onClick={() => yes(s)}><Check /> Yes</Button>
                <Button variant="outline" size="xs" onClick={() => act(judge(c, s, false))}>No</Button>
              </span>
            </Crop>
          ))}
        </ul>
      </>}
    </section>
  );
}

function AlertCard({ a, session, act }: { a: EngineAlert; session: string; act: Act }) {
  return (
    <section>
      <h2>Check this: {a.rule.replaceAll("_", " ")}</h2>
      <p className="mt-1 mb-2 text-muted-foreground">{a.reason}</p>
      <ul><Crop s={{ cam: a.cam, track: a.track, first: a.t, last: a.t, p: 1, type: null, model: null }} session={session} /></ul>
      <div className="actions">
        <Button size="sm" onClick={() => act(`alerts/${a.id}?confirm=true`)}>Confirm and follow</Button>
        <Button variant="outline" size="sm" onClick={() => act(`alerts/${a.id}?confirm=false`)}>Dismiss</Button>
      </div>
    </section>
  );
}

/** Real film, and the real models at work on it. Kept apart from the crime map, whose incidents are made up. */
export function CameraDemo() {
  const [state, setState] = useState<EngineState | null>(null);
  const [down, setDown] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const refresh = useCallback(async () => {
    try {
      const answer = await fetch(`${API}/state`);
      if (!answer.ok) throw new Error(String(answer.status));
      setState(await answer.json());
      setDown(false);
    } catch {
      setDown(true);
    }
  }, []);

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>, stopped = false;
    const loop = async () => { await refresh(); if (!stopped) timer = setTimeout(loop, 600); };
    timer = setTimeout(loop, 0);
    return () => { stopped = true; clearTimeout(timer); };
  }, [refresh]);

  const act: Act = useCallback(async (path) => {
    setNote(null);
    try {
      const answer = await post(path);
      if (!answer.ok) setNote(answer.status === 409 || answer.status === 404 ? "That is no longer there. The film has moved on." : "That did not work. Try again.");
      await refresh();
      return answer;
    } catch {
      setDown(true);
      return null;
    }
  }, [refresh]);

  const pick = useCallback(async (cam: string, x: number, y: number) => {
    const answer = await act(`mark/${cam}?x=${x.toFixed(4)}&y=${y.toFixed(4)}`);
    if (answer?.ok && (await answer.json()).case === null) setNote("Nobody is being tracked at that spot. Click inside a green box.");
  }, [act]);

  const restart = async () => { setBusy(true); await act("film/restart"); await act("film/play"); setBusy(false); };

  const film = state?.film;
  const open = state?.cases.filter((c) => c.status === "tracking") ?? [];
  const markOf = (cam: string) => {
    if (open.some((c) => c.trail.some((s, i) => s.cam === cam && (i === c.trail.length - 1 || state!.t - s.last < 1.5)))) return "here" as const;
    return open.some((c) => cam in c.watch) ? "expected" as const : null;
  };

  return (
    <Shell page="demo"><div className="demo">
      <header className="topbar">
        <MenuButton />
        <h1>Camera demo</h1>
        <div className="end"><Badge className="h-6 bg-secondary px-2.5 text-foreground">Real film, USA, 2018. Not Vidyavihar</Badge></div>
      </header>

      {down || !state ? (
        <main className="demo-wait">
          <Empty>
            <EmptyHeader>
              {down ? <EmptyTitle>The camera engine is not running</EmptyTitle> : <Spinner />}
              {down && <EmptyDescription>Open a terminal in the crime-map folder and run <code>npm run demo</code>. This page connects by itself after about 20 seconds.</EmptyDescription>}
            </EmptyHeader>
          </Empty>
        </main>
      ) : (
        <>
          <main className="demo-stage">
            <div className="toolbar">
              {film && (film.done
                ? <Button size="sm" disabled={busy} onClick={restart}><RotateCcw /> Play again</Button>
                : <>
                  <Button size="sm" disabled={busy} onClick={() => act(film.playing ? "film/pause" : "film/play")}>{film.playing ? <><Pause /> Pause</> : <><Play /> Play</>}</Button>
                  <Button variant="outline" size="sm" disabled={busy} onClick={restart}><RotateCcw /> Start over</Button>
                </>)}
              {film && <span className="num muted">{filmClock(Math.min(state.t, film.length))} of {filmClock(film.length)}</span>}
              <span className="ml-auto truncate" role="status">{note ?? (open.length ? `Following ${open.length}` : "Click a person or vehicle to follow it")}</span>
            </div>
            <div className="demo-feeds">
              {state.cameras.map((c) => <Feed key={c.id} cam={c.id} session={state.session} moving={Boolean(film?.playing)} mark={markOf(c.id)} onPick={pick} />)}
            </div>
          </main>
          <aside className="inspector" aria-label="Who is being followed">
            <div className="isolate mx-6 h-60 overflow-hidden rounded-3xl border border-border"><DemoMap cameras={state.cameras} names={NAMES} cases={state.cases} t={state.t} /></div>
            <div>
              {state.faults.map((f) => <section key={f.part} role="alert"><h2 className="text-destructive">Problem with {f.part}</h2><p className="muted">{f.error}</p></section>)}
              {state.alerts.map((a) => <AlertCard key={a.id} a={a} session={state.session} act={act} />)}
              {state.cases.map((c) => <CaseCard key={`${state.session}-${c.id}`} c={c} session={state.session} act={act} />)}
              {!state.cases.length && <section><h2>Nobody followed yet</h2><p className="mt-1 text-muted-foreground">Click someone in the film.</p></section>}
              <section>
                <p className="text-muted-foreground">These are real people, not suspects. No crime is shown, and they have nothing to do with the crime map.</p>
                <details className="mt-4">
                <summary>How it works</summary>
                <p className="text-muted-foreground">The models work on the film as you watch. When another camera sees someone alike, you are asked whether it is the same person.</p>
                <p className="mt-2 text-muted-foreground">People are matched by their clothes, never by their face. It can pick the wrong person, above all in the same uniform, so check each match.</p>
                </details>
                <p className="mt-4 text-xs text-muted-foreground">Film: <a className="link" href="https://mevadata.org" target="_blank" rel="noreferrer">Multiview Extended Video with Activities (MEVA)</a> by Kitware Inc. and IARPA, <a className="link" href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noreferrer">CC BY 4.0</a>. Cut, re-encoded and marked with boxes.</p>
              </section>
            </div>
          </aside>
        </>
      )}
    </div></Shell>
  );
}
