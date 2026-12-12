"use client";
import { useState } from "react";

async function sha256(text: string) {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return Array.from(new Uint8Array(buf)).map((b) => b.toString(16).padStart(2, "0")).join("");
}

const RPC = { devnet: "https://api.devnet.solana.com", "mainnet-beta": "https://api.mainnet-beta.solana.com" } as const;

/** Reads the payment transaction straight from a public Solana RPC and returns the sha256 its Earnest memo carries. */
async function hashOnChain(signature: string, network: keyof typeof RPC): Promise<string | null> {
  const res = await fetch(RPC[network], {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "getTransaction", params: [signature, { encoding: "jsonParsed", maxSupportedTransactionVersion: 0, commitment: "confirmed" }] }),
  });
  const body = await res.json();
  const tx = body?.result;
  if (!tx) return null;
  const texts: string[] = [
    ...(tx.transaction?.message?.instructions ?? []).map((ix: { parsed?: unknown }) => (typeof ix.parsed === "string" ? ix.parsed : "")),
    ...(tx.meta?.logMessages ?? []),
  ];
  for (const t of texts) {
    const m = t.match(/earnest:v1 \S+ \d{4}-\d{2}-\d{2} pay=\d+bps sha256=([0-9a-f]{64})/);
    if (m) return m[1];
  }
  return null;
}

type State =
  | { kind: "idle" | "working" }
  | { kind: "ok"; chain: boolean }
  | { kind: "bad"; got: string; want: string; chain: boolean }
  | { kind: "error"; message: string };

/**
 * For a paid day the browser hashes the evidence and compares it with the memo read from the chain itself,
 * not with anything this site says. For a day not paid yet there is no transaction, so it compares with the
 * memo shown, and says so.
 */
export function VerifyHash({ canonical, expected, fileName, signature, network = "devnet" }: {
  canonical: string; expected: string; fileName: string; signature?: string; network?: keyof typeof RPC;
}) {
  const [state, setState] = useState<State>({ kind: "idle" });
  const run = async () => {
    setState({ kind: "working" });
    try {
      const got = await sha256(canonical);
      let want = expected;
      if (signature) {
        const onChain = await hashOnChain(signature, network);
        if (!onChain) { setState({ kind: "error", message: "Couldn't read the payment's memo from Solana just now. Try again in a minute." }); return; }
        want = onChain;
      }
      setState(got === want ? { kind: "ok", chain: !!signature } : { kind: "bad", got, want, chain: !!signature });
    } catch {
      setState({ kind: "error", message: "Couldn't reach Solana from this browser. Try again in a minute." });
    }
  };
  const download = () => {
    const url = URL.createObjectURL(new Blob([canonical], { type: "application/json" }));
    const a = document.createElement("a");
    a.href = url; a.download = fileName; a.click();
    URL.revokeObjectURL(url);
  };
  const bytes = canonical.length.toLocaleString("en-US");
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
      <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
        <button type="button" className="btn btn-line" onClick={run} disabled={state.kind === "working"} style={{ minHeight: 44, fontSize: 14.5 }}>
          {signature ? "Check the hash against the chain" : "Check the hash in your browser"}
        </button>
        <button type="button" className="btn btn-line" onClick={download} style={{ minHeight: 44, fontSize: 14.5, borderColor: "transparent", textDecoration: "underline", textUnderlineOffset: 4 }}>Download the evidence</button>
      </div>
      <p aria-live="polite" className="small" style={{ margin: 0, minHeight: 21 }}>
        {state.kind === "working" && <span>{signature ? "Hashing the evidence and reading the memo from Solana…" : "Hashing the evidence…"}</span>}
        {state.kind === "ok" && state.chain && <span style={{ color: "var(--ink)" }}>Your browser hashed {bytes} bytes of evidence and got the sha256 written in the payment&rsquo;s memo on Solana.</span>}
        {state.kind === "ok" && !state.chain && <span style={{ color: "var(--ink)" }}>Your browser hashed {bytes} bytes of evidence and got the sha256 in the memo above. Nothing is on chain for this day yet.</span>}
        {state.kind === "bad" && <span style={{ color: "var(--stamp)" }}>Mismatch: the evidence hashes to {state.got.slice(0, 16)}…, the {state.chain ? "memo on chain" : "memo"} says {state.want.slice(0, 16)}…</span>}
        {state.kind === "error" && <span style={{ color: "var(--stamp)" }}>{state.message}</span>}
      </p>
    </div>
  );
}
