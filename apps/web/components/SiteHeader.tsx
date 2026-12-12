import Link from "next/link";
import { Wordmark } from "./Wordmark";

const NAV = [
  { href: "/#how", label: "How it works" },
  { href: "/#statement", label: "The statement" },
  { href: "/makers", label: "For market makers" },
  { href: "/docs", label: "Docs" },
];

export function SiteHeader() {
  return (
    <header className="wrap" style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 24, paddingTop: 26, paddingBottom: 26, flexWrap: "wrap" }}>
      <Link href="/" style={{ textDecoration: "none" }} aria-label="Earnest home"><Wordmark /></Link>
      <nav aria-label="Main" style={{ display: "flex", gap: "clamp(16px, 2.4vw, 34px)", flexWrap: "wrap", fontSize: 15, fontWeight: 460 }}>
        {NAV.map((n) => <Link key={n.href} href={n.href} className="navlink">{n.label}</Link>)}
      </nav>
      <Link href="/app" className="btn btn-ink" style={{ minHeight: 42, padding: "0 18px", fontSize: 15 }}>Open the app</Link>
    </header>
  );
}
