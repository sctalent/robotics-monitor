// Home: every followed subnet side by side (robotics first, then the ones watched alongside), what changed, and what comes next.
import { isRobotics, SUBNETS } from '../lib/subnets.js';
import { chainIsLive, chainOf, overview, state, STATIC } from '../lib/store.js';
import { ago, badge, date, empty, escape, link, meter, money, relative, share, table, tao, timestamp } from '../lib/ui.js';
import { eventList, healthState, isOpen, leadCompetition, minerTaoPerDay, nextStep, who } from './common.js';
import { competitionStatus } from '../lib/competitions.js';
import { dailyAllocation, taoText } from '../lib/money.js';

const DAY = 86400_000;

function competitionHref(subnet, item) {
  return '#sn/' + subnet.netuid + '/competitions' + (item ? '/' + encodeURIComponent(item.id) : '');
}

function compactStep(step) {
  return step ? '<span>' + escape(step.label) + '</span><time datetime="' + escape(step.at) +
    '" title="' + escape(timestamp(step.at)) + '">' + escape(relative(step.at)) + '</time>' : '—';
}

function upcomingSteps(subnets) {
  return subnets.flatMap(subnet => subnet.competitions.map(competition => ({ subnet, competition, step: nextStep(competition) })))
    .filter(item => item.step).sort((a, b) => Date.parse(a.step.at) - Date.parse(b.step.at));
}

function tile(label, value, detail, href, tone = '') {
  return '<a class="stat ' + tone + '" href="' + href + '"><span>' + label + '</span><strong>' + value + '</strong><small>' + detail + '</small></a>';
}

// The questions to answer first: what is running, what is due, what it pays, what changed, and whether the data is current.
function summary(subnets, events) {
  if (!subnets.length) return ['Running competitions', 'Next deadline', 'Miner allocation', 'Alerts in 24 h', 'Sources'].map(label => tile(label, '—', 'Loading…', '#overview')).join('');
  const running = subnets.map(subnet => subnet.competitions.filter(isOpen).length);
  const upcoming = upcomingSteps(subnets);
  const next = upcoming[0];
  const soon = upcoming.filter(({ step }) => Date.parse(step.at) <= Date.now() + DAY).length;
  const amounts = subnets.map(subnet => minerTaoPerDay(chainOf(subnet.netuid)));
  const known = amounts.filter(Number.isFinite);
  const alerts = (events || []).filter(event => event.severity === 'alert' && event.kind !== 'source' && Date.parse(event.at) >= Date.now() - DAY);
  const late = subnets.filter(subnet => subnet.health.some(source => !source.ok));
  return tile('Running competitions', running.reduce((sum, count) => sum + count, 0), 'on ' + running.filter(Boolean).length + ' of ' + subnets.length + ' subnets', '#overview') +
    (next ? tile('Next deadline', escape(relative(next.step.at)), escape(next.subnet.name + ' · ' + next.step.label + (soon > 1 ? ' · ' + soon + ' within 24 h' : '')),
      competitionHref(next.subnet, next.competition), soon ? 'warn' : '') : tile('Next deadline', 'None', 'No upcoming dates are published', '#overview')) +
    tile('Miner allocation', known.length ? money(known.reduce((sum, value) => sum + value, 0), 'TAO-eq / day') : '—',
      known.length === subnets.length ? 'all ' + subnets.length + ' subnets together' : known.length + ' of ' + subnets.length + ' subnets have a quote', '#overview') +
    tile('Alerts in 24 h', events ? alerts.length : '—', events ? escape(alerts[0] ? alerts[0].subnet + ' · ' + alerts[0].title : 'Nothing new') : 'Loading…', '#events/alerts', alerts.length ? 'alert' : '') +
    (late.length ? tile('Sources', late.length + ' delayed', escape(late.map(subnet => subnet.health.filter(source => !source.ok).map(source => source.name).join(', ')).join(', ')), '#sn/' + late[0].netuid + '/emissions', 'warn')
      : tile('Sources', 'All current', 'every subnet responding', '#overview', 'good'));
}

