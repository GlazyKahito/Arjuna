import assert from "node:assert/strict";
import { test } from "node:test";
import { composeReport, mailtoLink, type ReportInput } from "./report.ts";

const input: ReportInput = {
  offence: "Theft", when: "2026-12-20 21:15", details: "Bag & phone taken\nTwo people", officer: "", address: "", caseNumber: "FIR 1",
  at: { lng: 72.8311, lat: 18.9225 },
  place: { street: "Colaba Causeway, Colaba", stretch: 1, area: "Colaba", ward: "A" },
  station: { name: "Colaba", lng: 72.831, lat: 18.9225, phone: "1", mobile: "", email: "station@example.org", unverified: false },
  metres: 30, simulated: false,
};

test("a report names the street, position and station, and leaves out empty fields", () => {
  const { subject, body } = composeReport(input);
  assert.equal(subject, "Incident report: Theft, Colaba Causeway, Colaba");
  assert.match(body, /Coordinates: 18\.922500, 72\.831100/);
  assert.match(body, /Addressed to: Colaba police station, 30 m away/);
  assert.doesNotMatch(body, /Reported by|Address:|SAMPLE/);
});

test("a sample report says so in the subject and the first line", () => {
  const { subject, body } = composeReport({ ...input, simulated: true });
  assert.match(subject, /^SAMPLE, NOT A REAL INCIDENT/);
  assert.match(body, /^SAMPLE DATA\. THIS IS NOT A REAL INCIDENT\./);
});

test("the email link keeps ampersands and line breaks intact", () => {
  const report = composeReport(input);
  const url = new URL(mailtoLink("station@example.org", report));
  assert.equal(url.pathname, "station@example.org");
  assert.equal(url.searchParams.get("subject"), report.subject);
  assert.equal(url.searchParams.get("body"), report.body.replace(/\n/g, "\r\n"));
});
