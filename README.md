# Robotics Subnets Monitor

A monitor for the Bittensor robotics subnets: **Apex (SN1)**, **CADmind (SN42)**, **Nepher Robotics (SN49)**, **Attune (SN58)**, **OpenRoboto (SN80)**, **THOR (SN112)**, **Swarm (SN124)** and **Unidroid (SN131)**. This includes every subnet the Metagraphed registry tags as robotics, plus Apex’s robotics competitions; when the registry tags a new one, the monitor raises an alert so it can be added.

It also watches four subnets that are not robotics: **Autonomy (SN44)**, formerly Score, which tests AI agents and machines in simulated copies of the real world; **coldev (SN72)**, a software-development subnet in the slot that was StreetVision; **Sentinel (SN78)**, confidential MCP servers for AI agents in the slot that was Loosh AI, then Vocence and UMI; and **Carbon (SN116)**, fast stand-ins for engineering physics simulations. They have the same pages and alerts and are marked "Not robotics" on the overview. It shows competitions, champions, deadlines, chain state, team announcements and code changes, and sends alerts to Telegram.

Site: https://sctalent.github.io/robotics-monitor/

## Pages

- **Overview** (`#overview`): a schedule board with a live countdown to the next deadline and a timeline of every competition that publishes dates; one row per subnet with its lead competition, leader, miner allocation, token price trend and latest change, sortable by clicking a column header; the last 24 hours of alerts, grouped by subnet and kind; and a full comparison table.
- **Events** (`#events/<kind>/<netuid>`): every recorded change grouped by day, with text search, filters by subnet and kind that are kept in the address, and optional browser notifications. A dot marks events newer than your last visit to the page, and the Events link counts the new alerts.
- **One page per subnet** (`#sn/<netuid>/<section>`), with the same sections for every subnet:
  - **Competition dashboard**: a list of current and archived competitions beside the selected one, with that competition’s submissions, ranks, leader, schedule and published rewards. Submission and results tables filter by explicit competition IDs. Available completed contests remain selectable. The subnet totals and operators cover all competitions and subnet programs; per-competition emission is shown only when published, with unknown amounts marked as unavailable. Unidroid shows pre-launch test mode, whether submissions are open, per-phase counts, podium splits and current target allocations; Apex shows reported competition earnings valued in TAO; OpenRoboto shows season-specific submissions, results and settlement pools. Search and pagination apply to the selected competition’s records. Below them, daily Metagraphed charts show token closing trade price in TAO, registered UIDs and epoch emission valued in TAO at the displayed on-chain quote. The timeline shows scheduled milestones and recorded subnet events. History starts at the selected competition’s published opening, with a seven-day fallback and seven- and thirty-day overrides. The Pages build retains 90 days of events, starting with the previously published log.
  - **Miners & emissions**: every UID or coldkey with emission per epoch and per day valued in TAO at the on-chain spot price, with search, filters, watchlist and CSV export. Per-day estimates use the subnet’s current tempo and 7200 blocks per day.
  - **GitHub**: commits, releases, pull requests and issues from the subnet's GitHub organisation.
  - **Announcements**: posts by the subnet team (Owner or Subnet role) from the Bittensor Discord.
- **Subnet-specific extras** appear only on that subnet's page. Carbon’s competition dashboard includes each board’s scores to beat, leaderboards and crown changes. Apex has **Submissions**, **Leader history** and **Completed competitions**. Its submissions and current-round standings show exact local submission times. OpenRoboto has **All seasons**, **Submissions** and **Payouts**.

Press `Ctrl K` (`⌘ K` on a Mac) or `/` to jump to any subnet, section or running competition. Type `#160` or paste an address to find a miner; `#sn/<netuid>/miners/<uid or address>` links to one directly.

The bar at the top lists every subnet; an amber dot marks one with a delayed source, and switching keeps the section you are on. The page follows the system’s light or dark setting until you use the theme button. Amounts and times are shortened on the page; hover over one for the exact value.

## Adding a subnet

1. Add an entry to `public/lib/subnets.js` (netuid, name, focus, site, GitHub organisation).
2. Write `src/subnets/<name>.js` with a reader that returns `{ competitions, note }` in the shape the other adapters use, add it to `SERVER_FILES` in `scripts/bundle.mjs`, and to `COMPETITION_READERS` in `src/overview.js`.

Chain data, miners, GitHub, Discord, events and alerts then work for it with no other change. The Discord channel is found by its netuid in the archive.

## Layout