function scanRow({ subnet, lead, step, miners }, max) {
  const bad = subnet.health.filter(source => !source.ok).map(source => source.name);
  const chain = chainOf(subnet.netuid);
  const more = subnet.competitions.filter(isOpen).length - 1;
  const quote = (chainIsLive(subnet.netuid) ? 'Finalized Finney quote' : 'Latest available chain quote') + (chain.priceBlock ? ' · block #' + chain.priceBlock.toLocaleString('en') : '');
  return '<tr role="row"' + (lead ? '' : ' class="quiet"') + '><td role="cell" class="scan-identity"><a href="' + competitionHref(subnet) +
    '"><span class="subnet-id">SN' + subnet.netuid + '</span><strong>' + escape(subnet.name) + '</strong></a></td>' +
    (lead ? '<td role="cell" class="scan-competition"><a href="' + competitionHref(subnet, lead) + '">' + escape(lead.name) + '</a><div>' + badge(competitionStatus(lead)) +
        (more > 0 && isOpen(lead) ? '<small>+' + more + ' more running</small>' : '') + '</div></td>' +
      '<td role="cell" class="scan-milestone' + (step && Date.parse(step.at) <= Date.now() + DAY ? ' soon' : '') + '">' + (step ? compactStep(step) : '<span class="none">—</span>') + '</td>' +
      '<td role="cell" class="scan-leader"><span class="scan-mobile-label">Leader </span>' + (lead.champion ? who(lead.champion) : '<span class="none">—</span>') + '</td>'
      : '<td role="cell" class="scan-competition" colspan="3"><span class="none">No competition listed</span></td>') +
    '<td role="cell" class="scan-amount"><a href="#sn/' + subnet.netuid + '/emissions" title="' + escape(taoText(miners) + ' a day · ' + quote) + '">' +
      money(miners, '') + '<span class="scan-mobile-label"> TAO-eq / day</span>' + meter(miners, max) + '</a></td>' +
    '<td role="cell" class="scan-health">' + (bad.length ? '<a href="#sn/' + subnet.netuid + '/emissions" title="' + escape(bad.join(', ')) + '">' + badge('Delayed') + '</a>' : '<span>OK</span>') + '</td></tr>';
}

