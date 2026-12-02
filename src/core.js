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
