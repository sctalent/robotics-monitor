// Home: every followed subnet side by side (robotics first, then the ones watched alongside), what changed, and what comes next.
import { isRobotics, SUBNETS, subnetName } from '../lib/subnets.js';
import { chainIsLive, chainOf, overview, state, STATIC } from '../lib/store.js';
import { ago, badge, countdown, date, empty, escape, link, meter, money, paint, relative, share, signedShare, skeleton, table, tao, timestamp } from '../lib/ui.js';
import { healthState, isOpen, kindIcon, kindName, leadCompetition, minerTaoPerDay, nextStep, who } from './common.js';
import { competitionStatus } from '../lib/competitions.js';
import { dailyAllocation, taoText } from '../lib/money.js';
import { DAY, groupAlerts, scheduleLanes } from '../lib/timeline.js';

// The table's order survives a visit to another page.
const view = { sort: 'default', reverse: false, show: 'all' };

function competitionHref(subnet, item) {
  return '#sn/' + subnet.netuid + '/competitions' + (item ? '/' + encodeURIComponent(item.id) : '');
}

function upcomingSteps(subnets) {
  return subnets.flatMap(subnet => subnet.competitions.map(competition => ({ subnet, competition, step: nextStep(competition), schedule: competition.schedule })))
    .filter(item => item.step).sort((a, b) => Date.parse(a.step.at) - Date.parse(b.step.at));
}

const isSoon = step => Date.parse(step.at) - Date.now() <= DAY;

// ---- Schedule board ----

function figure(label, value, detail, href, tone = '') {
  const body = '<span>' + label + '</span><strong>' + value + '</strong><small>' + detail + '</small>';
  return href ? '<a class="stat ' + tone + '" href="' + href + '">' + body + '</a>' : '<div class="stat ' + tone + '">' + body + '</div>';
}

// The questions to answer first: what is due, what is running, what it pays, what changed, and whether the data is current.
function nextUp(subnets, events) {
  if (!subnets.length) return state.errors.overview ? empty(state.errors.overview) : skeleton(5, 'Loading the next deadline…');
  const upcoming = upcomingSteps(subnets);
  const next = upcoming[0];
  const running = subnets.map(subnet => subnet.competitions.filter(isOpen).length);
  const known = subnets.map(subnet => minerTaoPerDay(chainOf(subnet.netuid))).filter(Number.isFinite);
  const alerts = (events || []).filter(event => event.severity === 'alert' && event.kind !== 'source' && Date.parse(event.at) >= Date.now() - DAY);
  const late = subnets.filter(subnet => subnet.health.some(source => !source.ok));
  return '<div class="next-up' + (next && isSoon(next.step) ? ' soon' : '') + '"><span>Next deadline</span>' + (next
    ? countdown(next.step.at) + '<a href="' + competitionHref(next.subnet, next.competition) + '">' + escape(next.competition.name) + '</a><small>' +
      escape(next.subnet.name + ' · ' + next.step.label + ' ' + date(next.step.at)) + '</small>'
    : '<strong>None published</strong><small>No subnet lists an upcoming date.</small>') + '</div><div class="board-figures">' +
    figure('Running', running.reduce((sum, count) => sum + count, 0), 'on ' + running.filter(Boolean).length + ' of ' + subnets.length + ' subnets') +
    figure('Miners earn', known.length ? money(known.reduce((sum, value) => sum + value, 0), '') : '—',
      'TAO-eq a day' + (known.length === subnets.length ? '' : ', ' + known.length + ' of ' + subnets.length + ' subnets')) +
    figure('Alerts', events ? alerts.length : '—', 'in 24 hours', '#events/alerts') +
    (late.length ? figure('Sources', late.length + ' delayed', escape(late.map(subnet => subnet.name).join(', ')), '#sn/' + late[0].netuid + '/emissions', 'warn')
      : figure('Sources', 'Current', 'all ' + subnets.length + ' subnets')) + '</div>';
}

const dayLabel = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric' });

