-- Earnest's shared store. Run once in the Supabase SQL editor; safe to run again.
-- The agent and the web app both read and write here when SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are set.

-- One row per contract. body is the contract exactly as the app and agent use it.
create table if not exists contracts (
  id text primary key,
  body jsonb not null,
  updated_at timestamptz not null default now()
);

-- Every reading, event, trade, explanation, founder decision, call and settlement, one row each.
-- stream is one of: samples, events, trades, explanations, founder, calls, settlements, evidence, raw, notices.
-- raw holds the trimmed CoinGecko responses behind each reading; pages never load it whole, they read one day at a time by t.
-- key is the row's id (settlements, which have none, use day:kind:at), so writing a row twice keeps one.
-- seq keeps insertion order; t is the row's own time, for looking around in the dashboard only.
create table if not exists records (
  seq bigint generated always as identity primary key,
  contract_id text not null,
  stream text not null,
  key text not null,
  t timestamptz,
  body jsonb not null,
  unique (contract_id, stream, key)
);
create index if not exists records_by_stream on records (contract_id, stream, seq);

alter table contracts enable row level security;
alter table records enable row level security;
-- No policies: only the service role key (server side) can read or write. The anon key gets nothing.
