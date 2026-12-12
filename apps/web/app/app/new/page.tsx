import Link from "next/link";
import { Wordmark } from "@/components/Wordmark";
import { NewContract } from "@/components/app/NewContract";
import { liveContracts } from "@/lib/data";

export const dynamic = "force-dynamic";

export default async function NewPage() {
  const ids = (await liveContracts()).map((c) => Number(c.id.split("-")[1]) || 0);
  const nextId = `EAR-${String(Math.max(1, ...ids) + 1).padStart(4, "0")}`;
  return (
    <>
      <header style={{ borderBottom: "1px solid var(--rule-strong)" }}>
        <div className="wrap" style={{ display: "flex", justifyContent: "space-between", alignItems: "center", paddingTop: 16, paddingBottom: 16 }}>
          <Link href="/" style={{ textDecoration: "none" }}><Wordmark size={19} /></Link>
          <Link href="/app" className="navlink" style={{ fontSize: 15 }}>Back to contracts</Link>
        </div>
      </header>
      <main className="wrap" style={{ paddingBottom: 80 }}>
        <div style={{ padding: "40px 0 30px", display: "flex", flexDirection: "column", gap: 12, maxWidth: 760 }}>
          <h1 className="display" style={{ fontSize: "clamp(38px, 4.6vw, 64px)" }}>Set up a contract</h1>
          <p className="lede">Write down what the fee buys, in numbers both sides can check. These terms are hashed and can&rsquo;t change quietly once the contract opens.</p>
        </div>
        <NewContract nextId={nextId} />
      </main>
    </>
  );
}