function schedule(subnets) {
  if (!subnets.length) return state.errors.overview ? '' : skeleton(6, 'Loading schedules…');
  const items = upcomingSteps(subnets);
  const dated = new Set(items.map(item => item.competition));
  const undated = subnets.map(subnet => [subnet, subnet.competitions.filter(item => isOpen(item) && !dated.has(item)).length]).filter(([, count]) => count);
  const missing = undated.length ? '<p class="lane-note">Running without a published end date: ' + undated.map(([subnet, count]) =>
    '<a href="' + competitionHref(subnet) + '">' + escape(subnet.name) + '</a> ' + count).join(', ') + '</p>' : '';
  if (!items.length) return empty('No upcoming dates are published.') + missing;
  // Whole minutes, so the board is redrawn at most once a minute.
  const board = scheduleLanes(items, Math.floor(Date.now() / 60_000) * 60_000);
  const left = value => 'left:' + value.toFixed(2) + '%';
  const every = board.days.length > 8 ? 2 : 1;
  return '<div class="lanes"><div class="lane-grid" aria-hidden="true">' + board.days.map((day, index) => '<i style="' + left(day.left) + '">' +
      (index % every === 0 && Math.abs(day.left - board.now) > 5 && day.left < 95 ? '<span>' + escape(dayLabel.format(day.at)) + '</span>' : '') + '</i>').join('') +
    '<i class="lane-now" style="' + left(board.now) + '"><span>Now</span></i></div><ol>' + board.lanes.map(({ subnet, competition, step, segments, due }) => {
      const steps = (competition.schedule || []).map(item => item.label + ': ' + date(item.at)).join('\n');
      return '<li><a class="lane' + (isSoon(step) ? ' soon' : '') + '" href="' + competitionHref(subnet, competition) + '" title="' + escape(steps) + '"><span class="lane-name"><strong>' + escape(competition.name) +
        '</strong><small>' + escape(subnet.name) + '</small></span><span class="lane-track" aria-hidden="true">' +
        segments.map(segment => '<i class="' + segment.phase + '" style="' + left(segment.left) + ';width:' + segment.width.toFixed(2) + '%"></i>').join('') +
        (due == null ? '' : '<b style="' + left(due) + '"></b>') + '</span><span class="lane-due"><strong>' + escape(relative(step.at)) + '</strong><small>' + escape(step.label) + '</small></span></a></li>';
    }).join('') + '</ol></div>' + missing;
}

// ---- Subnet table ----

// Each column starts in the direction that answers its question: soonest, highest, latest.
const COLUMNS = [['default', 'Subnet'], ['deadline', 'Competition'], [null, 'Leader'], ['reward', 'Miners, TAO-eq / day'], ['price', 'Price, 7 days'], ['activity', 'Latest change']];
const SORTERS = {
  deadline: row => row.step ? -Date.parse(row.step.at) : null,
  reward: row => row.miners,
  price: row => row.chain.priceChange7d,
  activity: row => row.latest ? Date.parse(row.latest.at) : null,
};

