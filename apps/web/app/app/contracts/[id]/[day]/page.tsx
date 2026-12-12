import Link from "next/link";
import { notFound } from "next/navigation";
import { AppHeader } from "@/components/app/AppHeader";
import { ContractTitle } from "@/components/app/ContractTitle";
import { Statement } from "@/components/Statement";
import { CoinGeckoCredit } from "@/components/CoinGeckoCredit";
import { Transcript } from "@/components/app/Transcript";
import { fmtDay, viewOr404 } from "@/lib/data";

export const dynamic = "force-dynamic";

export default async function DayPage({ params }: { params: Promise<{ id: string; day: string }> }) {
  const { id, day } = await params;
  const v = await viewOr404(id);
  const i = v.days.findIndex((d) => d.judgment.day === day);
  if (i < 0) notFound();
  const d = v.days[i];
  const prev = v.days[i - 1];
  const next = v.days[i + 1];
  const base = `/app/contracts/${v.contract.id}`;
  const calls = v.calls.filter((c) => c.day === day);
  return (
    <>
      <AppHeader contractId={v.contract.id} sample={v.source === "preview"} standin={!!v.contract.standin} tab="statements" />
      <main className="wrap" style={{ paddingBottom: 80 }}>
        <ContractTitle c={v.contract}>
          <nav aria-label="Days" style={{ display: "flex", gap: 18 }}>
            {prev ? <Link className="link" href={`${base}/${prev.judgment.day}`}>{fmtDay(prev.judgment.day, { day: "numeric", month: "short" })}</Link> : <span />}
            {next && <Link className="link" href={`${base}/${next.judgment.day}`}>{fmtDay(next.judgment.day, { day: "numeric", month: "short" })}</Link>}
          </nav>
        </ContractTitle>
        <Statement c={v.contract} d={d} />
        <CoinGeckoCredit sample={v.source === "preview"} style={{ marginTop: 8 }} />
        {calls.length > 0 && (
          <section style={{ marginTop: 56 }}>
            <h2 className="h3" style={{ fontSize: 24, fontWeight: 440, marginBottom: 18 }}>Calls about this day</h2>
            <div className="two">{calls.map((call) => <Transcript key={call.id} c={v.contract} call={call} />)}</div>
          </section>
        )}
      </main>
    </>
  );
}
