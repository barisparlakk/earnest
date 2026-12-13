# Roadmap: AI on live contracts, Squads custody, and two payment fixes

Written 13 December 2026, before the hackathon deadline (15 December, 23:59 UTC). Each item says what is wrong
today, what changes, and how it is tested. Items are in the order they are built.

## 1. A missing ticker is no longer paid as if it were met

**Today.** When CoinGecko answers but a venue's ticker isn't in the answer, the reading is recorded with
`found: false`. The judge turns that into a `nodata` hour, and `nodata` counts in the maker's favour, the same
as an excused hour. A maker who delists, or whose pair CoinGecko drops, is paid in full for hours nobody could
check. The outage explanation also counts a missing ticker as proof the exchange was down.

**Change.**
- Earnest's own gaps stay `nodata` and stay in the maker's favour: no sample in the hour, or the CoinGecko call
  failing, is our fault, not theirs.
- An hour where the readings came back but the venue's ticker was missing from at least half of them is
  `missed`, with the reason "No ticker for this venue: the liquidity couldn't be seen". It is not paid until
  someone explains it.
- Such hours raise a `missing_ticker` finding, and a day with one goes to the founder instead of paying out,
  however small the held share.
- The outage explanation only counts a ticker that was there and looked down (stale or empty book). A missing
  ticker is not proof of an outage; the maker has to explain it, and the founder decides.

**Tests.** `packages/core/test/ticker.test.ts`: a day with the ticker missing for three hours holds those hours,
raises the finding and waits for the founder; a day where the CoinGecko call failed (no sample) still counts
for the maker; an outage claim over hours with no ticker is rejected.

## 2. The market-move excuse is bounded by the size of the move

**Today.** A SOL or BTC fall of half the crash limit (2.5% with a 5% limit) excuses a missed depth or pool hour
whatever the shortfall. A desk that pulled 60% of its depth during a 2.5% dip is excused in full. The reviewer's
case: a day that should pay $385.30 paid $493.15.

**Change.** A market move excuses a depth or pool hour only when the shortfall is no bigger than the fall itself:
with SOL down 3%, depth at 97% of the floor is excused, depth at 40% is not. The largest of the SOL, BTC and
token falls in that hour is the allowance. A spread breach is excused only by a full crash (which is already
excused automatically). The finding says, hour by hour, which were excused and which weren't and why.

**Tests.** `packages/core/test/market-move.test.ts`: the reviewer's day pays $385.30 again; a small shortfall in a
2.5% dip is excused; a spread breach in a 2.5% dip is not.

## 3. The AI works on live contracts, and the maker is who they say they are

**Today.** Explanations and calls are written only on the sample contract. On live contracts the routes answer
"locked", because anyone could open the page and speak as the maker. The voice agent hears the maker, but
nothing proves the voice is the maker's.

**Change.**
- `makerMessage` and `verifyMakerSignature` in `packages/core/src/sign.ts`, the same scheme as the founder's: an
  ed25519 signature by a wallet on record for the maker (its payout wallet or one of its trading wallets) over a
  plain-text message that names the contract, the day, the hours, the claim and the time.
- The explanations route accepts a signed explanation on a live contract. Unsigned, it answers with what the
  explanation would change and the message to sign, and records nothing. A signed explanation carries its
  signer, signature and message, so anyone can check it later.
- The call console, on a live contract, hears the maker out, then asks them to sign what the agent recorded
  with their wallet before it counts (the founder signs a decision the same way). A live call's transcript is
  only saved once the explanation or decision it led to is signed.
- An explanation reader: the maker can type or say what happened in their own words (`/api/contracts/{id}/explanations/read`,
  and the MCP tool `read_explanation`, which also returns the message to sign). An open model on Groq's free tier
  (`openai/gpt-oss-120b` with a strict JSON schema, when `GROQ_API_KEY` is set) turns that into a category, hours and venue for the judge to check; without a
  key, a keyword reader does the same, more plainly. Either way the judge checks the claim against the data, and
  the reader never decides the pay.
- A daily brief: for any judged day, one paragraph on why it paid what it paid, written from the judgment's own
  numbers. With a key, the model writes it and the brief is only shown if every figure in it is one of the
  judgment's; otherwise the plain version is used. It is served at `/api/contracts/{id}/brief/{day}`, shown
  above each day's statement, and offered as an MCP tool, `day_brief`.
- Both model routes share a rate limit per visitor, and the model calls only run on the server. When the free
  allowance runs out (Groq answers 429), both fall back to Earnest's own answer.

**Tests.** `packages/core/test/maker-sign.test.ts` (sign, verify, wrong signer, tampered message, the fields an
explanation is signed with);
`packages/core/test/reader.test.ts` (keyword reader); `packages/core/test/brief.test.ts` (plain brief, and the
number check that rejects a narrated brief with a figure the judgment doesn't have).

## 4. Squads custody is the default, and each contract has its own vault

**Today.** Squads custody exists (`pnpm earnest escrow squads`), but it is opt-in, and the live stand-ins still use
one shared hot key, so every contract shares a vault. The payouts page for EAR-0005 says "Funded 0 by deposits
that name it": nothing ever wrote a funding memo for it, because there was no command to.

**Change.**
- `escrow open` refuses a contract without Squads custody, unless `--shared-vault` is passed on purpose.
- `escrow squads <id> --standin` makes the stand-in members' keys from the agent's key and the contract id, so
  the setup can run in CI without key files. They are stand-ins and say so; a real team and maker pass their
  own keys, or make the multisig in the Squads app.
- `escrow fund <id> <usdc> [--confirm]`: moves USDC from the agent's wallet into the contract's vault with a
  memo that names the contract, so the payouts page counts it.
- The payouts page shows a Squads vault as the contract's own: everything in it is for this contract.
- A manual workflow, `.github/workflows/squads-setup.yml`, sets up custody, funds and opens a contract on
  devnet. It runs only when started by hand.

**Tests.** `apps/agent/test/squads-default.test.ts`: the stand-in keys are the same every time for a contract
and differ between roles, contracts and agent keys; `escrow open` without custody is refused; the funding memo
matches what the web app parses; the funding transfer goes to the Squads vault's off-curve token account with its
memo. `apps/agent/test/web-vault.test.ts`: the payouts share for a contract's own vault counts every deposit.

EAR-0005 stays on the shared vault: its terms are on chain with that vault in them and it has been paid from it,
so `escrow squads` refuses it. The next contract opens on Squads.

## 5. CoinGecko attribution on the landing page

A strip under the hero, "Market and on-chain data powered by" in the muted green-grey, then CoinGecko's official
logo with its wordmark, linking to CoinGecko's API page, on the page's grid-paper background. It uses the
official logo file already in `apps/web/public/coingecko.svg`, unaltered.

## Not in this round

- Mainnet. Everything stays on devnet.
- Making the real team and maker sign in the Squads app. The stand-ins' keys stand in for them.
- An LLM deciding pay. The judge stays deterministic; the AI reads, explains and asks.
