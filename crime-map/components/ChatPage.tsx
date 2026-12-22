"use client";

import { ArrowUp, Check, Copy, RotateCcw, Square } from "lucide-react";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { LONGEST } from "@/lib/chat";
import { getAnswering, getChats, noChats, retry, send, stop, subscribe } from "@/lib/chats";
import { ChatText } from "./ChatText";
import { MenuButton, Shell } from "./Shell";
import { Button } from "./ui/button";

const NOBODY: ReadonlySet<string> = new Set();
const IDEAS = ["What changed in the last 7 days?", "Where do most thefts happen, and when?", "What happened in the latest robbery, step by step?", "Summarise Ghatkopar for a shift briefing"];

function CopyButton({ text }: { text: string }) {
  const [copied, setCopied] = useState(false);
  useEffect(() => { if (!copied) return; const t = setTimeout(() => setCopied(false), 1500); return () => clearTimeout(t); }, [copied]);
  return <Button variant="ghost" size="icon-sm" aria-label={copied ? "Copied" : "Copy this answer"} onClick={() => navigator.clipboard.writeText(text).then(() => setCopied(true), () => {})}>{copied ? <Check /> : <Copy />}</Button>;
}

export function ChatPage() {
  const id = useSearchParams().get("c");
  const router = useRouter();
  const chats = useSyncExternalStore(subscribe, getChats, noChats);
  const answering = useSyncExternalStore(subscribe, getAnswering, () => NOBODY);
  const chat = chats.find((c) => c.id === id);
  const busy = Boolean(chat && answering.has(chat.id));
  const turns = chat?.turns ?? [];
  const last = turns.at(-1);
  const [text, setText] = useState("");
  const box = useRef<HTMLTextAreaElement>(null);
  const pane = useRef<HTMLElement>(null);
  /** Follows the answer down, until the reader scrolls up. */
  const follow = useRef(true);

  useEffect(() => { follow.current = true; if (window.matchMedia("(hover: hover)").matches) box.current?.focus(); }, [id]);
  useEffect(() => { if (follow.current) pane.current?.scrollTo({ top: pane.current.scrollHeight }); }, [id, turns.length, last?.text, last?.error]);

  const ask = (question: string) => {
    if (!question.trim() || busy) return;
    follow.current = true;
    setText("");
    const to = send(chat?.id ?? null, question);
    if (to !== id) router.push(`/chat?c=${to}`);
  };

  const form = (
    <form className="ask-box" onSubmit={(e) => { e.preventDefault(); ask(text); }}>
      <textarea ref={box} rows={1} value={text} maxLength={LONGEST} className="pl-3!" placeholder="Ask anything" aria-label="Message" onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); ask(text); } }} />
      {busy
        ? <Button type="button" size="icon-lg" className="rounded-full" aria-label="Stop" onClick={() => stop(chat!.id)}><Square className="size-3! fill-current" /></Button>
        : <Button type="submit" size="icon-lg" className="rounded-full" aria-label="Send" disabled={!text.trim()}><ArrowUp /></Button>}
    </form>
  );

  return (
    <Shell page="chat" chat={chat?.id}>
      <main ref={pane} className="page chat" onScroll={(e) => { const p = e.currentTarget; follow.current = p.scrollHeight - p.scrollTop - p.clientHeight < 80; }}>
        <header className="chat-top"><MenuButton /><h1 className={chat ? "truncate" : "sr-only"}>{chat?.title ?? "New chat"}</h1></header>
        {turns.length === 0 ? (
          <div className="chat-start">
            <h2>What do you want to know?</h2>
            <ul>{IDEAS.map((idea) => <li key={idea}><button type="button" onClick={() => ask(idea)}>{idea}</button></li>)}</ul>
          </div>
        ) : (
          <div className="chat-turns" role="log" aria-label="Conversation" aria-busy={busy}>
            {turns.map((t, i) => t.role === "user" ? <div key={i} className="chat-me">{t.text}</div> : (
              <div key={i} className="chat-reply">
                <ChatText text={t.text} />
                {t.error && <p className="chat-error" role="alert">{t.error}</p>}
                {!(busy && i === turns.length - 1) && (
                  <div className="chat-tools">
                    {t.text && <CopyButton text={t.text} />}
                    {i === turns.length - 1 && <Button variant="ghost" size="icon-sm" aria-label="Answer again" onClick={() => retry(chat!.id)}><RotateCcw /></Button>}
                  </div>
                )}
              </div>
            ))}
            {last?.role === "user" && (busy
              ? <p className="chat-wait" role="status">Reading the records</p>
              : <div className="chat-reply"><p className="chat-error">The answer did not arrive. <button type="button" className="text-button" onClick={() => retry(chat!.id)}>Try again</button></p></div>)}
          </div>
        )}
        <div className="dock">
          {form}
          <p className="dock-note"><span>Built by Team Rocket</span><span>Claude can make mistakes</span></p>
        </div>
      </main>
    </Shell>
  );
}
