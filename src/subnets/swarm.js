// SN124 Swarm: King of the Hill per family. The old api.swarm124.com is closed; the site serves the same data under /api.
const SWARM = 'https://swarm124.com/api';

// Benchmark version, score schema, interface versions, environments and skills: everything but names and states.
function familyRules(family) {
  const { family_id, name, description, display, family_state, emissions_state, ...rest } = family;
  return rulesOf(rest);
}

async function readSwarm() {
  // family_metadata only describes the families of the returned rows, so ask for enough rows to see every family.
  const { data: catalog } = await upstream(SWARM + '/leaderboard?page_size=100', 'Swarm');
  const families = Object.values(catalog.family_metadata || {});
  // Active families, and new ones not yet paying (upcoming, draft…), so a new family alerts when it is published.
  const active = families.filter(family => family.emissions_state === 'active' || family.family_state === 'active' ||
    !(ended(family.family_state) || ended(family.emissions_state)));
  const competitions = await Promise.all(active.map(async family => {
    const id = encodeURIComponent(family.family_id);
    const [kings, board] = await Promise.all([
      upstream(SWARM + '/kings/active?family_id=' + id, 'Swarm'),
      upstream(SWARM + '/leaderboard?page_size=5&family_id=' + id, 'Swarm').catch(() => null),
    ]);
    const ranked = (kings.data.kings || []).slice().sort((a, b) => a.rank - b.rank);
    const top = ranked.find(row => row.dethroned_at_epoch == null);
    const coldkeys = new Map((board?.data.entries || []).map(row => [row.uid, row.coldkey]));
    return {
      id: family.family_id, name: family.name, kind: 'King of the Hill', status: family.family_state,
      stage: catalog.current_epoch == null ? family.emissions_state : 'epoch ' + catalog.current_epoch,
      url: 'https://swarm124.com/', schedule: [],
      champion: top ? {
        uid: top.uid, hotkey: top.hotkey, coldkey: coldkeys.get(top.uid) || null, score: finite(top.score),
        since: top.crowned_at_epoch == null ? null : 'epoch ' + top.crowned_at_epoch,
      } : null,
      leaders: ranked.slice(0, 5).map(row => ({
        rank: row.rank + 1, uid: row.uid, hotkey: row.hotkey, coldkey: coldkeys.get(row.uid) || null, score: finite(row.score),
        detail: (Number.isFinite(row.weight) ? Math.round(row.weight * 100) + '% weight' : '') +
          (row.dethroned_at_epoch != null ? ' · dethroned epoch ' + row.dethroned_at_epoch : ''),
      })),
      entries: finite(board?.data.total),
      rewards: { status: family.emissions_state || null,
        note: 'King weights divide this family’s reward allocation. A separate alpha emission amount for this family is not published.' },
      note: family.description || null,
      rules: familyRules(family),
    };
  }));
  const archived = families.length - active.length;
  return { competitions, note: archived ? archived + ' archived families are not shown.' : null };
}

async function readSwarmDetails() {
  const { data: catalog } = await upstream(SWARM + '/leaderboard?page_size=100', 'Swarm');
  const families = Object.values(catalog.family_metadata || {});
  const active = families.filter(family => family.emissions_state === 'active' || family.family_state === 'active');
  const submissions = [], kings = [];
  for (const family of active) {
    const id = encodeURIComponent(family.family_id);
    for (let page = 1; ; page++) {
      const { data } = await upstream(SWARM + '/leaderboard?page_size=100&page=' + page + '&family_id=' + id, 'Swarm');
      if (!Array.isArray(data?.entries)) throw new Error('Swarm returned incomplete submission records.');
      for (const row of data.entries || []) {
        submissions.push({
          competitionId: String(family.family_id), family: family.name, rank: row.rank, model: row.model_id, uid: row.uid, status: row.status, score: finite(row.benchmark_score),
          submitted: row.submitted_at, evaluated: row.evaluated_at, champion: row.became_champion_at, reeval: row.next_reeval_at,
          repo: row.published_repo_url || row.github_url ? { href: row.published_repo_url || row.github_url, text: 'repository' } : null,
          released: row.is_released ? 'Released' : '',
        });
      }
      if (page * 100 >= (data.total || 0)) break;
      if (!data.entries.length || page >= 100) throw new Error('Swarm pagination ended before all submissions were read.');
    }
    const { data } = await upstream(SWARM + '/kings/active?family_id=' + id, 'Swarm');
    for (const row of data.kings || []) {
      kings.push({
        competitionId: String(family.family_id), family: family.name, rank: row.rank + 1, uid: row.uid, hotkey: row.hotkey, score: finite(row.score), delta: finite(row.delta),
        weight: finite(row.weight), crowned: row.crowned_at_epoch, dethroned: row.dethroned_at_epoch, payout: row.payout_eligible ? 'Paid' : 'Not paid',
        override: row.manual_override_reason || '',
      });
    }
  }
  return {
    submissions: [{ type: 'table', title: 'Submissions', note: 'Every model in the active families, ranked by benchmark score. Models are re-evaluated weekly.', search: true,
      columns: [['submitted', 'Submission time', 'timestamp'], ['family', 'Family', 'text'], ['rank', 'Rank', 'number'], ['model', 'Model', 'number'], ['status', 'Status', 'badge'], ['score', 'Score', 'score'],
        ['evaluated', 'Evaluated', 'date'], ['champion', 'Champion since', 'date'], ['reeval', 'Next re-evaluation', 'date'],
        ['released', 'Released', 'badge'], ['repo', 'Repository', 'link']],
      rows: submissions }],
    kings: [{ type: 'table', title: 'Kings', note: 'The King of the Hill window: the current king and recent ones, with their share of the family’s weight. Dethroned kings keep a decaying share.',
      columns: [['family', 'Family', 'text'], ['rank', 'Rank', 'number'], ['score', 'Score', 'score'], ['delta', 'Gain over previous', 'score'], ['weight', 'Weight', 'pct'],
        ['crowned', 'Crowned (epoch)', 'number'], ['dethroned', 'Dethroned (epoch)', 'number'], ['payout', 'Payout', 'badge'], ['override', 'Note', 'text']],
      rows: kings }],
    families: [{ type: 'table', title: 'Families', note: 'Every task family Swarm has run. Only active families pay emission.',
      columns: [['name', 'Family', 'text'], ['state', 'State', 'badge'], ['emissions', 'Emissions', 'badge'], ['environments', 'Environments', 'text'],
        ['version', 'Benchmark', 'mono'], ['description', 'Description', 'text']],
      rows: families.map(family => ({
        competitionId: String(family.family_id), name: family.name, state: family.family_state, emissions: family.emissions_state, environments: (family.environment_types || []).join(', '),
        version: family.benchmark_version, description: family.description,
      })) }],
  };
}
