// Home: every followed subnet side by side (robotics first, then the ones watched alongside), what changed, and what comes next.
import { isRobotics, SUBNETS } from '../lib/subnets.js';
import { chainIsLive, chainOf, overview, state, STATIC } from '../lib/store.js';
import { badge, date, empty, escape, link, relative, share, tao, when } from '../lib/ui.js';
import { eventList, healthState, isOpen, leadCompetition, minerTaoPerDay, nextStep, who } from './common.js';
import { competitionStatus } from '../lib/competitions.js';
import { dailyAllocation, taoText } from '../lib/money.js';

function competitionHref(subnet, item) {
  return '#sn/' + subnet.netuid + '/competitions' + (item ? '/' + encodeURIComponent(item.id) : '');
}

function compactStep(step) {
  return step ? '<span>' + escape(step.label) + '</span><time datetime="' + escape(step.at) +
    '" title="' + escape(date(step.at)) + '">' + escape(relative(step.at)) + '</time>' : '—';
}

function upcomingSteps(subnets) {
  return subnets.flatMap(subnet => subnet.competitions.map(competition => ({ subnet, competition, step: nextStep(competition) })))
    .filter(item => item.step).sort((a, b) => Date.parse(a.step.at) - Date.parse(b.step.at));
}

function attention(subnets, events) {
  const deadline = upcomingSteps(subnets).find(({ step }) => Date.parse(step.at) <= Date.now() + 86400_000);
  const latest = (events || []).find(event => event.severity === 'alert' && event.kind !== 'source' &&
    Date.parse(event.at) >= Date.now() - 86400_000);
  const delayed = subnets.filter(subnet => subnet.health.some(source => !source.ok));
  const rows = [];
  if (deadline) {
    const { subnet, competition, step } = deadline;
    rows.push(['Due within 24 h', competitionHref(subnet, competition), subnet.name + ' · ' + competition.name, compactStep(step)]);
  }
  if (delayed.length) {
    const first = delayed[0];
    const sources = first.health.filter(source => !source.ok).map(source => source.name).join(', ');
    rows.push(['Source delayed', '#sn/' + first.netuid + '/emissions', first.name + ' · ' + sources,
      delayed.length > 1 ? '+' + (delayed.length - 1) + ' more affected subnets' : 'Showing the latest available data']);
  }
  if (latest) rows.push(['Latest alert', '#events/alerts', latest.title, escape(relative(latest.at))]);
  if (!rows.length) return empty(subnets.length && events ? 'No deadlines, source issues or alerts to flag.' : 'Checking deadlines and alerts…');
  return '<ul class="attention-list">' + rows.map(([label, href, title, detail]) =>
    '<li><span>' + escape(label) + '</span><a href="' + href + '">' + escape(title) + '</a><small>' + detail + '</small></li>').join('') + '</ul>';
}

function scanRows(subnets, sort, filter) {
  const visible = filter === 'all' ? subnets : subnets.filter(subnet => {
    const robotics = isRobotics(SUBNETS.find(item => item.netuid === subnet.netuid));
    return filter === 'robotics' ? robotics : !robotics;
  });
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
  return '<div class="scan-table"><table role="table" aria-label="Subnet overview"><thead role="rowgroup"><tr role="row">' +
    ['Subnet', 'Competition', 'Next milestone', 'Leader', 'Miners · TAO-eq/day', 'Sources'].map(label =>
      '<th scope="col" role="columnheader">' + label + '</th>').join('') + '</tr></thead><tbody role="rowgroup">' +
    rows.map(({ subnet, lead, step, miners }) => {
      const bad = subnet.health.filter(source => !source.ok).map(source => source.name);
      const chain = chainOf(subnet.netuid);
      const running = subnet.competitions.filter(isOpen).length;
      return '<tr role="row"><td role="cell" class="scan-identity"><a href="' + competitionHref(subnet) +
        '"><span class="subnet-id">SN' + subnet.netuid + '</span><strong>' + escape(subnet.name) + '</strong></a></td>' +
        '<td role="cell" class="scan-competition">' + (lead ? '<a href="' + competitionHref(subnet, lead) + '">' + escape(lead.name) +
          '</a><div>' + badge(competitionStatus(lead)) + (running > 1 ? '<small>' + running + ' running</small>' : '') + '</div>' : 'No competition listed') + '</td>' +
        '<td role="cell" class="scan-milestone">' + (step ? '<a href="' + competitionHref(subnet, lead) + '">' + compactStep(step) + '</a>' : '—') + '</td>' +
        '<td role="cell" class="scan-leader"><span class="scan-mobile-label">Leader </span>' + who(lead?.champion) + '</td>' +
        '<td role="cell" class="scan-amount"><a href="#sn/' + subnet.netuid + '/emissions" title="' +
          (chainIsLive(subnet.netuid) ? 'Finalized Finney quote' : 'Latest available chain quote') +
          (chain.priceBlock ? ' · block #' + chain.priceBlock.toLocaleString('en') : '') + '"><span class="scan-mobile-label">Miners · </span>' + escape(taoText(miners)) +
        '<span class="scan-mobile-label"> / day</span></a></td>' +
        '<td role="cell" class="scan-health">' + (bad.length ? '<a href="#sn/' + subnet.netuid + '/emissions" title="' + escape(bad.join(', ')) +
          '">' + badge('Delayed') + '</a>' : '<span>OK</span>') + '</td></tr>';
    }).join('') + '</tbody></table></div>';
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
    return '<tr><td><a class="detail-link" href="#sn/' + subnet.netuid + '"><strong>SN' + subnet.netuid + '</strong> ' + escape(meta?.name || subnet.name) + '</a>' + (isRobotics(meta) ? '' : ' <small class="subnet-tag">Not robotics</small>') + '</td>' +
      '<td class="numeric">' + open + ' / ' + subnet.competitions.length + '</td>' +
      '<td class="numeric">' + share(chain.emissionShare) + '</td>' +
      '<td class="numeric">' + taoText(minerTaoPerDay(chain)) + '</td>' +
      '<td class="numeric">' + taoText(allocation.withheld) + '</td><td class="numeric">' + taoText(allocation.validator) + '</td><td class="numeric">' + taoText(allocation.owner) + '</td>' +
      '<td class="numeric">' + (Number.isFinite(chain.price) ? chain.price.toFixed(5) + ' τ' : '—') + '</td>' +
      '<td class="numeric">' + tao(chain.registrationCost) + '</td>' +
      '<td class="numeric">' + (chain.earningMiners ?? '—') + ' / ' + (chain.uids ?? '—') + '</td>' +
      '<td class="numeric">' + (chain.earningColdkeys ?? '—') + '</td>' +
      '<td class="numeric">' + (top?.share != null ? share(top.share) : '—') + '</td>' +
      '<td>' + (discord?.stats?.lastMessageAt ? when(discord.stats.lastMessageAt) : '—') + '</td>' +
      '<td>' + (github ? when(github.date) : '—') + '</td>' +
      '<td>' + badge(({ ok: 'Responding', partial: 'Partial', down: 'Failing' })[healthState(subnet)]) + '</td></tr>';
  }).join('');
  return '<div class="table-note">Reward budgets are TAO-equivalent estimates at each subnet’s displayed on-chain quote, before swap costs. Pool injection is actual TAO liquidity. Validator budgets include stakers.</div><div class="table-wrap" tabindex="0" role="region" aria-label="Subnet comparison"><table><thead><tr><th>Subnet</th><th class="numeric">Running / listed</th>' +
    '<th class="numeric" title="TAO injected into the pool, as a share of all TAO emitted per block">Injected share</th><th class="numeric">Miner TAO-eq / day</th><th class="numeric">Withheld TAO-eq / day</th><th class="numeric">Validator TAO-eq / day</th><th class="numeric">Owner TAO-eq / day</th><th class="numeric">Token price (TAO)</th><th class="numeric">Register</th><th class="numeric" title="UIDs earning mining incentive, of all registered UIDs">Earning miners / UIDs</th>' +
    '<th class="numeric">Earning coldkeys</th><th class="numeric">Top operator</th><th>Last Discord</th><th>Last code change</th><th>Sources</th></tr></thead><tbody>' + rows + '</tbody></table></div>';
}

