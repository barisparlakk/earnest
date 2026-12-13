import Link from "next/link";
import { notFound } from "next/navigation";
import { AppHeader } from "@/components/app/AppHeader";
import { ContractTitle } from "@/components/app/ContractTitle";
import { Statement } from "@/components/Statement";
import { CoinGeckoCredit } from "@/components/CoinGeckoCredit";
import { Transcript } from "@/components/app/Transcript";
import { FounderSign } from "@/components/app/FounderSign";
import { RawDownload } from "@/components/app/RawDownload";
import { DayBrief } from "@/components/app/DayBrief";
import { MakerExplain } from "@/components/app/MakerExplain";
import { dayBrief, hh } from "@earnest/core";
import { aiEnabled } from "@/lib/ai";
import { firstRowAt, fmtDay, fmtTime, viewOr404 } from "@/lib/data";
import { paidFigures } from "@/lib/ledger";
import { PARTY_LABEL, noticesOf } from "@/lib/notices";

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
  const j = d.judgment;
  // CoinGecko's answers are kept with each reading since 22:39 UTC on 12 December. Offer them for any day that has some,
  // and say so when they start after the day's first reading.
  const [rawFrom, readingFrom] = v.source === "preview" ? [null, null] : await Promise.all([firstRowAt(v.contract.id, "raw", day), firstRowAt(v.contract.id, "samples", day)]);
  const rawLate = rawFrom && readingFrom && rawFrom > readingFrom ? rawFrom : null;
  // A live contract takes a signed decision only from its founder's wallet, so without one there is nothing to sign with.
  const canSign = j.status !== "open" && (j.status === "awaiting_founder" || j.heldUsd > 0) && (v.source === "preview" || !!v.contract.team.founderWallet);
  // A day already paid on chain can only be released further, so the form needs to know what went out.
  const paid = canSign ? await paidFigures(v, d) : null;
  // The maker explains a breach signed with one of their wallets on record (any wallet on the sample, where nothing is paid
  // on chain). On a live contract only a day not yet paid takes one.
  const canExplain = j.breaches.length > 0 && (v.source === "preview" || (j.status !== "settled" && (v.contract.maker.wallets.length > 0 || !!v.contract.maker.payoutWallet)));
  const makerWallets = v.source === "preview" ? undefined : [...new Set([...v.contract.maker.wallets, v.contract.maker.payoutWallet].filter(Boolean))];
  const told = (await noticesOf(v)).filter((n) => n.day === day && n.kind !== "paid").reverse();
  const label = { depth: "±2% depth", spread: "Spread", pool: "Pool liquidity" } as const;
  return (
    <>
      <AppHeader contractId={v.contract.id} sample={v.source === "preview"} standin={!!v.contract.standin} tab="statements" />
      <main className="wrap" style={{ paddingBottom: 80 }}>
        <ContractTitle c={v.contract}>
          <nav aria-label="Days" style={{ display: "flex", gap: 18, alignItems: "center" }}>
            {prev ? <Link className="link" style={{ display: "inline-flex", alignItems: "center", minHeight: 44 }} href={`${base}/${prev.judgment.day}`}>{fmtDay(prev.judgment.day, { day: "numeric", month: "short" })}</Link> : <span />}
            {next && <Link className="link" style={{ display: "inline-flex", alignItems: "center", minHeight: 44 }} href={`${base}/${next.judgment.day}`}>{fmtDay(next.judgment.day, { day: "numeric", month: "short" })}</Link>}
          </nav>
        </ContractTitle>
        <DayBrief contractId={v.contract.id} day={day} initial={dayBrief(v.contract, j)} ai={aiEnabled()} />
        {told.length > 0 && (
          <p className="small" style={{ margin: "0 0 22px", maxWidth: "52em" }}>
            The agent told {[...new Set(told.flatMap((n) => n.to))].map((p) => PARTY_LABEL(v, p)).join(" and ")} about this day on its own:{" "}
            {told.map((n, k) => <span key={n.id}>{k > 0 ? "; " : ""}{n.kind === "breach" ? "a breach" : "the founder's decision"} at {fmtTime(n.at)}</span>)}.{" "}
            <Link className="link" href={`${base}/notices`}>Read the notices</Link>
          </p>
        )}
        <Statement c={v.contract} d={d} />
        {rawFrom && <div style={{ marginTop: 20 }}><RawDownload contractId={v.contract.id} day={day} keptFrom={rawLate} /></div>}
        {canSign && (
          <FounderSign
            contractId={v.contract.id} day={day} dayLabel={fmtDay(day, { day: "numeric", month: "long" })}
            payUsd={j.payUsd} heldUsd={j.heldUsd} feeUsd={j.dailyFeeUsd} paid={paid ? { usd: paid.paidUsd, pendingUsd: paid.pendingUsd } : undefined}
            founderWallet={v.source === "preview" ? undefined : v.contract.team.founderWallet} founderName={v.contract.team.founderName}
          />
        )}
        {canExplain && (
          <MakerExplain
            contractId={v.contract.id} day={day} dayLabel={fmtDay(day, { day: "numeric", month: "long" })} makerName={v.contract.maker.name} makerWallets={makerWallets}
            breaches={[...j.breaches].sort((a, b) => b.hours - a.hours).map((b) => ({ id: b.id, component: b.component, venue: b.venue, fromHour: b.fromHour, toHour: b.toHour, label: `${label[b.component]} on ${b.venueName}, ${hh(b.fromHour)} to ${b.toHour === 23 ? "24:00" : hh(b.toHour + 1)} UTC` }))}
          />
        )}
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
