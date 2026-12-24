// One page per subnet, the same for every subnet: competitions, miners and emissions, GitHub and announcements.
// Subnet-specific extra tabs (only SN80 has them today) come from views/extras.js.
import { CODE_CATEGORIES } from '../lib/github.js';
import { subnetByNetuid, tabsOf } from '../lib/subnets.js';
import { roleOf } from '../lib/roles.js';
import { chainIsLive, chainOf, graphOf, note, overviewOf, saveWatchlist, state, unavailable } from '../lib/store.js';
import {
  badge, badges, date, empty, escape, icon, keyCell, link, meter, money, number, pager, pct, share,
  signedShare, spotFormat, switcher, table, tao, when,
} from '../lib/ui.js';
import { loadCompetitionDashboard, mountCompetitionDashboard } from './competitions.js';
import { chainSource, minerPoolTaoPerDay, minerTaoPerDay } from './common.js';
import { bindDetails, renderDetails } from './details.js';
import { EXTRAS } from './extras.js';
import { loadHistory, mountHistory } from './history.js';
import { freshness } from './overview.js';
import { dailyAllocation } from '../lib/money.js';
import { quoteOf, valuationNote } from '../lib/valuation.js';

const ui = { netuid: null, emission: 'uid', page: 1, repo: '', kind: 'all', gitPage: 1, posts: 'top' };

function reset(netuid) {
  if (ui.netuid === netuid) return;
  Object.assign(ui, { netuid, emission: 'uid', page: 1, repo: '', kind: 'all', gitPage: 1, posts: 'top' });
}

// ---- Miners & emissions (any subnet) ----

function neurons(netuid) { return graphOf(netuid)?.neurons || []; }

function spotQuote(netuid) {
  const quote = quoteOf(netuid);
  return quote ? { spotPrice: quote.price, capturedAt: quote.at, block: quote.block, current: chainIsLive(netuid) && !quote.stale } : null;
}

function taoValue(alpha, quote) { return Number.isFinite(alpha) && quote ? alpha * quote.spotPrice : null; }
function perDay(alpha, tempo) { return Number.isFinite(alpha) && tempo > 0 ? alpha * 7200 / tempo : null; }

function roles(netuid, row) {
  return roleOf(row, chainOf(netuid).ownerHotkey ?? state.data['owner-cut-' + netuid]?.data?.hotkey);
}

function chainStatus(row) { return row.active === true ? 'Active' : row.active === false ? 'Inactive' : 'Unknown'; }

function weightsFor(netuid) { return netuid === 80 ? state.data['sn80-weights']?.data || {} : null; }

function filtered(netuid) {
  const search = document.getElementById('uid-search')?.value.trim().toLowerCase() || '';
  const role = document.getElementById('role')?.value || '';
  const status = document.getElementById('chain-status')?.value || '';
  const positive = document.getElementById('positive')?.checked;
  const watched = document.getElementById('watch-only')?.checked;
  return neurons(netuid).filter(row => {
    const matches = !search || (/^#?\d+$/.test(search) ? row.uid === Number(search.replace(/^#/, '')) :
      [row.hotkey, row.coldkey].some(key => key?.toLowerCase().includes(search)));
    return matches && (!role || roles(netuid, row).includes(role)) && (!status || chainStatus(row) === status) &&
      (!positive || row.emission_tao > 0) && (!watched || state.watch.has(row.hotkey) || state.watch.has(row.coldkey));
  }).sort((a, b) => (b.emission_tao ?? -1) - (a.emission_tao ?? -1) || a.uid - b.uid);
}

function byColdkey(netuid, rows) {
  const weights = weightsFor(netuid);
  const groups = new Map();
  for (const row of rows) {
    const key = row.coldkey || 'unknown-' + row.uid;
    if (!groups.has(key)) groups.set(key, { coldkey: row.coldkey, rows: [], emission: null, miningShare: null, weight: null });
    const group = groups.get(key);
    group.rows.push(row);
    if (Number.isFinite(row.emission_tao)) group.emission = (group.emission || 0) + row.emission_tao;
    if (Number.isFinite(row.mining_share)) group.miningShare = (group.miningShare || 0) + row.mining_share;
    if (weights && Number.isFinite(weights[row.hotkey])) group.weight = (group.weight || 0) + weights[row.hotkey];
  }
  return [...groups.values()].sort((a, b) => (b.emission ?? -1) - (a.emission ?? -1));
}

