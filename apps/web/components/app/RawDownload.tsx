/**
 * The raw CoinGecko answers behind one day's readings. The link is a plain download from the API route, so it
 * works without scripts. The sentences tell a checker what to hash, and from when this day's answers are kept.
 * `keptFrom` is set when the answers start after the day's first reading.
 */
export function RawDownload({ contractId, day, keptFrom }: { contractId: string; day: string; keptFrom?: string | null }) {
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
      {keptFrom && (
        <p className="small" style={{ margin: 0, maxWidth: "62ch" }}>
          Answers are kept from {new Date(keptFrom).toLocaleTimeString("en-GB", { timeZone: "UTC", hour: "2-digit", minute: "2-digit" })} UTC on this day; earlier readings carry only their digest.
        </p>
      )}
      <p className="small" style={{ margin: 0, maxWidth: "62ch" }}>
        Each reading&rsquo;s rawDigest in the evidence is the sha256 of its entry&rsquo;s calls, written as canonical JSON with sorted keys and no spaces.
        Numbers are written the way JavaScript writes them (a very small one comes out as 9.16882e-7), so hash with number formatting
        that matches JSON.stringify. A check in Python that uses json.dumps writes some numbers differently and gets another digest.
      </p>
      <p className="small" style={{ margin: 0, maxWidth: "62ch" }}>
        Data provided by{" "}
        <a className="link" href="https://www.coingecko.com/en/api/?utm_source=earnest&utm_medium=referral" target="_blank" rel="noopener">CoinGecko</a>.
        The download is kept so this contract&rsquo;s readings can be checked; it is not a data feed, and any other use falls under CoinGecko&rsquo;s API terms.
      </p>
    </div>
  );
}
