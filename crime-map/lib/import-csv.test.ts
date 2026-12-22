import assert from "node:assert/strict";
import { test } from "node:test";
import { datasetFromCsv, parseCsv } from "./import-csv.ts";

const read = (text: string) => datasetFromCsv(text, "test.csv");

test("quotes, commas and line breaks inside cells", () => {
  assert.deepEqual(parseCsv('\uFEFFa,b\r\n"x, ""y""","1\n2"\r\n\r\n'), [["a", "b"], ['x, "y"', "1\n2"]]);
});

test("day-first dates are recognised from a day above 12", () => {
  const { dataset, notes } = read("Date,Crime Type,Lat,Lng\n03/04/2026,THEFT,19.07,72.87\n25/04/2026 9:05 PM,MURDER,19.08,72.88");
  assert.deepEqual(dataset.incidents.map((i) => [i.date, i.time, i.offence, i.group]), [
    ["2026-04-25", "21:05", "Murder", "people"],
    ["2026-04-03", null, "Theft", "property"],
  ]);
  assert.equal(dataset.through, "2026-04-25");
  assert.equal(dataset.days, 23);
  assert.deepEqual(notes, []);
});

test("month-first dates are recognised, and 12 AM is midnight", () => {
  const { dataset } = read("Date,Primary Type,Latitude,Longitude\n04/25/2026 12:30:00 AM,BATTERY,41.8,-87.6");
  assert.deepEqual([dataset.incidents[0].date, dataset.incidents[0].time], ["2026-04-25", "00:30"]);
});

test("ambiguous dates are flagged to the user", () => {
  assert.match(read("date,type,lat,lng\n03/04/2026,Theft,1,1").notes.join(), /day\/month\/year/);
});

test("bad dates are skipped and counted; bad coordinates are kept as unmapped", () => {
  const { dataset, notes } = read("date,type,lat,lng\n2026-02-31,Theft,1,1\n2026-02-20T14:00,Theft,,\n2026-02-20,Theft,0,0\n2026-02-20,Theft,95,10");
  assert.equal(dataset.incidents.length, 3);
  assert.ok(dataset.incidents.every((i) => i.lat === null && i.lng === null));
  assert.match(notes.join(), /1 rows? skipped/);
});

test("missing columns are named", () => {
  assert.throws(() => read("date,type\n2026-01-01,Theft"), /latitude, longitude/);
});
