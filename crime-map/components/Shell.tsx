"use client";

import { Cctv, Map as MapIcon, PanelLeft, SquarePen } from "lucide-react";
import Link from "next/link";
import { useEffect, useRef, useSyncExternalStore, type ReactNode } from "react";
import { PLACE } from "@/lib/config";
import { cn } from "@/lib/utils";
import { ApiKeyButton } from "./ApiKey";
import { ChatList } from "./ChatList";
import { Button } from "./ui/button";
import { Tooltip, TooltipContent, TooltipTrigger } from "./ui/tooltip";

/* Whether the panel is folded to a strip, kept for next time, and whether it is open over the page on a small screen. */
const KEY = "side-panel";
const listeners = new Set<() => void>();
let drawer = false;
const tell = () => listeners.forEach((f) => f());
const subscribe = (f: () => void) => { listeners.add(f); return () => { listeners.delete(f); }; };
const folded = () => { try { return localStorage.getItem(KEY) === "folded"; } catch { return false; } };
const setDrawer = (open: boolean) => { drawer = open; tell(); };
function toggle() {
  if (window.matchMedia("(max-width: 1180px)").matches) { setDrawer(!drawer); return; }
  try { localStorage.setItem(KEY, folded() ? "open" : "folded"); } catch { /* Private windows may refuse. The panel then stays as it is. */ }
  tell();
}
/** Closes the panel where it covers the page, once something in it was chosen. */
export const closeDrawer = () => { if (drawer) setDrawer(false); };

/** Opens the panel on a small screen, where it is out of sight. */
export function MenuButton() {
  const isOpen = useSyncExternalStore(subscribe, () => drawer, () => false);
  return <Button variant="ghost" size="icon" className="menu-button hidden max-[1180px]:inline-flex" aria-label="Open the side panel" aria-expanded={isOpen} onClick={toggle}><PanelLeft /></Button>;
}

const PAGES = [
  { id: "map", href: "/", label: "Crime map", icon: MapIcon },
  { id: "demo", href: "/demo", label: "Camera demo", icon: Cctv },
] as const;

type Props = {
  page: (typeof PAGES)[number]["id"] | "chat";
  /** The chat that is open. */
  chat?: string;
  /** Starts this page again, when its own link is pressed. */
  onAgain?: () => void;
  /** Lists for this page, under the pages. */
  lists?: ReactNode;
  children: ReactNode;
};

/** The panel on the left, the same on every page, and the page beside it. */
export function Shell({ page, chat, onAgain, lists, children }: Props) {
  const isFolded = useSyncExternalStore(subscribe, folded, () => false);
  const isOpen = useSyncExternalStore(subscribe, () => drawer, () => false);
  const shell = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!isOpen) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setDrawer(false); };
    document.addEventListener("keydown", onKey);
    // The page under the open panel is out of reach until the panel closes.
    const under = [...shell.current!.querySelectorAll<HTMLElement>(":scope > :not(.side, .scrim)")];
    for (const el of under) el.inert = true;
    // The panel itself, because its buttons fade in and cannot take the focus yet.
    shell.current!.querySelector<HTMLElement>(".side")?.focus();
    return () => {
      document.removeEventListener("keydown", onKey);
      for (const el of under) { el.inert = false; el.querySelector<HTMLElement>(".menu-button")?.focus(); }
    };
  }, [isOpen]);

  const row = (label: string, body: ReactNode) => (
    <Tooltip key={label}>
      <TooltipTrigger asChild>{body}</TooltipTrigger>
      {isFolded && <TooltipContent side="right" sideOffset={6}>{label}</TooltipContent>}
    </Tooltip>
  );
  return (
    <div ref={shell} className={cn("shell", isFolded && "folded", isOpen && "drawer-open")}>
      <aside className="side" aria-label="Side panel" tabIndex={-1}>
        <div className="side-top">
          <strong>{PLACE}</strong>
          <Button variant="ghost" size="icon" aria-label={isFolded && !isOpen ? "Unfold the side panel" : "Close the side panel"} onClick={toggle}><PanelLeft /></Button>
        </div>
        <nav aria-label="Pages">
          {row("New chat", <Link href="/chat" className="side-row" aria-label="New chat" aria-current={page === "chat" && !chat ? "page" : undefined} onClick={closeDrawer}><SquarePen /><span>New chat</span></Link>)}
          {PAGES.map(({ id, href, label, icon: Icon }) => row(label,
            <Link href={href} className="side-row" aria-label={label} aria-current={id === page ? "page" : undefined} onClick={() => { closeDrawer(); if (id === page) onAgain?.(); }}><Icon /><span>{label}</span></Link>))}
        </nav>
        <div className="side-lists">{lists}<ChatList current={chat ?? null} onOpen={closeDrawer} /></div>
        <div>{row("API key", <ApiKeyButton />)}</div>
      </aside>
      <button type="button" className="scrim" aria-label="Close the side panel" tabIndex={isOpen ? 0 : -1} onClick={closeDrawer} />
      {children}
    </div>
  );
}
