// Chain data for any subnet: metagraph, economics, owner allocation and the finalized alpha spot price.
const FINNEY_RPC = 'https://lite.chain.opentensor.ai';
const FALLBACK_FINNEY_RPC = 'https://bittensor-finney.api.onfinality.io/public';
// Archive nodes keep old state, so they can answer the price a day and a week ago.
const ARCHIVE_RPCS = ['https://archive.chain.opentensor.ai', FALLBACK_FINNEY_RPC];
const BLOCKS_PER_DAY = 7200;
const ALPHA_PRECOMPILE = '0x0000000000000000000000000000000000000808';
// ABI selector for getAlphaPrice(uint16); the netuid follows as a 32-byte argument.
const ALPHA_PRICE_SELECTOR = '0x69e38bc3';

async function readMetagraph(netuid) {
  const base = CHAIN + '/subnets/' + netuid;
  const { data: { data: catalog } } = await upstream(base + '/mechanisms', 'Metagraphed');
  const mechanisms = catalog.mechanisms;
  if (!Array.isArray(mechanisms) || !mechanisms.length || mechanisms.length !== catalog.mechanism_count ||
      mechanisms.some(m => !Number.isFinite(m.emission_split) || m.emission_split < 0) ||
      Math.abs(mechanisms.reduce((sum, m) => sum + m.emission_split, 0) - 1) > 0.001) {
    throw new Error('SN' + netuid + ' mechanism allocation is unavailable.');
  }
  const funded = mechanisms.filter(m => m.emission_split > 0);
  const graphs = await Promise.all(funded.map(async m => {
    const path = '/metagraph' + (m.mechid ? '?mechid=' + m.mechid : '');
    return (await upstream(base + path, 'Metagraphed')).data;
  }));
  const result = graphs[0];
  const shares = new Map(result.data.neurons.map(row => [row.hotkey, 0]));
  for (const [index, { data: graph }] of graphs.entries()) {
    if (graph.block_number !== result.data.block_number || graph.neuron_count !== graph.neurons.length ||
        graph.neurons.length !== shares.size || (graph.mechid ?? 0) !== funded[index].mechid) {
      throw new Error('SN' + netuid + ' mechanism metagraphs are incomplete or from different blocks.');
    }
    const total = graph.neurons.reduce((sum, row) => sum + row.incentive, 0);
    for (const row of graph.neurons) {
      if (!shares.has(row.hotkey) || !Number.isFinite(row.incentive) || row.incentive < 0) {
        throw new Error('SN' + netuid + ' mechanism incentives are unavailable.');
      }
      if (total > 0) shares.set(row.hotkey, shares.get(row.hotkey) + funded[index].emission_split * row.incentive / total);
    }
  }
  return { ...result, data: { ...result.data, neurons: result.data.neurons.map(row => ({ ...row, mining_share: shares.get(row.hotkey) })) } };
}

async function readEconomics(netuid) {
  const { data } = (await upstream(CHAIN + '/economics?netuid=' + netuid + '&limit=1', 'Metagraphed')).data;
  const subnet = data.subnets.find(row => row.netuid === netuid);
  if (!subnet) throw new Error('SN' + netuid + ' economics are unavailable.');
  return {
    data: {
      spotPrice: subnet.spot_price_tao, poolTaoPerBlock: subnet.tao_in_emission_tao,
      ownerHotkey: subnet.owner_hotkey, capturedAt: data.captured_at, block: subnet.block,
    },
  };
}

async function readOwnerCut(netuid) {
  const { data } = (await upstream(CHAIN + '/subnets/' + netuid + '/owner-cut', 'Metagraphed')).data;
  return {
    data: {
      hotkey: data.owner_hotkey, coldkey: data.owner_coldkey, days: data.window_days,
      rate: data.accrual?.owner_cut, accruedAlpha: data.accrual?.alpha,
    },
  };
}

async function finneyRpc(endpoint, method, params, timeout = 4000) {
  const response = await fetch(endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...monitorAgent },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
    signal: AbortSignal.timeout(timeout),
  });
  if (!response.ok) throw new SourceError('Finney RPC', response);
  const { result, error } = await response.json();
  if (error || result == null) throw new Error('Finney RPC returned no result for ' + method + '.');
  return result;
}

