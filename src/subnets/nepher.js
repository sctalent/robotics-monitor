// SN49 Nepher Robotics: tournaments. The leaderboard needs an account, so standings appear once a winner is decided.
const NEPHER = 'https://api.nepher.ai/tournament/api/v1';

function unixDate(seconds) {
  return Number.isFinite(seconds) && seconds > 0 ? new Date(seconds * 1000).toISOString() : null;
}

function schedule(items) {
  return items.filter(([, at]) => at && Number.isFinite(Date.parse(at))).map(([label, at]) => ({ label, at }));
}

function humanize(text) {
  return String(text || '').replace(/^task-/, '').replaceAll(/[-_]+/g, ' ').replace(/^\w/, char => char.toUpperCase());
}

async function readNepher() {
  const { data } = await upstream(NEPHER + '/tournaments/active/list', 'Nepher');
  const list = Array.isArray(data) ? data : data.tournaments || [];
  const unique = [...new Map(list.map(row => [row.id, row])).values()];
  const names = unique.map(row => humanize(row.task_name) + ' · v' + (row.task_version ?? 1));
  return {
    competitions: unique.map((row, index) => {
      const winners = Array.isArray(row.winners) ? row.winners : [];
      // Nepher reruns a task under the same name, so repeated names get the contest start date.
      const repeated = names.filter(name => name === names[index]).length > 1;
      const started = unixDate(row.contest_start_time);
      return {
        id: row.id, name: names[index] + (repeated && started ? ' · ' + started.slice(0, 10) : ''), kind: 'Tournament',
        status: row.status, stage: row.stage, url: row.task_gh || 'https://www.nepher.ai/tournament',
        schedule: schedule([
          ['Contest starts', unixDate(row.contest_start_time)], ['Submit window opens', unixDate(row.submit_window_start_time)],
          ['Public eval ends', unixDate(row.public_eval_end_time)], ['Contest ends', unixDate(row.contest_end_time)],
          ['Evaluation ends', unixDate(row.evaluation_end_time)], ['Reward starts', unixDate(row.reward_start_time)],
          ['Reward ends', unixDate(row.reward_end_time)],
        ]),
        champion: row.winner_hotkey ? { hotkey: row.winner_hotkey, score: finite(row.winner_score) } : null,
        leaders: winners.slice(0, 5).map(item => ({
          rank: item.place, hotkey: item.hotkey, score: finite(item.score),
          detail: Number.isFinite(item.reward_share) ? Math.round(item.reward_share * 100) + '% of reward' : null,
        })),
        entries: null,
        rewards: { podiumSplit: row.reward_split_ratios || null,
          note: 'The podium split divides this tournament’s reward allocation. Per-tournament alpha emission is not published.' },
        rules: rulesOf({ task_name: row.task_name, task_version: row.task_version, task_gh: row.task_gh, eval_gh: row.eval_gh,
          tournament_type: row.tournament_type, reward_split_ratios: row.reward_split_ratios }),
        note: 'The live leaderboard needs a Nepher account. Winners appear once the tournament is decided.' +
          (Array.isArray(row.reward_split_ratios) ? ' Reward split ' + row.reward_split_ratios.join(' / ') + '.' : ''),
      };
    }),
  };
}

async function readNepherDetails() {
  const [list, highlights, cost] = await Promise.all([
    upstream(NEPHER + '/tournaments/active/list', 'Nepher').then(result => result.data),
    upstream(NEPHER + '/highlights?page_size=100', 'Nepher').then(result => result.data, () => null),
    upstream(NEPHER + '/submission-cost', 'Nepher').then(result => result.data, () => null),
  ]);
  const tournaments = [...new Map((Array.isArray(list) ? list : list.tournaments || []).map(row => [row.id, row])).values()]
    .sort((a, b) => (b.contest_start_time || 0) - (a.contest_start_time || 0));
  const name = row => humanize(row.task_name) + ' · v' + (row.task_version ?? 1) + ' · ' + (unixDate(row.contest_start_time) || '').slice(0, 10);
  const winners = tournaments.flatMap(row => (row.winners || []).map(item => ({
    competitionId: String(row.id), tournament: name(row), place: item.place, hotkey: item.hotkey, score: finite(item.score), share: finite(item.reward_share), price: finite(item.price_tao),
  })));
  const items = highlights?.items || [];
  return {
    tournaments: [
      ...(cost ? [{ type: 'facts', title: 'Submission cost', note: 'The fee to submit an agent rises over the window, in TAO.',
        items: [['Fee range', cost.tao_enabled ? cost.min_tao + '–' + cost.max_tao + ' τ' : 'Off', 'over ' + cost.duration_hours + ' h'],
          ...(cost.alpha_enabled ? [['Token fee minimum', cost.min_alpha, '', 'alpha'], ['Token fee maximum', cost.max_alpha, '', 'alpha']] : [['Token fee', 'Off', '']])] }] : []),
      { type: 'table', title: 'Tournaments', note: 'Every tournament Nepher lists, newest first. The winner is the first place once approved.',
        columns: [['name', 'Tournament', 'text'], ['type', 'Type', 'badge'], ['stage', 'Stage', 'badge'], ['contestEnd', 'Contest ends', 'date'],
          ['evaluationEnd', 'Evaluation ends', 'date'], ['rewardEnd', 'Reward ends', 'date'], ['score', 'Winning score', 'score'],
          ['split', 'Reward split', 'text'], ['task', 'Task', 'link'], ['eval', 'Evaluator', 'link']],
        rows: tournaments.map(row => ({
          competitionId: String(row.id), name: name(row), type: row.tournament_type, stage: row.stage, contestEnd: unixDate(row.contest_end_time),
          evaluationEnd: unixDate(row.evaluation_end_time), rewardEnd: unixDate(row.reward_end_time),
          hotkey: row.winner_hotkey || null, score: finite(row.winner_score),
          split: Array.isArray(row.reward_split_ratios) ? row.reward_split_ratios.join(' / ') : '',
          task: row.task_gh ? { href: row.task_gh, text: row.task_gh.split('/').pop() } : null,
          eval: row.eval_gh ? { href: row.eval_gh, text: row.eval_gh.split('/').pop() } : null,
        })) },
    ],
    winners: [{ type: 'table', title: 'Winners', note: 'Every podium place across tournaments, with its reward share and the price the winner set for its agent.', search: true,
      columns: [['tournament', 'Tournament', 'text'], ['place', 'Place', 'number'], ['score', 'Score', 'score'], ['share', 'Reward share', 'pct'], ['price', 'Agent price', 'tao']],
      rows: winners }],
    highlights: [{ type: 'table', title: 'Highlights', note: 'Agents Nepher features from each tournament phase, with their rank and score.', search: true,
      columns: [['title', 'Highlight', 'text'], ['tournament', 'Tournament', 'text'], ['phase', 'Phase', 'badge'], ['rank', 'Rank', 'number'],
        ['score', 'Score', 'score'], ['winner', 'Winner', 'badge']],
      rows: items.map(item => ({
        competitionId: item.tournament_id == null ? null : String(item.tournament_id), title: item.title, tournament: item.tournament_name, phase: item.phase, rank: item.rank, hotkey: item.miner_hotkey || null,
        score: finite(item.score), winner: item.is_winner ? 'Winner' : '',
      })) }],
  };
}
