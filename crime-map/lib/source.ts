import "server-only";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { sampleDataset } from "./sample";
import type { Dataset } from "./types";

/*
 * The data source. To use your department's records, rewrite `loadDataset` so it
 * returns a Dataset built from your own system, with `simulated: false`.
 * Each record needs a date, an offence, a latitude and a longitude. The app works
 * out the street, neighbourhood, ward and nearest stations itself.
 */

const geo = async (name: string) =>
  JSON.parse(await readFile(path.join(process.cwd(), "public", "geo", name), "utf8"));

let sample: Promise<Dataset> | undefined;

export function loadDataset(): Promise<Dataset> {
  sample ??= Promise.all([geo("streets.json"), geo("stations.json")]).then(([streets, stations]) =>
    sampleDataset(streets, stations),
  );
  return sample;
}
