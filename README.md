# OpenRoboto Monitor

Dashboard for public OpenRoboto activity on Bittensor Finney (SN80). It tracks competition seasons, UID and coldkey emissions, distributor transfers and published payouts, and commit and pull request history for the OpenRoboto GitHub organization.

The public dashboard is hosted at https://sctalent.github.io/openroboto-monitor/. GitHub Pages publishes the browser app and GitHub Actions refreshes the GitHub and OpenRoboto weight snapshots. Other feeds are fetched from their public APIs.

## Run locally

```sh
npm run dev
```

Open http://127.0.0.1:8080. Node.js 22+ is sufficient. The dashboard uses public sources, requires no local API keys, and keeps watched addresses in browser storage.

```sh
npm run check
npm run build
```

The build emits a dependency-free Sites Worker at `dist/server/index.js`. Its API reads OpenRoboto, Metagraphed, and GitHub. Emissions are subnet alpha from the last reported epoch. Backend weights are displayed separately. Payout wallets are identified from successful SN80 stake transfers tied to the public settlement plans. Current UIDs are joined by hotkey against the latest metagraph.

The GitHub feed refreshes every 7 minutes 30 seconds while the tab is visible. It combines branch commits, pull requests, issues, releases, repository activity, and the public organization event timeline. A push links to the full change range on GitHub. Select a repository and branch for paginated commit history. GitHub’s public timeline covers a limited window and may publish events hours after they occur. The browser can query GitHub's public API if the hosted read is rate limited.

Enable desktop alerts in the GitHub view and allow your browser to display notifications. The monitor continues checking while the dashboard tab is open if alerts are enabled. The first check establishes a baseline so historical entries do not generate alerts.

On Linux, `node scripts/desktop-watch.mjs` checks once and uses `notify-send` to deliver any new publicly reported GitHub updates. A user timer can run it every 7 minutes 30 seconds with the browser closed. This workstation uses the `openroboto-desktop-watch.timer` user unit and stores its alert baseline under `~/.local/state/openroboto-monitor/`.

The Submissions view loads every page of the public history for each listed competition. Search by submission UID, hotkey, current coldkey, model, or task ID and narrow by season or status. Task Authoring rows use Task Pool outcomes and scores when OpenRoboto publishes a matching task record. Private Shift uploads are visible to signed-in contributors on OpenRoboto Shift.

The Emissions view filters by role and chain activity. The owner hotkey can have a validator permit, and its metagraph rewards are shown separately from the protocol owner allocation. Estimated TAO values use the spot price from a finalized Finney block, checked every 7 minutes 30 seconds while the tab is visible. During an RPC outage the dashboard labels the last dated quote, including the economics snapshot when it is the freshest available source.

## Robotics subnets

The Robotics subnets view (`#robotics`, or `#robotics/<netuid>` for one subnet) follows four robotics subnets side by side: Nepher Robotics (SN49), OpenRoboto (SN80), Swarm (SN124) and Unidroid (SN131). For each it shows the listed competitions with their stage, champion, public standings and schedule, plus chain state from Metagraphed: alpha price, emission share, registration cost, earning miners, top miners and top operators by coldkey. Champions and leaders that a source lists by hotkey only are matched to their current UID through the metagraph.

| Subnet | Competition source |
|---|---|
| SN49 Nepher | `api.nepher.ai/tournament/api/v1/tournaments/active/list` (the live leaderboard needs an account; winners appear once decided) |
| SN80 OpenRoboto | The OpenRoboto competitions and leaderboards already used by this monitor |
| SN124 Swarm | `swarm124.com/api/leaderboard` and `/kings/active` for each active family (the old `api.swarm124.com` is no longer public) |
| SN131 Unidroid | `api.unidroid.ai/v1/challenges` and each challenge's leaderboard |

These sources send no CORS headers, so the browser cannot read them. `robotics.js` collects them on the server, and on GitHub Pages the build publishes the result as `api-data/robotics.json` about every 5 minutes. When a source fails, the last good competition data is kept and marked as stale.

`scripts/robotics-events.mjs` compares each snapshot with the previous run's and records events in `api-data/robotics-events.json`. The previous run's state is kept in the Actions cache. Alerts cover new competitions, stage changes, new champions, scheduled steps within 24 hours, and sources failing for 30 minutes. Notices cover registration cost drops of half or more, emission share changes of 25% or more, newly opened slots, delisted competitions and recovered sources. The first run without earlier state only sets the baseline.

After a successful deploy, `scripts/send-telegram.mjs` sends that run's alerts as one Telegram message. Set the repository secrets `TELEGRAM_BOT_TOKEN` (from @BotFather) and `TELEGRAM_CHAT_ID`. Without them, the step logs the message instead. The state is saved only after the alerts are sent, so a failed run repeats its alerts rather than dropping them.
