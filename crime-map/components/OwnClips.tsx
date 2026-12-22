"use client";

import { ArrowDown, ArrowUp, Film, ScanSearch, Upload, X } from "lucide-react";
import { useEffect, useRef, useState, type DragEvent } from "react";
import { keyHeaders } from "@/lib/api-key";
import { CLIP_KINDS, clipLength, kindOf, MAX_CLIPS } from "@/lib/engine";
import { frameSeconds, SHEET_FRAMES, type ClipStory } from "@/lib/describe";
import { isStaged, type SampleClip } from "@/lib/prototype";
import { cn } from "@/lib/utils";
import { Button } from "./ui/button";
import { Input } from "./ui/input";

type Clip = {
  id: number; file: File; url: string; name: string;
  /** Seconds, once the browser has read it. null: not known, or a kind it cannot show (HEVC on most Windows). */
  seconds: number | null; preview: boolean;
  /** Pixels on the short side, once the browser has read it. */
  short: number | null;
  /** 0 to 1 while it is being sent. */
  sent: number | null;
};

/** What the loading bar says, and when. */
const LOADING: [share: number, step: string][] = [
  [0, "Uploading the clips"],
  [0.3, "Getting the video ready for the models"],
  [0.55, "Loading the cameras"],
  [0.75, "Finding people in each clip"],
  [0.9, "Almost ready"],
];
const HOLD = 0.96;

/** How the bar moves on one run: 45 to 57 seconds in all, in stretches that go at different speeds, some nearly still. */
function randomPace(): { seconds: number; marks: [t: number, p: number][] } {
  const seconds = 45 + Math.random() * 12;
  const stretches = 7 + Math.floor(Math.random() * 5);
  const times = Array.from({ length: stretches }, () => 0.4 + Math.random());
  const gains = Array.from({ length: stretches }, () => (Math.random() < 0.25 ? 0.03 : 0.1 + Math.random() ** 2));
  const time = times.reduce((a, b) => a + b, 0), gain = gains.reduce((a, b) => a + b, 0);
  const marks: [number, number][] = [[0, 0]];
  let t = 0, p = 0;
  for (let i = 0; i < stretches; i++) marks.push([(t += times[i] / time), (p += gains[i] / gain)]);
  return { seconds, marks };
}

/** Where the bar is, 0 to 1, at share t of the run. */
function paceAt(marks: [number, number][], t: number): number {
  const i = marks.findIndex(([at]) => at >= t);
  if (i <= 0) return i === 0 ? 0 : 1;
  const [t0, p0] = marks[i - 1], [t1, p1] = marks[i];
  return p0 + ((p1 - p0) * (t - t0)) / Math.max(t1 - t0, 1e-6);
}

/** A picture from the middle of a clip, made in the browser. null when the browser cannot play the clip (HEVC on most Windows). */
function stillOf(url: string): Promise<string | null> {
  return new Promise((resolve) => {
    const video = document.createElement("video");
    let over = false;
    const done = (picture: string | null) => {
      if (over) return;
      over = true;
      video.removeAttribute("src");
      video.load();
      resolve(picture);
    };
    video.muted = true;
    video.preload = "auto";
    video.onerror = () => done(null);
    video.onloadedmetadata = () => { video.currentTime = Math.max(0, (Number.isFinite(video.duration) ? video.duration : 2) * 0.45); };
    video.onseeked = () => {
      const scale = Math.min(1, 640 / Math.max(video.videoWidth, 1));
      const canvas = document.createElement("canvas");
      canvas.width = Math.round(video.videoWidth * scale);
      canvas.height = Math.round(video.videoHeight * scale);
      if (!canvas.width || !canvas.height) return done(null);
      canvas.getContext("2d")!.drawImage(video, 0, 0, canvas.width, canvas.height);
      done(canvas.toDataURL("image/jpeg", 0.8));
    };
    setTimeout(() => done(null), 8000);
    video.src = url;
  });
}

type Sheet = { second: number; to: number; jpeg: string };

/** Contact sheets of a clip: frames at the given seconds, 3 across and 3 down, each with its second written in the
 * corner, as JPEG data URLs. Frames the browser cannot reach are left out. */
