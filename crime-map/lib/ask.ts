import { PLACE } from "./config.ts";
import { TIMES, WEEKEND, WORKDAYS, type Field, type FilterState } from "./filters.ts";
import type { Group } from "./types.ts";

/*
 * Reads a plain question into filters, a place and the kind of answer wanted.
 * These are word rules, not a language model: they run in the browser, always
 * read the same words the same way, and report the words they could not use.
 */

export type Found = { kind: "Street" | "Neighbourhood" | "Police station" | "Landmark"; name: string };
export type Show = "count" | "where" | "when" | "trend" | "what" | "status" | "suspects" | "list";
export type Vocabulary = { places: Found[]; offences: string[]; cases: string[] };
export type Reading = {
  /** Only the filters the question names. */
  part: Partial<FilterState>;
  place: Found | null;
  /** Null when the question only names what to count. */
  show: Show | null;
  /** What "where" ranks. */
  by: Field;
  view: "incidents" | "heatmap" | "streets" | "table" | null;
  caseNumber: string | null;
  /** Narrows the question before it instead of starting again. */
  refine: boolean;
  unused: string[];
  /** Offences named after the first. Only one can be counted at a time. */
  others: string[];
  /** Asks to leave something out, which filters cannot do. Answering anyway would show the opposite. */
  negated: boolean;
  understood: boolean;
};

export const plain = (s: string) => s.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f.'’]/g, "").replace(/[^a-z0-9]+/g, " ").trim();

const STOP = new Set(`a an the of in on at by to for from with and or is are was were be been do does did done has have had it its this that these those them they there here
 i me my we us our you your can could would should will show give tell find get see look please what which who whose how many much number total any all every each some
 happen happens happened happening occur occurred take takes place taken place crime crimes incident incidents case cases record records report reports reported recorded
 near nearby around close next beside outside inside within between during after before since past last recent recently over about into through up down out only just also but now same
 most more less than common often usually still today's police station stations area areas street streets road roads neighbourhood neighbourhoods map mapped view
 time times day days hour hours week weeks month months happening currently if so vs versus against people person ${plain(PLACE)} mumbai`.split(/\s+/));

/** Too common in place names to point at one place. */
const GENERIC = new Set("hospital school bank park garden temple mandir market college church clinic lane marg nagar colony ground home court centre center mosque masjid shop shops highway east west north south link campus university library nursing medical".split(" "));
/** What people call a street, and what the map calls it. */
const SHORT: [RegExp, string][] = [
  [/\bm ?g road\b/, "mahatma gandhi road"], [/\blbs( marg| road)?\b/, "lal bahadur shastri marg"], [/\bsclr\b/, "santa cruz chembur link road"],
  [/\beeh\b/, "eastern express highway"], [/\bltt\b/, "lokmanya tilak terminus"],
];

/** Everyday words for an offence, matched to whatever the records call it. */
const OFFENCES: [RegExp, RegExp][] = [
  [/\battempt(s|ed)?( to| at)? murders?\b/, /attempt.*murder/i],
  [/\b(motor )?(vehicle|car|bike|motorcycle|motorbike|scooter|auto)s? (theft|stealing)s?\b|\bstolen (motor )?(vehicle|car|bike|motorcycle|motorbike|scooter)s?\b/, /vehicle theft/i],
  [/\bchain ?snatch(ing|ings|ed)?\b/, /chain/i],
  [/\b(house ?break(ing|ings|in|ins)?|house break ins?|break ins?|burglar(y|ies))\b/, /house.?break|burglar/i],
  [/\bsnatch(ing|ings|ed|es)?\b/, /^snatch/i],
  [/\b(robber(y|ies)|robbed|mugg(ing|ings|ed))\b/, /robber/i],
  [/\b(dacoit(y|ies)|gang robber(y|ies))\b/, /dacoit/i],
  [/\bextort(ion|ions|ed)?\b/, /extort/i],
  [/\briot(s|ing|ed)?\b/, /riot/i],
  [/\b(murder(s|ed)?|homicides?|killings?)\b/, /^(murder|homicide)/i],
  [/\b(thefts?|stolen|stealing|steal)\b/, /^theft/i],
];
const GROUP_WORDS: [RegExp, Group][] = [[/\b(violent|violence|against people|against persons?)\b/, "people"], [/\bproperty\b/, "property"]];
const DAYS = ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"];
const SHOWS: [RegExp, Show, Field?][] = [
  [/\b(suspects?|at large|on the run|wanted)\b/, "suspects"],
  [/\b(detection rate|(share|percentage|percent|proportion|how many|how much)( \w+){0,6} (solved|detected|cleared))\b/, "status"],
  [/\b(which|what|worst|busiest) (police )?stations?\b/, "where", "station"],
  [/\b(which|what|worst|busiest|safest) (areas?|neighbourhoods?|neighborhoods?|parts?)\b/, "where", "area"],
  [/\b(where|hot ?spots?|(which|what|worst|busiest) (streets?|roads?|lanes?))\b/, "where", "street"],
  [/\b(when|what times?|(which|what|worst|busiest) (hours?|days?|times?)|time of day)\b/, "when"],
  [/\b(trends?|trending|compare[ds]?|comparison|rising|falling|increas(e|es|ed|ing)|decreas(e|es|ed|ing)|going up|going down|changed?|more or less|per day|by day)\b/, "trend"],
  [/\b((which|what) (kinds?|types?|offences?|crimes?)( of)?|most common)\b/, "what"],
  [/\b(latest|newest|most recent|list)\b/, "list"],
  [/\b(how many|number of|count|total|incidents?|crimes?|cases?)\b/, "count"],
];

