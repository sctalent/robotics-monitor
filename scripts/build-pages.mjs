// Builds the static site for GitHub Pages and takes this run's snapshots:
// overview (all subnets), GitHub per organisation (about every 15 minutes), Discord announcements and the event log.
// The previous run's state comes from MONITOR_STATE_FILE (Actions cache) or, failing that, the published site.
import { cp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import './build.mjs';
import { serverSource } from './bundle.mjs';
import { appendEvents, detectEvents, extendEventHistory, mergeOverview } from './events.mjs';
import { readCodeChanges } from './code-changes.mjs';
import { githubSnapshotName, SUBNETS } from '../public/lib/subnets.js';

const GITHUB_REFRESH_MS = 14.5 * 60_000;
// Compare requests per run, across organisations. A push over the cap is read on a later run.
const CODE_COMPARE_BUDGET = 15;
const published = process.env.MONITOR_PAGES_URL;
const stateFile = process.env.MONITOR_STATE_FILE;
const output = new URL('../dist/pages/', import.meta.url);
const destination = new URL('api-data/', output);
const alertsFile = new URL('../dist/telegram-alerts.json', import.meta.url);

const { default: worker } = await import('../dist/server/index.js');
await rm(output, { recursive: true, force: true });
await mkdir(destination, { recursive: true });
await cp(new URL('../public/', import.meta.url), output, { recursive: true });
const index = await readFile(new URL('index.html', output), 'utf8');
await writeFile(new URL('index.html', output), index.replace('<html lang="en">', '<html lang="en" data-static-host>'));
await writeFile(new URL('.nojekyll', output), '');
await writeFile(new URL('pages-api.js', output), 'const assets = {};\n' + await serverSource());
await writeFile(alertsFile, '[]');

async function readJson(path) {
  try { return JSON.parse(await readFile(path, 'utf8')); } catch { return null; }
}

async function readPublished(name) {
  if (!published) return null;
  try {
    const url = new URL('./api-data/' + name + '.json', published);
    url.searchParams.set('refresh', String(Date.now()));
    const response = await fetch(url, { signal: AbortSignal.timeout(8000), cache: 'no-store' });
    return response.ok ? await response.json() : null;
  } catch { return null; }
}

async function route(path) {
  const response = await worker.fetch(new Request('https://build.robotics-monitor.invalid' + path));
  const data = await response.json();
  if (!response.ok || data.stale) throw new Error(data.error || data.warning || 'HTTP ' + response.status);
  return data;
}

function stale(previous, error) {
  return previous ? { ...previous, stale: true, warning: error.message || 'Source delayed.' } : null;
}

async function write(name, data) {
  if (data) await writeFile(new URL(name + '.json', destination), JSON.stringify(data));
}

const state = (stateFile && await readJson(stateFile)) || null;
const previous = {
  overview: state?.overview || await readPublished('overview'),
  discord: state?.discord || await readPublished('discord'),
  github: state?.github || Object.fromEntries(await Promise.all(SUBNETS.map(async subnet =>
    [subnet.github, await readPublished(githubSnapshotName(subnet.github))]))),
  weights: await readPublished('sn80-weights'),
  details: state?.details || Object.fromEntries(await Promise.all(SUBNETS.filter(subnet => subnet.details).map(async subnet =>
    [subnet.netuid, await readPublished('details-' + subnet.netuid)]))),
};
const [publishedEvents, publishedHistoryEvents] = await Promise.all([
  state?.events ? null : readPublished('events'),
  readPublished('history-events'),
]);
const history = state?.events || publishedEvents?.data || [];
const now = new Date().toISOString();

const [overview, weights, github, discord, details] = await Promise.all([
  route('/api/overview').catch(error => stale(previous.overview, error)),
  route('/api/sn80/weights').catch(error => stale(previous.weights, error)),
  Promise.all(SUBNETS.map(async subnet => {
    const before = previous.github?.[subnet.github];
    // GitHub refreshes every third run to keep twelve organisations inside the token's hourly budget.
    if (before && !before.stale && Date.now() - Date.parse(before.checkedAt) < GITHUB_REFRESH_MS) return [subnet.github, before];
    return [subnet.github, await route('/api/github?org=' + encodeURIComponent(subnet.github)).catch(error => stale(before, error))];
  })).then(Object.fromEntries),
  (async () => {
    if (!process.env.DISCORD_MONGO_URI) return previous.discord ? { ...previous.discord, stale: true, warning: 'Discord is not configured.' } : null;
    try {
      const { readDiscord } = await import('./discord.mjs');
      const result = await readDiscord({ uri: process.env.DISCORD_MONGO_URI, database: process.env.DISCORD_DATABASE, subnets: SUBNETS });
      return { ...result, checkedAt: new Date().toISOString() };
    } catch (error) {
      console.warn('Discord unavailable: ' + error.message);
      return stale(previous.discord, error);
    }
  })(),
  Promise.all(SUBNETS.filter(subnet => subnet.details).map(async subnet => [subnet.netuid,
    await route('/api/details?netuid=' + subnet.netuid).catch(error => stale(previous.details?.[subnet.netuid], error))])).then(Object.fromEntries),
]);

// Read the diff of every push since the previous snapshot, for organisations refreshed in this run.
const budget = { left: CODE_COMPARE_BUDGET };
for (const subnet of SUBNETS) {
  const snapshot = github[subnet.github];
  const before = previous.github?.[subnet.github];
  if (!snapshot || snapshot.stale || snapshot === before) continue;
  github[subnet.github] = await readCodeChanges({ org: subnet.github, current: snapshot, previous: before, at: now, budget,
    token: process.env.MONITOR_GITHUB_TOKEN });
}

const merged = overview && !overview.stale ? mergeOverview(overview, previous.overview, now) : overview;
const current = { overview: merged, github, discord };
// Without an earlier overview there is nothing to compare, so the first run only sets the baseline.
const baseline = !previous.overview?.data?.subnets;
const events = baseline ? [] : detectEvents({ current, previous, history, subnets: SUBNETS, now });
const all = appendEvents(events, history);
const historyEvents = extendEventHistory({ current: [...events.slice().reverse(), ...history], published: publishedHistoryEvents,
  saved: state?.historyEvents, now });

await write('overview', merged);
await write('sn80-weights', weights);
await write('discord', discord);
for (const subnet of SUBNETS) await write(githubSnapshotName(subnet.github), github[subnet.github]);
for (const [netuid, data] of Object.entries(details)) await write('details-' + netuid, data);
await write('events', { data: all, checkedAt: now, baseline });
await write('history-events', historyEvents);
await writeFile(alertsFile, JSON.stringify(events.filter(event => event.severity === 'alert')));
if (stateFile) {
  await mkdir(dirname(stateFile), { recursive: true });
  await writeFile(stateFile, JSON.stringify({
    overview: merged && !merged.stale ? merged : previous.overview, github,
    discord: discord && !discord.stale ? discord : previous.discord, events: all, historyEvents,
    details: Object.fromEntries(Object.entries(details).map(([netuid, data]) => [netuid, data && !data.stale ? data : previous.details?.[netuid]])),
  }));
}
console.log((baseline ? 'Set the event baseline. ' : 'Recorded ' + events.length + ' events. ') +
  'Overview ' + (merged ? (merged.stale ? 'stale' : 'fresh') : 'missing') + ', Discord ' + (discord ? (discord.stale ? 'stale' : 'fresh') : 'off') +
  ', GitHub ' + Object.values(github).filter(item => item && !item.stale).length + '/' + SUBNETS.length + '.');
