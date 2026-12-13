"use client";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { founderMessage, type FounderChoice } from "@earnest/core";
import { findWallet, signText } from "@/lib/wallet";

const money = (n: number) => n.toLocaleString("en-US", { style: "currency", currency: "USD" });
const cents = (n: number) => Math.round(n * 100) / 100;
/** The smallest whole percent of the fee that pays more than `paid`: a release below it moves nothing. */
const lowestRelease = (fee: number, paid: number) => {
  for (let p = 0; p <= 100; p++) if (cents(fee * p / 100) > paid) return p;
  return 101;
};
const short = (a: string) => `${a.slice(0, 4)}…${a.slice(-4)}`;
const field: React.CSSProperties = { font: "inherit", fontSize: 16, minHeight: 44, padding: "8px 12px", border: "1px solid var(--rule-strong)", background: "var(--paper-3)", color: "var(--ink)", borderRadius: 2, width: 96 };
const row: React.CSSProperties = { display: "flex", alignItems: "center", gap: 12, minHeight: 44, cursor: "pointer" };

/**
 * The founder's written ruling on a held day, signed with a Solana wallet. The signed text is built by
 * the same function the server checks it with, so what the wallet shows is what gets recorded.
 */
export function FounderSign({ contractId, day, dayLabel, payUsd, heldUsd, feeUsd, paid, founderWallet, founderName }: {
  contractId: string; day: string; dayLabel: string; payUsd: number; heldUsd: number; feeUsd: number;
  /**
   * Set when the day has already been paid on chain: what went out, and what the founder has signed since that the agent
   * hasn't sent yet. Then the only decision that does anything is to release more.
   */
  paid?: { usd: number; pendingUsd: number };
  /** The wallet on record for a live contract; absent on the sample, where any wallet may sign. */
  founderWallet?: string; founderName: string;
}) {
  const router = useRouter();
  const [wallet, setWallet] = useState<string | null | undefined>(undefined);
  const lowest = paid ? lowestRelease(feeUsd, paid.usd) : 0;
  const [choice, setChoice] = useState<FounderChoice>(paid ? "release_full" : "approve_hold");
  const [pct, setPct] = useState(paid ? String(Math.min(100, lowest)) : "50");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [done, setDone] = useState("");

  // Wallets inject themselves after the page loads, so look once mounted and again shortly after.
  useEffect(() => {
    const look = () => setWallet(findWallet()?.name ?? null);
    look();
    const t = setTimeout(look, 800);
    return () => clearTimeout(t);
  }, []);

  const pctNum = Number(pct);
  const pctOk = Number.isInteger(pctNum) && pctNum >= lowest && pctNum <= 100 && pct.trim() !== "";
  const ready = choice !== "release_pct" || pctOk;

  const sign = async () => {
    setError(""); setDone(""); setBusy(true);
    try {
      const at = new Date().toISOString();
      const releasePct = choice === "release_pct" ? pctNum : undefined;
      const { signer, signature } = await signText(founderMessage({ contractId, day, choice, releasePct, at }));
      const r = await fetch(`/api/contracts/${contractId}/founder`, {
        method: "POST", headers: { "content-type": "application/json" },
        body: JSON.stringify({ day, choice, releasePct, signer, signature, at }),
      });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.error ?? "The decision wasn't recorded.");
      setDone(`${j.say} Signed by ${short(signer)}.`);
      router.refresh();
    } catch (e) {
      const m = e instanceof Error ? e.message : "";
      setError(/reject|denied|declin|cancel/i.test(m) ? "The wallet didn't sign, so nothing was recorded." : m || "The wallet didn't sign.");
    } finally { setBusy(false); }
  };

  const choices: { v: FounderChoice; label: string }[] = paid
    ? [
      { v: "release_full", label: `Release the rest: the maker is paid the other ${money(feeUsd - paid.usd)}` },
      { v: "release_pct", label: "Release more, as a percentage of the day's fee" },
    ]
    : [
      { v: "approve_hold", label: `Approve the hold: ${money(heldUsd)} stays in escrow` },
      { v: "release_full", label: `Release it all: the maker is paid the full ${money(feeUsd)}` },
      { v: "release_pct", label: "Release a percentage of the day's fee" },
    ];

  return (
    <section className="cert" aria-labelledby={`fs-${day}`} style={{ marginTop: 32 }}>
      <div className="cert-in" style={{ display: "flex", flexDirection: "column", gap: 18, maxWidth: 680 }}>
        <div>
          <h2 className="h3" id={`fs-${day}`}>{founderName} rules on {dayLabel}, in writing</h2>
          <p className="small" style={{ margin: "6px 0 0" }}>
            {paid
              ? "Signing moves no funds itself; a release is paid by the agent on its next round, with its own memo. Signing costs nothing."
              : "Signing records your decision on the day\u2019s statement. It moves no funds and costs nothing."}
            {founderWallet ? ` Only ${short(founderWallet)}, the founder's wallet on record, can sign.` : ""}
          </p>
        </div>
        <dl className="kv" style={{ margin: 0 }}>
          {paid ? (
            <>
              <dt>Paid</dt><dd className="num">{money(paid.usd)}</dd>
              {paid.pendingUsd > 0 && (<><dt>Signed, not paid yet</dt><dd className="num">{money(paid.pendingUsd)}</dd></>)}
              <dt>Still held</dt><dd className="num">{money(Math.max(0, cents(feeUsd - paid.usd - paid.pendingUsd)))}</dd>
            </>
          ) : (
            <>
              <dt>Pay now</dt><dd className="num">{money(payUsd)}</dd>
              <dt>Held in escrow</dt><dd className="num">{money(heldUsd)}</dd>
            </>
          )}
          <dt>Daily fee</dt><dd className="num">{money(feeUsd)}</dd>
        </dl>
        <fieldset style={{ border: 0, padding: 0, margin: 0, display: "flex", flexDirection: "column", gap: 2 }}>
          <legend style={{ fontWeight: 540, fontSize: 15, padding: 0, marginBottom: 6 }}>Your decision</legend>
          {choices.map((c) => (
            <label key={c.v} style={row}>
              <input type="radio" name={`choice-${day}`} checked={choice === c.v} onChange={() => setChoice(c.v)} style={{ width: 20, height: 20, flexShrink: 0, accentColor: "var(--ink)" }} />
              <span>{c.label}</span>
            </label>
          ))}
          {choice === "release_pct" && (
            <label style={{ display: "flex", alignItems: "center", gap: 10, minHeight: 44, marginLeft: 32 }}>
              <span className="small">Percent of {money(feeUsd)}</span>
              <input style={field} inputMode="numeric" value={pct} onChange={(e) => setPct(e.target.value.replace(/[^\d]/g, "").slice(0, 3))} aria-invalid={!pctOk} />
              <span className="small">%{pctOk ? `, ${money(feeUsd * pctNum / 100)}` : paid ? `, a whole number from ${lowest} to 100, to pay more than the ${money(paid.usd)} already paid` : ", a whole number from 0 to 100"}</span>
            </label>
          )}
        </fieldset>
        {wallet === null ? (
          <p className="small" style={{ margin: 0 }}>
            No Solana wallet found in this browser. Install <a className="link" href="https://phantom.com" target="_blank" rel="noreferrer">Phantom</a> or another Solana wallet, then reload this page.
          </p>
        ) : (
          <div>
            <button type="button" className="btn btn-ink" onClick={sign} disabled={busy || wallet === undefined || !ready} style={{ opacity: busy || !ready ? 0.7 : 1 }}>
              {busy ? "Waiting for your wallet" : `Sign with ${wallet ?? "your wallet"}`}
            </button>
          </div>
        )}
        <div aria-live="polite">
          {error && <p className="small" style={{ color: "var(--stamp)", margin: 0 }}>{error}</p>}
          {done && <p className="small" style={{ color: "var(--ink)", margin: 0 }}>{done}</p>}
        </div>
      </div>
    </section>
  );
}
