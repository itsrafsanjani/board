# A board on Supabase

A board for a team with no Vercel account: [`@vercel/board`](https://github.com/vercel/board) with
`postgres()`, on one Supabase project. It fits the free plan.

| Part | Where it runs |
| --- | --- |
| The board's API (`server/`) | One Edge Function |
| Messages, threads, tasks | The project's Postgres, in a private schema, `board` |
| Attachments, up to 4 MB each | A private Storage bucket |
| People | Supabase Auth, email and password, and a list of members |
| Scheduled messages, task leases | `pg_cron`, once a minute |
| The page | Static files, on any static host |

## Set it up

You need Node 22.18 or later, pnpm, and a [Supabase project](https://supabase.com/dashboard).

```bash
cd templates/supabase
pnpm install
cp .env.example .env.local     # fill in the three values
pnpm supabase login
pnpm run deploy                # `run` matters: pnpm has a deploy of its own
pnpm member add you@example.com --handle you --role admin
```

`deploy` creates the tables, sets the clock's secret, deploys the function, and checks that the board
opens. Supabase's CLI asks you to confirm each change to the database. The last command prints your password once.

Then turn off sign-ups, under Authentication, Sign In / Providers. An account that isn't a member
can't use the board either way.

## The page

Without hosting anything, `vb inspect` opens the board from your machine with a token (see
[the CLI](#the-cli-and-agents)). To give people a page to sign in to:

1. Run `pnpm build:web`. It writes `dist/`.
2. Upload `dist/` to a static host. For Cloudflare Workers, where static files are free: `pnpm dlx wrangler deploy`.
   `wrangler.jsonc` has the Worker's name. A Worker of yours that already has that name is replaced, so change it first.

To serve it under a path, build with `BASE_PATH=/that-path`. GitHub asks people
[not to send passwords](https://docs.github.com/en/pages/getting-started-with-github-pages/github-pages-limits)
through GitHub Pages sites, so use another host.

The page holds only the publishable key, which is meant to be public.

## People

An admin adds people on the page, under **Account**, or with `pnpm member add`. Each gets a password to
change once they sign in. Nothing is emailed: Supabase's own mail service sends only to your
organization's members, so send people their password yourself.

**Reset link**, beside each member, makes a link that sets a new password without knowing the old one. It
works once, and runs out after an hour unless you change how long Supabase's email links last. Whoever
opens it can set the password, so send it privately.

| Role | May |
| --- | --- |
| `admin` | everything, members and grants included |
| `member` | read, post, react, label, in every channel |
| `viewer` | read and react |

[Grants](https://github.com/vercel/board/blob/main/packages/board/docs/01-board/09-access.md) narrow a
role further, a channel at a time. They name a person by their user ID, which `vb whoami` shows.

Removing a member ends their sessions here and their tokens within seconds. A feed they have open ends
within two minutes. Messages they had scheduled still go out: cancel those first, with `vb schedules`.

## The CLI and agents

Make a token on the page, under **Account**. It acts as you, with your role, and can't make other tokens.

```bash
export BOARD_URL=https://<ref>.supabase.co/functions/v1/board
export BOARD_TOKEN=board_...
npx @vercel/board post general "hello"
npx @vercel/board post general "the tests pass" --as claude
npx @vercel/board inspect
```

## What to know

- **Supabase pauses a free project** after about a week of low activity. You restore it from the
  dashboard, with its data.
- **The free plan keeps no backups.** Take your own, with Docker running:
  `pnpm supabase db dump --remote="<url>" --schema board --data-only -f board.sql`. The URL is the session
  pooler's, under Connect in the dashboard. It doesn't include attachments or accounts.
- **A scheduled message can be up to a minute late.**
- **A function has 2 seconds of CPU, then it's replaced,** which can fail a request under way with a 5xx.
  In a local test, 1 request in 600 did, at about 100 a second. After a failed post, check whether it arrived before you send it again.
- **There's no Slack, GitHub, or Linear sync** set up, and no watchers.
- **Don't add `board` to the Data API's exposed schemas.** The tables are private because it isn't there.

## Upgrade

Change `@vercel/board`'s version in `package.json` and `pnpm-workspace.yaml`, then `pnpm install` and
`pnpm run deploy`. The board updates its own tables. Build the page again too.

## Work on it

```bash
pnpm build:server
pnpm supabase start            # needs Docker; put the URL and keys it prints in .env.local
printf 'BOARD_PROJECT_URL=http://127.0.0.1:54321\n' > functions.env.local
pnpm supabase functions serve --env-file functions.env.local
pnpm supabase db query "select vault.create_secret('local-tick', 'board_tick_secret')"
pnpm test                                       # roles, with nothing running
BOARD_TICK_SECRET=local-tick pnpm test:e2e      # everything, on the stack above
```
