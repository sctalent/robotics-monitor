import { alertIdentity, createGitHubReader } from './github-watch.js';

const $ = id => document.getElementById(id);
const icons = {
  grid: '<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/>',
  layers: '<path d="m12 3 9 5-9 5-9-5 9-5Zm-9 9 9 5 9-5M3 16l9 5 9-5"/>',
  chart: '<path d="M3 3v18h18M8 16v-4m5 4V8m5 8V5"/>',
  git: '<circle cx="6" cy="5" r="2"/><circle cx="6" cy="19" r="2"/><circle cx="18" cy="7" r="2"/><path d="M6 7v10m12-8c0 5-4 6-12 6"/>',
  commit: '<circle cx="12" cy="12" r="4"/><path d="M3 12h5m8 0h5"/>',
  arrow: '<path d="M4 12h15m-6-6 6 6-6 6"/>',
  out: '<path d="M13 5h6v6m0-6-9 9m8-1v6H5V6h6"/>',
  refresh: '<path d="M20 7v5h-5M4 17v-5h5m10-1a7 7 0 0 0-12-5m-2 7a7 7 0 0 0 12 5"/>',
  task: '<rect x="5" y="4" width="14" height="17" rx="2"/><path d="M9 4V2h6v2M8 12l2 2 5-5m-6 8h6"/>',
  video: '<rect x="3" y="6" width="13" height="12" rx="2"/><path d="m16 10 5-3v10l-5-3"/>',
  cube: '<path d="m12 3 8 4.5v9L12 21l-8-4.5v-9L12 3Zm0 9 8-4.5M12 12l-8-4.5m8 4.5v9"/>',
  robot: '<rect x="4" y="8" width="16" height="12" rx="3"/><path d="M12 8V4m-3 9h.01m6 0h.01M9 17h6M1 13v3m22-3v3"/>',
  users: '<path d="M15 21v-2a4 4 0 0 0-4-4H7a4 4 0 0 0-4 4v2m19 0v-2a4 4 0 0 0-3-4"/><circle cx="9" cy="7" r="4"/><path d="M17 3a4 4 0 0 1 0 8"/>',
  block: '<rect x="4" y="4" width="16" height="16" rx="2"/><path d="M4 10h16M10 10v10"/>',
  download: '<path d="M12 3v12m-5-5 5 5 5-5M4 16v4h16v-4"/>',
  search: '<circle cx="10" cy="10" r="6"/><path d="m15 15 5 5"/>',
  copy: '<rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V5a1 1 0 0 0-1-1H5a1 1 0 0 0-1 1v10a1 1 0 0 0 1 1h3"/>',
  star: '<path d="m12 3 2.7 5.7 6.3.9-4.5 4.4 1 6.3-5.5-3-5.5 3 1-6.3L3 9.6l6.3-.9L12 3Z"/>',
};

function icon(name) {
  return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + icons[name] + '</svg>';
}