async function finalizedPrice(endpoint, netuid) {
  const block = await finneyRpc(endpoint, 'eth_getBlockByNumber', ['finalized', false]);
  const blockNumber = Number(block.number);
  const time = Number(block.timestamp) * 1000;
  const age = Date.now() - time;
  if (!Number.isSafeInteger(blockNumber) || blockNumber <= 0 || !Number.isFinite(age) || age < -30000 || age > 120000) {
    throw new Error('Finney returned an outdated or invalid finalized block.');
  }
  const call = ALPHA_PRICE_SELECTOR + netuid.toString(16).padStart(64, '0');
  const raw = await finneyRpc(endpoint, 'eth_call', [{ to: ALPHA_PRECOMPILE, data: call }, block.number]);
  if (typeof raw !== 'string' || !/^0x[a-f0-9]{64}$/i.test(raw)) throw new Error('Finney returned an invalid alpha price.');
  const spotPrice = Number(BigInt(raw)) / 1e18;
  if (spotPrice <= 0) throw new Error('SN' + netuid + ' has no positive spot price at this block.');
  return { data: { spotPrice, block: blockNumber, capturedAt: new Date(time).toISOString() } };
}

async function rpcBatch(endpoint, calls, timeout = 12000) {
  const response = await fetch(endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...monitorAgent },
    body: JSON.stringify(calls.map((call, id) => ({ jsonrpc: '2.0', id, ...call }))),
    signal: AbortSignal.timeout(timeout),
  });
  if (!response.ok) throw new SourceError('Finney RPC', response);
  const results = await response.json();
  if (!Array.isArray(results)) throw new Error('Finney RPC did not answer the batch.');
  return Object.fromEntries(results.map(item => [item.id, item.result]));
}

function priceCall(netuid, block) {
  return { method: 'eth_call', params: [{ to: ALPHA_PRECOMPILE, data: ALPHA_PRICE_SELECTOR + netuid.toString(16).padStart(64, '0') }, block] };
}

function decodePrice(raw) {
  if (typeof raw !== 'string' || !/^0x[a-f0-9]{64}$/i.test(raw)) return null;
  const value = Number(BigInt(raw)) / 1e18;
  return value > 0 ? value : null;
}

// Providers can return HTTP 200 with errors for individual calls. Keep successful quotes and
// request only the missing ones from the next provider, at the same blocks.
async function fillPrices(endpoint, prices, blocks, timeout) {
  const missing = Object.entries(prices).flatMap(([netuid, quotes]) => Object.entries(blocks)
    .filter(([period]) => quotes[period] == null)
    .map(([period, block]) => ({ netuid: Number(netuid), period, block })));
  const results = await rpcBatch(endpoint, missing.map(({ netuid, block }) => priceCall(netuid, '0x' + block.toString(16))), timeout);
  for (const [index, { netuid, period }] of missing.entries()) prices[netuid][period] = decodePrice(results[index]);
  return missing.every(({ netuid, period }) => prices[netuid][period] != null);
}

// Spot price of every netuid at the finalized block, from a fast node (about 0.3 s for all of them). With history,
// also the price a day (7200 blocks) and a week earlier from an archive node, which takes 10 to 30 s: the build asks
// for it every run, and the page uses the build's past prices with its own live price.
async function readSpotPrices(netuids, { history = false } = {}) {
  const prices = Object.fromEntries(netuids.map(netuid => [netuid, {}]));
  let number, time, lastError;
  for (const endpoint of [FINNEY_RPC, ...ARCHIVE_RPCS]) {
    try {
      if (number == null) {
        const block = await finneyRpc(endpoint, 'eth_getBlockByNumber', ['finalized', false], 8000);
        const height = Number(block.number);
        time = Number(block.timestamp) * 1000;
        if (!Number.isSafeInteger(height) || height <= 0 || !Number.isFinite(time) || Math.abs(Date.now() - time) > 180000) {
          throw new Error('Finney returned an invalid or outdated finalized block.');
        }
        number = height;
      }
      if (await fillPrices(endpoint, prices, { now: number }, 10000)) break;
    } catch (error) { lastError = error; }
  }
  if (!netuids.some(netuid => prices[netuid].now != null)) throw lastError || new Error('Finney returned no spot prices.');
  if (history) {
    const blocks = { dayAgo: number - BLOCKS_PER_DAY, weekAgo: number - 7 * BLOCKS_PER_DAY };
    for (const endpoint of ARCHIVE_RPCS) {
      try {
        if (await fillPrices(endpoint, prices, blocks, 45000)) break;
      } catch { /* The changes stay empty this run. */ }
    }
  }
  return { block: number, capturedAt: new Date(time).toISOString(), prices };
}

