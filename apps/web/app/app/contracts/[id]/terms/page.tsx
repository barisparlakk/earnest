import { amendmentSha256, amendmentsInForce, contractTerms, dayOf, sha256Hex, canonicalJson, termsOn, termsVersionOn, STALE_GRACE_HOURS, type Contract } from "@earnest/core";
import { AppHeader } from "@/components/app/AppHeader";
import { ContractTitle } from "@/components/app/ContractTitle";
import { Custody } from "@/components/app/Custody";
import { viewOr404, fmtDay, pct, usd } from "@/lib/data";
import { plural } from "@/lib/ledger";
import { CoinGeckoCredit } from "@/components/CoinGeckoCredit";

export const dynamic = "force-dynamic";

export default async function Terms({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const v = await viewOr404(id);
  const opened = v.contract;
  const termsHash = await sha256Hex(canonicalJson(contractTerms(opened)));
  // The limits shown are the ones in force today; each amendment on chain is listed below with what it changed.
  const today = dayOf(new Date().toISOString());
  const c: Contract = termsOn(opened, today);
  const current = termsVersionOn(opened, today);
  const amendments = await Promise.all(amendmentsInForce(opened).map(async (a, i, all) => ({
    a, hash: await amendmentSha256(opened, a), before: i === 0 ? opened.venues : all[i - 1].venues,
  })));
  const txUrl = (sig: string) => `https://explorer.solana.com/tx/${sig}${opened.escrow.network === "devnet" ? "?cluster=devnet" : ""}`;
  // The contract records only that it is a stand-in, not how its terms were set. How they were set follows from its
  // shape: a stand-in with no pool was set from exchange books (apps/agent/src/standin.ts, createBookStandin), one with a
  // pool from that pool and the wallet that held most of it.
  const setBy = !c.standin ? null
    : c.venues.pools.length === 0 && c.venues.cex.length > 0
      ? "How these terms were set: from five readings of the order books about 75 seconds apart, while the contract was being made. Depth is 90% of the thinnest either side showed, rounded down to two figures. The spread limit is 1.2 times the widest spread seen, rounded up to the next 0.1% and never under 0.3%. They hold only while the book stays about as deep and tight as it was in those minutes."
      : c.venues.pools.length > 0
        ? `How these terms were set: from the pool as it stood while the contract was being made. The pool minimum is 80% of what the maker wallet held in it then, rounded down to two figures${c.venues.cex.length ? ". Each exchange\u2019s depth is 70% of the thinner side of its book then, rounded down to two figures, and its spread limit is 1.5 times its spread then, rounded up to the next 0.1% and never under 0.3%" : ""}.`
        : null;
  return (
    <>
      <AppHeader contractId={c.id} sample={v.source === "preview"} standin={!!v.contract.standin} tab="terms" />
      <main className="wrap" style={{ paddingBottom: 80 }}>
        <ContractTitle c={c} />
        <div className="two" style={{ alignItems: "start" }}>
          <section style={{ display: "flex", flexDirection: "column", gap: 28 }}>
            {c.venues.cex.length > 0 && <div>
              <h2 className="h3" style={{ marginBottom: 12 }}>Order books</h2>
              {current && <p className="small" style={{ margin: "0 0 10px" }}>Version {current.version}, in force from {fmtDay(current.from, { day: "numeric", month: "long" })}. Earlier days were judged by the limits listed under Amendments.</p>}
              <table className="plain"><thead><tr><th>Exchange</th><th>Max spread</th><th>Min depth within ±2%</th></tr></thead>
                <tbody>{c.venues.cex.map((x) => <tr key={x.exchangeId}><td>{x.exchangeName}{x.target ? `, ${c.token.symbol}/${x.target}` : ""}</td><td className="num">{x.maxSpreadPct}%</td><td className="num">{usd(x.minDepthUsd, 0)} each side</td></tr>)}</tbody>
              </table>
            </div>}
            {c.venues.pools.length > 0 && <div>
              <h2 className="h3" style={{ marginBottom: 12 }}>Pools</h2>
              <table className="plain"><thead><tr><th>Pool</th><th>Maker&rsquo;s own liquidity, at least</th></tr></thead>
                <tbody>{c.venues.pools.map((p) => <tr key={p.address}><td>{p.name ?? p.dex}<div className="code" style={{ fontSize: 12 }}>{p.address}</div></td><td className="num">{usd(p.minMakerLiquidityUsd, 0)}</td></tr>)}</tbody>
              </table>
            </div>}
            <div>
              <h2 className="h3" style={{ marginBottom: 12 }}>Maker wallets</h2>
              {c.maker.wallets.map((w) => <div key={w} className="code" style={{ padding: "6px 0", borderTop: "1px solid var(--rule)" }}>{w}</div>)}
              {c.maker.wallets.length === 0 && <p className="small" style={{ margin: 0 }}>None. This contract is judged on whole order books, which no public source splits by firm, so there are no wallets to follow.</p>}
            </div>
            {setBy && <p className="small" style={{ margin: 0 }}>{setBy}{amendments.length ? " The amendments below changed them later." : ""}</p>}
            {amendments.length > 0 && <div>
              <h2 className="h3" style={{ marginBottom: 12 }}>Amendments</h2>
              <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
                {amendments.map(({ a, hash, before }) => (
                  <div key={a.version} style={{ borderTop: "1px solid var(--rule)", paddingTop: 10, display: "flex", flexDirection: "column", gap: 6 }}>
                    <span><b>Version {a.version}</b>, from {fmtDay(a.from, { day: "numeric", month: "long" })} (00:00 UTC). Days before keep the limits they were judged by.</span>
                    <span className="small">{a.reason}</span>
                    {a.venues.cex.map((x) => {
                      const o = before.cex.find((y) => y.exchangeId === x.exchangeId);
                      const parts = [
                        o && o.maxSpreadPct !== x.maxSpreadPct ? `spread limit ${o.maxSpreadPct}% to ${x.maxSpreadPct}%` : "",
                        o && o.minDepthUsd !== x.minDepthUsd ? `depth ${usd(o.minDepthUsd, 0)} to ${usd(x.minDepthUsd, 0)}` : "",
                      ].filter(Boolean);
                      return parts.length ? <span key={x.exchangeId} className="small">{x.exchangeName}: {parts.join(", ")}</span> : null;
                    })}
                    {a.venues.pools.map((x) => {
                      const o = before.pools.find((y) => y.address === x.address);
                      return o && o.minMakerLiquidityUsd !== x.minMakerLiquidityUsd ? <span key={x.address} className="small">{x.name ?? x.dex}: maker liquidity {usd(o.minMakerLiquidityUsd, 0)} to {usd(x.minMakerLiquidityUsd, 0)}</span> : null;
                    })}
                    <span className="code" style={{ fontSize: 12, wordBreak: "break-all" }}>{hash}</span>
                    {a.tx && <span className="small"><a className="link" href={txUrl(a.tx)} target="_blank" rel="noreferrer">Its terms hash on chain</a>; a day judged under it carries this hash in its evidence.</span>}
                  </div>
                ))}
              </div>
            </div>}
          </section>
          <section style={{ display: "flex", flexDirection: "column", gap: 28 }}>
            <div>
              <h2 className="h3" style={{ marginBottom: 12 }}>Money</h2>
              <dl className="kv">
                <dt>Monthly fee</dt><dd className="num">{usd(c.term.monthlyFeeUsd, 0)}</dd>
                <dt>Weights</dt><dd>{[
                  c.venues.cex.length ? `Spread ${pct(c.weights.spread, 0)}, depth ${pct(c.weights.depth, 0)}` : "",
                  c.venues.pools.length ? `pool ${pct(c.weights.pool, 0)}` : "",
                ].filter(Boolean).join(", ").replace(/^p/, "P")}{c.venues.cex.length && c.venues.pools.length ? "" : ", the only terms with venues"}</dd>
                <dt>Custody</dt>
                <dd><Custody c={c} /></dd>
                {c.loan && (<><dt>Token loan</dt><dd className="num">{c.loan.amount.toLocaleString("en-US")} {c.token.symbol}, net sales up to {c.loan.maxNetSellPerDay.toLocaleString("en-US")} a day</dd></>)}
              </dl>
            </div>
            <div>
              <h2 className="h3" style={{ marginBottom: 12 }}>Rules</h2>
              <dl className="kv">
                <dt>Grace</dt><dd>{plural(c.rules.graceHoursPerMonth, "hour")} a month for planned maintenance the maker reports</dd>
                <dt>Founder&rsquo;s yes</dt><dd>Needed before holding back more than {c.rules.founderApprovalHoldPct}% of a day</dd>
                <dt>Market crash</dt><dd>Hours where SOL or BTC falls {c.rules.marketCrashPct}% or more are excused</dd>
                {c.venues.cex.length > 0 && (<><dt>Outage</dt><dd>Hours where CoinGecko marks an exchange&rsquo;s ticker stale, or hasn&rsquo;t fetched it for {c.rules.staleMinutes} minutes, are excused, up to {STALE_GRACE_HOURS} a day on one exchange. Past that the stale hours are held and the founder decides</dd></>)}
                <dt>Recording gaps</dt><dd>Hours Earnest has no readings for count for the maker. A day with readings in under half its contract hours waits for the founder</dd>
                <dt>Snapshot check</dt><dd>Readings within {c.rules.edgeMinutes} minutes of the hour are compared with the rest</dd>
              </dl>
            </div>
            <div className="specimen" style={{ display: "flex", flexDirection: "column", gap: 8 }}>
              <span className="small">sha256 of {amendments.length ? "the terms it opened with (version 1)" : "these terms"}, written on chain when the contract opened</span>
              <span className="code">{termsHash}</span>
              {c.escrow.termsTx && (
                <span className="small">
                  Written on chain when the contract opened:{" "}
                  <a className="link" href={txUrl(c.escrow.termsTx)} target="_blank" rel="noreferrer">view the transaction</a>
                </span>
              )}
            </div>
          </section>
        </div>
        <CoinGeckoCredit sample={v.source === "preview"} style={{ marginTop: 48 }} />
      </main>
    </>
  );
}
