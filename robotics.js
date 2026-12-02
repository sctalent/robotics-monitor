// Robotics subnet collectors. The build concatenates this file after github-watch.js and before worker.js,
// so it shares that module scope and calls upstream(), readTracks() and readLeaderboard() from worker.js.
// These sources send no CORS headers, so only the server and the Pages build can read them.

const ROBOTICS_SUBNETS = [
  { netuid: 49, name: 'Nepher Robotics', focus: 'Robot control-policy tournaments in NVIDIA Isaac Sim and Isaac Lab.',
    site: 'https://www.nepher.ai/tournament', source: 'Nepher tournaments', read: readNepher },
  { netuid: 80, name: 'OpenRoboto', focus: 'π0.5 VLA fine-tuning, simulation and xArm trials, task authoring and egocentric data.',
    site: 'https://openroboto.ai/', source: 'OpenRoboto seasons', read: readOpenRobotoSeasons },
  { netuid: 124, name: 'Swarm', focus: 'Drone autopilot policies: patrol, search and rescue, King of the Hill per family.',
    site: 'https://swarm124.com/', source: 'Swarm King of the Hill', read: readSwarm },
  { netuid: 131, name: 'Unidroid', focus: 'World models and VLAs for custom robots, datasets and rewarded challenges.',
    site: 'https://unidroid.ai/challenges', source: 'Unidroid challenges', read: readUnidroid },
];

const NEPHER = 'https://api.nepher.ai/tournament/api/v1';
const SWARM = 'https://swarm124.com/api';
const UNIDROID = 'https://api.unidroid.ai/v1';

function unixDate(seconds) {
  return Number.isFinite(seconds) && seconds > 0 ? new Date(seconds * 1000).toISOString() : null;
}

function schedule(items) {
  return items.filter(([, at]) => at && Number.isFinite(Date.parse(at))).map(([label, at]) => ({ label, at }));
}

function humanize(text) {
  return String(text || '').replace(/^task-/, '').replaceAll(/[-_]+/g, ' ').replace(/^\w/, char => char.toUpperCase());
}

function finite(value) {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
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

async function readOpenRobotoSeasons() {
  const { data: seasons } = await readTracks();
  const open = seasons.filter(row => ['active', 'live', 'open'].includes(row.status));
  const latest = [...seasons].sort((a, b) => b.id - a.id);
  const shown = open.length ? open : latest.slice(0, 1);
  const competitions = await Promise.all(shown.map(async season => {
    let leaders = [];
    if (['sim', 'real'].includes(season.track)) {
      const board = await readLeaderboard(season.id, season.track).catch(() => null);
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
      id: String(season.id), name: season.label, kind: ({ sim: 'Simulation', real: 'Real robot', task: 'Task authoring', data: 'Egocentric data' })[season.track] || season.track,
      status: season.status, stage: open.length ? 'open' : 'latest season', url: 'https://openroboto.ai/',
      schedule: schedule([['Submissions open', season.submit_opens_at], ['Submissions close', season.submit_closes_at]]),
      champion, leaders, entries: finite(season.submission_count),
      note: open.length ? null : 'No season is open. Showing the most recent one.',
    };
  }));
  return { competitions };
}

async function readSwarm() {
  // family_metadata only describes the families of the returned rows, so ask for enough rows to see every family.
  const { data: catalog } = await upstream(SWARM + '/leaderboard?page_size=100', 'Swarm');
  const families = Object.values(catalog.family_metadata || {});
  const active = families.filter(family => family.emissions_state === 'active' || family.family_state === 'active');
  const competitions = await Promise.all(active.map(async family => {
    const id = encodeURIComponent(family.family_id);
    const [kings, board] = await Promise.all([
      upstream(SWARM + '/kings/active?family_id=' + id, 'Swarm'),
      upstream(SWARM + '/leaderboard?page_size=5&family_id=' + id, 'Swarm').catch(() => null),
    ]);
    const reigning = (kings.data.kings || []).filter(row => row.dethroned_at_epoch == null);
    const top = reigning.sort((a, b) => a.rank - b.rank)[0];
    const coldkeys = new Map((board?.data.entries || []).map(row => [row.uid, row.coldkey]));
    return {
      id: family.family_id, name: family.name, kind: 'King of the Hill', status: family.family_state,
      stage: catalog.current_epoch == null ? family.emissions_state : 'epoch ' + catalog.current_epoch,
      url: 'https://swarm124.com/',
      schedule: [],
      champion: top ? {
        uid: top.uid, hotkey: top.hotkey, coldkey: coldkeys.get(top.uid) || null, score: finite(top.score),
        since: top.crowned_at_epoch == null ? null : 'epoch ' + top.crowned_at_epoch,
      } : null,
      leaders: (kings.data.kings || []).slice().sort((a, b) => a.rank - b.rank).slice(0, 5).map(row => ({
        rank: row.rank + 1, uid: row.uid, hotkey: row.hotkey, coldkey: coldkeys.get(row.uid) || null, score: finite(row.score),
        detail: (Number.isFinite(row.weight) ? Math.round(row.weight * 100) + '% weight' : '') +
          (row.dethroned_at_epoch != null ? ' · dethroned epoch ' + row.dethroned_at_epoch : ''),
      })),
      entries: finite(board?.data.total),
      note: family.description || null,
    };
  }));
  return {
    competitions,
    note: families.length - active.length ? (families.length - active.length) + ' archived families are not shown.' : null,
  };
}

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
        row.accepting_submissions ? 'Accepting submissions.' : ''].filter(Boolean).join(' ') || null,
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

