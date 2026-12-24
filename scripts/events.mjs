// Compares each run's snapshots with the previous run's and records change events.
// Alerts go to Telegram; notices only appear on the page.
import { createHash } from 'node:crypto';
import { alertIdentity, CODE_CATEGORIES } from '../public/lib/github.js';

const KEEP_EVENTS = 500;
const EVENT_HISTORY_MS = 90 * 86_400_000;
const DEADLINE_WINDOW_MS = 24 * 3600_000;
const MIN_EMISSION_SHARE_CHANGE = 0.0001; // 0.01 percentage points
const SOURCE_DOWN_MS = 30 * 60_000;
const ECONOMY_FIELDS = ['price', 'priceChange1d', 'priceChange7d', 'emissionShare', 'taoPerBlock', 'poolTao',
  'registrationCost', 'registrationAllowed', 'openSlots', 'ownerHotkey', 'ownerColdkey'];

// "45 min", "7 h" or "6 days": long outages are not readable in minutes.
export function outageText(ms) {
  const minutes = Math.round(ms / 60_000);
  return minutes < 120 ? minutes + ' min' : minutes < 2880 ? Math.round(minutes / 60) + ' h' : Math.round(minutes / 1440) + ' days';
}

function championKey(champion) {
  if (!champion) return null;
  return champion.hotkey || (champion.uid != null ? 'uid:' + champion.uid : null);
}

function championLabel(champion) {
  const who = champion.uid != null ? 'UID ' + champion.uid : champion.hotkey ? champion.hotkey.slice(0, 8) + '…' : 'unknown';
  return who + (Number.isFinite(champion.score) ? ' (score ' + champion.score.toFixed(4) + ')' : '');
}

// Long digests are shortened so a change reads on one line.
function shortValue(value) {
  if (value == null) return 'none';
  const text = String(value);
  return /^[0-9a-f]{32,}$/i.test(text) ? text.slice(0, 12) + '…' : text.length > 60 ? text.slice(0, 57) + '…' : text;
}

// Settings that differ between two runs' rules. Either side missing means the source could not say, so nothing is compared.
export function rulesDiff(before, after) {
  if (!before || !after || !Object.keys(before).length || !Object.keys(after).length) return [];
  const keys = [...new Set([...Object.keys(before), ...Object.keys(after)])];
  return keys.filter(key => before[key] !== after[key]).map(key => ({ key, from: before[key] ?? null, to: after[key] ?? null }));
}

function rulesTopic(changes) {
  const keys = changes.map(change => change.key).join(' ');
  if (/version|digest|sha|image|runtime|benchmark|revision|schema|interface|environment|robot|brain|simulation|scenes|wall_s|margin|phase2|task|eval|registr|manifest|base_|profile|contract/i.test(keys)) return 'runtime or evaluation settings';
  if (/fee|split|share|reward|amount|points/i.test(keys)) return 'fees or reward split';
  return 'settings';
}

const isOutage = (failingSince, nowMs) => nowMs - Date.parse(failingSince) >= SOURCE_DOWN_MS;

