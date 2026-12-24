// One snapshot of every robotics subnet: competitions from its adapter, plus chain state and source health.
// It also lists subnets the Metagraphed registry tags as robotics that this monitor does not follow yet.
const COMPETITION_READERS = { 1: readApex, 49: readNepher, 58: readAttune, 80: readOpenRoboto, 112: readThor, 116: readCarbon, 124: readSwarm, 131: readUnidroid };
const COMPETITION_SOURCES = { 1: 'Apex competitions', 49: 'Nepher tournaments', 58: 'Attune Vector', 80: 'OpenRoboto seasons', 112: 'THOR revenue',
  116: 'Carbon boards', 124: 'Swarm King of the Hill', 131: 'Unidroid challenges' };
const NO_COMPETITIONS = {
  42: 'CADmind publishes no competition or leaderboard data. Chain, miners, GitHub and announcements are tracked.',
  44: 'Not a robotics subnet: Autonomy (formerly Score, computer vision on cameras) tests AI agents and machines in simulated copies of the real world. It publishes no competition data; chain, miners, GitHub and announcements are tracked.',
  72: 'Not a robotics subnet: this slot, once StreetVision (street imagery for autonomous driving), is now coldev, a software-development subnet. No competition data is published; chain, miners, GitHub and announcements are tracked.',
  78: 'Not a robotics subnet: Sentinel (vocence.ai) runs confidential MCP servers for AI agents. The slot was Loosh AI, then Vocence and UMI. No competition data is published; chain, miners, GitHub and announcements are tracked.',
};

async function timed(name, task) {
  const started = Date.now();
  try {
    const value = await task();
    return { value, health: { name, ok: true, latencyMs: Date.now() - started } };
  } catch (error) {
    return { value: null, health: { name, ok: false, latencyMs: Date.now() - started, error: error.message || 'Source unavailable.' } };
  }
}

async function readCandidates() {
  const { data } = (await upstream(CHAIN + '/subnets', 'Metagraphed')).data;
  const followed = new Set(SUBNETS.map(subnet => subnet.netuid));
  return (data.subnets || [])
    .filter(row => [...(row.derived_categories || []), ...(row.categories || [])].includes('robotics') && !followed.has(row.netuid))
    .map(row => ({ netuid: row.netuid, name: row.name || row.native_name || 'SN' + row.netuid,
      description: String(row.description || row.derived_description || '').slice(0, 200), website: row.website_url || null }));
}

async function readOverview() {
  const [economics, candidates, spot, splits, flows] = await Promise.all([
    timed('Chain economics', async () => (await upstream(CHAIN + '/economics?limit=300', 'Metagraphed')).data.data.subnets),
    readCandidates().catch(() => null),
    readSpotPrices(SUBNETS.map(subnet => subnet.netuid), { history: true }).catch(() => null),
    timed('Emission splits', readEmissionSplits), timed('Emission flows', readEmissionFlows),
  ]);
  const subnets = await Promise.all(SUBNETS.map(async subnet => {
    const reader = COMPETITION_READERS[subnet.netuid];
    const [graph, detail] = await Promise.all([
      timed('Metagraph', async () => (await readMetagraph(subnet.netuid)).data),
      reader ? timed(COMPETITION_SOURCES[subnet.netuid], reader) : { value: null, health: { name: 'Competitions', ok: true, latencyMs: 0 } },
    ]);
    const economy = economics.value?.find(row => row.netuid === subnet.netuid) || null;
    return {
      netuid: subnet.netuid, name: economy?.name || subnet.name,
      chain: chainSummary(economy, graph.value, { split: splits.value?.get(subnet.netuid), flow: flows.value?.get(subnet.netuid), prices: spot?.prices?.[subnet.netuid],
        pricedAt: spot?.capturedAt || null, priceBlock: spot?.block || null }),
      competitions: identify(detail.value?.competitions || [], graph.value, economy?.owner_hotkey),
      note: detail.value?.note || NO_COMPETITIONS[subnet.netuid] || null,
      health: [economics.health, graph.health, detail.health, splits.health, flows.health],
    };
  }));
  if (subnets.every(subnet => subnet.health.every(source => !source.ok))) throw new Error('Every robotics source is unavailable.');
  return { data: { subnets, candidates } };
}
