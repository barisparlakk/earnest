/** Earnest domain types. Everything the agent records, judges and pays is described here. */

export type Iso = string; // ISO-8601 UTC timestamp
export type Day = string; // YYYY-MM-DD (UTC)

export interface CexVenueKpi {
  /** CoinGecko exchange identifier, e.g. "gate" */
  exchangeId: string;
  exchangeName: string;
  /** Quote symbol to match, e.g. "USDT". Optional: the deepest matching ticker is used. */
  target?: string;
  /** Contracted maximum bid-ask spread, in percent (1.5 = 1.5%). */
  maxSpreadPct: number;
  /** Contracted minimum cost to move the price 2% (each side), in USD. */
  minDepthUsd: number;
}

export interface PoolKpi {
  /** Solana pool address (PumpSwap or Meteora DAMM v2, where CoinGecko attributes liquidity events to wallets). */
  address: string;
  dex: string;
  name?: string;
  /** Contracted minimum liquidity that the maker's own wallets keep in this pool, in USD. */
  minMakerLiquidityUsd: number;
}

/** A new version of a contract's venue limits from one day on. Venues stay the same; only their limits change. */
export interface TermsAmendment {
  /** 2 for the first amendment: version 1 is the terms the contract opened with. */
  version: number;
  /** First day judged under this version. */
  from: Day;
  /** Why the limits changed, in a sentence. */
  reason: string;
  venues: { cex: CexVenueKpi[]; pools: PoolKpi[] };
  /** When the amendment was written. */
  at: Iso;
  /** The transaction whose memo carries this version's terms hash. */
  tx?: string;
}

export interface Contract {
  id: string; // EAR-0001
  label: string;
  /** True for the illustration contract. Shown everywhere as "Sample contract". */
  sample: boolean;
  /** A real token and pool, with its largest liquidity provider playing the maker, until a client's own arrive. */
  standin?: boolean;
  /**
   * Set when a contract stops before its term ends, for example a stand-in replaced by another. Days from `from`
   * on aren't read, judged or paid; earlier days keep their record and are still settled. Not part of the terms.
   */
  retired?: { from: Day; reason: string };
  /**
   * Later versions of the venue limits, each in force from the start of its `from` day (UTC). Days before keep the
   * limits they were judged by. On a contract whose terms are on chain, an amendment counts only once its own hash is
   * on chain too (`tx`). Not part of the terms hash of the version before it.
   */
  amendments?: TermsAmendment[];
  createdAt: Iso;
  token: { symbol: string; name: string; mint: string; coingeckoId?: string; decimals?: number; imageUrl?: string };
  team: { name: string; founderName: string; refundWallet?: string; founderWallet?: string };
  maker: { name: string; deskContact: string; wallets: string[]; payoutWallet: string };
  term: { start: Day; end: Day; monthlyFeeUsd: number };
  venues: { cex: CexVenueKpi[]; pools: PoolKpi[] };
  /** Tokens lent to the maker, and how many it may sell net per day. */
  loan?: { amount: number; maxNetSellPerDay: number };
  /** Weights of the three KPI families. They are normalised over the families that have venues. */
  weights: { spread: number; depth: number; pool: number };
  rules: {
    /** Hours per month the maker may claim for announced maintenance or rebalancing. */
    graceHoursPerMonth: number;
    /** Holding back more than this share of a day's fee needs the founder's approval. */
    founderApprovalHoldPct: number;
    /** A 1h drop of SOL or BTC at least this large counts as a market-wide crash. */
    marketCrashPct: number;
    /** A venue whose last trade is older than this is treated as down (exchange outage). */
    staleMinutes: number;
    /** Minutes either side of the hour inside which samples count as "on the hour" for the gaming check. */
    edgeMinutes: number;
  };
  escrow: {
    network: "devnet" | "mainnet-beta";
    usdcMint: string;
    vault: string; // vault authority public key
    /** On-chain units per contract USD. Devnet runs scaled down (0.001 = $1,000 becomes 1 USDC). */
    scale: number;
    /** The transaction whose memo carries the terms hash, once `escrow open` has run. Not part of the terms. */
    termsTx?: string;
    /**
     * Custody in a Squads v4 multisig instead of one key held by the agent, the default for new contracts. `vault` is then the multisig's
     * vault PDA, which holds the USDC. The team and the maker are the only voting members (`threshold` of them
     * must approve any change); the agent can only pay through a spending limit: at most `dailyLimitUnits` a day,
     * only to the maker's payout wallet. Absent means the keypair vault. Not part of the terms hash: the vault
     * address in the terms is derived from the multisig.
     */
    custody?: {
      kind: "squads";
      multisig: string;
      vaultIndex: number;
      /** The spending limit account the agent pays through. */
      spendingLimit: string;
      /** Keys allowed to spend through the limit: the agent's key. They hold no vote in the multisig. */
      members: string[];
      /** Approvals the multisig's voting members need for anything beyond the limit. */
      threshold: number;
      /** On-chain units the limit allows per day. */
      dailyLimitUnits: string;
      /** Both voting members are stand-in keys derived from the agent's key, so the agent holds every vote. */
      standinMembers?: boolean;
    };
  };
}