function scanRow({ subnet, lead, step, miners, chain, latest }, max) {
  const bad = subnet.health.filter(source => !source.ok).map(source => source.name);
  const more = subnet.competitions.filter(isOpen).length - 1;
  const quote = (chainIsLive(subnet.netuid) ? 'Finalized Finney quote' : 'Latest available chain quote') + (chain.priceBlock ? ' · block #' + chain.priceBlock.toLocaleString('en') : '');
  const change = chain.priceChange7d;
  return '<tr role="row"' + (lead ? '' : ' class="quiet"') + '><td role="cell" class="scan-identity"><a href="' + competitionHref(subnet) +
    '"><span class="subnet-id">SN' + subnet.netuid + '</span><strong>' + escape(subnet.name) + '</strong></a>' +
      (bad.length ? '<a class="late-note" href="#sn/' + subnet.netuid + '/emissions" title="' + escape(bad.join(', ')) + '">' + (bad.length > 1 ? bad.length + ' sources' : 'Source') + ' delayed</a>' : '') + '</td>' +
    (lead ? '<td role="cell" class="scan-competition"><a href="' + competitionHref(subnet, lead) + '">' + escape(lead.name) + '</a>' + (more > 0 && isOpen(lead) ? ' <a class="more" href="' + competitionHref(subnet) + '">+' + more + ' more</a>' : '') + '<div>' + badge(competitionStatus(lead)) +
        (step ? '<span class="' + (isSoon(step) ? 'soon' : '') + '" title="' + escape(timestamp(step.at)) + '">' + escape(step.label + ' ' + relative(step.at)) + '</span>' : '') +
        '</div></td>' +
      '<td role="cell" class="scan-leader">' + (lead.champion ? '<span class="scan-mobile-label">Leader </span>' + who(lead.champion) : '<span class="none">—</span>') + '</td>'
      : '<td role="cell" class="scan-competition" colspan="2"><span class="none">No public competition</span></td>') +
    '<td role="cell" class="scan-amount"><a href="#sn/' + subnet.netuid + '/emissions" title="' + escape(taoText(miners) + ' a day · ' + quote) + '">' +
      money(miners, '') + '<span class="scan-mobile-label"> TAO-eq / day</span>' + meter(miners, max) + '</a></td>' +
    '<td role="cell" class="scan-price">' + (Number.isFinite(chain.price) ? '<span title="' + escape(chain.price + ' τ · ' + quote) + '">' + tao(chain.price) + '</span>' : '<span class="none">—</span>') +
      (Number.isFinite(change) ? '<small class="' + (change < 0 ? 'down' : 'up') + '">' + signedShare(change) + '</small>' : '') + '</td>' +
    '<td role="cell" class="scan-latest">' + (latest ? '<a href="#events/all/' + subnet.netuid + '" title="' + escape(latest.title) + '"><span>' + escape(latest.title) + '</span><small>' +
      escape(kindName(latest.kind)) + ' · ' + escape(relative(latest.at)) + '</small></a>' : '<span class="none">—</span>') + '</td></tr>';
}

function scanRows(subnets, events) {
  if (!subnets.length) return state.errors.overview ? empty(state.errors.overview) : skeleton(12, 'Loading subnets…');
  const { sort, reverse, show } = view;
  const robotics = subnet => isRobotics(SUBNETS.find(item => item.netuid === subnet.netuid));
  const rows = subnets.filter(subnet => show === 'all' || robotics(subnet) === (show === 'robotics')).map(subnet => {
    // Sorted by deadline, a subnet is represented by the competition that is due first.
    const soonest = sort === 'deadline' ? upcomingSteps([subnet])[0] : null;
    const lead = soonest?.competition || leadCompetition(subnet);
    const chain = chainOf(subnet.netuid);
    return { subnet, lead, step: soonest?.step || (lead && nextStep(lead)), chain, miners: minerTaoPerDay(chain),
      latest: events?.find(event => event.netuid === subnet.netuid && event.kind !== 'source') };
  });
  const value = SORTERS[sort];
  // Rows without a figure stay last in both directions.
  if (value) rows.sort((a, b) => {
    const [x, y] = [value(a), value(b)];
    return Number.isFinite(x) && Number.isFinite(y) ? (reverse ? x - y : y - x) : Number.isFinite(y) - Number.isFinite(x);
  });
  const max = Math.max(0, ...rows.map(row => row.miners).filter(Number.isFinite));
  const grouped = !value && show === 'all';
  return '<div class="scan-table"><table role="table" aria-label="Subnet overview"><thead role="rowgroup"><tr role="row">' + COLUMNS.map(([id, label]) => {
    const active = id && id === sort && id !== 'default';
    // The deadline sorter runs on negated times, so its natural order reads as ascending dates.
    const direction = active ? ((id === 'deadline') !== reverse ? 'ascending' : 'descending') : 'none';
    return '<th scope="col" role="columnheader"' + (id ? ' aria-sort="' + direction + '"' : '') + '>' +
      (id ? '<button type="button" id="sort-' + id + '" data-sort="' + id + '">' + label + '</button>' : label) + '</th>';
  }).join('') + '</tr></thead><tbody role="rowgroup">' +
    rows.map((row, index) => (grouped && !robotics(row.subnet) && (index === 0 || robotics(rows[index - 1].subnet))
      ? '<tr role="row" class="scan-group"><td role="cell" colspan="6">Also watched, not robotics</td></tr>' : '') + scanRow(row, max)).join('') + '</tbody></table></div>';
}

