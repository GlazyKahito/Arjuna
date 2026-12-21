"use client";

import { Check, ChevronDown, ListFilter, X } from "lucide-react";
import type { CSSProperties, ReactNode } from "react";
import { hourText, weekdaysText } from "@/lib/answer";
import { GROUPS, RANGES } from "@/lib/config";
import { START, TIMES, WEEKEND, WORKDAYS, type FilterState } from "@/lib/filters";
import type { Ranked } from "@/lib/stats";
import { Checkbox } from "./ui/checkbox";
import { NativeSelect, NativeSelectOption } from "./ui/native-select";
import { Popover, PopoverClose, PopoverContent, PopoverTrigger } from "./ui/popover";
import { Switch } from "./ui/switch";

type Props = {
  filters: FilterState;
  stations: string[];
  offences: Ranked[];
  groupCounts: number[] | null;
  imported: boolean;
  /** The last day in the records, which every period counts back from. */
  through: string;
  onlyInView: boolean;
  /** Words for the pin, which already limits the figures to its circle. */
  pinned: string;
  onChange: (part: Partial<FilterState>) => void;
  onOnlyInView: (on: boolean) => void;
  onUnpin: () => void;
  onClear: () => void;
};

const same = (a: number[] | null, b: number[] | null) => String(a) === String(b);
const spanText = ([from, to]: [number, number]) => `${hourText(from)} to ${hourText(to)}`;
const capital = (s: string) => s[0].toUpperCase() + s.slice(1);

/** One line of the filter menu: what it is about, and the choice. */
function Line({ label, value, onPick, children }: { label: string; value: string; onPick: (value: string) => void; children: ReactNode }) {
  return (
    <label className="filter-line"><span>{label}</span>
      <NativeSelect className="w-44" value={value} onChange={(e) => onPick(e.target.value)}>{children}</NativeSelect>
    </label>
  );
}

