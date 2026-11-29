export function createGitHubReader(github, cache) {
  const ORG = 'openroboto-ai';
  const GITHUB_CACHE_SECONDS = 450;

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

  async function readWatchedBranches(repo) {
    const encoded = encodeURIComponent(repo.name);
    const base = '/repos/' + ORG + '/' + encoded;
    const refs = await cache('branches/' + encoded, GITHUB_CACHE_SECONDS, async () => {
      const branches = await githubPages(base + '/branches?per_page=100');
      return { data: branches.map(row => ({ name: row.name, sha: row.commit.sha })) };
    });
    const branchesByHead = new Map();
    for (const { name, sha } of refs.data) {
      if (!branchesByHead.has(sha)) branchesByHead.set(sha, []);
      branchesByHead.get(sha).push(name);
    }
    const histories = await Promise.allSettled([...branchesByHead].map(async ([sha, branches]) => {
      const result = await cache('head/' + encoded + '/' + sha, 86400, async () => {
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

  async function readGitHubWatch() {
    const repos = await cache('repositories', 1800, readRepos);
    const [histories, pulls] = await Promise.all([
      Promise.allSettled(repos.data.map(repo => readWatchedBranches(repo))),
      cache('pull-requests', GITHUB_CACHE_SECONDS, async () => {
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
    return { data, hasMore: result.hasMore, historyLimited: result.historyLimited };
  }

  return { readRepos, readGitHub, readGitHubWatch };
}
