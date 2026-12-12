"use client";
import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { canonicalJson, contractTerms, dailyFeeUsd, DEVNET_USDC, sha256Hex, type Contract } from "@earnest/core";

type Cex = { exchangeId: string; exchangeName: string; target: string; maxSpreadPct: number; minDepthUsd: number };
type Pool = { address: string; dex: string; name: string; minMakerLiquidityUsd: number };

const field: React.CSSProperties = { font: "inherit", fontSize: 15.5, padding: "10px 12px", border: "1px solid var(--rule-strong)", background: "var(--paper-3)", color: "var(--ink)", borderRadius: 2, width: "100%" };
const EXCHANGES = [["gate", "Gate"], ["mxc", "MEXC"], ["bitget", "Bitget"], ["kucoin", "KuCoin"], ["bybit_spot", "Bybit"], ["okex", "OKX"], ["lbank", "LBank"], ["bitmart", "BitMart"], ["htx", "HTX"]];

function L({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) {
  return (
    <label style={{ display: "flex", flexDirection: "column", gap: 6, minWidth: 0 }}>
      <span style={{ fontWeight: 540, fontSize: 15 }}>{label}</span>
      {children}
      {hint && <span className="small" style={{ fontSize: 13 }}>{hint}</span>}
    </label>
  );
}

function Part({ n, title, children }: { n: number; title: string; children: React.ReactNode }) {
  return (
    <fieldset style={{ border: 0, borderTop: "1px solid var(--rule-strong)", margin: 0, padding: "26px 0 34px", display: "grid", gridTemplateColumns: "48px minmax(0, 1fr)", gap: 16 }}>
      <span className="step-n" style={{ fontSize: 30 }}>{n}</span>
      <div style={{ display: "flex", flexDirection: "column", gap: 18 }}>
        <legend className="h3" style={{ padding: 0, float: "left" }}>{title}</legend>
        {children}
      </div>
    </fieldset>
  );
}

const g2: React.CSSProperties = { display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(200px, 1fr))", gap: 16 };

export function NewContract({ nextId }: { nextId: string }) {
  const router = useRouter();
  const today = new Date().toISOString().slice(0, 10);
  const [symbol, setSymbol] = useState("");
  const [tokenName, setTokenName] = useState("");
  const [mint, setMint] = useState("");
  const [cgId, setCgId] = useState("");
  const [team, setTeam] = useState("");
  const [founder, setFounder] = useState("");
  const [maker, setMaker] = useState("");
  const [desk, setDesk] = useState("");
  const [wallets, setWallets] = useState("");
  const [payout, setPayout] = useState("");
  const [start, setStart] = useState(today);
  const [months, setMonths] = useState(1);
  const [fee, setFee] = useState(15000);
  const [cex, setCex] = useState<Cex[]>([{ exchangeId: "gate", exchangeName: "Gate", target: "USDT", maxSpreadPct: 1, minDepthUsd: 25000 }]);
  const [pools, setPools] = useState<Pool[]>([{ address: "", dex: "PumpSwap", name: "", minMakerLiquidityUsd: 100000 }]);
  const [loan, setLoan] = useState(0);
  const [loanSell, setLoanSell] = useState(0);
  const [w, setW] = useState({ spread: 25, depth: 40, pool: 35 });
  const [rules, setRules] = useState({ graceHoursPerMonth: 6, founderApprovalHoldPct: 10, marketCrashPct: 5, staleMinutes: 30, edgeMinutes: 5 });
  const [vault, setVault] = useState("");
  const [hash, setHash] = useState("");
  const [msg, setMsg] = useState<{ tone: "ok" | "bad"; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  const contract: Contract = useMemo(() => {
    const end = new Date(start + "T00:00:00Z");
    end.setUTCMonth(end.getUTCMonth() + months);
    end.setUTCDate(end.getUTCDate() - 1);
    const ws = w.spread + w.depth + w.pool || 1;
    return {
      id: nextId, label: `${symbol || "Token"} with ${maker || "maker"}`, sample: false, createdAt: new Date().toISOString(),
      token: { symbol: symbol.toUpperCase(), name: tokenName, mint, coingeckoId: cgId || undefined },
      team: { name: team, founderName: founder },
      maker: { name: maker, deskContact: desk, wallets: wallets.split(/[\s,]+/).filter(Boolean), payoutWallet: payout },
      term: { start, end: end.toISOString().slice(0, 10), monthlyFeeUsd: fee },
      venues: { cex: cex.filter((x) => x.exchangeId), pools: pools.filter((p) => p.address).map((p) => ({ ...p, name: p.name || `${p.dex} ${symbol.toUpperCase()}` })) },
      loan: loan > 0 ? { amount: loan, maxNetSellPerDay: loanSell } : undefined,
      weights: { spread: w.spread / ws, depth: w.depth / ws, pool: w.pool / ws },
      rules,
      escrow: { network: "devnet", usdcMint: DEVNET_USDC, vault, scale: 0.001 },
    };
  }, [nextId, symbol, tokenName, mint, cgId, team, founder, maker, desk, wallets, payout, start, months, fee, cex, pools, loan, loanSell, w, rules, vault]);

  useEffect(() => { sha256Hex(canonicalJson(contractTerms(contract))).then(setHash); }, [contract]);

  const missing = [
    !symbol && "token symbol", !mint && "token mint", !cgId && "CoinGecko id", !maker && "maker name",
    !contract.maker.wallets.length && "maker wallets", !payout && "payout wallet", !founder && "founder name",
  ].filter(Boolean) as string[];

  const save = async () => {
    setBusy(true); setMsg(null);
    const r = await fetch("/api/contracts", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(contract) });
    const j = await r.json().catch(() => ({}));
    setBusy(false);
    if (r.ok) { router.push(`/app/contracts/${contract.id}`); return; }
    setMsg({ tone: "bad", text: j.error ?? "Could not save it." });
  };
  const download = () => {
    const url = URL.createObjectURL(new Blob([JSON.stringify(contract, null, 2)], { type: "application/json" }));
    const a = document.createElement("a"); a.href = url; a.download = `${contract.id}.json`; a.click(); URL.revokeObjectURL(url);
  };

  const num = (v: string) => Number(v.replace(/[^0-9.]/g, "")) || 0;
  return (
    <div style={{ display: "grid", gridTemplateColumns: "minmax(0, 1.5fr) minmax(280px, 1fr)", gap: "clamp(24px, 4vw, 64px)", alignItems: "start" }} className="new-grid">
      <form onSubmit={(e) => { e.preventDefault(); save(); }}>
        <Part n={1} title="The token and the team">
          <div style={g2}>
            <L label="Symbol"><input style={field} value={symbol} onChange={(e) => setSymbol(e.target.value)} placeholder="TAIL" /></L>
            <L label="Name"><input style={field} value={tokenName} onChange={(e) => setTokenName(e.target.value)} /></L>
          </div>
          <L label="Token mint on Solana"><input style={field} value={mint} onChange={(e) => setMint(e.target.value.trim())} spellCheck={false} /></L>
          <L label="CoinGecko coin id" hint="The id in the coin's CoinGecko address, used to read its exchange order books."><input style={field} value={cgId} onChange={(e) => setCgId(e.target.value.trim())} spellCheck={false} /></L>
          <div style={g2}>
            <L label="Team"><input style={field} value={team} onChange={(e) => setTeam(e.target.value)} /></L>
            <L label="Founder who approves holds"><input style={field} value={founder} onChange={(e) => setFounder(e.target.value)} /></L>
          </div>
        </Part>
        <Part n={2} title="The market maker">
          <div style={g2}>
            <L label="Desk name"><input style={field} value={maker} onChange={(e) => setMaker(e.target.value)} /></L>
            <L label="Desk contact"><input style={field} value={desk} onChange={(e) => setDesk(e.target.value)} /></L>
          </div>
          <L label="Wallets the maker provides liquidity from" hint="One per line. Only liquidity added from these wallets counts for the maker. The agent's discover command suggests the largest providers in each pool.">
            <textarea style={{ ...field, minHeight: 84, fontStretch: "80%" }} value={wallets} onChange={(e) => setWallets(e.target.value)} spellCheck={false} />
          </L>
          <L label="Payout wallet"><input style={field} value={payout} onChange={(e) => setPayout(e.target.value.trim())} spellCheck={false} /></L>
        </Part>
        <Part n={3} title="What the fee buys">
          <div style={g2}>
            <L label="Monthly fee, USD"><input style={field} inputMode="numeric" value={fee} onChange={(e) => setFee(num(e.target.value))} /></L>
            <L label="Starts"><input style={field} type="date" value={start} onChange={(e) => setStart(e.target.value)} /></L>
            <L label="Months"><input style={field} inputMode="numeric" value={months} onChange={(e) => setMonths(Math.max(1, Math.min(24, num(e.target.value))))} /></L>
          </div>
          <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
            <span style={{ fontWeight: 540, fontSize: 15 }}>Exchanges</span>
            {cex.map((x, i) => (
              <div key={i} style={{ display: "grid", gridTemplateColumns: "1.3fr 0.8fr 1fr 1.2fr auto", gap: 10, alignItems: "end" }}>
                <L label="Exchange"><select style={field} value={x.exchangeId} onChange={(e) => setCex(cex.map((y, k) => k === i ? { ...y, exchangeId: e.target.value, exchangeName: EXCHANGES.find((z) => z[0] === e.target.value)?.[1] ?? e.target.value } : y))}>
                  {EXCHANGES.map(([id, name]) => <option key={id} value={id}>{name}</option>)}
                </select></L>
                <L label="Quote"><input style={field} value={x.target} onChange={(e) => setCex(cex.map((y, k) => k === i ? { ...y, target: e.target.value.toUpperCase() } : y))} /></L>
                <L label="Max spread %"><input style={field} inputMode="decimal" value={x.maxSpreadPct} onChange={(e) => setCex(cex.map((y, k) => k === i ? { ...y, maxSpreadPct: num(e.target.value) } : y))} /></L>
                <L label="Depth ±2%, USD"><input style={field} inputMode="numeric" value={x.minDepthUsd} onChange={(e) => setCex(cex.map((y, k) => k === i ? { ...y, minDepthUsd: num(e.target.value) } : y))} /></L>
                <button type="button" className="link" style={{ background: "none", border: 0, font: "inherit", fontSize: 14, color: "var(--quiet)", cursor: "pointer", paddingBottom: 12 }} onClick={() => setCex(cex.filter((_, k) => k !== i))}>Remove</button>
              </div>
            ))}
            <button type="button" className="link" style={{ alignSelf: "start", background: "none", border: 0, font: "inherit", cursor: "pointer", padding: 0 }} onClick={() => setCex([...cex, { exchangeId: "mxc", exchangeName: "MEXC", target: "USDT", maxSpreadPct: 1.2, minDepthUsd: 20000 }])}>Add an exchange</button>
          </div>
          <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
            <span style={{ fontWeight: 540, fontSize: 15 }}>Pools</span>
            {pools.map((p, i) => (
              <div key={i} style={{ display: "grid", gridTemplateColumns: "2.2fr 1fr 1.2fr auto", gap: 10, alignItems: "end" }}>
                <L label="Pool address"><input style={field} value={p.address} onChange={(e) => setPools(pools.map((y, k) => k === i ? { ...y, address: e.target.value.trim() } : y))} spellCheck={false} /></L>
                <L label="DEX"><select style={field} value={p.dex} onChange={(e) => setPools(pools.map((y, k) => k === i ? { ...y, dex: e.target.value } : y))}>
                  <option>PumpSwap</option><option>Meteora DAMM v2</option>
                </select></L>
                <L label="Maker's own, USD"><input style={field} inputMode="numeric" value={p.minMakerLiquidityUsd} onChange={(e) => setPools(pools.map((y, k) => k === i ? { ...y, minMakerLiquidityUsd: num(e.target.value) } : y))} /></L>
                <button type="button" style={{ background: "none", border: 0, font: "inherit", fontSize: 14, color: "var(--quiet)", cursor: "pointer", paddingBottom: 12, textDecoration: "underline" }} onClick={() => setPools(pools.filter((_, k) => k !== i))}>Remove</button>
              </div>
            ))}
            <span className="small" style={{ fontSize: 13 }}>PumpSwap and Meteora DAMM v2 pools, where CoinGecko records who added and removed liquidity.</span>
          </div>
          <div style={g2}>
            <L label="Tokens lent to the maker" hint="Leave at 0 if there is no loan."><input style={field} inputMode="numeric" value={loan} onChange={(e) => setLoan(num(e.target.value))} /></L>
            <L label="Net sales allowed a day"><input style={field} inputMode="numeric" value={loanSell} onChange={(e) => setLoanSell(num(e.target.value))} /></L>
          </div>
        </Part>
        <Part n={4} title="How the day is scored">
          <div style={g2}>
            <L label="Spread weight"><input style={field} inputMode="numeric" value={w.spread} onChange={(e) => setW({ ...w, spread: num(e.target.value) })} /></L>
            <L label="Depth weight"><input style={field} inputMode="numeric" value={w.depth} onChange={(e) => setW({ ...w, depth: num(e.target.value) })} /></L>
            <L label="Pool weight"><input style={field} inputMode="numeric" value={w.pool} onChange={(e) => setW({ ...w, pool: num(e.target.value) })} /></L>
          </div>
          <div style={g2}>
            <L label="Grace hours a month" hint="Planned maintenance the maker reports."><input style={field} inputMode="numeric" value={rules.graceHoursPerMonth} onChange={(e) => setRules({ ...rules, graceHoursPerMonth: num(e.target.value) })} /></L>
            <L label="Hold without asking, up to %" hint="Above this, Earnest calls the founder first."><input style={field} inputMode="numeric" value={rules.founderApprovalHoldPct} onChange={(e) => setRules({ ...rules, founderApprovalHoldPct: num(e.target.value) })} /></L>
            <L label="Excuse a crash of %" hint="SOL or BTC falling this much within an hour."><input style={field} inputMode="numeric" value={rules.marketCrashPct} onChange={(e) => setRules({ ...rules, marketCrashPct: num(e.target.value) })} /></L>
          </div>
          <L label="Escrow vault" hint="Filled in by the agent's escrow command. You can leave it empty for now."><input style={field} value={vault} onChange={(e) => setVault(e.target.value.trim())} spellCheck={false} /></L>
        </Part>
      </form>

      <aside style={{ position: "sticky", top: 24 }}>
        <div className="cert"><div className="cert-in" style={{ display: "flex", flexDirection: "column", gap: 14 }}>
          <div className="h3">{contract.id}</div>
          <dl className="kv">
            <dt>Token</dt><dd>{contract.token.symbol || "Not set"}</dd>
            <dt>Maker</dt><dd>{maker || "Not set"}</dd>
            <dt>Term</dt><dd className="num">{contract.term.start} to {contract.term.end}</dd>
            <dt>Daily fee</dt><dd className="num">{dailyFeeUsd(contract).toLocaleString("en-US", { style: "currency", currency: "USD" })}</dd>
            <dt>Checks</dt><dd>{contract.venues.cex.length} exchanges, {contract.venues.pools.length} pools{contract.loan ? ", loan sales" : ""}</dd>
          </dl>
          <div style={{ borderTop: "1px solid var(--rule)", paddingTop: 12 }}>
            <div className="small">sha256 of the terms</div>
            <div className="code" style={{ fontSize: 12.5 }}>{hash}</div>
          </div>
          {missing.length > 0 && <p className="small" style={{ margin: 0 }}>Still needed: {missing.join(", ")}.</p>}
          <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
            <button type="button" className="btn btn-ink" disabled={busy || missing.length > 0} onClick={save} style={{ opacity: missing.length ? 0.45 : 1 }}>Open the contract</button>
            <button type="button" className="btn btn-line" onClick={download}>Download as file</button>
          </div>
          {msg && <p className="small" style={{ margin: 0, color: msg.tone === "bad" ? "var(--stamp)" : "var(--ink)" }}>{msg.text}</p>}
          <p className="small" style={{ margin: 0 }}>Opening the contract saves it for the agent on this machine. The agent starts reading the market on its next round, and writes the terms hash on chain when it funds the escrow.</p>
        </div></div>
      </aside>
    </div>
  );
}
