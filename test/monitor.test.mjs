import assert from 'node:assert/strict';
import test from 'node:test';
import { SUBNETS } from '../public/lib/subnets.js';
import { historySeries, historyWindow, seriesSegments } from '../public/lib/history.js';
import { serverSource } from '../scripts/bundle.mjs';
import { detectEvents, extendEventHistory, mergeOverview } from '../scripts/events.mjs';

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

test('history follows the selected round opening and leaves gaps between missing daily readings', () => {
  const day = 86_400_000;
  const now = Date.parse(at(0));
  const opening = now - 12 * day;
  const step = (label, time) => ({ label, at: new Date(time).toISOString() });
  const current = { stage: 'round 9', schedule: [step('Round 10 starts', now + day), step('Round 9 starts', opening)] };
  assert.deepEqual(historyWindow(current, 'auto', now), { start: opening, end: now, round: true });
  assert.deepEqual(historyWindow(current, '7', now), { start: now - 7 * day, end: now, round: false });
  assert.deepEqual(historyWindow({ ...current, schedule: current.schedule.slice(0, 1) }, 'auto', now), historyWindow(null, '7', now));
  const points = historySeries([{ at: now - 3 * day, price: 1 }, { at: now - 2 * day, price: null }, { at: now - day, price: 3 }],
    'price', historyWindow(current, 'auto', now));
  assert.deepEqual(seriesSegments(points).map(segment => segment.map(point => point.value)), [[1], [3]]);
});

test('subnet history retains events by time across publications without duplicating a retried event', () => {
  const near = { id: 'kept', at: at(0) };
  const fresh = { id: 'new', at: at(2) };
  const old = { id: 'expired', at: '2026-01-01T00:00:00Z' };
  const published = { data: [near, old], coverageFrom: old.at };
  const archive = extendEventHistory({ current: [fresh, near], published, now: at(4) });
  assert.deepEqual(archive.data, [fresh, near]);
  assert.equal(archive.coverageFrom, '2026-09-09T12:04:00.000Z');
  assert.deepEqual(extendEventHistory({ current: [fresh], saved: archive, now: at(4) }), archive);
});

test('daily history skips pre-registration data and the unfinished price candle', async t => {
  const today = new Date().toISOString().slice(0, 10);
  const prices = ['2000-01-01', '2000-01-03', today].map(day => ({ bucket_start_iso: day + 'T00:00:00Z', close: .05 }));
  const points = prices.map(row => ({ snapshot_date: row.bucket_start_iso.slice(0, 10), neuron_count: 7 }));
  t.mock.method(globalThis, 'fetch', async url => {
    const path = new URL(url).pathname;
    if (path.endsWith('/ohlc')) return Response.json({ data: { candles: prices } });
    if (path.endsWith('/history')) return Response.json({ data: { points } });
    return Response.json({ data: { entries: [{ netuid: 131, event: 'registered', observed_at: '2000-01-02T12:00:00Z' }] } });
  });
  const worker = await workerBundle();
  const response = await worker.fetch(new Request('https://monitor.test/api/subnet-history?netuid=131'));
  const { data } = await response.json();
  assert.deepEqual(data.price, [{ at: Date.parse('2000-01-03T23:59:59.999Z'), price: .05 }]);
  assert.deepEqual(data.metagraph.map(row => row.uids), [7, 7]);
});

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

// Replays a run every five minutes. The event log starts empty each time, as it is once newer events push an old alert out.
function replay(minutes, isUp, previous, history = []) {
  const events = [];
  for (const minute of minutes) {
    const current = mergeOverview(snapshot(minute, isUp(minute) ? [] : null, isUp(minute) ? [] : null), previous, at(minute));
    events.push(...compare(current, previous, history).filter(event => event.kind === 'source').map(event => [minute, event.severity, event.title]));
    previous = current;
  }
  return { events, previous };
}
const everyFive = (from, to) => Array.from({ length: (to - from) / 5 + 1 }, (_, index) => from + index * 5);

test('an outage alerts once however long it lasts, and a new one after recovery alerts again', () => {
  const week = 7 * 1440;
  const { events } = replay(everyFive(5, week + 60), minute => minute >= week && minute < week + 10, mergeOverview(snapshot(0, []), null, at(0)));
  assert.deepEqual(events, [[35, 'alert', 'Boards has been failing for 30 min'], [week, 'notice', 'Boards recovered'],
    [week + 40, 'alert', 'Boards has been failing for 30 min']]);
});

