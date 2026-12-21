import { formatDistance, type LngLat, type Station } from "./geo.ts";
import type { Place } from "./types.ts";

export type ReportInput = {
  offence: string;
  when: string;
  details: string;
  officer: string;
  address: string;
  caseNumber: string;
  at: LngLat;
  place: Place;
  station: Station;
  metres: number;
  simulated: boolean;
};

export type ComposedReport = { subject: string; body: string };

/** Plain-text incident report. Sample incidents are marked as such in the subject and the first line. */
export function composeReport(r: ReportInput): ComposedReport {
  const lat = r.at.lat.toFixed(6);
  const lng = r.at.lng.toFixed(6);
  const where = r.place.street || (r.place.area && `Near ${r.place.area}`);
  const lines: [string, string][] = [
    ["Offence", r.offence.trim()],
    ["When", r.when],
    ["Street", where],
    ["Ward", r.place.ward],
    ["Address", r.address],
    ["Coordinates", `${lat}, ${lng}`],
    ["Map", `https://www.openstreetmap.org/?mlat=${lat}&mlon=${lng}#map=18/${lat}/${lng}`],
    ["Case number", r.caseNumber],
    ["What happened", r.details.trim()],
    ["Reported by", r.officer.trim()],
    ["Addressed to", `${r.station.name} police station, ${formatDistance(r.metres)} away in a straight line`],
  ];
  const subject = `Incident report: ${r.offence.trim()}${where ? `, ${where}` : ""}`;
  return {
    subject: r.simulated ? `SAMPLE, NOT A REAL INCIDENT. ${subject}` : subject,
    body: [
      ...(r.simulated ? ["SAMPLE DATA. THIS IS NOT A REAL INCIDENT.", ""] : []),
      ...lines.filter(([, value]) => value).map(([label, value]) => `${label}: ${value}`),
    ].join("\n"),
  };
}

export const mailtoLink = (email: string, report: ComposedReport) =>
  `mailto:${email}?subject=${encodeURIComponent(report.subject)}&body=${encodeURIComponent(report.body.replace(/\n/g, "\r\n"))}`;
