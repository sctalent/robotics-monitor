// Pieces shared by the overview, the events page and the subnet pages.
import { chainIsLive, chainOf, state } from '../lib/store.js';
import { badge, date, empty, escape, keyCell, link, relative, score, short, table, when } from '../lib/ui.js';

// The miners' cut of a day's alpha in TAO at the spot price: all of it, or what is left after the burn.
export function minerPoolTaoPerDay(chain) {
  return Number.isFinite(chain?.minerPoolPerDay) && Number.isFinite(chain?.price) ? chain.minerPoolPerDay * chain.price : null;
}

export function minerTaoPerDay(chain) {
  const all = minerPoolTaoPerDay(chain);
  return all != null && Number.isFinite(chain.minerBurnedFraction) ? all * (1 - chain.minerBurnedFraction) : null;
}

// The on-chain roles of a metagraph row, from what it earns (the same rule as roleOf in src/chain.js): incentive makes
// it a miner (the burn UID's incentive is burned), dividends a validator. A permit holder earning nothing is a validator.
export function rolesOf(row, ownerHotkey) {
  if (!row) return ['Unregistered'];
  const roles = [];
  if (row.incentive > 0) roles.push(row.is_burn_uid ? 'Burn' : 'Miner');
  if (row.dividends > 0 || (row.validator_permit && !(row.incentive > 0))) roles.push('Validator');
  if (!roles.length) roles.push(row.is_burn_uid ? 'Burn' : 'Miner');
  return ownerHotkey && row.hotkey === ownerHotkey ? ['Owner', ...roles] : roles;
}

// A short "Live · block #…" or "Snapshot" marker for chain figures.
export function chainSource(chain) {
  if (chainIsLive() && Number.isSafeInteger(chain?.priceBlock)) return 'Live · price at block #' + chain.priceBlock.toLocaleString('en');
  return chainIsLive() ? 'Live' : 'From the last snapshot';
}

export function roleBadge(role) {
  if (!role) return '—';
  return '<div class="badge-list">' + [].concat(role).map(item => badge(item)).join('') + '</div>';
}

// Current UID, coldkey and roles of a hotkey on a subnet, from its loaded metagraph (for live tables in the page).
export function identityFor(netuid, hotkey) {
  const neurons = state.data['metagraph-' + netuid]?.data?.neurons;
  if (!neurons || !hotkey) return null;
  const row = neurons.find(item => item.hotkey === hotkey);
  const owner = state.data['owner-cut-' + netuid]?.data?.hotkey || chainOf(netuid).ownerHotkey;
  return { uid: row?.uid ?? null, coldkey: row?.coldkey || null, roles: rolesOf(row, owner) };
}

export function nextStep(competition) {
  return (competition.schedule || []).filter(step => Date.parse(step.at) > Date.now())
    .sort((a, b) => Date.parse(a.at) - Date.parse(b.at))[0] || null;
}

export function healthState(subnet) {
  const failing = subnet.health.filter(source => !source.ok).length;
  return failing === 0 ? 'ok' : failing === subnet.health.length ? 'down' : 'partial';
}

export function isOpen(competition) {
  return !['completed', 'archived', 'closed', 'ended'].includes(String(competition.stage || competition.status).toLowerCase());
}

export function leadCompetition(subnet) {
  const open = subnet.competitions.filter(isOpen);
  return open.find(item => item.champion) || open[0] || subnet.competitions[0] || null;
}

export function who(entry) {
  if (!entry) return '—';
  return entry.uid != null ? 'UID ' + escape(entry.uid) : entry.hotkey ? '<span class="mono">' + escape(short(entry.hotkey)) + '</span>' : '—';
}

export const EVENT_KINDS = [['all', 'All'], ['alert', 'Alerts'], ['champion', 'Champions'], ['stage', 'Competitions'], ['deadline', 'Deadlines'],
  ['rules', 'Rule changes'], ['code', 'Code changes'], ['discord', 'Announcements'], ['github', 'GitHub'], ['chain', 'Chain'],
  ['subnet', 'New subnets'], ['source', 'Sources']];

