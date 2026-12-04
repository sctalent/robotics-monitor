// SN80 OpenRoboto: seasons per track. Its public API also supports the subnet's extra pages:
// all seasons with leaderboards, full submission history, payouts and backend weights.
const OPENROBOTO = 'https://api.openroboto.ai';

function openRoboto(path, headers) {
  return upstream(OPENROBOTO + path, 'OpenRoboto', headers);
}

async function readOpenRobotoTracks() {
  const [competitions, ego] = await Promise.all([
    openRoboto('/api/v1/competitions?include_archived=true&include_task=true'),
    openRoboto('/api/v1/competitions/5').catch(() => null),
  ]);
  const rows = competitions.data.data;
  const list = ego?.data.data && !rows.some(row => row.id === ego.data.data.id) ? [...rows, ego.data.data] : rows;
  return {
    data: list.map(({ id, track, seq, label, adapter, status, base_model_family, submit_opens_at, submit_closes_at, champion, submission_count,
      base_repo, base_revision, benchmark, manifest_sha256, params }) => ({
      id, track, seq, label, adapter, status, base_model_family, submit_opens_at, submit_closes_at, champion, submission_count,
      base_repo, base_revision, benchmark, manifest_sha256, params,
    })),
  };
}

async function readOpenRobotoWeights() {
  const config = await openRoboto('/control.json');
  const key = config.data.public_key;
  if (typeof key !== 'string' || !key) throw new Error('OpenRoboto read-only weights are unavailable.');
  const weights = await openRoboto('/api/v1/weights', { 'X-API-Key': key });
  return { data: weights.data.data.weights, generatedAt: weights.data.meta?.generated_at };
}

async function readOpenRobotoLeaderboard(id, track) {
  const paths = {
    sim: '/api/v1/leaderboard?competition=' + id,
    real: '/api/v1/real/leaderboard?competition=' + id,
    task: '/api/v1/tasks?competition_id=' + id + '&limit=15',
  };
  if (!(track in paths)) return null;
  const result = await openRoboto(paths[track]);
  return { data: result.data.data, meta: result.data.meta };
}

async function readOpenRobotoPages(path, query, identify) {
  const rows = new Map();
  for (let offset = 0; ; ) {
    const params = new URLSearchParams({ ...query, limit: '500', offset: String(offset) });
    const { data: result } = await openRoboto(path + '?' + params);
    for (const row of result.data) rows.set(identify(row), row);
    if (!result.meta?.page?.has_more) return rows;
    if (!result.data.length) throw new Error('OpenRoboto returned an incomplete record list.');
    offset += result.data.length;
  }
}

async function readOpenRobotoSubmissions(id, track) {
  const taskTrack = track === 'task';
  const [history, taskPool] = await Promise.all([
    readOpenRobotoPages('/api/v1/submissions/history', { competition: id }, row => row.id ?? row.task_id),
    taskTrack ? readOpenRobotoPages('/api/v1/tasks', { competition_id: id }, row => row.task_id).catch(() => null) : null,
  ]);
  const data = [...history.values()].map(row => {
    const { id: recordId, uid, hotkey, task_id, hf_repo_id, hf_commit, eval_status, avg_score, submitted_at, updated_at, reject_reason } = row;
    const outcome = taskPool?.get(task_id);
    const rejection = outcome?.reject_reason ?? reject_reason;
    return {
      recordId, uid, hotkey, taskId: task_id, model: hf_repo_id, revision: hf_commit,
      status: outcome?.status || eval_status, taskStatus: outcome?.status || null,
      score: outcome?.score ?? avg_score, submittedAt: submitted_at, updatedAt: updated_at,
      rejection: typeof rejection === 'string' ? rejection.slice(0, 500) : null,
    };
  });
  return { data, taskPoolUnavailable: taskTrack && !taskPool };
}

async function readOpenRobotoSettlement(id) {
  const { data } = (await openRoboto('/api/v1/settlements/' + id)).data;
  const plans = (data.plans || []).filter(plan => /^0x[0-9a-f]{64}$/i.test(plan.last_tx_hash || ''));
  const transfers = await Promise.allSettled(plans.map(async plan => {
    const response = await upstream(CHAIN + '/extrinsics/' + plan.last_tx_hash, 'Metagraphed');
    const tx = response.data.data.extrinsic;
    if (!tx?.success || tx.call_function !== 'transfer_stake') return null;
    const args = Object.fromEntries(tx.call_args.map(arg => [arg.name, arg.value]));
    if (Number(args.origin_netuid) !== 80 || Number(args.destination_netuid) !== 80 ||
        args.destination_coldkey !== plan.recipient_coldkey || !args.hotkey || !tx.signer) return null;
    return {
      hotkey: args.hotkey, coldkey: tx.signer, hash: plan.last_tx_hash,
      observedAt: tx.observed_at, amount: Number(args.alpha_amount) / 1e9,
    };
  }));
  return { data, transfers: transfers.flatMap(result => result.status === 'fulfilled' && result.value ? [result.value] : []) };
}

async function readOpenRoboto() {
  const { data: seasons } = await readOpenRobotoTracks();
  const open = seasons.filter(row => ['active', 'live', 'open'].includes(row.status));
  // Open seasons and announced ones that have not opened yet; with neither, the most recent season.
  const current = seasons.filter(row => !ended(row.status));
  const latest = [...seasons].sort((a, b) => b.id - a.id);
  const shown = current.length ? current : latest.slice(0, 1);
  const competitions = await Promise.all(shown.map(async season => {
    let leaders = [];
    if (['sim', 'real'].includes(season.track)) {
      const board = await readOpenRobotoLeaderboard(season.id, season.track).catch(() => null);
      leaders = (board?.data?.rows || []).slice(0, 5).map(row => ({
        rank: row.rank, uid: row.uid ?? row.miner_uid, hotkey: row.hotkey || row.miner?.hotkey,
        score: season.track === 'sim' ? finite(row.score?.mean) : finite(row.total_score),
        detail: season.track === 'sim' ? row.model?.name : row.qualified ? 'Qualified' : null,
      }));
    }
    const champion = season.champion && typeof season.champion === 'object' ? {
      uid: season.champion.uid ?? null, hotkey: season.champion.hotkey || null, score: finite(season.champion.score),
    } : leaders[0] && leaders[0].rank === 1 ? { ...leaders[0] } : null;
    return {
      id: String(season.id), name: season.label,
      kind: ({ sim: 'Simulation', real: 'Real robot', task: 'Task authoring', data: 'Egocentric data' })[season.track] || season.track,
      status: season.status, stage: open.includes(season) ? 'open' : current.includes(season) ? 'upcoming' : 'latest season', url: 'https://openroboto.ai/',
      schedule: schedule([['Submissions open', season.submit_opens_at], ['Submissions close', season.submit_closes_at]]),
      champion, leaders, entries: finite(season.submission_count),
      note: current.length ? (open.includes(season) ? null : 'Announced; not open for submissions yet.') : 'No season is open. Showing the most recent one.',
      // Runtime, robot and scene versions and digests, the benchmark, base model and fees; panel teams change as authors join.
      rules: rulesOf({ adapter: season.adapter, base_model_family: season.base_model_family, base_repo: season.base_repo,
        base_revision: season.base_revision, benchmark: season.benchmark, manifest_sha256: season.manifest_sha256, params: season.params },
      /^params\.panel_dispatch\.groups(\.|$)/),
    };
  }));
  return { competitions };
}
