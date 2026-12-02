// Subnet-specific tabs. Only OpenRoboto (SN80) publishes enough to support them today:
// every season with its leaderboard, the full submission history, and settlement payouts.
import { load as loadFeed, note, state, unavailable } from '../lib/store.js';
import { amt, badge, date, empty, escape, icon, keyCell, link, number, pager, pct, table, toAlpha } from '../lib/ui.js';
import { identityFor, roleBadge } from './common.js';

const OP = 'https://openroboto.ai/';
const TRACKS = [
  { id: 'task', name: 'Task Authoring', icon: 'task', color: 'violet', url: OP + '#/tasks', description: 'Public robotics task pool and authoring seasons.' },
  { id: 'data', name: 'Egocentric Data', icon: 'layers', color: 'mint', url: 'https://shift.openroboto.ai/home', description: 'First-person robotics data collection through OpenRoboto Shift.' },
  { id: 'sim', name: 'Simulation', icon: 'layers', color: 'blue', url: OP + '#/benchmark', description: 'LIBERO and AXIS benchmarks for π0.5 and LingBot-VLA models.' },
  { id: 'real', name: 'Real Robot', icon: 'robot', color: 'amber', url: OP + '#/real', description: 'xArm 6 evaluations for π0.5 and LingBot-VLA.' },
];
const ui = { track: 'task', season: null, submissionPage: 1, submissionSeason: '', loading: false };

function statusLabel(status) {
  const label = String(status).replaceAll('_', ' ');
  return status === 'in_pool' ? 'In the pool' : label.charAt(0).toUpperCase() + label.slice(1);
}

function tracks() {
  const feed = state.data['sn80-tracks'];
  const map = new Map(TRACKS.map(item => [item.id, { ...item, seasons: [] }]));
  for (const season of feed?.data || []) {
    if (!map.has(season.track)) map.set(season.track, { id: season.track, name: season.track, icon: 'layers', color: 'violet', url: OP, description: '', seasons: [] });
    map.get(season.track).seasons.push(season);
  }
  return [...map.values()].map(track => {
    track.seasons.sort((a, b) => b.seq - a.seq || b.id - a.id);
    const active = track.seasons.find(item => ['active', 'live', 'open'].includes(item.status));
    const latest = active || track.seasons[0];
    const status = active?.status || (latest ? latest.status : feed ? 'Unavailable' : 'Loading');
    return { ...track, active, latest, status };
  });
}

function currentTrack() {
  const list = tracks();
  const track = list.find(item => item.id === ui.track) || list[0];
  const season = track.seasons.find(item => item.id === ui.season) || track.latest;
  return [track, season];
}

function neurons() { return state.data['metagraph-80']?.data?.neurons || []; }

// ---- All seasons ----

function seasonTable(track, info) {
  if (track === 'task') {
    const records = Array.isArray(info.data) ? info.data : info.data?.tasks || [];
    if (!records.length) return empty('No public tasks in this season.');
    return '<div class="table-note">' + records.length + ' shown' + (info.meta?.page?.total ? ' · ' + number.format(info.meta.page.total) + ' published' : '') + '</div>' +
      table(['Task', 'Status', ['Score'], 'Updated'], records.map(record => [
        escape(record.summary?.title || record.task_id), badge(record.status, statusLabel(record.status)), [amt(record.score)], date(record.updated_at),
      ]));
  }
  const records = info.data?.rows || [];
  if (!records.length) return empty('No published scores in this season.');
  return table(['Rank', 'Submission UID', 'Current UID', 'Role', 'Hotkey', 'Coldkey', track === 'sim' ? 'Model' : 'Qualification', ['Score']], records.map(row => {
    const hotkey = row.hotkey || row.miner?.hotkey;
    const who = identityFor(80, hotkey);
    return [
    row.rank ?? '—', row.uid ?? row.miner_uid ?? '—', who?.uid == null ? '—' : '<strong>#' + who.uid + '</strong>', who ? roleBadge(who.roles) : '—',
    keyCell(hotkey), keyCell(who?.coldkey),
    track === 'sim' ? escape(row.model?.name || '—') : row.qualified ? badge('Qualified') : '—',
    [track === 'sim' ? pct(row.score?.mean) : row.total_score == null ? '—' : row.total_score + ' / ' + row.planned],
  ];
  }));
}

