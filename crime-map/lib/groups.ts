import type { Group } from "./types";

// First match wins, so "theft" style words are only reached once offences
// against people have been ruled out (robbery, for example, counts as people).
const RULES: [Group, RegExp][] = [
  ["people", /homicide|murder|manslaughter|assault|battery|robbery|dacoity|sex|rape|molest|kidnap|abduct|traffick|stalk|intimidat|children|hurt|domestic violence|dowry/i],
  ["property", /theft|burglary|house.?break|criminal damage|vandal|arson|deceptive|fraud|cheat|forgery|trespass|snatch|larceny|stolen|mischief|extort/i],
];

export function groupFor(offence: string): Group {
  return RULES.find(([, pattern]) => pattern.test(offence))?.[0] ?? "other";
}

/** "MOTOR VEHICLE THEFT" becomes "Motor vehicle theft". Mixed-case text is left alone. */
export function sentenceCase(text: string): string {
  const t = text.trim();
  return t && t === t.toUpperCase() ? t[0] + t.slice(1).toLowerCase() : t;
}
