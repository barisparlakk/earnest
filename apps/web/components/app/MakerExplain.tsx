"use client";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { CATEGORY_MEANING, explanationFields, makerMessage, type ExplanationCategory } from "@earnest/core";
import { findWallet, signText } from "@/lib/wallet";

export interface BreachChoice { id: string; component: string; venue: string; label: string; fromHour: number; toHour: number }

const REASONS: { v: ExplanationCategory; label: string }[] = [
  { v: "exchange_outage", label: "The exchange was down" },
  { v: "market_move", label: "The market fell fast" },
  { v: "maintenance", label: "Our planned maintenance" },
  { v: "mistake", label: "Our own mistake" },
  { v: "other", label: "Something else" },
];
const hh = (h: number) => `${String(h).padStart(2, "0")}:00`;
const short = (a: string) => `${a.slice(0, 4)}…${a.slice(-4)}`;
const field: React.CSSProperties = { font: "inherit", fontSize: 16, minHeight: 44, padding: "8px 12px", border: "1px solid var(--rule-strong)", background: "var(--paper-3)", color: "var(--ink)", borderRadius: 2 };

/**
 * The maker explains a breach in their own words. Earnest reads the words into the form (with a language model when one is set up),
 * the maker checks the breach, the reason and the hours, then signs with a wallet. The judge, not the reader, then checks
 * the reason against the readings and says what it changes. The signed text is built by the same function the server
 * checks it with.
 */
