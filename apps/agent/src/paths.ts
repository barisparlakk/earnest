import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { Keypair } from "@solana/web3.js";

export const ROOT = path.resolve(import.meta.dirname, "../../..");
export const DATA_DIR = process.env.EARNEST_DATA_DIR ?? path.join(ROOT, "data");
export const KEYS_DIR = path.join(ROOT, "keys");
export const ENV_FILE = path.join(ROOT, ".env");
export const VAULT_FILE = path.join(KEYS_DIR, "vault.json");

export function loadKeypair(file: string): Keypair | null {
  if (!existsSync(file)) return null;
  return Keypair.fromSecretKey(Uint8Array.from(JSON.parse(readFileSync(file, "utf8")) as number[]));
}

export const log = (...a: unknown[]) => console.log(new Date().toISOString().slice(11, 19), ...a);
