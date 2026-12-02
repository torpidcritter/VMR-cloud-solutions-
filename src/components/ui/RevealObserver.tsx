"use client";

import { usePathname } from "next/navigation";
import { useEffect } from "react";

/**
 * Adds a gentle fade-and-rise to elements marked with `data-reveal`.
 * Content is fully visible without JavaScript: elements are only hidden
 * after this script has run, and anything already on screen is shown
 * immediately so there is no flash on first paint.
 */
/**
 * Gives every page the same entrance motion without hand-tagging each block:
 * cards, section headings, figures and list items in content grids are marked
 * `data-reveal` (unless they already sit inside a revealed block), with a short
 * stagger between siblings.
 */
const AUTO_SELECTORS = [
  "main .card",
  "main section h2",
  "main section .lead",
  "main section .body-copy",
  "main section figure",
  "main section img",
  "main .reveal-children > *",
  "footer .container-x > div:first-child > *",
].join(",");

function autoTag() {
  document.querySelectorAll<HTMLElement>(AUTO_SELECTORS).forEach((el) => {
    if (el.hasAttribute("data-reveal") || el.parentElement?.closest("[data-reveal]")) return;
    if (el.closest("header, [data-no-reveal], .page-hero, .sr-only")) return;
    const siblings = el.parentElement ? Array.from(el.parentElement.children) : [];
    const i = Math.max(0, siblings.indexOf(el));
    el.setAttribute("data-reveal", "");
    if (!el.style.getPropertyValue("--reveal-delay")) el.style.setProperty("--reveal-delay", `${Math.min(i, 5) * 70}ms`);
  });
}

export function RevealObserver() {
  const pathname = usePathname();

  useEffect(() => {
    const root = document.documentElement;
    autoTag();
    const els = Array.from(document.querySelectorAll<HTMLElement>("[data-reveal]:not(.is-visible)"));
    if (!("IntersectionObserver" in window) || window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      els.forEach((el) => el.classList.add("is-visible"));
      return;
    }

    const vh = window.innerHeight;
    els.forEach((el) => {
      if (el.getBoundingClientRect().top < vh * 0.92) el.classList.add("is-visible");
    });
    root.classList.add("reveal-ready");

    const io = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (entry.isIntersecting) {
            entry.target.classList.add("is-visible");
            io.unobserve(entry.target);
          }
        });
      },
      { rootMargin: "0px 0px -8% 0px", threshold: 0.08 },
    );
    els.forEach((el) => {
      if (!el.classList.contains("is-visible")) io.observe(el);
    });
    return () => io.disconnect();
  }, [pathname]);

  return null;
}
