"use client";
/* eslint-disable @next/next/no-img-element -- pictures from the engine on this computer, nothing for the server to optimise */

import { ChevronLeft, ChevronRight, Upload } from "lucide-react";
import { Fragment, useState } from "react";
import { filmClock, type Analysis, type Report } from "@/lib/engine";
import { BEATS, CASE_CAMERAS } from "@/lib/clip-beats";
import type { ClipStory } from "@/lib/describe";
import type { SampleClip } from "@/lib/prototype";
import { cn } from "@/lib/utils";
import { Button } from "./ui/button";

const API = "/api/guardrails";
const MODELS = [
  ["YOLO11s", "finds people in every picture"],
  ["OSNet-AIN", "tells whether two sightings are the same person, from their clothes and build, never the face"],
  ["SigLIP", "compares the description with each person, and reads clothing colours from the pictures"],
  ["UCF-Crime model", "rates how much each clip looks like a crime"],
] as const;

/** How well SigLIP thinks the words describe the person: its own estimate, put in words, as the raw number reads as a
 * probability of guilt, which it is not. */
const fitting = (fit: number) => (fit >= 0.5 ? "fits the description" : fit >= 0.05 ? "partly fits the description" : "does not fit the description well");
const percent = (p: number) => `${Math.round(p * 100)}%`;
const list = (xs: string[]) => (xs.length < 2 ? xs.join("") : `${xs.slice(0, -1).join(", ")} and ${xs.at(-1)}`);

/** The report in sentences, from the facts above only. */
function story(r: Report): string[] {
  const out: string[] = [];
  if (r.offence || r.description) out.push(`${r.offence || "An offence"} was reported${r.description ? `, by someone who described the person as “${r.description}”` : ""}.`);
  const s = r.suspect;
  const scores = Object.entries(r.crime.scores).filter((e): e is [string, number] => e[1] !== null);
  if (r.crime.flagged) {
    const rest = Math.max(0, ...scores.filter(([c]) => c !== r.crime.flagged).map(([, v]) => v));
    out.push(`The crime model rates ${r.crime.flagged} as the clip that looks most like a crime (${r.crime.scores[r.crime.flagged]?.toFixed(2)}; the others ${rest.toFixed(2)} or less).`);
  } else if (r.crime.available) {
    out.push("The crime model found no clip that looks like a crime.");
  }
  if (!s) {
    out.push(!r.people ? "Nobody was seen clearly enough in the clips to follow."
      : r.description ? "Nobody in the clips could be compared with the description."
      : r.crime.flagged ? `Nobody was seen clearly on ${r.crime.flagged}, so nobody was picked.` : "With no clip flagged and no description, nobody was picked.");
    return out;
  }
  const wears = [s.wears.top && `a ${s.wears.top} top`, s.wears.bottoms && `${s.wears.bottoms} trousers`].filter(Boolean) as string[];
  const who = s.picked === "scene" ? `the models picked the one on ${r.crime.flagged}, who`
    : (s.fit ?? 0) >= 0.05 ? "the one who fits the description best" : "nobody fits the description well. The closest";
  out.push(`Of the ${r.people} ${r.people === 1 ? "person" : "people"} found, ${who} wears ${list(wears) || "clothes the model could not read"}${s.bag ? ", with a bag" : ""}.`);
  s.sightings.forEach((x, i) => {
    const when = `${filmClock(x.from)} to ${filmClock(x.to)} into that clip`;
    const how = x.by !== "appearance" ? "" : ` The re-identification model is ${percent(x.sure)} sure it is the same person.`;
    out.push(`${i === 0 ? "They are first seen on" : "Then on"} ${x.camera}, ${when}, ${x.way}.${how}`);
  });
  if (s.not_seen.length) out.push(`They were not found on ${list(s.not_seen)}.`);
  if (s.on_flagged !== null) out.push(s.on_flagged ? `They are on the clip the crime model flagged.` : `They are not on the clip the crime model flagged.`);
  return out;
}

/** How the attacker looks across the three clips, written from watching them. Nothing about the face. */
const LOOKS = [
  ["Who", "Young man, slim build"],
  ["Hair", "Dark, thick and wavy, down to the collar"],
  ["Top", "Dark grey zip-up jacket, worn open"],
  ["Trousers", "Loose white trousers"],
  ["Shoes", "Dark trainers"],
  ["Carrying", "The victim's black backpack, later worn on his back. Uses a phone as he walks off"],
] as const;

