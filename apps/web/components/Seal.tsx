"use client";
import { useEffect, useRef } from "react";
import { drawSeal, paramsFromHash, type SealHour, type SealInk } from "@/lib/seal";

export const INK: SealInk = { line: "#142B27", plate: "#2F4E7A", stamp: "#B4245E", muted: "#7F8F88" };

export function Seal({
  hours,
  hash,
  size,
  animate = false,
  reveal = true,
  label,
  className,
}: {
  hours: SealHour[];
  hash: string;
  size: number;
  animate?: boolean;
  reveal?: boolean;
  label: string;
  className?: string;
}) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    canvas.width = size * dpr;
    canvas.height = size * dpr;
    const params = paramsFromHash(hash);
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const density = size < 260 ? 0.55 : size < 420 ? 0.8 : 1;
    let raf = 0;
    const t0 = performance.now();
    const revealMs = reveal && !reduced ? 2200 : 0;
    const frame = (now: number) => {
      const el = (now - t0) / 1000;
      const r = revealMs ? Math.min(1, (now - t0) / revealMs) : 1;
      const eased = 1 - Math.pow(1 - r, 3);
      drawSeal(ctx, { size, dpr, hours, params, ink: INK, time: animate && !reduced ? el : 0, reveal: eased, density });
      if ((animate && !reduced) || r < 1) raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
  }, [hours, hash, size, animate, reveal]);
  return (
    <canvas
      ref={ref}
      role="img"
      aria-label={label}
      className={className}
      style={{ width: "100%", maxWidth: size, aspectRatio: "1 / 1", height: "auto", display: "block" }}
    />
  );
}
