/**
 * Guilloché seal renderer.
 *
 * Every seal is a function of two things: the day's 24 hourly readings (how much of the
 * contracted liquidity was there, and whether the hour was met, missed or excused) and the
 * sha256 of the day's evidence. The hash picks the lobe counts and phases, so no two days
 * look alike, and a missed hour visibly breaks the engraving.
 */

export type SealHourStatus = "met" | "missed" | "excused" | "nodata";
export interface SealHour { status: SealHourStatus; ratio: number } // ratio = measured / contracted

export interface SealInk { line: string; plate: string; stamp: string; muted: string }

export interface SealParams {
  lobes: number;      // outer band lobes
  meshA: number;      // mesh frequencies
  meshB: number;
  roseR: number;      // hypotrochoid radii
  roseRr: number;
  roseD: number;
  phase: number;
}

export function paramsFromHash(hex: string): SealParams {
  const b = (i: number) => parseInt(hex.slice((i * 2) % 64, (i * 2) % 64 + 2) || "7f", 16);
  const pickInt = (i: number, lo: number, hi: number) => lo + (b(i) % (hi - lo + 1));
  const lobes = pickInt(0, 18, 30);
  const meshA = pickInt(1, 15, 23);
  const meshB = meshA + pickInt(2, 2, 5);
  // hypotrochoid: R/r rational gives a closed star
  const R = pickInt(3, 11, 17);
  let r = pickInt(4, 4, 9);
  if (R % r === 0) r += 1;
  const d = 0.55 + (b(5) / 255) * 0.5;
  return { lobes, meshA, meshB, roseR: R, roseRr: r, roseD: d, phase: (b(6) / 255) * Math.PI * 2 };
}

