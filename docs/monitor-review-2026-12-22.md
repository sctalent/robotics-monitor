# Monitor review — 22 December 2026

The review covers the overview, events, all 12 subnet dashboards and every registered tab, including OpenRoboto’s seasons, submissions and payouts. It covers displayed field types, currency units, timestamps, identity matching, source failures and interactive controls. It is a functional review of the monitor; it does not certify external projects’ scoring or accounting.

## Findings and changes

- Converted allocation and earnings amounts to TAO-equivalent values using a dated, block-tagged Finney quote. This includes Apex daily and total earnings, OpenRoboto settlement pools, paid and remaining balances, transfer values, historical distributor emissions, owner accruals, miner tables, coldkey aggregates, CSV exports, token-denominated fees and epoch-emission charts.
- Added each subnet’s projected daily miner, withheld, validator/staker, owner, configured-burn, recycle and gamma allocations in TAO-equivalent units. Actual TAO liquidity injection and native TAO fees retain TAO units.
- Unified quote validation, missing-price handling, and monetary formatting. Missing quotes display “Unavailable”; very small nonzero amounts retain a nonzero representation. Values retain their source quantities internally and in conversion tooltips.
- Marked historical amounts as revalued at the displayed quote. An indexed owner-accrual estimate now distinguishes its source accrual rate from the current on-chain owner share.
- Made converted detail fields and quote notes refresh when the chain price changes without resetting searches. Kept raw scores, ranks, relative reward ratios and transaction-native USD/USDC amounts in their own units.
- Corrected the overview’s running-competition count and leading competition selection: finished and pre-launch test contests are not running competitions.
- Corrected automatic history windows for generic round openings and archived competition openings; dates include years.
- Made Unidroid and Attune detail-request failures fail the snapshot instead of silently publishing empty or truncated record lists. Increased guarded pagination coverage for Attune and Swarm and made incomplete pagination an error.

## Verification

- Syntax checks cover all public, source and script JavaScript plus the bundled server.
- 36 automated tests cover chain-block consistency, allocations, TAO conversion, missing and stale quotes, tiny values, gamma shares, zero miner allocations, competition states, history windows, source failures, alert deduplication and identity matching.
- Browser audit: 71 routes, 67 competition selections, 108 history-control combinations and 24 CSV exports.
- 750 rendered table-field headers and 1043 timestamps inspected. Tables have matching header/cell counts; links, field values, competition scoping, searches and time-zone displays were checked. No runtime exceptions or document overflow at desktop and 390-pixel mobile widths.

- Isolated browser fixtures also verified repricing, missing-quote handling, recovery and preservation of the active search field when the quote changes.

## Source limits

- Finney provides financial allocation, price, UID and role data. Competition labels, scoring results and project-specific reward quantities come from project sources. A subnet-wide UID reward cannot establish that UID’s reward for an individual competition.
- Competition-level allocations that a source does not publish remain unavailable; aggregate subnet values are not copied onto individual boards.
- Nepher’s upstream endpoint was returning HTTP 502 during the review. Its retained results remain marked delayed; the monitor cannot establish fresh competition results while that source is down.
- Daily quantities project 7,200 blocks and current rates; TAO-equivalent values are estimates before swap costs and price impact. Validator allocations include staker budgets.
- Raw announcements, code-change text, ranks, benchmark scores and customer receipts are not rewritten as TAO amounts.

## Routes exercised

- `#overview`
- `#sn/1/competitions`
- `#sn/1/miners`
- `#sn/1/github`
- `#sn/1/discord`
- `#sn/1/submissions`
- `#sn/1/leaders`
- `#sn/1/archive`
- `#sn/42/competitions`
- `#sn/42/miners`
- `#sn/42/github`
- `#sn/42/discord`
- `#sn/42/gallery`
- `#sn/49/competitions`
- `#sn/49/miners`
- `#sn/49/github`
- `#sn/49/discord`
- `#sn/49/tournaments`
- `#sn/49/winners`
- `#sn/49/highlights`
- `#sn/58/competitions`
- `#sn/58/miners`
- `#sn/58/github`
- `#sn/58/discord`
- `#sn/58/submissions`
- `#sn/58/rounds`
- `#sn/58/weights`
- `#sn/80/competitions`
- `#sn/80/miners`
- `#sn/80/github`
- `#sn/80/discord`
- `#sn/80/seasons`
- `#sn/80/submissions`
- `#sn/80/payouts`
- `#sn/112/competitions`
- `#sn/112/miners`
- `#sn/112/github`
- `#sn/112/discord`
- `#sn/112/revenue`
- `#sn/124/competitions`
- `#sn/124/miners`
- `#sn/124/github`
- `#sn/124/discord`
- `#sn/124/submissions`
- `#sn/124/kings`
- `#sn/124/families`
- `#sn/131/competitions`
- `#sn/131/miners`
- `#sn/131/github`
- `#sn/131/discord`
- `#sn/131/submissions`
- `#sn/131/validators`
- `#sn/131/resources`
- `#sn/44/competitions`
- `#sn/44/miners`
- `#sn/44/github`
- `#sn/44/discord`
- `#sn/72/competitions`
- `#sn/72/miners`
- `#sn/72/github`
- `#sn/72/discord`
- `#sn/78/competitions`
- `#sn/78/miners`
- `#sn/78/github`
- `#sn/78/discord`
- `#sn/116/competitions`
- `#sn/116/miners`
- `#sn/116/github`
- `#sn/116/discord`
- `#sn/116/boards`
- `#events`
