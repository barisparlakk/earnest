import Link from "next/link";
import { unstable_rethrow } from "next/navigation";
import type { Breach } from "@earnest/core";
import { fmtDay, getView, lastReadingAt, liveContracts, pct, sharedFor, usd } from "@/lib/data";
import { missedRunRuling, missedRuns, waitingNotice } from "@/lib/ledger";

/** What the landing page shows for one live contract. Plain data, so it can sit in a cache. */
interface LiveRow {
  id: string;
  title: string;
  /** The latest day with a confirmed payment, if there is one yet. */
  paid: null | { day: string; score: number; payUsd: number; heldUsd: number; reason: string | null; ruling: string | null; signature: string; network: "devnet" | "mainnet-beta" };
  lastReadingAt: string | null;
  /** The newest closed day that waits on the founder, as the sentence the page shows. */
  waiting: string | null;
}

const COMPONENT_WORDS = { spread: "spread", depth: "depth", pool: "pool liquidity" } as const;
const hh = (h: number) => `${String(h).padStart(2, "0")}:00`;

/** "Bybit depth missed at 23:00 UTC": the first breach of the day, with a count of the others. */
function reasonFor(breaches: Breach[]): string | null {
  if (!breaches.length) return null;
  const b = [...breaches].sort((x, y) => x.fromHour - y.fromHour)[0];
  const when = b.toHour === b.fromHour ? `at ${hh(b.fromHour)} UTC` : `from ${hh(b.fromHour)} to ${hh(b.toHour + 1)} UTC`;
  const rest = breaches.length - 1;
  const what = b.component === "pool" && /pool/i.test(b.venueName) ? "liquidity" : COMPONENT_WORDS[b.component];
  return `${b.venueName} ${what} missed ${when}${rest ? `, and ${rest} more ${rest === 1 ? "breach" : "breaches"}` : ""}`;
}

/**
 * Every live contract that hasn't been retired, newest first. Empty when no store is set up or it can't be read:
 * the landing page then simply has no section. The rows are kept for five minutes; the time of the last reading is always asked for.
 */
async function liveRows(): Promise<LiveRow[]> {
  try {
    const rows = await sharedFor(300, "landing-live", loadRows);
    return await Promise.all(rows.map(async (r) => ({ ...r, lastReadingAt: (await lastReadingAt(r.id)) ?? r.lastReadingAt })));
  } catch (e) {
    unstable_rethrow(e);
    return [];
  }
}

async function loadRows(): Promise<LiveRow[]> {
  const live = (await liveContracts()).filter((c) => !c.sample && !c.retired).reverse();
  const rows = (await Promise.all(live.map(async (c): Promise<LiveRow | null> => {
    const v = await getView(c.id);
    if (!v) return null;
    const paid = [...v.days].reverse().find((d) => d.judgment.status === "settled" && d.signature);
    const waiting = [...v.days].reverse().find((d) => d.judgment.status === "awaiting_founder");
    return {
      id: c.id,
      title: `${c.token.symbol} with ${c.maker.name}`,
      paid: paid ? {
        day: paid.judgment.day, score: paid.judgment.score, payUsd: paid.judgment.payUsd, heldUsd: paid.judgment.heldUsd,
        // A single missed hour is no breach, so fall back to the hour cells for the reason.
        reason: paid.judgment.heldUsd > 0
          ? reasonFor(paid.judgment.breaches) ?? (() => { const r = missedRuns(c, paid.judgment).find((x) => x.state === "missed"); return r ? missedRunRuling(r).title : null; })()
          : null,
        // The founder's ruling changes the pay, so the earned share alone would contradict the amount paid.
        ruling: paid.judgment.founder
          ? paid.judgment.founder.choice === "release_full" ? "founder released all of it"
            : paid.judgment.founder.choice === "release_pct" ? `founder released ${paid.judgment.founder.releasePct ?? 0}%`
            : "founder approved the hold"
          : null,
        signature: paid.signature!, network: paid.settlement?.network ?? c.escrow.network,
      } : null,
      lastReadingAt: v.lastReadingAt,
      waiting: waiting ? waitingNotice(waiting.judgment) : null,
    };
  }))).filter((r): r is LiveRow => r !== null);
  return rows;
}

function ago(iso: string, now = Date.now()): string {
  const min = Math.max(0, Math.round((now - Date.parse(iso)) / 60_000));
  if (min < 1) return "less than a minute ago";
  if (min < 60) return `${min} ${min === 1 ? "minute" : "minutes"} ago`;
  const h = Math.round(min / 60);
  if (h < 48) return `${h} ${h === 1 ? "hour" : "hours"} ago`;
  return `${Math.round(h / 24)} days ago`;
}

const linkStyle = { display: "inline-flex", alignItems: "center", minHeight: 44 } as const;

/** Live contracts and their latest paid day, read on the server. Renders nothing when there are none to show. */
export async function LiveNow() {
  const rows = await liveRows();
  if (!rows.length) return null;
  const now = Date.now();
  return (
    <section id="live" className="wrap section" aria-labelledby="live-h">
      <div className="section-head">
        <div style={{ display: "flex", flexDirection: "column", gap: 18 }}>
          <span className="marker">Live now</span>
          <h2 id="live-h" className="h2">Live contracts, and the last day each was paid.</h2>
        </div>
        <p className="lede">
          These read real order books and pools, and pay in devnet USDC. Each line is the last day the agent paid, with the Solana
          transaction that carries its evidence hash.
        </p>
      </div>
      <ul style={{ listStyle: "none", margin: 0, padding: 0 }}>
        {rows.map((r) => (
          <li key={r.id} className="live-row">
            <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
              <span className="h3">{r.title}</span>
              <span className="small">{r.id}{r.lastReadingAt && <>, last reading <time dateTime={r.lastReadingAt} title={new Date(r.lastReadingAt).toISOString().slice(0, 16).replace("T", " ") + " UTC"}>{ago(r.lastReadingAt, now)}</time></>}</span>
            </div>
            {r.paid ? (
              <>
                <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
                  <span className="num" style={{ fontWeight: 540 }}>{fmtDay(r.paid.day, { day: "numeric", month: "long" })}: {pct(r.paid.score)} earned{r.paid.ruling && <>, {r.paid.ruling}</>}</span>
                  <span className="small num">
                    {usd(r.paid.payUsd)} paid{r.paid.heldUsd > 0 && <>, {usd(r.paid.heldUsd)} held{r.paid.reason ? ` (${r.paid.reason})` : ""}</>}
                  </span>
                </div>
                <div className="live-links">
                  <Link className="link" style={linkStyle} href={`/app/contracts/${r.id}/${r.paid.day}`}>Read the statement</Link>
                  <a className="link" style={linkStyle} href={`https://explorer.solana.com/tx/${r.paid.signature}${r.paid.network === "devnet" ? "?cluster=devnet" : ""}`} target="_blank" rel="noreferrer">See the payment on Solana</a>
                </div>
              </>
            ) : (
              <>
                <span className="small">No day has been paid yet.</span>
                <div className="live-links">
                  <Link className="link" style={linkStyle} href={`/app/contracts/${r.id}`}>Open the contract</Link>
                </div>
              </>
            )}
            {r.waiting && (
              <p className="small" style={{ gridColumn: "1 / -1", margin: 0, display: "flex", flexWrap: "wrap", columnGap: 18, alignItems: "center" }}>
                <span>{r.waiting}</span>
                <Link className="link" style={linkStyle} href={`/app/contracts/${r.id}/calls`}>Open the Calls page</Link>
              </p>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}