/** The campus cameras of the staged case, the same ones as on the crime map, with the place each one watches. */
const PLACES = (BEATS["own-case"].spots ?? []).map(([, , place], k) => ({ camera: CASE_CAMERAS[k]?.id ?? `Camera ${k + 1}`, place: place.replace(", Somaiya Vidyavihar University", "") }));

/** What each camera shows, in order. */
const SCENES = [
  ["The attack", "A man in a dark jacket and white trousers comes up behind the victim, stabs him in the back and grabs his bag."],
  ["Running away", "The same man runs across the car park with the bag."],
  ["Walking off", "He slows to a walk along the road, on his phone, the bag on his back."],
  ["Last seen", "Still heading away from the scene."],
] as const;

type Item = { video: string | null; from: number; title: string; text: string; where: string };

/** Plays the clips moment by moment, each from where its moment starts, with buttons to step back and forward. */
function MomentPlayer({ items }: { items: Item[] }) {
  const [at, setAt] = useState(0);
  if (!items.some((x) => x.video)) return null;
  const x = items[at];
  return (
    <section className="report-card" aria-labelledby="watch">
      <h3 id="watch">Watch what happened</h3>
      {x.video ? (
        <video key={`${x.video}-${at}`} src={x.video} controls autoPlay muted playsInline className="w-full rounded-lg bg-black"
          onLoadedMetadata={(e) => { e.currentTarget.currentTime = x.from; }} aria-label={`${x.title}, ${x.where}`} />
      ) : <div className="report-nopic" />}
      <p className="mt-3 font-semibold"><span className="report-step">{at + 1}</span>{x.title}</p>
      {x.text && <p>{x.text}</p>}
      <p className="muted mt-1">{x.where}</p>
      <div className="mt-3 flex items-center gap-2">
        <Button variant="outline" disabled={at === 0} onClick={() => setAt(at - 1)}><ChevronLeft /> Back</Button>
        <span className="num muted">{at + 1} of {items.length}</span>
        <Button className="ml-auto" disabled={at === items.length - 1} onClick={() => setAt(at + 1)}>Next <ChevronRight /></Button>
      </div>
    </section>
  );
}

function Head({ onNew }: { onNew: () => void }) {
  return (
    <div className="report-head">
      <h2 className="mr-auto text-xl font-semibold">What happened</h2>
      <Button onClick={onNew}><Upload /> New clips</Button>
    </div>
  );
}

/** What happened in the clips, in one order for every set of clips: the account, the steps to watch, how the person
 * looked, and which cameras saw them. */
function StoryOverview({ found, onNew, cameraName }: { found: Found; onNew: () => void; cameraName?: (k: number) => string }) {
  const { story, problem, clips } = found;
  if (!story) return (
    <main className="report">
      <Head onNew={onNew} />
      <section className="report-card" role="alert"><p>{problem ?? "The clips could not be looked at."}</p><p className="muted mt-1">Try again, or try other clips.</p></section>
    </main>
  );
  const camera = cameraName ?? ((k: number) => clips[k]?.name?.trim() || `Camera ${k + 1}`);
  // Cameras in the order they saw the person, then the ones that did not.
  const seenOn = [...new Set([...story.moments.map((m) => m.clip), ...story.clips.filter((c) => c.seen).map((c) => c.clip)])];
  const notSeen = story.clips.filter((c) => !seenOn.includes(c.clip));
  const { crime } = story;
  return (
    <main className="report">
      <Head onNew={onNew} />
      <section className="report-card report-story" aria-labelledby="summary">
        <h3 id="summary" className={cn(crime && "text-[var(--alert)]")}>{story.title}</h3>
        <p className="text-lg">{story.summary}</p>
        <dl className="report-facts mt-3">
          {story.place && <><dt>Where</dt><dd>{story.place}</dd></>}
          {seenOn.length > 0 && <><dt>Seen on</dt><dd>{seenOn.map(camera).join(", then ")}</dd></>}
          {notSeen.length > 0 && <><dt>Not seen on</dt><dd>{notSeen.map((c) => `${camera(c.clip)}${c.note ? ` (${c.note.replace(/\.$/, "")})` : ""}`).join("; ")}</dd></>}
        </dl>
      </section>
      <MomentPlayer items={story.moments.map((m) => ({ video: clips[m.clip]?.video ?? null, from: m.from, title: m.title, text: m.text, where: `${camera(m.clip)}, ${filmClock(m.from)} to ${filmClock(m.to)} into the clip` }))} />
      {story.person.length > 0 && (
        <section className="report-card" aria-labelledby="looks">
          <h3 id="looks">How {crime ? "the suspect" : "they"} looked</h3>
          <dl className="report-facts">{story.person.map(([k, v]) => <Fragment key={k}><dt>{k}</dt><dd>{v}</dd></Fragment>)}</dl>
        </section>
      )}
    </main>
  );
}