function percent(value) {
  return finite(value) == null ? null : value / 100;
}

// Fill in the UID and coldkey of champions and leaders that a source lists by hotkey only.
function identify(competitions, graph) {
  const byHotkey = new Map((graph?.neurons || []).map(row => [row.hotkey, row]));
  const fill = entry => {
    const row = entry?.hotkey && byHotkey.get(entry.hotkey);
    return row ? { ...entry, uid: entry.uid ?? row.uid, coldkey: entry.coldkey || row.coldkey } : entry;
  };
  return competitions.map(item => ({ ...item, champion: item.champion && fill(item.champion), leaders: (item.leaders || []).map(fill) }));
}

function chainSummary(economy, graph) {
  const neurons = graph?.neurons || [];
  const miners = neurons.filter(row => !row.validator_permit && !row.is_burn_uid);
  const earning = miners.filter(row => row.emission_tao > 0).sort((a, b) => b.emission_tao - a.emission_tao);
  const operators = new Map();
  for (const row of earning) {
    const group = operators.get(row.coldkey) || { coldkey: row.coldkey, uids: [], emission: 0 };
    group.uids.push(row.uid);
    group.emission += row.emission_tao;
    operators.set(row.coldkey, group);
  }
  const total = earning.reduce((sum, row) => sum + row.emission_tao, 0);
  return {
    block: graph?.block_number ?? economy?.block ?? null,
    capturedAt: graph?.captured_at || null,
    price: finite(economy?.spot_price_tao),
    // Metagraphed reports price changes in percent; store them as fractions like the other shares.
    priceChange1d: percent(economy?.alpha_price_change_1d),
    priceChange7d: percent(economy?.alpha_price_change_7d),
    emissionShare: finite(economy?.emission_share),
    taoPerBlock: finite(economy?.tao_in_emission_tao),
    poolTao: finite(economy?.tao_in_pool_tao),
    registrationCost: finite(economy?.registration_cost_tao),
    registrationAllowed: economy?.registration_allowed ?? null,
    openSlots: finite(economy?.open_slots),
    miners: graph ? miners.length : finite(economy?.miner_count),
    validators: graph ? neurons.filter(row => row.validator_permit).length : finite(economy?.validator_count),
    earningMiners: earning.length,
    earningColdkeys: operators.size,
    minerEmission: total,
    topMiners: earning.slice(0, 5).map(row => ({ uid: row.uid, hotkey: row.hotkey, coldkey: row.coldkey, emission: row.emission_tao })),
    topOperators: [...operators.values()].sort((a, b) => b.emission - a.emission).slice(0, 5)
      .map(group => ({ ...group, share: total ? group.emission / total : null })),
  };
}

async function timed(name, task) {
  const started = Date.now();
  try {
    const value = await task();
    return { value, health: { name, ok: true, latencyMs: Date.now() - started } };
  } catch (error) {
    return { value: null, health: { name, ok: false, latencyMs: Date.now() - started, error: error.message || 'Source unavailable.' } };
  }
}

async function readRobotics() {
  const economics = await timed('Chain economics', async () =>
    (await upstream(CHAIN + '/economics?limit=200', 'Metagraphed')).data.data.subnets);
  const subnets = await Promise.all(ROBOTICS_SUBNETS.map(async subnet => {
    const [graph, detail] = await Promise.all([
      timed('Metagraph', async () => (await upstream(CHAIN + '/subnets/' + subnet.netuid + '/metagraph', 'Metagraphed')).data.data),
      timed(subnet.source, subnet.read),
    ]);
    const economy = economics.value?.find(row => row.netuid === subnet.netuid) || null;
    return {
      netuid: subnet.netuid, name: economy?.name || subnet.name, focus: subnet.focus, site: subnet.site,
      chain: chainSummary(economy, graph.value),
      competitions: identify(detail.value?.competitions || [], graph.value),
      note: detail.value?.note || null,
      health: [economics.health, graph.health, detail.health],
    };
  }));
  if (subnets.every(subnet => subnet.health.every(source => !source.ok))) throw new Error('Every robotics source is unavailable.');
  return { data: { subnets } };
}
