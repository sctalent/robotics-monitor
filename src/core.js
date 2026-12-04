// Shared server code. The build concatenates public/lib/*.js, src/core.js, src/chain.js, src/subnets/*.js,
// src/overview.js and src/routes.js into one module, so these files share one scope and have no imports.
const CHAIN = 'https://api.metagraph.sh/api/v1';
const GITHUB = 'https://api.github.com';
const monitorAgent = typeof window === 'undefined' ? { 'User-Agent': 'Robotics-Subnets-Monitor/2.0' } : {};
const memory = new Map();

class SourceError extends Error {
  constructor(service, response) {
    const reset = Number(response.headers.get('x-ratelimit-reset'));
    const limited = response.status === 429 || response.headers.get('x-ratelimit-remaining') === '0';
    super(limited ? service + ' rate limit reached.' : service + ' returned HTTP ' + response.status + '.');
    this.retryAt = limited && reset ? reset * 1000 : null;
    this.status = limited ? 429 : response.status === 404 ? 404 : 502;
  }
}

async function upstream(url, service, headers = {}) {
  const response = await fetch(url, {
    headers: { Accept: 'application/json', ...monitorAgent, ...headers },
    signal: AbortSignal.timeout(15000),
  });
  if (!response.ok) throw new SourceError(service, response);
  return { data: await response.json(), hasMore: /rel="next"/.test(response.headers.get('link') || '') };
}

function github(path) {
  const token = typeof process === 'undefined' ? null : process.env.MONITOR_GITHUB_TOKEN;
  return upstream(GITHUB + path, 'GitHub', {
    'X-GitHub-Api-Version': '2022-11-28',
    ...(token ? { Authorization: 'Bearer ' + token } : {}),
  });
}

function finite(value) {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

// Flattens the settings that define how a competition runs (runtime and benchmark versions, digests, images, fees,
// splits) into { path: text }, so each run can compare them with the previous run's and alert on any change.
// Per-miner maps (keys that are SS58 addresses) and paths matching `skip` are left out: they change as miners come and go.
const RULES_LIMIT = 400;
const SS58 = /^5[1-9A-HJ-NP-Za-km-z]{47}$/;

function rulesOf(source, skip = null) {
  const out = {};
  let count = 0;
  const walk = (value, path) => {
    if (count >= RULES_LIMIT || value === undefined || (skip && path && skip.test(path))) return;
    if (value === null || typeof value !== 'object' || (Array.isArray(value) && value.every(item => item === null || typeof item !== 'object'))) {
      out[path] = (Array.isArray(value) ? value.join(', ') : String(value)).slice(0, 200);
      count++;
      return;
    }
    const keys = Object.keys(value);
    if (!Array.isArray(value) && keys.length && keys.every(key => SS58.test(key))) return;
    for (const key of keys) walk(value[key], Array.isArray(value) ? path + '[' + key + ']' : path ? path + '.' + key : key);
  };
  walk(source, '');
  return count ? out : null;
}

// Statuses that mean a competition is over. Anything else (open, upcoming, scheduled, draft…) is listed,
// so a new season or family raises an alert as soon as it is published, not only once it opens.
const ENDED = /^(archived|closed|completed?|finished|ended|cancell?ed|settled|retired|deprecated|expired)$/i;

function ended(status) {
  return ENDED.test(String(status || '').trim());
}

async function cachedResponse(request, ttl, loader) {
  const key = request.url;
  const now = Date.now();
  const local = memory.get(key);
  if (local && local.expires > now) return Response.json(local.body);
  try {
    const data = await loader();
    const body = { ...data, checkedAt: new Date().toISOString() };
    if (memory.size >= 200) memory.delete(memory.keys().next().value);
    memory.set(key, { body, expires: Date.now() + ttl * 1000 });
    return Response.json(body);
  } catch (error) {
    if (local) return Response.json({ ...local.body, stale: true, warning: error.message });
    return Response.json({ error: error.message, retryAt: error.retryAt }, { status: error.status || 502 });
  }
}
