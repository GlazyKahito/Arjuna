"use client";

import { cn } from "@/lib/utils";
import { ToggleGroup, ToggleGroupItem } from "./ui/toggle-group";

type Props = { label: string; value: string; options: { value: string; label: string }[]; onChange: (value: string) => void; className?: string };

/** One choice from a short row. Pressing the current choice again keeps it. */
export function Segmented({ label, value, options, onChange, className }: Props) {
  return (
    <ToggleGroup type="single" size="sm" spacing={0} value={value} onValueChange={(v) => { if (v) onChange(v); }} aria-label={label} className={cn("rounded-full! bg-muted p-1", className)}>
      {options.map((o) => (
        <ToggleGroupItem key={o.value} value={o.value} className="h-8 flex-1 rounded-full! px-3 font-normal text-muted-foreground data-[state=on]:bg-foreground data-[state=on]:font-medium data-[state=on]:text-background">
          {o.label}
        </ToggleGroupItem>
      ))}
    </ToggleGroup>
  );
}
