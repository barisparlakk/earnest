import type { Contract } from "@earnest/core";

/** Who holds a contract's money, in one sentence or two, with links to the multisig and the spending limit. */
export function Custody({ c }: { c: Contract }) {
  const custody = c.escrow.custody;
  const cluster = c.escrow.network === "devnet" ? "?cluster=devnet" : "";
  if (!custody) return <>One key held by the agent{c.escrow.network === "devnet" ? " (devnet)" : ""}</>;
  const daily = (Number(custody.dailyLimitUnits) / 1e6).toLocaleString("en-US", { maximumFractionDigits: 6 });
  // Stand-ins have no team or maker of their own, so their members are keys derived from the agent's key
  // (apps/agent/src/custody.ts, standinMemberKeys). Saying so keeps "2 of 2" from reading as two outside parties.
  const derived = custody.standinMembers ?? !!c.standin;
  return (
    <>
      Squads multisig, team and maker {custody.threshold} of 2 (<a className="link" href={`https://explorer.solana.com/address/${custody.multisig}${cluster}`} target="_blank" rel="noreferrer">multisig</a>).
      {" "}The agent can pay at most {daily} USDC a day, only to the maker (<a className="link" href={`https://explorer.solana.com/address/${custody.spendingLimit}${cluster}`} target="_blank" rel="noreferrer">spending limit</a>).
      {derived && <>{" "}In this stand-in both members are keys derived from the agent&rsquo;s own key, so the agent holds every vote here. A real team and maker each join with their own wallet.</>}
    </>
  );
}
