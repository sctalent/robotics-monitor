// Linux desktop alerts without a browser tab: reads the published event log once and shows new alerts
// with notify-send. A systemd user timer runs it every few minutes.
import { execFile } from 'node:child_process';
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';

const run = promisify(execFile);
const site = process.env.MONITOR_PAGES_URL || 'https://sctalent.github.io/robotics-monitor/';
const feed = new URL(process.env.MONITOR_DESKTOP_FEED || new URL('api-data/events.json', site).href);
const storage = process.env.MONITOR_DESKTOP_STATE_DIR ||
  join(process.env.XDG_STATE_HOME || join(homedir(), '.local', 'state'), 'robotics-monitor');
const filename = join(storage, 'desktop-alerts.json');

async function readState() {
  try { return JSON.parse(await readFile(filename, 'utf8')); }
  catch (error) {
    if (error.code !== 'ENOENT') throw error;
    return null;
  }
}

async function recordState(state) {
  await mkdir(storage, { recursive: true, mode: 0o700 });
  const pending = filename + '.' + process.pid + '.tmp';
  await writeFile(pending, JSON.stringify(state), { mode: 0o600 });
  await rename(pending, filename);
}

feed.searchParams.set('refresh', String(Math.floor(Date.now() / 60_000)));
const response = await fetch(feed, { signal: AbortSignal.timeout(15000), cache: 'no-cache' });
if (!response.ok) throw new Error('The published event log returned HTTP ' + response.status);
const log = await response.json();
if (!Array.isArray(log.data)) throw new Error('Unexpected event log');

const prior = await readState();
const seen = new Set(prior?.seen || []);
// The first check only records what is already there, so old alerts are not shown.
const updates = prior ? log.data.filter(event => event.severity === 'alert' && !seen.has(event.id)) : [];
if (updates.length) {
  const title = updates.length === 1 ? 'Robotics subnets alert' : updates.length + ' robotics subnets alerts';
  const body = updates.slice(0, 4).map(event => (event.netuid ? 'SN' + event.netuid + ' · ' : '') + event.title).join('\n') + '\n' + site + '#events';
  const safeBody = body.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
  await run(process.env.MONITOR_NOTIFY_COMMAND || 'notify-send', ['--app-name=Robotics Monitor', '--urgency=normal', title, safeBody]);
  console.log('Displayed ' + updates.length + ' new alerts.');
} else {
  console.log(prior ? 'No new alerts.' : 'Established the desktop alert baseline.');
}
for (const event of log.data) seen.add(event.id);
await recordState({ seen: [...seen].slice(-3000) });