function star(key) {
  if (!key) return '';
  const watched = state.watch.has(key);
  return '<button class="icon-button star" type="button" data-watch="' + escape(key) + '" aria-pressed="' + watched +
    '" aria-label="' + (watched ? 'Unwatch ' : 'Watch ') + escape(key) + '">' + icon('star') + '</button>';
}

function spotNote(netuid) { return valuationNote(netuid, true); }

function ownerNote(netuid) {
  const owner = state.data['owner-cut-' + netuid]?.data;
  if (!owner) return '';
  const estimate = taoValue(owner.accruedAlpha, spotQuote(netuid));
  return '<div class="table-note"><strong>Indexed owner accrual</strong> · estimated ' + escape(owner.days) + '-day accrual of ' +
    money(estimate) + ' at the displayed quote · source accrual rate ' + pct(owner.rate) +
    ' · current on-chain owner share ' + pct(chainOf(netuid).emissionSplit?.owner) + ' · owner coldkey ' + keyCell(owner.coldkey) + '</div>';
}

function minersMount(body, netuid, query) {
  body.innerHTML = '<div class="table-controls"><div class="switcher" id="emission-tabs"></div>' +
    '<label class="search"><span>' + icon('search') + '</span><input type="search" id="uid-search" placeholder="Search UID, coldkey, or hotkey" aria-label="Search UID, coldkey, or hotkey"></label>' +
    '<label class="select"><span class="sr-only">Role</span><select id="role"><option value="">All roles</option><option>Miner</option><option>Validator</option><option>Owner</option><option>Burn</option><option>Dividend recipient</option><option>Registered</option></select></label>' +
    '<label class="select"><span class="sr-only">Chain status</span><select id="chain-status"><option value="">All chain statuses</option><option>Active</option><option>Inactive</option></select></label>' +
    '<label class="check"><input type="checkbox" id="positive"> Emission only</label><label class="check"><input type="checkbox" id="watch-only"> Watched only</label>' +
    '<button class="button push-right" type="button" id="csv">' + icon('download') + 'Export CSV</button></div><div id="emission-results"></div>';
  for (const id of ['uid-search', 'role', 'chain-status', 'positive', 'watch-only']) {
    body.querySelector('#' + id).addEventListener('input', () => { ui.page = 1; minersUpdate(netuid); });
  }
  body.querySelector('#uid-search').value = query;
  body.querySelector('#csv').addEventListener('click', () => exportCsv(netuid));
}

// Last-epoch alpha emissions valued in TAO; per-day values project the same rate.
const EMISSION_HEADERS = [['TAO-eq / epoch'], ['TAO-eq / day']];
function emissionCells(alpha, quote, tempo) {
  return [[money(taoValue(alpha, quote), '')], ['<strong>' + money(taoValue(perDay(alpha, tempo), quote), '') + '</strong>']];
}

