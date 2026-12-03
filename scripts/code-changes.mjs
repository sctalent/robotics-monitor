// Reads what each new push changed in a subnet's repositories: one compare request per default branch whose head
// moved since the previous run. Files are sorted into what matters to a miner (evaluation and scoring, tasks and
// environments, runtime and dependencies, protocol and config, miner docs), and version bumps, image pins and
// rewritten history are flagged. Runs in the build only, where the Actions token's request budget is.
import { CODE_CATEGORIES } from '../public/lib/github.js';

const API = 'https://api.github.com';
const KEEP_CHANGES = 30;
const KEEP_FILES = 60;
const FILE_LIMIT = 300; // GitHub's compare lists at most 300 files.

const CI = /^(\.github|\.circleci)\/|^\.gitlab-ci|^\.pre-commit/;
const RUNTIME_NAMES = /^(dockerfile|containerfile)([._-].*)?$|\.dockerfile$|^\.dockerignore$|^(docker-)?compose[^/]*\.ya?ml$|^(requirements|constraints)[^/]*\.(txt|in)$|^(pyproject\.toml|setup\.py|setup\.cfg|uv\.lock|poetry\.lock|pipfile(\.lock)?|environment\.ya?ml|\.python-version|\.nvmrc|\.tool-versions|package\.json|package-lock\.json|pnpm-lock\.yaml|yarn\.lock|cargo\.toml|cargo\.lock|go\.mod|go\.sum|flake\.nix|flake\.lock)$|^conda[^/]*\.ya?ml$/;
const RUNTIME_DIRS = /^(docker|containers?|runtimes?|sandbox(es)?)$/;
// Files under a per-miner folder (uid44/, a hotkey) are published submissions or champions, not the subnet's rules.
const MINER_DIRS = /^(uid[_-]?\d+|5[1-9a-z]{47}|hotkey[_-].+)$/;
const DOCS = /\.(md|mdx|rst|txt|adoc)$/;
const MEDIA = /\.(png|jpe?g|gif|svg|webp|ico|mp4|webm|mov|pdf)$/;
const BOILERPLATE = /^(license|licence|notice|authors|contributors|contributing|code_of_conduct|security|changelog|changes|history)$/;
const GUIDE = /(min(er|ers|ing)|validat|scor|eval|reward|rule|submi|competition|incentive|benchmark|faq)/;
const TESTS = /^(tests?|__tests__|spec|testing)$/;
const TEST_NAMES = /^test_|_test\.\w+$|\.test\.\w+$|\.spec\.\w+$|^conftest\.py$/;
const EVAL = /(eval|scor|reward|benchmark|grader|grading|judge|metric|leaderboard|ranking|incentive|validator|checker|verif|penalt|dethron|crown|set_weights|weight_setter)/;
const TASK_DIRS = /^(tasks?|envs?|environments?|scenes?|scenarios?|worlds?|maps?|robots?|missions?|families|challenges?|splits?|seeds?|benchmarks?)$/;
const TASK_NAMES = /(^|[_-])(tasks?|scenes?|scenarios?|environments?|worlds?|seeds?|splits?|missions?)([_.-]|$)/;
const SCENE_ASSETS = /\.(urdf|mjcf|usda?|usdc|usdz|obj|stl|glb|gltf|xacro)$/;
const CONFIG = /(protocol|synapse|config|settings|constants?|params|hyperparam|schema)/;
const CONFIG_FILES = /\.(ya?ml|toml|json|ini|cfg)$|^\.env/;
const LOCK_FILES = /(^|\/)(package-lock\.json|uv\.lock|poetry\.lock|yarn\.lock|pnpm-lock\.yaml|cargo\.lock|go\.sum|flake\.lock)$/i;
// A version assignment: `version = "1.2"`, `version: str = "1.2"`, `"version": "1.2"`, `version: 1.2`. The value must be quoted
// or look like a version, so `version = str(info.get(...))` in ordinary code is not taken for one.
const VERSION_LINE = /^([+-])\s*["']?(__version__|version|spec_version|protocol_version|benchmark_version|api_version|runtime_version|image_tag)["']?\s*(?::\s*[A-Za-z_][\w.[\]]*\s*)?[:=]\s*(["']?)([\w.+-]+)/i;
const IMAGE_PIN = /@sha256:[0-9a-f]{12}|\b(ghcr\.io|docker\.io|nvcr\.io|quay\.io|public\.ecr\.aws)\/[\w./-]+:[\w.-]+|^[+-]\s*FROM\s+\S+/i;

