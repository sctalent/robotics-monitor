import assert from 'node:assert/strict';
import test from 'node:test';
import { alphaToTao, chainQuote, dailyAllocation, taoCompact, taoText } from '../public/lib/money.js';
import { competitionIsRunning } from '../public/lib/competitions.js';
import { historyWindow } from '../public/lib/history.js';
import { serverSource } from '../scripts/bundle.mjs';

const now = Date.parse('2026-12-22T13:00:00Z');
const quoteChain = { price: .01, priceBlock: 100, pricedAt: new Date(now).toISOString() };

test('TAO valuations require a dated main-chain quote with a real block', () => {
  assert.equal(chainQuote({ ...quoteChain, price: NaN }, now), null);
  assert.equal(chainQuote({ ...quoteChain, price: 0 }, now), null);
  assert.equal(chainQuote({ ...quoteChain, priceBlock: null }, now), null);
  assert.equal(chainQuote({ ...quoteChain, pricedAt: null }, now), null);
  assert.equal(chainQuote({ ...quoteChain, pricedAt: new Date(now + 31_000).toISOString() }, now), null);
  const quote = chainQuote(quoteChain, now);
  assert.equal(alphaToTao(2376, quote), 23.76);
  assert.equal(alphaToTao(0, quote), 0);
  assert.equal(alphaToTao(100, null), null);
  assert.equal(alphaToTao(null, quote), null);
  assert.equal(alphaToTao(Infinity, quote), null);
});

test('old on-chain quotes are retained with stale status, and tiny values do not become zero', () => {
  assert.equal(chainQuote(quoteChain, now + 121_000).stale, true);
  assert.equal(chainQuote(quoteChain, now + 119_000).stale, false);
  assert.equal(taoText(null), 'Unavailable');
  assert.equal(taoText(0), '0.00 TAO-eq');
  assert.equal(taoText(.00000001), '0.00000001 TAO-eq');
  assert.equal(taoText(1e-15), '1.00e-15 TAO-eq');
  assert.equal(taoText(1234.56789), '1,234.56789 TAO-eq');
});

test('compact amounts stay short without turning small earnings into zero', () => {
  for (const [value, text] of [[null, '—'], [NaN, '—'], [0, '0'], [1234.56, '1,235'], [45.834188, '45.83'], [.110852, '0.1109'], [.000515, '0.00052'],
    [.00000001, '1.0e-8'], [-6.7, '-6.70']]) assert.equal(taoCompact(value), text);
});

test('allocation budgets convert alpha issuance, keep withholding separate and include gamma', () => {
  const chain = { ...quoteChain, pricedAt: new Date().toISOString(), alphaOutPerDay: 7200,
    taoPerBlock: .001, minerPoolPerDay: 2376, minerBurnedFraction: .5,
    emissionSplit: { miner: .33, validator: .36, owner: .3, burn: 0, recycle: 0, gamma: [{ target_netuid: 28, share: .01 }] } };
  const allocation = dailyAllocation(chain);
  assert.equal(allocation.minerGross, 23.76);
  assert.equal(allocation.minerNet, 11.88);
  assert.equal(allocation.withheld, 11.88);
  assert.equal(allocation.validator, 25.919999999999998);
  assert.equal(allocation.owner, 21.599999999999998);
  assert.equal(allocation.gamma[0].value, .72);
  const total = allocation.minerNet + allocation.withheld + allocation.validator + allocation.owner + allocation.gamma[0].value;
  assert.ok(Math.abs(total - 72) < 1e-10);
  assert.notEqual(allocation.minerGross, chain.taoPerBlock * 7200 * chain.emissionSplit.miner);
  assert.equal(dailyAllocation({ ...chain, minerBurnedFraction: null }).minerNet, null);
  assert.equal(dailyAllocation({ ...chain, priceBlock: null }).minerGross, null);
});

test('a zero miner split does not erase the other allocations or divide by zero', () => {
  const allocation = dailyAllocation({ ...quoteChain, pricedAt: new Date().toISOString(), alphaOutPerDay: 7200, minerPoolPerDay: 0,
    minerBurnedFraction: 0, emissionSplit: { miner: 0, validator: .7, owner: .3 } });
  assert.equal(allocation.minerNet, 0);
  assert.ok(Math.abs(allocation.validator - 50.4) < 1e-10);
  assert.ok(Math.abs(allocation.owner - 21.6) < 1e-10);
});

test('finished, archived and pre-launch competitions do not count as running', () => {
  for (const stage of ['finished', 'completed', 'closed', 'archived', 'upcoming', 'pending']) {
    assert.equal(competitionIsRunning({ status: 'active', stage }), false, stage);
  }
  assert.equal(competitionIsRunning({ status: 'active', stage: 'contest', testMode: true }), false);
  assert.equal(competitionIsRunning({ status: 'active', stage: 'evaluation' }), true);
  assert.equal(competitionIsRunning({ status: 'finished', stage: 'round 4' }), false);
});

test('history follows generic Apex round openings and archived competition openings', () => {
  const start = now - 20 * 86_400_000;
  for (const [label, stage] of [['Round starts', 'Round 67 · open'], ['Competition starts', 'completed']]) {
    const result = historyWindow({ stage, schedule: [{ label, at: new Date(start).toISOString() }] }, 'auto', now);
    assert.deepEqual(result, { start, end: now, round: true });
  }
});

test('failed Unidroid and Attune detail reads fail the snapshot instead of publishing empty records', async t => {
  t.mock.method(globalThis, 'fetch', async address => {
    const url = new URL(address);
    if (url.hostname === 'api.unidroid.ai') {
      if (url.pathname === '/v1/challenges') return Response.json([{ id: 'phase-2', name: 'Phase 2' }]);
      if (url.pathname.endsWith('/submissions')) return new Response(null, { status: 503 });
      if (url.pathname.endsWith('/validators')) return Response.json({ validators: [] });
      if (url.pathname.endsWith('/phase-2')) return Response.json({ id: 'phase-2' });
      return Response.json([]);
    }
    if (url.pathname === '/v1/skills') return Response.json([{ id: 'pick', name: 'Pick', leaves: [{ id: 'pick-expert', kind: 'expert' }] }]);
    if (url.pathname === '/v1/skills/pick/expert') return Response.json({ king: null });
    return new Response(null, { status: 503 });
  });
  const source = 'const assets = {};\n' + await serverSource();
  const api = (await import('data:text/javascript;base64,' + Buffer.from(source).toString('base64'))).default;
  for (const netuid of [131, 58]) {
    const response = await api.fetch(new Request('https://audit.test/api/details?netuid=' + netuid));
    assert.equal(response.status, 502);
    assert.match((await response.json()).error, /HTTP 503/);
  }
});