const seasons = {
  load(load, route, force) {
    if (route.param && TRACKS.some(item => item.id === route.param)) { if (ui.track !== route.param) ui.season = null; ui.track = route.param; }
    load('metagraph-80', '/api/metagraph?netuid=80', force);
    load('owner-cut-80', '/api/owner-cut?netuid=80', force);
    load('sn80-tracks', '/api/sn80/tracks', force).then(() => {
      const [track, season] = currentTrack();
      if (season && ['sim', 'real', 'task'].includes(track.id)) {
        load('sn80-season-' + season.id, '/api/sn80/leaderboard?' + new URLSearchParams({ id: season.id, track: track.id }), force);
      }
    });
  },
  mount(body) {
    body.addEventListener('change', event => {
      if (event.target.id !== 'season-select') return;
      ui.season = Number(event.target.value);
      const [track, season] = currentTrack();
      loadFeed('sn80-season-' + season.id, '/api/sn80/leaderboard?' + new URLSearchParams({ id: season.id, track: track.id }));
      seasons.update(body);
    });
  },
  update(body) {
    if (!state.data['sn80-tracks']) { body.innerHTML = unavailable('sn80-tracks', 'Loading seasons…'); return; }
    const [track, season] = currentTrack();
    const cards = tracks().map(item => '<a class="track-card" href="#sn/80/seasons/' + item.id + '"' + (item.id === track.id ? ' aria-current="true"' : '') + '>' +
      '<div class="track-card-top"><span class="track-icon" data-color="' + item.color + '">' + icon(item.icon) + '</span>' + badge(item.status) + '</div>' +
      '<span class="track-title">' + escape(item.name) + '</span><span class="track-sub"><span>' +
      (item.seasons.length ? item.seasons.length + (item.seasons.length === 1 ? ' season' : ' seasons') : 'Public track') + '</span></span></a>').join('');
    const key = 'sn80-season-' + season?.id;
    let detail = empty('No published season is listed for this track.');
    if (track.id === 'data') detail = '<p class="empty">Season metadata is available here. OpenRoboto Shift shows contributor records and earnings after sign-in.</p>';
    else if (season) detail = state.data[key] ? note(key) + seasonTable(track.id, state.data[key]) : unavailable(key, 'Loading season records…');
    body.innerHTML = '<div class="track-grid padded">' + cards + '</div><div class="panel-heading"><div><h2>' + escape(track.name) + '</h2><p>' + escape(track.description) +
      '</p></div><div class="panel-actions">' + (season ? '<a class="button" href="#sn/80/submissions/' + season.id + '">Submissions</a>' : '') + link(track.url, 'Official track ↗', 'button') + '</div></div>' +
      (season ? '<div class="table-controls"><label class="select"><span class="control-label">Season</span><select id="season-select">' +
        track.seasons.map(row => '<option value="' + row.id + '"' + (row.id === season.id ? ' selected' : '') + '>' + escape(row.label) + '</option>').join('') +
        '</select></label>' + badge(season.status) + '</div><div class="table-note">Competition #' + season.id + (season.base_model_family ? ' · ' + escape(season.base_model_family) : '') +
        (season.submit_opens_at ? ' · Opened ' + date(season.submit_opens_at) : '') + (season.submit_closes_at ? ' · Closes ' + date(season.submit_closes_at) : '') + '</div>' : '') + detail;
  },
};

// ---- Submissions ----

function allSeasons() { return tracks().flatMap(track => track.seasons.map(season => ({ ...season, category: track.name }))); }

