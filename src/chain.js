// Chain data for any subnet: metagraph, economics, owner allocation and the finalized alpha spot price.
const FINNEY_RPC = 'https://lite.chain.opentensor.ai';
const FALLBACK_FINNEY_RPC = 'https://bittensor-finney.api.onfinality.io/public';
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

async function finneyRpc(endpoint, method, params) {
  const response = await fetch(endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...monitorAgent },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
    signal: AbortSignal.timeout(4000),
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

async function readPrice(netuid) {
  try { return await finalizedPrice(FINNEY_RPC, netuid); }
  catch { return finalizedPrice(FALLBACK_FINNEY_RPC, netuid); }
}

// Metagraphed reports price changes in percent; the monitor stores every share as a fraction.
function percent(value) {
  return finite(value) == null ? null : value / 100;
}

function chainSummary(economy, graph) {
  const neurons = graph?.neurons || [];
  const miners = neurons.filter(row => !row.validator_permit && !row.is_burn_uid);
  const earning = miners.filter(row => row.emission_tao > 0).sort((a, b) => b.emission_tao - a.emission_tao);
  const operators = new Map();
  for (const row of earning) {
    const group = operators.get(row.coldkey) || { coldkey: row.coldkey, uids: [], emission: 0 };
    group.uids.push(row.uid);
    group.emission += row.emission_tao;
    operators.set(row.coldkey, group);
  }
  const total = earning.reduce((sum, row) => sum + row.emission_tao, 0);
  return {
    block: graph?.block_number ?? economy?.block ?? null,
    capturedAt: graph?.captured_at || null,
    price: finite(economy?.spot_price_tao),
    priceChange1d: percent(economy?.alpha_price_change_1d),
    priceChange7d: percent(economy?.alpha_price_change_7d),
    emissionShare: finite(economy?.emission_share),
    taoPerBlock: finite(economy?.tao_in_emission_tao),
    poolTao: finite(economy?.tao_in_pool_tao),
    registrationCost: finite(economy?.registration_cost_tao),
    registrationAllowed: economy?.registration_allowed ?? null,
    openSlots: finite(economy?.open_slots),
    ownerHotkey: economy?.owner_hotkey || null,
    ownerColdkey: economy?.owner_coldkey || null,
    miners: graph ? miners.length : finite(economy?.miner_count),
    validators: graph ? neurons.filter(row => row.validator_permit).length : finite(economy?.validator_count),
    earningMiners: earning.length,
    earningColdkeys: operators.size,
    minerEmission: total,
    topMiners: earning.slice(0, 5).map(row => ({ uid: row.uid, hotkey: row.hotkey, coldkey: row.coldkey, emission: row.emission_tao })),
    topOperators: [...operators.values()].sort((a, b) => b.emission - a.emission).slice(0, 5)
      .map(group => ({ ...group, share: total ? group.emission / total : null })),
  };
}

// Fill in the UID and coldkey of champions and leaders that a source lists by hotkey only.
function identify(competitions, graph) {
  const byHotkey = new Map((graph?.neurons || []).map(row => [row.hotkey, row]));
  const fill = entry => {
    const row = entry?.hotkey && byHotkey.get(entry.hotkey);
    return row ? { ...entry, uid: entry.uid ?? row.uid, coldkey: entry.coldkey || row.coldkey } : entry;
  };
  return competitions.map(item => ({ ...item, champion: item.champion && fill(item.champion), leaders: (item.leaders || []).map(fill) }));
}