async function readPrice(netuid) {
  try { return await finalizedPrice(FINNEY_RPC, netuid); }
  catch { return finalizedPrice(FALLBACK_FINNEY_RPC, netuid); }
}

async function readEmissionSplits() {
  const { data: { data } } = await upstream(CHAIN + '/chain/emission-splits', 'Metagraphed');
  return new Map(data.subnets.map(row => [row.netuid, { ...row, observedBlock: data.observed_block }]));
}

async function readEmissionFlows() {
  const { data: { data } } = await upstream(CHAIN + '/chain/emission-pipeline', 'Metagraphed');
  if (!(data.block_emission_tao > 0)) throw new Error('Network block emission is unavailable.');
  return new Map(data.subnets.map(row => [row.netuid, {
    block: data.chain_state.block, injected: finite(row.tao_in_emission), excess: finite(row.excess_tao),
    network: data.block_emission_tao,
  }]));
}

function chainSummary(economy, graph, { flow, split, prices, pricedAt = null, priceBlock = null } = {}) {
  const neurons = graph?.neurons || [];
  const mining = neurons.filter(row => row.mining_share > 0);
  const earning = mining.filter(row => !row.is_burn_uid).sort((a, b) => b.mining_share - a.mining_share);
  const operators = new Map();
  for (const row of earning) {
    const group = operators.get(row.coldkey) || { coldkey: row.coldkey, uids: [], share: 0 };
    group.uids.push(row.uid);
    group.share += row.mining_share;
    operators.set(row.coldkey, group);
  }
  const price = finite(prices?.now) ?? finite(economy?.spot_price_tao);
  const alphaOut = finite(economy?.alpha_out_emission);
  const minerPoolPerDay = alphaOut != null && Number.isFinite(split?.miner) ? alphaOut * BLOCKS_PER_DAY * split.miner : null;
  const change = past => price && finite(past) ? price / past - 1 : null;
  return {
    block: graph?.block_number ?? economy?.block ?? null,
    capturedAt: graph?.captured_at || null,
    price, priceBlock: prices?.now ? priceBlock : null, pricedAt: prices?.now ? pricedAt : null,
    // Kept so the page can recompute the changes against its own live price.
    priceDayAgo: finite(prices?.dayAgo), priceWeekAgo: finite(prices?.weekAgo),
    priceChange1d: change(prices?.dayAgo),
    priceChange7d: change(prices?.weekAgo),
    // The TAO injected into the pool as a share of all TAO emitted per block (Taostats' "Injected %"), not
    // Metagraphed's emission_share.
    emissionShare: flow?.injected != null ? flow.injected / flow.network : null,
    totalEmissionShare: flow?.injected != null && flow.excess != null ? (flow.injected + flow.excess) / flow.network : null,
    emissionBlock: flow?.block ?? null,
    emissionSplit: split ? { burn: split.burn, recycle: split.recycle, owner: split.owner, validator: split.validator,
      miner: split.miner, gamma: split.gamma_shares || [], validFrom: split.valid_from, observedBlock: split.observedBlock } : null,
    shareBasis: 'injected-of-emitted',
    taoPerBlock: flow?.injected ?? null,
    excessPerBlock: flow?.excess ?? null,
    poolTao: finite(economy?.tao_in_pool_tao),
    registrationCost: finite(economy?.registration_cost_tao),
    registrationAllowed: economy?.registration_allowed ?? null,
    openSlots: finite(economy?.open_slots),
    ownerHotkey: economy?.owner_hotkey || null,
    ownerColdkey: economy?.owner_coldkey || null,
    uids: graph ? neurons.length : null,
    validators: graph ? neurons.filter(row => row.validator_permit && row.dividends > 0).length : null,
    validatorPermits: graph ? neurons.filter(row => row.validator_permit).length : null,
    earningMiners: graph ? earning.length : null,
    earningColdkeys: graph ? operators.size : null,
    alphaOutPerDay: alphaOut == null ? null : alphaOut * BLOCKS_PER_DAY,
    minerPoolPerDay, minerBurnedFraction: finite(economy?.miner_burned_fraction),
    burnUids: mining.filter(row => row.is_burn_uid).map(row => row.uid),
    burnUidShare: graph ? mining.reduce((sum, row) => sum + (row.is_burn_uid ? row.mining_share : 0), 0) : null,
    epochEmission: graph ? neurons.reduce((sum, row) => sum + (row.emission_tao || 0), 0) : null,
    topMiners: earning.slice(0, 5).map(row => ({ uid: row.uid, hotkey: row.hotkey, coldkey: row.coldkey, share: row.mining_share })),
    topOperators: [...operators.values()].sort((a, b) => b.share - a.share).slice(0, 5),
  };
}