function scanRows(subnets, sort, filter) {
  const robotics = subnet => isRobotics(SUBNETS.find(item => item.netuid === subnet.netuid));
  const visible = filter === 'all' ? subnets : subnets.filter(subnet => robotics(subnet) === (filter === 'robotics'));
  const rows = visible.map(subnet => {
    const soonest = sort === 'deadline' ? upcomingSteps([subnet])[0] : null;
    const lead = soonest?.competition || leadCompetition(subnet);
    const step = soonest?.step || (lead && nextStep(lead));
    return { subnet, lead, step, miners: minerTaoPerDay(chainOf(subnet.netuid)) };
  });
  if (sort === 'reward') rows.sort((a, b) => (b.miners ?? -Infinity) - (a.miners ?? -Infinity));
  if (sort === 'deadline') rows.sort((a, b) => (a.step ? Date.parse(a.step.at) : Infinity) -
    (b.step ? Date.parse(b.step.at) : Infinity));
  if (sort === 'health') rows.sort((a, b) => a.subnet.health.every(source => source.ok) - b.subnet.health.every(source => source.ok));
  if (!rows.length) return empty(subnets.length ? 'No subnets match this filter.' : state.errors.overview || 'Loading subnets…');
  const max = Math.max(0, ...rows.map(row => row.miners).filter(Number.isFinite));
  const grouped = sort === 'default' && filter === 'all';
  return '<div class="scan-table"><table role="table" aria-label="Subnet overview"><thead role="rowgroup"><tr role="row">' +
    ['Subnet', 'Competition', 'Next milestone', 'Leader', 'Miners, TAO-eq / day', 'Source'].map(label =>
      '<th scope="col" role="columnheader">' + label + '</th>').join('') + '</tr></thead><tbody role="rowgroup">' +
    rows.map((row, index) => (grouped && !robotics(row.subnet) && (index === 0 || robotics(rows[index - 1].subnet))
      ? '<tr role="row" class="scan-group"><td role="cell" colspan="6">Also watched · not robotics</td></tr>' : '') + scanRow(row, max)).join('') + '</tbody></table></div>';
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

function upcoming(subnets) {
  const steps = upcomingSteps(subnets);
  if (!steps.length) return empty(subnets.length ? 'No upcoming steps are published.' : 'Loading schedules…');
  return '<ul class="deadline-list">' + steps.map(({ subnet, competition, step }) =>
    '<li class="' + (Date.parse(step.at) - Date.now() <= DAY ? 'soon' : '') + '"><time datetime="' + escape(step.at) + '" title="' + escape(timestamp(step.at)) + '"><strong>' +
      escape(relative(step.at)) + '</strong><small>' + escape(date(step.at)) + '</small></time><div><a href="' + competitionHref(subnet, competition) + '">' + escape(competition.name) +
      '</a><small>' + escape(subnet.name + ' · ' + step.label) + '</small></div></li>').join('') + '</ul>';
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
    root.innerHTML = '<div class="view-heading"><h1>Overview</h1><p id="freshness" role="status"></p></div>' +
      '<div class="stat-row" id="overview-summary"></div>' +
      '<div class="overview-layout"><section class="panel"><div class="panel-heading scan-toolbar"><h2>Subnets</h2><div>' +
      '<label>Show <select id="overview-filter"><option value="all">All subnets</option><option value="robotics">Robotics</option><option value="watched">Also watched</option></select></label>' +
      '<label>Sort <select id="overview-sort"><option value="default">Default order</option><option value="deadline">Next milestone</option><option value="reward">Miner allocation</option><option value="health">Source problems</option></select></label></div></div>' +
      '<div id="overview-scan"></div></section>' +
      '<div class="overview-rail"><section class="panel"><div class="panel-heading"><h2>Upcoming</h2></div><div id="overview-upcoming"></div></section>' +
      '<section class="panel"><div class="panel-heading"><h2>Latest alerts</h2><a class="detail-link" href="#events">All events</a></div><div id="overview-events"></div></section></div></div>' +
      '<details class="panel overview-detail section-block"><summary>Compare all subnets</summary><div id="overview-compare"></div></details>';
    for (const id of ['overview-sort', 'overview-filter']) root.querySelector('#' + id).addEventListener('change', () => this.update());
  },
  update() {
    const subnets = overview();
    const events = state.data.events;
    const set = (id, html) => {
      const element = document.getElementById(id);
      if (element.markup !== html) { element.markup = html; element.innerHTML = html; }
    };
    set('freshness', freshness(true));
    set('overview-summary', summary(subnets, events?.data));
    set('overview-scan', scanRows(subnets, document.getElementById('overview-sort').value, document.getElementById('overview-filter').value));
    set('overview-events', events ? eventList((events.data || []).filter(event => event.severity === 'alert').slice(0, 8)) : empty(state.errors.events || 'Loading events…'));
    set('overview-upcoming', upcoming(subnets));
    const registry = state.data.overview?.data;
    const candidates = registry?.candidates;
    set('overview-compare', (subnets.length ? comparison(subnets) : empty('Loading…')) +
      '<div class="table-note">' + (registry?.staleCandidates ? 'Registry data is delayed. Showing the last known coverage. ' : '') +
      (!Array.isArray(candidates) ? (registry ? 'Registry coverage is unavailable.' : 'Checking registry coverage…') : candidates.length
        ? 'Also tagged robotics by the Metagraphed registry, not monitored yet: ' + candidates.map(row => link('https://taostats.io/subnets/' + row.netuid, 'SN' + row.netuid + ' ' + row.name)).join(', ') + '.'
        : 'Every subnet the Metagraphed registry tags as robotics is monitored here. A newly tagged subnet raises an alert.') + '</div>');
  },
};
