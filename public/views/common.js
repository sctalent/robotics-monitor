// Pieces shared by the overview, the events page and the subnet pages.
import { matchIdentity } from '../lib/roles.js';
import { chainIsLive, chainOf, graphOf } from '../lib/store.js';
import { ago, badge, date, empty, escape, exactTime, icon, keyCell, link, relative, score, short, table, timestamp } from '../lib/ui.js';
import { datedSteps } from '../lib/timeline.js';
import { subnetName } from '../lib/subnets.js';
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

// The icon and name of each kind of event, the same on every list.
const KIND_STYLE = { champion: ['trophy', 'Champion'], stage: ['flag', 'Competition'], competition: ['flag', 'Competition'], deadline: ['clock', 'Deadline'],
  rules: ['rules', 'Rules'], code: ['commit', 'Code'], discord: ['chat', 'Announcement'], github: ['git', 'GitHub'], chain: ['chart', 'Chain'],
  subnet: ['robot', 'New subnet'], source: ['plug', 'Source'] };

export function kindName(kind) { return KIND_STYLE[kind]?.[1] || kind; }

export function kindIcon(event) {
  const alert = event.severity === 'alert';
  // Red is kept for a source that stopped responding, the one event that makes the page itself less reliable.
  const tone = !alert ? '' : event.kind === 'source' ? ' failing' : ' alert';
  return '<span class="kind-icon' + tone + '" title="' + escape(kindName(event.kind) + (alert ? ' · alert, also sent to Telegram' : '')) + '">' +
    icon(KIND_STYLE[event.kind]?.[0] || 'bell') + (alert ? '<span class="sr-only">Alert</span>' : '') + '</span>';
}

function eventRow(event, byDay, since) {
  const time = byDay ? '<time datetime="' + escape(event.at) + '" title="' + escape(timestamp(event.at)) + '">' + escape(clockFormat.format(new Date(event.at))) + '</time>' : ago(event.at);
  const subnet = event.netuid ? '<a class="subnet-id" href="#sn/' + event.netuid + '" title="' + escape(subnetName(event)) + '">SN' + event.netuid + '</a>' : '';
  const fresh = since && Date.parse(event.at) > since;
  return '<li' + (fresh ? ' class="is-new"' : '') + '><span class="event-time">' + (fresh ? '<span class="sr-only">New </span>' : '') + time + '</span>' + kindIcon(event) +
    '<div class="event-main"><div class="event-title">' + (event.url ? link(event.url, event.title) : '<strong>' + escape(event.title) + '</strong>') + '</div>' +
    (event.detail ? '<p title="' + escape(event.detail) + '">' + escape(event.detail) + '</p>' : '') + '</div>' +
    '<div class="event-tags">' + subnet + badge(event.kind, kindName(event.kind)) + '</div></li>';
}

// byDay groups a long log under day headings; since marks what arrived after the last visit.
export function eventList(events, { byDay = false, since = 0, none = 'No events in this view yet. Events appear as the snapshots change.' } = {}) {
  if (!events.length) return empty(none);
  let day = null;
  return '<ul class="event-list' + (byDay ? ' by-day' : '') + '">' + events.map(event => {
    const label = byDay ? dayLabel(event.at) : null;
    const heading = label !== day ? '<li class="event-day"><h2>' + escape(label) + '</h2></li>' : '';
    day = label;
    return heading + eventRow(event, byDay, since);
  }).join('') + '</ul>';
}

// The published schedule as a track: what has passed, what comes next, what follows.
export function scheduleTrack(schedule = []) {
  const steps = datedSteps(schedule);
  if (!steps.length) return '';
  const at = steps.map(step => Date.parse(step.at));
  const next = at.findIndex(time => time > Date.now());
  return '<ol class="schedule-track" aria-label="Schedule">' + steps.map((step, index) => {
    const phase = next === -1 || index < next ? 'past' : index === next ? 'next' : 'later';
    // The stretch under way fills with the time already gone.
    const done = index === next - 1 ? (Date.now() - at[index]) / (at[next] - at[index]) * 100 : phase === 'past' ? 100 : 0;
    return '<li class="' + phase + '" style="--done:' + done.toFixed(1) + '%"><strong>' + escape(step.label) + '</strong><span>' + escape(relative(step.at)) + '</span><time datetime="' + escape(step.at) +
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
  const best = leaders.find(row => Number(row.rank) === 1)?.score;
  const gaps = leaders.length > 1 && Number.isFinite(best) && leaders.some(row => Number.isFinite(row.score) && row.score !== best);
  return '<h3 class="split-heading">Standings</h3>' +
    (champion && !listed ? '<div class="champion-line"><span class="champion-key">Leader</span>' + accountCell(champion) + '<span class="champion-key">Coldkey ' + keyCell(champion.coldkey) + '</span></div>' : '') +
    (leaders.length ? table([['Rank'], 'UID and hotkey', 'Coldkey', ['Score'], ...(gaps ? [['Gap to first']] : []), ...(submissionTimes ? ['Submitted'] : []), ...(details ? ['Detail'] : [])], leaders.map(row => [
      [row.rank == null ? '—' : '<strong>' + escape(row.rank) + '</strong>'], accountCell(row), keyCell(row.coldkey), [score(row.score)],
      ...(gaps ? [[Number.isFinite(row.score) && Number(row.rank) !== 1 ? score(Math.abs(row.score - best)) : '—']] : []), ...(submissionTimes ? [exactTime(row.submittedAt)] : []), ...(details ? [escape(row.detail || '—')] : []),
    ]), 'Standings') : '<div class="table-note">Only the leader is published.</div>');
}
