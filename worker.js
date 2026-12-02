const OPENROBOTO = 'https://api.openroboto.ai';
const CHAIN = 'https://api.metagraph.sh/api/v1';
const METAGRAPH = CHAIN + '/subnets/80/metagraph';
const FINNEY_RPC = 'https://lite.chain.opentensor.ai';
const FALLBACK_FINNEY_RPC = 'https://bittensor-finney.api.onfinality.io/public';
const ALPHA_PRECOMPILE = '0x0000000000000000000000000000000000000808';
// ABI selector for getAlphaPrice(uint16), followed by the subnet ID as a 32-byte ABI argument.
const SN80_PRICE_CALL = '0x69e38bc3' + (80).toString(16).padStart(64, '0');
const GITHUB = 'https://api.github.com';
const GITHUB_WEB = 'https://github.com';
const GITHUB_ORG = 'openroboto-ai';
const GITHUB_CACHE_SECONDS = 450;
const memory = new Map();
const monitorAgent = typeof window === 'undefined' ? { 'User-Agent': 'OpenRoboto-Monitor/1.0' } : {};
let githubCoreRetryAt = 0;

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
    headers: { Accept: 'application/json', ...monitorAgent, ...headers },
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

async function github(path) {
  const search = path.startsWith('/search/');
  try {
    if (!search && Date.now() < githubCoreRetryAt) {
      throw Object.assign(new Error('GitHub rate limit reached.'), { status: 429, retryAt: githubCoreRetryAt });
    }
    const token = typeof process === 'undefined' ? null : process.env.SN80_GITHUB_TOKEN;
    return await upstream(GITHUB + path, 'GitHub', {
      'X-GitHub-Api-Version': '2022-11-28',
      ...(token ? { Authorization: 'Bearer ' + token } : {}),
    });
  } catch (error) {
    if (search || error.status !== 429) throw error;
    githubCoreRetryAt = error.retryAt || Date.now() + 60000;
    const alternative = await readPublicGitHub(path).catch(() => null);
    if (alternative) return alternative;
    throw error;
  }
}

async function githubDocument(path) {
  const response = await fetch(GITHUB_WEB + path, {
    headers: monitorAgent,
    signal: AbortSignal.timeout(10000),
  });
  if (!response.ok) throw new SourceError('GitHub', response);
  return response.text();
}

function atomValue(source, tag) {
  const value = source.match(new RegExp('<' + tag + '>([\\s\\S]*?)</' + tag + '>'))?.[1]?.trim();
  const entities = { amp: '&', lt: '<', gt: '>', apos: "'", quot: '"' };
  return value?.replace(/&(amp|lt|gt|apos|quot|#x[0-9a-f]+|#\d+);/gi, (match, entity) => {
    if (!entity.startsWith('#')) return entities[entity] || match;
    const code = entity.startsWith('#x') ? parseInt(entity.slice(2), 16) : Number(entity.slice(1));
    return Number.isInteger(code) && code <= 0x10ffff ? String.fromCodePoint(code) : match;
  });
}

