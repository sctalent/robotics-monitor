import test from 'node:test';
import assert from 'node:assert/strict';
import { countdownText, DAY, groupAlerts, matchItems, scheduleLanes } from '../public/lib/timeline.js';
import { outageText } from '../scripts/events.mjs';

const now = Date.parse('2026-12-24T09:00:00Z');
const at = ms => new Date(now + ms).toISOString();

test('countdown shows seconds within two days, then days and hours', () => {
  assert.equal(countdownText(at(6 * 3600_000 + 5 * 60_000 + 7000), now), '06:05:07');
  assert.equal(countdownText(at(47 * 3600_000), now), '47:00:00');
  assert.equal(countdownText(at(2 * DAY + 5 * 3600_000), now), '2 d 5 h');
  assert.equal(countdownText(at(-1), now), 'now');
  assert.equal(countdownText('soon', now), '—');
});

test('timeline splits a round at now and keeps every bar inside the axis', () => {
  const round = { schedule: [{ label: 'Ends', at: at(DAY) }, { label: 'Starts', at: at(-5 * DAY) }, { label: 'Review ends', at: at(40 * DAY) }] };
  const { lanes, days, now: line } = scheduleLanes([{ ...round, step: round.schedule[0] }], now);
  assert.deepEqual(lanes[0].segments.map(segment => segment.phase), ['elapsed', 'current', 'later']);
  assert.equal(lanes[0].segments[0].left, 0);
  assert.ok(Math.abs(lanes[0].segments[0].width - line) < 1e-9);
  for (const { left, width } of lanes[0].segments) assert.ok(left >= 0 && left + width <= 100 + 1e-9);
  assert.equal(days.length, 4);
  assert.equal(lanes[0].due, 50);
});

test('a step past the axis has no marker, and one with no start is not drawn as started', () => {
  const step = { label: 'Starts', at: at(30 * DAY) };
  const { lanes } = scheduleLanes([{ schedule: [step], step }], now);
  assert.equal(lanes[0].due, null);
  assert.deepEqual(lanes[0].segments.map(segment => segment.phase), ['waiting']);
});

test('alerts group by subnet and kind, newest first, without notices or old events', () => {
  const event = (netuid, kind, hours, severity = 'alert') => ({ netuid, kind, severity, at: at(-hours * 3600_000), id: netuid + kind + hours });
  const groups = groupAlerts([event(116, 'champion', 3), event(116, 'champion', 1), event(1, 'stage', 2), event(1, 'competition', 4),
    event(80, 'discord', 1, 'notice'), event(58, 'code', 30), event(1, 'source', 5), event(42, 'source', 6)], now);
  assert.deepEqual(groups.map(group => [group.event.id, group.more]), [['116champion1', 1], ['1stage2', 1], ['1source5', 1]]);
});

test('search needs every word and puts an exact subnet number first', () => {
  const items = [{ label: 'Apex', detail: 'SN1', exact: ['1'], common: true }, { label: 'THOR', detail: 'SN112', exact: ['112'] },
    { label: 'OpenRoboto · Miners', detail: 'SN80' }, { label: 'OpenRoboto', detail: 'SN80', exact: ['80'] }];
  assert.deepEqual(matchItems(items, '80').map(item => item.label), ['OpenRoboto', 'OpenRoboto · Miners']);
  assert.deepEqual(matchItems(items, 'miners 80').map(item => item.label), ['OpenRoboto · Miners']);
  assert.deepEqual(matchItems([{ label: 'OpenRoboto · Emissions', detail: 'SN80' }, items[2]], '80 mi').map(item => item.label), ['OpenRoboto · Miners', 'OpenRoboto · Emissions']);
  assert.deepEqual(matchItems(items, '').map(item => item.label), ['Apex']);
  assert.deepEqual(matchItems(items, 'zzz'), []);
});

test('axis dates keep their distance from each other and from now, at any hour and range', () => {
  for (let hour = 0; hour < 24; hour++) for (const ahead of [1, 5, 6, 7, 9, 14]) {
    const time = now + hour * 3600_000;
    const step = { label: 'Ends', at: new Date(time + ahead * DAY).toISOString() };
    const board = scheduleLanes([{ schedule: [step], step }], time);
    const shown = board.days.filter(day => day.label).map(day => day.left);
    assert.ok(shown.length >= 1, ahead + ' days ahead at hour ' + hour);
    for (const [index, left] of shown.entries()) {
      assert.ok(Math.abs(left - board.now) >= 12);
      if (index) assert.ok(left - shown[index - 1] >= 13.9);
    }
  }
});

test('outages read in the unit that fits', () => {
  assert.deepEqual([30, 119, 120, 2879, 8745].map(minutes => outageText(minutes * 60_000)), ['30 min', '119 min', '2 h', '48 h', '6 days']);
});
