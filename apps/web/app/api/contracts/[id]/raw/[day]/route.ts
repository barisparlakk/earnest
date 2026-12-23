import { sampleContract, type RawRecord } from "@earnest/core";
import { openStore } from "@earnest/core/store";
import { DATA_DIR } from "@/lib/data";
import { NO_CONTRACT, bad } from "@/lib/write";

/** A day of readings is about 200 to 300 rows; this is a ceiling, not a page size. */
const MAX_ROWS = 2000;

/** CoinGecko's attribution travels with its answers, and so does what the download is for. */
const ATTRIBUTION = "Data provided by CoinGecko (https://www.coingecko.com/en/api/)";
const USE = "Kept so this contract's readings can be checked against their rawDigest. Not a data feed: any other use is subject to CoinGecko's API terms.";

/**
 * The CoinGecko responses behind one day's readings, as a JSON download. Each entry is what the reading kept of
 * CoinGecko's answers, and its rawDigest in the day's evidence is the sha256 of canonicalJson(entry.calls).
 */
export async function GET(_req: Request, { params }: { params: Promise<{ id: string; day: string }> }) {
  const { id, day } = await params;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || Number.isNaN(Date.parse(`${day}T00:00:00Z`))) return bad("The day should look like 2026-12-09");

  if (!/^[A-Za-z0-9_-]{1,40}$/.test(id)) return bad(NO_CONTRACT, 404);
  let body: unknown;
  // A day's file is large and stops changing soon after the day ends: from then on the CDN hands it out, for a day at a time.
  let cache = "no-store";
  if (id === sampleContract().id) {
    body = { note: "The sample contract is generated data; it has no CoinGecko responses.", records: [] };
  } else {
    const store = openStore(DATA_DIR);
    if (!(await store.getContract(id))) return bad(NO_CONTRACT, 404);
    const rows = (await store.readDay<RawRecord>(id, "raw", day)).sort((a, b) => a.t.localeCompare(b.t));
    if (rows.length && Date.now() > Date.parse(`${day}T00:00:00Z`) + 25 * 3_600_000) cache = "public, max-age=0, s-maxage=86400";
    body = {
      contractId: id, day, source: "CoinGecko API", attribution: ATTRIBUTION, use: USE, readings: rows.slice(0, MAX_ROWS).length,
      ...(rows.length > MAX_ROWS ? { truncated: `Showing the first ${MAX_ROWS} of ${rows.length} readings.` } : {}),
      ...(rows.length === 0 ? { note: "No raw responses are kept for this day. They are kept with every reading from 22:39 UTC on 12 December 2026 on; earlier readings carry only their rawDigest." } : {}),
      records: rows.slice(0, MAX_ROWS),
    };
  }
  return new Response(JSON.stringify(body) + "\n", {
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Content-Disposition": `attachment; filename="earnest-${id.replace(/[^\w.-]/g, "_")}-${day}-coingecko.json"`,
      "Cache-Control": cache,
    },
  });
}
