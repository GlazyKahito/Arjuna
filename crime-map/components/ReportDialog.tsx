"use client";

import { ChevronDown, Copy, Mail } from "lucide-react";
import { useMemo, useState } from "react";
import { formatDistance, nearestStations, type LngLat, type Station } from "@/lib/geo";
import { composeReport, mailtoLink } from "@/lib/report";
import type { Incident, Place } from "@/lib/types";
import { Button } from "./ui/button";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "./ui/collapsible";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "./ui/dialog";
import { Field, FieldDescription, FieldLabel } from "./ui/field";
import { Input } from "./ui/input";
import { NativeSelect, NativeSelectOption } from "./ui/native-select";
import { Textarea } from "./ui/textarea";

export type ReportDraft = {
  at: LngLat;
  place: Place;
  /** Station to start on; the nearest one when left out. */
  station?: string;
  /** Existing record, or null when an officer is writing up a new one. */
  incident: Incident | null;
  simulated: boolean;
};

const now = () => {
  const d = new Date();
  return new Date(d.getTime() - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
};

/** Prepares a report for the nearest station. It never sends anything itself. */
export function ReportDialog({ draft, stations, onClose }: { draft: ReportDraft; stations: Station[]; onClose: () => void }) {
  const { incident, at, place, simulated } = draft;
  const ranked = useMemo(() => nearestStations(at, stations, stations.length), [at, stations]);
  const [stationName, setStationName] = useState(draft.station ?? ranked[0].station.name);
  const [offence, setOffence] = useState(incident?.offence ?? "");
  const [when, setWhen] = useState(() => (incident ? `${incident.date}T${incident.time ?? "00:00"}` : now()));
  const [details, setDetails] = useState(incident?.detail ?? "");
  const [officer, setOfficer] = useState("");
  const [preview, setPreview] = useState(false);
  const [status, setStatus] = useState("");

  const { station, metres } = ranked.find((r) => r.station.name === stationName) ?? ranked[0];
  const report = composeReport({
    offence, details, officer, at, place, station, metres, simulated,
    when: incident && !incident.time ? incident.date : when.replace("T", " "),
    address: incident?.address ?? "",
    caseNumber: incident?.caseNumber ?? "",
  });
  const ready = offence.trim().length > 0;
  const canEmail = !simulated && Boolean(station.email);

  return (
    <Dialog open onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>Report to {station.name} police station</DialogTitle>
          <DialogDescription>
            {simulated
              ? "This is a sample incident, so email is switched off. No false report can reach a real station."
              : "This prepares the report. Nothing is sent until you send it."}
          </DialogDescription>
        </DialogHeader>
        <div className="report-grid">
          <Field className="wide">
            <FieldLabel htmlFor="report-station">Police station</FieldLabel>
            <NativeSelect id="report-station" className="w-full" value={station.name} onChange={(e) => { setStationName(e.target.value); setStatus(""); }}>
              {ranked.map((r) => <NativeSelectOption key={r.station.name} value={r.station.name}>{r.station.name}, {formatDistance(r.metres)}</NativeSelectOption>)}
            </NativeSelect>
            <FieldDescription className="text-xs">Nearest first, in a straight line. Check which one has jurisdiction.{station.unverified && " This map position is not confirmed."}</FieldDescription>
          </Field>
          <Field>
            <FieldLabel htmlFor="report-offence">Offence</FieldLabel>
            <Input id="report-offence" value={offence} onChange={(e) => setOffence(e.target.value)} readOnly={Boolean(incident)} required />
          </Field>
          <Field>
            <FieldLabel htmlFor="report-when">When</FieldLabel>
            <Input id="report-when" type="datetime-local" value={when} onChange={(e) => setWhen(e.target.value)} readOnly={Boolean(incident)} />
          </Field>
          <Field className="wide">
            <FieldLabel htmlFor="report-details">What happened</FieldLabel>
            <Textarea id="report-details" rows={3} maxLength={800} value={details} onChange={(e) => setDetails(e.target.value)} />
          </Field>
          <Field className="wide">
            <FieldLabel htmlFor="report-officer">Your name and rank</FieldLabel>
            <Input id="report-officer" value={officer} maxLength={80} onChange={(e) => setOfficer(e.target.value)} />
          </Field>
        </div>
        <Collapsible open={preview} onOpenChange={setPreview} className="min-w-0">
          <CollapsibleTrigger asChild>
            <Button variant="ghost" size="sm" className="-ml-2.5">Read the full report <ChevronDown className={preview ? "rotate-180" : undefined} /></Button>
          </CollapsibleTrigger>
          <CollapsibleContent><pre className="report-text">{report.body}</pre></CollapsibleContent>
        </Collapsible>
        <div>
          <p>
            Call {[station.phone, station.mobile].filter(Boolean).map((p, i) => (
              <span key={p}>{i > 0 && " or "}<a href={`tel:${p.replace(/\s/g, "")}`}>{p}</a></span>
            ))}. In an emergency, call 112.
          </p>
          {!station.email && <p className="muted mt-1">The official directory has no working email for this station. Call, then read out or copy the report.</p>}
        </div>
        <DialogFooter className="items-center">
          <span role="status" className="muted mr-auto">{status || (ready ? "" : "Enter the offence to continue.")}</span>
          <Button
            variant={canEmail ? "outline" : "default"}
            disabled={!ready}
            onClick={() => navigator.clipboard.writeText(`${report.subject}\n\n${report.body}`).then(
              () => setStatus("Report copied."),
              () => { setPreview(true); setStatus("The browser blocked copying. Copy the text above by hand."); },
            )}
          >
            <Copy /> Copy report
          </Button>
          {canEmail && (ready ? (
            <Button asChild>
              <a href={mailtoLink(station.email, report)} className="no-underline! text-primary-foreground!" onClick={() => setStatus("Your email app has the report. Press send there.")}><Mail /> Open in email</a>
            </Button>
          ) : <Button disabled><Mail /> Open in email</Button>)}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