function upcoming(subnets) {
  const steps = upcomingSteps(subnets);
  if (!steps.length) return empty(subnets.length ? 'No upcoming steps are published.' : 'Loading schedules…');
  return '<ul class="activity-list">' + steps.map(({ subnet, competition, step }) => {
    const soon = Date.parse(step.at) - Date.now() <= 24 * 3600_000;
    return '<li><span class="emission-rank">SN' + subnet.netuid + '</span><div>' + link(competition.url, competition.name) +
      '<small class="activity-meta">' + escape(subnet.name + ' · ' + step.label) + '</small></div><div class="activity-tail">' +
      (soon ? badge('Within 24 h') : '') + '<small><strong>' + escape(relative(step.at)) + '</strong></small><small>' + date(step.at) + '</small></div></li>';
  }).join('') + '</ul>';
}

export function freshness(compact = false) {
  const feed = state.data.overview;
  if (!feed) return escape(state.errors.overview || 'Loading the latest snapshot…');
  const age = Date.now() - Date.parse(feed.checkedAt);
  const discord = state.data.discord;
  if (compact) return '<span title="' + escape(date(feed.checkedAt)) + '">Snapshot ' + escape(relative(feed.checkedAt)) + '</span>' +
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
    root.innerHTML = '<div class="view-heading scan-heading"><h1>Subnet overview</h1><p id="freshness" role="status"></p></div>' +
      '<section class="panel attention-panel"><div class="panel-heading"><h2>Needs attention</h2>' +
      '<a class="detail-link" href="#events">All events</a></div><div id="overview-attention"></div></section>' +
      '<section class="panel section-block"><div class="panel-heading scan-toolbar"><h2>Subnets</h2><div>' +
      '<label>Show <select id="overview-filter"><option value="all">All subnets</option><option value="robotics">Robotics</option><option value="watched">Also watched</option></select></label>' +
      '<label>Sort <select id="overview-sort"><option value="default">Default order</option><option value="deadline">Next milestone</option><option value="reward">Miner allocation</option><option value="health">Source problems</option></select></label></div></div>' +
      '<div id="overview-scan"></div></section>' +
      '<details class="panel overview-detail section-block"><summary>Full subnet comparison</summary><div id="overview-compare"></div></details>' +
      '<div class="overview-panels section-block">' +
      '<section class="panel"><div class="panel-heading"><h2>Recent activity</h2><a class="detail-link" href="#events">All events</a></div><div id="overview-events"></div></section>' +
      '<section class="panel"><div class="panel-heading"><h2>Upcoming milestones</h2></div><div id="overview-upcoming"></div></section></div>';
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
    set('overview-attention', attention(subnets, events?.data));
    set('overview-scan', scanRows(subnets, document.getElementById('overview-sort').value, document.getElementById('overview-filter').value));
    set('overview-events', events ? eventList((events.data || []).slice(0, 8)) : empty(state.errors.events || 'Loading events…'));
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
