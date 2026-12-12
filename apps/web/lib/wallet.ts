"use client";

/**
 * The browser wallet, as injected by Phantom, Solflare or Backpack. Earnest only asks it to connect, sign a
 * message, or sign and send a transaction it shows first. No wallet library: the injected API is enough.
 */
export interface InjectedWallet {
  publicKey: { toBase58(): string } | null;
  connect(): Promise<{ publicKey: { toBase58(): string } }>;
  signMessage(message: Uint8Array, display?: "utf8"): Promise<{ signature: Uint8Array } | Uint8Array>;
  signAndSendTransaction?(tx: unknown): Promise<{ signature: string }>;
  signTransaction?<T>(tx: T): Promise<T>;
}

type W = Window & {
  phantom?: { solana?: InjectedWallet & { isPhantom?: boolean } };
  solflare?: InjectedWallet & { isSolflare?: boolean };
  backpack?: InjectedWallet;
  solana?: InjectedWallet;
};

/** The first wallet the browser offers, with its name, or null when there is none. */
export function findWallet(): { name: string; wallet: InjectedWallet } | null {
  if (typeof window === "undefined") return null;
  const w = window as W;
  if (w.phantom?.solana) return { name: "Phantom", wallet: w.phantom.solana };
  if (w.solflare) return { name: "Solflare", wallet: w.solflare };
  if (w.backpack) return { name: "Backpack", wallet: w.backpack };
  if (w.solana) return { name: "your wallet", wallet: w.solana };
  return null;
}

/** Connects, signs `message` as UTF-8 text, and returns the signer's address and the signature in base64. */
export async function signText(message: string): Promise<{ signer: string; signature: string; walletName: string }> {
  const found = findWallet();
  if (!found) throw new Error("No Solana wallet found in this browser. Install Phantom or Solflare and reload.");
  const { publicKey } = await found.wallet.connect();
  const out = await found.wallet.signMessage(new TextEncoder().encode(message), "utf8");
  const sig = out instanceof Uint8Array ? out : out.signature;
  return { signer: publicKey.toBase58(), signature: btoa(String.fromCharCode(...sig)), walletName: found.name };
}
