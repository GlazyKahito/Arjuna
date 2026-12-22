import type { Metadata } from "next";
import { Suspense } from "react";
import { ChatPage } from "@/components/ChatPage";

export const metadata: Metadata = { title: "Chat", description: "Ask about the incident records." };

export default function Page() {
  return <Suspense><ChatPage /></Suspense>;
}