// Keep the last good competition and chain data for a subnet whose source failed, and track how long each source has failed.
export function mergeOverview(current, previous, now) {
  const before = new Map((previous?.data?.subnets || []).map(subnet => [subnet.netuid, subnet]));
  const subnets = current.data.subnets.map(subnet => {
    const prior = before.get(subnet.netuid);
    const health = subnet.health.map(source => {
      const old = prior?.health?.find(item => item.name === source.name);
      if (source.ok) return { ...source, lastOkAt: now };
      const failingSince = !old || old.ok ? now : old.failingSince || now;
      // Remembered with the outage itself: the event log is capped, so a long outage outlives its own alert there.
      return { ...source, lastOkAt: old?.lastOkAt || null, failingSince, outageReported: isOutage(failingSince, Date.parse(now)) };
    });
    const detailFailed = health[2] && !health[2].ok;
    const chainFailed = health.slice(0, 2).every(source => !source.ok);
    // When only the economics source fails, keep its last known values next to the fresh metagraph figures.
    const economyFailed = health[0] && !health[0].ok && !chainFailed && prior?.chain;
    const economy = economyFailed ? Object.fromEntries(ECONOMY_FIELDS
      .filter(key => subnet.chain?.[key] == null && prior.chain[key] != null).map(key => [key, prior.chain[key]])) : {};
    return {
      ...subnet, health,
      ...(detailFailed && (prior?.health?.[2]?.ok || prior?.health?.[2]?.lastOkAt || prior?.staleCompetitions)
        ? { competitions: prior.competitions, staleCompetitions: true } : {}),
      ...(chainFailed && prior?.chain ? { chain: prior.chain, staleChain: true } : {}),
      ...(Object.keys(economy).length ? { chain: { ...subnet.chain, ...economy }, staleEconomy: true } : {}),
    };
  });
  const registryFallback = current.data.candidates == null && Array.isArray(previous?.data?.candidates)
    ? { candidates: previous.data.candidates, staleCandidates: true } : {};
  return { ...current, data: { ...current.data, ...registryFallback, subnets } };
}

function withinDeadlineWindow(at, observedAt) {
  const left = Date.parse(at) - Date.parse(observedAt);
  return left > 0 && left <= DEADLINE_WINDOW_MS;
}

