import assert from 'node:assert/strict';
import test from 'node:test';
import { competitionChoices, competitionSections, competitionStatus, podiumShares, selectCompetition } from '../public/lib/competitions.js';
import { serverSource } from '../scripts/bundle.mjs';
import { detectEvents } from '../scripts/events.mjs';

test('competition statuses distinguish finished, test and closed-submission contests from a generic active source status', () => {
  assert.equal(competitionStatus({ status: 'active', stage: 'finished' }), 'finished');
  assert.equal(competitionStatus({ status: 'active', stage: 'contest', testMode: true }), 'Test mode');
  assert.equal(competitionStatus({ status: 'active', stage: 'contest', acceptingSubmissions: false }), 'contest · submissions closed');
  assert.equal(competitionStatus({ status: 'archived', stage: 'latest season' }), 'archived');
});

test('competition results match exact IDs and never infer allocation from a shared hotkey', () => {
  const rows = [{ competitionId: '1', hotkey: 'same', score: 1 }, { competitionId: '11', hotkey: 'same', score: 2 }, { hotkey: 'same', score: 3 }];
  const tabs = { submissions: [{ type: 'table', title: 'Submissions', columns: [], rows }],
    unrelated: [{ type: 'table', title: 'Subnet rewards', columns: [], rows: [{ hotkey: 'same', emission: 100 }] }] };
  const sections = competitionSections(tabs, '1');
  assert.equal(sections.length, 1);
  assert.deepEqual(sections[0].rows, [rows[0]]);
  assert.equal(rows.length, 3);
  assert.deepEqual(competitionSections(tabs, 'missing')[0].rows, []);
});

test('archived competition choices keep their own results and do not replace active contests', () => {
  const primary = [{ id: '1', name: 'Active', entries: 7 }];
  const tabs = { archive: [{ title: 'Completed competitions', rows: [
    { competitionId: '1', competition: { text: 'Old name' }, entries: 1 },
    { competitionId: '2', competition: { text: 'Ended' }, state: 'completed', hotkey: 'H', score: 0.75, entries: 13, ended: '2026-12-18T10:00:00Z' },
  ] }] };
  const choices = competitionChoices(primary, tabs);
  assert.equal(choices.length, 2);
  assert.equal(choices[0].name, 'Active');
  assert.equal(choices[1].champion.hotkey, 'H');
  assert.equal(choices[1].entries, 13);
  assert.equal(choices[1].schedule[0].at, '2026-12-18T10:00:00Z');
  assert.equal(primary.length, 1);
});

test('podium ratios represent shares of the competition allocation', () => {
  assert.deepEqual(podiumShares([7, 2, 1]), [.7, .2, .1]);
  assert.deepEqual(podiumShares([.7, .2, .1]).map(n => Math.round(n * 100)), [70, 20, 10]);
  assert.deepEqual(podiumShares([0, 0]), []);
  assert.deepEqual(podiumShares([1, -1]), []);
});

test('a competition deep link waits for its archived catalog entry instead of selecting another contest', () => {
  const active = { id: '14', stage: 'open' };
  const archived = { id: '15', stage: 'completed' };
  assert.equal(selectCompetition([active], '15', true), null);
  assert.equal(selectCompetition([active, archived], '15', false), archived);
  assert.equal(selectCompetition([active], 'missing', false), active);
});

test('enriching a published winner identity does not send a new champion alert', () => {
  const score = .7124;
  const snapshot = champion => ({ checkedAt: '2026-12-22T11:00:00Z', data: { subnets: [
    { netuid: 131, name: 'Unidroid', competitions: [{ id: 'phase-1', champion }], health: [{ ok: true }, { ok: true }, { ok: true }] },
  ] } });
  const current = { overview: snapshot({ hotkey: 'winner', score }) };
  const previous = { overview: snapshot({ score }) };
  const read = previous => detectEvents({ current, previous, history: [], subnets: [], now: '2026-12-22T11:05:00Z' }).filter(row => row.kind === 'champion');
  assert.deepEqual(read(previous), []);
  assert.equal(read({ overview: snapshot(null) }).length, 1);
});

