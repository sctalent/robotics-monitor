# Robotics Subnets Monitor

A monitor for the Bittensor robotics subnets: **CADmind (SN42)**, **Nepher Robotics (SN49)**, **Attune (SN58)**, **OpenRoboto (SN80)**, **THOR (SN112)**, **Swarm (SN124)** and **Unidroid (SN131)**. That is every subnet the Metagraphed registry tags as robotics; when it tags a new one, the monitor raises an alert so it can be added. It shows competitions, champions, deadlines, chain state, team announcements and code changes, and sends alerts to Telegram.

Site: https://sctalent.github.io/robotics-monitor/

## Pages

- **Overview** (`#overview`): a card per subnet, what changed, coming-up deadlines, and a side-by-side table.
- **Events** (`#events`): every recorded change, filterable by subnet and kind, with optional browser notifications.
- **One page per subnet** (`#sn/<netuid>/<section>`), with the same sections for every subnet:
  - **Competitions**: current competitions with stage, champion, standings and schedule, top operators by coldkey, and source health.
  - **Miners & emissions**: every UID or coldkey with emission, TAO estimate, search, filters, watchlist and CSV export.
  - **GitHub**: commits, releases, pull requests and issues from the subnet's GitHub organisation.
  - **Announcements**: posts by the subnet team (Owner or Subnet role) from the Bittensor Discord.
- **Subnet-specific extras** appear only on that subnet's page. OpenRoboto has **All seasons**, **Submissions** and **Payouts**, because its public API supports them.

## Adding a subnet

1. Add an entry to `public/lib/subnets.js` (netuid, name, focus, site, GitHub organisation).
2. Write `src/subnets/<name>.js` with a reader that returns `{ competitions, note }` in the shape the other adapters use, add it to `SERVER_FILES` in `scripts/bundle.mjs`, and to `COMPETITION_READERS` in `src/overview.js`.

Chain data, miners, GitHub, Discord, events and alerts then work for it with no other change. The Discord channel is found by its netuid in the archive.

## Layout

| Path | What it does |
|---|---|
| `public/lib/subnets.js` | The subnet registry, shared by the page and the server |
| `public/lib/github.js` | GitHub reader for one organisation, shared by the page and the server |
| `public/lib/store.js`, `public/lib/ui.js` | Page data loading and HTML helpers |
| `public/views/` | Overview, events, the subnet page and subnet-specific extras |
| `src/core.js`, `src/chain.js` | Fetching, caching and chain data for any netuid |
| `src/subnets/*.js` | One competition adapter per subnet |
| `src/overview.js`, `src/routes.js` | The all-subnets snapshot and the API routes |
| `scripts/build-pages.mjs` | Builds the site and takes each run's snapshots |
| `scripts/events.mjs` | Compares snapshots and records events |
| `scripts/discord.mjs` | Reads team posts from the Discord archive |
| `scripts/send-telegram.mjs` | Sends a run's alerts to Telegram |
| `scripts/desktop-watch.mjs` | Linux desktop alerts from the published event log |

The server files share one scope: `scripts/bundle.mjs` concatenates them into one module, so they have no imports. On GitHub Pages the browser runs the same routes (`pages-api.js`) for sources that allow browsers, and reads the build's snapshots (`api-data/*.json`) for the rest.

## Sources

| Subnet | Competitions |
|---|---|
| SN42 CADmind | No competition data is published; chain, miners, GitHub and announcements are tracked. |
| SN49 Nepher | `api.nepher.ai/tournament/api/v1/tournaments/active/list`. The live leaderboard needs an account; winners appear once decided. |
| SN58 Attune | `vector.robotensor.ai/v1/skills` and each skill's Expert (King of the Hill) and Contribution rounds |
| SN80 OpenRoboto | `api.openroboto.ai` competitions, leaderboards, submissions, settlements and weights |
| SN112 THOR | The public orderbook on `thormachines.ai/dashboard` (server-rendered; read from the table rows) |
| SN124 Swarm | `swarm124.com/api` leaderboard and King of the Hill per active family. The old `api.swarm124.com` is no longer public. |
| SN131 Unidroid | `api.unidroid.ai/v1` challenges and their leaderboards |

Chain figures come from Metagraphed (`api.metagraph.sh`), with the spot price read from a finalized Finney block. GitHub uses the Actions token. GitHub refreshes every 10 minutes (about 20 requests per organisation), which keeps seven organisations inside the hourly budget.

## Updates and alerts

`.github/workflows/pages.yml` builds and deploys the site. GitHub runs scheduled workflows late and rarely on free accounts, so an external scheduler (cron-job.org) starts the workflow every 5 minutes through `workflow_dispatch`, with a fine-grained token that has only Actions read and write on this repository. The workflow's own schedule is a fallback.

Each run compares its snapshots with the previous run's, kept in the Actions cache.

- **Alerts** go to Telegram and appear as red dots on the page: a newly tagged robotics subnet, new competitions, stage changes, new champions, scheduled steps within 24 hours, important team announcements, new GitHub releases, and sources failing for 30 minutes.
- **Notices** appear on the page only: other team posts, new commits, merged pull requests, registration cost drops, emission share changes, opened slots, delisted competitions and recovered sources.

The first run without earlier state only sets the baseline. Alerts are sent after a successful deploy, and the state is saved only after they are sent, so a failed run repeats its alerts instead of losing them.

### Repository secrets

| Secret | Purpose |
|---|---|
| `TELEGRAM_BOT_TOKEN`, `TELEGRAM_CHAT_ID` | Telegram alerts |
| `DISCORD_MONGO_URI` | Read-only connection string for the Discord archive |

Without the Telegram secrets, the alert step only logs the message. Without the Discord secret, the Announcements sections stay empty.

## Run locally

```sh
npm ci
npm run dev        # http://127.0.0.1:8080, reads every source live
npm run check      # syntax-checks every file and the server bundle
npm run build:pages
```

Set `MONITOR_GITHUB_TOKEN` for a higher GitHub limit and `DISCORD_MONGO_URI` to include announcements in `build:pages`.

On Linux, `node scripts/desktop-watch.mjs` shows new alerts with `notify-send`; a systemd user timer can run it every few minutes.