export interface CexReading {
  exchangeId: string;
  found: boolean;
  spreadPct: number | null;
  depthUpUsd: number | null;
  depthDownUsd: number | null;
  isStale: boolean;
  isAnomaly: boolean;
  lastTradedAt: Iso | null;
  /** When CoinGecko last fetched this ticker from the exchange. Missing in readings taken before 12 Dec 2026. */
  lastFetchAt?: Iso | null;
  volumeUsd: number | null;
  priceUsd: number | null;
}

export interface PoolReading {
  address: string;
  reserveUsd: number | null;
  priceUsd: number | null;
  /** Value of the liquidity the maker's wallets have net-added to this pool, at this sample's prices. */
  makerLiquidityUsd: number | null;
  makerShare: number | null;
}

export interface MarketReading {
  solChange1hPct: number | null;
  btcChange1hPct: number | null;
  tokenChange1hPct: number | null;
}

export interface Sample {
  id: string;
  contractId: string;
  t: Iso;
  cex: CexReading[];
  pools: PoolReading[];
  market: MarketReading;
  /** "live" = recorded from CoinGecko; "preview" = synthetic data for the UI before recording starts. */
  source: "live" | "preview";
  /** sha256 of canonicalJson of the trimmed raw CoinGecko calls kept in the "raw" stream for this sample (live only). */
  rawDigest?: string;
}

/** One CoinGecko call as kept behind a reading: the request and only the part of the answer the reading used. */
export interface RawCall { path: string; params: Record<string, string>; body: unknown }

/** The raw record for one reading. sample.rawDigest is the sha256 of canonicalJson(calls). */
export interface RawRecord { id: string; contractId: string; t: Iso; calls: RawCall[] }

export interface LiquidityEvent {
  id: string;
  pool: string;
  t: Iso;
  kind: "add" | "remove";
  wallet: string;
  txHash: string;
  baseAmount: number;
  quoteAmount: number;
  basePriceUsd: number;
  quotePriceUsd: number;
  volumeUsd: number;
}

export interface WalletTrade {
  id: string;
  wallet: string;
  t: Iso;
  txHash: string;
  pool: string;
  /** Tokens of the contract's token that left the wallet (sold) or arrived (bought). */
  side: "sell" | "buy";
  tokenAmount: number;
  volumeUsd: number;
}

export type Component = "spread" | "depth" | "pool";
export type HourStatus = "met" | "missed" | "excused" | "nodata";

export interface HourCell {
  hour: number; // 0-23 UTC
  component: Component;
  venue: string; // exchangeId or pool address
  status: HourStatus;
  samples: number;
  metSamples: number;
  /** Median of the measured value over the hour (spread %, min side depth USD or maker liquidity USD). */
  value: number | null;
  threshold: number;
  reason?: string;
}

