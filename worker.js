const OPENROBOTO = 'https://api.openroboto.ai';
const CHAIN = 'https://api.metagraph.sh/api/v1';
const METAGRAPH = CHAIN + '/subnets/80/metagraph';
const FINNEY_RPC = 'https://lite.chain.opentensor.ai';
const FALLBACK_FINNEY_RPC = 'https://bittensor-finney.api.onfinality.io/public';
const ALPHA_PRECOMPILE = '0x0000000000000000000000000000000000000808';
// ABI selector for getAlphaPrice(uint16), followed by the subnet ID as a 32-byte ABI argument.
const SN80_PRICE_CALL = '0x69e38bc3' + (80).toString(16).padStart(64, '0');
const GITHUB = 'https://api.github.com';
const ORG = 'openroboto-ai';
const GITHUB_CACHE_SECONDS = 450;
const memory = new Map();

class SourceError extends Error {
  constructor(service, response) {
    const reset = Number(response.headers.get('x-ratelimit-reset'));
    const limited = response.status === 429 || response.headers.get('x-ratelimit-remaining') === '0';
    super(limited ? service + ' rate limit reached.' : service + ' returned HTTP ' + response.status + '.');
    this.retryAt = limited && reset ? reset * 1000 : null;
    this.status = limited ? 429 : 502;
  }
}

async function upstream(url, service, headers = {}) {
  const response = await fetch(url, {
    headers: { Accept: 'application/json', 'User-Agent': 'OpenRoboto-Monitor/1.0', ...headers },
    signal: AbortSignal.timeout(10000),
  });
  if (!response.ok) throw new SourceError(service, response);
  return {
    data: await response.json(),
    hasMore: /rel="next"/.test(response.headers.get('link') || ''),
  };
}

function openRoboto(path, headers) {
  return upstream(OPENROBOTO + path, 'OpenRoboto', headers);
}

function github(path) {
  return upstream(GITHUB + path, 'GitHub', { 'X-GitHub-Api-Version': '2022-11-28' });
}

async function finneyRpc(endpoint, method, params) {
  const response = await fetch(endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'User-Agent': 'OpenRoboto-Monitor/1.0' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
    signal: AbortSignal.timeout(4000),
  });
  if (!response.ok) throw new SourceError('Finney RPC', response);
  const { result, error } = await response.json();
  if (error || result == null) throw new Error('Finney RPC returned no result for ' + method + '.');
  return result;
}

async function finalizedPrice(endpoint) {
  const block = await finneyRpc(endpoint, 'eth_getBlockByNumber', ['finalized', false]);
  const blockNumber = Number(block.number);
  const time = Number(block.timestamp) * 1000;
  const age = Date.now() - time;
  if (!Number.isSafeInteger(blockNumber) || blockNumber <= 0 || !Number.isFinite(age) || age < -30000 || age > 120000) {
    throw new Error('Finney returned an outdated or invalid finalized block.');
  }
  const raw = await finneyRpc(endpoint, 'eth_call', [{ to: ALPHA_PRECOMPILE, data: SN80_PRICE_CALL }, block.number]);
  if (typeof raw !== 'string' || !/^0x[a-f0-9]{64}$/i.test(raw)) throw new Error('Finney returned an invalid alpha price.');
  const spotPrice = Number(BigInt(raw)) / 1e18;
  if (spotPrice <= 0) throw new Error('SN80 has no positive spot price at this block.');
  return { data: { spotPrice, block: blockNumber, capturedAt: new Date(time).toISOString() } };
}

async function readPrice() {
  try {
    return await finalizedPrice(FINNEY_RPC);
  } catch {
    return finalizedPrice(FALLBACK_FINNEY_RPC);
  }
}

async function readEconomics() {
  const { data } = (await upstream(CHAIN + '/economics?netuid=80&limit=1', 'Metagraphed')).data;
  const subnet = data.subnets.find(row => row.netuid === 80);
  if (!subnet) throw new Error('SN80 economics are unavailable.');
  return {
    data: {
      spotPrice: subnet.spot_price_tao,
      poolTaoPerBlock: subnet.tao_in_emission_tao,
      ownerHotkey: subnet.owner_hotkey,
      capturedAt: data.captured_at,
      block: subnet.block,
    },
  };
}

async function readOwnerCut() {
  const { data } = (await upstream(CHAIN + '/subnets/80/owner-cut', 'Metagraphed')).data;
  return {
    data: {
      hotkey: data.owner_hotkey,
      coldkey: data.owner_coldkey,
      days: data.window_days,
      rate: data.accrual?.owner_cut,
      accruedAlpha: data.accrual?.alpha,
    },
  };
}

async function readTracks() {
  const [competitions, ego] = await Promise.all([
    openRoboto('/api/v1/competitions?include_archived=true&include_task=true'),
    openRoboto('/api/v1/competitions/5').catch(() => null),
  ]);
  const rows = competitions.data.data;
  const list = ego?.data.data && !rows.some(row => row.id === ego.data.data.id) ? [...rows, ego.data.data] : rows;
  return {
    data: list.map(({ id, track, seq, label, adapter, status, base_model_family, submit_opens_at, submit_closes_at, champion, submission_count }) => ({
      id, track, seq, label, adapter, status, base_model_family, submit_opens_at, submit_closes_at, champion, submission_count,
    })),
    egoAvailable: Boolean(ego),
  };
}

