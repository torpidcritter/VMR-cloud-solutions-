"use client";

import { SlidersHorizontal } from "lucide-react";
import { useId, useState, type ReactNode } from "react";

/**
 * The extra filters of a filter form. On phones they fold behind a
 * "Filters" button (showing how many are in use), so the results aren't
 * pushed a screen or more below the search box. From the "sm" breakpoint up
 * they lay out in the form's grid as before.
 */
export function MoreFilters({ active, children }: { active: number; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const id = useId();
  return (
    <>
      <button type="button" className="a-btn justify-between sm:hidden" aria-expanded={open} aria-controls={id} onClick={() => setOpen((o) => !o)}>
        <span className="inline-flex items-center gap-2">
          <SlidersHorizontal aria-hidden className="size-4" />
          {open ? "Fewer filters" : "More filters"}
        </span>
        {active > 0 && <span className="rounded-full bg-brand-50 px-2 py-0.5 text-xs font-semibold text-brand-700">{active} on</span>}
      </button>
      <div id={id} className={open ? "contents" : "hidden sm:contents"}>
        {children}
      </div>
    </>
  );
}
