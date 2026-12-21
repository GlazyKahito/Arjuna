import type { Metadata } from "next";
import { Predictor } from "@/components/Predictor";

export const metadata: Metadata = { title: "Next camera", description: "Where somebody may show up again after leaving the cameras' view." };

export default function Page() {
  return <Predictor />;
}