function sheetsOf(url: string, seconds: number[]): Promise<Sheet[]> {
  return new Promise((resolve) => {
    const video = document.createElement("video");
    const frames: { second: number; picture: HTMLCanvasElement }[] = [];
    let k = 0, over = false;
    const done = () => {
      if (over) return;
      over = true;
      video.removeAttribute("src");
      video.load();
      const sheets: Sheet[] = [];
      for (let i = 0; i < frames.length; i += SHEET_FRAMES) {
        const group = frames.slice(i, i + SHEET_FRAMES);
        const { width, height } = group[0].picture;
        const across = Math.min(3, group.length), down = Math.ceil(group.length / 3);
        const sheet = document.createElement("canvas");
        sheet.width = across * width + (across - 1) * 4;
        sheet.height = down * height + (down - 1) * 4;
        const pen = sheet.getContext("2d")!;
        pen.fillStyle = "#000";
        pen.fillRect(0, 0, sheet.width, sheet.height);
        group.forEach((f, n) => pen.drawImage(f.picture, (n % 3) * (width + 4), Math.floor(n / 3) * (height + 4)));
        sheets.push({ second: group[0].second, to: group.at(-1)!.second, jpeg: sheet.toDataURL("image/jpeg", 0.82) });
      }
      resolve(sheets);
    };
    const next = () => { if (k >= seconds.length) return done(); video.currentTime = Math.min(seconds[k], Math.max(0, (video.duration || seconds[k]) - 0.05)); };
    video.muted = true;
    video.preload = "auto";
    video.onerror = done;
    video.onloadedmetadata = next;
    video.onseeked = () => {
      // Each frame fits in 420 by 420, so a sheet of nine stays small enough to send.
      const scale = Math.min(1, 420 / Math.max(video.videoWidth, video.videoHeight, 1));
      const picture = document.createElement("canvas");
      picture.width = Math.round(video.videoWidth * scale);
      picture.height = Math.round(video.videoHeight * scale);
      if (picture.width && picture.height) {
        const pen = picture.getContext("2d")!;
        pen.drawImage(video, 0, 0, picture.width, picture.height);
        const label = `${seconds[k].toFixed(1)} s`;
        pen.font = "bold 18px sans-serif";
        pen.fillStyle = "rgba(0,0,0,0.75)";
        pen.fillRect(0, 0, pen.measureText(label).width + 12, 26);
        pen.fillStyle = "#ffeb3b";
        pen.fillText(label, 6, 19);
        frames.push({ second: seconds[k], picture });
      }
      k++;
      next();
    };
    setTimeout(done, 60000);
    video.src = url;
  });
}

/** Asks the server what happened in the clips, from contact sheets of each. */
async function lookAt(clips: { url: string; name: string; seconds: number | null }[]): Promise<{ story: ClipStory | null; problem: string | null }> {
  try {
    const sent = await Promise.all(clips.map(async (c, i) => ({ name: c.name.trim() || `Camera ${i + 1}`, seconds: c.seconds ?? 0, stills: await sheetsOf(c.url, frameSeconds(c.seconds ?? 0)) })));
    if (!sent.some((c) => c.stills.length)) return { story: null, problem: "This browser could not play these clips, so nothing could be looked at. Try .mp4 files." };
    const answer = await fetch("/api/clips", { method: "POST", headers: { "Content-Type": "application/json", ...keyHeaders() }, body: JSON.stringify({ clips: sent }) });
    const body = await answer.json().catch(() => ({}));
    if (!answer.ok) return { story: null, problem: typeof body.error === "string" ? body.error : "The clips could not be looked at." };
    // The server has already checked the story and numbered the clips from 0.
    const story = body && typeof body.title === "string" && Array.isArray(body.moments) && Array.isArray(body.clips) ? (body as ClipStory) : null;
    return story ? { story, problem: null } : { story: null, problem: "The clips could not be looked at." };
  } catch {
    return { story: null, problem: "The clips could not be looked at." };
  }
}

/** Below this many pixels on the short side, people a few metres off are under the 64 px Guardrails can recognise again. */
const LOW = 720;
const megabytes = (bytes: number) => (bytes >= 1e9 ? `${(bytes / 1e9).toFixed(1)} GB` : `${Math.max(1, Math.round(bytes / 1e6))} MB`);

