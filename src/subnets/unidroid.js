// SN131 Unidroid: rewarded challenges with a public leaderboard.
const UNIDROID = 'https://api.unidroid.ai/v1';

function unidroidRewards(row, targets) {
  const known = targets && Array.isArray(targets.leaders) && Number.isFinite(targets.dataset_reserve) &&
    targets.dataset_reserve >= 0 && targets.dataset_reserve <= 1 && Number.isFinite(targets.leader_share) &&
    targets.leader_share >= 0 && targets.leader_share <= 1 && Object.hasOwn(targets, 'reward') &&
    (targets.reward === null || Array.isArray(targets.reward?.podium));
  let targetShare = null;
  if (known) {
    const available = Math.max(0, 1 - targets.dataset_reserve);
    const each = targets.leaders.length ? Math.min(targets.leader_share, available / targets.leaders.length) : 0;
    const leaders = targets.leaders.filter(item => item.challenge_id === row.id).length * each;
    const podium = targets.reward?.challenge_id === row.id ? (targets.reward.podium || [])
      .filter(item => item.published === true).reduce((sum, item) => sum + (finite(item.share) || 0), 0) : 0;
    targetShare = leaders + Math.max(0, available - each * targets.leaders.length) * podium;
  }
  return { targetShare, podiumSplit: row.podium_split, leaderShare: finite(targets?.leader_share),
    status: row.test_mode ? 'Test mode' : targetShare === 0 ? 'No active reward allocation' : targetShare > 0 ? 'Reward allocation active' : 'Allocation unavailable',
    note: 'Target share is this challenge’s allocation of miner emissions from the platform, before registration checks and chain settlement. Podium percentages divide the challenge allocation. Future reward amounts depend on the platform’s dataset reserve.' };
}

async function readUnidroid() {
  const [challenges, platform, targets] = await Promise.all([
    upstream(UNIDROID + '/challenges', 'Unidroid'),
    upstream(UNIDROID + '/platform', 'Unidroid').catch(() => null),
    upstream(UNIDROID + '/weights/targets', 'Unidroid').catch(() => null),
  ]);
  const list = Array.isArray(challenges.data) ? challenges.data : challenges.data.challenges || [];
  const competitions = await Promise.all(list.map(async row => {
    const base = UNIDROID + '/challenges/' + encodeURIComponent(row.id);
    const [board, detail, submissions] = await Promise.all([
      upstream(base + '/leaderboard', 'Unidroid'), upstream(base, 'Unidroid'), upstream(base + '/submissions', 'Unidroid'),
    ]);
    if (!Array.isArray(board.data?.rows) || !detail.data?.id || !Array.isArray(submissions.data?.rows)) throw new Error('Unidroid returned incomplete challenge results.');
    const rows = board.data.rows;
    const first = detail.data.podium?.find(item => item.place === 1 && item.status === 'published');
    const winner = first ? { hotkey: first.hotkey || first.miner?.hotkey, uid: first.miner?.uid, score: finite(first.result?.score) } :
      row.winner && rows[0] ? { hotkey: rows[0].hotkey || rows[0].miner?.hotkey, uid: rows[0].miner?.uid, score: finite(rows[0].score) } : null;
    const fee = Number.isFinite(row.fee_rao) ? row.fee_rao / 1e9 : null;
    return {
      id: row.id, name: row.name, kind: 'Challenge · ' + (row.brain?.name || row.brain?.family || 'model'),
      status: row.status, stage: row.current_period, url: 'https://unidroid.ai/challenges',
      testMode: row.test_mode === true, acceptingSubmissions: row.accepting_submissions,
      schedule: schedule([['Contest starts', row.contest_start], ['Evaluation starts', row.eval_start],
        ['Review starts', row.review_start], ['Reward starts', row.reward_start], ['Reward ends', row.reward_end]]),
      champion: winner,
      leaders: rows.slice(0, 5).map((item, index) => ({
        rank: item.rank ?? index + 1, uid: item.miner?.uid ?? item.uid ?? null, hotkey: item.hotkey || item.miner?.hotkey || null, score: finite(item.score),
        submittedAt: item.submitted_at, detail: [item.miner?.name, Number.isFinite(item.success_rate) ? (item.success_rate * 100).toFixed(1) + '% success' : item.status].filter(Boolean).join(' · '),
      })),
      entries: finite(submissions.data.total), entryCounts: submissions.data.counts,
      rewards: unidroidRewards(row, targets?.data),
      rules: rulesOf({ brain: row.brain, simulation: row.simulation, robots: row.robots, podium_split: row.podium_split, fee_rao: row.fee_rao, test_mode: row.test_mode }),
      note: [row.simulation ? 'Simulator ' + row.simulation + '.' : '', fee == null ? '' : 'Entry fee ' + fee + ' TAO.',
        row.test_mode ? 'Pre-launch test mode; dates are provisional.' : '',
        row.accepting_submissions ? 'Accepting submissions.' : 'Not accepting submissions.'].filter(Boolean).join(' ') || null,
    };
  }));
  const reported = platform?.data.netuid;
  return { competitions, note: Number.isInteger(reported) && reported !== 131 ? 'The Unidroid API reports netuid ' + reported + ' while the chain lists Unidroid on 131.' : null };
}

