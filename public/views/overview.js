// Home: every followed subnet side by side (robotics first, then the ones watched alongside), what changed, and what comes next.
import { isRobotics, SUBNETS } from '../lib/subnets.js';
import { chainIsLive, chainOf, overview, state, STATIC } from '../lib/store.js';
import { badge, date, empty, escape, link, relative, score, share, signedShare, tao, when } from '../lib/ui.js';
import { eventList, healthState, isOpen, leadCompetition, minerTaoPerDay, nextStep, who } from './common.js';
import { competitionStatus } from '../lib/competitions.js';
import { dailyAllocation, taoText } from '../lib/money.js';

function subnetCard(subnet) {
  const meta = SUBNETS.find(item => item.netuid === subnet.netuid);
  const lead = leadCompetition(subnet);
  const step = lead && nextStep(lead);
  const chain = chainOf(subnet.netuid);
  const health = healthState(subnet);
  const others = subnet.competitions.length - (lead ? 1 : 0);
  const posts = state.data.discord?.data?.[subnet.netuid]?.posts || [];
  const latestNews = posts.find(post => post.important) || null;
  return '<a class="subnet-card" href="#sn/' + subnet.netuid + '">' +
    '<div class="subnet-card-top"><span class="subnet-id">SN' + subnet.netuid + '</span><strong>' + escape(meta?.name || subnet.name) + '</strong>' +
    (isRobotics(meta) ? '' : '<small class="subnet-tag" title="Watched alongside the robotics subnets">Not robotics</small>') +
    '<i class="health-dot ' + health + '" title="' + ({ ok: 'All sources responding', partial: 'Some sources failing', down: 'All sources failing' })[health] + '"></i></div>' +
    (lead ? '<div class="subnet-lead"><span class="subnet-lead-name">' + escape(lead.name) + '</span>' + badge(competitionStatus(lead)) + '</div>' +
      '<dl class="subnet-facts"><div><dt>Champion</dt><dd>' + (lead.champion ? who(lead.champion) + ' · ' + score(lead.champion.score) : 'None yet') + '</dd></div>' +
      '<div><dt>Next step</dt><dd>' + (step ? escape(step.label) + ' ' + when(step.at) : 'None scheduled') + '</dd></div></dl>' +
      (others > 0 ? '<small class="subnet-more">+' + others + ' more listed</small>' : '')
      : '<p class="subnet-lead empty-lead">No competition listed.</p>') +
    (latestNews ? '<div class="subnet-news" title="' + escape(latestNews.text) + '"><span>Team</span><em>' + escape(latestNews.text.replaceAll('*', '').split('\n').find(line => line.trim()) || '') + '</em><small>' + escape(date(latestNews.at)) + '</small></div>' : '') +
    '<dl class="subnet-chain"><div><dt>Injected share</dt><dd>' + share(chain.emissionShare) + '</dd></div>' +
    '<div><dt>α 1 d</dt><dd class="' + (chain.priceChange1d > 0 ? 'up' : chain.priceChange1d < 0 ? 'down' : '') + '">' + signedShare(chain.priceChange1d) + '</dd></div>' +
    '<div><dt>Register</dt><dd>' + tao(chain.registrationCost) + '</dd></div>' +
    '<div><dt>Miners earning</dt><dd>' + (chain.earningMiners ?? '—') + '</dd></div>' +
    '<div><dt>Miners TAO-eq / day</dt><dd>' + taoText(minerTaoPerDay(chain)) + '</dd></div>' +
    '<div><dt>Pool TAO / day</dt><dd>' + tao(Number.isFinite(chain.taoPerBlock) ? chain.taoPerBlock * 7200 : null) + '</dd></div></dl></a>';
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
  const steps = subnets.flatMap(subnet => subnet.competitions.map(competition => ({ subnet, competition, step: nextStep(competition) })))
    .filter(item => item.step).sort((a, b) => Date.parse(a.step.at) - Date.parse(b.step.at));
  if (!steps.length) return empty(subnets.length ? 'No upcoming steps are published.' : 'Loading schedules…');
  return '<ul class="activity-list">' + steps.map(({ subnet, competition, step }) => {
    const soon = Date.parse(step.at) - Date.now() <= 24 * 3600_000;
    return '<li><span class="emission-rank">SN' + subnet.netuid + '</span><div>' + link(competition.url, competition.name) +
      '<small class="activity-meta">' + escape(subnet.name + ' · ' + step.label) + '</small></div><div class="activity-tail">' +
      (soon ? badge('Within 24 h') : '') + '<small><strong>' + escape(relative(step.at)) + '</strong></small><small>' + date(step.at) + '</small></div></li>';
  }).join('') + '</ul>';
}

