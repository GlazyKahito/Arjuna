import { connection } from "next/server";
import { loadDataset } from "@/lib/source";

export async function GET() {
  await connection(); // Always read at request time, never frozen into the build.
  try {
    return Response.json(await loadDataset());
  } catch (error) {
    console.error("Could not load incidents:", error);
    return Response.json({ error: "The incident source did not respond." }, { status: 502 });
  }
}
