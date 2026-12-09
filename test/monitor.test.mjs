import assert from 'node:assert/strict';
import test from 'node:test';
import { SUBNETS } from '../public/lib/subnets.js';
import { serverSource } from '../scripts/bundle.mjs';
import { detectEvents, mergeOverview } from '../scripts/events.mjs';

const at = minute => new Date(Date.UTC(2026, 11, 8, 12, minute)).toISOString();
const competition = hotkey => ({ id: 'board', name: 'Board', champion: { hotkey } });

async function workerBundle() {
  const source = 'const assets = {};\n' + await serverSource();
  return (await import('data:text/javascript;base64,' + Buffer.from(source).toString('base64'))).default;
}

function snapshot(minute, competitions, candidates = []) {
  const health = ['Economics', 'Metagraph', 'Boards'].map((name, index) => ({ name, ok: index < 2 || competitions !== null }));
  return { checkedAt: at(minute), data: { candidates, subnets: [{ netuid: 116, health, competitions: competitions || [] }] } };
}

function compare(current, previous, history = []) {
  return detectEvents({ current: { overview: current }, previous: { overview: previous }, history, subnets: [], now: current.checkedAt });
}

test('a returning champion alerts again, while replaying the same transition stays silent', () => {
  const a = snapshot(0, [competition('A')]);
  const b = snapshot(5, [competition('B')]);
  const first = compare(b, a);
  assert.deepEqual(first.map(event => event.kind), ['champion']);
  const back = snapshot(10, [competition('A')]);
  const history = [...first, ...compare(back, b, first)];
  const again = snapshot(15, [competition('B')]);
  const regained = compare(again, back, history);
  assert.deepEqual(regained.map(event => event.kind), ['champion']);
  assert.deepEqual(compare(again, back, [...regained, ...history]), []);
});

test('competition and registry recovery use the last successful lists, including empty ones', () => {
  for (const baseline of [[], [competition('A')]]) {
    let previous = mergeOverview(snapshot(0, baseline), null, at(0));
    for (const minute of [5, 10]) {
      const outage = mergeOverview(snapshot(minute, null, null), previous, at(minute));
      assert.deepEqual(outage.data.subnets[0].competitions, baseline);
      assert.equal(outage.data.subnets[0].staleCompetitions, true);
      assert.equal(outage.data.staleCandidates, true);
      assert.deepEqual(compare(outage, previous), []);
      previous = outage;
    }
    const restored = mergeOverview(snapshot(15, [competition('B')], [{ netuid: 3, name: 'New' }]), previous, at(15));
    assert.deepEqual(compare(restored, previous).map(event => event.kind), ['subnet', baseline.length ? 'champion' : 'competition']);
  }
  const unavailable = mergeOverview(snapshot(0, null, null), null, at(0));
  assert.deepEqual(compare(snapshot(5, [competition('A')]), unavailable), []);
});

test('GitHub recovery picks up releases published during the outage', () => {
  const before = { data: [], checkedAt: at(0), stale: true };
  const after = { data: [{ kind: 'releases', repo: 'repo', title: 'v1', url: 'https://example.org/v1', date: at(15) }] };
  const events = detectEvents({ previous: { github: { org: before } }, current: { github: { org: after } },
    subnets: [{ github: 'org', netuid: 116 }], history: [], now: at(20) });
  assert.deepEqual(events.map(event => event.kind), ['github']);
});

test('a failed Carbon board read marks the competition source down and fails the details snapshot', async t => {
  t.mock.method(globalThis, 'fetch', async url => String(url).endsWith('/index.json')
    ? Response.json({ boards: [{ slug: 'board' }] }) : new Response(null, { status: 503 }));
  const worker = await workerBundle();
  const overview = await (await worker.fetch(new Request('https://monitor.test/api/overview'))).json();
  const carbon = overview.data.subnets.find(subnet => subnet.netuid === 116);
  assert.equal(carbon.health.find(source => source.name === 'Carbon boards').ok, false);
  const details = await worker.fetch(new Request('https://monitor.test/api/details?netuid=116'));
  assert.equal(details.status, 502);
  assert.match((await details.json()).error, /Carbon/);
});

test('price fallback retries only failed quotes at their original blocks', async t => {
  const calls = [];
  const height = 100000;
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    if (!options?.body) return new Response(null, { status: 503 });
    const body = JSON.parse(options.body);
    if (!Array.isArray(body)) {
      return Response.json({ result: { number: '0x' + height.toString(16), timestamp: Math.floor(Date.now() / 1000) } });
    }
    calls.push(body.map(call => call.params));
    const firstProvider = calls.length === 1 || calls.length === 3;
    return Response.json(body.map(({ id }) => firstProvider && id === 0
      ? { id, error: { code: -32000 } }
      : { id, result: '0x' + ((firstProvider ? 1n : 2n) * 10n ** 18n).toString(16).padStart(64, '0') }).reverse());
  });
  const worker = await workerBundle();
  const feed = await (await worker.fetch(new Request('https://prices.test/api/overview'))).json();
  assert.deepEqual(calls.map(batch => batch.length), [SUBNETS.length, 1, SUBNETS.length * 2, 1]);
  assert.deepEqual(calls[1], [calls[0][0]]);
  assert.deepEqual(calls[3], [calls[2][0]]);
  const chain = feed.data.subnets.find(subnet => subnet.netuid === 42).chain;
  assert.deepEqual([chain.priceBlock, chain.price, chain.priceDayAgo, chain.priceWeekAgo], [height, 2, 2, 1]);
  assert.equal(chain.earningMiners, null);
});

