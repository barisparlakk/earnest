import Link from "next/link";
import type { Metadata } from "next";
import { Microprint } from "@/components/Microprint";
import { SiteHeader } from "@/components/SiteHeader";
import { SiteFooter } from "@/components/SiteFooter";
import { TableScroll } from "@/components/TableScroll";
import { getPreview } from "@/lib/data";

export const metadata: Metadata = {
  title: "Docs · Earnest",
  description: "How Earnest reads the market, judges each hour, settles in USDC and proves it. Contract fields, rules, evidence format, commands and API.",
};

const TOC = [
  ["overview", "Overview"],
  ["contract", "The contract"],
  ["readings", "Readings"],
  ["judgment", "Judgment rules"],
  ["calls", "Voice calls"],
  ["settlement", "Settlement"],
  ["verify", "Verifying a day"],
  ["run", "Running Earnest"],
  ["api", "API"],
  ["agent", "Ask Earnest from your agent"],
  ["limits", "Limits and roadmap"],
  ["faq", "FAQ"],
] as const;

export default async function Docs() {
  const pv = await getPreview();
  const c = pv.contract;
  const day = pv.days.find((d) => d.judgment.status !== "open" && d.settlement) ?? pv.days[0];

  return (
    <>
      <div style={{ borderBottom: "1px solid var(--rule)" }}><Microprint /></div>
      <SiteHeader />
      <main className="wrap" style={{ paddingTop: "clamp(28px, 4vw, 56px)" }}>
        <div style={{ display: "flex", flexDirection: "column", gap: 20, marginBottom: "clamp(40px, 5vw, 80px)", maxWidth: 900 }}>
          <span className="marker">Docs</span>
          <h1 className="display" style={{ fontSize: "clamp(46px, 6vw, 92px)" }}>How Earnest decides what a day was worth.</h1>
          <p className="lede">Every rule on this page runs the same way for every contract, every day. Nothing is decided by hand except what the founder is asked to decide.</p>
        </div>

        <div className="docs">
          <nav className="docs-toc" aria-label="On this page">
            {TOC.map(([id, label]) => <a key={id} href={`#${id}`}>{label}</a>)}
          </nav>

          <div className="docs-body">
            <section id="overview">
              <h2 className="h2">Overview</h2>
              <p>
                A token team and a market maker agree on terms: how tight the spread stays, how much money it takes to move the price
                2% on each exchange, and how much liquidity the maker&rsquo;s own wallets keep in the team&rsquo;s pool. The team puts the
                month&rsquo;s fee in escrow. Earnest reads the market at random moments, judges every hour against those terms, offers
                a voice call with the maker when something is off, and each day pays out the share that was earned.
              </p>
              <p>Four parts do the work:</p>
              <ul>
                <li><b>Recorder.</b> Takes a reading every 2 to 9 minutes from CoinGecko, and keeps the maker&rsquo;s pool position and token trades up to date.</li>
                <li><b>Judge.</b> Turns a day of readings into 24 hours per term per venue, applies the excuses, finds breaches and computes the score.</li>
                <li><b>Voice.</b> Two ElevenLabs agents: one asks the maker about a breach, one asks the founder before a large hold.</li>
                <li><b>Escrow.</b> Pays the earned share in USDC on Solana with a memo carrying the sha256 of the day&rsquo;s evidence.</li>
              </ul>
            </section>

            <section id="contract">
              <h2 className="h2">The contract</h2>
              <p>A contract is a JSON document. The parts both sides agreed to are hashed when it opens, and that hash goes on chain, so the terms each day was judged by can always be checked.</p>
              <TableScroll label="Contract fields">
                <table className="plain">
                  <thead><tr><th style={{ width: "34%" }}>Field</th><th>Meaning</th></tr></thead>
                  <tbody>
                    <tr><td className="code">term.monthlyFeeUsd</td><td>The retainer. The daily fee is monthly × 12 ÷ 365, rounded to the cent.</td></tr>
                    <tr><td className="code">venues.cex[].maxSpreadPct</td><td>Highest bid-ask spread allowed on that exchange, in percent.</td></tr>
                    <tr><td className="code">venues.cex[].minDepthUsd</td><td>Least money it must take to move the price 2%, on the thinner side.</td></tr>
                    <tr><td className="code">venues.pools[].minMakerLiquidityUsd</td><td>Least value the maker&rsquo;s own wallets keep in that pool.</td></tr>
                    <tr><td className="code">maker.wallets</td><td>Wallets whose adds, removes and trades count as the maker&rsquo;s.</td></tr>
                    <tr><td className="code">loan.maxNetSellPerDay</td><td>Loaned tokens the maker may sell net in a day.</td></tr>
                    <tr><td className="code">weights</td><td>Weight of spread, depth and pool in the day&rsquo;s score.</td></tr>
                    <tr><td className="code">rules.graceHoursPerMonth</td><td>Maintenance hours the maker may claim each month.</td></tr>
                    <tr><td className="code">rules.founderApprovalHoldPct</td><td>Holding back more than this share of a day needs the founder&rsquo;s yes.</td></tr>
                    <tr><td className="code">rules.marketCrashPct</td><td>A one-hour drop in SOL or BTC this large excuses the hour.</td></tr>
                    <tr><td className="code">rules.staleMinutes</td><td>An exchange counts as down when CoinGecko marks its ticker stale, or when CoinGecko last fetched the ticker from the exchange more than this many minutes before the reading. A book that simply hasn&rsquo;t traded isn&rsquo;t down.</td></tr>
                    <tr><td className="code">rules.edgeMinutes</td><td>Window around the top of the hour used by the snapshot check.</td></tr>
                    <tr><td className="code">escrow.vault, usdcMint, scale</td><td>Where the fee is held, the USDC mint, and on-chain units per contract dollar.</td></tr>
                  </tbody>
                </table>
              </TableScroll>
              <p>The sample contract uses {c.rules.marketCrashPct}% for a crash, {c.rules.staleMinutes} minutes before an unfetched ticker counts as down, {c.rules.graceHoursPerMonth} grace hours a month and a {c.rules.founderApprovalHoldPct}% founder threshold. You can write one in the <Link href="/app/new" className="link">contract setup</Link> form.</p>
            </section>

            <section id="readings">
              <h2 className="h2">Readings</h2>
              <p>The recorder waits a random 2 to 9 minutes between readings, so nobody can tell when the next one comes. Each reading stores the parsed values, the CoinGecko answers they came from (trimmed to what the judge uses) and a sha256 of those answers. The answers are kept for every reading from 22:39 UTC on 12 December 2026 on, and a day&rsquo;s are downloadable at <span className="code">/api/contracts/&#123;id&#125;/raw/&#123;day&#125;</span>. Earlier readings carry only the digest.</p>
              <TableScroll label="CoinGecko endpoints">
                <table className="plain">
                  <thead><tr><th style={{ width: "38%" }}>CoinGecko endpoint</th><th>Used for</th></tr></thead>
                  <tbody>
                    <tr><td className="code">/coins/&#123;id&#125;/tickers?depth=true</td><td>Spread, cost to move 2% up and down, stale and anomaly flags, when CoinGecko last fetched the ticker</td></tr>
                    <tr><td className="code">/onchain/…/pools/&#123;pool&#125;/liquidity_events</td><td>Every add and remove with the wallet that sent it. The maker&rsquo;s position is rebuilt from these.</td></tr>
                    <tr><td className="code">/onchain/…/pools/&#123;pool&#125;</td><td>Reserves and prices, to value the maker&rsquo;s position at each reading</td></tr>
                    <tr><td className="code">/onchain/…/wallets/&#123;wallet&#125;/trades</td><td>The maker&rsquo;s buys and sells of the token, every 30 minutes, for contracts with maker wallets: shown on the statement, and checked against the allowance when tokens are lent</td></tr>
                    <tr><td className="code">/coins/&#123;id&#125;/market_chart/range</td><td>SOL and BTC one-hour change from five-minute prices, to tell a crash from a failure</td></tr>
                    <tr><td className="code">/coins/markets</td><td>The same one-hour change as listed, when the price range can&rsquo;t be read</td></tr>
                  </tbody>
                </table>
              </TableScroll>
              <p>Wallet attribution of liquidity works on Solana pools where CoinGecko reports the sender of each event, which today means PumpSwap and Meteora DAMM v2.</p>
            </section>

            <section id="judgment">
              <h2 className="h2">Judgment rules</h2>
              <h3 className="h3">One hour, one term, one venue</h3>
              <p>Each reading is met, missed or excused for each term on each venue. An hour is <b>met</b> when at least half of its non-excused readings were met. An hour with only excused readings is <b>excused</b>. An hour with no readings at all counts in the maker&rsquo;s favour, but a day with readings in under half of its contract hours waits for the founder. Hours that had already ended when the contract was made don&rsquo;t count either way; the hour it was made in does. A day is always paid at the full daily fee × its score, so on a short first day each scored hour weighs more. The last day of the term is judged as a whole day.</p>
              <h3 className="h3">Excuses</h3>
              <ul>
                <li><b>Market-wide drop:</b> SOL or BTC down at least the crash limit within the hour.</li>
                <li><b>Exchange outage:</b> CoinGecko marks the ticker stale, or hasn&rsquo;t fetched it for longer than the staleness limit, for up to two hours a day on one exchange. A thin book that simply hasn&rsquo;t traded isn&rsquo;t an outage. A stale ticker past two hours is held and the day goes to the founder, because a pair nobody is quoting can look stale too.</li>
                <li><b>Anomalous ticker:</b> a tight spread on a ticker CoinGecko flags as anomalous doesn&rsquo;t count as met.</li>
              </ul>
              <h3 className="h3">Snapshot gaming</h3>
              <p>For each depth and pool term on each venue (spread isn&rsquo;t checked), Earnest compares the met rate of readings within {c.rules.edgeMinutes} minutes of the top of the hour with the rest, once there are at least 4 judged readings near the hour and 8 away from it. When the near-the-hour rate is 35 points or more higher, the near-the-hour readings that met stop counting that day.</p>
              <h3 className="h3">Breaches</h3>
              <p>Two or more missed hours in a row on the same term and venue make a breach. The day&rsquo;s Calls page then offers a voice call with the maker, started from the browser.</p>
              <h3 className="h3">Maker explanations</h3>
              <p>An explanation is checked against the data before it changes anything. It reaches only the hours of the breach it was given for, and each of those hours is excused on its own readings. An outage claim excuses an exchange hour when that exchange&rsquo;s ticker was stale in at least half of the hour&rsquo;s readings, as long as the stale hours stay within two that day; a missing ticker or a longer stale stretch goes to the founder, and a pool shortfall is never excused. A market claim excuses the hours SOL or BTC fell at least half the crash limit; the token&rsquo;s own fall of that size excuses a depth or pool hour only when the reading was no further short than the fall. A maintenance claim needs grace hours left this month. Anything else is recorded for the founder.</p>
              <h3 className="h3">Loaned tokens</h3>
              <p>If the maker&rsquo;s wallets sell more of the token, net, than the daily allowance, the day&rsquo;s score is zero and the founder decides.</p>
              <h3 className="h3">Score and pay</h3>
              <p>Each term&rsquo;s score is (met + excused) ÷ all scored hours, across that term&rsquo;s venues; hours Earnest has no readings for count with the excused. The day&rsquo;s score is the weighted mean over the terms that have venues. Pay is the daily fee × score. The day waits for the founder when the share held back is above the founder threshold, when readings cover under half its contract hours, or when the maker sold more loaned tokens than the allowance. The founder can approve the hold, release all of it, or release a percentage.</p>
            </section>

            <section id="calls">
              <h2 className="h2">Voice calls</h2>
              <p>Both agents run on ElevenLabs Agents and say up front that they are an AI. Each call is opened with the day&rsquo;s numbers as variables, and each agent has one tool that writes back into Earnest:</p>
              <ul>
                <li><span className="code">record_explanation</span> on the maker call. Earnest re-judges the day and the agent reads back whether the pay changed.</li>
                <li><span className="code">record_founder_decision</span> on the founder call: approve the hold, release in full, or release a share.</li>
              </ul>
              <p>The transcript is saved with the day&rsquo;s statement. The browser gets a short-lived signed URL from the server, so the ElevenLabs key never reaches the page.</p>
            </section>

            <section id="settlement">
              <h2 className="h2">Settlement</h2>
              <p>A day closes at 00:00 UTC. Once it is closed and any founder decision is in, the agent sends one Solana transaction with two instructions: a USDC transfer of the earned share from the vault to the maker&rsquo;s payout wallet, and a memo:</p>
              <pre><code>{day.memo}</code></pre>
              <p><span className="code">pay</span> is the share of the day&rsquo;s fee released, in basis points (10000 is the whole fee), after any ruling by the founder. <span className="code">sha256</span> is the hash of the day&rsquo;s evidence. The held share stays in the vault. If the founder releases part of it later, the next round pays the difference in a second transaction for the same day. During the hackathon this runs on devnet, with the contract scaled so {"$1,000"} of fee is 1 devnet USDC.</p>
            </section>

            <section id="verify">
              <h2 className="h2">Verifying a day</h2>
              <p>The evidence is canonical JSON: keys sorted, no spaces. It holds the terms hash, the full judgment, a digest of every reading (each reading&rsquo;s rawDigest is the sha256 of the CoinGecko answers it kept, which a live day&rsquo;s statement offers as a download) and the ids of the liquidity events and trades used.</p>
              <ol>
                <li>Open the day&rsquo;s statement and press <b>Download the evidence</b>.</li>
                <li>Hash it: <span className="code">shasum -a 256 evidence.json</span></li>
                <li>Compare with the sha256 in the memo on the explorer.</li>
              </ol>
              <p>The evidence is saved before the payment is sent, and a paid day&rsquo;s statement serves that saved copy, so a liquidity event indexed later doesn&rsquo;t change what was paid on. The statement page also checks it in your browser with one press: on a paid day it reads the memo from the Solana transaction itself. Any change to a reading, a rule or a ruling changes the hash.</p>
              <h3 className="h3">Check a day yourself</h3>
              <p>Three public routes and one command are enough, and none of them needs a key:</p>
              <ul>
                <li><span className="code">/api/contracts/&#123;id&#125;/evidence/&#123;day&#125;</span> serves the evidence as the exact bytes its hash is taken over (a paid day&rsquo;s saved copy), with the hash in an <span className="code">x-evidence-sha256</span> header.</li>
                <li><span className="code">/api/contracts/&#123;id&#125;/raw/&#123;day&#125;</span> serves the CoinGecko answers kept for that day&rsquo;s readings. Hash an entry&rsquo;s <span className="code">calls</span> as canonical JSON and you get the <span className="code">rawDigest</span> the evidence lists for that reading.</li>
                <li><span className="code">pnpm earnest verify &#123;id&#125; &#123;day&#125; --remote</span> does it end to end from public sources. It fetches the evidence and hashes it, finds the payment&rsquo;s signature through this site&rsquo;s MCP server, reads the memo from that transaction on a Solana RPC (set <span className="code">SOLANA_RPC_URL</span> to use your own), and checks that the memo names the same contract and day and carries the same hash. It then hashes every raw answer and compares it with its digest. Readings from before 22:39 UTC on 12 December have no raw answers, and it says how many.</li>
              </ul>
              <p>It also reads the payment transaction itself: that it succeeded, that the vault signed it and paid its fee, that the USDC left the vault and reached the maker&rsquo;s payout wallet, and that the amount follows from the memo&rsquo;s share of the day&rsquo;s fee. The vault and payout addresses it checks against come from this site&rsquo;s contract pages, and the report says so.</p>
            </section>

            <section id="run">
              <h2 className="h2">Running Earnest</h2>
              <p>Node 22 or later and pnpm. Keys go in a <span className="code">.env</span> file at the repo root, which is never committed. See <span className="code">.env.example</span>.</p>
              <pre><code>{`pnpm install
cp .env.example .env            # add your CoinGecko and ElevenLabs keys
pnpm dev                        # the site and app on localhost:3000

pnpm earnest discover <mint>    # find the pool and its largest liquidity providers
pnpm earnest escrow init        # make the devnet vault, then fund it from the faucets
pnpm earnest contract add c.json
pnpm earnest escrow open        # write the terms hash on chain
pnpm earnest voice setup        # create the two voice agents
pnpm agent                      # record, judge and settle, until you stop it`}</code></pre>
              <p>Other commands: <span className="code">check</span> takes one reading without saving it, <span className="code">ledger</span> prints every day&rsquo;s score, <span className="code">settle --dry</span> shows what would be paid, and <span className="code">escrow refund</span> sends what was held back to the team once the term is over.</p>
            </section>

            <section id="api">
              <h2 className="h2">API</h2>
              <TableScroll label="API routes">
                <table className="plain">
                  <thead><tr><th style={{ width: "44%" }}>Route</th><th>Does</th></tr></thead>
                  <tbody>
                    <tr><td className="code">POST /api/contracts</td><td>Saves a new contract</td></tr>
                    <tr><td className="code">POST /api/contracts/&#123;id&#125;/explanations</td><td>Records a maker explanation, re-judges the day, returns pay before and after</td></tr>
                    <tr><td className="code">POST /api/contracts/&#123;id&#125;/founder</td><td>Records the founder&rsquo;s decision on a hold</td></tr>
                    <tr><td className="code">POST /api/contracts/&#123;id&#125;/calls</td><td>Saves a call transcript</td></tr>
                    <tr><td className="code">GET /api/contracts/&#123;id&#125;/evidence/&#123;day&#125;</td><td>A day&rsquo;s evidence, the exact bytes its hash is taken over</td></tr>
                    <tr><td className="code">GET /api/contracts/&#123;id&#125;/raw/&#123;day&#125;</td><td>The CoinGecko answers kept for that day&rsquo;s readings, as a download</td></tr>
                    <tr><td className="code">GET /api/eleven/signed-url?kind=maker|founder</td><td>Short-lived URL to start a voice call</td></tr>
                  </tbody>
                </table>
              </TableScroll>
            </section>

            <section id="agent">
              <h2 className="h2">Ask Earnest from your agent</h2>
              <p>Earnest runs a read-only <a className="link" href="https://modelcontextprotocol.io" target="_blank" rel="noreferrer">MCP</a> server, so an AI agent can ask what a contract earned on a day and get the numbers, the findings, the evidence hash and the Solana transaction behind them. Each answer says it comes from CoinGecko API readings judged by Earnest&rsquo;s rules, and links to the statement it was read from. No tool writes, sends a transaction or starts the agent.</p>
              <p>In Claude Code, one line adds it:</p>
              <pre><code>claude mcp add --transport http earnest https://earnest-rust.vercel.app/api/mcp</code></pre>
              <p>Any other client that speaks Streamable HTTP takes the same address in its config:</p>
              <pre><code>{`{
  "mcpServers": {
    "earnest": {
      "type": "http",
      "url": "https://earnest-rust.vercel.app/api/mcp"
    }
  }
}`}</code></pre>
              <TableScroll label="MCP tools">
                <table className="plain">
                  <thead><tr><th style={{ width: "30%" }}>Tool</th><th>Returns</th></tr></thead>
                  <tbody>
                    <tr><td className="code">list_contracts</td><td>Each contract&rsquo;s id, token, maker, kind (sample, stand-in or live), term dates, whether it was retired, its devnet vault and links to its pages</td></tr>
                    <tr><td className="code">get_day</td><td>One day: status, score, pay and held, hours recorded, each term&rsquo;s met share, findings, the founder&rsquo;s decision, maker explanations, and for a paid day the evidence sha256, memo and transaction</td></tr>
                    <tr><td className="code">get_ledger</td><td>One row per day: status, score, pay, held, hours recorded and the payment signature</td></tr>
                    <tr><td className="code">verify_day</td><td>Hashes a paid day&rsquo;s saved evidence and compares it with the memo read from the Solana transaction. A day not paid on chain says why it can&rsquo;t be checked</td></tr>
                    <tr><td className="code">day_brief</td><td>A day in a few plain sentences: what the maker earned, each breach with its hours, which explanations held up, the founder&rsquo;s decision and who has to do what next</td></tr>
                    <tr><td className="code">read_explanation</td><td>Reads a maker&rsquo;s explanation in their own words into the fields Earnest checks (breach, reason, UTC hours) and returns the exact text the maker&rsquo;s wallet signs. Records nothing and changes no pay</td></tr>
                    <tr><td className="code">list_notices</td><td>The notices the agent sent the maker and the founder on a contract, newest first: breaches, days waiting on the founder and payments, with when each was sent and how it was delivered. <span className="code">to</span> keeps one party&rsquo;s</td></tr>
                    <tr><td className="code">agent_status</td><td>Time and age of the last reading, readings today, and any GitHub Actions run in progress or queued</td></tr>
                  </tbody>
                </table>
              </TableScroll>
              <p>Ask it in plain words, for example: <i>What did EAR-0005 earn on 12 December, and why?</i> The agent calls <span className="code">get_day</span>, reads the answer and can call <span className="code">verify_day</span> to check the hash against the chain. Every answer about EAR-0001 says it is generated sample data. The server keeps no session and holds no key.</p>
            </section>

            <section id="limits">
              <h2 className="h2">Limits and roadmap</h2>
              <ul>
                <li>Exchange depth is the whole book, not only the maker&rsquo;s orders. No public data source splits it by firm, so CEX terms measure the outcome the team pays for, not who produced it.</li>
                <li>Pool attribution needs pools where the sender of each liquidity event is known. Other pool types are on the list as CoinGecko adds them.</li>
                <li>EAR-0005 and EAR-0003 pay from one key held by the agent, because their terms were on chain before Squads custody existed and a contract can only move to it before it opens. EAR-0006 holds its fee in its own Squads multisig, where the agent can pay only one day&rsquo;s fee a day, only to the maker. As a stand-in, its two voting members are keys derived from the agent&rsquo;s own key, so the agent holds every vote there; a real team and maker each join with their own wallet.</li>
                <li>Settlement runs on devnet until the contract and the payout flow have been audited.</li>
              </ul>
            </section>

            <section id="faq">
              <h2 className="h2">FAQ</h2>
              {[
                ["How is this different from Covenant?", "Covenant, built at Crypto World's Fair, guards loaned tokens against dumping. Earnest checks loan sales too, but its job is paying for the spread, depth and pool liquidity the maker delivered, every day."],
                ["And from Tokenomist's market-maker leaderboard?", "The leaderboard ranks makers by depth across tokens. It's analytics. Earnest holds one contract's fee and releases it against that contract's terms."],
                ["Can a maker see the next reading time?", "No. The delay is drawn at random after each reading and isn't stored until the reading happens."],
                ["What happens to held money?", "It stays in the vault. If the founder releases some of it later, the agent pays the difference to the maker in a second transaction for that day, with a memo for the updated evidence. When the term ends, whatever is still held goes back to the team's refund wallet."],
                ["Does Earnest ever hold money without a person knowing?", "Only up to the share the founder set when the contract opened. Anything more waits for the founder's decision."],
              ].map(([q, a]) => (
                <details key={q} className="faq"><summary>{q}</summary><p>{a}</p></details>
              ))}
            </section>
          </div>
        </div>
      </main>
      <SiteFooter />
    </>
  );
}
