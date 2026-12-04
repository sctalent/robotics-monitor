// Chain data for any subnet: metagraph, economics, owner allocation and the finalized alpha spot price.
const FINNEY_RPC = 'https://lite.chain.opentensor.ai';
const FALLBACK_FINNEY_RPC = 'https://bittensor-finney.api.onfinality.io/public';
// Archive nodes keep old state, so they can answer the price a day and a week ago.
const ARCHIVE_RPCS = ['https://archive.chain.opentensor.ai', FALLBACK_FINNEY_RPC];
const BLOCKS_PER_DAY = 7200;
// Of the alpha a subnet emits, the owner takes 18% and miners and validators 41% each.
const MINER_CUT = 0.41;
const ALPHA_PRECOMPILE = '0x0000000000000000000000000000000000000808';
// ABI selector for getAlphaPrice(uint16); the netuid follows as a 32-byte argument.
const ALPHA_PRICE_SELECTOR = '0x69e38bc3';

async function readMetagraph(netuid) {
  return (await upstream(CHAIN + '/subnets/' + netuid + '/metagraph', 'Metagraphed')).data;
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

// Spot price of every netuid at the finalized block, from a fast node (about 0.3 s for all of them). With history,
// also the price a day (7200 blocks) and a week earlier from an archive node, which takes 10 to 30 s: the build asks
// for it every run, and the page uses the build's past prices with its own live price.
async function readSpotPrices(netuids, { history = false } = {}) {
  let current, lastError;
  for (const endpoint of [FINNEY_RPC, ...ARCHIVE_RPCS]) {
    try {
      const block = await finneyRpc(endpoint, 'eth_getBlockByNumber', ['finalized', false], 8000);
      const number = Number(block.number);
      const time = Number(block.timestamp) * 1000;
      if (!Number.isSafeInteger(number) || Math.abs(Date.now() - time) > 180000) throw new Error('Finney returned an outdated finalized block.');
      const results = await rpcBatch(endpoint, netuids.map(netuid => priceCall(netuid, block.number)), 10000);
      current = { number, time, prices: Object.fromEntries(netuids.map((netuid, index) => [netuid, { now: decodePrice(results[index]) }])) };
      break;
    } catch (error) { lastError = error; }
  }
  if (!current) throw lastError;
  if (history) {
    const hex = value => '0x' + value.toString(16);
    for (const endpoint of ARCHIVE_RPCS) {
      try {
        const calls = netuids.flatMap(netuid => [priceCall(netuid, hex(current.number - BLOCKS_PER_DAY)), priceCall(netuid, hex(current.number - 7 * BLOCKS_PER_DAY))]);
        const results = await rpcBatch(endpoint, calls, 45000);
        netuids.forEach((netuid, index) => Object.assign(current.prices[netuid], {
          dayAgo: decodePrice(results[index * 2]), weekAgo: decodePrice(results[index * 2 + 1]),
        }));
        break;
      } catch { /* The changes stay empty this run. */ }
    }
  }
  return { block: current.number, capturedAt: new Date(current.time).toISOString(), prices: current.prices };
}

async function readPrice(netuid) {
  try { return await finalizedPrice(FINNEY_RPC, netuid); }
  catch { return finalizedPrice(FALLBACK_FINNEY_RPC, netuid); }
}

// What part of a UID's last-epoch emission is mining. Emission is incentive × the miner pool plus dividends ×
// the validator pool; both pools are equal (41% of the epoch each), so a UID that does both is split by its
// incentive and dividends. Validator permits say nothing about it: many permit holders mine.
function miningEmission(row) {
  const emission = row.emission_tao > 0 ? row.emission_tao : 0;
  const incentive = row.incentive > 0 ? row.incentive : 0;
  const dividends = row.dividends > 0 ? row.dividends : 0;
  return incentive ? emission * incentive / (incentive + dividends) : 0;
}

// options: the subnet's share of the TAO all subnets receive per block, and spot prices now, a day and a week ago.
function chainSummary(economy, graph, { taoShare = null, prices = null, pricedAt = null, priceBlock = null } = {}) {
  const neurons = graph?.neurons || [];
  // The burn UID's incentive is burned, not earned.
  const mining = neurons.map(row => ({ row, alpha: miningEmission(row) })).filter(item => item.alpha > 0);
  const earning = mining.filter(item => !item.row.is_burn_uid).sort((a, b) => b.alpha - a.alpha);
  const operators = new Map();
  for (const { row, alpha } of earning) {
    const group = operators.get(row.coldkey) || { coldkey: row.coldkey, uids: [], emission: 0 };
    group.uids.push(row.uid);
    group.emission += alpha;
    operators.set(row.coldkey, group);
  }
  const total = earning.reduce((sum, item) => sum + item.alpha, 0);
  const burned = mining.filter(item => item.row.is_burn_uid);
  const burnedAlpha = burned.reduce((sum, item) => sum + item.alpha, 0);
  // Shares are of the whole miner pool, burned incentive included, as Taostats shows them (they add up to 100%).
  const pool = total + burnedAlpha;
  const price = finite(prices?.now) ?? finite(economy?.spot_price_tao);
  const alphaOut = finite(economy?.alpha_out_emission);
  const burnedFraction = pool ? burnedAlpha / pool : finite(economy?.miner_burned_fraction);
  const change = past => price && finite(past) ? price / past - 1 : null;
  return {
    block: graph?.block_number ?? economy?.block ?? null,
    capturedAt: graph?.captured_at || null,
    price, priceBlock, pricedAt,
    // Kept so the page can recompute the changes against its own live price.
    priceDayAgo: finite(prices?.dayAgo), priceWeekAgo: finite(prices?.weekAgo),
    priceChange1d: change(prices?.dayAgo),
    priceChange7d: change(prices?.weekAgo),
    // Share of the TAO emitted per block across all subnets, not Metagraphed's emission_share.
    emissionShare: finite(taoShare),
    shareBasis: 'tao-emission',
    taoPerBlock: taoEmission(economy),
    taoInPerBlock: finite(economy?.tao_in_emission_tao),
    poolTao: finite(economy?.tao_in_pool_tao),
    registrationCost: finite(economy?.registration_cost_tao),
    registrationAllowed: economy?.registration_allowed ?? null,
    openSlots: finite(economy?.open_slots),
    ownerHotkey: economy?.owner_hotkey || null,
    ownerColdkey: economy?.owner_coldkey || null,
    uids: graph ? neurons.length : null,
    validators: graph ? neurons.filter(row => row.validator_permit && row.dividends > 0).length : finite(economy?.validator_count),
    validatorPermits: graph ? neurons.filter(row => row.validator_permit).length : null,
    earningMiners: earning.length,
    earningColdkeys: operators.size,
    minerEmission: graph ? total : null,
    // The miners' cut of a day's alpha and the part of it burned: what Taostats shows as unburned / all. The last
    // epoch (minerEmission) can pay out less than the cut, as on SN131.
    minerPoolPerDay: alphaOut == null ? null : alphaOut * BLOCKS_PER_DAY * MINER_CUT,
    minerBurnedFraction: burnedFraction,
    burnedEmission: graph ? burnedAlpha : null,
    burnedShare: graph && pool ? burnedAlpha / pool : null,
    burnUids: burned.map(item => item.row.uid),
    epochEmission: graph ? neurons.reduce((sum, row) => sum + (row.emission_tao > 0 ? row.emission_tao : 0), 0) : null,
    topMiners: earning.slice(0, 5).map(({ row, alpha }) => ({ uid: row.uid, hotkey: row.hotkey, coldkey: row.coldkey, emission: alpha })),
    topOperators: [...operators.values()].sort((a, b) => b.emission - a.emission).slice(0, 5)
      .map(group => ({ ...group, share: pool ? group.emission / pool : null })),
  };
}

// The TAO a subnet is emitted per block: what goes straight into its pool (SubnetTaoInEmission) plus the excess
// (SubnetExcessTao), the part above what the pool takes at the current price. Together they share out the whole
// block emission; tao_in alone leaves out most of it (0.19 of 0.5 τ on 4 Dec 2026) and skews every share.
function taoEmission(row) {
  if (!row) return null;
  const parts = [row.tao_in_emission_tao, row.excess_tao].map(value => value > 0 ? value : 0);
  return Number.isFinite(row.tao_in_emission_tao) ? parts[0] + parts[1] : null;
}

// Each subnet's share of the TAO emitted per block across every subnet.
function taoShares(subnets) {
  const total = (subnets || []).reduce((sum, row) => sum + (taoEmission(row) || 0), 0);
  return new Map((subnets || []).map(row => [row.netuid, total > 0 ? (taoEmission(row) || 0) / total : null]));
}

// The on-chain roles of a metagraph row, from what it earns: incentive makes it a miner (the burn UID's is burned),
// dividends a validator. A permit holder that earns nothing counts as a validator.
function roleOf(row, ownerHotkey) {
  if (!row) return ['Unregistered'];
  const roles = [];
  if (row.incentive > 0) roles.push(row.is_burn_uid ? 'Burn' : 'Miner');
  if (row.dividends > 0 || (row.validator_permit && !(row.incentive > 0))) roles.push('Validator');
  if (!roles.length) roles.push(row.is_burn_uid ? 'Burn' : 'Miner');
  return ownerHotkey && row.hotkey === ownerHotkey ? ['Owner', ...roles] : roles;
}

// Chain figures for every followed subnet, read live: the page polls this between build snapshots.
async function readChainLive() {
  const netuids = SUBNETS.map(subnet => subnet.netuid);
  const [economics, graphs, spot] = await Promise.all([
    upstream(CHAIN + '/economics?limit=300', 'Metagraphed').then(result => result.data.data),
    Promise.all(netuids.map(netuid => readMetagraph(netuid).then(result => result.data, () => null))),
    readSpotPrices(netuids).catch(() => null),
  ]);
  const shares = taoShares(economics.subnets);
  const subnets = {};
  netuids.forEach((netuid, index) => {
    const economy = economics.subnets.find(row => row.netuid === netuid) || null;
    subnets[netuid] = chainSummary(economy, graphs[index], {
      taoShare: shares.get(netuid), prices: spot?.prices?.[netuid], pricedAt: spot?.capturedAt || null, priceBlock: spot?.block || null,
    });
  });
  return { data: { subnets, economicsAt: economics.captured_at || null, priceBlock: spot?.block || null, pricedAt: spot?.capturedAt || null,
    pricesUnavailable: !spot } };
}

// Give every champion and leader its current UID, coldkey and role from the metagraph.
// Sources list entrants by hotkey, by UID or both; the hotkey wins when both are given.
function identify(competitions, graph, ownerHotkey) {
  if (!graph?.neurons?.length) return competitions;
  const byHotkey = new Map(graph.neurons.map(row => [row.hotkey, row]));
  const byUid = new Map(graph.neurons.map(row => [row.uid, row]));
  const fill = entry => {
    if (!entry) return entry;
    const row = entry.hotkey ? byHotkey.get(entry.hotkey) : entry.uid != null ? byUid.get(Number(entry.uid)) : null;
    if (!row) return entry.hotkey ? { ...entry, uid: null, role: ['Unregistered'] } : entry;
    return { ...entry, uid: row.uid, hotkey: entry.hotkey || row.hotkey, coldkey: row.coldkey, role: roleOf(row, ownerHotkey) };
  };
  return competitions.map(item => ({ ...item, champion: fill(item.champion), leaders: (item.leaders || []).map(fill) }));
}
