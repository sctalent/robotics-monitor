// Compares the new robotics snapshot with the previous one, records change events and queues Telegram alerts.
// The previous state comes from the Actions cache (ROBOTICS_STATE_FILE) or, failing that, the published site.
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';

const KEEP_EVENTS = 300;
const DEADLINE_WINDOW_MS = 24 * 3600_000;
const SOURCE_DOWN_MS = 30 * 60_000;
const ALERTS_FILE = new URL('../dist/telegram-alerts.json', import.meta.url);
const ECONOMY_FIELDS = ['price', 'priceChange1d', 'priceChange7d', 'emissionShare', 'taoPerBlock', 'poolTao',
  'registrationCost', 'registrationAllowed', 'openSlots'];

async function readJson(path) {
  try { return JSON.parse(await readFile(path, 'utf8')); }
  catch { return null; }
}

async function readPublished(published, name) {
  if (!published) return null;
  try {
    const url = new URL('./api-data/' + name + '.json', published);
    url.searchParams.set('refresh', String(Date.now()));
    const response = await fetch(url, { signal: AbortSignal.timeout(8000), cache: 'no-store' });
    return response.ok ? await response.json() : null;
  } catch { return null; }
}

function championKey(champion) {
  if (!champion) return null;
  return champion.hotkey || (champion.uid != null ? 'uid:' + champion.uid : null);
}

function championLabel(champion) {
  const who = champion.uid != null ? 'UID ' + champion.uid : champion.hotkey ? champion.hotkey.slice(0, 8) + '…' : 'unknown';
  return who + (Number.isFinite(champion.score) ? ' (score ' + champion.score.toFixed(4) + ')' : '');
}

// Keep the last good competition and chain data for a subnet whose source failed, and track how long each source has failed.
export function mergeSnapshot(current, previous, now) {
  const before = new Map((previous?.data?.subnets || []).map(subnet => [subnet.netuid, subnet]));
  const subnets = current.data.subnets.map(subnet => {
    const prior = before.get(subnet.netuid);
    const health = subnet.health.map(source => {
      const old = prior?.health?.find(item => item.name === source.name);
      return source.ok
        ? { ...source, lastOkAt: now }
        : { ...source, lastOkAt: old?.lastOkAt || null, failingSince: (!old || old.ok ? now : old.failingSince || now) };
    });
    const detailFailed = health[2] && !health[2].ok;
    const chainFailed = health.slice(0, 2).every(source => !source.ok);
    // When only the economics source fails, keep its last known values next to the fresh metagraph figures.
    const economyFailed = health[0] && !health[0].ok && !chainFailed && prior?.chain;
    const economy = economyFailed ? Object.fromEntries(ECONOMY_FIELDS
      .filter(key => subnet.chain?.[key] == null && prior.chain[key] != null).map(key => [key, prior.chain[key]])) : {};
    return {
      ...subnet, health,
      ...(detailFailed && prior?.competitions?.length ? { competitions: prior.competitions, staleCompetitions: true } : {}),
      ...(chainFailed && prior?.chain ? { chain: prior.chain, staleChain: true } : {}),
      ...(Object.keys(economy).length ? { chain: { ...subnet.chain, ...economy }, staleEconomy: true } : {}),
    };
  });
  return { ...current, data: { ...current.data, subnets } };
}

