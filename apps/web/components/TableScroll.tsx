"use client";
import { useEffect, useRef, useState, type ReactNode } from "react";

/** Lets a wide table scroll sideways inside itself, so the page never does. */
export function TableScroll({ label, children }: { label: string; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const [scrolls, setScrolls] = useState(false);
  const [more, setMore] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const check = () => {
      const hidden = el.scrollWidth - el.clientWidth;
      setScrolls(hidden > 1);
      setMore(hidden - el.scrollLeft > 1);
    };
    check();
    const ro = new ResizeObserver(check);
    ro.observe(el);
    el.addEventListener("scroll", check, { passive: true });
    return () => { ro.disconnect(); el.removeEventListener("scroll", check); };
  }, []);
  return (
    <div
      ref={ref}
      className="table-scroll"
      data-more={more || undefined}
      role={scrolls ? "region" : undefined}
      aria-label={scrolls ? label : undefined}
      tabIndex={scrolls ? 0 : undefined}
    >
      {children}
    </div>
  );
}