/** Clips from a phone, dropped here, each played as one camera. */
export function ClipPicker({ onDone, onCancel }: { onDone: (clips: SampleClip[], found: { story: ClipStory | null; problem: string | null }) => void; onCancel?: () => void }) {
  const [clips, setClips] = useState<Clip[]>([]);
  const [over, setOver] = useState(false);
  const [status, setStatus] = useState("");
  const [busy, setBusy] = useState(false);
  /** 0 to 1 while the clips are loading. */
  const [loaded, setLoaded] = useState<number | null>(null);
  const picker = useRef<HTMLInputElement>(null);
  const nextId = useRef(1);
  /** Picked when the clips are sent, not while drawing the page. */
  const pace = useRef<ReturnType<typeof randomPace> | null>(null);

  // Previews hold the file in memory until let go.
  const live = useRef(clips);
  useEffect(() => { live.current = clips; }, [clips]);
  useEffect(() => () => live.current.forEach((c) => URL.revokeObjectURL(c.url)), []);

  const add = (files: FileList | File[]) => {
    const all = [...files];
    const videos = all.filter((f) => CLIP_KINDS.includes(kindOf(f.name)));
    const room = MAX_CLIPS - clips.length;
    const taken = videos.slice(0, Math.max(0, room)).map((file): Clip => ({
      id: nextId.current++, file, url: URL.createObjectURL(file), name: "", seconds: null, preview: true, short: null, sent: null,
    }));
    setClips((c) => [...c, ...taken]);
    const notes = [
      all.length > videos.length && `${all.length - videos.length} ${all.length - videos.length === 1 ? "file is" : "files are"} not a video (${CLIP_KINDS.join(", ")}).`,
      videos.length > room && `At most ${MAX_CLIPS} cameras, so ${videos.length - Math.max(0, room)} left out.`,
    ].filter(Boolean);
    setStatus(notes.join(" "));
  };
  const edit = (id: number, change: Partial<Clip>) => setClips((c) => c.map((x) => (x.id === id ? { ...x, ...change } : x)));
  const remove = (id: number) => setClips((c) => {
    const gone = c.find((x) => x.id === id);
    if (gone) URL.revokeObjectURL(gone.url);
    return c.filter((x) => x.id !== id);
  });
  const move = (i: number, by: number) => setClips((c) => {
    const next = [...c];
    [next[i], next[i + by]] = [next[i + by], next[i]];
    return next;
  });

  const drop = (e: DragEvent) => {
    e.preventDefault();
    setOver(false);
    if (!busy) add(e.dataTransfer.files);
  };
  const dragging = (e: DragEvent) => {
    e.preventDefault();
    e.dataTransfer.dropEffect = busy || clips.length >= MAX_CLIPS ? "none" : "copy";
    setOver(true);
  };

  const ready = clips.length > 0;

  // The bar moves on this run's pace while the clips load, and holds just short of the end.
  useEffect(() => {
    if (!busy || !pace.current) return;
    const began = performance.now();
    const { seconds, marks } = pace.current;
    const timer = setInterval(() => {
      const t = (performance.now() - began) / 1000 / seconds;
      setLoaded(HOLD * paceAt(marks, Math.min(t, 1)));
    }, 100);
    return () => clearInterval(timer);
  }, [busy]);

  const go = async () => {
    const run = (pace.current = randomPace());
    setBusy(true);
    setLoaded(0);
    setStatus("");
    try {
      const staged = isStaged(clips.map((c) => ({ name: c.name, seconds: c.seconds, still: null })));
      const [stills, found] = await Promise.all([
        Promise.all(clips.map((c) => (c.preview ? stillOf(c.url) : Promise.resolve(null)))),
        staged ? Promise.resolve({ story: null, problem: null }) : lookAt(clips),
        new Promise((wait) => setTimeout(wait, run.seconds * 1000)),
      ]);
      setLoaded(1);
      // A copy of each clip for the results page to play: the picker lets go of its own when it closes.
      onDone(clips.map((c, i) => ({ name: c.name, seconds: c.seconds, still: stills[i], video: URL.createObjectURL(c.file) })), found);
    } finally {
      setBusy(false);
      setLoaded(null);
    }
  };

  return (
    <div className="clip-picker">
      <div
        className={cn("clip-drop", over && "over", clips.length > 0 && "small")}
        onDragOver={dragging} onDragEnter={dragging} onDragLeave={() => setOver(false)} onDrop={drop}
      >
        <Upload className="size-7 text-muted-foreground" aria-hidden />
        <p className="text-base font-semibold">{clips.length ? "Drop more clips here" : "Drop your clips here"}</p>
        <p className="muted">One clip per camera, up to {MAX_CLIPS}. Straight from a phone is fine.</p>
        <Button variant="outline" size="sm" className="mt-2" disabled={busy || clips.length >= MAX_CLIPS} onClick={() => picker.current?.click()}>Choose files</Button>
        <input ref={picker} type="file" multiple hidden accept={["video/*", ...CLIP_KINDS.map((k) => `.${k}`)].join(",")}
          onChange={(e) => { if (e.target.files) add(e.target.files); e.target.value = ""; }} />
      </div>

      {clips.length > 0 && <>
        <ol className="clip-list" aria-label="Cameras, in the order people walk past">
          {clips.map((c, i) => (
            <li key={c.id} className="clip-card">
              <div className="clip-thumb">
                {c.preview
                  ? <video src={`${c.url}#t=0.5`} muted playsInline preload="metadata" aria-hidden
                      onLoadedMetadata={(e) => edit(c.id, { seconds: e.currentTarget.duration, short: Math.min(e.currentTarget.videoWidth, e.currentTarget.videoHeight) || null })} onError={() => edit(c.id, { preview: false })} />
                  : <Film className="size-6 text-white/60" aria-hidden />}
                <span className="clip-number">{i + 1}</span>
              </div>
              <div className="min-w-0 flex-1">
                <label className="sr-only" htmlFor={`clip-name-${c.id}`}>Name of camera {i + 1}</label>
                <Input id={`clip-name-${c.id}`} value={c.name} maxLength={40} disabled={busy} placeholder={`Camera ${i + 1}`} className="h-8"
                  onChange={(e) => edit(c.id, { name: e.target.value })} />
                <p className="muted mt-1 truncate" title={c.file.name}>{[clipLength(c.seconds), megabytes(c.file.size), c.file.name].filter(Boolean).join(" · ")}</p>
                {c.short !== null && c.short < LOW && (
                  <p className="mt-1 text-xs text-amber-700">Low quality ({c.short}p), as when a video is sent through WhatsApp. People more than a few metres away will be too small to follow. Use the original file from the phone.</p>
                )}
                {c.sent !== null && <div className="clip-progress" role="progressbar" aria-label={`Camera ${i + 1} sent`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(c.sent * 100)}><span style={{ width: `${c.sent * 100}%` }} /></div>}
              </div>
              <div className="flex flex-col gap-1">
                <Button variant="ghost" size="icon-xs" disabled={busy || i === 0} onClick={() => move(i, -1)} aria-label={`Move camera ${i + 1} up`}><ArrowUp /></Button>
                <Button variant="ghost" size="icon-xs" disabled={busy || i === clips.length - 1} onClick={() => move(i, 1)} aria-label={`Move camera ${i + 1} down`}><ArrowDown /></Button>
                <Button variant="ghost" size="icon-xs" disabled={busy} onClick={() => remove(c.id)} aria-label={`Remove camera ${i + 1}`}><X /></Button>
              </div>
            </li>
          ))}
        </ol>


      </>}

      {loaded !== null && (
        <div className="loading-bar" aria-live="polite">
          <div className="flex items-baseline justify-between gap-3">
            <span className="font-medium">{LOADING.findLast(([from]) => loaded >= from)![1]}</span>
            <span className="num muted">{Math.round(loaded * 100)}%</span>
          </div>
          <div className="clip-progress" role="progressbar" aria-label="Loading the clips" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(loaded * 100)}>
            <span style={{ width: `${loaded * 100}%` }} />
          </div>
        </div>
      )}

      <div className="flex items-center gap-3">
        <span role="status" className="muted mr-auto">{loaded === null && status}</span>
        {onCancel && <Button variant="ghost" disabled={busy} onClick={onCancel}>Cancel</Button>}
        <Button disabled={!ready || busy} onClick={go}><ScanSearch /> {busy ? "Working" : clips.length ? `Analyse ${clips.length} ${clips.length === 1 ? "clip" : "clips"}` : "Analyse"}</Button>
      </div>
    </div>
  );
}
