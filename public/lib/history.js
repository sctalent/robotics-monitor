const DAY = 86_400_000;
const OPENING = /^(contest starts|competition starts|submissions open|submit window opens|round(?: \d+)? starts)$/i;

export function openingAt(competition) {
  const steps = competition?.schedule || [];
  // An upcoming round's start can appear on the current round's schedule.
  const round = /^round (\d+)$/i.exec(competition?.stage || '');
  const starts = steps.filter(step => round ? step.label.toLowerCase() === 'round ' + round[1] + ' starts' : OPENING.test(step.label))
    .map(step => Date.parse(step.at)).filter(Number.isFinite);
  return starts.length ? Math.min(...starts) : null;
}

export function historyWindow(competition, range, now) {
  const opening = openingAt(competition);
  if (range === 'auto' && opening != null && opening < now) return { start: opening, end: now, round: true };
  return { start: now - (range === '30' ? 30 : 7) * DAY, end: now, round: false };
}

export function inWindow(at, { start, end }) {
  return at >= start && at <= end;
}

export function historySeries(rows, metric, window) {
  return (rows || []).filter(row => inWindow(row.at, window) && Number.isFinite(row[metric]))
    .map(row => ({ at: row.at, value: row[metric] })).sort((a, b) => a.at - b.at);
}

export function seriesSegments(points) {
  const segments = [];
  for (const point of points) {
    const last = segments.at(-1);
    if (!last || point.at - last.at(-1).at > DAY * 1.5) segments.push([point]);
    else last.push(point);
  }
  return segments;
}