function overviewEvents(current, previous, add, now) {
  const nowMs = Date.parse(now);
  // A subnet the registry newly tags as robotics, which this monitor does not follow yet.
  if (!current.data.staleCandidates && Array.isArray(current.data.candidates) && Array.isArray(previous?.data?.candidates)) {
    const known = new Set(previous.data.candidates.map(row => row.netuid));
    for (const row of current.data.candidates.filter(item => !known.has(item.netuid))) {
      add({ netuid: row.netuid, subnet: row.name, id: 'candidate:' + row.netuid + ':' + row.name, severity: 'alert', kind: 'subnet',
        url: row.website || 'https://taostats.io/subnets/' + row.netuid, title: 'New robotics subnet: SN' + row.netuid + ' ' + row.name + ' (not monitored yet)',
        detail: row.description || 'Tagged robotics by the Metagraphed registry.' });
    }
  }
  const before = new Map((previous?.data?.subnets || []).map(subnet => [subnet.netuid, subnet]));
  for (const subnet of current.data.subnets) {
    const prior = before.get(subnet.netuid);
    const tag = { netuid: subnet.netuid, subnet: subnet.name };
    const previousCompetitions = new Map((prior?.competitions || []).map(item => [item.id, item]));
    const hadCompetitions = prior && (prior.health?.[2]?.ok !== false || prior.staleCompetitions || prior.health?.[2]?.lastOkAt);
    if (subnet.health?.[2]?.ok !== false && !subnet.staleCompetitions && hadCompetitions) {
      for (const competition of subnet.competitions) {
        const was = previousCompetitions.get(competition.id);
        // A champion can regain a title and a competition can reopen. Identify the observed transition
        // by its baseline snapshot so a later recurrence is distinct and a retry is deduplicated.
        const base = subnet.netuid + ':' + competition.id + ':' + (previous.checkedAt || now);
        if (!was) {
          // A kind the subnet has not listed before (a new OpenRoboto track, a new Unidroid brain) is called out as a new track.
          const newTrack = competition.kind && (prior.competitions || []).length && !(prior.competitions || []).some(item => item.kind === competition.kind);
          const opens = (competition.schedule || []).find(step => /open|start/i.test(step.label) && Date.parse(step.at) > nowMs);
          add({ ...tag, id: base + ':new', severity: 'alert', kind: 'competition', url: competition.url,
            title: (newTrack ? 'New track (' + competition.kind + '): ' : 'New competition: ') + competition.name,
            detail: [competition.kind, [competition.status, competition.stage].filter(Boolean).join(' / '),
              opens ? opens.label + ' ' + opens.at.replace('T', ' ').slice(0, 16) + ' UTC' : '', competition.note].filter(Boolean).join(' · ') });
          continue;
        }
        if (was.stage !== competition.stage || was.status !== competition.status) {
          const from = [was.status, was.stage].filter(Boolean).join(' / ');
          const to = [competition.status, competition.stage].filter(Boolean).join(' / ');
          add({ ...tag, id: base + ':stage:' + to, severity: 'alert', kind: 'stage', url: competition.url,
            title: competition.name + ' moved to ' + to, detail: 'Was ' + from + '.' });
        }
        const ruleChanges = rulesDiff(was.rules, competition.rules);
        if (ruleChanges.length) {
          const fingerprint = rules => createHash('sha256').update(JSON.stringify(rules)).digest('hex').slice(0, 12);
          add({ ...tag, id: base + ':rules:' + fingerprint(was.rules) + '>' + fingerprint(competition.rules), severity: 'alert', kind: 'rules', url: competition.url,
            title: competition.name + ': ' + rulesTopic(ruleChanges) + ' changed',
            detail: ruleChanges.slice(0, 5).map(change => change.key + ' ' + shortValue(change.from) + ' → ' + shortValue(change.to)).join('; ') +
              (ruleChanges.length > 5 ? '; and ' + (ruleChanges.length - 5) + ' more.' : '.'),
            changes: ruleChanges.slice(0, 40) });
        }
        const oldKey = championKey(was.champion);
        const newKey = championKey(competition.champion);
        // Adding an identity to an already published winning score is not a new championship.
        const identifiedExisting = was.champion && !oldKey && Number.isFinite(was.champion.score) &&
          was.champion.score === competition.champion?.score;
        if (newKey && newKey !== oldKey && !identifiedExisting) {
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
          add({ ...tag, id: subnet.netuid + ':' + was.id + ':gone:' + (previous.checkedAt || now), severity: 'notice', kind: 'competition', url: was.url,
            title: was.name + ' is no longer listed', detail: 'Last seen ' + [was.status, was.stage].filter(Boolean).join(' / ') + '.' });
        }
      }
    }
    if (!subnet.staleCompetitions && subnet.health?.[2]?.ok !== false) {
      const observedAt = prior?.staleCompetitions ? prior.health?.[2]?.lastOkAt : previous.checkedAt;
      for (const competition of subnet.competitions) {
        for (const step of competition.schedule || []) {
          const previouslySoon = previousCompetitions.get(competition.id)?.schedule?.some(oldStep =>
            oldStep.label === step.label && withinDeadlineWindow(oldStep.at, observedAt));
          if (!previouslySoon && withinDeadlineWindow(step.at, now)) {
            add({ ...tag, id: subnet.netuid + ':' + competition.id + ':soon:' + step.label + ':' + step.at, severity: 'alert',
              kind: 'deadline', url: competition.url, title: competition.name + ': ' + step.label + ' within 24 hours',
              detail: step.label + ' at ' + step.at.replace('T', ' ').slice(0, 16) + ' UTC.', due: step.at });
          }
        }
      }
    }
    const a = prior?.chain;
    const b = subnet.chain;
    if (a && b && !subnet.staleChain && !prior.staleChain && !subnet.staleEconomy && !prior.staleEconomy) {
      // Shares measured two different ways (before and after the switch to TAO per block) are not compared.
      const sameShareBasis = a.shareBasis === b.shareBasis;
      if (a.registrationCost > 0 && b.registrationCost > 0 && b.registrationCost <= a.registrationCost * 0.5) {
        add({ ...tag, id: subnet.netuid + ':registration:' + b.registrationCost.toPrecision(3) + ':' + now.slice(0, 13), severity: 'notice',
          kind: 'chain', title: 'Registration cost fell to ' + b.registrationCost.toPrecision(3) + ' TAO',
          detail: 'Was ' + a.registrationCost.toPrecision(3) + ' TAO.' });
      }
      if (sameShareBasis && a.emissionShare > 0 && b.emissionShare > 0 &&
          Math.abs(b.emissionShare - a.emissionShare) >= MIN_EMISSION_SHARE_CHANGE && Math.abs(b.emissionShare / a.emissionShare - 1) >= 0.25) {
        add({ ...tag, id: subnet.netuid + ':emission:' + now.slice(0, 13), severity: 'notice', kind: 'chain',
          title: 'Emission share ' + (b.emissionShare > a.emissionShare ? 'rose' : 'fell') + ' to ' + (b.emissionShare * 100).toFixed(2) + '%',
          detail: 'Was ' + (a.emissionShare * 100).toFixed(2) + '%.' });
      }
      if (a.openSlots === 0 && b.openSlots > 0) {
        add({ ...tag, id: subnet.netuid + ':slots:' + now.slice(0, 13), severity: 'notice', kind: 'chain',
          title: b.openSlots + ' registration slots opened', detail: 'Registration cost ' + (b.registrationCost?.toPrecision(3) ?? '—') + ' TAO.' });
      }
    }
    for (const source of subnet.health) {
      // Chain economics is one shared source, so its events carry no subnet.
      const shared = ['Chain economics', 'Emission splits', 'Emission flows'].includes(source.name);
      const owner = shared ? { netuid: null, subnet: 'All subnets' } : tag;
      const scope = shared ? 'shared' : subnet.netuid;
      const old = prior?.health?.find(item => item.name === source.name);
      // One alert per outage. After that it stays quiet until the source recovers.
      if (!source.ok && source.failingSince && isOutage(source.failingSince, nowMs) && !(old && !old.ok && old.outageReported)) {
        add({ ...owner, id: scope + ':' + source.name + ':down:' + source.failingSince, severity: 'alert', kind: 'source',
          title: source.name + ' has been failing for ' + outageText(nowMs - Date.parse(source.failingSince)),
          detail: source.error || 'Source unavailable.' });
      }
      if (source.ok && old && !old.ok && old.failingSince && isOutage(old.failingSince, nowMs)) {
        add({ ...owner, id: scope + ':' + source.name + ':up:' + old.failingSince, severity: 'notice', kind: 'source',
          title: source.name + ' recovered', detail: 'Failing since ' + old.failingSince.replace('T', ' ').slice(0, 16) + ' UTC.' });
      }
    }
  }
}

