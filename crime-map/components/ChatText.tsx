import Link from "next/link";
import { Fragment, type ReactNode } from "react";
import { CAMERA, CASE } from "@/lib/timeline";

type Open = ((name: string) => void) | undefined;
const NAMES = new RegExp(`(${CASE.source}|${CAMERA.source})`);

/** Case numbers and camera ids open on the map. */
const named = (text: string, open: Open): ReactNode[] => text.split(NAMES).map((s, i) => {
  if (i % 2 === 0) return s;
  if (open) return <button key={i} type="button" className="name-link" onClick={() => open(s)}>{s}</button>;
  return <Link key={i} className="name-link" href={`/?${/^(CAM|OSM)-/.test(s) ? "camera" : "case"}=${s}`}>{s}</Link>;
});
/** **bold** and `code`. Everything else stays text, so an answer cannot bring in links or markup of its own. */
const inline = (text: string, open: Open): ReactNode[] => text.split(/(\*\*[^*]+\*\*|`[^`]+`)/).flatMap((s, i) =>
  i % 2 === 0 ? named(s, open).map((part, k) => <Fragment key={`${i}.${k}`}>{part}</Fragment>) : s.startsWith("**") ? <strong key={i}>{named(s.slice(2, -2), open)}</strong> : <code key={i}>{named(s.slice(1, -1), open)}</code>);

const BULLET = /^\s*[-*•]\s+/;
const NUMBER = /^\s*\d+[.)]\s+/;

/** The little formatting the chat's answers use: paragraphs, lists and bold. */
export function ChatText({ text, onOpen }: { text: string; onOpen?: (name: string) => void }) {
  const blocks: { kind: "p" | "ul" | "ol"; lines: string[]; start?: number }[] = [];
  let open = false;
  for (const line of text.split("\n")) {
    if (!line.trim()) { open = false; continue; }
    const kind = BULLET.test(line) ? "ul" : NUMBER.test(line) ? "ol" : "p";
    const last = blocks.at(-1);
    const words = line.replace(kind === "ul" ? BULLET : kind === "ol" ? NUMBER : /^\s*#+\s+/, "");
    // A blank line between two items does not end their list.
    if (last?.kind === kind && (open || kind !== "p")) last.lines.push(words);
    else blocks.push({ kind, lines: [words], start: kind === "ol" ? parseInt(line) : undefined });
    open = true;
  }
  return blocks.map(({ kind, lines, start }, i) => {
    if (kind === "p") return <p key={i}>{inline(lines.join("\n"), onOpen)}</p>;
    const items = lines.map((l, k) => <li key={k}>{inline(l, onOpen)}</li>);
    return kind === "ul" ? <ul key={i}>{items}</ul> : <ol key={i} start={start}>{items}</ol>;
  });
}
