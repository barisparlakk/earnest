"use client";
import { useEffect, useState } from "react";
import { Connection, Transaction, VersionedTransaction } from "@solana/web3.js";
import { findWallet } from "@/lib/wallet";

const DEVNET = "https://api.devnet.solana.com";
const FAUCET = "https://faucet.circle.com";
const field: React.CSSProperties = { font: "inherit", fontSize: 16, padding: "0 12px", minHeight: 48, border: "1px solid var(--rule-strong)", background: "var(--paper-3)", color: "var(--ink)", borderRadius: 2, width: 140 };

type State =
  | { s: "idle" }
  | { s: "working"; note: string }
  | { s: "sent"; signature: string; confirmed: boolean | null }
  | { s: "error"; message: string };

const b64 = (s: string) => Uint8Array.from(atob(s), (ch) => ch.charCodeAt(0));
const asText = (e: unknown) => (e instanceof Error ? e.message : typeof e === "string" ? e : (e as { message?: string })?.message ?? "");

/** Turns what a wallet or the network said into a sentence the funder can act on. */
function explain(e: unknown): string {
  const code = (e as { code?: number })?.code;
  const m = asText(e);
  if (code === 4001 || /reject|declin|denied|cancel/i.test(m)) return "You declined the request in your wallet. Nothing was sent.";
  if (/0x1\b|insufficient|no record of a prior credit|could not find account|TokenAccountNotFound/i.test(m)) {
    return `The wallet doesn't hold enough devnet USDC, or enough devnet SOL for the fee. Get devnet USDC from the Circle faucet at ${FAUCET} and try again.`;
  }
  if (/blockhash/i.test(m)) return "The wallet is probably set to a different network. Switch it to Solana devnet and try again.";
  return m || "The wallet couldn't send the transaction.";
}

