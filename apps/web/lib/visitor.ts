import { randomUUID } from "node:crypto";
import { cookies } from "next/headers";

/**
 * The sample contract is a public playground. Each visitor's calls, explanations and decisions on it are kept
 * under a random id in a cookie, so one visitor's choices never change the sample another visitor sees.
 */
const COOKIE = "earnest_visitor";
const valid = (v?: string) => (v && /^[0-9a-f-]{36}$/.test(v) ? v : undefined);

export async function visitorId(): Promise<string | undefined> {
  return valid((await cookies()).get(COOKIE)?.value);
}

/** The visitor's id, set on first write. */
export async function ensureVisitor(): Promise<string> {
  const jar = await cookies();
  const have = valid(jar.get(COOKIE)?.value);
  if (have) return have;
  const id = randomUUID();
  jar.set(COOKIE, id, { httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", path: "/", maxAge: 60 * 60 * 24 * 30 });
  return id;
}