export function detectEvents(current, previous, knownIds, now) {
  const events = [];
  const seen = new Set(knownIds);
  const nowMs = Date.parse(now);
  const before = new Map((previous?.data?.subnets || []).map(subnet => [subnet.netuid, subnet]));
  function add(event) {
    if (seen.has(event.id)) return;
    seen.add(event.id);
    events.push({ at: now, ...event });
  }
  for (const subnet of current.data.subnets) {
    const prior = before.get(subnet.netuid);
    const tag = { netuid: subnet.netuid, subnet: subnet.name };
    const fresh = !subnet.staleCompetitions && prior && !prior.staleCompetitions && prior.health?.[2]?.ok !== false;
    if (fresh) {
      const old = new Map((prior.competitions || []).map(item => [item.id, item]));
      for (const competition of subnet.competitions) {
        const was = old.get(competition.id);
        const base = subnet.netuid + ':' + competition.id;
        if (!was) {
          add({ ...tag, id: base + ':new', severity: 'alert', kind: 'competition', url: competition.url,
            title: 'New competition: ' + competition.name, detail: [competition.kind, competition.stage].filter(Boolean).join(' · ') });
          continue;
        }
        if (was.stage !== competition.stage || was.status !== competition.status) {
          const from = [was.status, was.stage].filter(Boolean).join(' / ');
          const to = [competition.status, competition.stage].filter(Boolean).join(' / ');
          add({ ...tag, id: base + ':stage:' + to, severity: 'alert', kind: 'stage', url: competition.url,
            title: competition.name + ' moved to ' + to, detail: 'Was ' + from + '.' });
        }
        const oldKey = championKey(was.champion);
        const newKey = championKey(competition.champion);
        if (newKey && newKey !== oldKey) {
          add({ ...tag, id: base + ':champion:' + newKey, severity: 'alert', kind: 'champion', url: competition.url,
            title: 'New champion in ' + competition.name + ': ' + championLabel(competition.champion),
            detail: was.champion ? 'Replaces ' + championLabel(was.champion) + '.' : 'First champion recorded.' });
        } else if (!newKey && oldKey) {
          add({ ...tag, id: base + ':champion-cleared:' + oldKey, severity: 'notice', kind: 'champion', url: competition.url,
            title: 'No champion listed in ' + competition.name, detail: 'Was ' + championLabel(was.champion) + '.' });
        }
      }
      const listed = new Set(subnet.competitions.map(item => item.id));
      for (const was of prior.competitions || []) {
        if (!listed.has(was.id)) {
          add({ ...tag, id: subnet.netuid + ':' + was.id + ':gone', severity: 'notice', kind: 'competition', url: was.url,
            title: was.name + ' is no longer listed', detail: 'Last seen ' + [was.status, was.stage].filter(Boolean).join(' / ') + '.' });
        }
      }
    }
    if (!subnet.staleCompetitions) {
      for (const competition of subnet.competitions) {
        for (const step of competition.schedule || []) {
          const left = Date.parse(step.at) - nowMs;
          if (left > 0 && left <= DEADLINE_WINDOW_MS) {
            add({ ...tag, id: subnet.netuid + ':' + competition.id + ':soon:' + step.label + ':' + step.at, severity: 'alert',
              kind: 'deadline', url: competition.url, title: competition.name + ': ' + step.label + ' within 24 hours',
              detail: step.label + ' at ' + step.at.replace('T', ' ').slice(0, 16) + ' UTC.', due: step.at });
          }
        }
      }
    }
    const a = prior?.chain;
    const b = subnet.chain;
    if (a && b && !subnet.staleChain && !prior.staleChain) {
      if (a.registrationCost > 0 && b.registrationCost > 0 && b.registrationCost <= a.registrationCost * 0.5) {
        add({ ...tag, id: subnet.netuid + ':registration:' + b.registrationCost.toPrecision(3) + ':' + now.slice(0, 13), severity: 'notice',
          kind: 'chain', url: subnet.site, title: 'Registration cost fell to ' + b.registrationCost.toPrecision(3) + ' TAO',
          detail: 'Was ' + a.registrationCost.toPrecision(3) + ' TAO.' });
      }
      if (a.emissionShare > 0 && b.emissionShare > 0 && Math.abs(b.emissionShare / a.emissionShare - 1) >= 0.25) {
        add({ ...tag, id: subnet.netuid + ':emission:' + now.slice(0, 13), severity: 'notice', kind: 'chain', url: subnet.site,
          title: 'Emission share ' + (b.emissionShare > a.emissionShare ? 'rose' : 'fell') + ' to ' + (b.emissionShare * 100).toFixed(2) + '%',
          detail: 'Was ' + (a.emissionShare * 100).toFixed(2) + '%.' });
      }
      if (a.openSlots === 0 && b.openSlots > 0) {
        add({ ...tag, id: subnet.netuid + ':slots:' + now.slice(0, 13), severity: 'notice', kind: 'chain', url: subnet.site,
          title: b.openSlots + ' registration slots opened', detail: 'Registration cost ' + (b.registrationCost?.toPrecision(3) ?? '—') + ' TAO.' });
      }
    }
    for (const source of subnet.health) {
      // Chain economics is one shared source, so its events carry no subnet.
      const shared = source.name === 'Chain economics';
      const owner = shared ? { netuid: null, subnet: 'All subnets' } : tag;
      const scope = shared ? 'shared' : subnet.netuid;
      if (!source.ok && source.failingSince && nowMs - Date.parse(source.failingSince) >= SOURCE_DOWN_MS) {
        add({ ...owner, id: scope + ':' + source.name + ':down:' + source.failingSince, severity: 'alert', kind: 'source',
          title: source.name + ' has been failing for ' + Math.round((nowMs - Date.parse(source.failingSince)) / 60_000) + ' min',
          detail: source.error || 'Source unavailable.' });
      }
      const old = prior?.health?.find(item => item.name === source.name);
      if (source.ok && old && !old.ok && old.failingSince && nowMs - Date.parse(old.failingSince) >= SOURCE_DOWN_MS) {
        add({ ...owner, id: scope + ':' + source.name + ':up:' + old.failingSince, severity: 'notice', kind: 'source',
          title: source.name + ' recovered', detail: 'Failing since ' + old.failingSince.replace('T', ' ').slice(0, 16) + ' UTC.' });
      }
    }
  }
  return events;
}

export async function recordRoboticsEvents({ output, published, state }) {
  const snapshotFile = new URL('robotics.json', output);
  const eventsFile = new URL('robotics-events.json', output);
  const current = await readJson(snapshotFile);
  await mkdir(dirname(ALERTS_FILE.pathname), { recursive: true });
  await writeFile(ALERTS_FILE, '[]');
  if (!current?.data?.subnets) {
    console.warn('No robotics snapshot to compare.');
    return;
  }
  const saved = state ? await readJson(state) : null;
  const previous = saved?.snapshot || await readPublished(published, 'robotics');
  const history = saved?.events || (await readPublished(published, 'robotics-events'))?.data || [];
  const now = new Date().toISOString();
  const merged = current.stale ? current : mergeSnapshot(current, previous, now);
  // Without an earlier snapshot there is nothing to compare, so the first run only sets the baseline.
  const events = previous?.data?.subnets && !current.stale ? detectEvents(merged, previous, history.map(event => event.id), now) : [];
  const all = [...events.reverse(), ...history].slice(0, KEEP_EVENTS);
  await writeFile(snapshotFile, JSON.stringify(merged));
  await writeFile(eventsFile, JSON.stringify({ data: all, checkedAt: now, baseline: !previous?.data?.subnets }));
  await writeFile(ALERTS_FILE, JSON.stringify(events.filter(event => event.severity === 'alert')));
  if (state) {
    await mkdir(dirname(state), { recursive: true });
    await writeFile(state, JSON.stringify({ snapshot: current.stale ? previous : merged, events: all }));
  }
  console.log(previous?.data?.subnets ? 'Recorded ' + events.length + ' robotics events.' : 'Set the robotics event baseline.');
}