/** Plain text, with web addresses made into links. */
function Linked({ text }: { text: string }) {
  return <>{text.split(/(https?:\/\/[^\s]+?)(?=[.,]?(?:\s|$))/).map((p, i) => (i % 2 ? <a key={i} className="link" href={p} target="_blank" rel="noreferrer">{p.replace(/^https?:\/\//, "")}</a> : p))}</>;
}

export function FundEscrow({ contractId, dailyUsdc }: { contractId: string; dailyUsdc: number }) {
  const [wallet, setWallet] = useState<ReturnType<typeof findWallet>>(null);
  const [checked, setChecked] = useState(false);
  const [amount, setAmount] = useState("1");
  const [state, setState] = useState<State>({ s: "idle" });
  const [blinkUrl, setBlinkUrl] = useState("");

  useEffect(() => {
    setWallet(findWallet());
    setChecked(true);
    const action = `${window.location.origin}/api/actions/fund/${encodeURIComponent(contractId)}`;
    setBlinkUrl(action);
  }, [contractId]);

  const n = Number(amount);
  const valid = /^\d{1,5}(\.\d{1,6})?$/.test(amount.trim()) && n >= 0.01 && n <= 1000;
  const busy = state.s === "working";

  async function fund() {
    const found = findWallet();
    if (!found || !valid) return;
    const { wallet: w } = found;
    try {
      setState({ s: "working", note: "Waiting for your wallet to connect." });
      const { publicKey } = await w.connect();
      const account = publicKey.toBase58();

      setState({ s: "working", note: "Preparing the transaction." });
      const r = await fetch(`/api/actions/fund/${encodeURIComponent(contractId)}?amount=${encodeURIComponent(amount.trim())}`, {
        method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ account }),
      });
      const j = (await r.json().catch(() => ({}))) as { transaction?: string; message?: string };
      if (!r.ok || !j.transaction) throw new Error(j.message || "The escrow couldn't prepare that transaction.");

      const bytes = b64(j.transaction);
      let tx: Transaction | VersionedTransaction;
      try { tx = VersionedTransaction.deserialize(bytes); } catch { tx = Transaction.from(bytes); }

      setState({ s: "working", note: "Approve the transaction in your wallet." });
      const conn = new Connection(DEVNET, "confirmed");
      let signature: string;
      if (w.signAndSendTransaction) {
        const out = await w.signAndSendTransaction(tx);
        signature = typeof out === "string" ? out : out.signature;
      } else if (w.signTransaction) {
        const signed = (await w.signTransaction(tx)) as Transaction | VersionedTransaction;
        signature = await conn.sendRawTransaction(signed.serialize());
      } else {
        throw new Error("This wallet can't send transactions. Try Phantom or Solflare.");
      }

      setState({ s: "sent", signature, confirmed: null });
      const deadline = Date.now() + 40_000;
      while (Date.now() < deadline) {
        await new Promise((res) => setTimeout(res, 2000));
        const { value } = await conn.getSignatureStatuses([signature], { searchTransactionHistory: false }).catch(() => ({ value: [null] }));
        const st = value[0];
        if (st?.err) { setState({ s: "error", message: `The transaction was sent but failed on Solana (${JSON.stringify(st.err)}). If the wallet holds no devnet USDC, get some from the Circle faucet at ${FAUCET}.` }); return; }
        if (st?.confirmationStatus === "confirmed" || st?.confirmationStatus === "finalized") { setState({ s: "sent", signature, confirmed: true }); return; }
      }
    } catch (e) {
      setState({ s: "error", message: explain(e) });
    }
  }

  return (
    <section aria-labelledby="fund-h" style={{ display: "flex", flexDirection: "column", gap: 14, maxWidth: 640 }}>
      <h2 id="fund-h" className="h3">Fund the escrow</h2>
      <p className="small" style={{ margin: 0 }}>
        Add devnet USDC to this contract's vault from your own wallet. One day of the fee is {dailyUsdc.toLocaleString("en-US", { maximumFractionDigits: 4 })} USDC.
        Your wallet needs to be set to Solana devnet, and it shows the transaction before anything is sent.
      </p>

      {checked && !wallet && (
        <p style={{ margin: 0, fontSize: 15 }}>
          No Solana wallet found in this browser. <a className="link" href="https://phantom.com" target="_blank" rel="noreferrer">Install Phantom</a>, then reload this page.
        </p>
      )}

      <form onSubmit={(e) => { e.preventDefault(); void fund(); }} style={{ display: "flex", flexWrap: "wrap", gap: 12, alignItems: "end" }}>
        <label style={{ display: "flex", flexDirection: "column", gap: 6 }}>
          <span style={{ fontWeight: 540, fontSize: 15 }}>Amount in USDC</span>
          <input
            style={field} inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)}
            aria-invalid={!valid} aria-describedby="fund-range" autoComplete="off"
          />
        </label>
        <button type="submit" className="btn btn-ink" disabled={!wallet || !valid || busy} style={{ opacity: !wallet || !valid || busy ? 0.55 : 1 }}>
          {busy ? "Working" : `Fund with ${wallet?.name ?? "a wallet"}`}
        </button>
      </form>
      <span id="fund-range" className="small" style={{ marginTop: -6 }}>{valid ? "Between 0.01 and 1,000 USDC." : "Enter an amount between 0.01 and 1,000 USDC."}</span>

      <div aria-live="polite" style={{ fontSize: 15 }}>
        {state.s === "working" && <p style={{ margin: 0 }}>{state.note}</p>}
        {state.s === "sent" && (
          <p style={{ margin: 0 }}>
            {state.confirmed ? "Funded. " : "Sent, waiting for Solana to confirm. "}
            <a className="link" href={`https://explorer.solana.com/tx/${state.signature}?cluster=devnet`} target="_blank" rel="noreferrer">See the transaction on Solana Explorer</a>.
            {state.confirmed ? " It appears in the vault's activity below within a minute." : ""}
          </p>
        )}
        {state.s === "error" && <p role="alert" style={{ margin: 0, color: "var(--stamp)" }}><Linked text={state.message} /></p>}
      </div>

      {blinkUrl && (
        <p className="small" style={{ margin: 0 }}>
          The same transfer is a Solana Action, for any wallet or Blink client that reads one:{" "}
          <a className="link" style={{ wordBreak: "break-all" }} href={blinkUrl} target="_blank" rel="noreferrer">{blinkUrl.replace(/^https?:\/\//, "")}</a>
        </p>
      )}
    </section>
  );
}
