// Pure layout for the schedule board: countdown text, timeline positions and the grouped alert list.
export const DAY = 86400_000;

// Hours, minutes and seconds while they matter; days and hours before that.
export function countdownText(at, now = Date.now()) {
  const ms = Date.parse(at) - now;
  if (!Number.isFinite(ms)) return '—';
  if (ms <= 0) return 'now';
  const seconds = Math.floor(ms / 1000);
  const two = value => String(value).padStart(2, '0');
  if (ms < 2 * DAY) return two(Math.floor(seconds / 3600)) + ':' + two(Math.floor(seconds / 60) % 60) + ':' + two(seconds % 60);
  return Math.floor(seconds / 86400) + ' d ' + Math.floor(seconds / 3600) % 24 + ' h';
}

export function datedSteps(schedule = []) {
  return schedule.filter(step => Number.isFinite(Date.parse(step.at))).sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
}

// Lays out items ({ schedule, step }) on one time axis: a day back, and far enough ahead to show every next step (3 to 14 days).
export function scheduleLanes(items, now = Date.now()) {
  const start = now - DAY;
  const furthest = Math.max(0, ...items.map(item => Date.parse(item.step.at) - now));
  const end = now + Math.min(14 * DAY, Math.max(3 * DAY, furthest + DAY / 2));
  const place = at => Math.max(0, Math.min(1, (at - start) / (end - start))) * 100;
  const days = [];
  // setHours keeps midnights right across a daylight-saving change.
  for (const day = new Date(start); ;) {
    day.setHours(24, 0, 0, 0);
    if (day.getTime() >= end) break;
    days.push({ at: day.getTime(), left: place(day.getTime()) });
  }
  // A date needs about 14% of the axis on the narrowest board that shows dates, and 12% beside the "Now" label.
  const every = Math.ceil(14 / (DAY / (end - start) * 100));
  days.forEach((day, index) => { day.label = index % every === 0 && Math.abs(day.left - place(now)) >= 12 && day.left < 95; });
  const lanes = items.map(item => {
    const steps = datedSteps(item.schedule);
    const next = Date.parse(item.step.at);
    const before = steps.filter(step => Date.parse(step.at) <= now).at(-1);
    const spans = [];
    if (before) spans.push(['elapsed', Date.parse(before.at), now]);
    spans.push([before ? 'current' : 'waiting', now, next]);
    const after = steps.filter(step => Date.parse(step.at) >= next).map(step => Date.parse(step.at));
    for (let index = 1; index < after.length; index++) spans.push(['later', after[index - 1], after[index]]);
    return { ...item, due: next <= end ? place(next) : null,
      segments: spans.map(([phase, from, to]) => ({ phase, left: place(from), width: place(to) - place(from) })).filter(segment => segment.width > 0) };
  });
  return { now: place(now), days, lanes };
}

const family = kind => kind === 'competition' ? 'stage' : kind;

// One entry per subnet and kind of change, newest first, so a busy subnet cannot push the others off the list.
// An outage usually hits every subnet at once, so source failures share a single entry.
export function groupAlerts(events, now = Date.now(), window = DAY) {
  const groups = new Map();
  const recent = events.filter(event => event.severity === 'alert' && Date.parse(event.at) >= now - window)
    .sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
  for (const event of recent) {
    const key = event.kind === 'source' ? 'source' : event.netuid + ':' + family(event.kind);
    if (groups.has(key)) groups.get(key).more += 1;
    else groups.set(key, { event, kind: family(event.kind), more: 0 });
  }
  return [...groups.values()];
}

// Every typed word must appear. An exact number or name comes first, then matches at the start of words, then the original order.
export function matchItems(items, query, limit = 14) {
  const words = query.toLowerCase().trim().split(/\s+/).filter(Boolean);
  if (!words.length) return items.filter(item => item.common).slice(0, limit);
  return items.map((item, index) => {
    const text = (item.label + ' ' + (item.detail || '') + ' ' + (item.keywords || '')).toLowerCase();
    if (!words.every(word => text.includes(word))) return null;
    // "80" should reach SN80 as directly as "sn80" does.
    const starts = text.split(/[^\p{L}\p{N}]+/u).flatMap(start => /^sn\d+$/.test(start) ? [start, start.slice(2)] : [start]);
    const exact = (item.exact || []).includes(words.join(' '));
    return { item, index, rank: exact ? 0 : words.every(word => starts.some(start => start.startsWith(word))) ? 1 : 2 };
  }).filter(Boolean).sort((a, b) => a.rank - b.rank || a.index - b.index).slice(0, limit).map(match => match.item);
}
