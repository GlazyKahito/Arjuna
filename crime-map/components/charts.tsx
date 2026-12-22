"use client";

import { useState } from "react";
import { Bar, BarChart, BarStack, CartesianGrid, XAxis, YAxis } from "recharts";
import { GROUPS, GROUP_COLOR } from "@/lib/config";
import { longDate, shortDate } from "@/lib/dates";
import type { DayCount, Ranked } from "@/lib/stats";
import { Button } from "./ui/button";
import { ChartContainer, ChartTooltip, ChartTooltipContent, type ChartConfig } from "./ui/chart";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "./ui/table";

const n = (v: number) => v.toLocaleString("en");
const DAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const RAMP = ["#262626", "#333333", "#474747", "#5e5e5e", "#7a7a7a", "#9b9b9b", "#c4c4c4", "#ececec"];
const hourLabel = (h: number) => `${String(h).padStart(2, "0")}:00`;

const SERIES: ChartConfig = Object.fromEntries(GROUPS.map((g) => [g.id, { label: g.label, color: g.color }]));

export function DailyChart({ days, asTable }: { days: DayCount[]; asTable: boolean }) {
  if (asTable) {
    return (
      <div className="figures-table">
        <Table>
          <TableHeader><TableRow><TableHead>Date</TableHead>{GROUPS.map((g) => <TableHead key={g.id} className="num">{g.label}</TableHead>)}<TableHead className="num">Total</TableHead></TableRow></TableHeader>
          <TableBody>
            {days.map((d) => (
              <TableRow key={d.day}><TableCell className="nowrap">{shortDate(d.day)}</TableCell>{d.counts.map((c, i) => <TableCell key={i} className="num">{n(c)}</TableCell>)}<TableCell className="num">{n(d.total)}</TableCell></TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
    );
  }
  const last = days.length - 1;
  const ticks = [...new Set([0, Math.floor(last / 3), Math.floor((last * 2) / 3), last])].map((i) => days[i].day);
  const dense = days.length > 40;
  const data = days.map((d) => ({ day: d.day, ...Object.fromEntries(GROUPS.map((g, k) => [g.id, d.counts[k]])) }));
  return (
    <ChartContainer config={SERIES} className="aspect-auto h-44 w-full">
      <BarChart data={data} margin={{ top: 4, right: 16, bottom: 0, left: 0 }} barCategoryGap={dense ? 0 : 2}>
        <CartesianGrid vertical={false} />
        <XAxis dataKey="day" ticks={ticks} interval={0} tickFormatter={shortDate} tickLine={false} axisLine={false} height={22} />
        <YAxis width={28} tickCount={3} allowDecimals={false} tickLine={false} axisLine={false} />
        <ChartTooltip isAnimationActive={false} content={<ChartTooltipContent labelFormatter={(_, points) => (points[0] ? longDate(points[0].payload.day) : "")} />} />
        <BarStack radius={dense ? 0 : [2, 2, 0, 0]}>
          {GROUPS.map((g) => <Bar key={g.id} dataKey={g.id} fill={`var(--color-${g.id})`} shapeRendering={dense ? "crispEdges" : undefined} maxBarSize={22} isAnimationActive={false} />)}
        </BarStack>
      </BarChart>
    </ChartContainer>
  );
}

type RanksProps = {
  items: Ranked[];
  /** What one row is; used as the table heading. */
  noun: string;
  selected: string;
  onSelect: (name: string) => void;
  asTable: boolean;
};

const ROWS = 6;

/** Ranked rows with the bar behind the text, so long street names keep their full width. */
export function Ranks({ items, noun, selected, onSelect, asTable }: RanksProps) {
  const [all, setAll] = useState(false);
  if (!items.length) return <p className="muted">None recorded for these filters.</p>;

  const total = items.reduce((a, i) => a + i.count, 0);
  const share = (i: Ranked) => `${((i.count / total) * 100).toFixed(1)}%`;

  if (asTable) {
    return (
      <div className="figures-table">
        <Table>
          <TableHeader><TableRow><TableHead>{noun}</TableHead><TableHead className="num">Incidents</TableHead><TableHead className="num">Share</TableHead></TableRow></TableHeader>
          <TableBody>{items.map((i) => <TableRow key={i.name}><TableCell>{i.name}</TableCell><TableCell className="num">{n(i.count)}</TableCell><TableCell className="num">{share(i)}</TableCell></TableRow>)}</TableBody>
        </Table>
      </div>
    );
  }

  const top = all ? items : items.slice(0, ROWS);
  // A chosen row stays visible even when it ranks below the cut.
  const extra = selected && !top.some((i) => i.name === selected) ? items.filter((i) => i.name === selected) : [];
  const max = items[0].count;
  return (
    <>
      <ul className="ranks">
        {[...top, ...extra].map((i) => (
          <li key={i.name}>
            <button type="button" aria-pressed={selected === i.name} title={`${n(i.count)} incidents, ${share(i)}`} onClick={() => onSelect(selected === i.name ? "" : i.name)}>
              <i style={{ width: `${(i.count / max) * 100}%`, background: i.group ? GROUP_COLOR[i.group] : "#8a8a8a" }} />
              <span>{i.name}</span>
              <span>{n(i.count)}</span>
            </button>
          </li>
        ))}
      </ul>
      {items.length > ROWS && (
        <Button variant="link" size="sm" className="px-2" onClick={() => setAll(!all)}>{all ? "Show fewer" : `Show all ${n(items.length)}`}</Button>
      )}
    </>
  );
}

const STEPS: Record<string, [number, number]> = { ArrowLeft: [0, -1], ArrowRight: [0, 1], ArrowUp: [-1, 0], ArrowDown: [1, 0] };

export function HourGrid({ grid, asTable }: { grid: number[][]; asTable: boolean }) {
  const [active, setActive] = useState<[number, number] | null>(null);
  const max = Math.max(...grid.flat());
  if (!max) return <p className="muted">No times recorded for these filters.</p>;

  if (asTable) {
    return (
      <div className="figures-table">
        <Table>
          <TableHeader><TableRow><TableHead>Hour</TableHead>{DAYS.map((d) => <TableHead key={d} className="num">{d}</TableHead>)}</TableRow></TableHeader>
          <TableBody>
            {Array.from({ length: 24 }, (_, h) => <TableRow key={h}><TableCell>{hourLabel(h)}</TableCell>{grid.map((row, d) => <TableCell key={d} className="num">{n(row[h])}</TableCell>)}</TableRow>)}
          </TableBody>
        </Table>
      </div>
    );
  }

  const colour = (v: number) => (v ? RAMP[Math.max(1, Math.ceil((v / max) * (RAMP.length - 1)))] : RAMP[0]);
  return (
    <>
      <div
        className="hours"
        role="img"
        tabIndex={0}
        aria-label="Incidents by weekday and hour. Use the arrow keys to read each hour."
        onPointerLeave={() => setActive(null)}
        onBlur={() => setActive(null)}
        onFocus={(e) => { if (e.currentTarget.matches(":focus-visible")) setActive([0, 0]); }}
        onKeyDown={(e) => {
          const step = STEPS[e.key];
          if (!step) return;
          e.preventDefault();
          setActive((a) => { const [d, h] = a ?? [0, 0]; return [(d + step[0] + 7) % 7, (h + step[1] + 24) % 24]; });
        }}
      >
        {grid.map((row, d) => (
          <div key={d} className="hour-row">
            <span>{DAYS[d]}</span>
            {row.map((v, h) => (
              <span key={h} className={active?.[0] === d && active[1] === h ? "cell on" : "cell"} style={{ background: colour(v) }} onPointerEnter={() => setActive([d, h])} />
            ))}
          </div>
        ))}
        <div className="hour-row hour-axis"><span />{[0, 6, 12, 18].map((h) => <span key={h}>{hourLabel(h)}</span>)}</div>
      </div>
      <div className="readout num">
        {active ? (
          <span role="status"><b>{n(grid[active[0]][active[1]])}</b> on {DAYS[active[0]]}, {hourLabel(active[1])} to {hourLabel((active[1] + 1) % 24)}</span>
        ) : (
          <span className="ramp"><span>0</span>{RAMP.map((c) => <i key={c} style={{ background: c }} />)}<span>{n(max)} an hour</span></span>
        )}
      </div>
    </>
  );
}
