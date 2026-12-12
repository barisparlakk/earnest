/**
 * Coingecko attribution, as its brand guide asks: the official combination mark, linked to the API,
 * next to the data it supplied. Sample contracts are generated, so they say where live data comes from
 * instead of crediting Coingecko for numbers it never served.
 */
const HREF = "https://www.coingecko.com/en/api/?utm_source=earnest&utm_medium=referral";

export function CoinGeckoCredit({ sample = false, lead, style }: { sample?: boolean; lead?: string; style?: React.CSSProperties }) {
  const text = lead ?? (sample ? "Sample data. Live contracts read theirs from" : "Market and on-chain data powered by");
  return (
    <p className="cg-credit small" style={style}>
      <span>{text}</span>
      <a className="cg-credit-link" href={HREF} target="_blank" rel="noopener">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/coingecko.svg" alt="CoinGecko" width={100} height={22} />
      </a>
    </p>
  );
}
