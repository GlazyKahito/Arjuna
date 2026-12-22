import { GROUPS } from "./config.ts";
import { toDay, weekday } from "./dates.ts";
import type { Group, Incident } from "./types.ts";

export type Ranked = { name: string; count: number; group?: Group };
export type DayCount = { day: number; counts: number[]; total: number };

export function rank(incidents: Incident[], key: "offence" | "station" | "street" | "area" | "ward"): Ranked[] {
  const found = new Map<string, Ranked>();
  for (const i of incidents) {
    const name = i[key];
    if (!name) continue;
    const entry = found.get(name);
    if (entry) entry.count++;
    else found.set(name, { name, count: 1, group: key === "offence" ? i.group : undefined });
  }
  return [...found.values()].sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
}

export function byDay(incidents: Incident[], from: number, to: number): DayCount[] {
  const days = Array.from({ length: to - from + 1 }, (_, i) => ({ day: from + i, counts: GROUPS.map(() => 0), total: 0 }));
  for (const i of incidents) {
    const d = days[toDay(i.date) - from];
    if (!d) continue;
    d.counts[GROUPS.findIndex((g) => g.id === i.group)]++;
    d.total++;
  }
  return days;
}

/** Counts as [weekday][hour], Monday first. Incidents with no time are left out. */
export function byHour(incidents: Incident[]): number[][] {
  const grid = Array.from({ length: 7 }, () => Array<number>(24).fill(0));
  for (const i of incidents) if (i.time) grid[weekday(toDay(i.date))][+i.time.slice(0, 2)]++;
  return grid;
}
