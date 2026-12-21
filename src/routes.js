// API routes. On GitHub Pages the browser runs these same routes (pages-api.js) for sources that allow it,
// and reads the build's snapshots for the rest.
const { readOrg } = createGitHubReader(github);

function apiRoute(url) {
  const params = url.searchParams;
  const integer = /^[1-9]\d{0,6}$/;
  const id = params.get('id') || '';
  const netuid = Number(params.get('netuid'));
  const known = Boolean(subnetByNetuid(netuid));
  switch (url.pathname) {
    case '/api/overview': return [300, readOverview];
    // Live chain figures for every subnet; the page polls this between build snapshots.
    case '/api/chain': return params.has('netuid') ? (known ? [0, () => readChainLive(netuid)] : null) : [0, readChainLive];
    // The build records events and Discord announcements; a live server only serves the published copies.
    case '/api/events': return [300, async () => ({ data: [], note: 'Events are recorded by the Pages build.' })];
    case '/api/history-events': return [300, readPublishedHistoryEvents];
    case '/api/subnet-history': return known ? [900, () => readSubnetHistory(netuid)] : null;
    case '/api/discord': return [300, async () => ({ data: {}, note: 'Announcements are collected by the Pages build.' })];
    case '/api/metagraph': return known ? [60, () => readMetagraph(netuid)] : null;
    case '/api/economics': return known ? [60, () => readEconomics(netuid)] : null;
    case '/api/price': return known ? [30, () => readPrice(netuid)] : null;
    case '/api/owner-cut': return known ? [300, () => readOwnerCut(netuid)] : null;
    case '/api/details': return known && subnetByNetuid(netuid).details ? [300, () => readDetails(netuid)] : null;
    case '/api/github': {
      const org = SUBNETS.find(subnet => subnet.github === params.get('org'))?.github;
      return org ? [600, () => readOrg(org, SUBNETS.find(subnet => subnet.github === org)?.githubPrefix)] : null;
    }
    case '/api/sn80/tracks': return [300, readOpenRobotoTracks];
    case '/api/sn80/weights': return [300, readOpenRobotoWeights];
    case '/api/sn80/settlements': return [300, async () => (await openRoboto('/api/v1/settlements?limit=100')).data];
    case '/api/sn80/settlement': return integer.test(id) ? [300, () => readOpenRobotoSettlement(id)] : null;
    case '/api/sn80/submissions': return integer.test(id) ? [300, () => readOpenRobotoSubmissions(id, params.get('track'))] : null;
    case '/api/sn80/leaderboard': {
      const track = params.get('track');
      return integer.test(id) && ['sim', 'real', 'task'].includes(track) ? [300, () => readOpenRobotoLeaderboard(id, track)] : null;
    }
    default: return null;
  }
}

export default {
  async fetch(request) {
    if (request.method !== 'GET' && request.method !== 'HEAD') return new Response('Method not allowed', { status: 405 });
    const url = new URL(request.url);
    if (url.pathname.startsWith('/api/')) {
      const route = apiRoute(url);
      return route ? cachedResponse(request, ...route) : Response.json({ error: 'Endpoint not found.' }, { status: 404 });
    }
    const asset = assets[url.pathname === '/' ? '/index.html' : url.pathname];
    if (!asset) return new Response('Not found', { status: 404 });
    return new Response(request.method === 'HEAD' ? null : asset.body, {
      headers: { 'Content-Type': asset.type, 'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'no-cache' },
    });
  },
};