test('refresh on the overview revalidates every displayed feed', async t => {
  t.mock.method(globalThis, 'fetch', async () => Response.json({ data: [] }));
  globalThis.document = { documentElement: { hasAttribute: () => false } };
  t.after(() => { delete globalThis.document; });
  const { load } = await import('../public/lib/store.js');
  const { overviewView } = await import('../public/views/overview.js');
  const reload = async force => {
    const requests = [];
    overviewView.load((...args) => requests.push(load(...args)), {}, force);
    await Promise.all(requests);
  };
  await reload(false);
  const feeds = globalThis.fetch.mock.calls.map(call => call.arguments[0]);
  assert.equal(new Set(feeds).size, SUBNETS.length + 3);
  await reload(false);
  assert.equal(globalThis.fetch.mock.callCount(), feeds.length);
  await reload(true);
  assert.deepEqual(globalThis.fetch.mock.calls.slice(feeds.length).map(call => call.arguments[0]), feeds);
});

test('UID roles distinguish funded mining, validator permits, and dividends', async () => {
  const { roleOf } = await import('../public/lib/roles.js');
  const mixed = { hotkey: 'A', validator_permit: true, mining_share: 0.1, dividends: 0 };
  assert.deepEqual(roleOf(mixed, 'A'), ['Owner', 'Miner', 'Validator']);
  assert.deepEqual(roleOf({ ...mixed, validator_permit: false, dividends: 0.2 }), ['Miner', 'Dividend recipient']);
  assert.deepEqual(roleOf({ ...mixed, is_burn_uid: true }), ['Burn', 'Validator']);
  assert.deepEqual(roleOf({ mining_share: 0, incentive: 1 }), ['Registered']);
  assert.deepEqual(roleOf(null), ['Unregistered']);
});

test('emission projections use the subnet split, measured withholding and funded mechanisms', async t => {
  const rows = [
    { uid: 0, hotkey: 'owner', coldkey: 'C', is_burn_uid: true, validator_permit: true, dividends: 1 },
    { uid: 1, hotkey: 'miner', coldkey: 'M', validator_permit: true, dividends: 0 },
  ];
  t.mock.method(globalThis, 'fetch', async url => {
    const { pathname, searchParams } = new URL(url);
    const ok = data => Response.json({ data });
    if (pathname.endsWith('/economics')) return ok({ subnets: [{ netuid: 44, alpha_out_emission: 1, miner_burned_fraction: 0.1 }] });
    if (pathname.endsWith('/emission-splits')) return ok({ subnets: [{ netuid: 44, miner: 0.44 }] });
    if (pathname.endsWith('/emission-pipeline')) return ok({ block_emission_tao: 0.5, chain_state: { block: 5 },
      subnets: [{ netuid: 44, tao_in_emission: 0.01, excess_tao: 0.02 }] });
    if (pathname.endsWith('/44/mechanisms')) return ok({ mechanism_count: 2, mechanisms: [{ mechid: 0, emission_split: 0.25 }, { mechid: 1, emission_split: 0.75 }] });
    if (pathname.endsWith('/44/metagraph')) {
      const mechid = Number(searchParams.get('mechid'));
      const neurons = rows.map(row => ({ ...row, incentive: row.uid === mechid ? 1 : 0, emission_tao: 100 }));
      return ok({ block_number: 4, mechid, neuron_count: neurons.length, neurons: mechid ? neurons.reverse() : neurons });
    }
    return new Response(null, { status: 503 });
  });
  const worker = await workerBundle();
  const api = async path => (await (await worker.fetch(new Request('https://distribution.test/api/' + path))).json()).data;
  const graph = await api('metagraph?netuid=44');
  assert.deepEqual(graph.neurons.map(row => row.mining_share), [0.25, 0.75]);
  const chain = (await api('chain')).subnets[44];
  assert.deepEqual([chain.emissionShare, chain.totalEmissionShare], [0.02, 0.06]);
  assert.deepEqual([chain.minerPoolPerDay, chain.minerBurnedFraction], [3168, 0.1]);
  assert.deepEqual(chain.topOperators, [{ coldkey: 'M', uids: [1], share: 0.75 }]);
  assert.deepEqual([chain.earningMiners, chain.validatorPermits, chain.validators], [1, 2, 1]);
  assert.equal(chain.epochEmission, 200);
});
