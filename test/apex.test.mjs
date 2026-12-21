import assert from 'node:assert/strict';
import test from 'node:test';
import { serverSource } from '../scripts/bundle.mjs';
import { createGitHubReader } from '../public/lib/github.js';
import { detectEvents, mergeOverview } from '../scripts/events.mjs';

const root = 'https://apex.macrocosmos.ai/api/mainnet/dashboard/competitions';
const round = { round_number: 67, state: 'open', start_at: '2026-12-21T15:11:08.867088', end_at: '2026-12-22T15:11:08.926888', spec_version: '0.9.2' };
const assembly = { id: 14, name: 'Assembly', state: 'active', pkg: 'nist', curr_round: round,
  curr_top_score_id: 1, top_scorer_hotkey: 'A', top_score_value: 0.15, total_submissions: 3, score_to_beat: 0.1515 };
const submission = { id: 1, hotkey: 'A', round_number: 67, submitted_at: '2026-12-21T15:11:09.203201', version: 0, score: 0.15, state: 'scored' };
const page = (key, rows, more = false) => Response.json({ [key]: rows, pagination: { has_more: more } });

async function worker() {
  const source = 'const assets = {};\n' + await serverSource();
  return (await import('data:text/javascript;base64,' + Buffer.from(source).toString('base64'))).default;
}

function upstreamFor(t, override = () => null) {
  const calls = [];
  t.mock.method(globalThis, 'fetch', async address => {
    const url = new URL(address);
    calls.push(url);
    const overridden = override(url);
    if (overridden) return overridden;
    if (url.origin !== new URL(root).origin) return new Response(null, { status: 503 });
    if (url.pathname === new URL(root).pathname) return page('competitions', [assembly]);
    if (url.pathname.endsWith('/coming-soon')) return Response.json({ competitions: [] });
    if (url.pathname.endsWith('/miners') || url.pathname.endsWith('/submissions')) return page('miners', [submission]);
    if (url.pathname.endsWith('/top-scores')) return page('top_scores', [{ ...submission, date: submission.submitted_at, revealed: false }]);
    return new Response(null, { status: 503 });
  });
  return calls;
}

test('Apex follows registry pagination, upcoming contests and only current-round standings', async t => {
  const calls = upstreamFor(t, url => {
    if (url.pathname === new URL(root).pathname) return url.searchParams.get('start_idx') === '0'
      ? page('competitions', [{ id: 12, name: 'Olympics', state: 'completed' }, { id: 10, name: 'Clustering', state: 'stale' }], true)
      : page('competitions', [assembly]);
    if (url.pathname.endsWith('/coming-soon')) return Response.json({ competitions: [{ id: 17, name: 'Next task' }] });
    if (url.pathname.endsWith('/miners')) return page('miners', [{ ...submission, hotkey: 'old', round_number: 66, score: 1 }, submission]);
    return null;
  });
  const api = await worker();
  const feed = await (await api.fetch(new Request('https://apex.test/api/overview?test=registry'))).json();
  const apex = feed.data.subnets.find(row => row.netuid === 1);
  assert.equal(apex.health[2].ok, true);
  assert.deepEqual(apex.competitions.map(row => row.id), ['17', '14']);
  const current = apex.competitions[1];
  assert.equal(current.stage, 'Round 67 · open');
  assert.equal(current.champion.hotkey, 'A');
  assert.deepEqual(current.leaders.map(row => row.hotkey), ['A']);
  assert.equal(current.leaders[0].submittedAt, '2026-12-21T15:11:09.203201Z');
  assert.equal(current.schedule[1].at, '2026-12-22T15:11:08.926888Z');
  assert.equal(current.rules.spec_version, '0.9.2');
  assert.ok(calls.some(url => url.searchParams.get('start_idx') === '2'));
  assert.equal(calls.find(url => url.pathname.endsWith('/miners')).searchParams.get('round_number'), '67');
});