function newChanges(now, before) {
  const known = new Set((before?.changes || []).map(change => change.id));
  return (now?.changes || []).filter(change => !known.has(change.id));
}

// The categories a change is reported under: the alerting ones it touches, or all of them when none alert.
function changeKinds(change) {
  const present = Object.keys(CODE_CATEGORIES).filter(key => change.categories?.[key]);
  const important = present.filter(key => CODE_CATEGORIES[key].alert);
  return { present, important, labels: (important.length ? important : present).map(key => CODE_CATEGORIES[key].label) };
}

// Pushes with nothing that needs its own line (no rewrite, version or new repository) are grouped when several
// repositories of one subnet changed the same kinds of files in one run, such as a docs sweep across the organisation.
function groupable(change) {
  return !change.newRepo && !change.error && !change.rewritten && !change.versions?.length;
}

function groupEvent(changes, tag, org) {
  const { important, labels } = changeKinds(changes[0]);
  const commits = changes.reduce((sum, change) => sum + (change.commitCount || 0), 0);
  const ids = changes.map(change => change.id).sort().join(',');
  return {
    ...tag, id: 'code:group:' + createHash('sha256').update(ids).digest('hex').slice(0, 16), kind: 'code',
    url: 'https://github.com/' + org, severity: changes.some(change => change.alert) ? 'alert' : 'notice',
    title: (labels.join(', ') || 'files') + (important.length ? ' changed' : ' updated') + ' in ' + changes.length + ' repositories (' +
      commits + (commits === 1 ? ' commit' : ' commits') + ')',
    detail: changes.map(change => change.repo + ' +' + change.additions + '/−' + change.deletions).join('; ') +
      (changes[0].commits?.[0] ? '. Latest: ' + changes[0].commits[0].title + (changes[0].commits[0].author ? ' (' + changes[0].commits[0].author + ')' : '') : ''),
    repos: changes.map(change => ({ repo: change.repo, url: change.url })),
  };
}