// Chain figures for every followed subnet, read live: the page polls this between build snapshots.
async function readChainLive(selected = null) {
  const netuids = selected == null ? SUBNETS.map(subnet => subnet.netuid) : [selected];
  for (const endpoint of [FINNEY_RPC, FALLBACK_FINNEY_RPC]) {
    try { return await readFinalizedChain(endpoint, netuids, selected); }
    catch { /* Try the next source if a finalized reading cannot be verified. */ }
  }
  const [economics, graphs, spot, splits, flows, tempo] = await Promise.all([
    upstream(CHAIN + '/economics?limit=300', 'Metagraphed').then(result => result.data.data),
    Promise.all(netuids.map(netuid => readMetagraph(netuid).then(result => result.data, () => null))),
    readSpotPrices(netuids).catch(() => null),
    readEmissionSplits().catch(() => null), readEmissionFlows().catch(() => null),
    selected == null ? null : upstream(CHAIN + '/subnets/' + selected + '/hyperparameters', 'Metagraphed')
      .then(result => finite(result.data.data.hyperparameters.tempo), () => null),
  ]);
  const subnets = {};
  netuids.forEach((netuid, index) => {
    const economy = economics.subnets.find(row => row.netuid === netuid) || null;
    const missing = [];
    if (!economy) missing.push('economics');
    if (!graphs[index]) missing.push('metagraph');
    if (!splits?.has(netuid)) missing.push('emission split');
    if (!flows?.has(netuid)) missing.push('emission flows');
    if (selected != null && missing.length) throw new Error('SN' + netuid + ' is waiting for ' + missing.join(', ') + '.');
    subnets[netuid] = chainSummary(economy, graphs[index], {
      split: splits?.get(netuid), flow: flows?.get(netuid), prices: spot?.prices?.[netuid], pricedAt: spot?.capturedAt || null, priceBlock: spot?.block || null,
    });
    subnets[netuid].missing = missing;
  });
  return { data: { source: 'indexed', subnets, ...(selected != null ? { metagraph: { ...graphs[0], tempo } } : {}), economicsAt: economics.captured_at || null, priceBlock: spot?.block || null, pricedAt: spot?.capturedAt || null,
    pricesUnavailable: !spot } };
}

// Give every champion and leader its current UID, coldkey and role from the metagraph.
// Sources list entrants by hotkey, by UID or both; the hotkey wins when both are given.
function identify(competitions, graph, ownerHotkey) {
  const fill = entry => matchIdentity(entry, graph, ownerHotkey);
  return competitions.map(item => ({ ...item, champion: fill(item.champion), leaders: (item.leaders || []).map(fill) }));
}
