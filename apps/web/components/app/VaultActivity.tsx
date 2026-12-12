import { TableScroll } from "@/components/TableScroll";
import { fmtTime, short } from "@/lib/data";
import { KIND_LABEL, vaultActivity, type VaultRow } from "@/lib/solana";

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

/** Everything the vault did on Solana lately, read from the chain and sorted by what its memo says. */
export async function VaultActivity({ contractId, vault, network }: { contractId: string; vault: string; network: "devnet" | "mainnet-beta" }) {
  const res = await vaultActivity(vault, network, 50);
  return (
    <section aria-labelledby="vault-h" style={{ display: "flex", flexDirection: "column", gap: 14 }}>
      <h2 id="vault-h" className="h3">On the chain</h2>
      <p className="small" style={{ margin: 0, maxWidth: 640 }}>
        The vault's last 50 transactions, read from Solana and sorted by their memo. Every payment out of the vault should carry an Earnest memo that names its contract and day.
      </p>
      {!res.ok && <p style={{ margin: 0, fontSize: 15 }}>Couldn't read the vault from Solana just now. Reload in a minute, or <a className="link" href={`https://explorer.solana.com/address/${vault}${network === "devnet" ? "?cluster=devnet" : ""}`} target="_blank" rel="noreferrer">open the vault on Solana Explorer</a>.</p>}
      {res.ok && res.rows.length === 0 && <p style={{ margin: 0, fontSize: 15 }}>The vault has no transactions yet. Funding it is the first.</p>}
      {res.ok && res.rows.length > 0 && <Body rows={res.rows} contractId={contractId} network={network} />}
    </section>
  );
}

function Body({ rows, contractId, network }: { rows: VaultRow[]; contractId: string; network: string }) {
  const mine = rows.filter((r) => r.contractId === contractId);
  const unexplained = rows.filter((r) => r.kind === "nomemo");
  const others = rows.filter((r) => r.contractId !== contractId && r.kind !== "nomemo");
  return (
    <>
      <h3 style={{ margin: "10px 0 0", fontSize: 16, fontWeight: 560 }}>{contractId}</h3>
      {mine.length === 0
        ? <p className="small" style={{ margin: 0 }}>Nothing in the vault's last 50 transactions names this contract yet.</p>
        : <TableScroll label={`Vault transactions for ${contractId}`}><table className="plain"><Head /><Rows rows={mine} network={network} /></table></TableScroll>}

      <h3 style={{ margin: "18px 0 0", fontSize: 16, fontWeight: 560 }}>Transactions with no Earnest memo</h3>
      {unexplained.length === 0
        ? <p className="small" style={{ margin: 0 }}>None. Every transaction in this list carries an Earnest memo.</p>
        : <>
            <p style={{ margin: 0, fontSize: 15 }}>These have no Earnest memo, so nothing says what they were for. If one moved money out, it is unexplained.</p>
            <TableScroll label="Vault transactions without an Earnest memo"><table className="plain"><Head /><Rows rows={unexplained} network={network} mark /></table></TableScroll>
          </>}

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