function minersUpdate(netuid) {
  document.getElementById('emission-tabs').innerHTML = switcher([['uid', 'By UID'], ['coldkey', 'By coldkey']], ui.emission, 'emission');
  const results = document.getElementById('emission-results');
  const graph = graphOf(netuid);
  document.getElementById('csv').disabled = !graph;
  if (!graph) { results.innerHTML = unavailable('chain-' + netuid, 'Loading the metagraph…'); return; }
  const quote = spotQuote(netuid);
  const tempo = graph.tempo;
  const weights = weightsFor(netuid);
  const rows = ui.emission === 'coldkey' ? byColdkey(netuid, filtered(netuid)) : filtered(netuid);
  const size = 20;
  ui.page = Math.max(1, Math.min(ui.page, Math.ceil(rows.length / size)));
  const start = (ui.page - 1) * size;
  const visible = rows.slice(start, start + size);
  const weightHeader = weights ? [['Backend weight']] : [];
  const output = ui.emission === 'coldkey'
    ? table(['Coldkey', 'UIDs', 'Role', 'Chain status', ['Miner incentive share'], ...EMISSION_HEADERS, ...weightHeader, 'Watch'], visible.map(row => [
        keyCell(row.coldkey), '<span class="mono">' + row.rows.map(item => '#' + item.uid).join(', ') + '</span>',
        badges(row.rows.flatMap(item => roles(netuid, item))), badges(row.rows.map(chainStatus)),
        [share(row.miningShare)], ...emissionCells(row.emission, quote, tempo), ...(weights ? [[pct(row.weight)]] : []), star(row.coldkey),
      ]))
    : table(['UID', 'Role', 'Chain status', 'Coldkey', 'Hotkey', ['Miner incentive share'], ...EMISSION_HEADERS, ...weightHeader, 'Watch'], visible.map(row => [
        '<strong>#' + row.uid + '</strong>', badges(roles(netuid, row)), badge(chainStatus(row)), keyCell(row.coldkey), keyCell(row.hotkey),
        [share(row.mining_share)], ...emissionCells(row.emission_tao, quote, tempo), ...(weights ? [[pct(weights[row.hotkey])]] : []), star(row.hotkey),
      ]));
  // The explanation stays available without pushing the table down, and stays open across live updates.
  const guideOpen = results.querySelector('.reading-guide')?.open;
  results.innerHTML = note('chain-' + netuid) + (document.getElementById('role').value === 'Owner' ? ownerNote(netuid) : '') +
    (rows.length ? output + pager('uid-page', (start + 1) + '–' + (start + visible.length) + ' of ' + rows.length, start > 0, start + size < rows.length) : empty('No matching entries.')) +
    '<details class="competition-disclosure reading-guide"' + (guideOpen ? ' open' : '') + '><summary>How to read this table</summary>' +
    '<div class="table-note">Metagraph block #' + number.format(graph.block_number) + ', ' + escape(date(graph.captured_at)) +
    '. TAO-eq / epoch values the metagraph’s combined token emission for the UID. Pool distributions, burns and staking can change what reaches a wallet. ' +
    (tempo > 0 ? 'Daily estimates repeat the last epoch at the current ' + tempo + '-block tempo.' : 'Daily UID estimates need the subnet tempo.') + '</div>' +
    '<div class="table-note">Validator marks a current permit. Miner marks a share of funded mining incentive. Burn marks an owner-associated UID whose mining incentive is withheld. Dividend recipient marks dividends on a UID without a current permit. Registered means no more specific role was observed.' +
    (weights ? ' Backend weights are OpenRoboto’s validator recommendations.' : '') + '</div>' + spotNote(netuid) + '</details>';
}

