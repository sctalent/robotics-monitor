export function alertIdentity(row) {
  if (row.sha) return 'commit:' + row.repo + ':' + row.sha;
  if (row.changeKey) return 'push:' + row.changeKey;
  return [row.kind, row.url, row.title, row.state, row.date].join('|');
}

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
      repo, kind: 'commits', sha: row.sha, title: row.commit.message.split('\n')[0], url: row.html_url,
      author: row.author?.login || row.commit.author?.name, date: row.commit.committer?.date,
    };
  }

  function pullRow(row, repo) {
    return {
      repo, kind: 'pulls', number: row.number, title: row.title, url: row.html_url, author: row.user?.login,
      state: row.merged_at || row.pull_request?.merged_at ? 'merged' : row.draft ? 'draft' : row.state,
      date: row.updated_at, branch: row.head?.ref,
    };
  }

  function repoUrl(repo) {
    return 'https://github.com/' + ORG + '/' + encodeURIComponent(repo);
  }

  function repoChange(row, repo) {
    const branch = row.ref?.replace(/^refs\/(heads|tags)\//, '');
    const action = ({
      push: 'Push', force_push: 'Force push', branch_creation: 'Branch created',
      branch_deletion: 'Branch deleted', pr_merge: 'Pull request merged', merge_queue_merge: 'Merge queue',
    })[row.activity_type] || row.activity_type?.replaceAll('_', ' ') || 'Repository activity';
    const hasRange = [row.before, row.after].every(sha => /^[0-9a-f]{40}$/i.test(sha) && !/^0+$/.test(sha));
    const url = hasRange ? repoUrl(repo) + '/compare/' + row.before + '...' + row.after : repoUrl(repo) + '/activity';
    return {
      kind: 'events', event: action, repo, branch, title: action + (branch ? ' · ' + branch : ''),
      url, date: row.timestamp, author: row.actor?.login,
      changeKey: hasRange ? [repo, row.ref, row.before, row.after].join(':') : null,
    };
  }

  function publicEvent(row) {
    if (!row.public || !row.repo?.name?.startsWith(ORG + '/')) return null;
    const repo = row.repo.name.slice(ORG.length + 1);
    const payload = row.payload || {};
    if (row.type === 'PushEvent') {
      return repoChange({ ...payload, after: payload.head, timestamp: row.created_at, actor: row.actor, activity_type: 'push' }, repo);
    }
    const pull = payload.pull_request;
    const issue = payload.issue;
    const release = payload.release;
    const branch = payload.ref_type === 'branch' ? payload.ref : null;
    const action = ({
      WatchEvent: 'Star added', ForkEvent: 'Fork created', ReleaseEvent: 'Release ' + (payload.action || 'published'),
      CreateEvent: 'Created ' + (payload.ref_type || 'ref'), DeleteEvent: 'Deleted ' + (payload.ref_type || 'ref'),
      PullRequestEvent: 'Pull request ' + (payload.action || 'updated'), PullRequestReviewEvent: 'Pull request review',
      PullRequestReviewCommentEvent: 'Review comment', IssueCommentEvent: 'Comment ' + (payload.action || 'updated'),
      IssuesEvent: 'Issue ' + (payload.action || 'updated'), CommitCommentEvent: 'Commit comment',
    })[row.type] || String(row.type).replace(/Event$/, '').replace(/([a-z])([A-Z])/g, '$1 $2');
    const detail = payload.forkee?.full_name || pull?.title || issue?.title || release?.name || release?.tag_name || payload.ref;
    const url = payload.comment?.html_url || payload.review?.html_url || pull?.html_url || issue?.html_url ||
      release?.html_url || payload.forkee?.html_url || (branch ? repoUrl(repo) + '/tree/' + encodeURIComponent(branch) : repoUrl(repo) + '/activity');
    return {
      kind: release ? 'releases' : 'events', event: action, repo, branch, author: row.actor?.login, date: row.created_at,
      title: action + (detail ? ' · ' + detail : ''), url,
    };
  }

  async function readPublicEvents() {
    return cache('organization-events', GITHUB_CACHE_SECONDS, async () => {
      const events = await githubPages('/orgs/' + ORG + '/events?per_page=100');
      return { data: events.map(publicEvent).filter(Boolean) };
    });
  }

  async function readRepoChanges(repo) {
    const base = '/repos/' + ORG + '/' + encodeURIComponent(repo.name);
    const [activity, releases] = await Promise.allSettled([
      cache('activity/' + repo.name, GITHUB_CACHE_SECONDS, async () => {
        const { data } = await github(base + '/activity?direction=desc&per_page=30');
        return { data: data.map(row => repoChange(row, repo.name)) };
      }),
      cache('releases/' + repo.name, GITHUB_CACHE_SECONDS, async () => {
        const { data } = await github(base + '/releases?per_page=30');
        return { data: data.filter(row => !row.draft).map(row => ({
          repo: repo.name, kind: 'releases', event: row.prerelease ? 'Pre-release' : 'Release', title: row.name || row.tag_name,
          date: row.published_at || row.created_at, url: row.html_url || repoUrl(repo.name) + '/releases', author: row.author?.login,
        })) };
      }),
    ]);
    return {
      activity: activity.value?.data || [], releases: releases.value?.data || [],
      activityIncomplete: activity.status === 'rejected' || Boolean(activity.value.stale),
      releasesIncomplete: releases.status === 'rejected' || Boolean(releases.value.stale),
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
      const result = await cache('head-history/' + encoded + '/' + sha, 86400, async () => {
        const { data } = await github(base + '/commits?per_page=100&sha=' + encodeURIComponent(sha));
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
    const [histories, issuesAndPulls, changes, events] = await Promise.all([
      Promise.allSettled(repos.data.map(repo => readWatchedBranches(repo))),
      cache('issues-and-pulls', GITHUB_CACHE_SECONDS, async () => {
        const params = new URLSearchParams({ q: 'org:' + ORG + ' is:public', sort: 'updated', order: 'desc', per_page: '100' });
        const { data, hasMore } = await github('/search/issues?' + params);
        return {
          data: data.items.map(row => {
            const repo = row.repository_url.split('/').at(-1);
            return row.pull_request ? pullRow(row, repo) : {
              kind: 'issues', repo, number: row.number, title: row.title, state: row.state,
              url: row.html_url, author: row.user?.login, date: row.updated_at,
            };
          }),
          incomplete: data.incomplete_results, hasMore,
        };
      }).then(value => ({ value }), error => ({ error })),
      Promise.all(repos.data.map(readRepoChanges)),
      readPublicEvents().then(value => ({ value }), error => ({ error })),
    ]);
    if (histories.length && histories.every(result => result.status === 'rejected') && issuesAndPulls.error &&
        events.error && changes.every(row => row.activityIncomplete && row.releasesIncomplete)) {
      throw issuesAndPulls.error;
    }
    const repositories = histories.map((result, index) => result.status === 'fulfilled' ? result.value :
      { ...repos.data[index], branches: [], commits: [], incomplete: true });
    const commitsIncomplete = Boolean(repos.stale) || repositories.some(repo => repo.incomplete);
    const releaseRows = changes.flatMap(repo => repo.releases);
    const repoEvents = changes.flatMap(repo => repo.activity);
    const trackedChanges = new Set(repoEvents.map(row => row.changeKey).filter(Boolean));
    const trackedReleases = new Set(releaseRows.map(row => row.url));
    const publicRows = (events.value?.data || []).filter(row =>
      (!row.changeKey || !trackedChanges.has(row.changeKey)) && (row.kind !== 'releases' || !trackedReleases.has(row.url)));
    return {
      data: [...repositories.flatMap(repo => repo.commits), ...(issuesAndPulls.value?.data || []), ...repoEvents, ...releaseRows, ...publicRows],
      repos: repositories.map(({ commits, ...repo }) => repo),
      commitsIncomplete,
      pullsIncomplete: Boolean(issuesAndPulls.error || issuesAndPulls.value?.stale || issuesAndPulls.value?.incomplete),
      pullsTruncated: Boolean(issuesAndPulls.value?.hasMore),
      activityIncomplete: changes.some(row => row.activityIncomplete),
      releasesIncomplete: changes.some(row => row.releasesIncomplete),
      eventsIncomplete: Boolean(events.error || events.value?.stale),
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

  return { readRepos, readGitHub, readGitHubWatch, readPublicEvents };
}
