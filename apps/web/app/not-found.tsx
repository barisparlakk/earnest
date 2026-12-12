import Link from "next/link";
import { sampleContract } from "@earnest/core";
import { SiteHeader } from "@/components/SiteHeader";
import { SiteFooter } from "@/components/SiteFooter";

export default function NotFound() {
  return (
    <>
      <SiteHeader />
      <main>
        <section className="wrap" style={{ padding: "clamp(40px, 8vw, 120px) 0", display: "flex", flexDirection: "column", gap: 22, maxWidth: 640 }}>
          <h1 className="display" style={{ fontSize: "clamp(40px, 6vw, 80px)" }}>No contract or page here.</h1>
          <p className="lede">The address may be mistyped, or the contract was never opened on this copy of Earnest.</p>
          <p style={{ display: "flex", gap: 14, flexWrap: "wrap" }}>
            <Link className="btn btn-ink" href="/app">Open the live contract</Link>
            <Link className="btn btn-line" href={`/app/contracts/${sampleContract().id}`}>See the sample contract</Link>
          </p>
        </section>
      </main>
      <SiteFooter />
    </>
  );
}
