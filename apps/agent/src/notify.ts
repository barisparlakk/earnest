import {
  buildLedger, noticeText, noticesDue, NOTICE_SCHEMA, wordNotice,
  type Contract, type Notice, type NoticeDelivery, type NoticeDraft, type NoticeParty,
} from "@earnest/core";
import { groqEnabled, groqJson, type Parser } from "@earnest/core/groq";
import type { StoreBackend } from "@earnest/core/store";
import { log } from "./paths";
import { DEFAULT_SITE } from "./verify-remote";

/**
 * The agent reaching out on its own. After each settle round it looks for what the maker or the founder should hear
 * about (a new breach, a closed day that waits on the founder, a payment that went out), words it, delivers it and
 * records it in the store's "notices" stream. The record is the delivery everyone gets: the contract's Notices page and
 * its Atom feeds, one per party, show it as sent. A webhook is an extra channel, used only when the operator sets one.
 *
 *   GROQ_API_KEY                     Optional. An open model on Groq words each notice; checked against the facts.
 *   EARNEST_NOTIFY_WEBHOOK           Optional. A Discord or Slack incoming webhook (or any URL taking JSON) for every notice.
 *   EARNEST_NOTIFY_WEBHOOK_MAKER     Optional. The same, for the notices addressed to the maker.
 *   EARNEST_NOTIFY_WEBHOOK_FOUNDER   Optional. The same, for the notices addressed to the founder.
 *   EARNEST_SITE_URL                 Optional. The site the notice links to. https://earnest-rust.vercel.app when empty.
 */

/** At most this many notices per contract per round, so a backlog can't spend the model's free allowance in one go. */
export const MAX_PER_ROUND = 8;

/** Notices delivered whose record failed to save. Recorded first next round, never sent again. */
const unrecorded = new Map<string, Notice>();

const site = (env: NodeJS.ProcessEnv) => env.EARNEST_SITE_URL?.trim() || DEFAULT_SITE;

type Wording = { subject: string; body: string };
const WordingParser: Parser<Wording> = {
  safeParse: (v) => {
    const o = v as Partial<Wording> | null;
    return o && typeof o.subject === "string" && typeof o.body === "string" ? { success: true, data: { subject: o.subject, body: o.body } } : { success: false };
  },
};

/** The model, when GROQ_API_KEY is set. */
export const groqAsk = (system: string, user: string) =>
  groqJson({ name: "notice", schema: NOTICE_SCHEMA, parse: WordingParser, system, user, maxTokens: 2048 });

/** The webhooks set for a notice, one per distinct URL, with whose they are. Never logged or stored: a webhook URL is a secret. */
export function hooksFor(to: NoticeParty[], env: NodeJS.ProcessEnv = process.env): { party: NoticeParty | "all"; url: string }[] {
  const want: { party: NoticeParty | "all"; url?: string }[] = [
    { party: "all", url: env.EARNEST_NOTIFY_WEBHOOK },
    ...to.map((p) => ({ party: p, url: p === "maker" ? env.EARNEST_NOTIFY_WEBHOOK_MAKER : env.EARNEST_NOTIFY_WEBHOOK_FOUNDER })),
  ];
  const seen = new Set<string>();
  const out: { party: NoticeParty | "all"; url: string }[] = [];
  for (const w of want) {
    const url = w.url?.trim();
    if (!url || seen.has(url) || !url.startsWith("https://")) continue;
    seen.add(url);
    out.push({ party: w.party, url });
  }
  return out;
}

/** The body a webhook expects: Discord's content, Slack's text, and for anything else the text plus the notice itself. */
export function webhookBody(url: string, text: string, n: Notice): unknown {
  const host = new URL(url).hostname;
  if (host === "discord.com" || host === "discordapp.com" || host.endsWith(".discord.com")) return { content: text.slice(0, 1990), allowed_mentions: { parse: [] } };
  if (host === "hooks.slack.com") return { text };
  return { text, notice: { id: n.id, contractId: n.contractId, day: n.day, kind: n.kind, to: n.to, subject: n.subject, body: n.body, at: n.at } };
}

async function post(url: string, body: unknown, send: typeof fetch): Promise<{ ok: boolean; status?: number; error?: string }> {
  try {
    const res = await send(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body), signal: AbortSignal.timeout(10_000) });
    return { ok: res.ok, status: res.status };
  } catch (e) {
    return { ok: false, error: String((e as Error).message ?? e).slice(0, 120) };
  }
}

/** Words, delivers and records one notice. */
export async function sendNotice(
  store: StoreBackend, d: NoticeDraft,
  opts: { now?: string; env?: NodeJS.ProcessEnv; fetch?: typeof fetch; ask?: Parameters<typeof wordNotice>[1] } = {},
): Promise<Notice> {
  const env = opts.env ?? process.env;
  const w = await wordNotice(d, opts.ask);
  const n: Notice = { ...d, subject: w.subject, body: w.body, source: w.source, at: opts.now ?? new Date().toISOString(), deliveries: [] };
  const text = noticeText(n, site(env));
  const deliveries: NoticeDelivery[] = [{ channel: "feed", ok: true }];
  for (const h of hooksFor(n.to, env)) deliveries.push({ channel: "webhook", party: h.party, ...(await post(h.url, webhookBody(h.url, text, n), opts.fetch ?? fetch)) });
  const out = { ...n, deliveries };
  try { await store.append(d.contractId, "notices", out); }
  catch (e) { unrecorded.set(out.id, out); throw e; }
  return out;
}

/** Sends what is due for one contract. Returns what was sent. */
export async function notifyDue(
  store: StoreBackend, c: Contract,
  opts: { now?: string; env?: NodeJS.ProcessEnv; fetch?: typeof fetch; ask?: Parameters<typeof wordNotice>[1] | null; dryRun?: boolean } = {},
): Promise<(Notice | NoticeDraft)[]> {
  if (c.sample) return [];
  const now = opts.now ?? new Date().toISOString();
  const data = await store.load(c.id);
  if (!data) return [];
  const ledger = await buildLedger({ ...data, now });
  for (const n of [...unrecorded.values()].filter((x) => x.contractId === c.id)) {
    await store.append(c.id, "notices", n);
    unrecorded.delete(n.id);
  }
  const sent = (await store.read<Notice>(c.id, "notices")).map((x) => x.id);
  const due = noticesDue(c, ledger.days.map((d) => d.judgment), { now, settlements: data.settlements, sent }).slice(0, MAX_PER_ROUND);
  if (opts.dryRun) return due;
  const env = opts.env ?? process.env;
  const ask = opts.ask === null ? undefined : (opts.ask ?? (groqEnabled() ? groqAsk : undefined));
  const out: Notice[] = [];
  for (const d of due) {
    try {
      const n = await sendNotice(store, d, { now, env, fetch: opts.fetch, ask });
      out.push(n);
      const hooks = n.deliveries.filter((x) => x.channel === "webhook");
      log(`${c.id}: notice to ${n.to.join(" and ")}: ${n.subject}${n.source === "ai" ? " (worded on Groq)" : ""}${hooks.length ? `; webhooks ${hooks.map((x) => `${x.party} ${x.ok ? "ok" : "failed"}`).join(", ")}` : ""}`);
    } catch (e) {
      log(`${c.id}: notice ${d.id} not recorded: ${(e as Error).message}${unrecorded.has(d.id) ? ". It was delivered; recording it again next round." : ""}`);
    }
  }
  return out;
}