/** Whether two words differ by one letter: missing, extra, wrong, or swapped with the next. */
function nearly(a: string, b: string): boolean {
  if (Math.abs(a.length - b.length) > 1) return false;
  let i = 0;
  while (i < a.length && a[i] === b[i]) i++;
  const [x, y] = [a.slice(i), b.slice(i)];
  return x.slice(1) === y.slice(1) || x.slice(1) === y || x === y.slice(1) || (x[0] === y[1] && x[1] === y[0] && x.slice(2) === y.slice(2));
}
const SPELLING = "theft thefts robbery robberies burglary burglaries murder murders snatching snatchings extortion rioting dacoity dacoities stolen".split(" ");

const clock = (hour: string, half?: string) => { const h = +hour; return half ? (h % 12) + (half === "pm" ? 12 : 0) : h; };

export function readQuestion(question: string, { places, offences, cases }: Vocabulary): Reading {
  const part: Partial<FilterState> = {};
  const unused: string[] = [];
  const typed = question.trim().toLowerCase();
  const caseNumber = cases.find((c) => c.length > 3 && typed.split(/[\s,?]+/).includes(c.toLowerCase())) ?? null;

  let text = ` ${typed.replace(/(\d)\s*(a|p)\.?m\b\.?/g, "$1 $2m")} `;
  /** Uses up a phrase, so that what is left at the end was not understood. */
  const take = (pattern: RegExp) => { const m = text.match(pattern); if (m) text = text.replace(pattern, " "); return m; };

  // Clock times come first, while the colons are still there.
  const T = "(\\d{1,2})(?::\\d{2})? ?(am|pm)?";
  const span = text.match(new RegExp(`\\b(?:between|from) ${T} (?:and|to|until|till) ${T}`));
  if (span && (/:|am|pm/.test(span[0]))) {
    const [from, to] = [clock(span[1], span[2] ?? span[4]), clock(span[3], span[4])];
    if (from < 24 && to <= 24 && from !== to) { part.hours = [from, to % 24]; text = text.replace(span[0], " "); }
  } else {
    const edge = text.match(new RegExp(`\\b(after|before) ${T}`));
    if (edge && /:|am|pm/.test(edge[0]) && clock(edge[2], edge[3]) < 24) {
      const hour = clock(edge[2], edge[3]);
      // "After 9 pm" means that night, so it runs on until the morning.
      if (hour) part.hours = edge[1] === "before" ? [0, hour] : [hour, hour >= 17 ? 5 : 24]; else unused.push(edge[0]);
      text = text.replace(edge[0], " ");
    }
  }

  text = ` ${plain(text)} `;
  for (const [short, long] of SHORT) text = text.replace(short, long);
  const refine = /^ (and|only|just|also|now|but|same|what about|how about)\b/.test(text) || /\b(of|in) (those|these|them)\b/.test(text);

  const period = take(/\b(\d+) (day|week|month)s?\b/);
  if (period && +period[1]) part.days = +period[1] * { day: 1, week: 7, month: 30 }[period[2]]!;
  else if (take(/\b(last|past|this|previous) week\b/)) part.days = 7;
  else if (take(/\bfortnight\b/)) part.days = 14;
  else if (take(/\b(last|past|this|previous) month\b/)) part.days = 30;
  else if (take(/\b(last|past|this|previous) (year|quarter)\b|\ball time\b/)) part.days = 365;

  // The longest name wins, so "Ghatkopar West" is not read as "Ghatkopar".
  let place: Found | null = null;
  const known = [...places, ...places.filter((p) => p.kind === "Street").map((p): Found => ({ kind: "Street", name: p.name.split(", ")[0] }))]
    .map((p) => ({ place: p, key: plain(p.name) }))
    .filter(({ key }) => key.length > 3 && key !== plain(PLACE))
    .sort((a, b) => b.key.length - a.key.length);
  const said = known.filter(({ key }) => text.includes(` ${key} `));
  // The neighbourhood's own name says nothing, but its railway station is one spot in it.
  const railway = places.find((p) => p.kind === "Landmark" && plain(p.name) === plain(PLACE));
  if (railway && take(new RegExp(`\\b${plain(PLACE)} (railway |train )?station\\b`))) place = railway;
  else if (said.length) {
    const { key } = said[0];
    const same = said.filter((s) => s.key === key).map((s) => s.place);
    const force = new RegExp(` ${key} (police )?station `).test(text);
    const order: Found["kind"][] = force ? ["Police station", "Landmark", "Neighbourhood", "Street"] : ["Neighbourhood", "Street", "Landmark", "Police station"];
    place = same.sort((a, b) => order.indexOf(a.kind) - order.indexOf(b.kind))[0];
    text = text.replace(` ${key} `, " ");
  }

  // Places are out of the way by now, so a word this close to a crime is that crime, misspelt.
  text = text.replace(/[a-z]{5,}/g, (w) => (SPELLING.includes(w) || STOP.has(w) ? w : SPELLING.find((s) => nearly(w, s)) ?? w));
  const others: string[] = [];
  for (const [words, name] of OFFENCES) {
    const offence = offences.find((o) => name.test(o));
    if (!offence) continue;
    const m = take(words);
    if (!m) continue;
    if (part.offence) { unused.push(m[0].trim()); others.push(m[0].trim()); } else part.offence = offence;
  }
  for (const offence of offences) {
    if (!text.includes(` ${plain(offence)} `)) continue;
    text = text.replace(` ${plain(offence)} `, " ");
    if (part.offence) { unused.push(offence.toLowerCase()); others.push(offence.toLowerCase()); } else part.offence = offence;
  }
  for (const [words, group] of GROUP_WORDS) if (take(words)) part.groups = [...(part.groups ?? []), group];

  text = text.replace(/ +/g, " ");
  let show: Show | null = null;
  let by: Field = "street";
  for (const [words, kind, field] of SHOWS) {
    const m = text.match(words);
    if (!m) continue;
    // The first kind of answer named is the one given; a second one is left alone and reported below.
    if (show === null) { show = kind; by = field ?? by; text = text.replace(words, " "); } else if (kind === "count") text = text.replace(words, " ");
  }
  if (show === "suspects") { part.detected = "no"; take(/\b(undetected|unsolved)\b/); }
  else if (take(/\b(undetected|unsolved|not (solved|detected)|pending|open cases?)\b/)) part.detected = "no";
  else if (take(/\b(detected|solved|cleared)\b/)) part.detected = "yes";

  for (const { label, hours } of TIMES) if (take(new RegExp(`\\b(${label.toLowerCase()}(s|time)?${label === "Night" ? "|tonight|midnight" : ""})\\b`))) part.hours ??= hours;
  if (take(/\bweekends?\b/)) part.weekdays = WEEKEND;
  else if (take(/\b(weekdays?|working days?)\b/)) part.weekdays = WORKDAYS;
  const named = DAYS.flatMap((d, i) => (take(new RegExp(`\\b${d}s?\\b`)) ? [i] : []));
  if (named.length) part.weekdays = named;

  const view = take(/\bheat ?maps?\b/) ? "heatmap" as const : take(/\btables?\b/) ? "table" as const : show === "where" && by === "street" ? "streets" as const : null;

  const negated = /\b(not|except|excluding|without|other than|apart from)\b/.test(text);
  let left = text.split(" ").filter((w) => w && !STOP.has(w));
  // Part of a name will do, as long as it says more than "hospital".
  if (!place && left.some((w) => w.length > 3 && !GENERIC.has(w))) {
    const near = known.filter(({ key }) => left.every((w) => ` ${key}`.includes(` ${w}`))).sort((a, b) => a.key.length - b.key.length)[0];
    if (near) { place = near.place; left = []; }
  }
  unused.push(...left);

  const understood = Boolean(caseNumber || place || show || view || Object.keys(part).length);
  return { part, place, show, by, view, caseNumber, refine, unused: understood ? unused : [], others, negated, understood };
}
