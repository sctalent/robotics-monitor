// GitHub activity for one organisation: default-branch commits and releases of recently active
// repositories, plus the most recently updated issues and pull requests.
// Each refresh uses about two requests per active repository and two per organisation.
const ACTIVE_DAYS = 30;
const MAX_REPOS = 8;

// What a changed file is to a miner, in the order changes are listed. The build sorts files into these
// (scripts/code-changes.mjs); a push touching any category marked alert is sent to Telegram.
export const CODE_CATEGORIES = {
  eval: { label: 'evaluation & scoring', alert: true },
  tasks: { label: 'tasks & environments', alert: true },
  runtime: { label: 'runtime & dependencies', alert: true },
  config: { label: 'protocol & config', alert: true },
  guide: { label: 'miner docs', alert: true },
  code: { label: 'code', alert: false },
  artifacts: { label: 'miner artifacts', alert: false },
  docs: { label: 'docs', alert: false },
  tests: { label: 'tests', alert: false },
  ci: { label: 'CI', alert: false },
};

export function alertIdentity(row) {
  if (row.sha) return 'commit:' + row.org + '/' + row.repo + ':' + row.sha;
  return [row.kind, row.url, row.state || ''].join('|');
}

export function createGitHubReader(github) {
  function commitRow(org, repo, row) {
    return {
      org, repo, kind: 'commits', sha: row.sha, title: String(row.commit?.message || row.sha).split('\n')[0],
      url: row.html_url, author: row.author?.login || row.commit?.author?.name || null, date: row.commit?.committer?.date || row.commit?.author?.date,
      parent: row.parents?.[0]?.sha || null,
    };
  }

  function releaseRow(org, repo, row) {
    return {
      org, repo, kind: 'releases', title: row.name || row.tag_name, tag: row.tag_name, prerelease: Boolean(row.prerelease),
      url: row.html_url, author: row.author?.login || null, date: row.published_at || row.created_at,
    };
  }

  function issueRow(org, row) {
    const repo = row.repository_url.split('/').at(-1);
    const pull = Boolean(row.pull_request);
    return {
      org, repo, kind: pull ? 'pulls' : 'issues', number: row.number, title: row.title, url: row.html_url,
      author: row.user?.login || null, date: row.updated_at,
      state: pull && row.pull_request.merged_at ? 'merged' : row.draft ? 'draft' : row.state,
    };
  }

  async function listRepos(org) {
    const path = '/repos?type=public&sort=pushed&direction=desc&per_page=100';
    try { return (await github('/orgs/' + encodeURIComponent(org) + path)).data; }
    catch (error) {
      if (error.status !== 404) throw error;
      return (await github('/users/' + encodeURIComponent(org) + path)).data;
    }
  }

  async function readOrg(org, prefix = '') {
    const repos = (await listRepos(org)).filter(repo => !prefix || repo.name.startsWith(prefix));
    const cutoff = Date.now() - ACTIVE_DAYS * 86400_000;
    // Recently pushed repositories, and always the three latest so a quiet organisation still shows its history.
    const active = repos.filter(repo => !repo.archived && !repo.fork)
      .filter((repo, index) => index < 3 || Date.parse(repo.pushed_at) >= cutoff).slice(0, MAX_REPOS);
    const heads = {};
    const [histories, search] = await Promise.all([
      Promise.allSettled(active.map(async repo => {
        const base = '/repos/' + encodeURIComponent(org) + '/' + encodeURIComponent(repo.name);
        const [commits, releases] = await Promise.all([
          github(base + '/commits?per_page=15'),
          github(base + '/releases?per_page=5'),
        ]);
        // The first commit listed is the default branch's head; the build compares heads between runs.
        heads[repo.name] = commits.data[0]?.sha || null;
        return [
          ...commits.data.map(row => commitRow(org, repo.name, row)),
          ...releases.data.filter(row => !row.draft).map(row => releaseRow(org, repo.name, row)),
        ];
      })),
      github('/search/issues?' + new URLSearchParams({ q: (prefix && repos.length ? repos.map(repo => 'repo:' + org + '/' + repo.name).join(' ') : 'org:' + org) + ' is:public', sort: 'updated', order: 'desc', per_page: '30' }))
        .then(result => ({ rows: result.data.items.map(row => issueRow(org, row))
          .filter(row => !prefix || repos.some(repo => repo.name === row.repo)) }), error => ({ error })),
    ]);
    const data = [...histories.flatMap(result => result.status === 'fulfilled' ? result.value : []), ...(search.rows || [])]
      .filter(row => row.date).sort((a, b) => Date.parse(b.date) - Date.parse(a.date));
    return {
      org,
      repos: repos.map(repo => ({
        name: repo.name, description: repo.description || null, url: repo.html_url, pushedAt: repo.pushed_at,
        stars: repo.stargazers_count, archived: Boolean(repo.archived), watched: active.some(item => item.name === repo.name),
        branch: repo.default_branch || null, createdAt: repo.created_at || null, head: heads[repo.name] || null,
      })),
      data,
      incomplete: histories.some(result => result.status === 'rejected') || Boolean(search.error),
      activeDays: ACTIVE_DAYS,
    };
  }

  return { readOrg };
}