| Path | What it does |
|---|---|
| `public/lib/subnets.js` | The subnet registry, shared by the page and the server |
| `public/lib/github.js` | GitHub reader for one organisation, shared by the page and the server |
| `public/lib/timeline.js` | Countdown, timeline layout, alert grouping and search matching, without any page code |
| `public/lib/store.js`, `public/lib/ui.js` | Page data loading and HTML helpers |
| `public/views/` | Overview, events, the subnet page and subnet-specific extras |
| `src/core.js`, `src/chain.js` | Fetching, caching and chain data for any netuid |
| `src/subnets/*.js` | One competition adapter per subnet |
| `src/overview.js`, `src/routes.js` | The all-subnets snapshot and the API routes |
| `scripts/build-pages.mjs` | Builds the site and takes each run's snapshots |
| `scripts/events.mjs` | Compares snapshots and records events |
| `scripts/code-changes.mjs` | Reads and sorts the diff of each new push |
| `scripts/discord.mjs` | Reads team posts from the Discord archive |
| `scripts/send-telegram.mjs` | Sends a run's alerts to Telegram |
| `scripts/desktop-watch.mjs` | Linux desktop alerts from the published event log |

The server files share one scope: `scripts/bundle.mjs` concatenates them into one module, so they have no imports. On GitHub Pages the browser runs the same routes (`pages-api.js`) for sources that allow browsers, and reads the build's snapshots (`api-data/*.json`) for the rest.

## Sources

| Subnet | Competitions |
|---|---|
| SN1 Apex | `apex.macrocosmos.ai/api/mainnet/dashboard/competitions`: paginated live registry, current-round standings, submissions and leading results. Active and upcoming contests appear on the competition page; ended/stale contests are archived. UTC timestamps without offsets are normalized before local display. |
| SN42 CADmind | No competition data is published; chain, miners, GitHub and announcements are tracked. |
| SN49 Nepher | `api.nepher.ai/tournament/api/v1/tournaments/active/list`. The live leaderboard needs an account; winners appear once decided. |
| SN58 Attune | `vector.robotensor.ai/v1/skills` and each skill's Expert (King of the Hill) and Contribution rounds |
| SN80 OpenRoboto | `api.openroboto.ai` competitions, leaderboards, submissions, settlements and weights |
| SN112 THOR | Customer payments and buybacks from the Transactions table on `thormachines.ai/revenue` |
| SN124 Swarm | `swarm124.com/api` leaderboard and King of the Hill per active family. The old `api.swarm124.com` is no longer public. |
| SN131 Unidroid | `api.unidroid.ai/v1` challenges and their leaderboards |
| SN44 Autonomy, SN72 coldev, SN78 Sentinel | No competition data is published; chain, miners, GitHub and announcements are tracked. |
| SN116 Carbon | `dashboard.carbonphysics.ai/data` board index and one file per board: king, to beat, margin, standings, graded counts, crown changes. Read by the build (the files allow no browsers). |

All allocation, earnings, pool, accrual and payout amounts on the page use **TAO-eq** (alpha valued at a dated, block-tagged Finney quote). Native TAO fees and liquidity injection retain TAO units. Historical amounts and emission history are explicitly revalued at the displayed quote, rather than presented as historical TAO receipts. Missing verified quotes produce “Unavailable”, not zero. Source alpha amounts remain in snapshots and conversion tooltips for auditability; ratios, ranks, scores, USD/USDC customer receipts and quoted announcements retain their own units.

An open page subscribes to Finney finalized blocks. At each new head it reads emission flows, the configured split and UID roles at the same block. The overview reads all followed subnets. Subnet pages also read the full UID table. If the subscription goes quiet, the page polls after 20 seconds. Returning to a tab triggers an immediate read. During a Finney outage the page shows its last finalized reading, or indexed data from Metagraphed or a build snapshot on a fresh visit. The displayed source block identifies the reading.

| Figure | Definition |
|---|---|
| Alpha price | Spot price at the finalized block (alpha price precompile) |
| 1 d / 7 d change | Price now against the price 7200 and 50400 blocks earlier, read from an archive node by the build |
| Emission share | Injected share divides the subnet’s pool injection by network TAO issuance at the same block. Total allocation adds the subnet’s excess TAO to the numerator. |
| α / epoch per UID | Combined last-epoch emission reported by the metagraph, in alpha. Wallet receipts also depend on burns and staking distributions. |
| Miner emission | Daily projection uses alpha per block × 7200 × the subnet’s configured miner share × (1 − the on-chain withheld fraction). Operator shares weight each funded mechanism’s normalized UID incentives by its emission split. |
| Per day | Last epoch × 7200 ÷ current subnet tempo in blocks |
| Validators | The Validator badge follows the current permit. Miner indicates funded incentive, Burn an owner-associated UID whose miner incentive is withheld, and Owner the registered owner hotkey. A UID without a permit can receive dividends. Registered identifies remaining UIDs. The header counts permit holders with positive dividends. |

Apex’s GitHub feed follows only `apex*` repositories within `macrocosm-os`, including competition environments, to keep other Macrocosmos projects out of its alerts.

GitHub uses the Actions token. GitHub refreshes every 15 minutes (about 20 requests per organisation), which keeps twelve organisations inside the token's 1,000 requests an hour.

## Updates and alerts

