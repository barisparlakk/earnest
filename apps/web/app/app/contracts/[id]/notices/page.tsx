import Link from "next/link";
import type { NoticeDelivery, NoticeParty } from "@earnest/core";
import { AppHeader } from "@/components/app/AppHeader";
import { ContractTitle } from "@/components/app/ContractTitle";
import { fmtDay, fmtTime, viewOr404, type View } from "@/lib/data";
import { PARTY_LABEL, minutesLate, noticesOf } from "@/lib/notices";
import { CoinGeckoCredit } from "@/components/CoinGeckoCredit";

export const dynamic = "force-dynamic";

const KIND = { breach: "Breach", awaiting_founder: "Waiting on the founder", paid: "Payment" } as const;

function after(mins: number): string {
  if (mins < 1) return "within a minute";
  if (mins < 90) return `${mins} min after`;
  const h = Math.round(mins / 6) / 10;
  return `${h} hours after`;
}

function delivery(v: View, d: NoticeDelivery): string {
  if (d.channel === "feed") return "Posted to this page and the feeds";
  const whose = d.party === "all" ? "the operator's webhook" : `${d.party === "maker" ? "the maker's" : "the founder's"} webhook`;
  return d.ok ? `Delivered to ${whose}` : `Not delivered to ${whose}${d.status ? ` (HTTP ${d.status})` : ""}`;
}

export default async function Notices({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ to?: string }> }) {
  const { id } = await params;
  const q = await searchParams;
  const v = await viewOr404(id);
  const c = v.contract;
  const to: NoticeParty | undefined = q.to === "maker" || q.to === "founder" ? q.to : undefined;
  const notices = await noticesOf(v, to);
  const sample = v.source === "preview";
  const base = `/app/contracts/${c.id}`;
  const feed = (p?: NoticeParty) => `/api/contracts/${c.id}/notices?format=atom${p ? `&to=${p}` : ""}`;
  return (
    <>
      <AppHeader contractId={c.id} sample={sample} standin={!!c.standin} tab="notices" />
      <main className="wrap" style={{ paddingBottom: 80 }}>
        <ContractTitle c={c} />
        <div style={{ display: "flex", flexDirection: "column", gap: 12, maxWidth: 760, marginBottom: 30 }}>
          <p className="lede" style={{ margin: 0 }}>
            The agent tells {c.maker.name} and {c.team.founderName} on its own when a term is missed for two hours, when a closed day waits on
            the founder, and when money goes out. Each notice is recorded with the time it was sent, next to the day it is about.
          </p>
          <p className="small" style={{ margin: 0 }}>
            {sample
              ? "This is the sample contract: no agent runs on it, so these are the notices the agent would have sent on its generated days."
              : "Every notice is checked against the day's own figures. When the agent has a Groq key, an open model words it, and its wording is kept only if every amount, percentage, time and exchange or pool in it is one the day's statement holds."}
          </p>
          <p className="small" style={{ margin: 0 }}>
            Follow them in any feed reader, no account needed:{" "}
            <a className="link" href={feed("maker")}>{c.maker.name}&rsquo;s feed</a>,{" "}
            <a className="link" href={feed("founder")}>{c.team.founderName}&rsquo;s feed</a>,{" "}
            <a className="link" href={feed()}>everything</a>. As JSON: <a className="link" href={`/api/contracts/${c.id}/notices`}>notices</a>.
          </p>
        </div>
        <nav aria-label="Whose notices" style={{ display: "flex", gap: 16, marginBottom: 22, flexWrap: "wrap" }}>
          {([undefined, "maker", "founder"] as const).map((p) => (
            <Link key={p ?? "all"} href={p ? `${base}/notices?to=${p}` : `${base}/notices`} className="navlink" aria-current={to === p ? "page" : undefined}
              style={{ fontWeight: to === p ? 600 : 450, textDecoration: to === p ? "underline" : "none" }}>
              {p ? `To ${PARTY_LABEL(v, p)}` : "All notices"}
            </Link>
          ))}
        </nav>
        {notices.length === 0 && (
          <p className="small">
            No notices yet. The agent writes one within about ten minutes of a term being missed for two hours, of a day closing on the founder&rsquo;s
            decision, or of a payment, and only about the last 36 hours.
          </p>
        )}
        <ol style={{ listStyle: "none", padding: 0, margin: 0, display: "flex", flexDirection: "column", gap: 0 }}>
          {notices.map((n) => (
            <li key={n.id} id={encodeURIComponent(n.id)} style={{ borderTop: "1px solid var(--rule-strong)", padding: "22px 0", display: "grid", gap: 10 }}>
              <div style={{ display: "flex", gap: 12, flexWrap: "wrap", alignItems: "baseline" }}>
                <span className="small badge">{KIND[n.kind]}</span>
                <span className="small">To {n.to.map((p) => PARTY_LABEL(v, p)).join(" and ")}</span>
                <span className="small">Sent {fmtTime(n.at)}, {after(minutesLate(n))} {n.kind === "breach" ? "the second missed hour ended" : n.kind === "awaiting_founder" ? "the day closed" : "the payment"}</span>
              </div>
              <h2 className="h" style={{ fontSize: 20, margin: 0 }}>{n.subject}</h2>
              <div style={{ display: "grid", gap: 8, maxWidth: 760 }}>
                {n.body.split(/\n{2,}/).map((p, i) => <p key={i} style={{ margin: 0 }}>{p}</p>)}
                {n.trailer.map((t) => <p key={t} className="small code" style={{ margin: 0, overflowWrap: "anywhere" }}>{t}</p>)}
              </div>
              <div className="small" style={{ display: "flex", gap: 14, flexWrap: "wrap" }}>
                <Link className="link" href={n.path}>{n.kind === "paid" ? "Payouts" : `The day, ${fmtDay(n.day, { day: "numeric", month: "long" })}`}</Link>
                <span>{n.source === "ai" ? "Worded by an open model on Groq, figures checked against the day" : "Earnest's own wording"}</span>
                {n.deliveries.map((d, i) => <span key={i}>{delivery(v, d)}</span>)}
              </div>
            </li>
          ))}
        </ol>
        <CoinGeckoCredit sample={v.source === "preview"} style={{ marginTop: 48 }} />
      </main>
    </>
  );
}