export function classify(path) {
  const lower = path.toLowerCase();
  const parts = lower.split('/');
  const name = parts.at(-1);
  const dirs = parts.slice(0, -1);
  const stem = name.replace(/\.[^.]+$/, '');
  if (CI.test(lower)) return 'ci';
  if (dirs.some(dir => MINER_DIRS.test(dir))) return 'artifacts';
  if (RUNTIME_NAMES.test(name) || dirs.some(dir => RUNTIME_DIRS.test(dir))) return 'runtime';
  if (MEDIA.test(name) || (!name.includes('.') && BOILERPLATE.test(name))) return 'docs';
  // Rules live in the docs: READMEs, top-level and docs/ pages, and pages about mining, scoring or submitting.
  if (DOCS.test(name)) {
    if (BOILERPLATE.test(stem)) return 'docs';
    return stem === 'readme' || !dirs.length || dirs[0] === 'docs' || GUIDE.test(stem) || dirs.some(dir => /^(miners?|mining|validators?)$/.test(dir)) ? 'guide' : 'docs';
  }
  if (dirs.some(dir => TESTS.test(dir)) || TEST_NAMES.test(name)) return 'tests';
  if ([...dirs, stem].some(part => EVAL.test(part))) return 'eval';
  if (dirs.some(dir => TASK_DIRS.test(dir)) || TASK_NAMES.test(stem) || SCENE_ASSETS.test(name)) return 'tasks';
  if ([...dirs, stem].some(part => CONFIG.test(part)) || CONFIG_FILES.test(name)) return 'config';
  return 'code';
}

// Version assignments and image pins the patch adds or removes. Lock files are skipped: every package has a version line.
export function scanPatch(path, patch) {
  const found = { versions: [], image: false };
  if (!patch || LOCK_FILES.test(path)) return found;
  const removed = new Map(), added = new Map();
  for (const line of patch.split('\n')) {
    if (line.startsWith('+++') || line.startsWith('---')) continue;
    const match = line.match(VERSION_LINE);
    if (match && (match[3] || /^v?\d/i.test(match[4]))) (match[1] === '+' ? added : removed).set(match[2].toLowerCase(), match[4]);
    if (/^[+-]/.test(line) && IMAGE_PIN.test(line)) found.image = true;
  }
  for (const [key, to] of added) {
    const from = removed.get(key) ?? null;
    if (from !== to) found.versions.push({ path, key, from, to });
  }
  return found;
}

async function compare(org, repo, base, head, token) {
  const url = API + '/repos/' + encodeURIComponent(org) + '/' + encodeURIComponent(repo) + '/compare/' + base + '...' + head;
  const response = await fetch(url, {
    headers: {
      Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28', 'User-Agent': 'Robotics-Subnets-Monitor/2.0',
      ...(token ? { Authorization: 'Bearer ' + token } : {}),
    },
    signal: AbortSignal.timeout(20000),
  });
  if (!response.ok) {
    const limited = response.status === 429 || response.headers.get('x-ratelimit-remaining') === '0';
    throw Object.assign(new Error('GitHub compare returned HTTP ' + response.status + '.'), { status: limited ? 429 : response.status });
  }
  return response.json();
}

