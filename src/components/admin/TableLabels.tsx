"use client";

import { useEffect } from "react";

/**
 * On phones the admin tables turn into one card per row (globals.css,
 * ".a-table" under 640px), and each cell shows its column name above the
 * value. This copies the column names from each table's header into the
 * cells' data-label, for every table on the page and any that appear later,
 * and marks cells with long values to span the card's width.
 */
function label(root: ParentNode) {
  for (const table of root.querySelectorAll<HTMLTableElement>("table.a-table")) {
    const heads = [...table.querySelectorAll("thead th")].map((th) => th.textContent?.trim() ?? "");
    if (!heads.length) continue;
    for (const row of table.querySelectorAll("tbody tr")) {
      let col = 0;
      for (const cell of row.children) {
        const name = heads[col] ?? "";
        if (cell.getAttribute("data-label") !== name) cell.setAttribute("data-label", name);
        // Long values (a name with email and phone, a description) take the card's full width.
        cell.classList.toggle("a-wide", (cell.textContent?.trim().length ?? 0) > 30);
        col += Number((cell as HTMLTableCellElement).colSpan) || 1;
      }
    }
  }
}

export function TableLabels() {
  useEffect(() => {
    label(document);
    let queued = false;
    const observer = new MutationObserver(() => {
      if (queued) return;
      queued = true;
      requestAnimationFrame(() => {
        queued = false;
        label(document);
      });
    });
    observer.observe(document.body, { childList: true, subtree: true });
    return () => observer.disconnect();
  }, []);
  return null;
}
