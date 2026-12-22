import type { Metadata } from "next";
import { CameraDemo } from "@/components/CameraDemo";

export const metadata: Metadata = { title: "Camera demo", description: "Real camera film, followed by the tracking models." };

export default function Page() {
  return <CameraDemo />;
}