export function freshness() {
  const feed = state.data.overview;
  if (!feed) return escape(state.errors.overview || 'Loading the latest snapshot…');
  const age = Date.now() - Date.parse(feed.checkedAt);
  const discord = state.data.discord;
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
    const named = list => list.map(subnet => escape(subnet.name) + ' (SN' + subnet.netuid + ')').join(', ');
    const watched = SUBNETS.filter(subnet => !isRobotics(subnet));
    root.innerHTML = '<div class="view-heading"><h1>Robotics subnets</h1><p>' + named(SUBNETS.filter(isRobotics)) +
      ': competitions, champions, deadlines, chain state, team announcements and code changes.' +
      (watched.length ? ' Also watched, not robotics: ' + named(watched) + '.' : '') + '</p></div>' +
      '<div class="table-note freshness" id="freshness" role="status"></div><div class="subnet-grid" id="subnet-grid"></div>' +
      '<div class="overview-panels section-block">' +
      '<section class="panel"><div class="panel-heading"><div><h2>What changed</h2><p>The latest events across all subnets. Alerts also go to Telegram.</p></div>' +
      '<a class="button" href="#events">All events</a></div><div id="overview-events"></div></section>' +
      '<section class="panel"><div class="panel-heading"><div><h2>Coming up</h2><p>The next scheduled step of every competition, soonest first.</p></div></div><div id="overview-upcoming"></div></section></div>' +
      '<section class="panel section-block"><div class="panel-heading"><div><h2>Side by side</h2><p>Chain figures from Metagraphed; activity from Discord and GitHub. Select a subnet for details.</p></div></div><div id="overview-compare"></div></section>';
  },
  update() {
    const subnets = overview();
    document.getElementById('freshness').innerHTML = freshness();
    document.getElementById('subnet-grid').innerHTML = subnets.map(subnetCard).join('') || (state.data.overview ? empty('No subnets in this snapshot.') : '');
    const events = state.data.events;
    document.getElementById('overview-events').innerHTML = !events ? empty(state.errors.events || 'Loading events…') :
      (events.baseline && !events.data.length ? '<div class="table-note">The first snapshot set the baseline. Changes from the next build onwards appear here.</div>' : '') +
      eventList((events.data || []).slice(0, 12));
    document.getElementById('overview-upcoming').innerHTML = upcoming(subnets);
    const registry = state.data.overview?.data;
    const candidates = registry?.candidates;
    document.getElementById('overview-compare').innerHTML = (subnets.length ? comparison(subnets) : empty('Loading…')) +
      '<div class="table-note">' + (registry?.staleCandidates ? 'Registry data is delayed. Showing the last known coverage. ' : '') +
      (!Array.isArray(candidates) ? (registry ? 'Registry coverage is unavailable.' : 'Checking registry coverage…') : candidates.length
        ? 'Also tagged robotics by the Metagraphed registry, not monitored yet: ' + candidates.map(row => link('https://taostats.io/subnets/' + row.netuid, 'SN' + row.netuid + ' ' + row.name)).join(', ') + '.'
        : 'Every subnet the Metagraphed registry tags as robotics is monitored here. A newly tagged subnet raises an alert.') + '</div>';
  },
};