async function readUnidroidDetails() {
  const [challenges, brains, benchmarks, datasets] = await Promise.all([
    upstream(UNIDROID + '/challenges', 'Unidroid').then(result => Array.isArray(result.data) ? result.data : result.data.challenges || []),
    upstream(UNIDROID + '/brains', 'Unidroid').then(result => result.data),
    upstream(UNIDROID + '/benchmarks', 'Unidroid').then(result => result.data),
    upstream(UNIDROID + '/datasets?limit=100', 'Unidroid').then(result => result.data.items || []),
  ]);
  const submissions = [], validators = [], facts = [];
  for (const challenge of challenges) {
    const base = UNIDROID + '/challenges/' + encodeURIComponent(challenge.id);
    const [subs, vals, detail] = await Promise.all([
      upstream(base + '/submissions', 'Unidroid').then(result => result.data),
      upstream(base + '/validators', 'Unidroid').then(result => result.data),
      upstream(base, 'Unidroid').then(result => result.data),
    ]);
    if (!Array.isArray(subs?.rows) || !Array.isArray(vals?.validators) || !detail?.id) throw new Error('Unidroid returned incomplete challenge detail records.');
    for (const row of subs?.rows || []) {
      submissions.push({
        competitionId: String(challenge.id), challenge: challenge.name, id: row.submission_id, submitted: row.submitted_at, uid: row.miner?.uid ?? null, hotkey: row.miner?.hotkey || null,
        name: row.miner?.name || '', state: row.state, phase: row.phase, rank: row.rank ?? null, score: finite(row.score),
        model: row.hf_repo ? { href: 'https://huggingface.co/' + row.hf_repo, text: row.hf_repo } : null, commit: (row.commit_sha || '').slice(0, 10), detail: row.detail || '',
      });
    }
    for (const row of vals?.validators || []) {
      const results = phase => row[phase] ? row[phase].scored + ' scored, ' + row[phase].failed + ' failed' : '';
      validators.push({
        competitionId: String(challenge.id), challenge: challenge.name, uid: row.uid ?? null, hotkey: row.hotkey, name: row.name || '', stake: finite(row.stake_share),
        counts: row.counts_for_score ? 'Counts' : 'Does not count', public: results('public'), private: results('private'), last: row.last_result_at,
      });
    }
    if (detail) {
      facts.push([challenge.name, detail.brain?.name || '—', [detail.simulation, (detail.robots || []).join(', '), detail.brain?.action_space].filter(Boolean).join(' · ')]);
      if (subs?.counts) facts.push(['Submissions', String(subs.total ?? 0), Object.entries(subs.counts).map(([key, value]) => value + ' ' + key).join(' · ')]);
    }
  }
  return {
    submissions: [{ type: 'table', title: 'Submissions', note: 'Every submission to Unidroid’s challenges, with its state and, once scored, its rank. Submission times use your local time zone.', search: true,
      columns: [['id', 'ID', 'number'], ['submitted', 'Submission time', 'timestamp'], ['name', 'Miner name', 'text'], ...IDENTITY,
        ['challenge', 'Challenge', 'text'], ['state', 'State', 'badge'], ['phase', 'Phase', 'badge'],
        ['rank', 'Rank', 'number'], ['score', 'Score', 'score'], ['model', 'Model', 'link'], ['commit', 'Commit', 'mono'], ['detail', 'Detail', 'text']],
      rows: submissions }],
    validators: [{ type: 'table', title: 'Validators', note: 'Validators scoring each challenge, with their stake share and results so far.',
      columns: [['challenge', 'Challenge', 'text'], ['name', 'Name', 'text'], ['stake', 'Stake share', 'pct'], ['counts', 'Counts for score', 'badge'],
        ['public', 'Public phase', 'text'], ['private', 'Private phase', 'text'], ['last', 'Last result', 'date']],
      rows: validators }],
    resources: [
      ...(facts.length ? [{ type: 'facts', title: 'Challenges', items: facts }] : []),
      { type: 'table', title: 'Brains', note: 'The model runtimes miners can post-train.', columns: [['name', 'Brain', 'text'], ['type', 'Type', 'badge'], ['family', 'Family', 'mono'],
        ['action', 'Action space', 'text'], ['mode', 'Submission', 'text'], ['status', 'Status', 'badge']],
        rows: (Array.isArray(brains) ? brains : []).map(row => ({ name: row.name, type: row.model_type_name || row.model_type, family: row.family, action: row.action_space,
          mode: row.submission_mode, status: row.status || (row.locked ? 'locked' : '') })) },
      { type: 'table', title: 'Benchmarks', columns: [['name', 'Benchmark', 'text'], ['category', 'Category', 'badge'], ['state', 'State', 'badge'], ['description', 'Description', 'text']],
        rows: (Array.isArray(benchmarks) ? benchmarks : []).map(row => ({ name: row.name, category: row.category, state: row.state, description: row.description })) },
      { type: 'table', title: 'Datasets', columns: [['name', 'Dataset', 'text'], ['description', 'Description', 'text']], search: true,
        rows: datasets.map(row => ({ name: row.name, description: String(row.description || '').replace(/^#.*\n+/, '').replace(/\*\*/g, '').split('\n')[0].slice(0, 220) })) },
    ],
  };
}
