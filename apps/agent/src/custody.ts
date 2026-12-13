import { createHash } from "node:crypto";
import { Keypair } from "@solana/web3.js";
import type { Contract } from "@earnest/core";
import { isSquads } from "./squads";

/**
 * Which custody a contract's money is in when its escrow opens, and the pieces the CLI needs to set it up.
 * Squads is the default: a contract opens on its own Squads vault, a 2 of 2 multisig of the team and the maker
 * with a daily spending limit for the agent. The shared vault (one key the agent holds, for every contract) is
 * still there, but only when asked for by name.
 */

/** Why `escrow open` won't write a contract's terms yet, or null when it may. */
export function openRefusal(c: Contract, o: { sharedVault: boolean }): string | null {
  if (isSquads(c) || o.sharedVault) return null;
  return [
    `${c.id} has no Squads custody yet, so its money would sit in the shared vault, one key the agent holds for every contract.`,
    `Set up its own Squads vault first: pnpm earnest escrow squads ${c.id} --standin (or --team-key <file> --maker-key <file>).`,
    `To open it on the shared vault anyway, run: pnpm earnest escrow open ${c.id} --shared-vault`,
  ].join("\n");
}

/**
 * The team's and the maker's member keys for a stand-in contract, derived from the agent's key and the contract id.
 * Nothing is written to disk and the same keys come back on every run, so a workflow can set up and later refund a
 * stand-in's multisig from the one secret it already has. They are stand-ins' keys on devnet: whoever holds the agent's
 * key holds these too, so they show how the custody works, not who controls it. A real team and maker create the
 * multisig and approve in the Squads app with their own wallets.
 */
export function standinMemberKeys(agentSecret: Uint8Array, contractId: string): { team: Keypair; maker: Keypair } {
  const seed = (role: "team" | "maker") =>
    createHash("sha256").update(`earnest:v1 standin ${role} ${contractId}\n`).update(agentSecret).digest();
  return { team: Keypair.fromSeed(seed("team")), maker: Keypair.fromSeed(seed("maker")) };
}

/** USDC as the funding memo writes it: up to six decimals, no trailing zeros. 20 is "20", 1.5 is "1.5". */
export function usdcText(units: bigint): string {
  const whole = units / 1_000_000n;
  const frac = (units % 1_000_000n).toString().padStart(6, "0").replace(/0+$/, "");
  return frac ? `${whole}.${frac}` : `${whole}`;
}

/** The memo that goes with a deposit, so the site counts it toward this contract: `earnest:v1 <id> fund <n>usdc`. */
export const fundMemo = (contractId: string, units: bigint) => `earnest:v1 ${contractId} fund ${usdcText(units)}usdc`;

/** An amount of USDC typed on the command line, in base units. Throws on anything that isn't a positive amount with at most six decimals. */
export function parseUsdc(raw: string | undefined): bigint {
  if (!raw || !/^\d{1,9}(\.\d{1,6})?$/.test(raw)) throw new Error(`"${raw ?? ""}" isn't an amount of USDC. Write it like 25 or 1.5.`);
  const [w, f = ""] = raw.split(".");
  const units = BigInt(w) * 1_000_000n + BigInt(f.padEnd(6, "0"));
  if (units <= 0n) throw new Error("The amount must be above zero.");
  return units;
}
