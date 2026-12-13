import Link from "next/link";
import { Microprint } from "./Microprint";
import { Wordmark } from "./Wordmark";
import { CoinGeckoCredit } from "./CoinGeckoCredit";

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
        <div className="footnav" style={{ display: "flex", flexDirection: "column", fontSize: 15 }}>
          <Link href="/app">Open the app</Link>
          <Link href="/app/new">Set up a contract</Link>
          <Link href="/makers">For market makers</Link>
          <Link href="/docs">Docs and FAQ</Link>
          <a href="https://github.com/barisparlakk/earnest" target="_blank" rel="noopener">Source code on GitHub</a>
        </div>
        <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
          <p className="small" style={{ margin: 0 }}>
            Earnest runs on Solana devnet during the Long Tail hackathon. Market data is read from mainnet through CoinGecko. No real funds move.
          </p>
          <CoinGeckoCredit lead="Data powered by" />
        </div>
      </div>
    </footer>
  );
}
