import Link from "next/link";
import { Wordmark } from "../Wordmark";

export function AppHeader({ contractId, sample, standin, tab }: { contractId: string; sample: boolean; standin?: boolean; tab?: string }) {
  const base = `/app/contracts/${contractId}`;
  const tabs = [
    { k: "overview", href: base, label: "Overview" },
    { k: "statements", href: `${base}/statements`, label: "Statements" },
    { k: "calls", href: `${base}/calls`, label: "Calls" },
    { k: "notices", href: `${base}/notices`, label: "Notices" },
    { k: "payouts", href: `${base}/payouts`, label: "Payouts" },
    { k: "terms", href: `${base}/terms`, label: "Terms" },
  ];
  return (
    <header style={{ borderBottom: "1px solid var(--rule-strong)", background: "var(--paper)" }}>
      <div className="wrap" style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 20, paddingTop: 16, paddingBottom: 16, flexWrap: "wrap" }}>
        <div style={{ display: "flex", alignItems: "center", gap: 18 }}>
          <Link href="/" style={{ textDecoration: "none", display: "inline-flex", alignItems: "center", minHeight: 44 }} aria-label="Earnest home"><Wordmark size={19} /></Link>
          <span style={{ width: 1, height: 22, background: "var(--rule-strong)" }} aria-hidden="true" />
          <Link href="/app" className="navlink" style={{ fontSize: 15 }}>Contracts</Link>
        </div>
        <div style={{ display: "flex", gap: 10, alignItems: "center" }}>
          {sample && <span className="small badge" title="Sample contract, preview data"><span className="long">Sample contract, preview data</span><span className="short">Sample, preview data</span></span>}
          {standin && !sample && <span className="small badge" title="Stand-in contract, live data. A real token, read live from CoinGecko, stands in for a client until a client's pool and wallets arrive."><span className="long">Stand-in contract, live data</span><span className="short">Stand-in, live data</span></span>}
          <Link href="/app/new" className="btn btn-line" style={{ minHeight: 44, padding: "0 14px", fontSize: 14.5, whiteSpace: "nowrap" }}>New contract</Link>
        </div>
      </div>
      <nav aria-label="Contract" className="wrap tabs">
        {tabs.map((t) => (
          <Link key={t.k} href={t.href} aria-current={tab === t.k ? "page" : undefined}
            style={{ textDecoration: "none", padding: "10px 0 12px", fontSize: 15, fontWeight: tab === t.k ? 600 : 450, color: tab === t.k ? "var(--ink)" : "var(--quiet)", borderBottom: tab === t.k ? "2px solid var(--ink)" : "2px solid transparent", whiteSpace: "nowrap" }}>
            {t.label}
          </Link>
        ))}
      </nav>
    </header>
  );
}
