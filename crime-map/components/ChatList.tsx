"use client";

import { Ellipsis, Pencil, Trash2 } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useSyncExternalStore } from "react";
import { getAnswering, getChats, getToday, grouped, noChats, remove, rename, subscribe, type Chat } from "@/lib/chats";
import { Popover, PopoverContent, PopoverTrigger } from "./ui/popover";
import { Spinner } from "./ui/spinner";

const NOBODY: ReadonlySet<string> = new Set();
/** Below this many, a search box only takes up room. */
const MANY = 8;

function Row({ chat, current, busy, onOpen }: { chat: Chat; current: boolean; busy: boolean; onOpen: () => void }) {
  const [menu, setMenu] = useState(false);
  const [sure, setSure] = useState(false);
  const [name, setName] = useState<string | null>(null);
  const router = useRouter();
  if (name !== null) {
    const done = () => { rename(chat.id, name); setName(null); };
    return <li><input className="side-name" aria-label="Name of this chat" autoFocus maxLength={80} value={name} onFocus={(e) => e.target.select()} onChange={(e) => setName(e.target.value)} onBlur={done}
      onKeyDown={(e) => { if (e.key === "Enter" && !e.nativeEvent.isComposing) done(); if (e.key === "Escape") { e.stopPropagation(); setName(null); } }} /></li>;
  }
  return (
    <li className="side-chat">
      <Link href={`/chat?c=${chat.id}`} className="side-item" title={chat.title} aria-current={current ? "page" : undefined} onClick={onOpen}><span className="truncate">{chat.title}</span>{busy && <Spinner className="size-3.5" />}</Link>
      <Popover open={menu} onOpenChange={(o) => { setMenu(o); setSure(false); }}>
        <PopoverTrigger className="side-more" aria-label={`Options for ${chat.title}`}><Ellipsis /></PopoverTrigger>
        <PopoverContent className="w-44" onCloseAutoFocus={(e) => e.preventDefault()}>
          <button type="button" className="choice" onClick={() => { setMenu(false); setName(chat.title); }}><Pencil /><span>Rename</span></button>
          <button type="button" className="choice text-destructive" onClick={() => { if (!sure) { setSure(true); return; } remove(chat.id); if (current) router.replace("/chat"); }}><Trash2 /><span>{sure ? "Delete for good?" : "Delete"}</span></button>
        </PopoverContent>
      </Popover>
    </li>
  );
}

/** Past chats, in the side panel of every page. */
export function ChatList({ current, onOpen }: { current: string | null; onOpen: () => void }) {
  const chats = useSyncExternalStore(subscribe, getChats, noChats);
  const answering = useSyncExternalStore(subscribe, getAnswering, () => NOBODY);
  const today = useSyncExternalStore(subscribe, getToday, () => 0);
  const [search, setSearch] = useState("");
  if (!chats.length) return null;
  const words = search.trim().toLowerCase();
  const found = words ? chats.filter((c) => c.title.toLowerCase().includes(words) || c.turns.some((t) => t.text.toLowerCase().includes(words))) : chats;
  return (
    <section>
      <h2>Chats</h2>
      {chats.length >= MANY && <input type="search" className="side-name mb-2" placeholder="Search chats" aria-label="Search chats" value={search} onChange={(e) => setSearch(e.target.value)} />}
      {grouped(found, today).map((g) => (
        <div key={g.label} className="side-group">
          <h3>{g.label}</h3>
          <ul>{g.chats.map((c) => <Row key={c.id} chat={c} current={c.id === current} busy={answering.has(c.id)} onOpen={onOpen} />)}</ul>
        </div>
      ))}
      {!found.length && <p className="muted px-2.5">No chat has those words.</p>}
    </section>
  );
}
