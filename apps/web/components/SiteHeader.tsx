import Link from "next/link";
import { Wordmark } from "./Wordmark";

const NAV = [
  { href: "/#how", label: "How it works" },
  { href: "/#statement", label: "The statement" },
  { href: "/makers", label: "For market makers" },
  { href: "/docs", label: "Docs" },
];
const REPO = "https://github.com/barisparlakk/earnest";

export function SiteHeader() {
  return (
    <header className="wrap" style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 24, paddingTop: 26, paddingBottom: 26, flexWrap: "wrap" }}>
      <Link href="/" style={{ textDecoration: "none", display: "inline-flex", alignItems: "center", minHeight: 44 }} aria-label="Earnest home"><Wordmark /></Link>
      <nav aria-label="Main" className="sitenav">
        {NAV.map((n) => <Link key={n.href} href={n.href} className="navlink">{n.label}</Link>)}
        <a href={REPO} className="navlink" target="_blank" rel="noopener">GitHub</a>
      </nav>
      <Link href="/app" className="btn btn-ink" style={{ minHeight: 44, padding: "0 18px", fontSize: 15 }}>Open the app</Link>
    </header>
  );
}
