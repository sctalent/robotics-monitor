// Scheduled snapshots can change without a new Git commit. Give each run its own
// Pages deployment version and verify that the uploaded snapshot is being served.
import { appendFile, readFile } from 'node:fs/promises';
import { setTimeout as delay } from 'node:timers/promises';

const {
  GITHUB_API_URL, GITHUB_REPOSITORY, GITHUB_SHA, GITHUB_RUN_ID, GITHUB_RUN_ATTEMPT,
  GITHUB_OUTPUT, GH_TOKEN, ACTIONS_ID_TOKEN_REQUEST_URL, ACTIONS_ID_TOKEN_REQUEST_TOKEN, MONITOR_PAGES_URL,
} = process.env;
const stamp = await readFile(new URL('../dist/pages/deploy-stamp.json', import.meta.url), 'utf8');
const pagesUrl = new URL(MONITOR_PAGES_URL);
const apiBase = GITHUB_API_URL + '/repos/' + GITHUB_REPOSITORY;

async function github(path, body) {
  const response = await fetch(apiBase + path, {
    headers: {
      Authorization: 'Bearer ' + GH_TOKEN,
      Accept: 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28',
      'Content-Type': 'application/json',
    },
    ...(body && { method: 'POST', body: JSON.stringify(body) }),
    signal: AbortSignal.timeout(10000),
  });
  if (!response.ok) throw new Error('GitHub API ' + path + ' returned HTTP ' + response.status + '.');
  return response.json();
}

async function waitFor(description, check, attempts, interval) {
  let lastError;
  for (let attempt = 0; attempt < attempts; attempt++) {
    if (attempt) await delay(interval);
    const result = await check().catch(error => { lastError = error; return null; });
    if (result) return result;
  }
  throw new Error('Timed out waiting for ' + description + (lastError ? '. ' + lastError.message : '.'));
}

const name = 'github-pages-' + GITHUB_RUN_ATTEMPT;
const artifact = await waitFor('the uploaded Pages artifact', async () => {
  const { artifacts } = await github('/actions/runs/' + GITHUB_RUN_ID + '/artifacts?name=' + name);
  return artifacts.find(item => item.name === name && !item.expired);
}, 20, 3000);

const oidcResponse = await fetch(ACTIONS_ID_TOKEN_REQUEST_URL, {
  headers: { Authorization: 'Bearer ' + ACTIONS_ID_TOKEN_REQUEST_TOKEN },
  signal: AbortSignal.timeout(10000),
});
if (!oidcResponse.ok) throw new Error('GitHub OIDC returned HTTP ' + oidcResponse.status + '.');
const { value: oidcToken } = await oidcResponse.json();
// The Pages API resolves build versions to commits in this repository. Create
// a commit object with the source tree and use its SHA without moving any branch.
const source = await github('/git/commits/' + GITHUB_SHA);
const { sha: version } = await github('/git/commits', {
  message: 'Pages snapshot for run ' + GITHUB_RUN_ID + ' attempt ' + GITHUB_RUN_ATTEMPT,
  tree: source.tree.sha,
  parents: [GITHUB_SHA],
});
const deployment = await github('/pages/deployments', {
  artifact_id: artifact.id,
  pages_build_version: version,
  oidc_token: oidcToken,
});
const deploymentId = deployment.id || version;
console.log('Created Pages deployment ' + deploymentId + ' for workflow run ' + GITHUB_RUN_ID + '.');
const finalStatuses = new Set(['succeed', 'deployment_failed', 'deployment_perms_error', 'deployment_content_failed',
  'deployment_cancelled', 'deployment_lost', 'purged']);
const finished = await waitFor('Pages deployment ' + deploymentId, async () => {
  const result = await github('/pages/deployments/' + encodeURIComponent(deploymentId));
  return finalStatuses.has(result.status) && result;
}, 30, 5000);
if (finished.status !== 'succeed') throw new Error('Pages deployment ended with status ' + finished.status + '.');

await waitFor('the public Pages site to serve this run', async () => {
  const url = new URL('deploy-stamp.json', pagesUrl);
  url.searchParams.set('check', version + '-' + Date.now());
  const response = await fetch(url, { cache: 'no-store', signal: AbortSignal.timeout(8000) });
  return response.ok && await response.text() === stamp;
}, 20, 3000);
await appendFile(GITHUB_OUTPUT, 'page_url=' + pagesUrl.href + '\n');
console.log('Verified the public Pages site is serving run ' + GITHUB_RUN_ID + '.');
