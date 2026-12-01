# OpenRoboto Monitor

Dashboard for public OpenRoboto activity on Bittensor Finney (SN80). It tracks competition seasons, UID and coldkey emissions, distributor transfers and published payouts, and commit and pull request history for the OpenRoboto GitHub organization.

The public dashboard is hosted at https://matedev01.github.io/openroboto-monitor/. GitHub Pages publishes the browser app and GitHub Actions refreshes the GitHub and OpenRoboto weight snapshots. Other feeds are fetched from their public APIs.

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
