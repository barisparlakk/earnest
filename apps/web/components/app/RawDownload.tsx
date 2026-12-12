/**
 * The raw CoinGecko answers behind one day's readings. The link is a plain download from the API route, so it
 * works without scripts. The sentence tells a checker what to hash.
 */
export function RawDownload({ contractId, day }: { contractId: string; day: string }) {
  return (
    <div>
      <a
        className="link"
        href={`/api/contracts/${encodeURIComponent(contractId)}/raw/${day}`}
        download={`earnest-${contractId}-${day}-coingecko.json`}
        style={{ display: "inline-flex", alignItems: "center", minHeight: 44 }}
      >
        Download CoinGecko&rsquo;s responses for this day (JSON)
      </a>
      <p className="small" style={{ margin: 0, maxWidth: "62ch" }}>
        Each reading&rsquo;s rawDigest in the evidence is the sha256 of its entry&rsquo;s calls, written as canonical JSON with sorted keys and no spaces.
        {day === "2026-12-13" ? " Readings taken on 13 December before the agent was updated to keep these answers carry only their digest, so they have no entry here." : ""}
      </p>
    </div>
  );
}
