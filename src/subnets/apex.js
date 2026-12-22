// SN1 Apex: the dashboard API is authoritative for active rounds; the docs also list ended contests as active.
const APEX_SITE = 'https://apex.macrocosmos.ai/';
const APEX_API = APEX_SITE + 'api/mainnet/dashboard/competitions';

// Apex returns UTC timestamps without an offset. Make that explicit before a browser interprets them locally.
function apexTime(value) {
  if (typeof value !== 'string' || !value) return null;
  const utc = /(?:Z|[+-]\d{2}:\d{2})$/i.test(value) ? value : value + 'Z';
  return Number.isFinite(Date.parse(utc)) ? utc : null;
}

async function apexPages(path, key) {
  const rows = [];
  let start = 0;
  for (let page = 0; page < 100; page++) {
    const url = new URL(APEX_API + path);
    url.searchParams.set('start_idx', start);
    url.searchParams.set('count', 1000);
    const { data } = await upstream(url.href, 'Apex');
    if (!Array.isArray(data?.[key]) || typeof data?.pagination?.has_more !== 'boolean') {
      throw new Error('Apex returned an incomplete ' + key + ' list.');
    }
    rows.push(...data[key]);
    if (!data.pagination.has_more) return rows;
    if (!data[key].length) throw new Error('Apex pagination stopped before the list was complete.');
    start += data[key].length;
  }
  throw new Error('Apex pagination exceeded the supported number of pages.');
}

async function apexRegistry() {
  const [competitions, upcoming] = await Promise.all([
    apexPages('', 'competitions'),
    upstream(APEX_API + '/coming-soon', 'Apex').then(({ data }) => {
      if (!Array.isArray(data?.competitions)) throw new Error('Apex returned an incomplete upcoming competition list.');
      return data.competitions.map(row => ({ ...row, state: row.state || 'pending' }));
    }),
  ]);
  const rows = [...new Map([...upcoming, ...competitions].map(row => [row.id, row])).values()];
  for (const row of rows) {
    if (!Number.isInteger(row.id) || !row.name || !row.state ||
        (row.state === 'active' && (!Number.isInteger(row.curr_round?.round_number) || !row.curr_round?.state ||
          !['curr_top_score_id', 'top_scorer_hotkey', 'top_score_value'].every(key => Object.hasOwn(row, key))))) {
      throw new Error('Apex returned an incomplete competition or current round.');
    }
  }
  return rows;
}

function apexEnded(row) {
  return ended(row.state) || row.state === 'stale';
}

async function readApex() {
  const registry = await apexRegistry();
  const competitions = await Promise.all(registry.filter(row => !apexEnded(row)).map(async row => {
    const round = row.curr_round;
    // A failed leaderboard is a failed source, so a transient error cannot erase the last good standings.
    const miners = round ? await apexPages('/' + row.id + '/miners?round_number=' + round.round_number, 'miners') : [];
    if (row.state === 'active' && row.curr_top_score_id != null && !row.top_scorer_hotkey) {
      throw new Error('Apex omitted the current champion for ' + row.name + '.');
    }
    const leaders = miners.filter(item => item.round_number === round?.round_number && finite(item.score) != null)
      .sort((a, b) => row.score_direction === 'lower_is_better' ? a.score - b.score : b.score - a.score).slice(0, 5);
    return {
      id: String(row.id), name: row.name, kind: 'Optimization · ' + (row.pkg || row.ctype || 'competition'),
      status: row.state, stage: round ? 'Round ' + round.round_number + ' · ' + round.state : row.state,
      url: APEX_SITE + 'competitions/' + row.id,
      schedule: schedule(round ? [['Round starts', apexTime(round.start_at)], ['Round ends', apexTime(round.end_at)]] :
        [['Competition starts', apexTime(row.start_at)]]),
      champion: row.top_scorer_hotkey ? { hotkey: row.top_scorer_hotkey, score: finite(row.top_score_value) } : null,
      leaders: leaders.map((item, index) => ({
        rank: index + 1, hotkey: item.hotkey, score: finite(item.score), submittedAt: apexTime(item.submitted_at),
        detail: item.state || null,
      })),
      entries: finite(row.total_submissions),
      rewards: { configuredShare: finite(row.incentive_weight), dailyAlpha: finite(row.daily_alpha_earned),
        totalAlpha: finite(row.total_alpha_earned), note: 'Apex reports estimated alpha earnings per competition. Configured shares are before competition burns.' },
      rules: rulesOf({ package: row.pkg, spec_version: round?.spec_version, score_scale: row.score_scale,
        score_direction: row.score_direction, incentive_weight: row.incentive_weight, submission_fee_usd: row.submission_fee_usd }),
      note: [String(row.description || '').split(/(?<=[.!?])\s+/)[0],
        round?.spec_version ? 'Specification ' + round.spec_version + '.' : '',
        finite(row.score_to_beat) == null ? '' : 'Score to beat: ' + row.score_to_beat + '.',
        'Scores compare entries within a round; changing test draws and specification versions can change the incumbent’s score without a new champion.',
      ].filter(Boolean).join(' '),
    };
  }));
  return { competitions, note: 'Active and upcoming contests from Apex’s live API. Robot tasks run in simulation. Ended contests are under Completed competitions; submission times use your local time zone.' };
}