async function readPublicGitHub(path) {
  const url = new URL(path, GITHUB);
  const page = Number(url.searchParams.get('page') || '1');
  if (url.pathname === '/orgs/' + GITHUB_ORG + '/repos') {
    const document = await githubDocument('/orgs/' + GITHUB_ORG + '/repositories?type=public&page=' + page);
    for (const match of document.matchAll(/<script[^>]*data-target="react-app\.embeddedData"[^>]*>([\s\S]*?)<\/script>/g)) {
      const listing = JSON.parse(match[1]).payload?.orgReposPageRoute;
      if (Array.isArray(listing?.repositories)) {
        const data = listing.repositories.filter(row => row.type === 'Public' && row.owner === GITHUB_ORG);
        return { data, hasMore: listing.pageCount > page };
      }
    }
    return null;
  }
  const match = url.pathname.match(/^\/repos\/openroboto-ai\/([a-zA-Z0-9_.-]+)\/(branches|commits|pulls|activity|releases)$/);
  if (!match) return null;
  const [, repo, feed] = match;
  const base = '/' + GITHUB_ORG + '/' + repo;
  if (feed === 'pulls') {
    const params = new URLSearchParams({ q: 'repo:' + GITHUB_ORG + '/' + repo + ' is:pr', sort: 'updated', order: 'desc', per_page: '20', page: String(page) });
    const { data, hasMore } = await github('/search/issues?' + params);
    return { data: data.items, hasMore };
  }
  if (page !== 1) return null;
  if (feed === 'activity') {
    const document = await githubDocument(base + '/activity');
    for (const match of document.matchAll(/<script[^>]*data-target="react-app\.embeddedData"[^>]*>([\s\S]*?)<\/script>/g)) {
      const listing = JSON.parse(match[1]).payload?.activityList;
      if (Array.isArray(listing?.items)) {
        return { data: listing.items.map(row => ({
          before: row.before, after: row.after, ref: row.ref, timestamp: row.pushedAt,
          activity_type: row.pushType, actor: row.pusher,
        })), hasMore: false };
      }
    }
    return null;
  }
  if (feed === 'releases') {
    const atom = await githubDocument(base + '/releases.atom');
    if (!atom.includes('<feed')) return null;
    const data = Array.from(atom.matchAll(/<entry>([\s\S]*?)<\/entry>/g), ([, entry]) => ({
      name: atomValue(entry, 'title'), published_at: atomValue(entry, 'updated'),
      html_url: entry.match(/<link[^>]*href="([^"]+)"/)?.[1],
      author: { login: atomValue(entry, 'name') },
    }));
    return { data, hasMore: false };
  }
  if (feed === 'branches') {
    const refs = await githubDocument(base + '.git/info/refs?service=git-upload-pack');
    if (!refs.includes('# service=git-upload-pack')) return null;
    const data = Array.from(refs.matchAll(/([a-f0-9]{40}) refs\/heads\/([^\r\n]+)\n/g),
      ([, sha, name]) => ({ name, commit: { sha } }));
    return { data, hasMore: false };
  }
  const ref = url.searchParams.get('sha')?.replace(/^heads\//, '');
  if (!ref) return null;
  const atom = await githubDocument(base + '/commits/' + encodeURIComponent(ref) + '.atom');
  if (!atom.includes('<feed')) return null;
  const data = Array.from(atom.matchAll(/<entry>([\s\S]*?)<\/entry>/g), ([, entry]) => {
    const sha = atomValue(entry, 'id')?.match(/[a-f0-9]{40}$/)?.[0];
    if (!sha) return null;
    return {
      sha, html_url: GITHUB_WEB + base + '/commit/' + sha,
      commit: { message: atomValue(entry, 'title') || sha, author: { name: atomValue(entry, 'name') }, committer: { date: atomValue(entry, 'updated') } },
    };
  }).filter(Boolean).slice(0, 20);
  return { data, hasMore: false, historyLimited: true };
}

async function finneyRpc(endpoint, method, params) {
  const response = await fetch(endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...monitorAgent },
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

async function readPagedOpenRoboto(path, query, identify) {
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

async function readSubmissions(id, track) {
  const taskTrack = track === 'task';
  const [history, taskPool] = await Promise.all([
    readPagedOpenRoboto('/api/v1/submissions/history', { competition: id }, row => row.id ?? row.task_id),
    taskTrack ? readPagedOpenRoboto('/api/v1/tasks', { competition_id: id }, row => row.task_id).catch(() => null) : null,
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

async function watchCache(origin, key, ttl, loader) {
  const request = new Request(origin + '/_github-watch/' + key);
  const response = await cachedResponse(request, ttl, loader);
  const body = await response.json();
  if (!response.ok) {
    throw Object.assign(new Error(body.error), { status: response.status, retryAt: body.retryAt });
  }
  return body;
}

const { readRepos, readGitHub } = createGitHubReader(github);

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
  if (url.pathname === '/api/submissions' && integer.test(id)) return [300, () => readSubmissions(id, params.get('track'))];
  if (url.pathname === '/api/settlement' && integer.test(id)) {
    return [300, () => readSettlement(id)];
  }
  const track = params.get('track');
  if (url.pathname === '/api/leaderboard' && integer.test(id) && ['sim', 'real', 'task'].includes(track)) {
    return [300, () => readLeaderboard(id, track)];
  }
  if (url.pathname === '/api/robotics') return [300, readRobotics];
  // The Pages build records events by comparing snapshots; a live server has no earlier snapshot to compare.
  if (url.pathname === '/api/robotics-events') return [300, async () => ({ data: [], note: 'Events are recorded by the Pages build.' })];
  if (url.pathname === '/api/repos') return [1800, readRepos];
  if (url.pathname === '/api/github-watch') return [GITHUB_CACHE_SECONDS, () => createGitHubReader(github,
    (key, ttl, loader) => watchCache(url.origin, key, ttl, loader)).readGitHubWatch()];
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
