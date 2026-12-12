import Link from "next/link";
import { Microprint } from "./Microprint";
import { Wordmark } from "./Wordmark";

export function SiteFooter() {
  return (
    <footer style={{ marginTop: 120, borderTop: "1px solid var(--rule-strong)" }}>
      <Microprint />
      <div className="wrap" style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))", gap: 40, padding: "56px var(--gutter) 64px" }}>
        <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
          <Wordmark size={20} />
          <p className="small" style={{ margin: 0, maxWidth: 300 }}>
            Escrow for market-making retainers. Paid by the hour, on evidence anyone can check.
          </p>
        </div>
        <div style={{ display: "flex", flexDirection: "column", gap: 8, fontSize: 15 }}>
          <Link href="/app">Open the app</Link>
          <Link href="/app/new">Set up a contract</Link>
          <Link href="/makers">For market makers</Link>
          <Link href="/docs">Docs and FAQ</Link>
        </div>
        <p className="small" style={{ margin: 0 }}>
          Earnest runs on Solana devnet during the Long Tail hackathon. Market data is read from mainnet through CoinGecko. No real funds move.
        </p>
      </div>
    </footer>
  );
}