test('an outage reported before the marker existed stays quiet once its alert leaves the log', () => {
  const start = replay(everyFive(5, 600), () => false, mergeOverview(snapshot(0, []), null, at(0))).previous;
  // State saved by the earlier version: no marker, with the alert still in the event log.
  const saved = structuredClone(start);
  for (const source of saved.data.subnets[0].health) delete source.outageReported;
  const alert = compare(saved, saved).find(event => event.kind === 'source');
  assert.equal(alert.severity, 'alert');
  const first = replay([605], () => false, saved, [alert]);
  assert.deepEqual(first.events, []);
  assert.deepEqual(replay(everyFive(610, 900), () => false, first.previous).events, []);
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
  const chain = feed.data.subnets.find(subnet => subnet.netuid === SUBNETS[0].netuid).chain;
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

test('deadline alerts when a step enters the window and stays quiet as the deadline moves inside it', () => {
  const withDeadline = (minute, due) => snapshot(minute, [{ ...competition('A'), schedule: [{ label: 'Reward ends', at: at(due) }] }]);
  const outside = withDeadline(0, 1445);
  const inside = withDeadline(5, 1445);
  assert.deepEqual(compare(inside, outside).map(event => event.kind), ['deadline']);
  const moved = withDeadline(365, 1805);
  assert.deepEqual(compare(moved, inside), []);
  const postponed = withDeadline(370, 1820);
  assert.deepEqual(compare(postponed, moved), []);
  assert.deepEqual(compare(withDeadline(380, 1820), postponed).map(event => event.kind), ['deadline']);
  assert.deepEqual(compare(withDeadline(1500, 1510), inside).map(event => event.kind), []);
  const distinct = withDeadline(365, 1805);
  distinct.data.subnets[0].competitions[0].schedule[0].label = 'Voting starts';
  assert.deepEqual(compare(distinct, inside).map(event => event.kind), ['deadline']);

  const prior = mergeOverview(inside, null, inside.checkedAt);
  const outage = mergeOverview(snapshot(1500, null), prior, at(1500));
  const recovered = withDeadline(1505, 1600);
  assert.equal(compare(recovered, outage).some(event => event.kind === 'deadline'), false);
});

test('emission changes need both a 25% relative move and a 0.01 percentage point absolute move', () => {
  const withShare = (minute, emissionShare) => {
    const result = snapshot(minute, []);
    result.data.subnets[0].chain = { emissionShare, shareBasis: 'injected-of-emitted' };
    return result;
  };
  assert.deepEqual(compare(withShare(5, 0.00004), withShare(0, 0.00002)), []);
  assert.deepEqual(compare(withShare(5, 0.0021), withShare(0, 0.002)), []);
  assert.deepEqual(compare(withShare(5, 0.003), withShare(0, 0.002)).map(event => event.title), ['Emission share rose to 0.30%']);
});

test('an Attune detail failure keeps the champion and recovery does not repeat the alert', async t => {
  let payload = { king: { uid: 560 }, ranks: [] };
  t.mock.method(globalThis, 'fetch', async url => {
    const path = new URL(url).pathname;
    if (path === '/v1/skills') return Response.json([{ id: 'bin-picking', name: 'Bin picking', leaves: [{ id: 'expert', kind: 'expert' }] }]);
    if (path === '/v1/skills/bin-picking/expert' && payload !== undefined) return Response.json(payload);
    return new Response(null, { status: 503 });
  });
  const worker = await workerBundle();
  const read = async minute => {
    const { data } = await (await worker.fetch(new Request('https://attune.test/api/overview?run=' + minute))).json();
    return { checkedAt: at(minute), data: { subnets: [data.subnets.find(item => item.netuid === 58)] } };
  };
  const good = mergeOverview(await read(0), null, at(0));
  payload = undefined;
  const failed = mergeOverview(await read(5), good, at(5));
  assert.equal(failed.data.subnets[0].health[2].ok, false);
  assert.equal(failed.data.subnets[0].competitions[0].champion.uid, 560);
  assert.deepEqual(compare(failed, good), []);
  assert.equal((await worker.fetch(new Request('https://attune.test/api/details?netuid=58'))).status, 502);
  payload = {};
  const malformed = mergeOverview(await read(10), failed, at(10));
  assert.equal(malformed.data.subnets[0].health[2].ok, false);
  payload = { king: { uid: 560 }, ranks: [] };
  const recovered = mergeOverview(await read(15), malformed, at(15));
  assert.equal(recovered.data.subnets[0].health[2].ok, true);
  assert.deepEqual(compare(recovered, malformed), []);
  payload = { king: null, ranks: [] };
  const cleared = await read(20);
  assert.equal(cleared.data.subnets[0].health[2].ok, true);
  assert.match(compare(cleared, recovered)[0].title, /No champion listed/);
});

test('THOR displays published revenue without recreating old orderbook entries', async t => {
  const headers = ['Date', 'Ref', 'Type', 'Status', 'Amount', 'Transaction'];
  const table = '<table><thead><tr>' + headers.map(label => '<th>' + label + '</th>').join('') + '</tr></thead><tbody>';
  let page = table + '<tr><td>9 Dec 2026</td><td>THR-002</td><td>Revenue</td><td><span>Paid</span></td>' +
    '<td>25,000 USDC</td><td>Settled off-chain</td></tr></tbody></table>';
  let cancelled = false;
  t.mock.method(globalThis, 'fetch', async url => {
    if (String(url) !== 'https://thormachines.ai/revenue') return new Response(null, { status: 503 });
    if (!page.includes('</table>')) return new Response(page);
    return new Response(new ReadableStream({
      start(controller) { controller.enqueue(new TextEncoder().encode(page)); },
      cancel() { cancelled = true; },
    }));
  });
  const worker = await workerBundle();
  const overview = await (await worker.fetch(new Request('https://thor.test/api/overview'))).json();
  const thor = overview.data.subnets.find(item => item.netuid === 112);
  assert.deepEqual(thor.competitions, []);
  assert.equal(thor.health.find(source => source.name === 'THOR revenue').ok, true);
  const details = await (await worker.fetch(new Request('https://thor.test/api/details?netuid=112'))).json();
  assert.equal(cancelled, true);
  assert.deepEqual(details.data.tabs.revenue[0].rows, [{ date: '9 Dec 2026', ref: 'THR-002', type: 'Revenue',
    status: 'Paid', amount: '25,000 USDC', transaction: 'Settled off-chain' }]);
  page = '<h1>Revenue</h1>';
  const broken = await worker.fetch(new Request('https://thor.test/api/details?netuid=112&run=2'));
  assert.equal(broken.status, 502);
});