function codeEvent(change, tag) {
  const base = { ...tag, id: 'code:' + change.id, kind: 'code', url: change.url, severity: change.alert ? 'alert' : 'notice' };
  if (change.newRepo) return { ...base, title: 'New repository: ' + change.repo, detail: change.description || '' };
  if (change.error) return { ...base, title: 'History rewritten on ' + change.repo + (change.branch ? '/' + change.branch : ''), detail: change.error };
  const present = Object.keys(CODE_CATEGORIES).filter(key => change.categories?.[key]);
  const important = present.filter(key => CODE_CATEGORIES[key].alert);
  const commits = change.commitCount + (change.commitCount === 1 ? ' commit' : ' commits');
  const what = [
    change.rewritten ? 'history rewritten on ' + (change.branch || 'the default branch') : '',
    important.length ? important.map(key => CODE_CATEGORIES[key].label).join(', ') + ' changed' : '',
    change.versions?.length ? 'version ' + shortValue(change.versions[0].from) + ' → ' + shortValue(change.versions[0].to) : '',
  ].filter(Boolean).join(' · ') || commits + ' (' + (present.map(key => CODE_CATEGORIES[key].label).join(', ') || 'no file changes') + ')';
  const shown = change.files.filter(file => CODE_CATEGORIES[file.category].alert || !important.length).slice(0, 4);
  const files = shown.map(file => file.path + ' +' + file.additions + '/−' + file.deletions).join('; ');
  const more = change.filesTotal - shown.length;
  return {
    ...base, title: change.repo + ': ' + what + (what.startsWith(commits) ? '' : ' (' + commits + ')'),
    detail: [files + (more > 0 ? '; ' + more + ' more file' + (more === 1 ? '' : 's') : ''),
      change.commits?.[0] ? 'Latest: ' + change.commits[0].title + (change.commits[0].author ? ' (' + change.commits[0].author + ')' : '') : ''].filter(Boolean).join('. '),
  };
}