// ---- Alerts ----

function alertGroups(feed) {
  if (!feed) return state.errors.events ? empty(state.errors.events) : skeleton(6, 'Loading alerts…');
  const groups = groupAlerts(feed.data || []).slice(0, 12);
  if (!groups.length) return empty('No alerts in the last 24 hours.');
  return '<ul class="alert-groups">' + groups.map(({ event, kind, more }) => '<li>' + kindIcon(event) + '<div><div class="event-title">' +
    (event.url ? link(event.url, event.title) : '<strong>' + escape(event.title) + '</strong>') + '</div><p>' +
    (event.netuid ? '<a href="#sn/' + event.netuid + '">' + escape(subnetName(event)) + '</a> · ' : '') + ago(event.at) +
    (more ? ' · <a class="detail-link" href="#events/' + kind + (event.netuid && kind !== 'source' ? '/' + event.netuid : '') + '">' + more + ' more like this</a>' : '') + '</p></div></li>').join('') + '</ul>';
}

function comparison(subnets) {
  const rows = subnets.map(subnet => {
    const meta = SUBNETS.find(item => item.netuid === subnet.netuid);
    const chain = chainOf(subnet.netuid);
    const open = subnet.competitions.filter(isOpen).length;
    const allocation = dailyAllocation(chain);
    const discord = state.data.discord?.data?.[subnet.netuid];
    const github = state.data['github-' + meta?.github]?.data?.find(row => row.kind === 'commits' || row.kind === 'releases');
    const top = chain.topOperators?.[0];
    return [
      '<a class="detail-link" href="#sn/' + subnet.netuid + '"><strong>SN' + subnet.netuid + '</strong> ' +
        escape(meta?.name || subnet.name) + '</a>' + (isRobotics(meta) ? '' : ' <small class="subnet-tag">Not robotics</small>'),
      [open + ' / ' + subnet.competitions.length], [share(chain.emissionShare)], [money(minerTaoPerDay(chain), '')],
      [money(allocation.withheld, '')], [money(allocation.validator, '')], [money(allocation.owner, '')],
      [Number.isFinite(chain.price) ? chain.price.toFixed(5) : '—'], [tao(chain.registrationCost)],
      [(chain.earningMiners ?? '—') + ' / ' + (chain.uids ?? '—')], [chain.earningColdkeys ?? '—'], [share(top?.share)],
      ago(discord?.stats?.lastMessageAt), ago(github?.date),
      badge(({ ok: 'Responding', partial: 'Partial', down: 'Failing' })[healthState(subnet)]),
    ];
  });
  const headers = ['Subnet', ['Running / listed'], ['Injected share'], ['Miners'], ['Withheld'], ['Validators'], ['Owner'],
    ['Token price, TAO'], ['Register'], ['Earning miners / UIDs'], ['Earning coldkeys'], ['Top operator'], 'Last Discord', 'Last code', 'Sources'];
  return table(headers, rows, 'Subnet comparison') + '<div class="table-note">Miners, withheld, validators and owner are TAO-eq a day at each subnet’s on-chain quote, before swap costs. ' +
    'Injected share is actual TAO liquidity. Validators include stakers.</div>';
}

export function freshness(compact = false) {
  const feed = state.data.overview;
  if (!feed) return escape(state.errors.overview || 'Loading the latest snapshot…');
  const age = Date.now() - Date.parse(feed.checkedAt);
  const discord = state.data.discord;
  if (compact) return '<span title="' + escape(timestamp(feed.checkedAt)) + '">Snapshot ' + escape(relative(feed.checkedAt)) + '</span>' +
    (chainIsLive() ? ' · Finney finalized' : ' · Chain snapshot') +
    (age > 30 * 60_000 ? ' · <strong class="stale-text">Snapshot delayed</strong>' : '');
  return 'Snapshot ' + date(feed.checkedAt) + ' · ' +
    (STATIC ? 'The build refreshes it about every 5 minutes and GitHub about every 15 minutes.' : 'Read live by this server.') +
    (chainIsLive() ? ' Finney finalized block #' + chainOf(state.route.netuid ?? SUBNETS[0].netuid).block.toLocaleString('en') + '.' : ' Showing the latest available chain data.') +
    (discord?.checkedAt ? ' Discord ' + escape(date(discord.checkedAt)) + (discord.stale ? ' (delayed)' : '') + '.' : '') +
    (age > 30 * 60_000 ? ' <strong class="stale-text">This snapshot is over 30 minutes old.</strong>' : '');
}

