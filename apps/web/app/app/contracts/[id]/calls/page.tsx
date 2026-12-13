import Link from "next/link";
import { hh, sampleContract } from "@earnest/core";
import { AppHeader } from "@/components/app/AppHeader";
import { ContractTitle } from "@/components/app/ContractTitle";
import { CallConsole, type CallSetup } from "@/components/app/CallConsole";
import { Transcript } from "@/components/app/Transcript";
import { FounderSign } from "@/components/app/FounderSign";
import { fmtDay, viewOr404, pct, usd, type View } from "@/lib/data";
import { canWrite } from "@/lib/write";
import { paidFigures, plural } from "@/lib/ledger";
import { CoinGeckoCredit } from "@/components/CoinGeckoCredit";

export const dynamic = "force-dynamic";

function setups(v: View): CallSetup[] {
  const c = v.contract;
  const out: CallSetup[] = [];
  const withBreach = [...v.days].reverse().find((d) => d.judgment.breaches.length > 0 && d.judgment.status !== "settled") ?? [...v.days].reverse().find((d) => d.judgment.breaches.length > 0);
  if (withBreach) {
    const j = withBreach.judgment;
    const b = [...j.breaches].sort((x, y) => y.hours - x.hours)[0];
    const what = b.component === "pool" ? `${c.maker.name}'s own liquidity in ${b.venueName}` : `${b.component === "depth" ? "±2% depth" : "spread"} on ${b.venueName}`;
    const summary = `${what} was ${b.component === "spread" ? "wider than" : "under"} the contracted ${b.component === "spread" ? `${b.threshold}%` : usd(b.threshold, 0)} from ${hh(b.fromHour)} to ${hh(b.toHour + 1)} UTC on ${fmtDay(j.day)}`;
    out.push({
      contractId: c.id, kind: "maker", day: j.day, breachId: b.id,
      live: v.source !== "preview", breach: { id: b.id, component: b.component, venue: b.venue, fromHour: b.fromHour, toHour: b.toHour },
      title: `Ask ${c.maker.name} about ${fmtDay(j.day, { day: "numeric", month: "long" })}`,
      brief: `${summary[0].toUpperCase()}${summary.slice(1)}. Earnest asks what happened and checks the answer against the data. An answer that holds up changes the pay right away.`,
      payUsd: j.payUsd, feeUsd: j.dailyFeeUsd,
      vars: {
        token: c.token.symbol, maker_name: c.maker.name, team_name: c.team.name, day_label: fmtDay(j.day, { day: "numeric", month: "long" }),
        breach_summary: summary, venue: b.venue, from_hour: b.fromHour, to_hour: b.toHour, pay_usd: usd(j.payUsd), fee_usd: usd(j.dailyFeeUsd),
        grace_left: c.rules.graceHoursPerMonth - j.graceHoursUsed,
        held_usd: usd(j.heldUsd), score_pct: pct(j.score),
        day_issues: j.findings.filter((f) => f.kind === "breach" || f.kind === "snapshot_gaming" || f.kind === "loan_sale")
          .map((f) => `${f.title} (${f.detail})`).join("; ") || "nothing beyond the window above",
      },
    });
  }
  const forFounder = [...v.days].reverse().find((d) => d.judgment.status === "awaiting_founder") ?? [...v.days].reverse().find((d) => d.judgment.heldUsd > 0 && d.judgment.status !== "open");
  if (forFounder) {
    const j = forFounder.judgment;
    const said = j.findings.filter((f) => f.kind === "explanation_accepted" || f.kind === "explanation_rejected").map((f) => f.detail).join(" ") || "The maker has not explained the gap.";
    const issues = j.findings.filter((f) => f.kind === "breach" || f.kind === "snapshot_gaming" || f.kind === "loan_sale").map((f) => f.title).join("; ");
    out.push({
      contractId: c.id, kind: "founder", day: j.day, live: v.source !== "preview",
      title: j.heldUsd > 0 ? `Ask ${c.team.founderName} about holding ${usd(j.heldUsd)}` : `Ask ${c.team.founderName} about ${fmtDay(j.day, { day: "numeric", month: "long" })}`,
      brief: (j.heldUsd > 0
        ? `On ${fmtDay(j.day, { day: "numeric", month: "long" })} the rules would hold back ${usd(j.heldUsd)}, ${j.dailyFeeUsd > 0 && j.heldUsd / j.dailyFeeUsd > c.rules.founderApprovalHoldPct / 100 ? `more than the ${c.rules.founderApprovalHoldPct}% the founder lets Earnest hold alone. Earnest asks before it holds it.` : "and the day needs the founder's say before it is settled. Earnest asks before it holds it."}`
        : `On ${fmtDay(j.day, { day: "numeric", month: "long" })} Earnest has readings for only ${j.coverage.recorded} of ${plural(j.coverage.hours, "contract hour")}, too few to pay on alone. It asks the founder first.`)
        + (j.founder ? ` ${c.team.founderName} has already ruled on this day; a new call's decision replaces that one.` : ""),
      payUsd: j.payUsd, feeUsd: j.dailyFeeUsd,
      vars: {
        token: c.token.symbol, maker_name: c.maker.name, founder_name: c.team.founderName, day_label: fmtDay(j.day, { day: "numeric", month: "long" }),
        issues, maker_said: said, pay_usd: usd(j.payUsd), held_usd: usd(j.heldUsd), fee_usd: usd(j.dailyFeeUsd), hold_limit_pct: c.rules.founderApprovalHoldPct,
      },
    });
  }
  return out;
}

