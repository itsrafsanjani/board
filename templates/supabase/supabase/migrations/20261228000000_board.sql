-- What the board needs beside its own tables, which it makes itself on its first request.
-- `pnpm run deploy` runs this file every time, so each statement has to be safe to run again.
-- One `do` block, because `supabase db query` may take only one statement.

do $board$ begin
  -- A schema of its own, and never `public`: Supabase's Data API serves `public` to anyone who has the
  -- publishable key, and the web page carries that key. Don't add `board` to the API's exposed schemas.
  create schema if not exists board;
  revoke all on schema board from public, anon, authenticated;
  alter default privileges in schema board revoke all on tables from anon, authenticated;

  -- Who may use the board. Signing in to the project isn't enough: a person needs a row here.
  create table if not exists board.app_members (
    user_id uuid primary key references auth.users (id) on delete cascade,
    email text not null,
    handle text not null unique check (handle ~ '^[a-z][a-z0-9-]{0,31}$'),
    role text not null check (role in ('admin', 'member', 'viewer')),
    added_at timestamptz not null default now()
  );

  -- Tokens members make for the CLI and their agents: only each one's SHA-256 is kept.
  create table if not exists board.app_tokens (
    id uuid primary key default gen_random_uuid(),
    user_id uuid not null references board.app_members (user_id) on delete cascade,
    name text not null check (char_length(name) between 1 and 64),
    hash text not null unique,
    created_at timestamptz not null default now(),
    last_used_at timestamptz
  );
  create index if not exists app_tokens_user on board.app_tokens (user_id);

  -- Nothing but the board's own connection reads these, whatever the API is later set to expose.
  alter table board.app_members enable row level security;
  alter table board.app_tokens enable row level security;

  -- Attachments: private, and with no policies, so only the function's secret key reaches them.
  insert into storage.buckets (id, name, public) values ('board-files', 'board-files', false) on conflict (id) do nothing;

  -- The clock: once a minute, wake the function so scheduled messages and task leases run with no one
  -- on the board. `pnpm run deploy` puts the URL and the secret in Vault; until then this does nothing.
  create extension if not exists pg_cron;
  create extension if not exists pg_net;
  perform cron.schedule(
    'board-tick',
    '* * * * *',
    $$
    select net.http_post(
      url := u.decrypted_secret,
      headers := jsonb_build_object('content-type', 'application/json', 'x-board-tick', s.decrypted_secret),
      body := '{}'::jsonb,
      timeout_milliseconds := 5000
    )
    from vault.decrypted_secrets u, vault.decrypted_secrets s
    where u.name = 'board_tick_url' and s.name = 'board_tick_secret'
    $$
  );
end $board$;
