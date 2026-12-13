import Link from "next/link";
import { AppHeader } from "@/components/app/AppHeader";
import { ContractTitle } from "@/components/app/ContractTitle";
import { TableScroll } from "@/components/TableScroll";
import { FundEscrow } from "@/components/app/FundEscrow";
import { VaultActivity } from "@/components/app/VaultActivity";
import { dailyFeeUsd, usdToUnits } from "@earnest/core";
import { fmtDay, fmtTime, viewOr404, short, usd } from "@/lib/data";
import { contractShare, usdc, vaultActivity } from "@/lib/solana";

export const dynamic = "force-dynamic";

export default async function Payouts({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const v = await viewOr404(id);
  const c = v.contract;
  const rows = [...v.settlements].sort((a, b) => b.day.localeCompare(a.day));
  const sample = v.source === "preview";
  const cluster = c.escrow.network === "devnet" ? "?cluster=devnet" : "";
  const custody = c.escrow.custody;
  // One day's fee as the agent pays it: the same conversion settle uses, so these are the exact units that move.
  const dailyUnits = usdToUnits(c, dailyFeeUsd(c));
  // Whose memos count as the vault's own: its key, or for a Squads vault (which never signs) the spending-limit member.
  const signers = custody ? custody.members : [c.escrow.vault];
  const activity = sample ? null : await vaultActivity(c.escrow.vault, c.escrow.network, 50, c.escrow.usdcMint, signers);
  // A Squads vault is made for one contract, so everything in it is that contract's. The keypair vault is shared.
  const own = custody?.kind === "squads";
  const share = activity?.ok ? contractShare(activity.rows, c.id, { ownVault: own }) : null;
  const dailyUsdc = custody ? (Number(custody.dailyLimitUnits) / 1e6).toLocaleString("en-US", { maximumFractionDigits: 6 }) : "";
  return (
    <>
      <AppHeader contractId={c.id} sample={v.source === "preview"} standin={!!v.contract.standin} tab="payouts" />
      <main className="wrap" style={{ paddingBottom: 80 }}>
        <ContractTitle c={c} />
        <dl className="kv" style={{ marginBottom: 36 }}>
          <dt>Escrow vault</dt><dd className="code">{c.escrow.vault}</dd>
          <dt>Custody</dt>
          {custody ? (
            <dd>
              Squads multisig, team and maker {custody.threshold} of 2 (<a className="link" href={`https://explorer.solana.com/address/${custody.multisig}${cluster}`} target="_blank" rel="noreferrer">multisig</a>).
              {" "}The agent can pay at most {dailyUsdc} USDC a day, only to the maker (<a className="link" href={`https://explorer.solana.com/address/${custody.spendingLimit}${cluster}`} target="_blank" rel="noreferrer">spending limit</a>).
            </dd>
          ) : <dd>One key held by the agent{c.escrow.network === "devnet" ? " (devnet)" : ""}</dd>}
          <dt>Pays to</dt><dd className="code">{c.maker.payoutWallet}</dd>
          <dt>One day's fee</dt><dd>{usdc(dailyUnits)} USDC ({dailyUnits.toString()} units)</dd>
          <dt>Token</dt><dd>USDC on Solana {c.escrow.network}, {c.escrow.scale === 1 ? "at full value" : `scaled by ${c.escrow.scale} for the hackathon`}</dd>
          {share && activity?.ok && (
            <>
              <dt>{own ? "This contract's vault" : "This contract's share of the vault"}</dt>
              {activity.rows.some((r) => r.kind === "unchecked")
                ? <dd className="small">Not worked out just now: Solana didn't return every transaction, so some payments or deposits may be missing from the sum. Reload in a minute.</dd>
                : own
                  ? <dd className="small">
                    Funded {usdc(share.funded)}, paid {usdc(share.paid)}, refunded {usdc(share.refunded)}
                    {share.setAside >= 0n ? `, so ${usdc(share.setAside)} USDC is left in it` : ""}
                    {activity.truncated ? `, from the last ${activity.limit} transactions` : ""}. This vault holds this contract's money only.
                  </dd>
                  : <dd className="small">
                    Funded {usdc(share.funded)} by deposits that name it, paid {usdc(share.paid)}, refunded {usdc(share.refunded)}
                    {share.setAside >= 0n ? `, so ${usdc(share.setAside)} USDC is set aside for it` : `, so what it has been paid comes from deposits that don't name it`}
                    {activity.truncated ? `, from the last ${activity.limit} transactions` : ""}. The vault holds the money of every contract that uses it.
                  </dd>}
            </>
          )}
        </dl>
        {rows.length === 0 && <p className="small">No payouts yet. Each day is paid after it closes at 00:00 UTC, so the first one goes out shortly after the contract's first midnight.</p>}
        {rows.length > 0 && (
          <TableScroll label="Payouts, one row per payment">
            <table className="plain">
              <thead><tr><th>Day</th><th>Paid</th><th>Held</th><th>USDC sent</th><th>Memo</th><th>Transaction</th></tr></thead>
              <tbody>
                {rows.map((s) => (
                  <tr key={s.day + s.at}>
                    <td><Link className="link" href={`/app/contracts/${c.id}/${s.day}`}>{fmtDay(s.day, { day: "numeric", month: "short" })}</Link><div className="small">{fmtTime(s.at)}</div></td>
                    <td className="num">{usd(s.payUsd)}</td>
                    <td className="num" style={{ color: s.heldUsd > 0 ? "var(--stamp)" : undefined }}>{usd(s.heldUsd)}</td>
                    <td className="num">{(Number(s.payUnits) / 1e6).toLocaleString("en-US", { maximumFractionDigits: 6 })}</td>
                    <td className="code" style={{ maxWidth: 300, fontSize: 12.5 }}>{s.memo}</td>
                    <td>
                      {s.signature
                        ? <a className="link" href={`https://explorer.solana.com/tx/${s.signature}${cluster}`} target="_blank" rel="noreferrer">{short(s.signature, 6, 6)}</a>
                        : <span className="small">{s.status === "dry_run" ? "Preview, not sent" : s.status === "failed" ? `Failed: ${s.error ?? "unknown"}` : "Pending"}</span>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </TableScroll>
        )}
        <div style={{ display: "flex", flexDirection: "column", gap: 56, marginTop: 64 }}>
          {sample ? (
            <p className="small" style={{ margin: 0, maxWidth: 640 }}>This is the sample contract: its payments are dry runs, and its vault isn't funded, so there is nothing to fund and nothing to read from Solana.</p>
          ) : (
            <>
              {c.retired || c.escrow.network !== "devnet"
                ? <p className="small" style={{ margin: 0, maxWidth: 640 }}>{c.retired ? "This contract was retired, so it no longer takes funding." : "Funding from this page is for devnet escrows only."}</p>
                : <FundEscrow contractId={c.id} dailyUsdc={Number(dailyUnits) / 1e6} />}
              <VaultActivity contractId={c.id} vault={c.escrow.vault} network={c.escrow.network} usdcMint={c.escrow.usdcMint} signers={signers} activity={activity ?? undefined} />
            </>
          )}
        </div>
      </main>
    </>
  );
}
