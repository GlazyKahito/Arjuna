"use client";

import { useState } from "react";
import type { Analysis } from "@/lib/engine";
import { sampleReport } from "@/lib/prototype";
import { ClipReport, type Found } from "./ClipReport";
import { ClipPicker } from "./OwnClips";
import { MenuButton, Shell } from "./Shell";

/** Upload clips, then read what happened in them. */
export function CameraDemo() {
  const [sample, setSample] = useState<Analysis | null>(null);
  const [found, setFound] = useState<Found | undefined>();
  return (
    <Shell page="demo"><div className="demo">
      <header className="topbar">
        <MenuButton />
        <h1>Camera demo</h1>
      </header>
      {sample ? (
        <ClipReport analysis={sample} session="" sample found={found} onNew={() => setSample(null)} />
      ) : (
        <main className="demo-pick">
          <ClipPicker onDone={(clips, seen) => { setFound({ ...seen, clips }); setSample({ status: "done", step: "", share: 1, report: sampleReport(clips), error: null }); }} />
        </main>
      )}
    </div></Shell>
  );
}
