// Page state and data loading. On GitHub Pages ("static host"), sources that block browsers come from the
// build's published snapshots; sources that allow browsers are read live through pages-api.js.
import { escape, empty } from './ui.js';
import { githubSnapshotName, SUBNETS } from './subnets.js';

export const STATIC = document.documentElement.hasAttribute('data-static-host');

function readWatchlist() {
  try {
    const saved = JSON.parse(localStorage.getItem('robotics-watchlist') || localStorage.getItem('sn80-watchlist') || '[]');
    return new Set(Array.isArray(saved) ? saved.filter(key => typeof key === 'string') : []);
  } catch { return new Set(); }
}

export const state = { data: {}, errors: {}, requests: {}, watch: readWatchlist(), route: { page: 'overview' } };

export function saveWatchlist() {
  try { localStorage.setItem('robotics-watchlist', JSON.stringify([...state.watch])); } catch { /* The in-memory watchlist still works. */ }
}

let renderer = () => {};
export function setRenderer(fn) { renderer = fn; }
export function render() { renderer(); }

const SNAPSHOTS = {
  '/api/overview': 'overview', '/api/events': 'events', '/api/history-events': 'history-events',
  '/api/discord': 'discord', '/api/sn80/weights': 'sn80-weights',
  ...Object.fromEntries(SUBNETS.map(subnet => ['/api/github?org=' + encodeURIComponent(subnet.github), githubSnapshotName(subnet.github)])),
  ...Object.fromEntries(SUBNETS.filter(subnet => subnet.details).map(subnet => ['/api/details?netuid=' + subnet.netuid, 'details-' + subnet.netuid])),
};

let pagesApi;
async function respond(path) {
  // The live overview also reads historical prices and can wait on two archive providers.
  const options = { cache: 'no-cache', signal: AbortSignal.timeout(path === '/api/overview' ? 180000 : path.startsWith('/api/chain') ? 90000 : 23000) };
  if (!STATIC) return fetch(path, options);
  const snapshot = SNAPSHOTS[path];
  if (snapshot) {
    const url = new URL('../api-data/' + snapshot + '.json', import.meta.url);
    url.searchParams.set('refresh', String(Math.floor(Date.now() / 60_000)));
    try {
      const response = await fetch(url, { ...options, signal: AbortSignal.timeout(8000) });
      if (response.ok) return response;
    } catch { /* Reported below. */ }
    return Response.json({ error: 'The published snapshot is unavailable.' }, { status: 503 });
  }
  pagesApi ||= import('../pages-api.js').then(module => module.default);
  return (await pagesApi).fetch(new Request(new URL(path, location.origin), options));
}

export async function load(key, path, force = false) {
  if (state.requests[key]) return state.requests[key];
  if (!force && state.data[key]) return Promise.resolve(state.data[key]);
  state.requests[key] = (async () => {
    try {
      const response = await respond(path);
      const data = await response.json();
      if (!response.ok) throw new Error((data.error || 'Source unavailable.'));
      const previous = state.data[key];
      if (previous?.data?.source === 'finney' && (data.data?.source === 'indexed' ||
          data.data?.block < previous.data.block)) {
        state.errors[key] = 'Waiting for the latest finalized block.';
        return previous;
      }
      state.data[key] = data;
      if (data.stale) state.errors[key] = data.warning || 'Source delayed. Showing the last good data.';
      else delete state.errors[key];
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

export function unavailable(key, phrase = 'Loading…') {
  return empty(state.errors[key] || phrase);
}

export function note(key) {
  if (!state.errors[key] || !state.data[key]) return '';
  return '<div class="notice">' + escape(state.errors[key]) + ' Showing the last response.</div>';
}

export function overview() { return state.data.overview?.data?.subnets || []; }
export function overviewOf(netuid) { return overview().find(subnet => subnet.netuid === netuid) || null; }

// Chain figures for a subnet: the live reading the page polls (/api/chain) when it has one, else the build snapshot's.
export function chainOf(netuid) {
  const feed = state.data[chainKey(netuid)];
  const live = feed?.data?.subnets?.[netuid];
  const snapshot = overviewOf(netuid)?.chain;
  if (!live) return snapshot || {};
  // The live poll reads only current prices; the past prices come from the build, which reads an archive node.
  const dayAgo = live.priceDayAgo ?? snapshot?.priceDayAgo;
  const weekAgo = live.priceWeekAgo ?? snapshot?.priceWeekAgo;
  const change = past => live.price && past ? live.price / past - 1 : null;
  return { ...live, priceDayAgo: dayAgo ?? null, priceWeekAgo: weekAgo ?? null,
    priceChange1d: live.priceChange1d ?? change(dayAgo), priceChange7d: live.priceChange7d ?? change(weekAgo) };
}

function chainKey(netuid) {
  return state.route.page === 'subnet' && state.data['chain-' + netuid] ? 'chain-' + netuid : 'chain';
}

export function graphOf(netuid) {
  return state.data['chain-' + netuid]?.data?.metagraph;
}

export function chainIsLive(netuid = state.route.netuid) {
  const key = chainKey(netuid);
  const feed = state.data[key];
  if (feed?.data?.source !== 'finney' || state.errors[key] || Date.now() - Date.parse(feed.data.economicsAt) > 60_000) return false;
  const rows = netuid ? [feed.data?.subnets?.[netuid]] : Object.values(feed.data?.subnets || {});
  return rows.length > 0 && rows.every(row => row && !row.missing?.length);
}
