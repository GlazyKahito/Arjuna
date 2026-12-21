// Incident times are local wall-clock times with no zone, so all arithmetic is
// done on UTC day numbers and never goes through the viewer's time zone.
const MS = 86_400_000;

export const toDay = (iso: string) => Date.UTC(+iso.slice(0, 4), +iso.slice(5, 7) - 1, +iso.slice(8, 10)) / MS;
export const fromDay = (day: number) => new Date(day * MS).toISOString().slice(0, 10);
/** Monday is 0. */
export const weekday = (day: number) => (new Date(day * MS).getUTCDay() + 6) % 7;

const short = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });
const long = new Intl.DateTimeFormat("en-GB", { weekday: "short", day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
export const shortDate = (day: number) => short.format(day * MS);
export const longDate = (day: number) => long.format(day * MS);

/** Clock time some minutes after an incident, or the minutes themselves when its time is unknown. */
export function clockAt(time: string | null, minute: number): string {
  if (!time) return `+${Math.floor(minute)} min`;
  const total = +time.slice(0, 2) * 60 + +time.slice(3, 5) + Math.floor(minute);
  return `${String(Math.floor(total / 60) % 24).padStart(2, "0")}:${String(total % 60).padStart(2, "0")}`;
}