function loadSubmissions(force) {
  if (ui.loading) return;
  const list = allSeasons().filter(season => !ui.submissionSeason || String(season.id) === ui.submissionSeason);
  if (!list.length) return;
  ui.loading = true;
  const jobs = [...list];
  (async () => {
    try {
      while (jobs.length) {
        await Promise.all(jobs.splice(0, 4).map(season =>
          loadFeed('sn80-submissions-' + season.id, '/api/sn80/submissions?' + new URLSearchParams({ id: season.id, track: season.track }), force)));
      }
    } finally { ui.loading = false; }
  })();
}

const submissions = {
  load(load, route, force) {
    ui.submissionSeason = /^\d+$/.test(route.param || '') ? route.param : '';
    load('metagraph-80', '/api/metagraph?netuid=80', force);
    load('owner-cut-80', '/api/owner-cut?netuid=80', force);
    load('sn80-tracks', '/api/sn80/tracks', force).then(() => loadSubmissions(force));
  },
  mount(body) {
    ui.submissionPage = 1;
    body.innerHTML = '<div class="table-controls"><label class="search"><span>' + icon('search') + '</span><input type="search" id="submission-search" placeholder="UID, key, model, or task ID" aria-label="Search by UID, key, model, or task ID"></label>' +
      '<label class="select"><span class="sr-only">Season</span><select id="submission-season"></select></label>' +
      '<label class="select"><span class="sr-only">Status</span><select id="submission-status"><option value="">All statuses</option></select></label>' +
      '<span class="control-label push-right" id="submission-meta" role="status"></span></div><div id="submission-results"></div>';
    for (const id of ['submission-search', 'submission-status']) body.querySelector('#' + id).addEventListener('input', () => { ui.submissionPage = 1; submissions.update(body); });
    body.querySelector('#submission-season').addEventListener('change', event => { location.hash = 'sn/80/submissions' + (event.target.value ? '/' + event.target.value : ''); });
    body.addEventListener('click', event => {
      const step = event.target.closest('button')?.dataset.submissionPage;
      if (step) { ui.submissionPage += Number(step); submissions.update(body); }
    });
  },
  update(body) {
    const list = allSeasons();
    const requested = ui.submissionSeason;
    const statusSelect = body.querySelector('#submission-status');
    const status = statusSelect.value;
    const search = body.querySelector('#submission-search').value.trim().toLowerCase();
    body.querySelector('#submission-season').innerHTML = '<option value="">All seasons</option>' + list.map(season => '<option value="' + season.id + '"' +
      (String(season.id) === requested ? ' selected' : '') + '>' + escape(season.category + ' · ' + season.label) + '</option>').join('');
    const selected = list.filter(season => !requested || String(season.id) === requested);
    const available = selected.filter(season => state.data['sn80-submissions-' + season.id]);
    const wallets = new Map(neurons().map(row => [row.hotkey, row.coldkey]));
    const rows = available.flatMap(season => state.data['sn80-submissions-' + season.id].data.map(record => ({ ...record, season, coldkey: wallets.get(record.hotkey) })));
    const statuses = [...new Set([status, ...rows.map(row => row.status)].filter(Boolean))].sort();
    statusSelect.innerHTML = '<option value="">All statuses</option>' + statuses.map(item => '<option value="' + escape(item) + '"' + (item === status ? ' selected' : '') + '>' + escape(statusLabel(item)) + '</option>').join('');
    const uidQuery = /^(?:#|uid\s*[:#]?\s*)?(\d+)$/i.exec(search);
    const matches = rows.filter(row => (!status || row.status === status) && (!search || (uidQuery ? row.uid != null && Number(row.uid) === Number(uidQuery[1]) :
      [row.hotkey, row.coldkey, row.taskId, row.model, row.revision].some(value => value?.toLowerCase().includes(search)))));
    matches.sort((a, b) => Date.parse(b.submittedAt || b.updatedAt) - Date.parse(a.submittedAt || a.updatedAt) || (b.recordId ?? 0) - (a.recordId ?? 0));
    const size = 25;
    ui.submissionPage = Math.min(ui.submissionPage, Math.max(1, Math.ceil(matches.length / size)));
    const start = (ui.submissionPage - 1) * size;
    const visible = matches.slice(start, start + size);
    body.querySelector('#submission-meta').textContent = number.format(matches.length) + ' matches · ' + number.format(rows.length) + ' submissions · ' +
      available.length + ' of ' + selected.length + ' seasons loaded';
    body.querySelector('#submission-results').innerHTML = '<div class="table-note">UIDs reflect the submission record. Coldkeys are matched to the current metagraph. Private egocentric uploads are listed in ' +
      link('https://shift.openroboto.ai/home', 'OpenRoboto Shift ↗') + ' after sign-in.</div>' +
      (visible.length ? table(['Season', 'Submission UID', 'Role now', 'Hotkey', 'Current coldkey', 'Submission', 'Status', ['Score'], 'Submitted'], visible.map(row => {
        const task = row.taskId ? link('https://api.openroboto.ai/api/v1/submissions/' + encodeURIComponent(row.taskId), row.taskId.slice(0, 8) + '…', 'detail-link mono') : '';
        const model = row.model ? link('https://huggingface.co/' + row.model.split('/').map(encodeURIComponent).join('/'), row.model, 'detail-link') : '';
        const who = identityFor(80, row.hotkey);
        return [escape(row.season.label), row.uid == null ? '—' : '<strong>#' + escape(row.uid) + '</strong>', who ? roleBadge(who.roles) : '—', keyCell(row.hotkey), keyCell(row.coldkey),
          (model || task || '—') + (model && task ? '<small class="detail-label">' + task + '</small>' : ''),
          (row.status ? badge(row.status, statusLabel(row.status)) : '—') + (row.rejection ? '<small class="detail-label submission-reason" title="' + escape(row.rejection) + '">' + escape(row.rejection) + '</small>' : ''),
          [amt(row.score)], date(row.submittedAt || row.updatedAt)];
      })) + pager('submission-page', (start + 1) + '–' + (start + visible.length) + ' of ' + matches.length, start > 0, start + size < matches.length)
        : empty(ui.loading || available.length < selected.length ? 'Loading public submissions…' : search || status ? 'No submissions match these filters.' : 'No public submissions in this view.'));
  },
};

// ---- Payouts ----

// Finney block 9,019,052. Keys[80], Owner[hotkey] and Emission[80] were verified against archival chain state.
const HISTORICAL_POOLS = [
  { uid: 2, hotkey: '5HVjAxFQ36vsNPcAWP5LBefutCtw8ishCCQj6VRfsDvERAZo', coldkey: '5Hh1qJqr17KThtRw7iBD4LMRuoaXFVE5VppbrEPoZMHYewdz', track: 'Real Robot · π0.5', emission: 62.730350233 },
  { uid: 21, hotkey: '5FnDM5Hk5v1J9BW6f7xTNmTCjXmq2V78vfyGkncVB3o9SGBT', coldkey: '5HVjAxFQ36vsNPcAWP5LBefutCtw8ishCCQj6VRfsDvERAZo', track: 'Real Robot · LingBot-VLA', emission: 62.730350233 },
];

const payouts = {
  load(load, route, force) {
    load('metagraph-80', '/api/metagraph?netuid=80', force);
    load('owner-cut-80', '/api/owner-cut?netuid=80', force);
    load('sn80-settlements', '/api/sn80/settlements', force).then(feed => Promise.all((feed?.data || []).map(pool =>
      load('sn80-settlement-' + pool.competition_id, '/api/sn80/settlement?id=' + pool.competition_id, force))));
  },
  update(body) {
    const feed = state.data['sn80-settlements'];
    if (!feed) { body.innerHTML = unavailable('sn80-settlements', 'Loading published settlements…'); return; }
    const pools = feed.data || [];
    const current = hotkey => neurons().find(row => row.hotkey === hotkey);
    const groups = new Map();
    for (const pool of pools) {
      for (const transfer of state.data['sn80-settlement-' + pool.competition_id]?.transfers || []) {
        const key = transfer.coldkey + ':' + transfer.hotkey;
        if (!groups.has(key)) groups.set(key, { ...transfer, pools: new Set() });
        const group = groups.get(key);
        group.pools.add(pool.competition_id);
        if (new Date(transfer.observedAt) > new Date(group.observedAt)) Object.assign(group, transfer);
      }
    }
    const senders = groups.size ? table(['Current UID', 'Role', 'Sending coldkey', 'Staking hotkey', ['Last-epoch emission (α)'], 'Latest verified transfer'], [...groups.values()].map(group => {
      const row = current(group.hotkey);
      return [row ? '<strong>#' + row.uid + '</strong>' : '—', roleBadge(identityFor(80, group.hotkey)?.roles), keyCell(group.coldkey), keyCell(group.hotkey), [amt(row?.emission_tao)],
        link('https://api.metagraph.sh/api/v1/extrinsics/' + group.hash, amt(group.amount) + ' α ↗', 'detail-link') +
        '<small class="detail-label">' + date(group.observedAt) + ' · Seasons ' + [...group.pools].join(', ') + '</small>'];
    })) : empty('Checking settlement transfers against chain records…');
    const history = table(['Historical UID', 'Prize pool', 'Coldkey', 'Hotkey', ['Epoch emission (α)'], 'Current UID'], HISTORICAL_POOLS.map(pool => {
      const row = current(pool.hotkey);
      return ['<strong>#' + pool.uid + '</strong>', escape(pool.track), keyCell(pool.coldkey), keyCell(pool.hotkey), [amt(pool.emission)], row ? '#' + row.uid : 'Unregistered'];
    }));
    body.innerHTML = note('sn80-settlements') + '<div class="panel-heading"><div><h2>Distributor wallets and payouts</h2><p>Transfer sources verified from published settlement transactions.</p></div></div>' +
      senders + '<h3 class="split-heading">Historical distributor UIDs</h3><div class="table-note">Finney block #9,019,052 · ' +
      link('https://api.metagraph.sh/api/v1/blocks/9019052', 'Chain block ↗') + '</div>' + history +
      pools.map(pool => {
        const key = 'sn80-settlement-' + pool.competition_id;
        const plans = state.data[key]?.data?.plans || [];
        const results = plans.length ? table(['Recipient UID', 'Role', 'Recipient coldkey', 'Plan', 'Status', ['Paid (α)'], ['Remaining (α)']], plans.map(plan => [
          current(plan.recipient_hotkey) ? '#' + current(plan.recipient_hotkey).uid : '—', roleBadge(identityFor(80, plan.recipient_hotkey)?.roles), keyCell(plan.recipient_coldkey),
          escape(({ champion_120d: 'Champion · 120 days', qualified_30d: 'Qualified · 30 days' })[plan.kind] || plan.kind), badge(plan.status),
          [amt(toAlpha(plan.paid_rao))], [amt(toAlpha(plan.remaining_rao))],
        ])) : unavailable(key, state.data[key] ? 'No payout plans are listed for this season.' : 'Loading payout plans…');
        return '<h3 class="split-heading">' + escape(pool.season_label) + ' ' + badge(pool.status) + '</h3><div class="table-note">Published pool ' + amt(toAlpha(pool.pool_total_rao)) +
          ' α · ' + link('https://api.openroboto.ai/api/v1/settlements/' + pool.competition_id, 'OpenRoboto settlement ↗') + '</div>' + note(key) + results;
      }).join('');
  },
};

export const EXTRAS = {
  80: {
    load(load, route, force) { ({ seasons, submissions, payouts })[route.section]?.load(load, route, force); },
    sections: { seasons, submissions, payouts },
  },
};