function describe(org, repo, base, result, at) {
  const files = (result.files || []).map(file => {
    const scan = scanPatch(file.filename, file.patch);
    let category = classify(file.filename);
    // An image pin in ordinary code still changes what runs.
    if (scan.image && category === 'code') category = 'runtime';
    if (category === 'artifacts') scan.versions = [];
    return {
      path: file.filename, previous: file.previous_filename || null, status: file.status,
      additions: file.additions, deletions: file.deletions, category, image: scan.image, versions: scan.versions,
    };
  });
  const order = Object.keys(CODE_CATEGORIES);
  files.sort((a, b) => order.indexOf(a.category) - order.indexOf(b.category) || (b.additions + b.deletions) - (a.additions + a.deletions));
  const categories = {};
  for (const file of files) categories[file.category] = (categories[file.category] || 0) + 1;
  const versions = files.flatMap(file => file.versions).slice(0, 6);
  const rewritten = result.status === 'diverged' || result.status === 'behind';
  const commits = (result.commits || []).slice(-5).reverse().map(row => ({
    sha: row.sha, title: String(row.commit?.message || '').split('\n')[0].slice(0, 200),
    author: row.author?.login || row.commit?.author?.name || null, url: row.html_url,
  }));
  return {
    id: org + '/' + repo.name + ':' + base.slice(0, 12) + '..' + repo.head.slice(0, 12), repo: repo.name, branch: repo.branch,
    from: base, to: repo.head, at, url: result.html_url || 'https://github.com/' + org + '/' + repo.name + '/compare/' + base + '...' + repo.head,
    status: result.status, commitCount: result.total_commits ?? commits.length, behind: result.behind_by || 0, commits,
    files: files.slice(0, KEEP_FILES).map(({ versions: _, ...file }) => file), filesTotal: files.length, truncated: files.length >= FILE_LIMIT,
    additions: files.reduce((sum, file) => sum + (file.additions || 0), 0), deletions: files.reduce((sum, file) => sum + (file.deletions || 0), 0),
    categories, versions, rewritten,
    alert: rewritten || versions.length > 0 || files.some(file => CODE_CATEGORIES[file.category].alert),
  };
}

// Returns the organisation's snapshot with `heads` (last seen head per repository, kept while a repository is quiet)
// and `changes` (the newest change records first). `budget.left` caps compare requests across organisations; a repository
// over the cap keeps its old head and is compared on a later run.
export async function readCodeChanges({ org, current, previous, at, budget, token }) {
  const heads = { ...(previous?.heads || {}) };
  const repos = (current.repos || []).filter(repo => repo.head && !repo.archived);
  if (!previous?.data) {
    for (const repo of repos) heads[repo.name] = repo.head;
    return { ...current, heads, changes: previous?.changes || [] };
  }
  const changes = [];
  const seen = new Set(previous.data.map(row => row.sha).filter(Boolean));
  const since = Date.parse(previous.checkedAt) - 3600_000;
  const known = new Set((previous.repos || []).map(repo => repo.name));
  for (const repo of repos) {
    let base = heads[repo.name];
    if (base === repo.head) continue;
    if (!base) {
      // A repository never seen before: brand new, or newly active after a quiet spell before heads were kept.
      if (!known.has(repo.name) && Date.parse(repo.createdAt) >= since) {
        changes.push({ id: org + '/' + repo.name + ':new', repo: repo.name, branch: repo.branch, to: repo.head, at, newRepo: true, alert: true,
          url: repo.url, description: repo.description || null });
        heads[repo.name] = repo.head;
        continue;
      }
      const fresh = current.data.filter(row => row.kind === 'commits' && row.repo === repo.name && !seen.has(row.sha) && Date.parse(row.date) >= since);
      base = fresh.at(-1)?.parent;
      if (!base) { heads[repo.name] = repo.head; continue; }
    }
    if (budget.left <= 0) continue;
    budget.left--;
    try {
      changes.push(describe(org, repo, base, await compare(org, repo.name, base, repo.head, token), at));
      heads[repo.name] = repo.head;
    } catch (error) {
      if (error.status === 404 || error.status === 422) {
        // The old head no longer exists in the repository: the branch was force-pushed and the commit pruned.
        changes.push({ id: org + '/' + repo.name + ':' + base.slice(0, 12) + '..' + repo.head.slice(0, 12), repo: repo.name, branch: repo.branch,
          from: base, to: repo.head, at, url: 'https://github.com/' + org + '/' + repo.name + '/commits/' + (repo.branch || ''), rewritten: true, alert: true,
          error: 'The previous head ' + base.slice(0, 8) + ' is gone, so the branch history was rewritten; the change could not be read.' });
        heads[repo.name] = repo.head;
      } else {
        if (error.status === 429 || error.status === 403) budget.left = 0;
        console.warn('Code changes for ' + org + '/' + repo.name + ' deferred: ' + error.message);
      }
    }
  }
  return { ...current, heads, changes: [...changes, ...(previous.changes || [])].slice(0, KEEP_CHANGES) };
}
