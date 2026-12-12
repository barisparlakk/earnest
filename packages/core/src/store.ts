/**
 * File store shared by the agent (writer) and the web app (reader).
 *
 *   <dir>/contracts/<id>.json
 *   <dir>/<id>/samples.jsonl | events.jsonl | trades.jsonl | explanations.jsonl
 *            | founder.jsonl | calls.jsonl | settlements.jsonl
 *
 * Node only. Import from "@earnest/core/store".
 */
import { appendFileSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type {
  CallRecord, Contract, FounderDecision, LiquidityEvent, MakerExplanation, Sample, Settlement, WalletTrade,
} from "./types";

export type Stream = "samples" | "events" | "trades" | "explanations" | "founder" | "calls" | "settlements";

export interface StoreData {
  contract: Contract;
  samples: Sample[];
  events: LiquidityEvent[];
  trades: WalletTrade[];
  explanations: MakerExplanation[];
  founder: FounderDecision[];
  calls: CallRecord[];
  settlements: Settlement[];
}

export class Store {
  constructor(readonly dir: string) {}

  private contractPath(id: string) { return join(this.dir, "contracts", `${id}.json`); }
  private streamPath(id: string, s: Stream) { return join(this.dir, id, `${s}.jsonl`); }

  listContracts(): Contract[] {
    const d = join(this.dir, "contracts");
    if (!existsSync(d)) return [];
    return readdirSync(d).filter((f) => f.endsWith(".json")).sort()
      .map((f) => JSON.parse(readFileSync(join(d, f), "utf8")) as Contract);
  }

  getContract(id: string): Contract | null {
    const p = this.contractPath(id);
    return existsSync(p) ? (JSON.parse(readFileSync(p, "utf8")) as Contract) : null;
  }

  saveContract(c: Contract) {
    mkdirSync(join(this.dir, "contracts"), { recursive: true });
    writeFileSync(this.contractPath(c.id), JSON.stringify(c, null, 2) + "\n");
  }

  read<T>(id: string, s: Stream): T[] {
    const p = this.streamPath(id, s);
    if (!existsSync(p)) return [];
    const out: T[] = [];
    for (const line of readFileSync(p, "utf8").split("\n")) {
      if (!line.trim()) continue;
      try { out.push(JSON.parse(line) as T); } catch { /* skip a torn last line */ }
    }
    return out;
  }

  append<T>(id: string, s: Stream, rows: T | T[]) {
    const list = Array.isArray(rows) ? rows : [rows];
    if (!list.length) return;
    mkdirSync(join(this.dir, id), { recursive: true });
    appendFileSync(this.streamPath(id, s), list.map((r) => JSON.stringify(r)).join("\n") + "\n");
  }

  /** Replace a whole stream (used for dedup of events and trades). */
  rewrite<T>(id: string, s: Stream, rows: T[]) {
    mkdirSync(join(this.dir, id), { recursive: true });
    writeFileSync(this.streamPath(id, s), rows.map((r) => JSON.stringify(r)).join("\n") + (rows.length ? "\n" : ""));
  }

  load(id: string): StoreData | null {
    const contract = this.getContract(id);
    if (!contract) return null;
    return {
      contract,
      samples: this.read<Sample>(id, "samples"),
      events: this.read<LiquidityEvent>(id, "events"),
      trades: this.read<WalletTrade>(id, "trades"),
      explanations: this.read<MakerExplanation>(id, "explanations"),
      founder: this.read<FounderDecision>(id, "founder"),
      calls: this.read<CallRecord>(id, "calls"),
      settlements: this.read<Settlement>(id, "settlements"),
    };
  }
}