test('Apex reads all submission pages, sorts UTC times and archives ended contests', async t => {
  const calls = upstreamFor(t, url => {
    if (url.pathname === new URL(root).pathname) return page('competitions', [assembly,
      { id: 15, name: 'URnetwork', state: 'completed', end_at: '2026-12-03T01:03:39.114615' }]);
    if (url.pathname.endsWith('/submissions')) return url.searchParams.get('start_idx') === '0'
      ? page('miners', [{ ...submission, id: 2, submitted_at: '2026-12-20T11:00:00+00:00', round_number: 66 }], true)
      : page('miners', [submission]);
    return null;
  });
  const api = await worker();
  const result = await (await api.fetch(new Request('https://apex.test/api/details?netuid=1&test=submissions'))).json();
  const { submissions, leaders, archive } = result.data.tabs;
  assert.deepEqual(submissions[0].rows.map(row => row.id), [1, 2]);
  assert.deepEqual(submissions[0].rows.map(row => row.submitted), ['2026-12-21T15:11:09.203201Z', '2026-12-20T11:00:00+00:00']);
  assert.equal(submissions[0].rows[0].current, 'Current round');
  assert.equal(submissions[0].rows[1].current, 'Past round');
  assert.equal(leaders[0].rows[0].submitted, submission.submitted_at + 'Z');
  assert.equal(archive[0].rows[0].competition.text, 'URnetwork');
  assert.equal(archive[0].rows[0].ended, '2026-12-03T01:03:39.114615Z');
  assert.ok(calls.some(url => url.pathname.endsWith('/submissions') && url.searchParams.get('start_idx') === '1'));
});

test('Apex outages and malformed champions keep last good data without repeat champion alerts', async t => {
  let mode = 'ok';
  upstreamFor(t, url => {
    if (mode === 'failed' && url.pathname.endsWith('/miners')) return new Response(null, { status: 503 });
    if (mode === 'malformed' && url.pathname === new URL(root).pathname) {
      const { top_scorer_hotkey, ...incomplete } = assembly;
      return page('competitions', [incomplete]);
    }
    return null;
  });
  const api = await worker();
  const read = async run => {
    const result = await (await api.fetch(new Request('https://apex.test/api/overview?test=outage&run=' + run))).json();
    return { checkedAt: '2026-12-21T15:' + String(run).padStart(2, '0') + ':00Z',
      data: { subnets: [result.data.subnets.find(row => row.netuid === 1)] } };
  };
  let before = mergeOverview(await read(0), null, '2026-12-21T15:00:00Z');
  for (const [run, state] of [[5, 'failed'], [10, 'malformed'], [15, 'ok']]) {
    mode = state;
    const after = mergeOverview(await read(run), before, '2026-12-21T15:' + run + ':00Z');
    assert.equal(after.data.subnets[0].health[2].ok, state === 'ok');
    assert.equal(after.data.subnets[0].competitions[0].champion.hotkey, 'A');
    assert.deepEqual(detectEvents({ current: { overview: after }, previous: { overview: before }, history: [], subnets: [], now: after.checkedAt })
      .filter(event => event.kind === 'champion'), []);
    before = after;
  }
});

test('Apex refuses incomplete submission pagination instead of publishing a partial snapshot', async t => {
  upstreamFor(t, url => url.pathname.endsWith('/submissions') ? page('miners', [], true) : null);
  const api = await worker();
  const result = await api.fetch(new Request('https://apex.test/api/details?netuid=1&test=broken-page'));
  assert.equal(result.status, 502);
  assert.match((await result.json()).error, /pagination/);
});

test('Apex GitHub feed excludes other Macrocosmos projects', async () => {
  const calls = [];
  const { readOrg } = createGitHubReader(async path => {
    calls.push(path);
    if (path.startsWith('/orgs/')) return { data: ['other-subnet', 'apex', 'apex-competition-nist-assembly'].map(name => ({ name })) };
    if (path.startsWith('/search/')) return { data: { items: [] } };
    return { data: [] };
  });
  const feed = await readOrg('macrocosm-os', 'apex');
  assert.deepEqual(feed.repos.map(row => row.name), ['apex', 'apex-competition-nist-assembly']);
  assert.equal(calls.some(path => path.includes('/other-subnet/')), false);
  const query = new URL('https://github.test' + calls.find(path => path.startsWith('/search/'))).searchParams.get('q');
  assert.match(query, /repo:macrocosm-os\/apex/);
  assert.equal(query.includes('org:macrocosm-os'), false);
});