export const overviewView = {
  title: 'Overview',
  load(load, route, force) {
    load('overview', '/api/overview', force);
    load('events', '/api/events', force);
    load('discord', '/api/discord', force);
    for (const subnet of SUBNETS) load('github-' + subnet.github, '/api/github?org=' + encodeURIComponent(subnet.github), force);
  },
  mount(root) {
    root.innerHTML = '<h1 class="sr-only">Overview</h1>' +
      '<section class="panel board overview-board" aria-label="Schedule"><div class="board-lead" id="overview-next"></div><div class="board-schedule" id="overview-schedule"></div></section>' +
      '<div class="overview-layout"><section class="panel"><div class="panel-heading scan-toolbar"><h2>Subnets</h2><p id="freshness" role="status"></p>' +
      '<label class="select scan-sort">Sort <select id="overview-sort">' + [['default', 'Default order'], ['deadline', 'Next deadline'], ['reward', 'Miner allocation'], ['price', 'Price change'], ['activity', 'Latest change']]
        .map(([id, label]) => '<option value="' + id + '">' + label + '</option>').join('') + '</select></label>' +
      '<div class="switcher" role="group" aria-label="Show">' + [['all', 'All'], ['robotics', 'Robotics'], ['watched', 'Also watched']]
        .map(([id, label]) => '<button type="button" data-show="' + id + '">' + label + '</button>').join('') + '</div></div><div id="overview-scan"></div></section>' +
      '<section class="panel"><div class="panel-heading"><h2>Alerts in 24 hours</h2><a class="detail-link" href="#events/alerts">All alerts</a></div><div id="overview-events"></div></section></div>' +
      '<details class="panel overview-detail section-block"><summary>Compare all subnets</summary><div id="overview-compare"></div></details>';
    root.querySelector('#overview-sort').addEventListener('change', event => { Object.assign(view, { sort: event.target.value, reverse: false }); this.update(); });
    root.addEventListener('click', event => {
      const { sort, show } = event.target.closest('button')?.dataset || {};
      // A second click turns the order around; a third returns to the usual one.
      if (sort) Object.assign(view, sort !== view.sort ? { sort, reverse: false } : view.reverse ? { sort: 'default', reverse: false } : { reverse: sort !== 'default' });
      if (show) view.show = show;
      if (sort || show) this.update();
    });
  },
  update() {
    const subnets = overview();
    const events = state.data.events;
    const set = (id, html) => paint(document.getElementById(id), html);
    set('freshness', freshness(true));
    set('overview-next', nextUp(subnets, events?.data));
    set('overview-schedule', schedule(subnets));
    set('overview-scan', scanRows(subnets, events?.data));
    set('overview-events', alertGroups(events));
    document.getElementById('overview-sort').value = view.sort;
    for (const button of document.querySelectorAll('[data-show]')) button.setAttribute('aria-pressed', String(button.dataset.show === view.show));
    const registry = state.data.overview?.data;
    const candidates = registry?.candidates;
    set('overview-compare', (subnets.length ? comparison(subnets) : empty('Loading…')) +
      '<div class="table-note">' + (registry?.staleCandidates ? 'Registry data is delayed. Showing the last known coverage. ' : '') +
      (!Array.isArray(candidates) ? (registry ? 'Registry coverage is unavailable.' : 'Checking registry coverage…') : candidates.length
        ? 'Also tagged robotics by the Metagraphed registry, not monitored yet: ' + candidates.map(row => link('https://taostats.io/subnets/' + row.netuid, 'SN' + row.netuid + ' ' + row.name)).join(', ') + '.'
        : 'Every subnet the Metagraphed registry tags as robotics is monitored here. A newly tagged subnet raises an alert.') + '</div>');
  },
};