export type FindingKind =
  | "market_crash"
  | "exchange_outage"
  | "agent_offline"
  | "snapshot_gaming"
  | "anomalous_ticker"
  | "missing_ticker"
  | "stale_ticker"
  | "loan_sale"
  | "maker_trades"
  | "token_move"
  | "breach"
  | "explanation_accepted"
  | "explanation_rejected"
  | "founder_decision";

export interface Finding {
  kind: FindingKind;
  severity: "info" | "warn" | "serious";
  title: string;
  detail: string;
  hours?: number[];
  venue?: string;
  evidence?: Record<string, unknown>;
}

export interface Breach {
  id: string; // contractId:day:component:venue:fromHour
  contractId: string;
  day: Day;
  component: Component;
  venue: string;
  venueName: string;
  fromHour: number;
  toHour: number; // inclusive
  hours: number;
  worstValue: number | null;
  threshold: number;
}

export type ExplanationCategory = "exchange_outage" | "market_move" | "maintenance" | "mistake" | "other";

export interface MakerExplanation {
  id: string;
  contractId: string;
  breachId: string;
  day: Day;
  at: Iso;
  category: ExplanationCategory;
  fromHour: number;
  toHour: number;
  venue?: string;
  statement: string;
  callId?: string;
  /** Set when the maker signed the explanation with a wallet: the address, the ed25519 signature (base64) and the exact text signed. */
  signer?: string;
  signature?: string;
  message?: string;
}

export type FounderChoice = "approve_hold" | "release_full" | "release_pct";

export interface FounderDecision {
  id: string;
  contractId: string;
  day: Day;
  at: Iso;
  choice: FounderChoice;
  releasePct?: number;
  statement: string;
  callId?: string;
  /** Set when the founder signed the decision with a wallet: the address, the ed25519 signature (base64) and the exact text signed. */
  signer?: string;
  signature?: string;
  message?: string;
}

export interface ComponentScore {
  component: Component;
  weight: number;
  met: number;
  excused: number;
  missed: number;
  score: number; // 0..1
}

export type DayStatus = "open" | "ready" | "awaiting_founder" | "settled";

export interface DayJudgment {
  contractId: string;
  day: Day;
  dailyFeeUsd: number;
  cells: HourCell[];
  components: ComponentScore[];
  findings: Finding[];
  breaches: Breach[];
  explanations: MakerExplanation[];
  founder?: FounderDecision;
  score: number; // 0..1, before founder override
  payUsd: number; // final, after founder override
  heldUsd: number;
  status: DayStatus;
  needsFounder: boolean;
  graceHoursUsed: number;
  sampleCount: number;
  /** Contract hours of the day that have ended, and how many of them Earnest has readings for. */
  coverage: { hours: number; recorded: number };
  source: "live" | "preview" | "mixed";
}

export interface Settlement {
  contractId: string;
  day: Day;
  at: Iso;
  evidenceSha256: string;
  /** Total paid for this day so far, including this transaction. */
  payUsd: number;
  heldUsd: number;
  /** On-chain base units sent in this transaction (string for bigint). */
  payUnits: string;
  /** daily: the day's first payment. release: money the founder released after the day was paid. */
  kind?: "daily" | "release";
  memo: string;
  signature?: string;
  network: "devnet" | "mainnet-beta";
  status: "pending" | "confirmed" | "failed" | "dry_run";
  error?: string;
}

/**
 * The exact evidence a payment's memo hashes, saved before the money moves. Later rows (a liquidity event
 * indexed late, a rule fixed in code) change what the ledger would compute today, never what was paid on.
 */
export interface FrozenEvidence {
  /** The sha256, which is also the row's key. */
  id: string;
  contractId: string;
  day: Day;
  at: Iso;
  sha256: string;
  canonical: string;
}

export interface CallRecord {
  id: string;
  kind: "maker" | "founder";
  contractId: string;
  day: Day;
  breachId?: string;
  startedAt: Iso;
  endedAt?: Iso;
  conversationId?: string;
  transcript: { role: "agent" | "user"; text: string; at: Iso }[];
  outcome?: string;
}