/** The team's campus clips, told the same way as any other clips. */
function SampleOverview({ report, found, onNew }: { report: Report; found?: Found; onNew: () => void }) {
  const seen = report.suspect?.sightings ?? [];
  if (!seen.length) return found ? <StoryOverview found={found} onNew={onNew} /> : (
    <main className="report">
      <Head onNew={onNew} />
      <section className="report-card" role="alert"><p>The clips could not be looked at.</p></section>
    </main>
  );
  // With two clips, the second is him getting away.
  const scenes = seen.length === 2 ? [SCENES[0], SCENES[1]] : SCENES;
  const story: ClipStory = {
    title: "Robbery with a stabbing",
    crime: true,
    summary: `A man stabbed someone in the back and ran off with their bag. He was then followed across ${seen.length} ${seen.length === 1 ? "camera" : "cameras"} as he got away.`,
    place: `Somaiya Vidyavihar University, Vidyavihar, Mumbai. The attack was on ${PLACES[0]?.place ?? "the campus"}.`,
    person: LOOKS.map(([k, v]) => [k, v]),
    clips: seen.map((_, k) => ({ clip: k, seen: true, note: "", when: null })),
    moments: seen.map((x, k) => {
      const [title, text] = scenes[Math.min(k, scenes.length - 1)];
      return { clip: k, from: x.from, to: x.to, title, text };
    }),
  };
  const clips = seen.map((x) => ({ name: x.camera, seconds: null, still: null, video: x.video ?? null }));
  return <StoryOverview found={{ story, problem: null, clips }} onNew={onNew}
    cameraName={(k) => (PLACES[k] ? `${PLACES[k].camera} (${PLACES[k].place})` : `Camera ${k + 1}`)} />;
}

/** What was found in clips added in this page: Claude's story, or why there is none, and the clips to play. */
export type Found = { story: ClipStory | null; problem: string | null; clips: SampleClip[] };

