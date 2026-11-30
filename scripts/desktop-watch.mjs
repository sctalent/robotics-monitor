import { execFile } from 'node:child_process';
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { alertIdentity } from '../public/github-watch.js';

const run = promisify(execFile);
const dashboard = 'https://matedev01.github.io/openroboto-monitor/#github';
const feed = new URL(process.env.SN80_DESKTOP_FEED || 'https://matedev01.github.io/openroboto-monitor/api-data/github-watch.json');
const storage = process.env.SN80_DESKTOP_STATE_DIR ||
  join(process.env.XDG_STATE_HOME || join(homedir(), '.local', 'state'), 'openroboto-monitor');
const filename = join(storage, 'github-alerts.json');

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

feed.searchParams.set('refresh', String(Math.floor(Date.now() / 300_000)));
const response = await fetch(feed, { signal: AbortSignal.timeout(15000), cache: 'no-cache' });
if (!response.ok) throw new Error('Public GitHub snapshot returned HTTP ' + response.status);
const snapshot = await response.json();
if (!Array.isArray(snapshot.data)) throw new Error('Unexpected public GitHub snapshot');
if (snapshot.stale || !snapshot.data.length || Date.now() - Date.parse(snapshot.checkedAt) > 30 * 60_000) {
  console.log('The published GitHub snapshot is delayed. Keeping the last alert baseline.');
  process.exit(0);
}

const prior = await readState();
const watchSince = prior?.watchSince || Date.now();
const seen = new Set(prior?.seen || []);
const updates = snapshot.data.filter(row => prior && Date.parse(row.date) >= watchSince && !seen.has(alertIdentity(row)));
updates.sort((a, b) => Date.parse(b.date) - Date.parse(a.date));
if (updates.length) {
  const count = updates.length;
  const title = count === 1 ? 'New OpenRoboto GitHub update' : count + ' OpenRoboto GitHub updates';
  const body = updates.slice(0, 3).map(row => row.repo + ' · ' + row.title).join('\n') + '\n' + dashboard;
  const safeBody = body.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
  await run(process.env.SN80_NOTIFY_COMMAND || 'notify-send', [
    '--app-name=OpenRoboto Monitor', '--urgency=normal', title, safeBody,
  ]);
  console.log('Displayed ' + count + ' new GitHub updates.');
} else {
  console.log(prior ? 'No new OpenRoboto GitHub updates.' : 'Established the desktop alert baseline.');
}
for (const row of snapshot.data) seen.add(alertIdentity(row));
await recordState({ watchSince, seen: [...seen].slice(-3000) });
