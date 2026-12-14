import { TableScroll } from "@/components/TableScroll";
import { fmtTime, short } from "@/lib/data";
import { KIND_LABEL, vaultActivity, type VaultActivityResult, type VaultRow } from "@/lib/solana";

function Rows({ rows, network, mark, withContract }: { rows: VaultRow[]; network: string; mark?: boolean; withContract?: boolean }) {
  const cluster = network === "devnet" ? "?cluster=devnet" : "";
  return (
    <tbody>
      {rows.map((r) => (
        <tr key={r.signature}>
          <td style={{ whiteSpace: "nowrap" }}>{r.at ? fmtTime(r.at) : "Not yet confirmed"}</td>
          <td style={{ fontWeight: mark || r.kind === "failed" ? 560 : undefined, color: mark ? "var(--stamp)" : undefined }}>{KIND_LABEL[r.kind]}</td>
          {withContract && <td className="code">{r.contractId ?? "None"}</td>}
          <td>{r.detail}</td>
          <td><a className="link" style={{ display: "inline-flex", alignItems: "center", minHeight: 44 }} href={`https://explorer.solana.com/tx/${r.signature}${cluster}`} target="_blank" rel="noreferrer">{short(r.signature, 6, 6)}</a></td>
        </tr>
      ))}
    </tbody>
  );
}

const Head = ({ contract }: { contract?: boolean }) => (
  <thead><tr><th>Time</th><th>What it is</th>{contract && <th>Contract</th>}<th>Detail</th><th>Transaction</th></tr></thead>
);

/**
 * Everything the vault did on Solana lately, read from the chain and sorted by what its memo says, and by who wrote it.
 * Pass `activity` when the page has read it already (it needs the same rows); otherwise this reads it.
 * `signers` are the keys whose memos count as the vault's own: the vault itself, or a Squads vault's spending-limit members.
 */
export async function VaultActivity(
  { contractId, vault, network, usdcMint, signers, activity }:
  { contractId: string; vault: string; network: "devnet" | "mainnet-beta"; usdcMint?: string; signers?: string[]; activity?: VaultActivityResult },
) {
  const res = activity ?? await vaultActivity(vault, network, 50, usdcMint, signers);
  return (
    <section aria-labelledby="vault-h" style={{ display: "flex", flexDirection: "column", gap: 14 }}>
      <h2 id="vault-h" className="h3">On the chain</h2>
      <p className="small" style={{ margin: 0, maxWidth: 640 }}>
        The vault's last 50 transactions, read from Solana and sorted by their memo. Every payment out of the vault should carry an Earnest memo that names its contract and day, written by the vault itself. Anyone can attach a memo to a transfer, so a memo someone else wrote is listed apart. A transaction without a memo is sorted by whether it moved USDC in or out.
      </p>
      {!res.ok && <p style={{ margin: 0, fontSize: 15 }}>Couldn't read the vault from Solana just now. Reload in a minute, or <a className="link" href={`https://explorer.solana.com/address/${vault}${network === "devnet" ? "?cluster=devnet" : ""}`} target="_blank" rel="noreferrer">open the vault on Solana Explorer</a>.</p>}
      {res.ok && res.rows.length === 0 && <p style={{ margin: 0, fontSize: 15 }}>The vault has no transactions yet. Funding it is the first.</p>}
      {res.ok && res.rows.length > 0 && <Body rows={res.rows} contractId={contractId} network={network} />}
    </section>
  );
}

function Body({ rows, contractId, network }: { rows: VaultRow[]; contractId: string; network: string }) {
  const mine = rows.filter((r) => r.contractId === contractId);
  // A memo someone else wrote on a transaction that took USDC out of the vault (or whose USDC change is unknown) is as unexplained as one with no memo.
  const leaked = (r: VaultRow) => r.kind === "foreign" && (r.vaultUnits === null || BigInt(r.vaultUnits) < 0n);
  const unexplained = rows.filter((r) => r.kind === "nomemo" || leaked(r));
  const unchecked = rows.filter((r) => r.kind === "unchecked");
  const harmless = rows.filter((r) => r.kind === "deposit" || r.kind === "other" || (r.kind === "foreign" && !leaked(r)));
  const others = rows.filter((r) => r.contractId !== contractId && r.kind !== "nomemo" && r.kind !== "unchecked" && !unexplained.includes(r) && !harmless.includes(r));
  return (
    <>
      <h3 style={{ margin: "10px 0 0", fontSize: 16, fontWeight: 560 }}>{contractId}</h3>
      {mine.length === 0
        ? <p className="small" style={{ margin: 0 }}>Nothing in the vault's last 50 transactions names this contract yet.</p>
        : <TableScroll label={`Vault transactions for ${contractId}`}><table className="plain"><Head /><Rows rows={mine} network={network} /></table></TableScroll>}

      <h3 style={{ margin: "18px 0 0", fontSize: 16, fontWeight: 560 }}>USDC out of the vault that Earnest didn&rsquo;t write</h3>
      {unexplained.length === 0
        ? <p className="small" style={{ margin: 0 }}>None. No transaction in this list took USDC out without an Earnest memo written by the vault.</p>
        : <>
            <p style={{ margin: 0, fontSize: 15 }}>These have no Earnest memo from the vault, so nothing it wrote says what they were for. Where one took USDC out of the vault, that money is unexplained.</p>
            <TableScroll label="Vault transactions that took USDC out without an Earnest memo from the vault"><table className="plain"><Head /><Rows rows={unexplained} network={network} mark /></table></TableScroll>
          </>}

      {unchecked.length > 0 && (
        <>
          <h3 style={{ margin: "18px 0 0", fontSize: 16, fontWeight: 560 }}>Transactions that couldn't be read</h3>
          <p style={{ margin: 0, fontSize: 15, maxWidth: 640 }}>
            {unchecked.length === 1 ? "This transaction carries" : "These transactions carry"} a memo that looks like Earnest's, but Solana didn't return {unchecked.length === 1 ? "it" : "them"} just now. Who wrote the memo, and which way the USDC went, are unknown, so {unchecked.length === 1 ? "it isn't" : "they aren't"} counted as a payment. Reload in a minute.
          </p>
          <TableScroll label="Vault transactions that couldn't be read"><table className="plain"><Head /><Rows rows={unchecked} network={network} /></table></TableScroll>
        </>
      )}

      {harmless.length > 0 && (
        <>
          <h3 style={{ margin: "18px 0 0", fontSize: 16, fontWeight: 560 }}>Other transactions</h3>
          <p className="small" style={{ margin: 0, maxWidth: 640 }}>Plain deposits, such as someone funding the vault, transactions that left its USDC alone, and memos written by someone other than the vault. None of them took money out, and none of them counts as a payment.</p>
          <TableScroll label="Vault deposits, other transactions and memos written by someone else"><table className="plain"><Head /><Rows rows={harmless} network={network} /></table></TableScroll>
        </>
      )}

      <details style={{ marginTop: 14 }}>
        <summary style={{ cursor: "pointer", minHeight: 44, display: "flex", alignItems: "center", fontSize: 15, fontWeight: 540 }}>
          Other contracts sharing this vault: {others.length} {others.length === 1 ? "transaction" : "transactions"}
        </summary>
        {others.length === 0
          ? <p className="small" style={{ margin: "6px 0 0" }}>No other contract appears in the last 50 transactions.</p>
          : <TableScroll label="Vault transactions for other contracts"><table className="plain"><Head contract /><Rows rows={others} network={network} withContract /></table></TableScroll>}
      </details>
    </>
  );
}
