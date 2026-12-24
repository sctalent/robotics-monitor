// Pieces shared by the overview, the events page and the subnet pages.
import { matchIdentity } from '../lib/roles.js';
import { chainIsLive, chainOf, graphOf } from '../lib/store.js';
import { ago, badge, date, empty, escape, exactTime, keyCell, link, relative, score, short, table, timestamp } from '../lib/ui.js';
import { competitionIsRunning } from '../lib/competitions.js';
import { dailyAllocation } from '../lib/money.js';

// The miners' cut of a day's alpha in TAO at the spot price: all of it, or what is left after the burn.
export function minerPoolTaoPerDay(chain) {
  return dailyAllocation(chain).minerGross;
}

export function minerTaoPerDay(chain) {
  return dailyAllocation(chain).minerNet;
}

// A short "Live · block #…" or "Snapshot" marker for chain figures.
export function chainSource(chain) {
  const blocks = [['emissions', chain.emissionBlock], ['split', chain.emissionSplit?.observedBlock], ['roles', chain.capturedAt ? chain.block : null], ['price', chain.priceBlock]]
    .filter(([, block]) => Number.isSafeInteger(block)).map(([label, block]) => label + ' #' + block.toLocaleString('en'));
  if (chainIsLive()) return 'Finney finalized block #' + chain.block.toLocaleString('en') + ' · emissions, split and UID roles';
  return ['Last available data', ...blocks].join(' · ');
}

export function roleBadge(role) {
  if (!role) return '—';
  return '<div class="badge-list">' + [].concat(role).map(item => badge(item)).join('') + '</div>';
}

// UID, roles and hotkey of one account in a single cell, so wide result tables keep their columns on screen.
export function accountCell({ uid, role, hotkey }) {
  if (uid == null && !hotkey) return '—';
  return '<div class="account"><div>' + (uid == null ? '<span class="none">No UID</span>' : '<strong>#' + escape(uid) + '</strong>') +
    (role && [].concat(role).length ? roleBadge(role) : '') + '</div>' + (hotkey ? keyCell(hotkey) : '') + '</div>';
}

// Current UID, coldkey and roles of a hotkey on a subnet, from its loaded metagraph (for live tables in the page).
export function identityFor(netuid, hotkey) {
  const graph = graphOf(netuid);
  if (!graph || !hotkey) return null;
  const entry = matchIdentity({ hotkey }, graph, chainOf(netuid).ownerHotkey);
  return { uid: entry.uid, coldkey: entry.coldkey, roles: entry.role };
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
  return competitionIsRunning(competition);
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

const dayFormat = new Intl.DateTimeFormat(undefined, { weekday: 'long', day: 'numeric', month: 'long' });
const clockFormat = new Intl.DateTimeFormat(undefined, { hour: '2-digit', minute: '2-digit' });

function dayLabel(at) {
  const day = value => new Date(value).toDateString();
  return day(at) === day(Date.now()) ? 'Today' : day(at) === day(Date.now() - 86400_000) ? 'Yesterday' : dayFormat.format(new Date(at));
}

function eventRow(event, byDay) {
  const alert = event.severity === 'alert';
  const time = byDay ? '<time datetime="' + escape(event.at) + '" title="' + escape(timestamp(event.at)) + '">' + escape(clockFormat.format(new Date(event.at))) + '</time>' : ago(event.at);
  const subnet = event.netuid ? '<a class="subnet-id" href="#sn/' + event.netuid + '" title="' + escape(event.subnet) + '">SN' + event.netuid + '</a>' : '';
  return '<li class="' + (alert ? 'is-alert' : '') + '"><span class="event-time">' + time + '</span><div class="event-main"><div class="event-title">' +
    (event.url ? link(event.url, event.title) : '<strong>' + escape(event.title) + '</strong>') + '</div>' +
    (event.detail ? '<p title="' + escape(event.detail) + '">' + escape(event.detail) + '</p>' : '') + '</div>' +
    '<div class="event-tags">' + subnet + badge(event.kind) + (alert ? '<span class="badge alert" title="Also sent to Telegram">Alert</span>' : '') + '</div></li>';
}

// byDay groups a long log under day headings; otherwise each row shows how long ago it happened.
export function eventList(events, { byDay = false } = {}) {
  if (!events.length) return empty('No events in this view yet. Events appear as the snapshots change.');
  let day = null;
  return '<ul class="event-list' + (byDay ? ' by-day' : '') + '">' + events.map(event => {
    const label = byDay ? dayLabel(event.at) : null;
    const heading = label !== day ? '<li class="event-day"><h2>' + escape(label) + '</h2></li>' : '';
    day = label;
    return heading + eventRow(event, byDay);
  }).join('') + '</ul>';
}

// The published schedule as a track: what has passed, what comes next, what follows.
export function scheduleTrack(schedule = []) {
  if (!schedule.length) return '';
  const steps = schedule.filter(step => Number.isFinite(Date.parse(step.at))).sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
  const next = steps.findIndex(step => Date.parse(step.at) > Date.now());
  return '<ol class="schedule-track" aria-label="Schedule">' + steps.map((step, index) => {
    const phase = next === -1 || index < next ? 'past' : index === next ? 'next' : 'later';
    return '<li class="' + phase + '"><strong>' + escape(step.label) + '</strong><span>' + escape(relative(step.at)) + '</span><time datetime="' + escape(step.at) +
      '" title="' + escape(timestamp(step.at)) + '">' + escape(date(step.at)) + '</time></li>';
  }).join('') + '</ol>';
}

export function competitionStandings(competition) {
  const leaders = competition.leaders || [];
  const champion = competition.champion;
  const listed = champion && leaders.some(row => champion.hotkey ? row.hotkey === champion.hotkey : row.uid === champion.uid);
  if (!leaders.length && !champion) return '';
  const submissionTimes = leaders.some(row => row.submittedAt);
  const details = leaders.some(row => row.detail);
  return '<h3 class="split-heading">Standings</h3>' +
    (champion && !listed ? '<div class="champion-line"><span class="champion-key">Leader</span>' + accountCell(champion) + '<span class="champion-key">Coldkey ' + keyCell(champion.coldkey) + '</span></div>' : '') +
    (leaders.length ? table([['Rank'], 'UID and hotkey', 'Coldkey', ['Score'], ...(submissionTimes ? ['Submitted'] : []), ...(details ? ['Detail'] : [])], leaders.map(row => [
      [row.rank == null ? '—' : '<strong>' + escape(row.rank) + '</strong>'], accountCell(row), keyCell(row.coldkey), [score(row.score)],
      ...(submissionTimes ? [exactTime(row.submittedAt)] : []), ...(details ? [escape(row.detail || '—')] : []),
    ]), 'Standings') : '<div class="table-note">Only the leader is published.</div>');
}
