// Competition identities come from adapters, never from a miner's current subnet-wide earnings.
const ENDED = /^(finished|ended|completed?|archived|closed|retired|stale|expired|cancelled)$/i;

export function competitionIsArchived(item) {
  return !item.testMode && (ENDED.test(item.stage || '') || ENDED.test(item.status || ''));
}

export function competitionIsRunning(item) {
  return !item.testMode && !competitionIsArchived(item) &&
    !/^(upcoming|pending|scheduled|planned|announced|draft)$/i.test(item.stage || item.status || '');
}

export function competitionStatus(item) {
  if (item.testMode) return 'Test mode';
  if (ENDED.test(item.stage || '')) return item.stage;
  if (ENDED.test(item.status || '')) return item.status;
  const stage = item.stage || item.status || 'Unknown';
  return item.acceptingSubmissions === false && /contest|open/i.test(stage) ? stage + ' · submissions closed' : stage;
}

export function selectCompetition(choices, id, catalogLoading = false) {
  return choices.find(item => String(item.id) === String(id)) || (id && catalogLoading ? null :
    choices.find(item => !ENDED.test(competitionStatus(item))) || choices[0] || null);
}

export function competitionSections(tabs, id) {
  return Object.values(tabs || {}).flat().filter(section => section.type === 'table' &&
    (section.competitionScoped || section.rows?.some(row => row.competitionId != null)))
    .map(section => ({ ...section, rows: section.rows.filter(row => row.competitionId != null && String(row.competitionId) === String(id)) }));
}

export function competitionChoices(competitions = [], tabs = {}) {
  const rows = new Map(competitions.map(item => [String(item.id), item]));
  // Archived contests remain selectable, without being added to the active overview or alerts.
  for (const section of Object.values(tabs).flat()) {
    if (!['Completed competitions', 'Families'].includes(section.title)) continue;
    for (const row of section.rows || []) {
      const id = row.competitionId;
      if (id == null || rows.has(String(id))) continue;
      const status = row.state === 'Ended (stale)' ? 'ended' : row.state;
      rows.set(String(id), { id: String(id), name: row.competition?.text || row.name, status, stage: status,
        url: row.competition?.href, entries: row.entries ?? null,
        champion: row.hotkey ? { hotkey: row.hotkey, score: row.score } : null, leaders: [],
        schedule: [['Competition starts', row.started], ['Competition ends', row.ended]].filter(([, at]) => at).map(([label, at]) => ({ label, at })),
        rewards: { dailyAlpha: row.dailyAlpha, totalAlpha: row.totalAlpha, status: row.emissions || 'Ended' } });
    }
  }
  return [...rows.values()];
}

export function podiumShares(values) {
  if (!Array.isArray(values) || !values.length || values.some(value => !Number.isFinite(value) || value < 0)) return [];
  const total = values.reduce((sum, value) => sum + value, 0);
  return total > 0 ? values.map(value => value / total) : [];
}