function githubEvents(current, previous, subnets, add) {
  for (const subnet of subnets) {
    const now = current?.[subnet.github];
    const before = previous?.[subnet.github];
    const tag = { netuid: subnet.netuid, subnet: subnet.name };
    // What each push changed, read from its diff by the build (scripts/code-changes.mjs).
    const changes = newChanges(now, before);
    const groups = new Map();
    for (const change of changes) {
      if (!groupable(change)) { add(codeEvent(change, tag)); continue; }
      const key = String(change.alert) + ':' + changeKinds(change).labels.join(',');
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(change);
    }
    for (const group of groups.values()) add(group.length > 1 ? groupEvent(group, tag, subnet.github) : codeEvent(group[0], tag));
    const diffed = new Set(changes.filter(change => !change.newRepo).map(change => change.repo));
    // A stale previous snapshot retains the last successful rows and checkedAt.
    if (!now?.data || !before?.data || now.stale) continue;
    const seen = new Set(before.data.map(alertIdentity));
    const since = Date.parse(before.checkedAt) - 3600_000;
    const fresh = now.data.filter(row => !seen.has(alertIdentity(row)) && Date.parse(row.date) >= since);
    for (const row of fresh.filter(item => item.kind === 'releases')) {
      add({ ...tag, id: 'gh:' + alertIdentity(row), severity: 'alert', kind: 'github', url: row.url,
        title: 'New ' + (row.prerelease ? 'pre-release' : 'release') + ' in ' + row.repo + ': ' + row.title, detail: row.author ? 'By ' + row.author + '.' : '' });
    }
    const commits = new Map();
    for (const row of fresh.filter(item => item.kind === 'commits')) {
      if (!commits.has(row.repo)) commits.set(row.repo, []);
      commits.get(row.repo).push(row);
    }
    for (const [repo, rows] of commits) {
      // A push whose diff was read is already reported, with what it changed.
      if (diffed.has(repo)) continue;
      add({ ...tag, id: 'gh:commits:' + subnet.github + '/' + repo + ':' + rows[0].sha, severity: 'notice', kind: 'github', url: rows[0].url,
        title: rows.length + (rows.length === 1 ? ' new commit in ' : ' new commits in ') + repo, detail: rows[0].title });
    }
    for (const row of fresh.filter(item => item.kind === 'pulls' && item.state === 'merged')) {
      add({ ...tag, id: 'gh:' + alertIdentity(row), severity: 'notice', kind: 'github', url: row.url,
        title: 'Pull request merged in ' + row.repo + ': ' + row.title, detail: row.author ? 'By ' + row.author + '.' : '' });
    }
  }
}

function discordEvents(current, previous, subnets, add) {
  if (!current?.data || !previous?.data || current.stale || previous.stale) return;
  const since = Date.parse(previous.checkedAt) - 15 * 60_000;
  for (const subnet of subnets) {
    const seen = new Set((previous.data[subnet.netuid]?.posts || []).map(post => post.id));
    for (const post of current.data[subnet.netuid]?.posts || []) {
      if (seen.has(post.id) || Date.parse(post.at) < since) continue;
      const first = post.text.split('\n').find(line => line.trim()) || post.text;
      add({ netuid: subnet.netuid, subnet: subnet.name, id: 'discord:' + post.id, severity: post.important ? 'alert' : 'notice',
        kind: 'discord', url: post.url, title: post.author + (post.thread ? ' in ' + post.thread : '') + ': ' + first.replaceAll('*', '').slice(0, 140),
        detail: post.important ? 'Keywords: ' + post.keywords.join(', ') + '.' : '' });
    }
  }
}

export function detectEvents({ current, previous, history, subnets, now }) {
  const events = [];
  const seen = new Set(history.map(event => event.id));
  const add = event => {
    if (seen.has(event.id)) return;
    seen.add(event.id);
    events.push({ at: now, ...event });
  };
  if (current.overview?.data?.subnets && previous.overview?.data?.subnets && !current.overview.stale) {
    overviewEvents(current.overview, previous.overview, add, now);
  }
  githubEvents(current.github, previous.github, subnets, add);
  discordEvents(current.discord, previous.discord, subnets, add);
  return events;
}

export function appendEvents(events, history) {
  return [...events.slice().reverse(), ...history].slice(0, KEEP_EVENTS);
}

// Keep a time-based history for the subnet history without growing the feed polled on every page.
export function extendEventHistory({ current, published, saved, now }) {
  const cutoff = Date.parse(now) - EVENT_HISTORY_MS;
  const coverage = [published?.coverageFrom, saved?.coverageFrom, current.at(-1)?.at, now]
    .map(value => Date.parse(value)).filter(Number.isFinite);
  const entries = new Map();
  for (const event of [...(saved?.data || []), ...(published?.data || []), ...current]) {
    if (Date.parse(event.at) >= cutoff) entries.set(event.id, event);
  }
  return { data: [...entries.values()].sort((a, b) => Date.parse(b.at) - Date.parse(a.at)),
    coverageFrom: new Date(Math.max(cutoff, Math.min(...coverage))).toISOString(), through: now };
}
