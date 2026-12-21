import { fromDay, toDay } from "./dates.ts";
import { groupFor, sentenceCase } from "./groups.ts";
import type { Dataset, Report } from "./types";

/** Splits CSV text into rows, honouring quotes, doubled quotes and line breaks inside quotes. */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  const src = text.replace(/^\uFEFF/, "");
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (quoted) {
      if (c !== '"') cell += c;
      else if (src[i + 1] === '"') { cell += '"'; i++; }
      else quoted = false;
    } else if (c === '"') quoted = true;
    else if (c === ",") { row.push(cell); cell = ""; }
    else if (c === "\n" || c === "\r") {
      if (c === "\r" && src[i + 1] === "\n") i++;
      row.push(cell); rows.push(row); row = []; cell = "";
    } else cell += c;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  return rows.filter((r) => r.some((v) => v.trim()));
}

const COLUMNS = {
  date: ["date", "datetime", "occurred", "occurredat", "incidentdate", "reporteddate"],
  time: ["time", "incidenttime"],
  offence: ["type", "primarytype", "crimetype", "offence", "offense", "crime", "category", "crimehead"],
  lat: ["latitude", "lat"],
  lng: ["longitude", "lng", "lon", "long"],
  id: ["id", "incidentid"],
  caseNumber: ["casenumber", "caseno", "fir", "firno", "firnumber"],
  detail: ["description", "detail", "details"],
  address: ["address", "block", "street", "location"],
  place: ["place", "premises", "locationdescription"],
  station: ["policestation", "station", "district", "zone"],
  detected: ["detected", "solved", "status", "arrest", "arrested", "arrestmade"],
};
type Column = keyof typeof COLUMNS;

type DateOrder = "dmy" | "mdy";
const SLASHED = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})/;

/** 03/04/2026 is ambiguous, so look for a row in the file that settles it. */
function dateOrder(values: string[]): { order: DateOrder; certain: boolean } {
  for (const v of values) {
    const m = SLASHED.exec(v);
    if (m && +m[1] > 12) return { order: "dmy", certain: true };
    if (m && +m[2] > 12) return { order: "mdy", certain: true };
  }
  return { order: "dmy", certain: !values.some((v) => SLASHED.test(v)) };
}

function readDate(value: string, order: DateOrder): string | null {
  const iso = /^(\d{4})[-/](\d{1,2})[-/](\d{1,2})/.exec(value);
  const slashed = SLASHED.exec(value);
  let parts: [string, string, string];
  if (iso) parts = [iso[1], iso[2], iso[3]];
  else if (slashed) parts = order === "dmy" ? [slashed[3], slashed[2], slashed[1]] : [slashed[3], slashed[1], slashed[2]];
  else return null;
  const date = `${parts[0]}-${parts[1].padStart(2, "0")}-${parts[2].padStart(2, "0")}`;
  const day = toDay(date);
  return Number.isFinite(day) && fromDay(day) === date ? date : null; // rejects 31 February
}

function readTime(value: string): string | null {
  const m = /(?:^|[T\s])(\d{1,2}):(\d{2})(?::\d{2}(?:\.\d+)?)?\s*(am|pm)?/i.exec(value);
  if (!m) return null;
  let hour = +m[1];
  if (m[3]) hour = (hour % 12) + (m[3].toLowerCase() === "pm" ? 12 : 0);
  return hour < 24 && +m[2] < 60 ? `${String(hour).padStart(2, "0")}:${m[2]}` : null;
}

function readCoordinate(value: string, limit: number): number | null {
  const n = Number(value);
  return value && Number.isFinite(n) && n !== 0 && Math.abs(n) <= limit ? n : null;
}

/** Reads a crime CSV in the browser. The file is never uploaded. */
export function datasetFromCsv(text: string, fileName: string): { dataset: Dataset; notes: string[] } {
  const [header, ...rows] = parseCsv(text);
  if (!header || !rows.length) throw new Error("The file has no rows. Choose a CSV with a header row and at least one incident.");

  const names = header.map((h) => h.toLowerCase().replace(/[^a-z]/g, ""));
  const index = Object.fromEntries(
    Object.entries(COLUMNS).map(([key, aliases]) => {
      const alias = aliases.find((a) => names.includes(a));
      return [key, alias ? names.indexOf(alias) : -1];
    }),
  ) as Record<Column, number>;

  const labels: Partial<Record<Column, string>> = { date: "date", offence: "type", lat: "latitude", lng: "longitude" };
  const missing = (Object.keys(labels) as Column[]).filter((k) => index[k] < 0).map((k) => labels[k]);
  if (missing.length) throw new Error(`The file needs these columns: ${missing.join(", ")}. Add them to the header row and import again.`);

  const get = (row: string[], key: Column) => (index[key] < 0 ? "" : (row[index[key]] ?? "").trim());
  const { order, certain } = dateOrder(rows.map((r) => get(r, "date")));

  let skipped = 0;
  const incidents: Report[] = [];
  rows.forEach((row, i) => {
    const rawDate = get(row, "date");
    const date = readDate(rawDate, order);
    if (!date) { skipped++; return; }
    const lat = readCoordinate(get(row, "lat"), 90);
    const lng = readCoordinate(get(row, "lng"), 180);
    const mapped = lat !== null && lng !== null;
    const offence = sentenceCase(get(row, "offence")) || "Not stated";
    const detected = get(row, "detected");
    incidents.push({
      id: `${get(row, "id") || "row"}-${i}`,
      caseNumber: get(row, "caseNumber"),
      offence,
      detail: sentenceCase(get(row, "detail")),
      group: groupFor(offence),
      date,
      time: readTime(get(row, "time")) ?? readTime(rawDate),
      lat: mapped ? lat : null,
      lng: mapped ? lng : null,
      address: get(row, "address"),
      place: sentenceCase(get(row, "place")),
      station: get(row, "station"),
      detected: detected ? /^(true|yes|y|1|detected|solved)$/i.test(detected) : null,
    });
  });
  if (!incidents.length) throw new Error("No dates could be read. Write them as YYYY-MM-DD and import again.");

  incidents.sort((a, b) => (b.date + (b.time ?? "")).localeCompare(a.date + (a.time ?? "")));
  const last = incidents[0].date;
  const first = incidents[incidents.length - 1].date;

  const notes: string[] = [];
  if (skipped) notes.push(`${skipped.toLocaleString("en")} ${skipped === 1 ? "row" : "rows"} skipped because the date could not be read.`);
  if (!certain) notes.push("Dates were read as day/month/year. Use YYYY-MM-DD if that is wrong.");
  return {
    dataset: { incidents, through: last, days: toDay(last) - toDay(first) + 1, sourceName: fileName, simulated: false },
    notes,
  };
}