function hourAt(theta: number) {
  // theta measured clockwise from 12 o'clock
  const t = ((theta % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI);
  return Math.min(23, Math.floor((t / (2 * Math.PI)) * 24));
}

function smoothRatio(hours: SealHour[], theta: number) {
  const t = ((theta % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI);
  const pos = (t / (2 * Math.PI)) * 24 - 0.5;
  const i0 = Math.floor(pos);
  const f = pos - i0;
  const get = (i: number) => {
    const h = hours[((i % 24) + 24) % 24];
    if (!h || h.status === "nodata") return 0.35;
    return Math.max(0.15, Math.min(1.5, h.ratio));
  };
  const s = f * f * (3 - 2 * f);
  return get(i0) * (1 - s) + get(i0 + 1) * s;
}

export interface DrawOptions {
  size: number;           // css px
  dpr: number;
  hours: SealHour[];
  params: SealParams;
  ink: SealInk;
  time: number;           // seconds, drives the slow drift
  reveal: number;         // 0..1 sweep for the first draw
  density?: number;       // 1 = full detail
}

const TAU = Math.PI * 2;

export function drawSeal(ctx: CanvasRenderingContext2D, o: DrawOptions) {
  const { size, dpr, hours, params: p, ink } = o;
  const density = o.density ?? 1;
  const R = (size / 2) * dpr;
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, size * dpr, size * dpr);
  ctx.translate(R, R);
  ctx.lineJoin = "round";
  ctx.lineCap = "round";
  const sweep = o.reveal * TAU;
  const steps = Math.round(1800 * density);
  const px = (u: number) => u * R;
  const base = 0.6 * dpr;

  const pt = (r: number, th: number): [number, number] => [px(r) * Math.sin(th), -px(r) * Math.cos(th)];

  // Stroke a polar curve, splitting it into runs that share an hour status so each run gets its ink.
  const strokeCurve = (
    radius: (th: number) => number,
    styleFor: (s: SealHourStatus) => { color: string; width: number; alpha: number; dash?: number[] } | null,
  ) => {
    let current: SealHourStatus | null = null;
    let started = false;
    const flush = () => {
      if (!started || current === null) return;
      const st = styleFor(current);
      if (st) {
        ctx.strokeStyle = st.color;
        ctx.globalAlpha = st.alpha;
        ctx.lineWidth = st.width;
        ctx.setLineDash(st.dash ?? []);
        ctx.stroke();
      }
      started = false;
    };
    for (let k = 0; k <= steps; k++) {
      const th = (k / steps) * TAU;
      if (th > sweep) break;
      const s = hours[hourAt(th)]?.status ?? "nodata";
      const [x, y] = pt(radius(th), th);
      if (s !== current) {
        if (started) { ctx.lineTo(x, y); flush(); }
        current = s;
        ctx.beginPath();
        ctx.moveTo(x, y);
        started = true;
      } else {
        ctx.lineTo(x, y);
      }
    }
    flush();
    ctx.globalAlpha = 1;
    ctx.setLineDash([]);
  };

  const drift = o.time * 0.035;

  // 1. Outer band: the hours. Amplitude follows measured liquidity; a missed hour jumps phase and turns to stamp ink.
  const L = Math.round(22 * density);
  for (let j = 0; j < L; j++) {
    const ph = (j / L) * TAU + p.phase + drift;
    strokeCurve(
      (th) => {
        const h = hours[hourAt(th)];
        const a = smoothRatio(hours, th);
        const jump = h?.status === "missed" ? Math.PI * 0.62 : 0;
        return 0.872 + 0.07 * (0.35 + 0.65 * a) * Math.sin(p.lobes * th + ph + jump);
      },
      (s) =>
        s === "missed" ? { color: ink.stamp, width: base * 0.9, alpha: 0.85 }
        : s === "excused" ? { color: ink.muted, width: base * 0.85, alpha: 0.75, dash: [1.5 * dpr, 2.2 * dpr] }
        : s === "nodata" ? { color: ink.muted, width: base * 0.7, alpha: 0.35 }
        : { color: ink.line, width: base * 0.8, alpha: 0.55 },
    );
  }

  // Hairline borders of the outer band.
  for (const r of [0.985, 0.79]) {
    ctx.beginPath();
    ctx.arc(0, 0, px(r), -Math.PI / 2, -Math.PI / 2 + sweep);
    ctx.strokeStyle = ink.line; ctx.globalAlpha = 0.85; ctx.lineWidth = base * 1.1; ctx.stroke();
  }
  // Hour ticks.
  for (let h = 0; h < 24; h++) {
    const th = (h / 24) * TAU;
    if (th > sweep) break;
    const long = h % 6 === 0;
    const [x1, y1] = pt(0.985, th); const [x2, y2] = pt(long ? 1.0 : 0.995, th);
    ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2);
    ctx.strokeStyle = ink.line; ctx.lineWidth = base * (long ? 1.6 : 1); ctx.globalAlpha = 0.9; ctx.stroke();
  }
  ctx.globalAlpha = 1;

  // 2. Mesh: two plates crossing, in the second ink.
  const M = Math.round(22 * density);
  for (let j = 0; j < M; j++) {
    const ph = (j / M) * TAU;
    strokeCurve(
      (th) => 0.655 + 0.085 * Math.sin(p.meshA * th + ph) * Math.cos(3 * th + p.phase),
      () => ({ color: ink.plate, width: base * 0.75, alpha: 0.42 }),
    );
    strokeCurve(
      (th) => 0.655 + 0.085 * Math.sin(-p.meshB * th + ph + 0.4) * Math.cos(2 * th - p.phase),
      () => ({ color: ink.line, width: base * 0.6, alpha: 0.3 }),
    );
  }
  for (const r of [0.545, 0.53]) {
    ctx.beginPath(); ctx.arc(0, 0, px(r), -Math.PI / 2, -Math.PI / 2 + sweep);
    ctx.strokeStyle = ink.line; ctx.globalAlpha = 0.7; ctx.lineWidth = base * 0.8; ctx.stroke();
  }
  ctx.globalAlpha = 1;

  // 3. Inner rose: hypotrochoids, rotated copies.
  const Rr = p.roseR, rr = p.roseRr, d = p.roseD * rr;
  const scale = 0.4 / (Rr - rr + d);
  const turns = rr / gcd(Rr, rr);
  const roseSteps = Math.round(2600 * density);
  const copies = Math.round(14 * density);
  for (let c = 0; c < copies; c++) {
    const rot = (c / copies) * (TAU / Rr) - drift * 0.4;
    ctx.beginPath();
    for (let k = 0; k <= roseSteps; k++) {
      const t = (k / roseSteps) * TAU * turns;
      if ((k / roseSteps) * TAU > sweep) break;
      const x = (Rr - rr) * Math.cos(t) + d * Math.cos(((Rr - rr) / rr) * t);
      const y = (Rr - rr) * Math.sin(t) - d * Math.sin(((Rr - rr) / rr) * t);
      const cx = Math.cos(rot) * x - Math.sin(rot) * y;
      const cy = Math.sin(rot) * x + Math.cos(rot) * y;
      const X = px(cx * scale), Y = px(cy * scale);
      if (k === 0) ctx.moveTo(X, Y); else ctx.lineTo(X, Y);
    }
    ctx.strokeStyle = c % 3 === 0 ? ink.plate : ink.line;
    ctx.globalAlpha = 0.45;
    ctx.lineWidth = base * 0.65;
    ctx.stroke();
  }
  ctx.globalAlpha = 1;
  // Clear the centre for the legend.
  ctx.beginPath(); ctx.arc(0, 0, px(0.2), 0, TAU);
  ctx.globalCompositeOperation = "destination-out"; ctx.fill(); ctx.globalCompositeOperation = "source-over";
  ctx.beginPath(); ctx.arc(0, 0, px(0.2), -Math.PI / 2, -Math.PI / 2 + sweep);
  ctx.strokeStyle = ink.line; ctx.lineWidth = base; ctx.globalAlpha = 0.8; ctx.stroke();
  ctx.restore();
}

function gcd(a: number, b: number): number { return b === 0 ? a : gcd(b, a % b); }
