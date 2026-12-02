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
        note: 'The live leaderboard needs a Nepher account. Winners appear once the tournament is decided.' +
          (Array.isArray(row.reward_split_ratios) ? ' Reward split ' + row.reward_split_ratios.join(' / ') + '.' : ''),
      };
    }),
  };
}
