import Link from "next/link";
import { CoinGeckoCredit } from "@/components/CoinGeckoCredit";
import { AppHeader } from "@/components/app/AppHeader";
import { ContractTitle } from "@/components/app/ContractTitle";
import { Seal } from "@/components/Seal";
import { TableScroll } from "@/components/TableScroll";
import { fmtDay, viewOr404, pct, sealHours, usd } from "@/lib/data";

export const dynamic = "force-dynamic";

const WORD = { open: "Open", ready: "Ready to settle", awaiting_founder: "Waiting on the founder", settled: "Settled" } as const;

export default async function Statements({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const v = await viewOr404(id);
  const base = `/app/contracts/${v.contract.id}`;
  return (
    <>
      <AppHeader contractId={v.contract.id} sample={v.source === "preview"} standin={!!v.contract.standin} tab="statements" />
      <main className="wrap" style={{ paddingBottom: 80 }}>
        <ContractTitle c={v.contract} />
        <TableScroll label="Statements, one row per day">
          <table className="plain">
            <thead><tr><th style={{ width: 64 }} /><th>Day</th><th>Earned</th><th>Pay</th><th>Held</th><th>Breaches</th><th>Hours recorded</th><th>State</th></tr></thead>
            <tbody>
              {[...v.days].reverse().map((d) => {
                const j = d.judgment;
                return (
                  <tr key={j.day}>
                    <td><div style={{ width: 48 }}><Seal hours={sealHours(j.cells)} hash={d.sha256} size={48} reveal={false} label="" /></div></td>
                    <td style={{ whiteSpace: "nowrap" }}><Link className="link" href={`${base}/${j.day}`}>{fmtDay(j.day)}</Link></td>
                    <td className="num">{pct(j.score)}</td>
                    <td className="num">{usd(j.payUsd)}</td>
                    <td className="num" style={{ color: j.heldUsd > 0 ? "var(--stamp)" : undefined }}>{usd(j.heldUsd)}</td>
                    <td className="num">{j.breaches.length || "None"}</td>
                    <td className="num">{j.coverage ? `${j.coverage.recorded} of ${j.coverage.hours}` : "\u2013"}</td>
                    <td>{d.settlement?.status === "dry_run" ? "Dry run, not sent" : WORD[j.status]}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </TableScroll>
        <CoinGeckoCredit sample={v.source === "preview"} style={{ marginTop: 8 }} />
      </main>
    </>
  );
}