export function ClipReport({ analysis, session, sample = false, found, onNew }: { analysis: Analysis; session: string; sample?: boolean; found?: Found; onNew: () => void }) {
  // Pictures made in the browser are used as they are.
  const picture = (path: string) => (path.startsWith("data:") ? path : `${API}/analysis/${path}?s=${encodeURIComponent(session)}`);
  const r = analysis.report;
  if (sample && r) return <SampleOverview report={r} found={found} onNew={onNew} />;
  return (
    <main className="report">
      <div className="report-head">
        <div className="mr-auto">
          <h2 className="text-xl font-semibold">{analysis.status === "done" ? <>What the models found{sample && <span className="report-tag ml-2 align-middle">Sample results</span>}</> : analysis.status === "failed" ? "The analysis stopped" : "Analysing your clips"}</h2>
          {r && <p className="muted">{r.cameras.length} {r.cameras.length === 1 ? "clip" : "clips"}: {list(r.cameras)}</p>}
        </div>
        <Button disabled={analysis.status === "running"} onClick={onNew}><Upload /> New clips</Button>
      </div>

      {analysis.status === "running" && (
        <section className="report-card" aria-live="polite">
          <p className="font-medium">{analysis.step}</p>
          <div className="clip-progress mt-2" role="progressbar" aria-label="Analysis" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(analysis.share * 100)}>
            <span style={{ width: `${analysis.share * 100}%` }} />
          </div>
          <ul className="mt-4 grid gap-1">
            {MODELS.map(([name, what]) => <li key={name} className="muted"><b className="font-medium text-foreground">{name}</b> {what}.</li>)}
          </ul>
        </section>
      )}

      {analysis.status === "failed" && <section className="report-card" role="alert"><p>{analysis.error}</p><p className="muted mt-1">Try the clips again, or other clips.</p></section>}

      {r && (
        <div className="report-grid">
          <section className="report-card report-story" aria-labelledby="happened">
            <h3 id="happened">What happened</h3>
            {story(r).map((line) => <p key={line}>{line}</p>)}
          </section>

          {r.suspect && (
            <section className="report-card" aria-labelledby="suspect">
              <h3 id="suspect" className="text-[var(--alert)]">{r.suspect.picked === "scene" ? "Person of interest" : "Suspect"}</h3>
              <div className="report-photos">
                {r.suspect.sightings.filter((x) => x.photo).map((x) => <img key={x.photo} src={picture(x.photo!)} alt={`The suspect on ${x.camera}`} />)}
              </div>
              <dl className="report-facts">
                <dt>Offence</dt><dd>{r.offence ? <>{r.offence} <span className="muted">(as reported)</span></> : <span className="muted">Not named. The models cannot tell which offence it was.</span>}</dd>
                {r.description && <><dt>Description</dt><dd>“{r.description}” <span className="muted">(as reported)</span></dd></>}
                <dt>Top</dt><dd>{r.suspect.wears.top ?? "Unclear"}</dd>
                <dt>Trousers</dt><dd>{r.suspect.wears.bottoms ?? "Unclear"}</dd>
                <dt>Bag</dt><dd>{r.suspect.bag ? "Seen" : "None seen"}</dd>
                <dt>Picked</dt><dd>{r.suspect.picked === "scene" ? `On ${r.crime.flagged}, the clip the crime model flagged` : `Best of ${r.people} ${r.people === 1 ? "person" : "people"}, ${fitting(r.suspect.fit ?? 0)}`}</dd>
              </dl>
              <p className="muted mt-2">Top, trousers and bag are read from the pictures{r.description ? ", not from the description" : ""}.{r.suspect.picked === "scene" ? " Being on the flagged clip says they were there, not what they did." : ""}</p>
            </section>
          )}

          <section className="report-card" aria-labelledby="crime">
            <h3 id="crime">Crime model <span className="report-tag">Experimental</span></h3>
            {r.crime.available ? <>
              <ul className="report-bars">
                {Object.entries(r.crime.scores).map(([cam, score]) => (
                  <li key={cam} className={cn(cam === r.crime.flagged && "flagged")}>
                    <span>{cam}</span>
                    <span className="report-bar"><span style={{ width: `${Math.max(2, (score ?? 0) * 100)}%` }} /></span>
                    <span className="num">{score === null ? "n/a" : score.toFixed(2)}</span>
                  </li>
                ))}
              </ul>
              <p className="muted mt-3">Rates each clip as a whole, 0 to 1. Trained on the public UCF-Crime videos: it tells crime videos from ordinary ones 83% of the time (AUC), but cannot name the offence, the moment in a clip this short, or the person.</p>
            </> : <p className="muted">Its files were not found on this computer, so it was not run.</p>}
          </section>

          {r.suspect && (
            <section className="report-card report-route" aria-labelledby="route">
              <h3 id="route">Where they were seen</h3>
              <ol className="report-sightings">
                {r.suspect.sightings.map((x, i) => (
                  <li key={`${x.cam}-${x.track}`}>
                    {x.still ? <img src={picture(x.still)} alt={sample ? `A picture from ${x.camera}` : `${x.camera}, with the suspect in a red box`} /> : <div className="report-nopic" />}
                    <div>
                      <p className="font-semibold"><span className="report-step">{i + 1}</span>{x.camera}</p>
                      <p className="num muted">{filmClock(x.from)} to {filmClock(x.to)} into the clip</p>
                      <p>{x.way[0].toUpperCase() + x.way.slice(1)}.</p>
                      <p className={cn("mt-1 text-sm", x.by === "appearance" && "text-[var(--alert)]")}>
                        {x.by === "description" ? "Picked by the description" : x.by === "scene" ? "On the flagged clip" : `Same person, ${percent(x.sure)} sure`}
                      </p>
                    </div>
                  </li>
                ))}
              </ol>
              {r.suspect.not_seen.length > 0 && <p className="muted mt-3">Not found on {list(r.suspect.not_seen)}.</p>}
            </section>
          )}

          {r.others.length > 0 && (
            <section className="report-card" aria-labelledby="others">
              <h3 id="others">{r.suspect?.picked === "scene" ? `Also on ${r.crime.flagged}` : "Next closest to the description"}</h3>
              <div className="report-photos small">
                {r.others.map((o) => <figure key={o.photo}><img src={picture(o.photo)} alt={`Someone on ${o.camera}`} /><figcaption className="muted">{o.camera}{o.fit !== null && `, ${fitting(o.fit).replace(" the description", "")}`}</figcaption></figure>)}
              </div>
              <p className="muted mt-2">Shown so that the choice can be checked.</p>
            </section>
          )}

          <section className="report-card report-models">
            <h3>How this was worked out</h3>
            <ul className="grid gap-1">
              {MODELS.map(([name, what]) => <li key={name} className="muted"><b className="font-medium text-foreground">{name}</b> {what}.</li>)}
            </ul>
            <p className="muted mt-2">Everything ran on this computer. A match is a lead for a person to check against the footage, not proof.</p>
          </section>
        </div>
      )}
    </main>
  );
}
