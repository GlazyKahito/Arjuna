"use client";

import { ArrowUpRight, Square, X } from "lucide-react";
import Link from "next/link";
import { useEffect, useRef, useSyncExternalStore } from "react";
import { getAnswering, getChats, noChats, retry, stop, subscribe } from "@/lib/chats";
import { ChatText } from "./ChatText";
import { Button } from "./ui/button";

const NOBODY: ReadonlySet<string> = new Set();
type Props = { id: string; onOpen: (name: string) => void; onClose: () => void };

/** Claude's answer to a question from the box on the map. The whole chat is kept with the others. */
export function AnswerPanel({ id, onOpen, onClose }: Props) {
  const chat = useSyncExternalStore(subscribe, getChats, noChats).find((c) => c.id === id);
  const busy = useSyncExternalStore(subscribe, getAnswering, () => NOBODY).has(id);
  const pane = useRef<HTMLDivElement>(null);
  const turns = chat?.turns ?? [];
  const asked = turns.findLastIndex((t) => t.role === "user");
  const reply = turns[asked + 1];
  useEffect(() => { pane.current?.scrollTo({ top: 0 }); }, [asked]);
  if (!chat) return null;
  return (
    <section className="answer" aria-label="Answer" onKeyDown={(e) => { if (e.key === "Escape") onClose(); }}>
      <header>
        <strong>{turns[asked].text}</strong>
        {busy && <Button variant="ghost" size="icon-sm" className="rounded-full" aria-label="Stop" onClick={() => stop(id)}><Square className="size-3! fill-current" /></Button>}
        <Button asChild variant="ghost" size="sm" className="rounded-full"><Link href={`/chat?c=${id}`}>Open chat <ArrowUpRight /></Link></Button>
        <Button variant="ghost" size="icon-sm" className="rounded-full" aria-label="Close the answer" onClick={onClose}><X /></Button>
      </header>
      <div ref={pane} className="chat-reply" aria-live="polite" aria-busy={busy}>
        {reply && <ChatText text={reply.text} onOpen={onOpen} />}
        {!reply && busy && <p className="chat-wait" role="status">Reading the records</p>}
        {!busy && (!reply || reply.error) && <p className="chat-error">{reply?.error ?? "The answer did not arrive."} <button type="button" className="text-button" onClick={() => retry(id)}>Try again</button></p>}
      </div>
    </section>
  );
}