`.github/workflows/pages.yml` builds and deploys the site. GitHub runs scheduled workflows late and rarely on free accounts (one scheduled run in the first two days), so an external scheduler starts the workflow every 5 minutes through `workflow_dispatch`. Today that is a systemd user timer on the maintainer's always-on machine (`robotics-monitor-dispatch.timer`, running `~/.local/bin/robotics-monitor-dispatch` with the machine's `gh` login); it skips a cycle while a run is queued or in progress. Any scheduler that can POST to the workflow's `dispatches` endpoint with a token holding Actions read and write works the same way (cron-job.org, for one). The workflow's own schedule is a fallback.

Each run compares its snapshots with the previous run's, kept in the Actions cache.

- **Alerts** go to Telegram and have a tinted icon on the page (red for a failing source): a newly tagged robotics subnet, new competitions (seasons, challenges, families, skills, tournaments; a new kind is called a new track), stage changes, new champions, rule changes, important code changes, scheduled steps within 24 hours, important team announcements, new GitHub releases, new repositories, and sources failing for 30 minutes.
- **Notices** appear on the page only: other team posts, other code changes, merged pull requests, registration cost drops, emission share changes, opened slots, delisted competitions and recovered sources.

### How fast alerts arrive

A run starts every 5 minutes and takes under a minute; Telegram is sent after the page deploys. Competition, chain and Discord sources are read every run, GitHub every third run (every 15 minutes). So most alerts arrive within about 6 minutes of the change, GitHub ones within about 16. A source is reported failing once, after 30 minutes, and again only if it recovers and then fails, and deadlines alert when a step first enters the 24-hour window.

### New seasons, challenges and tracks

Adapters list every competition that has not ended, upcoming ones included (OpenRoboto seasons not yet open, Swarm families not yet paying, Attune skills with announced rounds), so a new one alerts as soon as it is published, with its opening time when the source gives one. When it opens, the stage change alerts again, and an opening step within 24 hours alerts as a deadline. A top-level team post on Discord that announces something opening ("new season", "track is live", "submissions are open") is an alert on its own.

### Rule changes

Each adapter gives every competition a `rules` map (`rulesOf()` in `src/core.js`): the settings that define how it runs. A run that sees any of them change sends an alert with the old and new values.

| Subnet | Compared |
|---|---|
| SN1 Apex | Competition package, current specification version, score scale and direction, incentive weight and submission fee. Round numbers and changing scores are not rules. |
| SN49 Nepher | Task name and version, task and evaluator repositories, tournament type, reward split |
| SN58 Attune | Scenes, phase 2 scenes and checks, wall time, margin, rank shares, fee, registries, round length and mode |
| SN80 OpenRoboto | Everything in the season's `params` (task runtime, robot, scene, control and execution profile versions and digests, fees), the benchmark, base model and revision, manifest digest. Panel team assignments are left out. |
| SN124 Swarm | Benchmark version, score schema, interface versions, environments and skills per family |
| SN131 Unidroid | Brain, simulator, robots, fee, podium split, test mode |
| SN116 Carbon | Challenge and version (a new version is a new board), rule digest, exam version, to-beat rule, device class, network |

### Code changes

When a repository's default-branch head moves, the build reads the diff of the whole push with one compare request (`scripts/code-changes.mjs`, at most 15 per run; the rest wait for the next run). Each file is sorted into a category by its path:

- **Alert categories:** evaluation and scoring, tasks and environments (including robot and scene assets), runtime and dependencies (Dockerfiles, requirements, lock files, image pins), protocol and config, and miner docs (READMEs, top-level and `docs/` pages).
- **Notice categories:** code, docs, tests, CI, and miner artifacts (files under a `uid44/` or hotkey folder, such as published champions).

A version bump in the diff and rewritten history (a force-push) are alerts too. When several repositories of one subnet change the same kinds of files in one run (a docs sweep across the organisation), they are sent as one alert listing the repositories. Last seen heads are kept per repository while it is quiet, so a push to a repository that later becomes active again is still read in full. Each subnet's GitHub tab lists the recent changes with their categories.

The first run without earlier state only sets the baseline. Each workflow run publishes its own Pages deployment and verifies that the public site serves that run’s files. Alerts are sent after verification, and the state is saved only after they are sent, so a failed run retries its alerts.

### Repository secrets

| Secret | Purpose |
|---|---|
| `TELEGRAM_BOT_TOKEN`, `TELEGRAM_CHAT_ID` | Telegram alerts |
| `DISCORD_MONGO_URI` | Read-only connection string for the Discord archive |

Without the Telegram secrets, the alert step only logs the message. Without the Discord secret, the Announcements sections stay empty.

## Review

See [the 22 December 2026 monitor review](docs/monitor-review-2026-12-22.md) for field and currency changes, route coverage, verification and source limits.

## Run locally

```sh
npm ci
npm run dev        # http://127.0.0.1:8080, reads every source live
npm run check      # syntax-checks every file and the server bundle
npm test           # runs the monitor regression tests
npm run build:pages
```

Set `MONITOR_GITHUB_TOKEN` for a higher GitHub limit and `DISCORD_MONGO_URI` to include announcements in `build:pages`.

On Linux, `node scripts/desktop-watch.mjs` shows new alerts with `notify-send`; a systemd user timer can run it every few minutes.
