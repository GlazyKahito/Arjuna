"use client";

import { KeyRound } from "lucide-react";
import { useState, useSyncExternalStore, type ComponentProps, type FormEvent } from "react";
import { getKey, looksLikeKey, maskKey, setKey, subscribeKey } from "@/lib/api-key";
import { Button } from "./ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "./ui/dialog";
import { Input } from "./ui/input";

/** A row of the side panel that opens a box for the visitor's own Anthropic API key. */
export function ApiKeyButton({ onClick, ...props }: ComponentProps<"button">) {
  const [open, setOpen] = useState(false);
  const [typed, setTyped] = useState("");
  const [problem, setProblem] = useState("");
  const key = useSyncExternalStore(subscribeKey, getKey, () => "");

  const save = (e: FormEvent) => {
    e.preventDefault();
    const value = typed.trim();
    if (!looksLikeKey(value)) { setProblem("That does not look like an Anthropic API key. Keys start with sk-ant-."); return; }
    setKey(value);
    setTyped("");
    setProblem("");
    setOpen(false);
  };
  const remove = () => { setKey(""); setTyped(""); setProblem(""); };

  return (
    <>
      <button type="button" {...props} className="side-row" aria-label={key ? "API key added" : "Add API key"}
        onClick={(e) => { onClick?.(e); setOpen(true); }}>
        <KeyRound /><span>{key ? "API key added" : "Add API key"}</span>
      </button>
      <Dialog open={open} onOpenChange={(next) => { setOpen(next); if (!next) { setTyped(""); setProblem(""); } }}>
        <DialogContent className="max-w-md">
          <form onSubmit={save} className="grid gap-4">
            <DialogHeader>
              <DialogTitle>Your Anthropic API key</DialogTitle>
              <DialogDescription>
                Chat and the Camera demo use Claude. With your own key they run on your Anthropic account, from any
                computer, instead of the claude program on the computer that hosts this site.
              </DialogDescription>
            </DialogHeader>
            {key && <p className="text-sm">In use: <code>{maskKey(key)}</code></p>}
            <Input type="password" autoComplete="off" spellCheck={false} placeholder="sk-ant-..." aria-label="Anthropic API key"
              value={typed} onChange={(e) => { setTyped(e.target.value); setProblem(""); }} aria-invalid={problem ? true : undefined} />
            {problem && <p className="text-sm text-destructive" role="alert">{problem}</p>}
            <p className="text-muted-foreground text-xs">
              The key is kept only in this browser. It is sent to this site with each question, used for that one
              request, and never saved there. Questions cost tokens on your account. Create a key in the Claude Console.
            </p>
            <DialogFooter>
              {key && <Button type="button" variant="outline" onClick={remove}>Remove key</Button>}
              <Button type="submit" disabled={!typed.trim()}>Save key</Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </>
  );
}