/** The period and one menu for the rest. A filter only takes up room on the page once it is on. */
export function FilterBar({ filters: f, stations, offences, groupCounts, imported, through, onlyInView, pinned, onChange, onOnlyInView, onUnpin, onClear }: Props) {
  const allGroups = f.groups.length === GROUPS.length;
  const ranges = [...RANGES, ...(f.days && !RANGES.some((r) => r === f.days) ? [f.days] : [])].sort((a, b) => a - b);
  const time = f.hours && (TIMES.find((t) => same(t.hours, f.hours))?.label ?? spanText(f.hours));
  const on: { label: string; off: () => void }[] = [
    (f.offence || !allGroups) && { label: f.offence || GROUPS.filter((g) => f.groups.includes(g.id)).map((g) => g.label).join(", ") || "No crimes", off: () => onChange({ offence: "", groups: START.groups }) },
    time && { label: time, off: () => onChange({ hours: null }) },
    f.weekdays.length > 0 && { label: capital(weekdaysText(f.weekdays)), off: () => onChange({ weekdays: [] }) },
    f.detected && { label: f.detected === "yes" ? "Detected" : "Undetected", off: () => onChange({ detected: "" }) },
    pinned && { label: pinned, off: onUnpin },
    (f.street || f.area) && { label: f.street || f.area, off: () => onChange({ street: "", area: "" }) },
    f.station && { label: `${f.station} station`, off: () => onChange({ station: "" }) },
    onlyInView && !pinned && { label: "Map area", off: () => onOnlyInView(false) },
  ].filter((v): v is { label: string; off: () => void } => Boolean(v));

  return (
    <div className="pills" role="group" aria-label="Filters">
      <Popover>
        <PopoverTrigger className="pill"><span>{f.days ? `Last ${f.days} days` : "All dates"}</span><ChevronDown /></PopoverTrigger>
        <PopoverContent className="w-52">
          {[...ranges, ...(imported ? [0] : [])].map((r) => (
            <PopoverClose asChild key={r}>
              <button type="button" className="choice" aria-pressed={f.days === r} onClick={() => onChange({ days: r })}>
                <span>{r ? `Last ${r} days` : "All dates"}</span><Check className={f.days === r ? undefined : "invisible"} />
              </button>
            </PopoverClose>
          ))}
          <p className="muted px-2.5 pt-1 pb-2">Up to {through}</p>
        </PopoverContent>
      </Popover>

      <Popover>
        <PopoverTrigger className="pill"><ListFilter /><span>Filter</span></PopoverTrigger>
        <PopoverContent className="w-80 p-3">
          {GROUPS.map((g, i) => (
            <label key={g.id} className="choice">
              {/* The tick box carries the group's colour in the chart, so it doubles as the key. */}
              <Checkbox
                style={{ "--primary": g.color } as CSSProperties}
                checked={f.groups.includes(g.id)}
                onCheckedChange={(ticked) => onChange({ offence: "", groups: GROUPS.map((x) => x.id).filter((id) => (id === g.id ? ticked === true : f.groups.includes(id))) })}
              />
              <span>{g.label}</span><span className="num muted">{groupCounts?.[i].toLocaleString("en")}</span>
            </label>
          ))}
          <div className="filter-lines">
            <Line label="Offence" value={f.offence} onPick={(offence) => onChange({ offence, groups: START.groups })}>
              <NativeSelectOption value="">Any</NativeSelectOption>
              {offences.map((o) => <NativeSelectOption key={o.name} value={o.name}>{o.name} ({o.count})</NativeSelectOption>)}
              {f.offence && !offences.some((o) => o.name === f.offence) && <NativeSelectOption value={f.offence}>{f.offence}</NativeSelectOption>}
            </Line>
            <Line label="Time" value={String(f.hours ?? "")} onPick={(v) => onChange({ hours: v ? (v.split(",").map(Number) as [number, number]) : null })}>
              <NativeSelectOption value="">Any</NativeSelectOption>
              {TIMES.map((t) => <NativeSelectOption key={t.label} value={String(t.hours)}>{t.label}, {spanText(t.hours)}</NativeSelectOption>)}
              {f.hours && !TIMES.some((t) => same(t.hours, f.hours)) && <NativeSelectOption value={String(f.hours)}>{spanText(f.hours)}</NativeSelectOption>}
            </Line>
            <Line label="Days" value={String(f.weekdays)} onPick={(v) => onChange({ weekdays: v ? v.split(",").map(Number) : [] })}>
              <NativeSelectOption value="">Any</NativeSelectOption>
              <NativeSelectOption value={String(WORKDAYS)}>Weekdays</NativeSelectOption>
              <NativeSelectOption value={String(WEEKEND)}>Weekends</NativeSelectOption>
              {f.weekdays.length > 0 && !same(f.weekdays, WORKDAYS) && !same(f.weekdays, WEEKEND) && <NativeSelectOption value={String(f.weekdays)}>{weekdaysText(f.weekdays)}</NativeSelectOption>}
            </Line>
            <Line label="Status" value={f.detected} onPick={(v) => onChange({ detected: v as FilterState["detected"] })}>
              <NativeSelectOption value="">Any</NativeSelectOption>
              <NativeSelectOption value="yes">Detected</NativeSelectOption>
              <NativeSelectOption value="no">Undetected</NativeSelectOption>
            </Line>
            <Line label="Station" value={f.station} onPick={(station) => onChange({ station })}>
              <NativeSelectOption value="">Any</NativeSelectOption>
              {stations.map((s) => <NativeSelectOption key={s} value={s}>{s}</NativeSelectOption>)}
            </Line>
            <label className="filter-line"><span>Only the map area</span><Switch size="sm" checked={onlyInView} disabled={Boolean(pinned)} onCheckedChange={onOnlyInView} /></label>
          </div>
        </PopoverContent>
      </Popover>

      {on.map(({ label, off }) => <button key={label} type="button" className="pill on" title={label} aria-label={`Remove the filter ${label}`} onClick={off}><span>{label}</span><X /></button>)}
      {on.length > 1 && <button type="button" className="pill plain" onClick={onClear}>Clear</button>}
    </div>
  );
}