function exportCsv(netuid) {
  const tempo = graphOf(netuid)?.tempo;
  const quote = spotQuote(netuid);
  const weights = weightsFor(netuid) || {};
  const rows = filtered(netuid);
  const price = alpha => [taoValue(alpha, quote), taoValue(perDay(alpha, tempo), quote), quote?.spotPrice, quote?.block, quote?.capturedAt];
  const priceColumns = ['estimated_tao_per_epoch', 'estimated_tao_per_day', 'spot_tao_per_alpha', 'spot_block', 'spot_timestamp'];
  const body = ui.emission === 'coldkey'
    ? [['coldkey', 'uids', 'roles', 'chain_status', 'miner_incentive_share', ...priceColumns, 'backend_weight'],
        ...byColdkey(netuid, rows).map(row => [row.coldkey, row.rows.map(item => item.uid).join(' '),
          [...new Set(row.rows.flatMap(item => roles(netuid, item)))].join(' / '), [...new Set(row.rows.map(chainStatus))].join(' / '),
          row.miningShare, ...price(row.emission), row.weight])]
    : [['uid', 'role', 'chain_status', 'coldkey', 'hotkey', 'miner_incentive_share', ...priceColumns, 'backend_weight'],
        ...rows.map(row => [row.uid, roles(netuid, row).join(' / '), chainStatus(row), row.coldkey, row.hotkey, row.mining_share, ...price(row.emission_tao), weights[row.hotkey]])];
  const text = body.map(row => row.map(value => '"' + String(value ?? '').replaceAll('"', '""') + '"').join(',')).join('\r\n');
  const url = URL.createObjectURL(new Blob([text], { type: 'text/csv;charset=utf-8' }));
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = 'sn' + netuid + '-' + ui.emission + '-block-' + graphOf(netuid).block_number + '.csv';
  anchor.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

// ---- Competitions ----

function operatorSources(netuid) {
  const subnet = overviewOf(netuid);
  if (!subnet) return unavailable('overview', 'Loading competitions…');
  const chain = chainOf(netuid);
  const failing = subnet.health.some(source => !source.ok);
  const sources = table(['Source', 'Status', ['Latency'], ...(failing ? ['Detail'] : [])], subnet.health.map(source => [
    escape(source.name), badge(source.ok ? 'Responding' : 'Failing'), [source.latencyMs == null ? '—' : number.format(source.latencyMs) + ' ms'],
    ...(failing ? [source.ok ? '—' : escape((source.error || '') + (source.failingSince ? ' Failing since ' + date(source.failingSince) + '.' : ''))] : []),
  ]));
  const gross = minerPoolTaoPerDay(chain);
  const burn = chain.burnUidShare > 0 ? [{ burn: true, uids: chain.burnUids, share: chain.burnUidShare }] : [];
  const rows = [...(chain.topOperators || []), ...burn].sort((a, b) => b.share - a.share);
  const top = Math.max(0, ...rows.map(row => row.share));
  const operators = rows.length ? table(['Coldkey', 'UIDs', ['Miner incentive share'], ['TAO-eq / day']], rows.map(row => [
    row.burn ? badge('Burn UID') : keyCell(row.coldkey), '<span class="mono">' + row.uids.map(uid => '#' + uid).join(', ') + '</span>',
    [share(row.share) + meter(row.share, top)], [money(gross == null ? null : gross * row.share, '')],
  ])) : empty(chain.uids == null ? 'Miner earnings are unavailable.' : 'No mining incentive recorded.');
  return '<div class="split-grid"><section><h3 class="split-heading">Top operators</h3>' + operators + '<div class="table-note">Incentive shares combine funded mechanisms and are grouped by coldkey. ' +
    'Daily figures value each share at the current miner allocation and spot price; the burn UID row is before withholding. <a href="#sn/' + netuid + '/miners">All miners</a></div></section>' +
    '<section><h3 class="split-heading">Sources</h3>' + sources + '</section></div>';
}

// ---- GitHub ----

const GIT_KINDS = [['all', 'All'], ['commits', 'Commits'], ['releases', 'Releases'], ['pulls', 'Pull requests'], ['issues', 'Issues']];

// What each recent push changed, from the build's diff of every moved branch head (scripts/code-changes.mjs).
function codeChanges(feed) {
  const changes = (feed.changes || []).filter(change => !ui.repo || change.repo === ui.repo).slice(0, 10);
  if (!changes.length) return '';
  const order = Object.keys(CODE_CATEGORIES);
  return '<h3 class="split-heading">Code changes</h3>' +
    '<ul class="activity-list">' + changes.map(change => {
      const categories = order.filter(key => change.categories?.[key]);
      const title = change.newRepo ? 'New repository: ' + change.repo
        : change.error ? 'History rewritten on ' + change.repo
        : change.repo + ': ' + change.commitCount + (change.commitCount === 1 ? ' commit' : ' commits') + ', ' + change.filesTotal + (change.filesTotal === 1 ? ' file' : ' files') +
          ' (+' + number.format(change.additions) + '/−' + number.format(change.deletions) + ')';
      const files = (change.files || []).filter(file => CODE_CATEGORIES[file.category]?.alert).slice(0, 5)
        .map(file => file.path + ' +' + file.additions + '/−' + file.deletions);
      const meta = [change.branch, change.from && change.to ? change.from.slice(0, 7) + '…' + change.to.slice(0, 7) : null,
        ...(change.versions || []).slice(0, 2).map(v => v.key + ' ' + (v.from ?? 'none') + ' → ' + v.to), change.error || change.description,
        files.length ? files.join(' · ') : null, change.commits?.[0]?.title ? 'Latest: ' + change.commits[0].title : null].filter(Boolean).join(' · ');
      return '<li><span class="row-icon" data-color="' + (change.alert ? 'amber' : 'violet') + '">' + icon('commit') + '</span><div>' + link(change.url, title) +
        '<small class="activity-meta">' + escape(meta) + '</small></div><div class="activity-tail">' +
        (change.rewritten ? badge('rewritten', 'History rewritten') + ' ' : '') +
        categories.map(key => badge(key, CODE_CATEGORIES[key].label)).join(' ') + '<small>' + when(change.at) + '</small></div></li>';
    }).join('') + '</ul><div class="table-note">Each push to a default branch, read from its diff and sorted by what it touches. ' +
    'Pushes that touch evaluation, tasks, runtime, protocol or config, miner docs or a version, and rewritten history, are sent as alerts.</div><h3 class="split-heading">Activity</h3>';
}

function githubBody(meta) {
  const key = 'github-' + meta.github;
  const feed = state.data[key];
  if (!feed) return unavailable(key, 'Loading GitHub activity…');
  const repos = feed.repos || [];
  const rows = (feed.data || []).filter(row => (!ui.repo || row.repo === ui.repo) && (ui.kind === 'all' || row.kind === ui.kind));
  const size = 25;
  ui.gitPage = Math.max(1, Math.min(ui.gitPage, Math.ceil(rows.length / size)));
  const start = (ui.gitPage - 1) * size;
  const style = { commits: ['commit', 'violet'], pulls: ['git', 'mint'], issues: ['task', 'amber'], releases: ['layers', 'mint'] };
  const list = rows.length ? '<ul class="activity-list">' + rows.slice(start, start + size).map(row => {
    const [symbol, color] = style[row.kind] || ['git', 'violet'];
    const label = ({ pulls: 'Pull request', issues: 'Issue', releases: row.prerelease ? 'Pre-release' : 'Release' })[row.kind];
    return '<li><span class="row-icon" data-color="' + color + '">' + icon(symbol) + '</span><div>' + link(row.url, row.title) +
      '<small class="activity-meta">' + escape([row.repo, row.sha?.slice(0, 8) || (row.number ? '#' + row.number : row.tag), row.author].filter(Boolean).join(' · ')) +
      '</small></div><div class="activity-tail">' + (label ? badge(label) : '') + (row.state ? ' ' + badge(row.state) : '') + '<small>' + when(row.date) + '</small></div></li>';
  }).join('') + '</ul>' : empty('No activity in this view.');
  return note(key) + '<div class="table-controls"><label class="select"><span class="control-label">Repository</span><select id="git-repo"><option value="">All repositories</option>' +
    repos.filter(repo => !repo.archived).map(repo => '<option' + (repo.name === ui.repo ? ' selected' : '') + ' value="' + escape(repo.name) + '">' + escape(repo.name) +
      (repo.watched ? '' : ' (quiet)') + '</option>').join('') + '</select></label><div class="switcher">' + switcher(GIT_KINDS, ui.kind, 'git-kind') + '</div></div>' + codeChanges(feed) + list +
    (rows.length > size ? pager('git-page', (start + 1) + '–' + Math.min(rows.length, start + size) + ' of ' + rows.length, start > 0, start + size < rows.length) : '') +
    '<div class="table-note">' + repos.length + ' public repositories · commits and releases from the ' + repos.filter(repo => repo.watched).length +
    ' most recently active (pushed in the last ' + (feed.activeDays || 30) + ' days, and always the three latest) · issues and pull requests across the organisation · checked ' +
    escape(date(feed.checkedAt)) + '.' + (feed.incomplete ? ' Some repositories could not be read this time.' : '') + '</div>';
}

// ---- Announcements ----

function discordBody(netuid) {
  const feed = state.data.discord;
  if (!feed) return unavailable('discord', 'Loading announcements…');
  const entry = feed.data?.[netuid];
  if (!entry) return empty(feed.note || 'Announcements are not available for this subnet yet.');
  // Owners answer a lot of questions; top-level posts are where announcements live, so they are the default.
  const posts = (entry.posts || []).filter(post => ui.posts === 'all' || (ui.posts === 'important' ? post.important : !post.reply && !post.thread));
  const stats = entry.stats;
  return note('discord') + '<div class="table-controls"><div class="switcher">' +
    switcher([['top', 'Top-level posts'], ['important', 'Important'], ['all', 'All team posts']], ui.posts, 'post-filter') + '</div>' +
    (entry.channel ? link(entry.channel.url, 'Open #' + entry.channel.name + ' ↗', 'button push-right') : '') + '</div>' +
    (posts.length ? '<ul class="post-list">' + posts.map(post => '<li class="' + (post.important ? 'important' : '') + '"><div class="post-head"><strong>' + escape(post.author) + '</strong>' +
      (post.role ? badge(post.role) : '') + (post.important ? badge('Important') : '') + (post.thread ? '<span class="post-thread">in ' + escape(post.thread) + '</span>' : post.reply ? '<span class="post-thread">reply</span>' : '') +
      '<span class="post-time">' + when(post.at) + '</span></div><p class="post-text" title="' + escape(post.text) + '">' + escape(post.text) + '</p>' +
      (post.url ? link(post.url, 'Open in Discord ↗', 'detail-link') : '') + '</li>').join('') + '</ul>' : empty('No team posts in this view.')) +
    '<div class="table-note">Posts by members with the Owner or Subnet role in the subnet’s channel and its threads, last ' + (stats?.windowDays || 30) + ' days. ' +
    'Important means a top-level post with several action words (release, deadline, season, scoring…); those are also sent as alerts.' +
    (stats ? ' Channel: ' + number.format(stats.messages24h) + ' messages in 24 h' + (stats.lastMessageAt ? ', last ' + escape(date(stats.lastMessageAt)) : '') + ', ' + stats.teamMembers + ' team members posting.' : '') + '</div>';
}

// ---- Page ----

function figures(meta) {
  const chain = chainOf(meta.netuid);
  const change = value => '<em class="' + (value > 0 ? 'up' : value < 0 ? 'down' : '') + '">' + signedShare(value) + '</em>';
  const live = chainIsLive();
  const rows = [
    ['Miners a day', money(minerTaoPerDay(chain)), chain.minerBurnedFraction > 0 ? share(chain.minerBurnedFraction) + ' withheld' : '',
      'Projected at the current spot price, after withholding'],
    ['Token price', Number.isFinite(chain.price) ? '<span title="' + spotFormat.format(chain.price) + ' τ">' + chain.price.toPrecision(4) + ' τ</span>' : '—',
      '1 d ' + change(chain.priceChange1d) + ' · 7 d ' + change(chain.priceChange7d), ''],
    ['Registration', tao(chain.registrationCost), chain.registrationAllowed === false ? 'Closed' : Number.isFinite(chain.openSlots) ? chain.openSlots + ' open slots' : '', ''],
    ['Miners earning', (chain.earningMiners ?? '—') + ' <small>of ' + (chain.uids ?? '—') + ' UIDs</small>', (chain.earningColdkeys ?? '—') + ' coldkeys', ''],
  ];
  return rows.map(([label, value, sub, title]) => '<div class="stat"' + (title ? ' title="' + escape(title) + '"' : '') + '><span>' + label + '</span><strong>' + value + '</strong><small>' + sub + '</small></div>').join('') +
    '<div class="stat" title="' + escape(chainSource(chain)) + '"><span>Chain data</span><strong>' + (live ? '<span class="live-dot"></span>Live' : 'Snapshot') + '</strong><small>' +
    (Number.isFinite(chain.block) ? 'block #' + number.format(chain.block) : '') + '</small></div>';
}

function emissions(meta) {
  const subnet = overviewOf(meta.netuid);
  const chain = chainOf(meta.netuid);
  const split = chain.emissionSplit;
  const allocation = dailyAllocation(chain);
  const withheld = chain.minerBurnedFraction;
  const rows = [['Miners and programs (net)', allocation.minerNet, Number.isFinite(withheld) && split ? split.miner * (1 - withheld) : null],
    ['Miner withholding', allocation.withheld, Number.isFinite(withheld) && split ? split.miner * withheld : null],
    ['Validators and stakers', allocation.validator, split?.validator], ['Owner', allocation.owner, split?.owner], ['Configured burn', allocation.burn, split?.burn],
    ['Recycle', allocation.recycle, split?.recycle], ...allocation.gamma.map(row => ['Gamma to SN' + row.netuid, row.value, row.share])];
  const top = Math.max(0, ...rows.map(row => row[2]).filter(Number.isFinite));
  // Zero lines are named together instead of taking a row each.
  const shown = rows.filter(([, , part]) => part !== 0);
  const zero = rows.filter(([, , part]) => part === 0).map(([label]) => label.toLowerCase());
  const live = chainIsLive();
  return (!live && subnet?.staleChain ? '<div class="notice">Chain sources are failing. Showing the last good chain snapshot.</div>' : '') +
    (!live && subnet?.staleEconomy ? '<div class="notice">Chain economics is failing. Price, emission share and registration are the last known values.</div>' : '') +
    '<div class="split-grid"><section><h3 class="split-heading">Where a day’s emission goes</h3>' +
    table(['Allocation', ['Share'], ['TAO-eq / day']], shown.map(([label, amount, part]) => [escape(label), [share(part) + meter(part, top)], [money(amount, '')]]), 'Daily allocations') +
    (zero.length ? '<div class="table-note">Nothing goes to: ' + escape(zero.join(', ')) + '.</div>' : '') +
    '<div class="table-note">Projected from on-chain token issuance and the configured split at 7,200 blocks per day. Withholding is separate from configured burn. Validators include the staker budget.</div></section>' +
    '<section><h3 class="split-heading">Network share</h3><dl class="fact-list">' + [
      ['Injected share', share(chain.emissionShare)], ['Total allocation including excess', share(chain.totalEmissionShare)],
      ['Injected into the pool', Number.isFinite(chain.taoPerBlock) ? tao(chain.taoPerBlock * 7200) + ' a day (' + chain.taoPerBlock.toPrecision(3) + ' τ per block)' : '—'],
      ['Miners before withholding', money(minerPoolTaoPerDay(chain), 'TAO-eq / day')],
      ['Validator permits earning dividends', (chain.validators ?? '—') + ' of ' + (chain.validatorPermits ?? '—')],
    ].map(([label, value]) => '<div><dt>' + label + '</dt><dd>' + value + '</dd></div>').join('') + '</dl></section></div>' +
    operatorSources(meta.netuid) + valuationNote(meta.netuid) +
    '<div class="table-note">' + escape(chainSource(chain)) + (chain.capturedAt ? ' · metagraph from ' + escape(date(chain.capturedAt)) : '') +
    ' · price changes use the build’s latest daily and weekly reference quotes. ' + freshness() + '</div>';
}

export const subnetView = {
  title(route) { const meta = subnetByNetuid(route.netuid); return meta ? 'SN' + meta.netuid + ' · ' + meta.name : 'Subnet'; },
  load(load, route, force) {
    const netuid = route.netuid;
    const meta = subnetByNetuid(netuid);
    load('overview', '/api/overview', force);
    if (route.section === 'competitions' || route.section === 'emissions') loadHistory(load, netuid, force);
    if (route.section === 'competitions') {
      loadCompetitionDashboard(load, meta, route.competitionId || route.param, force);
    }
    if (route.section === 'miners') {
      load('owner-cut-' + netuid, '/api/owner-cut?netuid=' + netuid, force);
      if (netuid === 80) load('sn80-weights', '/api/sn80/weights', force);
    }
    if (route.section === 'github') load('github-' + meta.github, '/api/github?org=' + encodeURIComponent(meta.github), force);
    if (route.section === 'discord') load('discord', '/api/discord', force);
    if (meta.details?.some(([id]) => id === route.section)) {
      load('details-' + netuid, '/api/details?netuid=' + netuid, force);
    }
    EXTRAS[netuid]?.load?.(load, route, force);
  },
  mount(root, route) {
    const meta = subnetByNetuid(route.netuid);
    reset(meta.netuid);
    const tabs = tabsOf(meta);
    root.innerHTML = '<div class="subnet-heading"><div class="view-heading"><h1><span class="subnet-id">SN' + meta.netuid + '</span>' + escape(meta.name) + '</h1>' +
      '<div class="subnet-links">' + link(meta.site, 'Site ↗') + link('https://github.com/' + meta.github, 'GitHub ↗') + link('https://taostats.io/subnets/' + meta.netuid, 'Taostats ↗') + '</div>' +
      '<p>' + escape(meta.focus) + '</p></div><div class="subnet-figures" id="subnet-figures" aria-label="Subnet totals"></div></div>' +
      '<nav class="tabs subnet-tabs" aria-label="Subnet sections">' + tabs.map(([id, label]) => '<a href="#sn/' + meta.netuid + '/' + id + '"' +
        (id === route.section ? ' aria-current="page"' : '') + '>' + escape(label) + '</a>').join('') + '</nav>' +
      '<label class="mobile-sections"><span class="sr-only">Subnet section</span><select id="subnet-section">' + tabs.map(([id, label]) =>
        '<option value="' + id + '"' + (id === route.section ? ' selected' : '') + '>' + escape(label) + '</option>').join('') + '</select></label>' +
      '<section class="panel" id="section-body"></section>' +
      (route.section === 'emissions' ? '<div class="section-block" id="subnet-history"></div>' :
        route.section === 'competitions' ? '<details class="panel overview-detail section-block"><summary>Chain history and timeline</summary><div id="subnet-history"></div></details>' : '');
    const body = root.querySelector('#section-body');
    root.querySelector('#subnet-section').addEventListener('change', event => { location.hash = '#sn/' + meta.netuid + '/' + event.target.value; });
    if (route.section === 'competitions') {
      let initialId;
      try { initialId = decodeURIComponent(route.param || ''); } catch { initialId = ''; }
      route.updateCompetitions = mountCompetitionDashboard(body, meta, initialId, competition => {
        route.competition = competition;
        route.competitionId = competition?.id;
        route.updateHistory?.();
      });
      body.addEventListener('competitionchange', () => this.update(route));
    }
    if (route.section === 'competitions' || route.section === 'emissions') {
      route.updateHistory = mountHistory(root.querySelector('#subnet-history'), meta.netuid,
        route.section === 'competitions' ? () => route.competition : null);
    }
    if (route.section === 'miners') {
      // #sn/<netuid>/miners/<uid or address> opens on that miner.
      const query = /^[1-9A-HJ-NP-Za-km-z0]+$/.test(route.param || '') ? route.param : '';
      if (query) Object.assign(ui, { emission: 'uid', page: 1 });
      minersMount(body, meta.netuid, query);
    }
    if (EXTRAS[meta.netuid]?.sections[route.section]) EXTRAS[meta.netuid].sections[route.section].mount?.(body, route);
    if (meta.details?.some(([id]) => id === route.section)) bindDetails(body);
    root.addEventListener('change', event => {
      if (event.target.id === 'git-repo') { ui.repo = event.target.value; ui.gitPage = 1; this.update(route); }
    });
    root.addEventListener('click', event => {
      const button = event.target.closest('button');
      if (!button) return;
      const { emission, uidPage, gitKind, gitPage, watch, postFilter } = button.dataset;
      if (postFilter) { ui.posts = postFilter; this.update(route); }
      if (emission) { ui.emission = emission; ui.page = 1; minersUpdate(meta.netuid); }
      if (uidPage) { ui.page += Number(uidPage); minersUpdate(meta.netuid); }
      if (gitKind) { ui.kind = gitKind; ui.gitPage = 1; this.update(route); }
      if (gitPage) { ui.gitPage += Number(gitPage); this.update(route); }
      if (watch) {
        if (state.watch.has(watch)) state.watch.delete(watch); else state.watch.add(watch);
        saveWatchlist();
        minersUpdate(meta.netuid);
      }
    });
  },
  update(route) {
    const meta = subnetByNetuid(route.netuid);
    const totals = document.getElementById('subnet-figures');
    const totalsHtml = figures(meta);
    if (totals.markup !== totalsHtml) { totals.markup = totalsHtml; totals.innerHTML = totalsHtml; }
    const body = document.getElementById('section-body');
    const extra = EXTRAS[meta.netuid]?.sections[route.section];
    if (extra) extra.update(body, route);
    else if (meta.details?.some(([id]) => id === route.section)) renderDetails(body, meta.netuid, route.section);
    else if (route.section === 'miners') minersUpdate(meta.netuid);
    else if (route.section === 'github') body.innerHTML = githubBody(meta);
    else if (route.section === 'discord') body.innerHTML = discordBody(meta.netuid);
    else if (route.section === 'emissions') {
      body.innerHTML = emissions(meta);
      route.updateHistory();
    } else {
      route.updateCompetitions();
      route.updateHistory();
    }
  },
};