export default async function Calls({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const v = await viewOr404(id);
  const c = v.contract;
  const writable = canWrite(v);
  // On a live contract a call runs when what it agrees can be signed: the maker's wallets, the founder's wallet on record.
  const all = setups(v);
  const s = all.filter((x) => writable || (x.kind === "maker" ? c.maker.wallets.length > 0 || !!c.maker.payoutWallet : !!c.team.founderWallet));
  const toSign = [...v.days].reverse().find((d) => d.judgment.status === "awaiting_founder") ?? [...v.days].reverse().find((d) => d.judgment.heldUsd > 0 && d.judgment.status !== "open");
  const canSign = !!toSign && (v.source === "preview" || !!c.team.founderWallet);
  const paid = canSign && toSign ? await paidFigures(v, toSign) : null;
  const sampleCalls = `/app/contracts/${sampleContract().id}/calls`;
  return (
    <>
      <AppHeader contractId={c.id} sample={v.source === "preview"} standin={!!v.contract.standin} tab="calls" />
      <main className="wrap" style={{ paddingBottom: 80 }}>
        <ContractTitle c={c} />
        <section style={{ display: "flex", flexDirection: "column", gap: 24 }}>
          {all.length === 0 && <p className="small">Nothing to call about. Earnest offers a call with the maker after a breach of two hours or more, and the founder before holding back more than {c.rules.founderApprovalHoldPct}% of a day.</p>}
          {s.map((x) => <CallConsole key={x.kind + x.day} setup={x} />)}
          {s.length < all.length && (
            <p className="small" style={{ maxWidth: 640 }}>
              On a live contract a call counts only once what it agrees is signed with a wallet on record, and this contract has {all.some((x) => x.kind === "founder") && !c.team.founderWallet ? "no founder wallet" : "no maker wallet"} on record yet.
              {toSign && canSign ? <> The founder can still rule in writing on <Link className="link" href={`/app/contracts/${c.id}/${toSign.judgment.day}`}>the day&rsquo;s page</Link> or below.</> : ""}
              {" "}Both calls, to the maker about a breach and to the founder about a hold, can be tried on the <Link className="link" href={sampleCalls}>sample contract</Link>.
            </p>
          )}
        </section>
        {canSign && toSign && (
          <section style={{ marginTop: 40 }}>
            <p className="small" style={{ maxWidth: 640, margin: 0 }}>{writable ? "Or decide in writing, signed with your wallet. No call needed." : `${c.team.founderName} decides in writing, signed with their wallet. No call needed.`}</p>
            <FounderSign
              contractId={c.id} day={toSign.judgment.day} dayLabel={fmtDay(toSign.judgment.day, { day: "numeric", month: "long" })}
              payUsd={toSign.judgment.payUsd} heldUsd={toSign.judgment.heldUsd} feeUsd={toSign.judgment.dailyFeeUsd} paid={paid ? { usd: paid.paidUsd, pendingUsd: paid.pendingUsd } : undefined}
              founderWallet={v.source === "preview" ? undefined : c.team.founderWallet} founderName={c.team.founderName}
            />
          </section>
        )}
        <section style={{ marginTop: 64 }}>
          <h2 className="h3" style={{ fontSize: 24, fontWeight: 440, marginBottom: 18 }}>Every call so far</h2>
          {v.calls.length === 0 && <p className="small">No calls yet.</p>}
          <div className="two">{[...v.calls].reverse().map((call) => <Transcript key={call.id} c={c} call={call} />)}</div>
        </section>
        <CoinGeckoCredit sample={v.source === "preview"} style={{ marginTop: 48 }} />
      </main>
    </>
  );
}
