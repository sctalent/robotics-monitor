// SN131 Unidroid: rewarded challenges with a public leaderboard.
const UNIDROID = 'https://api.unidroid.ai/v1';

async function readUnidroid() {
  const [challenges, platform, targets] = await Promise.all([
    upstream(UNIDROID + '/challenges', 'Unidroid'),
    upstream(UNIDROID + '/platform', 'Unidroid').catch(() => null),
    upstream(UNIDROID + '/weights/targets', 'Unidroid').catch(() => null),
  ]);
  const list = Array.isArray(challenges.data) ? challenges.data : challenges.data.challenges || [];
  const competitions = await Promise.all(list.map(async row => {
    const board = await upstream(UNIDROID + '/challenges/' + encodeURIComponent(row.id) + '/leaderboard', 'Unidroid').catch(() => null);
    const rows = board?.data.rows || [];
    const fee = Number.isFinite(row.fee_rao) ? row.fee_rao / 1e9 : null;
    return {
      id: row.id, name: row.name, kind: 'Challenge · ' + (row.brain?.name || row.brain?.family || 'model'),
      status: row.status, stage: row.current_period, url: 'https://unidroid.ai/challenges',
      schedule: schedule([['Contest starts', row.contest_start], ['Evaluation starts', row.eval_start],
        ['Review starts', row.review_start], ['Reward starts', row.reward_start], ['Reward ends', row.reward_end]]),
      champion: row.winner && typeof row.winner === 'object' ? {
        uid: row.winner.uid ?? null, hotkey: row.winner.hotkey || null, score: finite(row.winner.score),
      } : null,
      leaders: rows.slice(0, 5).map((item, index) => ({
        rank: item.rank ?? index + 1, uid: item.uid ?? null, hotkey: item.hotkey || null, score: finite(item.score),
        detail: item.status || null,
      })),
      entries: null,
      note: [row.simulation ? 'Simulator ' + row.simulation + '.' : '', fee == null ? '' : 'Entry fee ' + fee + ' TAO.',
        Array.isArray(row.podium_split) ? 'Podium split ' + row.podium_split.join(' / ') + '.' : '',
        row.accepting_submissions ? 'Accepting submissions.' : 'Not accepting submissions.'].filter(Boolean).join(' ') || null,
    };
  }));
  const reported = platform?.data.netuid;
  return {
    competitions,
    note: [
      Number.isInteger(reported) && reported !== 131 ? 'The Unidroid API reports netuid ' + reported + ' while the chain lists Unidroid on 131.' : '',
      targets?.data?.leaders?.length ? targets.data.leaders.length + ' weight leaders published.' : '',
    ].filter(Boolean).join(' ') || null,
  };
}