test('Unidroid separates Phase 1 winners from Phase 2 test submissions and current reward targets', async t => {
  let targets = { dataset_reserve: .99, leader_share: .01, leaders: [], reward: null };
  const phases = [
    { id: 'phase-1', name: 'Phase 1', status: 'active', current_period: 'finished', test_mode: false, accepting_submissions: false, podium_split: [7, 2, 1], winner: { score: .71 } },
    { id: 'phase-2', name: 'Phase 2', status: 'active', current_period: 'contest', test_mode: true, accepting_submissions: false, podium_split: [7, 2, 1], winner: null },
  ];
  t.mock.method(globalThis, 'fetch', async address => {
    const url = new URL(address);
    if (url.hostname !== 'api.unidroid.ai') return new Response(null, { status: 503 });
    const path = url.pathname;
    if (path === '/v1/challenges') return Response.json(phases);
    if (path === '/v1/weights/targets') return targets ? Response.json(targets) : new Response(null, { status: 503 });
    if (path === '/v1/platform') return Response.json({ netuid: 131 });
    const phase = phases.find(row => path.startsWith('/v1/challenges/' + row.id));
    if (!phase) return Response.json([]);
    const first = phase.id === 'phase-1';
    const miner = { hotkey: first ? 'winner' : 'test', uid: first ? 4 : 8, name: first ? 'Winner' : 'Test User' };
    if (path.endsWith('/submissions')) return Response.json({ total: first ? 13 : 1, rows: [{ submission_id: first ? 10 : 15, submitted_at: '2026-12-21T22:31:10Z', miner }], counts: { counted: 1 } });
    if (path.endsWith('/leaderboard')) return Response.json({ rows: first ? [{ rank: 1, miner, score: .71, success_rate: .75 }] : [] });
    if (path.endsWith('/validators')) return Response.json({ validators: [{ hotkey: 'validator', uid: 0 }] });
    return Response.json({ ...phase, podium: first ? [{ place: 1, status: 'published', hotkey: miner.hotkey, miner, result: { score: .71 } }] : [] });
  });
  const source = 'const assets = {};\n' + await serverSource();
  const api = (await import('data:text/javascript;base64,' + Buffer.from(source).toString('base64'))).default;
  const overview = await (await api.fetch(new Request('https://competition.test/api/overview'))).json();
  const entries = overview.data.subnets.find(row => row.netuid === 131).competitions;
  assert.deepEqual(entries.map(row => row.entries), [13, 1]);
  assert.equal(entries[0].champion.hotkey, 'winner');
  assert.equal(entries[0].leaders[0].uid, 4);
  assert.equal(entries[1].champion, null);
  assert.equal(entries[1].testMode, true);
  assert.deepEqual(entries.map(row => row.rewards.targetShare), [0, 0]);
  const details = await (await api.fetch(new Request('https://competition.test/api/details?netuid=131'))).json();
  const selected = competitionSections(details.data.tabs, 'phase-2');
  assert.equal(selected.find(row => row.title === 'Submissions').rows[0].hotkey, 'test');
  assert.equal(selected.find(row => row.title === 'Validators').rows.length, 1);
  assert.ok(selected.every(section => section.rows.every(row => row.competitionId === 'phase-2')));
  // A concurrent leader bonus is taken out before the selected podium pool, not charged to each contest twice.
  targets = { dataset_reserve: .7, leader_share: .01, leaders: [{ challenge_id: 'phase-2', hotkey: 'test' }],
    reward: { challenge_id: 'phase-1', podium: [{ published: true, share: .7 }, { published: true, share: .2 }, { published: true, share: .1 }] } };
  const paid = await (await api.fetch(new Request('https://competition.test/api/overview?reward=active'))).json();
  const allocated = paid.data.subnets.find(row => row.netuid === 131).competitions;
  assert.ok(Math.abs(allocated[0].rewards.targetShare - .29) < 1e-12);
  assert.equal(allocated[1].rewards.targetShare, .01);
  targets = null;
  const unavailable = await (await api.fetch(new Request('https://competition.test/api/overview?reward=unavailable'))).json();
  assert.equal(unavailable.data.subnets.find(row => row.netuid === 131).competitions[0].rewards.targetShare, null);
});
