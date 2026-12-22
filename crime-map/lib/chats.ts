import { keyHeaders } from "./api-key.ts";
import type { Message } from "./chat.ts";

/* Past chats, kept in this browser. They live outside the pages, so an answer goes on arriving while another page is open. */

export type Turn = Message & { error?: string };
export type Chat = { id: string; title: string; updated: number; turns: Turn[] };

const KEY = "chats";
const NONE: Chat[] = [];
let chats: Chat[] | null = null;
let answering: ReadonlySet<string> = new Set();
const stops = new Map<string, AbortController>();
const listeners = new Set<() => void>();
const tell = () => listeners.forEach((f) => f());

/** What was saved, without anything that is not a chat. */
export function parseChats(saved: string | null): Chat[] {
  try {
    const list = JSON.parse(saved ?? "[]");
    return Array.isArray(list) ? list.filter((c) => c && typeof c.id === "string" && typeof c.title === "string" && typeof c.updated === "number" && Array.isArray(c.turns) && c.turns.every((t: Turn) => t && typeof t.text === "string" && (t.role === "user" || t.role === "assistant"))) : [];
  } catch { return []; }
}
const read = () => { try { return parseChats(localStorage.getItem(KEY)); } catch { return []; } };
const save = () => { try { localStorage.setItem(KEY, JSON.stringify(chats)); } catch { /* Full or private. The chats then last until the page is closed. */ } };

export function subscribe(f: () => void) {
  // Another tab changed them. An answer still arriving here is newer than what that tab saved.
  const onStorage = (e: StorageEvent) => { if (e.key === KEY) { const mine = (chats ?? []).filter((c) => answering.has(c.id)); chats = [...mine, ...read().filter((c) => !answering.has(c.id))]; tell(); } };
  listeners.add(f);
  if (listeners.size === 1) window.addEventListener("storage", onStorage);
  return () => { listeners.delete(f); window.removeEventListener("storage", onStorage); if (listeners.size) window.addEventListener("storage", onStorage); };
}
export const getChats = () => (chats ??= read());
export const noChats = () => NONE;
/** The start of today. */
export const getToday = () => new Date().setHours(0, 0, 0, 0);
export const getAnswering = () => answering;

function change(id: string, edit: (c: Chat) => Chat) { chats = getChats().map((c) => (c.id === id ? edit(c) : c)); tell(); }
function setAnswering(id: string, on: boolean) { const next = new Set(answering); if (on) next.add(id); else next.delete(id); answering = next; }

export const titleOf = (text: string) => { const line = text.replace(/\s+/g, " ").trim(); return line.length > 48 ? `${line.slice(0, 47).trimEnd()}…` : line; };
export function rename(id: string, title: string) { if (title.trim()) { change(id, (c) => ({ ...c, title: titleOf(title) })); save(); } }
export function remove(id: string) { stop(id); chats = getChats().filter((c) => c.id !== id); save(); tell(); }
export const stop = (id: string) => stops.get(id)?.abort();

/** Adds a question, to a new chat when there is no id, and starts the answer. Gives the chat's id. */
export function send(id: string | null, text: string, open?: string): string {
  const turn: Turn = { role: "user", text: text.trim(), ...(open && { open }) };
  const known = id && getChats().some((c) => c.id === id) ? id : null;
  const chat = known ?? crypto.randomUUID();
  if (known) change(chat, (c) => ({ ...c, updated: Date.now(), turns: [...c.turns, turn] }));
  else { chats = [{ id: chat, title: titleOf(text), updated: Date.now(), turns: [turn] }, ...getChats()]; }
  void reply(chat);
  return chat;
}

/** Answers the last question again. */
export function retry(id: string) {
  change(id, (c) => ({ ...c, turns: c.turns.slice(0, c.turns.findLastIndex((t) => t.role === "user") + 1) }));
  void reply(id);
}

async function reply(id: string) {
  const asked = getChats().find((c) => c.id === id)?.turns;
  if (!asked || answering.has(id)) return;
  const control = new AbortController();
  stops.set(id, control);
  setAnswering(id, true);
  save();
  tell();
  let text = "";
  let error: string | undefined;
  const show = () => change(id, (c) => ({ ...c, turns: [...asked, { role: "assistant", text, ...(error ? { error } : {}) }] }));
  try {
    const messages = asked.filter((t) => t.text).map(({ role, text, open }) => ({ role, text, open }));
    const r = await fetch("/api/chat", { method: "POST", headers: { "Content-Type": "application/json", ...keyHeaders() }, body: JSON.stringify({ messages }), signal: control.signal });
    if (!r.ok || !r.body) throw new Error((await r.json().catch(() => null))?.error ?? "The dashboard did not respond.");
    let rest = "";
    const reader = r.body.pipeThrough(new TextDecoderStream()).getReader();
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      const lines = (rest + value).split("\n");
      rest = lines.pop()!;
      for (const line of lines) { const part = JSON.parse(line); if (part.error) error = part.error; else text += part.text; }
      show();
    }
    if (!text && !error) error = "No answer came back.";
  } catch (e) {
    error = control.signal.aborted ? "Stopped." : e instanceof TypeError ? "The dashboard did not respond." : e instanceof Error ? e.message : "Something went wrong.";
  }
  stops.delete(id);
  setAnswering(id, false);
  if (getChats().some((c) => c.id === id)) { if (error) show(); save(); }
  tell();
}

/** Latest first, under the headings of the side panel. */
export function grouped(list: Chat[], now: number): { label: string; chats: Chat[] }[] {
  const midnight = new Date(now).setHours(0, 0, 0, 0);
  const DAY = 86_400_000;
  const edges: [string, number][] = [["Today", midnight], ["Yesterday", midnight - DAY], ["Previous 7 days", midnight - 7 * DAY], ["Previous 30 days", midnight - 30 * DAY], ["Older", -Infinity]];
  const sorted = [...list].sort((a, b) => b.updated - a.updated);
  return edges.map(([label, from], k) => ({ label, chats: sorted.filter((c) => c.updated >= from && (k === 0 || c.updated < edges[k - 1][1])) })).filter((g) => g.chats.length);
}