async function readWeights() {
  const config = await openRoboto('/control.json');
  const key = config.data.public_key;
  if (typeof key !== 'string' || !key) throw new Error('OpenRoboto read-only weights are unavailable.');
  const weights = await openRoboto('/api/v1/weights', { 'X-API-Key': key });
  return { data: weights.data.data.weights, generatedAt: weights.data.meta?.generated_at };
}

async function readLeaderboard(id, track) {
  const paths = {
    sim: '/api/v1/leaderboard?competition=' + id,
    real: '/api/v1/real/leaderboard?competition=' + id,
    task: '/api/v1/tasks?competition_id=' + id + '&limit=15',
  };
  if (!(track in paths)) return null;
  const result = await openRoboto(paths[track]);
  return { data: result.data.data, meta: result.data.meta };
}

async function readSettlement(id) {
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

async function readRepos() {
  const rows = await githubPages('/orgs/' + ORG + '/repos?type=public&per_page=100');
  return { data: rows.map(({ name, default_branch, archived }) => ({ name, default_branch, archived })) };
}

async function githubPages(path) {
  const rows = [];
  for (let page = 1; ; page++) {
    const result = await github(path + '&page=' + page);
    rows.push(...result.data);
    if (!result.hasMore) return rows;
  }
}

function commitRow(row, repo) {
  return {
    repo, sha: row.sha, title: row.commit.message.split('\n')[0], url: row.html_url,
    author: row.author?.login || row.commit.author?.name, date: row.commit.committer?.date,
  };
}

function pullRow(row, repo) {
  return {
    repo, number: row.number, title: row.title, url: row.html_url, author: row.user?.login,
    state: row.merged_at || row.pull_request?.merged_at ? 'merged' : row.draft ? 'draft' : row.state,
    date: row.updated_at, branch: row.head?.ref,
  };
}

async function watchCache(origin, key, ttl, loader) {
  const request = new Request(origin + '/_github-watch/' + key);
  const response = await cachedResponse(request, ttl, loader);
  const body = await response.json();
  if (!response.ok) {
    throw Object.assign(new Error(body.error), { status: response.status, retryAt: body.retryAt });
  }
  return body;
}

async function readWatchedBranches(origin, repo) {
  const encoded = encodeURIComponent(repo.name);
  const base = '/repos/' + ORG + '/' + encoded;
  const refs = await watchCache(origin, 'branches/' + encoded, GITHUB_CACHE_SECONDS, async () => {
    const branches = await githubPages(base + '/branches?per_page=100');
    return { data: branches.map(row => ({ name: row.name, sha: row.commit.sha })) };
  });
  const branchesByHead = new Map();
  for (const { name, sha } of refs.data) {
    if (!branchesByHead.has(sha)) branchesByHead.set(sha, []);
    branchesByHead.get(sha).push(name);
  }
  const histories = await Promise.allSettled([...branchesByHead].map(async ([sha, branches]) => {
    const result = await watchCache(origin, 'head/' + encoded + '/' + sha, 86400, async () => {
      const { data } = await github(base + '/commits?per_page=20&sha=' + encodeURIComponent(sha));
      return { data: data.map(row => commitRow(row, repo.name)) };
    });
    return { rows: result.data, branches, stale: result.stale };
  }));
  const commits = new Map();
  const incomplete = Boolean(refs.stale) || histories.some(result => result.status === 'rejected' || result.value.stale);
  for (const history of histories) {
    if (history.status !== 'fulfilled') continue;
    for (const row of history.value.rows) {
      const commit = commits.get(row.sha) || { ...row, branches: [] };
      commit.branches.push(...history.value.branches);
      commits.set(row.sha, commit);
    }
  }
  return { ...repo, branches: refs.data.map(row => row.name), commits: [...commits.values()], incomplete };
}

async function readGitHubWatch(origin) {
  const repos = await watchCache(origin, 'repositories', 1800, readRepos);
  const [histories, pulls] = await Promise.all([
    Promise.allSettled(repos.data.map(repo => readWatchedBranches(origin, repo))),
    watchCache(origin, 'pull-requests', GITHUB_CACHE_SECONDS, async () => {
      const params = new URLSearchParams({ q: 'org:' + ORG + ' is:pr', sort: 'updated', order: 'desc', per_page: '100' });
      const { data, hasMore } = await github('/search/issues?' + params);
      return {
        data: data.items.map(row => pullRow(row, row.repository_url.split('/').at(-1))),
        incomplete: data.incomplete_results, hasMore,
      };
    }).then(value => ({ value }), error => ({ error })),
  ]);
  if (histories.length && histories.every(result => result.status === 'rejected') && pulls.error) {
    throw pulls.error;
  }
  const repositories = histories.map((result, index) => result.status === 'fulfilled' ? result.value :
    { ...repos.data[index], branches: [], commits: [], incomplete: true });
  const commitsIncomplete = Boolean(repos.stale) || repositories.some(repo => repo.incomplete);
  const pullRequests = pulls.value?.data || [];
  const pullsIncomplete = Boolean(pulls.error || pulls.value?.stale || pulls.value?.incomplete);
  return {
    data: [...repositories.flatMap(repo => repo.commits), ...pullRequests],
    repos: repositories.map(({ commits, ...repo }) => repo),
    commitsIncomplete, pullsIncomplete, pullsTruncated: Boolean(pulls.value?.hasMore),
  };
}

async function readGitHub(repo, feed, branch, page) {
  const base = '/repos/' + ORG + '/' + encodeURIComponent(repo);
  const options = new URLSearchParams({ per_page: feed === 'branches' ? '100' : '20', page: String(page) });
  if (feed === 'commits' && branch) options.set('sha', 'heads/' + branch);
  if (feed === 'pulls') {
    options.set('state', 'all');
    options.set('sort', 'updated');
    options.set('direction', 'desc');
  }
  const result = await github(base + '/' + feed + '?' + options);
  const data = result.data.map(row => {
    if (feed === 'branches') return row.name;
    if (feed === 'pulls') return pullRow(row, repo);
    return { ...commitRow(row, repo), branches: branch ? [branch] : [] };
  });
  return { data, hasMore: result.hasMore };
}

function apiRoute(url) {
  const params = url.searchParams;
  const integer = /^[1-9]\d{0,6}$/;
  const id = params.get('id') || '';
  if (url.pathname === '/api/metagraph') return [60, async () => (await upstream(METAGRAPH, 'Metagraphed')).data];
  if (url.pathname === '/api/price') return [30, readPrice];
  if (url.pathname === '/api/economics') return [60, readEconomics];
  if (url.pathname === '/api/owner-cut') return [300, readOwnerCut];
  if (url.pathname === '/api/tracks') return [300, readTracks];
  if (url.pathname === '/api/weights') return [300, readWeights];
  if (url.pathname === '/api/settlements') return [300, async () => (await openRoboto('/api/v1/settlements?limit=100')).data];
  if (url.pathname === '/api/settlement' && integer.test(id)) {
    return [300, () => readSettlement(id)];
  }
  const track = params.get('track');
  if (url.pathname === '/api/leaderboard' && integer.test(id) && ['sim', 'real', 'task'].includes(track)) {
    return [300, () => readLeaderboard(id, track)];
  }
  if (url.pathname === '/api/repos') return [1800, readRepos];
  if (url.pathname === '/api/github-watch') return [GITHUB_CACHE_SECONDS, () => readGitHubWatch(url.origin)];
  const repo = params.get('repo') || '';
  const branch = params.get('branch') || '';
  const page = params.get('page') || '1';
  const feed = params.get('feed');
  if (url.pathname === '/api/github' && /^[a-zA-Z0-9_.-]{1,100}$/.test(repo) && !/^\.{1,2}$/.test(repo) &&
      branch.length <= 250 && integer.test(page) && ['branches', 'pulls', 'commits'].includes(feed)) {
    return [GITHUB_CACHE_SECONDS, () => readGitHub(repo, feed, branch, Number(page))];
  }
  return null;
}

async function cachedResponse(request, ttl, loader) {
  const key = request.url;
  const now = Date.now();
  const local = memory.get(key);
  if (local && local.expires > now) return Response.json(local.body);
  const edge = globalThis.caches?.default;
  try {
    const cached = await edge?.match(key).catch(() => null);
    if (cached) return cached;
    const data = await loader();
    const body = { ...data, checkedAt: new Date().toISOString() };
    if (memory.size >= 160) memory.delete(memory.keys().next().value);
    memory.set(key, { body, expires: Date.now() + ttl * 1000 });
    if (edge) {
      const response = Response.json(body, { headers: { 'Cache-Control': 'public, max-age=' + ttl } });
      await edge.put(key, response).catch(() => {});
    }
    return Response.json(body);
  } catch (error) {
    if (local) return Response.json({ ...local.body, stale: true, warning: error.message });
    return Response.json({ error: error.message, retryAt: error.retryAt }, { status: error.status || 502 });
  }
}

export default {
  async fetch(request) {
    if (request.method !== 'GET' && request.method !== 'HEAD') {
      return new Response('Method not allowed', { status: 405 });
    }
    const url = new URL(request.url);
    if (url.pathname.startsWith('/api/')) {
      const route = apiRoute(url);
      return route ? cachedResponse(request, ...route) : Response.json({ error: 'Endpoint not found.' }, { status: 404 });
    }
    const asset = assets[url.pathname];
    if (!asset) return new Response('Not found', { status: 404 });
    return new Response(request.method === 'HEAD' ? null : asset.body, {
      headers: { 'Content-Type': asset.type, 'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'no-cache' },
    });
  },
};