export function matchesKind(event, kind) {
  if (kind === 'all') return true;
  if (kind === 'alert') return event.severity === 'alert';
  if (kind === 'stage') return ['stage', 'competition'].includes(event.kind);
  return event.kind === kind;
}

export function eventList(events, { showSubnet = true } = {}) {
  if (!events.length) return empty('No events in this view yet. Events appear as the snapshots change.');
  return '<ul class="activity-list event-list">' + events.map(event => '<li><span class="severity sev-' + escape(event.severity) + '" title="' +
    escape(event.severity === 'alert' ? 'Alert · sent to Telegram' : 'Notice') + '"></span><div>' +
    (event.url ? link(event.url, event.title) : '<strong>' + escape(event.title) + '</strong>') +
    '<small class="activity-meta">' + escape([showSubnet ? (event.netuid ? 'SN' + event.netuid + ' ' + event.subnet : event.subnet) : null, event.detail].filter(Boolean).join(' · ')) +
    '</small></div><div class="activity-tail">' + badge(event.kind) + '<small>' + when(event.at) + '</small></div></li>').join('') + '</ul>';
}

export function competitionBlock(competition) {
  const schedule = competition.schedule || [];
  const finished = schedule.length && schedule.every(step => Date.parse(step.at) <= Date.now());
  const steps = schedule.map(step => {
    const past = Date.parse(step.at) <= Date.now();
    return '<li class="' + (past ? 'past' : '') + '"><span>' + escape(step.label) + '</span><span>' + date(step.at) + ' · ' + escape(relative(step.at)) + '</span></li>';
  }).join('');
  // A finished competition only needs its end date; its full timeline stays one click away.
  const timeline = !steps ? '' : finished
    ? '<details class="schedule-details"><summary>Ended ' + date(schedule.at(-1).at) + ' · ' + escape(relative(schedule.at(-1).at)) +
      ' · show timeline</summary><ul class="schedule-list">' + steps + '</ul></details>'
    : '<ul class="schedule-list">' + steps + '</ul>';
  const leaders = competition.leaders?.length ? table(['Rank', 'UID', 'Role', 'Hotkey', 'Coldkey', ['Score'], 'Detail'], competition.leaders.map(row => [
    row.rank ?? '—', row.uid == null ? '—' : '<strong>#' + escape(row.uid) + '</strong>', roleBadge(row.role),
    keyCell(row.hotkey), keyCell(row.coldkey), [score(row.score)], escape(row.detail || ''),
  ])) : empty(competition.champion ? 'Only the champion is published.' : 'No public standings yet.');
  const champion = competition.champion;
  // Sources often keep the status "active" through every stage, so it is shown only when it says something else.
  const status = competition.status && competition.status !== competition.stage && competition.status !== 'active';
  return '<h3 class="split-heading">' + link(competition.url, competition.name) + ' ' + (competition.stage ? badge(competition.stage) : '') +
    (status ? ' ' + badge(competition.status) : '') + '</h3>' +
    '<div class="table-note">' + escape([competition.kind, competition.entries != null ? competition.entries + ' entries' : null].filter(Boolean).join(' · ')) +
    (competition.note ? '<br>' + escape(competition.note) : '') + '</div>' +
    (champion ? '<div class="champion-line"><strong>Champion ' + who(champion) + '</strong>' + roleBadge(champion.role) +
      '<span>score ' + score(champion.score) + '</span>' + (champion.since ? '<span>since ' + escape(champion.since) + '</span>' : '') +
      '<span class="champion-key">hotkey ' + keyCell(champion.hotkey) + '</span><span class="champion-key">coldkey ' + keyCell(champion.coldkey) + '</span></div>' : '') +
    timeline + leaders;
}
