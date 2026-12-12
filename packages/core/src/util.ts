import type { Day, Iso } from "./types";

/** JSON with sorted keys and no whitespace, so the same evidence always hashes the same. */
export function canonicalJson(value: unknown): string {
  if (value === null || typeof value !== "object") {
    if (typeof value === "number" && !Number.isFinite(value)) return "null";
    return JSON.stringify(value) ?? "null";
  }
  if (Array.isArray(value)) return "[" + value.map((v) => canonicalJson(v)).join(",") + "]";
  const obj = value as Record<string, unknown>;
  const keys = Object.keys(obj).filter((k) => obj[k] !== undefined).sort();
  return "{" + keys.map((k) => JSON.stringify(k) + ":" + canonicalJson(obj[k])).join(",") + "}";
}

/** sha256 hex using Web Crypto, available in browsers and Node 20+. */
export async function sha256Hex(text: string): Promise<string> {
  const data = new TextEncoder().encode(text);
  const buf = await globalThis.crypto.subtle.digest("SHA-256", data);
  return Array.from(new Uint8Array(buf)).map((b) => b.toString(16).padStart(2, "0")).join("");
}

export const dayOf = (t: Iso): Day => t.slice(0, 10);
export const hourOf = (t: Iso): number => new Date(t).getUTCHours();
export const minuteOf = (t: Iso): number => new Date(t).getUTCMinutes();

export function median(xs: number[]): number | null {
  const v = xs.filter((x) => Number.isFinite(x)).sort((a, b) => a - b);
  if (!v.length) return null;
  const m = Math.floor(v.length / 2);
  return v.length % 2 ? v[m] : (v[m - 1] + v[m]) / 2;
}

export function addDays(day: Day, n: number): Day {
  const d = new Date(day + "T00:00:00Z");
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

export function daysBetween(a: Day, b: Day): number {
  return Math.round((Date.parse(b + "T00:00:00Z") - Date.parse(a + "T00:00:00Z")) / 86400000);
}

export const round2 = (x: number) => Math.round(x * 100) / 100;

/** Deterministic PRNG (mulberry32) for preview data and for scheduling tests. */
export function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Percent change over the window that ends at `at`, from [ms, price] points such as CoinGecko's market_chart.
 * Null when there is no point within `toleranceMs` of the window's start or of its end.
 */
export function changeOver(points: [number, number][], at: number, windowMs = 3_600_000, toleranceMs = 15 * 60_000): number | null {
  const near = (target: number) => {
    let best: [number, number] | null = null;
    for (const p of points) {
      if (p[0] > at || Math.abs(p[0] - target) > toleranceMs) continue;
      if (!best || Math.abs(p[0] - target) < Math.abs(best[0] - target)) best = p;
    }
    return best;
  };
  const start = near(at - windowMs);
  const end = near(at);
  if (!start || !end || start === end || !start[1]) return null;
  return Math.round((end[1] / start[1] - 1) * 1e6) / 1e4;
}