function apexSubmissionLink(competition, row) {
  return { href: APEX_SITE + 'competitions/' + competition.id + '/submissions/' + encodeURIComponent(row.hotkey) + '/' +
    row.round_number + '/' + row.version, text: competition.name };
}

async function readApexDetails() {
  const registry = await apexRegistry();
  const active = registry.filter(row => !apexEnded(row) && row.curr_round);
  const data = await Promise.all(active.map(async competition => {
    const [submissions, scores] = await Promise.all([
      apexPages('/' + competition.id + '/submissions', 'miners'),
      apexPages('/' + competition.id + '/top-scores', 'top_scores'),
    ]);
    return {
      submissions: [...new Map(submissions.map(row => [row.id, row])).values()].map(row => ({
        competitionId: String(competition.id), id: row.id, competition: apexSubmissionLink(competition, row), submitted: apexTime(row.submitted_at),
        hotkey: row.hotkey, round: row.round_number, version: row.version, state: row.state,
        score: finite(row.score), current: row.round_number === competition.curr_round.round_number ? 'Current round' : 'Past round',
      })),
      leaders: scores.map(row => ({
        competitionId: String(competition.id), competition: apexSubmissionLink(competition, row), submitted: apexTime(row.date), hotkey: row.hotkey,
        round: row.round_number, version: row.version, score: finite(row.score), revealed: row.revealed ? 'Public' : 'Not revealed',
      })),
    };
  }));
  const recent = (a, b) => (Date.parse(b.submitted) || 0) - (Date.parse(a.submitted) || 0);
  return {
    submissions: [{ type: 'table', title: 'Submissions', search: true,
      note: 'All published submissions to currently running contests, across every round, newest first. Times are local. Scores from different rounds or specification versions are not directly comparable. Automatic incumbent entries are included as published by Apex.',
      columns: [['id', 'ID', 'number'], ['submitted', 'Submission time', 'timestamp'], ...IDENTITY,
        ['competition', 'Competition', 'link'], ['round', 'Round', 'number'], ['current', 'Round status', 'badge'],
        ['version', 'Entry version', 'number'], ['state', 'State', 'badge'], ['score', 'Score', 'score']],
      rows: data.flatMap(row => row.submissions).sort(recent) }],
    leaders: [{ type: 'table', title: 'Leader history', search: true,
      note: 'Leading submissions and automatic incumbent re-evaluations, newest first. A re-evaluation is not necessarily a change of champion. Times are the source’s submission timestamps in your local time zone.',
      columns: [['competition', 'Competition', 'link'], ['submitted', 'Submission time', 'timestamp'], ...IDENTITY,
        ['round', 'Round', 'number'], ['version', 'Entry version', 'number'], ['score', 'Score', 'score'], ['revealed', 'Model', 'badge']],
      rows: data.flatMap(row => row.leaders).sort(recent) }],
    archive: [{ type: 'table', title: 'Completed competitions', search: true,
      note: 'Ended and stale competitions from the live API, including URnetwork Latency, Humanoid Olympics and Text Clustering. These are excluded from active rounds and deadline alerts.',
      columns: [['competition', 'Competition', 'link'], ['state', 'State', 'badge'], ['started', 'Started', 'timestamp'],
        ['ended', 'Ended', 'timestamp'], ['entries', 'Submissions', 'number'], ['score', 'Final score', 'score']],
      rows: registry.filter(apexEnded).map(row => ({
        competitionId: String(row.id),
        hotkey: row.top_scorer_hotkey, dailyAlpha: finite(row.daily_alpha_earned), totalAlpha: finite(row.total_alpha_earned),
        competition: { href: APEX_SITE + 'competitions/' + row.id, text: row.name }, state: row.state === 'stale' ? 'Ended (stale)' : row.state,
        started: apexTime(row.start_at), ended: apexTime(row.end_at), entries: finite(row.total_submissions), score: finite(row.top_score_value),
      })).sort((a, b) => (Date.parse(b.ended) || 0) - (Date.parse(a.ended) || 0)) }],
  };
}
