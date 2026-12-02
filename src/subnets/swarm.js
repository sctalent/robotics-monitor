// SN124 Swarm: King of the Hill per family. The old api.swarm124.com is closed; the site serves the same data under /api.
const SWARM = 'https://swarm124.com/api';

async function readSwarm() {
  // family_metadata only describes the families of the returned rows, so ask for enough rows to see every family.
  const { data: catalog } = await upstream(SWARM + '/leaderboard?page_size=100', 'Swarm');
  const families = Object.values(catalog.family_metadata || {});
  const active = families.filter(family => family.emissions_state === 'active' || family.family_state === 'active');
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
      note: family.description || null,
    };
  }));
  const archived = families.length - active.length;
  return { competitions, note: archived ? archived + ' archived families are not shown.' : null };
}