function escape(value) {
  return String(value ?? '').replace(/[&<>"']/g, char => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' })[char]);
}

function link(href, text, classes = '') {
  let url;
  try { url = new URL(href); } catch { return escape(text); }
  if (url.protocol !== 'https:') return escape(text);
  return '<a class="' + classes + '" href="' + escape(url.href) + '" target="_blank" rel="noopener">' + escape(text) + '</a>';
}

const number = new Intl.NumberFormat('en');
const amountFormat = new Intl.NumberFormat('en', { maximumFractionDigits: 6, minimumFractionDigits: 2 });
const spotFormat = new Intl.NumberFormat('en', { maximumFractionDigits: 9, minimumFractionDigits: 6 });
const percentFormat = new Intl.NumberFormat('en', { style: 'percent', maximumFractionDigits: 3 });
const dateFormat = new Intl.DateTimeFormat(undefined, { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
const quoteDateFormat = new Intl.DateTimeFormat(undefined, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', second: '2-digit', timeZoneName: 'short' });
const amt = value => typeof value === 'number' && Number.isFinite(value) ? amountFormat.format(value) : '—';
const pct = value => typeof value === 'number' && Number.isFinite(value) ? percentFormat.format(value) : '—';
const toAlpha = value => value == null ? null : Number(value) / 1e9;
const date = value => value && Number.isFinite(new Date(value).getTime()) ? dateFormat.format(new Date(value)) : '—';
const short = value => value?.length > 20 ? value.slice(0, 8) + '…' + value.slice(-6) : value;
const empty = text => '<div class="empty">' + escape(text) + '</div>';
const badge = (value, label = String(value).replaceAll('_', ' ')) => '<span class="badge ' +
  escape(String(value).toLowerCase().replaceAll('_', '-').replaceAll(' ', '-')) + '">' + escape(label) + '</span>';
function submissionStatusLabel(status) {
  const label = String(status).replaceAll('_', ' ');
  return status === 'in_pool' ? 'In the pool' : label.charAt(0).toUpperCase() + label.slice(1);
}
const GITHUB_REFRESH_MS = 450_000;
const PRICE_REFRESH_MS = 450_000;
// Allow one polling interval plus the finalized-block and server-cache windows.
const LIVE_QUOTE_MAX_AGE_MS = PRICE_REFRESH_MS + 150_000;
const OP = 'https://openroboto.ai/';
const explorer = 'https://bittensor.ai/explorer/account/';
const ALERT_PREFERENCE = 'sn80-github-alerts-v1';
const trackCatalog = [
  { id: 'task', name: 'Task Authoring', icon: 'task', color: 'violet', url: OP + '#/tasks', description: 'Public robotics task pool and authoring seasons.' },
  { id: 'data', name: 'Egocentric Data', icon: 'video', color: 'mint', url: 'https://shift.openroboto.ai/home', description: 'First-person robotics data collection through OpenRoboto Shift.' },
  { id: 'sim', name: 'Simulation', icon: 'cube', color: 'blue', url: OP + '#/benchmark', description: 'Archived LIBERO and AXIS benchmarks for π0.5 and LingBot-VLA models.' },
  { id: 'real', name: 'Real Robot', icon: 'robot', color: 'amber', url: OP + '#/real', description: 'xArm 6 evaluations for π0.5 and LingBot-VLA. Published seasonal payouts continue.' },
];

function getWatchlist() {
  try {
    const saved = JSON.parse(localStorage.getItem('sn80-watchlist') || '[]');
    return new Set(Array.isArray(saved) ? saved.filter(key => typeof key === 'string') : []);
  } catch { return new Set(); }
}

const state = {
  data: {}, errors: {}, requests: {}, page: 'overview', watch: getWatchlist(),
  track: 'task', season: null, emission: 'uid', uidPage: 1,
  submissionSeason: '', submissionPage: 1, submissionsLoading: false,
  git: { repo: '', branch: '', feed: 'all', page: 1 },
  robotics: { netuid: null, filter: 'all' },
};

function query(path, params) {
  return path + '?' + new URLSearchParams(params);
}

function repoFeed(repo, feed, branch = '', page = 1) {
  return query('/api/github', { repo, feed, branch, page });
}

const browserGitHubCache = new Map();
const browserGitHub = createGitHubReader(async path => {
  const response = await fetch('https://api.github.com' + path, {
    credentials: 'omit',
    signal: AbortSignal.timeout(10000),
  });
  if (!response.ok) throw new Error('GitHub returned HTTP ' + response.status + '.');
  return { data: await response.json(), hasMore: /rel="next"/.test(response.headers.get('link') || '') };
}, async (key, ttl, loader) => {
  const previous = browserGitHubCache.get(key);
  if (previous?.expires > Date.now()) return previous.data;
  try {
    const data = await loader();
    browserGitHubCache.set(key, { data, expires: Date.now() + ttl * 1000 });
    return data;
  } catch (error) {
    if (previous) return { ...previous.data, stale: true };
    throw error;
  }
});

let pagesApi;
async function feedResponse(path) {
  const options = { cache: 'no-cache', signal: AbortSignal.timeout(23000) };
  if (!document.documentElement.hasAttribute('data-static-host')) return fetch(path, options);
  const savedName = ({ '/api/github-watch': 'github-watch', '/api/weights': 'weights', '/api/robotics': 'robotics',
    '/api/robotics-events': 'robotics-events' })[path];
  let saved;
  if (savedName) {
    try {
      const url = new URL('./api-data/' + savedName + '.json', import.meta.url);
      url.searchParams.set('refresh', String(Math.floor(Date.now() / 300_000)));
      const response = await fetch(url, { ...options, signal: AbortSignal.timeout(4500) });
      if (response.ok) saved = await response.json();
    } catch { /* The other browser sources are still available. */ }
    if (path === '/api/weights') {
      return saved ? Response.json(saved) : Response.json({ error: 'The published weight snapshot is unavailable.' }, { status: 503 });
    }
    // The robotics sources send no CORS headers, so the browser can only show the build's snapshot.
    if (path.startsWith('/api/robotics')) {
      return saved ? Response.json(saved) : Response.json({ error: 'The published robotics snapshot is unavailable.' }, { status: 503 });
    }
    if (saved && Date.now() - Date.parse(saved.checkedAt) <= 12 * 60_000 && !saved.commitsIncomplete && !saved.pullsIncomplete &&
        !saved.eventsIncomplete && !saved.activityIncomplete && !saved.releasesIncomplete) return Response.json(saved);
  }
  pagesApi ||= import('./pages-api.js').then(module => module.default);
  const response = await (await pagesApi).fetch(new Request(new URL(path, location.origin), options));
  if (saved) {
    const live = await response.clone().json();
    if (!response.ok || (live.commitsIncomplete || live.pullsIncomplete || live.eventsIncomplete || live.activityIncomplete ||
        live.releasesIncomplete) && live.data?.length < saved.data.length) {
      return Response.json({ ...saved, stale: true, warning: 'The live GitHub feed is delayed.' });
    }
  }
  return response;
}

async function readFeed(path) {
  const response = await feedResponse(path);
  const data = await response.json();
  const global = path === '/api/github-watch';
  if (global && data.eventsIncomplete) {
    try {
      const events = await browserGitHub.readPublicEvents();
      const changes = new Set(data.data.map(row => row.changeKey).filter(Boolean));
      const releases = new Set(data.data.filter(row => row.kind === 'releases').map(row => row.url));
      const updates = events.data.filter(row => (!row.changeKey || !changes.has(row.changeKey)) &&
        (row.kind !== 'releases' || !releases.has(row.url)));
      const known = new Set(data.data.map(row => [row.kind, row.url, row.title, row.date].join('|')));
      data.data.push(...updates.filter(row => !known.has([row.kind, row.url, row.title, row.date].join('|'))));
      data.eventsIncomplete = Boolean(events.stale);
    } catch { /* The other GitHub feeds remain available. */ }
  }
  const partial = data.commitsIncomplete || data.pullsIncomplete || data.activityIncomplete || data.releasesIncomplete;
  if ((global || path.startsWith('/api/github?')) && (response.status === 429 || data.stale || partial)) {
    try {
      const params = new URLSearchParams(path.split('?')[1]);
      const fallback = global ? await browserGitHub.readGitHubWatch() :
        await browserGitHub.readGitHub(params.get('repo'), params.get('feed'), params.get('branch'), Number(params.get('page')));
      if (!response.ok || !(fallback.commitsIncomplete || fallback.pullsIncomplete || fallback.activityIncomplete ||
          fallback.releasesIncomplete || fallback.eventsIncomplete) ||
          (partial && fallback.data.length > data.data.length)) {
        return { ...fallback, checkedAt: new Date().toISOString() };
      }
    } catch {
      // Keep the hosted result and its original status when GitHub is also unavailable in the browser.
    }
  }
  if (!response.ok) {
    throw new Error((data.error || 'Source unavailable.') + (data.retryAt ? ' Retry after ' + date(data.retryAt) + '.' : ''));
  }
  return data;
}

async function load(key, path, force = false) {
  if (state.requests[key]) return state.requests[key];
  if (!force && state.data[key]) return state.data[key];
  delete state.errors[key];
  state.requests[key] = (async () => {
    try {
      const data = await readFeed(path);
      state.data[key] = data;
      if (data.stale) state.errors[key] = data.warning || 'Source unavailable. Showing cached data.';
      return data;
    } catch (error) {
      state.errors[key] = error.message || 'Source unavailable.';
    } finally {
      delete state.requests[key];
      render();
    }
  })();
  return state.requests[key];
}

function unavailable(key, phrase = 'Loading data…') {
  return empty(state.errors[key] || phrase);
}

function note(key) {
  if (!state.errors[key] || !state.data[key]) return '';
  return '<div class="notice">' + escape(state.errors[key]) + ' Showing the last response.</div>';
}

function metagraph() { return state.data.metagraph?.data; }
function neurons() { return metagraph()?.neurons || []; }
function economics() { return state.data.economics?.data; }
function spotQuote() {
  const live = state.data.price?.data;
  const snapshot = economics();
  const quote = [live, snapshot].filter(item => item && Number.isFinite(item.spotPrice) &&
    item.spotPrice > 0 && Number.isFinite(Date.parse(item.capturedAt)))
    .sort((a, b) => Date.parse(b.capturedAt) - Date.parse(a.capturedAt))[0];
  if (!quote) return null;
  const current = quote === live && !state.errors.price && Date.now() - Date.parse(quote.capturedAt) <= LIVE_QUOTE_MAX_AGE_MS;
  return { ...quote, current };
}
function taoValue(alpha, quote = spotQuote()) {
  return Number.isFinite(alpha) && quote ? alpha * quote.spotPrice : null;
}
function getRoles(row) {
  const ownerHotkey = state.data.ownerCut?.data?.hotkey || economics()?.ownerHotkey;
  const role = row.is_burn_uid ? 'Burn' : row.validator_permit ? 'Validator' : 'Miner';
  return row.hotkey && row.hotkey === ownerHotkey ? ['Owner', role] : [role];
}
function chainStatus(row) {
  return row.active === true ? 'Active' : row.active === false ? 'Inactive' : 'Unknown';
}
function badges(labels) {
  return '<div class="badge-list">' + [...new Set(labels)].map(badge).join('') + '</div>';
}
function byEmission(a, b) { return (b.emission_tao ?? -1) - (a.emission_tao ?? -1) || a.uid - b.uid; }
function settleRows() { return state.data.settlements?.data || []; }
function githubName(repo) { return 'https://github.com/openroboto-ai' + (repo ? '/' + encodeURIComponent(repo) : ''); }

function switcher(items, active, dataKey) {
  return items.map(([id, label]) => '<button type="button" data-' + dataKey + '="' + id + '" aria-pressed="' + (id === active) + '">' + escape(label) + '</button>').join('');
}

function setPage() {
  const [requested, track] = location.hash.slice(1).split('/');
  if (requested === 'main') return;
  state.page = ['overview', 'tracks', 'submissions', 'emissions', 'github', 'robotics'].includes(requested) ? requested : 'overview';
  if (state.page === 'robotics') state.robotics.netuid = /^\d+$/.test(track || '') ? Number(track) : state.robotics.netuid;
  if (state.page === 'tracks' && track && trackCatalog.some(item => item.id === track)) {
    if (state.track !== track) state.season = null;
    state.track = track;
  }
  if (state.page === 'submissions') {
    state.submissionSeason = /^\d+$/.test(track || '') ? track : '';
    state.submissionPage = 1;
  }
  for (const section of document.querySelectorAll('.view')) section.hidden = section.id !== state.page;
  for (const item of document.querySelectorAll('[data-page]')) {
    if (item.dataset.page === state.page) item.setAttribute('aria-current', 'page');
    else item.removeAttribute('aria-current');
  }
  $('breadcrumb').textContent = ({ overview: 'Overview', tracks: 'Tracks', submissions: 'Submissions', emissions: 'Emissions',
    github: 'GitHub activity', robotics: 'Robotics subnets' })[state.page];
  window.scrollTo(0, 0);
  render();
  if (state.page === 'tracks') refreshTrackDetail();
  if (state.page === 'submissions') refreshSubmissions();
  if (state.page === 'github') refreshGit();
}

function getTracks() {
  const feed = state.data.tracks;
  const map = new Map(trackCatalog.map(item => [item.id, { ...item, seasons: [] }]));
  for (const season of feed?.data || []) {
    if (!map.has(season.track)) {
      map.set(season.track, { id: season.track, name: season.track, icon: 'layers', color: 'violet', url: OP, description: '', seasons: [] });
    }
    map.get(season.track).seasons.push(season);
  }
  return [...map.values()].map(track => {
    track.seasons.sort((a, b) => b.seq - a.seq || b.id - a.id);
    const active = track.seasons.find(item => ['active', 'live', 'open'].includes(item.status));
    const latest = active || track.seasons[0];
    const status = active?.status || (latest ? (track.id === 'real' && latest.status === 'archived' ? 'Paused' : latest.status) : feed ? 'Unavailable' : 'Loading');
    return { ...track, active, latest, status };
  });
}

function trackCard(track, selected = false) {
  return '<a class="track-card" href="#tracks/' + encodeURIComponent(track.id) + '"' + (selected ? ' aria-current="true"' : '') + '>' +
    '<div class="track-card-top"><span class="track-icon" data-color="' + track.color + '">' + icon(track.icon) + '</span>' + badge(track.status) + '</div>' +
    '<span class="track-title">' + escape(track.name) + '</span><span class="track-sub"><span>' +
    (track.seasons.length ? track.seasons.length + (track.seasons.length === 1 ? ' season' : ' seasons') : 'Public track') + '</span>' + icon('arrow') + '</span></a>';
}

function renderOverview() {
  const graph = metagraph();
  const rows = neurons();
  const total = rows.filter(row => Number.isFinite(row.emission_tao)).reduce((sum, row) => sum + row.emission_tao, 0);
  const quote = spotQuote();
  const totalTao = graph ? taoValue(total, quote) : null;
  const cards = [
    ['block', 'Chain block', graph?.block_number == null ? '—' : '#' + number.format(graph.block_number), graph ? 'Snapshot · ' + date(graph.captured_at) : 'Metagraph snapshot'],
    ['users', 'Registered UIDs', graph?.neuron_count == null ? '—' : number.format(graph.neuron_count), graph ? rows.filter(row => row.validator_permit).length + ' with validator permits' : 'Finney mainnet'],
    ['chart', 'UID emissions', graph ? amt(total) + ' α' : '—', totalTao === null ? 'Total last-epoch UID rewards' :
      '≈ ' + amt(totalTao) + ' TAO at ' + (quote.current ? 'quoted' : 'last known') + ' spot'],
    ['layers', 'Active tracks', state.data.tracks ? getTracks().filter(track => track.active).length : '—', state.data.tracks ? getTracks().length + ' track categories' : 'Public competitions'],
  ];
  $('metrics').innerHTML = cards.map(([symbol, label, value, sub]) => '<div class="metric"><span class="metric-label"><span class="metric-icon">' + icon(symbol) + '</span>' + label + '</span><strong>' + value + '</strong><small>' + escape(sub) + '</small></div>').join('');
  $('overview-tracks').innerHTML = getTracks().map(track => trackCard(track)).join('');
  $('overview-emissions').innerHTML = !graph ? unavailable('metagraph', 'Loading on-chain emissions…') :
    note('metagraph') + '<ul class="activity-list">' + [...rows].sort(byEmission).slice(0, 5).map(row => {
      const estimate = taoValue(row.emission_tao, quote);
      return '<li><span class="emission-rank">#' + row.uid + '</span><div><strong>UID ' + row.uid + '</strong><small class="mono" title="' + escape(row.coldkey) + '">' + escape(short(row.coldkey)) +
      ' · ' + getRoles(row).join(' / ') + '</small></div><div class="activity-tail"><strong>' + amt(row.emission_tao) + ' α</strong>' +
      (estimate === null ? '' : '<small>≈ ' + amt(estimate) + ' TAO</small>') + '</div></li>';
    }).join('') + '</ul>';
  const watch = state.data.gitWatch;
  const recent = (watch?.data || []).slice().sort(byActivity).slice(0, 5);
  $('overview-github').innerHTML = watch ? note('gitWatch') + watchWarnings(watch, 'all') +
    (recent.length ? activityList(recent) : empty('No recent activity.')) :
    unavailable('gitWatch', 'Loading commits and pull requests…');
}

function currentTrack() {
  const track = getTracks().find(item => item.id === state.track) || getTracks()[0];
  const season = track.seasons.find(item => item.id === state.season) || track.latest;
  return [track, season];
}

function refreshTrackDetail(force = false) {
  const [track, season] = currentTrack();
  if (season && ['sim','real','task'].includes(track.id)) {
    load('season-' + season.id, query('/api/leaderboard', { id: season.id, track: track.id }), force);
  }
}

function renderTracks() {
  const tracks = getTracks();
  const [track, season] = currentTrack();
  $('track-grid').innerHTML = tracks.map(item => trackCard(item, item.id === track.id)).join('');
  const key = 'season-' + season?.id;
  const info = state.data[key];
  let body = empty('No published season is listed for this track.');
  if (track.id === 'data') {
    body = '<p class="empty">Season metadata is available here. OpenRoboto Shift provides contributor records and earnings after sign-in.</p>';
  } else if (season) {
    body = info ? note(key) + trackTable(track.id, info) : unavailable(key, 'Loading season records…');
  }
  if (!state.data.tracks) body = unavailable('tracks', 'Loading competition seasons…');
  const options = track.seasons.map(row => '<option value="' + row.id + '"' + (row.id === season?.id ? ' selected' : '') + '>' + escape(row.label) + '</option>').join('');
  $('track-detail').innerHTML = '<div class="panel-heading"><div><h2>' + escape(track.name) + '</h2><p>' + escape(track.description) +
    '</p></div><div class="panel-actions">' + (season ? '<a class="button" href="#submissions/' + season.id + '">All submissions</a>' : '') +
    link(track.url, 'Official track ↗', 'button') + '</div></div>' + note('tracks') +
    (season ? '<div class="table-controls"><label class="select"><span class="control-label">Season</span><select id="season-select">' + options +
      '</select></label><span>' + badge(season.status) + '</span></div>' : '') +
    (season ? '<div class="table-note">Competition #' + season.id + (season.base_model_family ? ' · ' + escape(season.base_model_family) : '') +
      (season.submit_opens_at ? ' · Opened ' + date(season.submit_opens_at) : '') +
      (season.submit_closes_at ? ' · Closed ' + date(season.submit_closes_at) : '') + '</div>' : '') + body;
}

function table(headers, rows) {
  return '<div class="table-wrap" tabindex="0" role="region" aria-label="Scrollable results"><table><thead><tr>' +
    headers.map(item => '<th scope="col"' + (Array.isArray(item) ? ' class="numeric"' : '') + '>' + escape(Array.isArray(item) ? item[0] : item) + '</th>').join('') +
    '</tr></thead><tbody>' + rows.map(cells => '<tr>' + cells.map(item => '<td' + (Array.isArray(item) ? ' class="numeric"' : '') + '>' + (Array.isArray(item) ? item[0] : item) + '</td>').join('') + '</tr>').join('') + '</tbody></table></div>';
}

function keyCell(value) {
  if (!value) return '—';
  return '<span class="key mono" title="' + escape(value) + '">' + link(explorer + encodeURIComponent(value), short(value)) +
    '<button type="button" class="icon-button" data-copy="' + escape(value) + '" aria-label="Copy address ' + escape(value) + '">' + icon('copy') + '</button></span>';
}

function trackTable(track, info) {
  if (track === 'task') {
    const records = Array.isArray(info.data) ? info.data : info.data?.tasks || [];
    if (!records.length) return empty('No public tasks in this season.');
    return '<div class="table-note">' + records.length + ' shown' + (info.meta?.page?.total ? ' · ' + number.format(info.meta.page.total) + ' published' : '') + '</div>' +
      table(['Task', 'Status', ['Score'], 'Updated'], records.map(record => [
        escape(record.summary?.title || record.task_id), badge(record.status, submissionStatusLabel(record.status)), [amt(record.score)], date(record.updated_at),
      ]));
  }
  const records = info.data?.rows || [];
  if (!records.length) return empty('No published scores in this season.');
  return table(['Rank', 'Submission UID', 'Hotkey', track === 'sim' ? 'Model' : 'Qualification', ['Score']], records.map(row => [
    row.rank ?? '—', row.uid ?? row.miner_uid ?? '—', keyCell(row.hotkey || row.miner?.hotkey),
    track === 'sim' ? escape(row.model?.name || '—') : row.qualified ? badge('Qualified') : '—',
    [track === 'sim' ? pct(row.score?.mean) : row.total_score == null ? '—' : row.total_score + ' / ' + row.planned],
  ]));
}

function submissionSeasons() {
  return getTracks().flatMap(track => track.seasons.map(season => ({ ...season, category: track.name })));
}

function refreshSubmissions(force = false) {
  if (state.submissionsLoading) return;
  const selected = state.submissionSeason;
  const seasons = submissionSeasons().filter(season => !selected || String(season.id) === selected);
  if (!seasons.length) return;
  state.submissionsLoading = true;
  const jobs = [...seasons];
  return (async () => {
    try {
      while (jobs.length && state.page === 'submissions') {
        await Promise.all(jobs.splice(0, 4).map(season =>
          load('submissions-' + season.id, query('/api/submissions', { id: season.id, track: season.track }), force)));
      }
    } finally {
      state.submissionsLoading = false;
      if (state.page === 'submissions') {
        renderSubmissions();
        if (state.submissionSeason !== selected) refreshSubmissions();
      }
    }
  })();
}

function renderSubmissions() {
  const seasons = submissionSeasons();
  const requested = state.submissionSeason;
  const status = $('submission-status').value;
  const search = $('submission-search').value.trim().toLowerCase();
  $('submission-season').innerHTML = '<option value="">All seasons</option>' +
    (requested && !seasons.some(season => String(season.id) === requested) ? '<option selected value="' + requested + '">Competition #' + requested + '</option>' : '') +
    seasons.map(season => '<option value="' + season.id + '"' + (String(season.id) === requested ? ' selected' : '') + '>' +
      escape(season.category + ' · ' + season.label) + '</option>').join('');
  const selected = seasons.filter(season => !requested || String(season.id) === requested);
  const available = selected.filter(season => state.data['submissions-' + season.id]);
  const failed = selected.filter(season => state.errors['submissions-' + season.id]);
  const taskPoolUnavailable = available.some(season => state.data['submissions-' + season.id].taskPoolUnavailable);
  const wallets = new Map(neurons().map(row => [row.hotkey, row.coldkey]));
  const rows = available.flatMap(season => state.data['submissions-' + season.id].data.map(record => ({
    ...record, season, coldkey: wallets.get(record.hotkey),
  })));
  const statuses = [...new Set([status, ...rows.map(row => row.status)].filter(Boolean))].sort();
  $('submission-status').innerHTML = '<option value="">All statuses</option>' + statuses.map(item =>
    '<option value="' + escape(item) + '"' + (item === status ? ' selected' : '') + '>' + escape(submissionStatusLabel(item)) + '</option>').join('');
  const uidQuery = /^(?:#|uid\s*[:#]?\s*)?(\d+)$/i.exec(search);
  const matches = rows.filter(row => (!status || row.status === status) && (!search || (uidQuery
    ? row.uid != null && Number(row.uid) === Number(uidQuery[1])
    : [row.hotkey, row.coldkey, row.taskId, row.model, row.revision].some(value => value?.toLowerCase().includes(search)))));
  matches.sort((a, b) => Date.parse(b.submittedAt || b.updatedAt) - Date.parse(a.submittedAt || a.updatedAt) ||
    (b.recordId ?? 0) - (a.recordId ?? 0));
  const size = 25;
  state.submissionPage = Math.min(state.submissionPage, Math.max(1, Math.ceil(matches.length / size)));
  const start = (state.submissionPage - 1) * size;
  const visible = matches.slice(start, start + size);
  $('submission-meta').textContent = number.format(matches.length) + ' matches · ' + number.format(rows.length) + ' submissions · ' +
    available.length + ' of ' + selected.length + ' seasons loaded' + (state.submissionsLoading ? ' · Loading…' : '');
  const errors = failed.length ? '<div class="notice">Some submission histories could not be refreshed. Use Refresh to retry. ' +
    escape(failed.map(season => season.label).join(', ')) + '</div>' : '';
  const taskPoolNote = taskPoolUnavailable ? '<div class="notice">Showing evaluation status for seasons whose Task Pool results are temporarily unavailable.</div>' :
    selected.some(season => season.track === 'task') ? '<div class="table-note">Task Authoring shows the Task Pool outcome and score when available.</div>' : '';
  const privacy = '<div class="table-note">UIDs reflect the submission record. Coldkeys are matched to the current metagraph. ' +
    'Private egocentric uploads are listed in ' + link('https://shift.openroboto.ai/home', 'OpenRoboto Shift ↗') + ' after sign-in.</div>';
  const output = visible.length ? table(['Season', 'Submission UID', 'Hotkey', 'Current coldkey', 'Submission', 'Status', ['Score'], 'Submitted'], visible.map(row => {
    const task = row.taskId ? link('https://api.openroboto.ai/api/v1/submissions/' + encodeURIComponent(row.taskId), short(row.taskId), 'detail-link mono') : '';
    const model = row.model ? link('https://huggingface.co/' + row.model.split('/').map(encodeURIComponent).join('/'), row.model, 'detail-link') : '';
    return [
      escape(row.season.label), row.uid == null ? '—' : '<strong>#' + escape(row.uid) + '</strong>',
      keyCell(row.hotkey), keyCell(row.coldkey),
      (model || task || '—') + (model && task ? '<small class="detail-label">' + task + '</small>' : ''),
      (row.status ? badge(row.status, submissionStatusLabel(row.status)) : '—') +
        (row.season.track === 'task' && !row.taskStatus ? '<small class="detail-label">Evaluation status</small>' : '') +
        (row.rejection ? '<small class="detail-label submission-reason" title="' + escape(row.rejection) + '">' + escape(row.rejection) + '</small>' : ''),
      [amt(row.score)], date(row.submittedAt || row.updatedAt),
    ];
  })) + pager('submission-page', (start + 1) + '–' + (start + visible.length) + ' of ' + matches.length,
    start > 0, start + size < matches.length) : empty(state.submissionsLoading ? 'Loading public submissions…' :
    state.errors.tracks ? 'The season catalog is unavailable. Use Refresh to retry.' :
    search || status ? 'No submissions match these filters.' : 'No public submissions in this view.');
  $('submission-results').innerHTML = errors + taskPoolNote + privacy + output;
}

const emissionTabs = [['uid', 'By UID'], ['coldkey', 'By coldkey'], ['distributors', 'Distributors & payouts']];

function filteredEmissions() {
  const search = $('uid-search').value.trim().toLowerCase();
  const role = $('role').value;
  const status = $('chain-status').value;
  const positive = $('positive').checked;
  const watched = $('watch-only').checked;
  return neurons().filter(row => {
    const matches = !search || (/^#?\d+$/.test(search)
      ? row.uid === Number(search.replace(/^#/, ''))
      : [row.hotkey, row.coldkey].some(key => key?.toLowerCase().includes(search)));
    return matches && (!role || getRoles(row).includes(role)) && (!status || chainStatus(row) === status) &&
      (!positive || row.emission_tao > 0) &&
      (!watched || state.watch.has(row.hotkey) || state.watch.has(row.coldkey));
  }).sort(byEmission);
}

function groupByColdkey(records) {
  const groups = new Map();
  for (const row of records) {
    const key = row.coldkey || 'unknown-' + row.uid;
    if (!groups.has(key)) groups.set(key, { coldkey: row.coldkey, rows: [], emission: null, weight: null });
    const group = groups.get(key);
    group.rows.push(row);
    if (Number.isFinite(row.emission_tao)) group.emission = (group.emission || 0) + row.emission_tao;
    const weight = state.data.weights?.data?.[row.hotkey];
    if (Number.isFinite(weight)) group.weight = (group.weight || 0) + weight;
  }
  return [...groups.values()].sort((a, b) => (b.emission ?? -1) - (a.emission ?? -1));
}

function watchStar(key) {
  if (!key) return '';
  const watched = state.watch.has(key);
  return '<button class="icon-button star" type="button" data-watch="' + escape(key) + '" aria-pressed="' + watched +
    '" aria-label="' + (watched ? 'Unwatch ' : 'Watch ') + escape(key) + '">' + icon('star') + '</button>';
}

function pager(key, text, hasPrevious, hasNext) {
  return '<div class="pager"><span>' + escape(text) + '</span><div><button class="button" type="button" data-' + key + '="-1"' +
    (hasPrevious ? '' : ' disabled') + '>Previous</button><button class="button" type="button" data-' + key + '="1"' +
    (hasNext ? '' : ' disabled') + '>Next</button></div></div>';
}

function spotNote() {
  const quote = spotQuote();
  if (!quote) return '<div class="table-note">' +
    (state.errors.price ? 'The spot price is unavailable.' : 'Loading the SN80 spot price…') + '</div>';
  const block = Number.isSafeInteger(quote.block) ? ' · Block #' + number.format(quote.block) : '';
  const label = quote.current ? 'Finalized Finney spot price' : 'Last known spot price';
  return '<div class="table-note"><strong>1 α ≈ ' + spotFormat.format(quote.spotPrice) + ' TAO</strong> · ' + label + block +
    ' · ' + escape(quoteDateFormat.format(new Date(quote.capturedAt))) +
    '<br>TAO estimates use this quote before swap fees and price impact. Checked every 7 minutes 30 seconds while visible. ' +
    link('https://subnetalpha.ai/subnet/openroboto/', 'Compare on SubnetAlpha ↗') + '</div>';
}

function renderOwnerCut() {
  const owner = state.data.ownerCut?.data;
  if (!owner) return unavailable('ownerCut', 'Loading the subnet owner allocation…');
  const estimatedTao = taoValue(owner.accruedAlpha);
  return note('ownerCut') + '<div class="table-note"><strong>Subnet owner allocation</strong> · ' + pct(owner.rate) +
    ' · Estimated ' + escape(owner.days) + '-day accrual of ' + amt(owner.accruedAlpha) + ' α' +
    (estimatedTao === null ? '' : ' ≈ ' + amt(estimatedTao) + ' TAO') +
    '<br>Owner coldkey ' + keyCell(owner.coldkey) + ' · Protocol allocation is separate from the owner hotkey’s UID rewards below.</div>';
}

function renderEmissions() {
  $('emission-tabs').innerHTML = switcher(emissionTabs, state.emission, 'emission');
  const distributors = state.emission === 'distributors';
  $('emission-controls').hidden = distributors;
  $('csv').hidden = distributors;
  $('emission-title').textContent = distributors ? 'Distributor wallets and payouts' : state.emission === 'uid' ? 'On-chain distribution' : 'Coldkey distribution';
  $('emission-description').textContent = distributors ? 'Transfer sources verified from published settlement transactions.' : 'Last-epoch rewards with their estimated TAO value.';
  if (distributors) {
    $('emission-results').innerHTML = renderDistributors();
    return;
  }
  const graph = metagraph();
  if (!graph) {
    $('csv').disabled = true;
    $('emission-results').innerHTML = unavailable('metagraph', 'Loading metagraph…');
    return;
  }
  const filtered = filteredEmissions();
  const grouped = state.emission === 'coldkey';
  const rows = grouped ? groupByColdkey(filtered) : filtered;
  const size = 20;
  state.uidPage = Math.max(1, Math.min(state.uidPage, Math.ceil(rows.length / size)));
  const start = (state.uidPage - 1) * size;
  const visible = rows.slice(start, start + size);
  $('csv').disabled = !rows.length;
  const weights = state.data.weights?.data || {};
  const poolTao = economics()?.poolTaoPerBlock;
  const poolNote = Number.isFinite(poolTao) ? '<div class="table-note">At the economics snapshot, the network sent ' + amt(poolTao) +
    ' TAO per block into the SN80 pool.</div>' : '';
  const footnote = '<div class="table-note">Block #' + number.format(graph.block_number) + ' · ' + escape(date(graph.captured_at)) +
    ' · Chain status reflects weight-setting activity. A miner can earn while inactive.' +
    '<br>OpenRoboto weights are validator recommendations. ' + (state.data.weights ? 'Weight feed checked ' + escape(date(state.data.weights.checkedAt)) + '.' : 'Weight feed pending.') + '</div>';
  const output = grouped
    ? table(['Coldkey', 'UIDs', 'Role', 'Chain status', ['Emission (α)'], ['Est. TAO'], ['Backend weight'], 'Watch'], visible.map(row => [
        keyCell(row.coldkey), '<span class="mono">' + row.rows.map(item => '#' + item.uid).join(', ') + '</span>',
        badges(row.rows.flatMap(getRoles)), badges(row.rows.map(chainStatus)),
        [amt(row.emission)], [amt(taoValue(row.emission))], [pct(row.weight)], watchStar(row.coldkey),
      ]))
    : table(['UID', 'Role', 'Chain status', 'Coldkey', 'Hotkey', ['Emission (α)'], ['Est. TAO'], ['Backend weight'], 'Watch'], visible.map(row => [
        '<strong>#' + row.uid + '</strong>', badges(getRoles(row)), badge(chainStatus(row)), keyCell(row.coldkey), keyCell(row.hotkey),
        [amt(row.emission_tao)], [amt(taoValue(row.emission_tao))], [pct(weights[row.hotkey])], watchStar(row.hotkey),
      ]));
  $('emission-results').innerHTML = note('metagraph') + note('economics') + note('weights') +
    ($('role').value === 'Owner' ? renderOwnerCut() : '') + spotNote() + poolNote + footnote +
    (rows.length ? output + pager('uid-page', (start + 1) + '–' + (start + visible.length) + ' of ' + rows.length, start > 0, start + size < rows.length) : empty('No matching entries.'));
}

function currentByHotkey(key) {
  return neurons().find(row => row.hotkey === key);
}

// Finney block 9,019,052. Keys[80], Owner[hotkey], and Emission[80] were verified against archival chain state.
const historicalPools = [
  { uid: 2, hotkey: '5HVjAxFQ36vsNPcAWP5LBefutCtw8ishCCQj6VRfsDvERAZo', coldkey: '5Hh1qJqr17KThtRw7iBD4LMRuoaXFVE5VppbrEPoZMHYewdz', track: 'Real Robot · π0.5', emission: 62.730350233 },
  { uid: 21, hotkey: '5FnDM5Hk5v1J9BW6f7xTNmTCjXmq2V78vfyGkncVB3o9SGBT', coldkey: '5HVjAxFQ36vsNPcAWP5LBefutCtw8ishCCQj6VRfsDvERAZo', track: 'Real Robot · LingBot-VLA', emission: 62.730350233 },
];

function renderHistoricalPools() {
  return '<h3 class="split-heading">Historical distributor UIDs</h3><div class="table-note">Finney block #9,019,052 · ' +
    link('https://api.metagraph.sh/api/v1/blocks/9019052', 'Chain block ↗') + '</div>' +
    table(['Historical UID', 'Prize pool', 'Coldkey', 'Hotkey', ['Epoch emission (α)'], ['Est. TAO'], 'Current UID'], historicalPools.map(pool => {
      const current = currentByHotkey(pool.hotkey);
      return [
        '<strong>#' + pool.uid + '</strong>', escape(pool.track), keyCell(pool.coldkey), keyCell(pool.hotkey),
        [amt(pool.emission)], [amt(taoValue(pool.emission))], current ? '#' + current.uid : metagraph() ? 'Unregistered' : '—',
      ];
    }));
}

function renderDistributors() {
  if (!state.data.settlements) return unavailable('settlements', 'Loading published settlements…');
  const pools = settleRows();
  if (!pools.length) return note('settlements') + empty('OpenRoboto lists no public settlement plans.');
  const groups = new Map();
  for (const pool of pools) {
    for (const transfer of state.data['settlement-' + pool.competition_id]?.transfers || []) {
      const key = transfer.coldkey + ':' + transfer.hotkey;
      if (!groups.has(key)) groups.set(key, { ...transfer, pools: new Set() });
      const group = groups.get(key);
      group.pools.add(pool.competition_id);
      if (new Date(transfer.observedAt) > new Date(group.observedAt)) Object.assign(group, transfer);
    }
  }
  const chainTable = groups.size
    ? table(['Current UID', 'Sending coldkey', 'Staking hotkey', ['Last-epoch emission (α)'], ['Est. TAO'], 'Latest verified transfer'], Array.from(groups.values(), group => {
        const row = currentByHotkey(group.hotkey);
        return [
          row ? '<strong>#' + row.uid + '</strong>' : metagraph() ? 'Unregistered' : '—',
          keyCell(group.coldkey), keyCell(group.hotkey), [amt(row?.emission_tao)], [amt(taoValue(row?.emission_tao))],
          link('https://api.metagraph.sh/api/v1/extrinsics/' + group.hash, amt(group.amount) + ' α ↗', 'detail-link') +
          '<small class="detail-label">' + date(group.observedAt) + ' · Seasons ' + [...group.pools].join(', ') + '</small>',
        ];
      }))
    : empty(pools.some(pool => state.requests['settlement-' + pool.competition_id]) ?
        'Checking settlement transfers against chain records…' : 'No sending wallets could be verified from the published transactions.');
  return note('settlements') + note('metagraph') + note('economics') + spotNote() + chainTable + renderHistoricalPools() + pools.map(pool => {
    const key = 'settlement-' + pool.competition_id;
    const details = state.data[key];
    const plans = details?.data?.plans || [];
    const size = plans.length;
    const results = size ? table(['Recipient UID', 'Recipient coldkey', 'Plan', 'Status', ['Paid (α)'], ['Remaining (α)']], plans.map(plan => {
      const uid = currentByHotkey(plan.recipient_hotkey)?.uid;
      const planType = ({ champion_120d: 'Champion · 120 days', qualified_30d: 'Qualified · 30 days' })[plan.kind] || plan.kind;
      return [
        uid == null ? '—' : '#' + uid, keyCell(plan.recipient_coldkey), escape(planType), badge(plan.status),
        [amt(toAlpha(plan.paid_rao))], [amt(toAlpha(plan.remaining_rao))],
      ];
    })) : unavailable(key, details ? 'No payout plans are listed for this season.' : 'Loading payout plans…');
    return '<h3 class="split-heading">' + escape(pool.season_label) + ' ' + badge(pool.status) + '</h3><div class="table-note">Published pool ' + amt(toAlpha(pool.pool_total_rao)) +
      ' α · ' + link('https://api.openroboto.ai/api/v1/settlements/' + pool.competition_id, 'OpenRoboto settlement ↗') + '</div>' + note(key) + results;
  }).join('');
}

function exportCsv() {
  const grouped = state.emission === 'coldkey';
  const rows = filteredEmissions();
  const weights = state.data.weights?.data || {};
  const quote = spotQuote();
  const priceColumns = ['estimated_tao', 'spot_tao_per_alpha', 'spot_block', 'spot_timestamp'];
  const priceValues = alpha => [taoValue(alpha, quote), quote?.spotPrice, quote?.block, quote?.capturedAt];
  const body = grouped
    ? [['coldkey', 'uids', 'roles', 'chain_status', 'emission_alpha', ...priceColumns, 'backend_weight'],
        ...groupByColdkey(rows).map(row => [row.coldkey, row.rows.map(uid => uid.uid).join(' '),
          [...new Set(row.rows.flatMap(getRoles))].join(' / '), [...new Set(row.rows.map(chainStatus))].join(' / '),
          row.emission, ...priceValues(row.emission), row.weight])]
    : [['uid', 'role', 'chain_status', 'coldkey', 'hotkey', 'emission_alpha', ...priceColumns, 'backend_weight'],
        ...rows.map(row => [row.uid, getRoles(row).join(' / '), chainStatus(row), row.coldkey, row.hotkey,
          row.emission_tao, ...priceValues(row.emission_tao), weights[row.hotkey]])];
  const text = body.map(row => row.map(value => '"' + String(value ?? '').replaceAll('"', '""') + '"').join(',')).join('\r\n');
  const url = URL.createObjectURL(new Blob([text], { type: 'text/csv;charset=utf-8' }));
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = 'sn80-' + state.emission + '-block-' + metagraph().block_number + '.csv';
  anchor.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function activityList(rows) {
  return '<ul class="activity-list">' + rows.map(row => {
    const kind = row.kind || (row.number != null ? 'pulls' : 'commits');
    const summary = row.number != null ? '#' + row.number : row.sha?.slice(0, 8);
    const branches = row.branch || row.branches?.join(', ');
    const style = ({ commits: ['commit', 'violet'], pulls: ['git', 'mint'], issues: ['task', 'amber'],
      releases: ['layers', 'mint'], events: ['refresh', 'violet'] })[kind];
    const label = row.event || ({ pulls: 'Pull request', issues: 'Issue' })[kind];
    const tail = label ? badge(label) + (row.state ? ' ' + badge(row.state) : '') : '';
    return '<li><span class="row-icon" data-color="' + style[1] + '">' + icon(style[0]) + '</span><div>' +
      link(row.url, row.title) + '<small class="activity-meta">' + escape([row.repo, branches, summary, row.author].filter(Boolean).join(' · ')) + '</small></div><div class="activity-tail">' +
      tail + '<small>' + date(row.date) + '</small></div></li>';
  }).join('') + '</ul>';
}

function byActivity(a, b) {
  return Date.parse(b.date) - Date.parse(a.date) || a.url.localeCompare(b.url);
}

function watchWarnings(watch, feed) {
  const messages = [];
  if (['all', 'commits'].includes(feed) && watch.commitsIncomplete) messages.push('Some branch histories are temporarily unavailable.');
  if (['all', 'pulls', 'issues'].includes(feed) && watch.pullsIncomplete) messages.push('Some GitHub issues and pull requests are temporarily unavailable.');
  if (['all', 'events'].includes(feed) && (watch.eventsIncomplete || watch.activityIncomplete)) messages.push('Some public events are temporarily unavailable.');
  if (['all', 'releases'].includes(feed) && watch.releasesIncomplete) messages.push('Some releases are temporarily unavailable.');
  return messages.length ? '<div class="notice">' + messages.join(' ') + '</div>' : '';
}

function gitKey() {
  const { repo, feed, branch, page } = state.git;
  if (!repo || !((feed === 'commits' && branch) || feed === 'pulls')) return 'gitWatch';
  return ['github', repo, feed, feed === 'commits' ? branch : '', page].join(':');
}

function refreshGit(force = false) {
  const { repo, feed, branch, page } = state.git;
  const key = gitKey();
  return key === 'gitWatch' ? load(key, '/api/github-watch', force) :
    load(key, repoFeed(repo, feed, feed === 'commits' ? branch : '', page), force);
}

function renderGitHub() {
  renderAlertControl();
  const { repo, feed, branch, page } = state.git;
  const watch = state.data.gitWatch;
  const repos = watch?.repos || [];
  const repoNames = [...new Set([...repos.map(row => row.name), repo].filter(Boolean))].sort();
  $('repo').innerHTML = '<option value="">All public repositories</option>' +
    repoNames.map(name => '<option' + (name === repo ? ' selected' : '') + '>' + escape(name) + '</option>').join('');
  const repository = repos.find(row => row.name === repo);
  const branches = [...new Set([...(repository?.branches || []), branch].filter(Boolean))].sort();
  $('branch-label').hidden = !repo || !['all', 'commits'].includes(feed);
  $('branch').innerHTML = '<option value="">All branches</option>' +
    branches.map(name => '<option' + (name === branch ? ' selected' : '') + '>' + escape(name) + '</option>').join('');
  $('git-tabs').innerHTML = switcher([['all', 'All activity'], ['commits', 'Commits'], ['pulls', 'Pull requests'],
    ['issues', 'Issues'], ['releases', 'Releases'], ['events', 'Events']], feed, 'feed');
  $('repo-link').href = githubName(repo);
  const key = gitKey();
  const result = state.data[key];
  const branchCount = repos.reduce((sum, item) => sum + item.branches.length, 0);
  const label = repo ? 'openroboto-ai / ' + repo + (branch ? ' / ' + branch : '') :
    (watch ? repos.length + ' public repositories · ' + branchCount + ' branches' : 'All public OpenRoboto repositories');
  $('git-meta').textContent = label + (result?.checkedAt ? ' · Checked ' + date(result.checkedAt) : '');
  if (!result) {
    $('git-results').innerHTML = unavailable(key, 'Loading GitHub activity…');
    return;
  }
  const global = key === 'gitWatch';
  const rows = global ? result.data.filter(row => (!repo || row.repo === repo) &&
    (feed === 'all' || feed === (row.kind || (row.number != null ? 'pulls' : 'commits')))).sort(byActivity) : result.data;
  const pageSize = 20;
  const currentPage = global ? Math.min(page, Math.max(1, Math.ceil(rows.length / pageSize))) : page;
  state.git.page = currentPage;
  const offset = (currentPage - 1) * pageSize;
  const visible = global ? rows.slice(offset, offset + pageSize) : rows;
  const scope = global && ['all', 'events'].includes(feed) ?
    '<div class="table-note">Public events can arrive hours after they happen. Open a push to see its complete commit range.</div>' : '';
  const prLimit = global && ['all', 'pulls', 'issues'].includes(feed) && result.pullsTruncated ?
    '<div class="table-note">Showing the 100 most recently updated issues and pull requests. Open GitHub to browse older items.</div>' : '';
  const historyLimit = result.historyLimited ? '<div class="table-note">Showing recent commits from GitHub’s public feed. ' +
    link(githubName(repo) + '/commits/' + encodeURIComponent(branch), 'Full history on GitHub ↗') + '</div>' : '';
  $('git-results').innerHTML = note(key) + (global ? watchWarnings(result, feed) : '') + scope + prLimit + historyLimit +
    (visible.length ? activityList(visible) : empty('No ' + ({ all: 'activity', pulls: 'pull requests' }[feed] || feed) + ' in this view.')) +
    pager('git-page', 'Page ' + currentPage, currentPage > 1, global ? offset + pageSize < rows.length : result.hasMore);
}

const share = value => Number.isFinite(value) ? (value * 100).toFixed(2) + '%' : '—';
const signedShare = value => Number.isFinite(value) ? (value > 0 ? '+' : '') + (value * 100).toFixed(1) + '%' : '—';
const tao = value => Number.isFinite(value) ? (value >= 100 ? number.format(Math.round(value)) : value.toPrecision(3)) + ' τ' : '—';
const score = value => Number.isFinite(value) ? value.toFixed(4) : '—';

function relative(at) {
  const ms = Date.parse(at) - Date.now();
  if (!Number.isFinite(ms)) return '—';
  const minutes = Math.round(Math.abs(ms) / 60_000);
  const text = minutes < 1 ? 'under a minute' : minutes < 60 ? minutes + ' min' : minutes < 2880 ? Math.round(minutes / 60) + ' h' : Math.round(minutes / 1440) + ' d';
  return ms >= 0 ? 'in ' + text : text + ' ago';
}

function when(at) {
  return '<span title="' + escape(date(at)) + '">' + escape(relative(at)) + '</span>';
}

function roboticsSubnets() { return state.data.robotics?.data?.subnets || []; }

function nextStep(competition) {
  return (competition.schedule || []).filter(step => Date.parse(step.at) > Date.now())
    .sort((a, b) => Date.parse(a.at) - Date.parse(b.at))[0] || null;
}

function healthState(subnet) {
  const failing = subnet.health.filter(source => !source.ok).length;
  return failing === 0 ? 'ok' : failing === subnet.health.length ? 'down' : 'partial';
}

function leadCompetition(subnet) {
  const open = subnet.competitions.filter(item => !['completed', 'archived', 'closed'].includes(String(item.stage || item.status).toLowerCase()));
  return open.find(item => item.champion) || open[0] || subnet.competitions[0] || null;
}

function who(entry) {
  if (!entry) return '—';
  return entry.uid != null ? 'UID ' + escape(entry.uid) : entry.hotkey ? '<span class="mono">' + escape(short(entry.hotkey)) + '</span>' : '—';
}

function subnetCard(subnet, selected) {
  const lead = leadCompetition(subnet);
  const step = lead && nextStep(lead);
  const chain = subnet.chain || {};
  const health = healthState(subnet);
  const others = subnet.competitions.length - (lead ? 1 : 0);
  return '<a class="subnet-card" href="#robotics/' + subnet.netuid + '"' + (selected ? ' aria-current="true"' : '') + '>' +
    '<div class="subnet-card-top"><span class="subnet-id">SN' + subnet.netuid + '</span><strong>' + escape(subnet.name) + '</strong>' +
    '<i class="health-dot ' + health + '" title="' + ({ ok: 'All sources responding', partial: 'Some sources failing', down: 'All sources failing' })[health] + '"></i></div>' +
    (lead ? '<div class="subnet-lead"><span class="subnet-lead-name">' + escape(lead.name) + '</span>' + (lead.stage ? badge(lead.stage) : '') + '</div>' +
      '<dl class="subnet-facts"><div><dt>Champion</dt><dd>' + (lead.champion ? who(lead.champion) + ' · ' + score(lead.champion.score) : 'None yet') + '</dd></div>' +
      '<div><dt>Next step</dt><dd>' + (step ? escape(step.label) + ' ' + when(step.at) : 'None scheduled') + '</dd></div></dl>' +
      (others > 0 ? '<small class="subnet-more">+' + others + ' more listed</small>' : '')
      : '<p class="subnet-lead empty-lead">No competition listed.</p>') +
    '<dl class="subnet-chain"><div><dt>Emission</dt><dd>' + share(chain.emissionShare) + '</dd></div>' +
    '<div><dt>α 1 d</dt><dd class="' + (chain.priceChange1d > 0 ? 'up' : chain.priceChange1d < 0 ? 'down' : '') + '">' + signedShare(chain.priceChange1d) + '</dd></div>' +
    '<div><dt>Register</dt><dd>' + tao(chain.registrationCost) + '</dd></div>' +
    '<div><dt>Earning</dt><dd>' + (chain.earningMiners ?? '—') + ' / ' + (chain.miners ?? '—') + '</dd></div></dl></a>';
}

function eventList(events) {
  if (!events.length) return empty('No events in this view yet. Events appear as the snapshots change.');
  return '<ul class="activity-list event-list">' + events.map(event => '<li><span class="severity ' + escape(event.severity) + '" title="' +
    escape(event.severity === 'alert' ? 'Alert · sent to Telegram' : 'Notice') + '"></span><div>' +
    (event.url ? link(event.url, event.title) : '<strong>' + escape(event.title) + '</strong>') +
    '<small class="activity-meta">' + escape([event.netuid ? 'SN' + event.netuid + ' ' + event.subnet : event.subnet, event.detail].filter(Boolean).join(' · ')) +
    '</small></div><div class="activity-tail">' + badge(event.kind) + '<small>' + when(event.at) + '</small></div></li>').join('') + '</ul>';
}

function renderRoboticsEvents() {
  const feed = state.data.roboticsEvents;
  const filters = [['all', 'All'], ['alert', 'Alerts'], ['champion', 'Champions'], ['stage', 'Stages'], ['deadline', 'Deadlines'], ['chain', 'Chain'], ['source', 'Sources']];
  $('robotics-event-filter').innerHTML = filters.map(([id, label]) => '<button type="button" data-robotics-filter="' + id + '" aria-pressed="' +
    (id === state.robotics.filter) + '">' + label + '</button>').join('');
  if (!feed) {
    $('robotics-events').innerHTML = unavailable('roboticsEvents', 'Loading events…');
    return;
  }
  const filter = state.robotics.filter;
  const rows = (feed.data || []).filter(event => filter === 'all' || (filter === 'alert' ? event.severity === 'alert' :
    filter === 'stage' ? ['stage', 'competition'].includes(event.kind) : event.kind === filter)).slice(0, 40);
  $('robotics-events').innerHTML = note('roboticsEvents') + (feed.note ? '<div class="table-note">' + escape(feed.note) + '</div>' : '') +
    (feed.baseline ? '<div class="table-note">The first snapshot set the baseline. Changes from the next build onwards are listed here.</div>' : '') +
    eventList(rows);
}

function renderDeadlines(subnets) {
  const steps = subnets.flatMap(subnet => subnet.competitions.map(competition => ({ subnet, competition, step: nextStep(competition) })))
    .filter(item => item.step).sort((a, b) => Date.parse(a.step.at) - Date.parse(b.step.at));
  $('robotics-deadlines').innerHTML = steps.length ? '<ul class="activity-list">' + steps.map(({ subnet, competition, step }) => {
    const soon = Date.parse(step.at) - Date.now() <= 24 * 3600_000;
    return '<li><span class="emission-rank">SN' + subnet.netuid + '</span><div>' + link(competition.url, competition.name) +
      '<small class="activity-meta">' + escape(subnet.name + ' · ' + step.label) + '</small></div><div class="activity-tail">' +
      (soon ? badge('Within 24 h', 'Within 24 h') : '') + '<small><strong>' + escape(relative(step.at)) + '</strong></small><small>' + date(step.at) + '</small></div></li>';
  }).join('') + '</ul>' : empty(subnets.length ? 'No upcoming steps are published.' : 'Loading schedules…');
}

function competitionBlock(competition) {
  const schedule = competition.schedule || [];
  const finished = schedule.length && schedule.every(step => Date.parse(step.at) <= Date.now());
  // A finished competition only needs its end date; its full timeline stays one click away.
  const steps = schedule.map(step => {
    const past = Date.parse(step.at) <= Date.now();
    return '<li class="' + (past ? 'past' : '') + '"><span>' + escape(step.label) + '</span><span>' + date(step.at) + ' · ' + escape(relative(step.at)) + '</span></li>';
  }).join('');
  const leaders = competition.leaders?.length ? table(['Rank', 'UID', 'Hotkey', ['Score'], 'Detail'], competition.leaders.map(row => [
    row.rank ?? '—', row.uid == null ? '—' : '<strong>#' + escape(row.uid) + '</strong>', keyCell(row.hotkey), [score(row.score)], escape(row.detail || ''),
  ])) : empty(competition.champion ? 'Only the champion is published.' : 'No public standings yet.');
  const timeline = !steps ? '' : finished
    ? '<details class="schedule-details"><summary>Ended ' + date(schedule.at(-1).at) + ' · ' + escape(relative(schedule.at(-1).at)) +
      ' · show timeline</summary><ul class="schedule-list">' + steps + '</ul></details>'
    : '<ul class="schedule-list">' + steps + '</ul>';
  // Sources often keep the status "active" through every stage, so it is shown only when it says something else.
  const status = competition.status && competition.status !== competition.stage && competition.status !== 'active';
  return '<h3 class="split-heading">' + link(competition.url, competition.name) + ' ' + (competition.stage ? badge(competition.stage) : '') +
    (status ? ' ' + badge(competition.status) : '') + '</h3>' +
    '<div class="table-note">' + escape([competition.kind, competition.entries != null ? number.format(competition.entries) + ' entries' : null].filter(Boolean).join(' · ')) +
    (competition.champion ? ' · <strong>Champion ' + who(competition.champion) + '</strong> · score ' + score(competition.champion.score) +
      (competition.champion.since ? ' · since ' + escape(competition.champion.since) : '') : '') +
    (competition.note ? '<br>' + escape(competition.note) : '') + '</div>' +
    timeline + leaders;
}

function renderSubnetDetail(subnet) {
  const chain = subnet.chain || {};
  const facts = [
    ['Alpha price', Number.isFinite(chain.price) ? spotFormat.format(chain.price) + ' τ' : '—', '1 d ' + signedShare(chain.priceChange1d) + ' · 7 d ' + signedShare(chain.priceChange7d)],
    ['Emission share', share(chain.emissionShare), Number.isFinite(chain.taoPerBlock) ? chain.taoPerBlock.toPrecision(3) + ' τ per block into the pool' : ''],
    ['Registration', tao(chain.registrationCost), chain.registrationAllowed === false ? 'Closed' : Number.isFinite(chain.openSlots) ? chain.openSlots + ' open slots' : ''],
    ['Miners earning', (chain.earningMiners ?? '—') + ' of ' + (chain.miners ?? '—'), (chain.earningColdkeys ?? '—') + ' coldkeys · ' + (chain.validators ?? '—') + ' validators'],
  ];
  const sources = table(['Source', 'Status', ['Latency'], 'Detail'], subnet.health.map(source => [
    escape(source.name), badge(source.ok ? 'Responding' : 'Failing'), [source.latencyMs == null ? '—' : number.format(source.latencyMs) + ' ms'],
    escape(source.ok ? '' : (source.error || '') + (source.failingSince ? ' Failing since ' + date(source.failingSince) + '.' : '')),
  ]));
  const miners = chain.topMiners?.length ? table(['UID', 'Hotkey', 'Coldkey', ['Emission (α)']], chain.topMiners.map(row => [
    '<strong>#' + row.uid + '</strong>', keyCell(row.hotkey), keyCell(row.coldkey), [amt(row.emission)],
  ])) : empty('No miner earned emission in the last epoch.');
  const operators = chain.topOperators?.length ? table(['Coldkey', 'UIDs', ['Emission (α)'], ['Share of miner emission']], chain.topOperators.map(row => [
    keyCell(row.coldkey), '<span class="mono">' + row.uids.map(uid => '#' + uid).join(', ') + '</span>', [amt(row.emission)], [share(row.share)],
  ])) : '';
  $('subnet-detail').innerHTML = '<div class="panel-heading"><div><h2>SN' + subnet.netuid + ' · ' + escape(subnet.name) + '</h2><p>' + escape(subnet.focus) +
    '</p></div><div class="panel-actions">' + link('https://taostats.io/subnets/' + subnet.netuid, 'Taostats ↗', 'button') + link(subnet.site, 'Official site ↗', 'button') + '</div></div>' +
    (subnet.staleCompetitions ? '<div class="notice">The competition source is failing. Showing the last good snapshot.</div>' : '') +
    (subnet.staleChain ? '<div class="notice">Chain sources are failing. Showing the last good chain snapshot.</div>' : '') +
    (subnet.staleEconomy ? '<div class="notice">Chain economics is failing. Price, emission share and registration are the last known values.</div>' : '') +
    (subnet.note ? '<div class="table-note">' + escape(subnet.note) + '</div>' : '') +
    '<div class="detail-facts">' + facts.map(([label, value, sub]) => '<div><span>' + label + '</span><strong>' + value + '</strong><small>' + escape(sub) + '</small></div>').join('') + '</div>' +
    (subnet.competitions.length ? subnet.competitions.map(competitionBlock).join('') : empty('This subnet lists no competitions right now.')) +
    '<h3 class="split-heading">Top earning miners</h3><div class="table-note">Last-epoch emission from the metagraph' +
    (chain.capturedAt ? ' · block #' + number.format(chain.block) + ' · ' + date(chain.capturedAt) : '') + '. Validators and the burn UID are excluded.</div>' + miners +
    (operators ? '<h3 class="split-heading">Top operators</h3><div class="table-note">Miner emission summed per coldkey: one operator often runs several UIDs.</div>' + operators : '') +
    '<h3 class="split-heading">Sources</h3>' + sources;
}

function renderRobotics() {
  const feed = state.data.robotics;
  const subnets = roboticsSubnets();
  // Keep a subnet chosen in the URL until the snapshot arrives.
  if (subnets.length && !subnets.some(subnet => subnet.netuid === state.robotics.netuid)) state.robotics.netuid = subnets[0].netuid;
  const age = feed?.checkedAt ? Date.now() - Date.parse(feed.checkedAt) : null;
  $('robotics-meta').innerHTML = !feed ? escape(state.errors.robotics || 'Loading the robotics snapshot…') :
    'Snapshot ' + date(feed.checkedAt) + ' (' + escape(relative(feed.checkedAt)) + ') · ' +
    (document.documentElement.hasAttribute('data-static-host') ? 'Taken by the Pages build about every 5 minutes; GitHub can delay scheduled runs.' : 'Read live by this server every 5 minutes.') +
    (age > 30 * 60_000 ? ' <strong class="stale-text">This snapshot is over 30 minutes old.</strong>' : '');
  $('subnet-grid').innerHTML = subnets.map(subnet => subnetCard(subnet, subnet.netuid === state.robotics.netuid)).join('') ||
    (feed ? empty('No robotics subnets in this snapshot.') : '');
  renderRoboticsEvents();
  renderDeadlines(subnets);
  const selected = subnets.find(subnet => subnet.netuid === state.robotics.netuid);
  $('subnet-detail').hidden = !selected;
  if (selected) renderSubnetDetail(selected);
}

function render() {
  const status = $('source-status');
  const keys = ['metagraph', 'tracks', 'gitWatch'];
  const watch = state.data.gitWatch;
  const failed = keys.some(key => state.errors[key]) || (watch && watchWarnings(watch, 'all') !== '');
  const loaded = keys.every(key => state.data[key]);
  status.className = 'source-status' + (failed ? ' partial' : loaded ? ' live' : '');
  status.innerHTML = '<i></i>' + (failed ? 'Source delayed' : loaded ? 'Sources connected' : 'Connecting');
  $('refresh').disabled = Boolean(state.refreshing);
  if (state.page === 'overview') renderOverview();
  if (state.page === 'tracks') renderTracks();
  if (state.page === 'submissions') renderSubmissions();
  if (state.page === 'emissions') renderEmissions();
  if (state.page === 'github') renderGitHub();
  if (state.page === 'robotics') renderRobotics();
}

let toastTimer;
function announce(message) {
  clearTimeout(toastTimer);
  $('toast').hidden = false;
  $('toast').textContent = message;
  toastTimer = setTimeout(() => { $('toast').hidden = true; }, 2600);
}

let lastFullRefresh = 0;
async function refresh(force = false, full = true) {
  if (state.refreshing) return;
  state.refreshing = true;
  render();
  const jobs = [load('metagraph', '/api/metagraph', force), load('economics', '/api/economics', force)];
  if (full) {
    lastFullRefresh = Date.now();
    jobs.push(
      load('tracks', '/api/tracks', force).then(() => {
        if (state.page === 'tracks') refreshTrackDetail(force);
        if (state.page === 'submissions') refreshSubmissions(force);
      }),
      load('weights', '/api/weights', force),
      load('robotics', '/api/robotics', force),
      load('roboticsEvents', '/api/robotics-events', force),
      load('ownerCut', '/api/owner-cut', force),
      load('settlements', '/api/settlements', force).then(() => Promise.all(settleRows().map(pool => {
        const id = pool.competition_id;
        return load('settlement-' + id, query('/api/settlement', { id }), force);
      }))),
    );
  }
  try { await Promise.all(jobs); }
  finally { state.refreshing = false; render(); }
}

let lastGithubRefresh = 0;
let githubRefreshTimer;
let alertPreference = null;
let alertWorker;

function readAlertPreference() {
  try { return JSON.parse(localStorage.getItem(ALERT_PREFERENCE) || 'null'); }
  catch { return alertPreference; }
}

function saveAlertPreference(preference) {
  alertPreference = preference;
  try {
    if (preference) localStorage.setItem(ALERT_PREFERENCE, JSON.stringify(preference));
    else localStorage.removeItem(ALERT_PREFERENCE);
  } catch { /* Keep the browser session preference when storage is disabled. */ }
}

function alertsEnabled() {
  return 'Notification' in window && Notification.permission === 'granted' && Boolean(readAlertPreference()?.enabledAt);
}

function renderAlertControl() {
  const button = $('desktop-alerts');
  const message = $('desktop-alert-status');
  const enabled = alertsEnabled();
  button.textContent = enabled ? 'Disable desktop alerts' : 'Enable desktop alerts';
  button.setAttribute('aria-pressed', String(enabled));
  button.disabled = !('Notification' in window) || !window.isSecureContext;
  message.textContent = button.disabled ? 'Desktop alerts are unavailable in this browser.' :
    Notification.permission === 'denied' ? 'Allow notifications in your browser’s site settings.' :
    enabled ? 'Alerts run while this tab is open.' : '';
}

async function showGithubAlert(title, body) {
  const url = new URL('./#github', import.meta.url).href;
  if ('serviceWorker' in navigator) {
    try {
      alertWorker ||= navigator.serviceWorker.register(new URL('./sw.js', import.meta.url))
        .then(() => navigator.serviceWorker.ready);
      const registration = await alertWorker;
      await registration.showNotification(title, { body, tag: 'sn80-github', data: { url } });
      return;
    } catch { alertWorker = null; }
  }
  const notification = new Notification(title, { body, tag: 'sn80-github' });
  notification.onclick = () => { window.focus(); location.hash = 'github'; notification.close(); };
}

function checkGithubAlerts(feed) {
  if (!feed || feed.stale || !alertsEnabled()) return;
  async function check() {
    const preference = readAlertPreference();
    if (!preference?.enabledAt) return;
    const seen = new Set(preference.seen || []);
    const updates = [];
    for (const row of feed.data) {
      const id = alertIdentity(row);
      if (!seen.has(id) && Date.parse(row.date) >= preference.enabledAt) updates.push(row);
      seen.add(id);
    }
    if (updates.length) {
      updates.sort(byActivity);
      const latest = updates[0];
      await showGithubAlert(updates.length === 1 ? 'New OpenRoboto GitHub update' :
        updates.length + ' OpenRoboto GitHub updates', latest.repo + ' · ' + latest.title);
    }
    if (readAlertPreference()?.enabledAt === preference.enabledAt) {
      saveAlertPreference({ ...preference, seen: [...seen].slice(-3000) });
    }
  }
  const task = navigator.locks?.request('sn80-github-alerts', check) || check();
  task.catch(() => { $('desktop-alert-status').textContent = 'The browser could not display a desktop alert.'; });
}

function refreshGithubActivity(force = false) {
  lastGithubRefresh = Date.now();
  clearTimeout(githubRefreshTimer);
  githubRefreshTimer = setTimeout(pollGithub, GITHUB_REFRESH_MS);
  const jobs = [load('gitWatch', '/api/github-watch', force).then(checkGithubAlerts)];
  if (state.page === 'github' && gitKey() !== 'gitWatch') jobs.push(refreshGit(force));
  return Promise.all(jobs);
}

function pollGithub() {
  if (document.hidden && !alertsEnabled()) return;
  const remaining = GITHUB_REFRESH_MS - (Date.now() - lastGithubRefresh);
  if (remaining <= 0) {
    refreshGithubActivity(true);
  } else {
    clearTimeout(githubRefreshTimer);
    githubRefreshTimer = setTimeout(pollGithub, remaining);
  }
}

let lastPriceRefresh = 0;
let priceRefreshTimer;
function refreshPrice(force = false) {
  lastPriceRefresh = Date.now();
  clearTimeout(priceRefreshTimer);
  priceRefreshTimer = setTimeout(pollPrice, PRICE_REFRESH_MS);
  load('price', '/api/price', force);
}

function pollPrice() {
  if (!document.hidden) refreshPrice(true);
}

for (const element of document.querySelectorAll('[data-icon]')) element.innerHTML = icon(element.dataset.icon);
window.addEventListener('hashchange', setPage);
$('refresh').addEventListener('click', () => {
  refresh(true);
  refreshPrice(true);
  refreshGithubActivity(true);
});
$('csv').addEventListener('click', exportCsv);
$('desktop-alerts').addEventListener('click', async () => {
  if (alertsEnabled()) {
    saveAlertPreference(null);
  } else if (await Notification.requestPermission() === 'granted') {
    saveAlertPreference({ enabledAt: Date.now(), seen: (state.data.gitWatch?.data || []).map(alertIdentity) });
    refreshGithubActivity(true);
  }
  renderAlertControl();
});
window.addEventListener('storage', event => {
  if (event.key === ALERT_PREFERENCE && state.page === 'github') renderAlertControl();
});
for (const id of ['uid-search', 'role', 'chain-status', 'positive', 'watch-only']) {
  $(id).addEventListener('input', () => { state.uidPage = 1; renderEmissions(); });
}
$('repo').addEventListener('change', event => {
  Object.assign(state.git, { repo: event.target.value, branch: '', page: 1 });
  renderGitHub();
  refreshGit();
});
$('branch').addEventListener('change', event => {
  Object.assign(state.git, { branch: event.target.value, feed: 'commits', page: 1 });
  renderGitHub();
  refreshGit();
});
$('track-detail').addEventListener('change', event => {
  if (event.target.id !== 'season-select') return;
  state.season = Number(event.target.value);
  renderTracks();
  refreshTrackDetail();
});
$('submission-season').addEventListener('change', event => {
  location.hash = 'submissions' + (event.target.value ? '/' + event.target.value : '');
});
for (const id of ['submission-search', 'submission-status']) {
  $(id).addEventListener('input', () => { state.submissionPage = 1; renderSubmissions(); });
}
document.addEventListener('click', async event => {
  const button = event.target.closest('button');
  if (!button) return;
  const { emission, uidPage, copy, watch, feed, gitPage, submissionPage, roboticsFilter } = button.dataset;
  if (roboticsFilter) {
    state.robotics.filter = roboticsFilter;
    renderRobotics();
    document.querySelector('[data-robotics-filter="' + roboticsFilter + '"]')?.focus();
  }
  if (submissionPage) {
    state.submissionPage += Number(submissionPage);
    renderSubmissions();
    (document.querySelector('[data-submission-page="' + submissionPage + '"]:enabled') ||
      $('submission-results').querySelector('.table-wrap'))?.focus();
  }
  if (emission) {
    Object.assign(state, { emission, uidPage: 1 });
    renderEmissions();
    document.querySelector('[data-emission="' + emission + '"]').focus();
  }
  if (uidPage) {
    state.uidPage += Number(uidPage);
    renderEmissions();
    (document.querySelector('[data-uid-page="' + uidPage + '"]:enabled') || document.querySelector('.table-wrap'))?.focus();
  }
  if (copy) {
    try { await navigator.clipboard.writeText(copy); announce('Address copied'); }
    catch { announce('Copy unavailable. Address is in the link.'); }
  }
  if (watch) {
    if (state.watch.has(watch)) state.watch.delete(watch);
    else state.watch.add(watch);
    try { localStorage.setItem('sn80-watchlist', JSON.stringify([...state.watch])); } catch { /* In-memory watchlist remains available. */ }
    renderEmissions();
    document.querySelector('[data-watch="' + CSS.escape(watch) + '"]')?.focus();
    announce(state.watch.has(watch) ? 'Added to watchlist' : 'Removed from watchlist');
  }
  if (feed) {
    Object.assign(state.git, { feed, branch: feed === 'commits' ? state.git.branch : '', page: 1 });
    renderGitHub();
    document.querySelector('[data-feed="' + feed + '"]').focus();
    refreshGit();
  }
  if (gitPage) {
    state.git.page += Number(gitPage);
    renderGitHub();
    refreshGit();
  }
});

setPage();
refresh();
refreshPrice();
refreshGithubActivity();
function poll() {
  if (!document.hidden) refresh(true, Date.now() - lastFullRefresh >= 300000);
}
setInterval(poll, 60000);
document.addEventListener('visibilitychange', () => {
  if (Date.now() - lastFullRefresh >= 300000) poll();
  if (Date.now() - lastPriceRefresh >= PRICE_REFRESH_MS) pollPrice();
  pollGithub();
});