export function MakerExplain({ contractId, day, dayLabel, breaches, makerName, makerWallets }: {
  contractId: string; day: string; dayLabel: string; breaches: BreachChoice[]; makerName: string;
  /** The maker's wallets on record for a live contract; absent on the sample, where any wallet may sign. */
  makerWallets?: string[];
}) {
  const router = useRouter();
  const [wallet, setWallet] = useState<string | null | undefined>(undefined);
  const [statement, setStatement] = useState("");
  const [breachId, setBreachId] = useState(breaches[0]?.id ?? "");
  const [category, setCategory] = useState<ExplanationCategory>("other");
  const breach = breaches.find((b) => b.id === breachId) ?? breaches[0];
  const [fromHour, setFrom] = useState(breach?.fromHour ?? 0);
  const [toHour, setTo] = useState(breach?.toHour ?? 23);
  const [read, setRead] = useState<{ source: string; why?: string; matched: string[] } | null>(null);
  const [busy, setBusy] = useState<"" | "read" | "sign">("");
  const [error, setError] = useState("");
  const [done, setDone] = useState("");

  useEffect(() => {
    const look = () => setWallet(findWallet()?.name ?? null);
    look();
    const t = setTimeout(look, 800);
    return () => clearTimeout(t);
  }, []);

  const pickBreach = (id: string) => {
    const b = breaches.find((x) => x.id === id);
    setBreachId(id);
    if (b) { setFrom(b.fromHour); setTo(b.toHour); }
  };

  const readIt = async () => {
    setError(""); setBusy("read");
    try {
      const r = await fetch(`/api/contracts/${contractId}/explanations/read`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ day, statement }) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.error ?? "Earnest couldn't read that just now.");
      const x = j.reading;
      if (x.breachId) setBreachId(x.breachId);
      setCategory(x.category); setFrom(x.fromHour); setTo(x.toHour);
      setRead({ source: x.source, why: x.why, matched: x.matched ?? [] });
    } catch (e) { setError(e instanceof Error ? e.message : "Earnest couldn't read that just now."); }
    finally { setBusy(""); }
  };

  const sign = async () => {
    setError(""); setDone(""); setBusy("sign");
    try {
      const at = new Date().toISOString();
      const fields = explanationFields({ category, fromHour, toHour, statement }, breach);
      const { signer, signature } = await signText(makerMessage({ contractId, day, ...fields, at }));
      const r = await fetch(`/api/contracts/${contractId}/explanations`, {
        method: "POST", headers: { "content-type": "application/json" },
        body: JSON.stringify({ day, ...fields, signer, signature, at }),
      });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.error ?? "The explanation wasn't recorded.");
      setDone(`${j.say} Signed by ${short(signer)}.`);
      router.refresh();
    } catch (e) {
      const m = e instanceof Error ? e.message : "";
      setError(/reject|denied|declin|cancel/i.test(m) ? "The wallet didn't sign, so nothing was recorded." : m || "The wallet didn't sign.");
    } finally { setBusy(""); }
  };

  const hours = Array.from({ length: 24 }, (_, h) => h);
  const ready = statement.trim().length > 0 && toHour >= fromHour;
  return (
    <section className="cert" aria-labelledby={`mx-${day}`} style={{ marginTop: 32 }}>
      <div className="cert-in" style={{ display: "flex", flexDirection: "column", gap: 18, maxWidth: 680 }}>
        <div>
          <h2 className="h3" id={`mx-${day}`}>{makerName} explains {dayLabel}, in writing</h2>
          <p className="small" style={{ margin: "6px 0 0" }}>
            Say what happened in your own words. Earnest fills in the form from them; check it, then sign. The data decides whether the reason holds, and a reason that holds changes the pay right away. Signing moves no funds and costs nothing.
            {makerWallets?.length ? ` Only the maker's wallets on record can sign: ${makerWallets.map(short).join(", ")}.` : ""}
          </p>
        </div>
        <label style={{ display: "flex", flexDirection: "column", gap: 6 }}>
          <span style={{ fontWeight: 540, fontSize: 15 }}>What happened</span>
          <textarea value={statement} onChange={(e) => setStatement(e.target.value.slice(0, 600))} rows={3} style={{ ...field, width: "100%", resize: "vertical" }}
            placeholder="For example: Gate's API stopped answering from 10:00 to 14:00 UTC, so our quotes there were pulled." />
        </label>
        <div>
          <button type="button" className="btn btn-line" onClick={readIt} disabled={busy !== "" || !statement.trim()}>{busy === "read" ? "Reading" : "Fill in the form from this"}</button>
          {read && (
            <p className="small" style={{ margin: "8px 0 0" }} aria-live="polite">
              {read.source === "ai" ? "Read by AI" : "Read by keyword"}{read.why ? `: ${read.why}` : read.matched.length ? `, from "${read.matched.join("\", \"")}"` : ""}. Change anything that's wrong before signing.
            </p>
          )}
        </div>
        {breaches.length > 1 && (
          <label style={{ display: "flex", flexDirection: "column", gap: 6 }}>
            <span style={{ fontWeight: 540, fontSize: 15 }}>The breach</span>
            <select value={breachId} onChange={(e) => pickBreach(e.target.value)} style={field}>
              {breaches.map((b) => <option key={b.id} value={b.id}>{b.label}</option>)}
            </select>
          </label>
        )}
        {breaches.length === 1 && breach && <p className="small" style={{ margin: 0 }}>About: {breach.label}</p>}
        <fieldset style={{ border: 0, padding: 0, margin: 0, display: "flex", flexDirection: "column", gap: 2 }}>
          <legend style={{ fontWeight: 540, fontSize: 15, padding: 0, marginBottom: 6 }}>The reason</legend>
          {REASONS.map((r) => (
            <label key={r.v} style={{ display: "flex", alignItems: "center", gap: 12, minHeight: 44, cursor: "pointer" }}>
              <input type="radio" name={`reason-${day}`} checked={category === r.v} onChange={() => setCategory(r.v)} style={{ width: 20, height: 20, flexShrink: 0, accentColor: "var(--ink)" }} />
              <span>{r.label}</span>
            </label>
          ))}
          <p className="small" style={{ margin: "4px 0 0" }}>{CATEGORY_MEANING[category]}</p>
        </fieldset>
        <div style={{ display: "flex", gap: 12, alignItems: "center", flexWrap: "wrap" }}>
          <span style={{ fontWeight: 540, fontSize: 15 }}>Hours, UTC</span>
          <select aria-label="From" value={fromHour} onChange={(e) => setFrom(Number(e.target.value))} style={field}>{hours.map((h) => <option key={h} value={h}>{hh(h)}</option>)}</select>
          <span className="small">to</span>
          <select aria-label="Until" value={toHour} onChange={(e) => setTo(Number(e.target.value))} style={field}>{hours.map((h) => <option key={h} value={h}>{hh(h + 1 === 24 ? 0 : h + 1)}</option>)}</select>
          {toHour < fromHour && <span className="small" style={{ color: "var(--stamp)" }}>The end comes before the start.</span>}
        </div>
        {wallet === null ? (
          <p className="small" style={{ margin: 0 }}>
            No Solana wallet found in this browser. Install <a className="link" href="https://phantom.com" target="_blank" rel="noreferrer">Phantom</a> or another Solana wallet, then reload this page.
          </p>
        ) : (
          <div>
            <button type="button" className="btn btn-ink" onClick={sign} disabled={busy !== "" || wallet === undefined || !ready} style={{ opacity: busy || !ready ? 0.7 : 1 }}>
              {busy === "sign" ? "Waiting for your wallet" : `Sign with ${wallet ?? "your wallet"}`}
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
