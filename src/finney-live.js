// The selective metagraph runtime API returns the requested SCALE fields in struct order.
// Unrequested fields are None. Bind the projections explicitly so a schema mismatch fails closed.
import { AccountId, Identity, Option, Storage, Struct, Tuple, Twox64Concat, Vector,
  bool, compactBn, compactNumber, u8, u16, u32, u64, u128 } from '@polkadot-api/substrate-bindings';

const account = AccountId(42);
function projection(fields) {
  const entries = Object.entries(fields);
  const indices = entries.map(([, [index]]) => index);
  const byIndex = new Map(Object.values(fields));
  const last = Math.max(...indices);
  const codec = Option(Tuple(compactNumber, ...Array.from({ length: last }, (_, i) =>
    byIndex.has(i + 1) ? Option(byIndex.get(i + 1)) : u8)));
  return { indices, decode(raw, netuid) {
    const row = codec.dec(raw);
    if (!row || row[0] !== netuid || indices.some(i => row[i] == null) ||
        row.some((value, i) => i > 0 && !byIndex.has(i) && value !== 0)) throw new Error('Incomplete Finney metagraph for SN' + netuid);
    return Object.fromEntries(entries.map(([name, [index]]) => [name, row[index]]));
  } };
}

const graphFields = projection({
  ownerHotkey: [5, account], ownerColdkey: [6, account], block: [7, compactNumber], tempo: [8, compactNumber],
  pool: [14, compactBn], alphaOut: [15, compactBn], injected: [17, compactBn],
  count: [30, compactNumber], maxUids: [31, compactNumber], registrationCost: [32, compactBn], registrationAllowed: [34, bool],
  hotkeys: [52, Vector(account)], coldkeys: [53, Vector(account)], active: [56, Vector(bool)], permits: [57, Vector(bool)],
  emission: [60, Vector(compactBn)], dividends: [61, Vector(compactNumber)], incentives: [62, Vector(compactNumber)],
});
const incentiveFields = projection({ incentives: [62, Vector(compactNumber)] });
const weightsCodec = Option(Struct({
  netuid: compactNumber, weights: Vector(compactBn), burn: compactBn, recycle: compactBn, owner: compactBn,
  validator: compactBn, miner: compactBn, rootBaseline: compactBn, rootShare: compactBn, lease: bool,
  gamma: Vector(Tuple(compactNumber, compactBn)),
}));
const mechArgs = Tuple(u16, u8, Vector(u16));
const taoUnits = raw => Number(raw) / 1e9;
const fraction64 = raw => Number(raw) / Number(0xffffffffffffffffn);
const hexBytes = bytes => '0x' + Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('');

function runtimeCall(method, params, hash) {
  return { method: 'state_call', params: ['SubnetInfoRuntimeApi_' + method, hexBytes(params), hash] };
}

function mechCall(netuid, id, fields, hash) {
  return runtimeCall('get_selective_mechagraph', mechArgs.enc([netuid, id, fields.indices]), hash);
}

const palletKey = Storage('SubtensorModule');
const configFields = [
  ['MechanismCountCurrent', Twox64Concat, u8, 1], ['MechanismEmissionSplit', Twox64Concat, Vector(u16), null],
  ['MinerBurned', Identity, u128, 0n], ['SubnetExcessTao', Identity, u64, 0n],
].map(([name, hash, codec, fallback]) => ({ key: palletKey(name, [u16, hash]), codec, fallback }));

async function finalizedInputs(endpoint, netuids, hash) {
  const blockKey = Storage('System')('Number').enc();
  const timeKey = Storage('Timestamp')('Now').enc();
  const keys = [blockKey, timeKey, ...netuids.flatMap(n => configFields.map(f => f.key.enc(n)))];
  const result = await rpcBatch(endpoint, [
    { method: 'state_queryStorageAt', params: [keys, hash] },
    runtimeCall('get_block_emission', [], hash),
  ]);
  const storage = result[0]?.[0];
  if (storage?.block !== hash) throw new Error('Finney returned a different storage block.');
  const values = new Map(storage.changes);
  if (!keys.every(k => values.has(k))) throw new Error('Incomplete Finney storage response.');
  const block = u32.dec(values.get(blockKey));
  const time = Number(u64.dec(values.get(timeKey)));
  const network = taoUnits(u64.dec(result[1]));
  if (!block || !(network > 0) || time < Date.now() - 120000 || time > Date.now() + 30000) throw new Error('Finney emission or block time is unavailable.');
  const configs = netuids.map(n => {
    const [count, split, burned, excess] = configFields.map(({ key, codec, fallback }) => {
      const raw = values.get(key.enc(n));
      return raw == null ? fallback : codec.dec(raw);
    });
    if (!count) throw new Error('Missing mechanism count for SN' + n);
    const shares = split?.length === count ? split.map(s => s / 65535) : Array(count).fill(1 / count);
    shares[0] += 1 - shares.reduce((a, b) => a + b, 0);
    return { netuid: n, shares, burned: Number(burned) / 2 ** 32, excess: taoUnits(excess) };
  });
  return { block, capturedAt: new Date(time).toISOString(), network, configs };
}

function splitAt(netuid, raw, block) {
  const split = weightsCodec.dec(raw);
  if (split?.netuid !== netuid) throw new Error('Incomplete emission split for SN' + netuid);
  const slots = ['burn', 'recycle', 'owner', 'validator', 'miner'];
  const fractions = Object.fromEntries(slots.map(key => [key, fraction64(split[key])]));
  const gamma = split.gamma.map(([target_netuid, weight]) => ({ target_netuid, share: fraction64(weight) }));
  if (Math.abs([...Object.values(fractions), ...gamma.map(row => row.share)].reduce((a, b) => a + b, 0) - 1) > 1e-8) {
    throw new Error('Invalid emission distribution for SN' + netuid);
  }
  return { ...fractions, gamma_shares: gamma, observedBlock: block };
}

async function finalizedSubnet(endpoint, hash, head, { netuid, shares, burned, excess }) {
  const extra = shares.map((share, id) => ({ share, id })).filter(m => m.id > 0 && m.share > 0);
  const result = await rpcBatch(endpoint, [
    mechCall(netuid, 0, graphFields, hash), runtimeCall('get_subnet_emission_weights_v2', u16.enc(netuid), hash),
    priceCall(netuid, '0x' + head.block.toString(16)), ...extra.map(m => mechCall(netuid, m.id, incentiveFields, hash)),
  ]);
  const g = graphFields.decode(result[0], netuid);
  const count = g.count;
  if (g.block !== head.block || [g.hotkeys, g.coldkeys, g.active, g.permits, g.emission, g.dividends, g.incentives].some(values => values.length !== count)) {
    throw new Error('Inconsistent Finney UID data for SN' + netuid);
  }
  const mining = Array(count).fill(0);
  function addIncentive(incentives, share) {
    if (incentives.length !== count) throw new Error('Incomplete mechanism incentives for SN' + netuid);
    const total = incentives.reduce((a, b) => a + b, 0);
    if (total) incentives.forEach((value, uid) => { mining[uid] += share * value / total; });
  }
  addIncentive(g.incentives, shares[0]);
  extra.forEach((m, i) => addIncentive(incentiveFields.decode(result[3 + i], netuid).incentives, m.share));
  const neurons = g.hotkeys.map((hotkey, uid) => ({
    uid, hotkey, coldkey: g.coldkeys[uid], active: g.active[uid], validator_permit: g.permits[uid],
    emission_tao: taoUnits(g.emission[uid]), dividends: g.dividends[uid] / 65535, incentive: g.incentives[uid] / 65535,
    is_burn_uid: hotkey === g.ownerHotkey || g.coldkeys[uid] === g.ownerColdkey, mining_share: mining[uid],
  }));
  const graph = { netuid, block_number: head.block, captured_at: head.capturedAt, tempo: g.tempo, neuron_count: count, neurons };
  const economy = { owner_hotkey: g.ownerHotkey, owner_coldkey: g.ownerColdkey, tao_in_pool_tao: taoUnits(g.pool), alpha_out_emission: taoUnits(g.alphaOut),
    registration_cost_tao: taoUnits(g.registrationCost), registration_allowed: g.registrationAllowed, open_slots: Math.max(0, g.maxUids - count), miner_burned_fraction: burned };
  const price = decodePrice(result[2]);
  const summary = chainSummary(economy, graph, { flow: { injected: taoUnits(g.injected), excess, network: head.network, block: head.block },
    split: splitAt(netuid, result[1], head.block), prices: { now: price }, priceBlock: head.block, pricedAt: head.capturedAt });
  return { summary, graph };
}

async function readFinalizedChain(endpoint, netuids, selected) {
  const hash = await finneyRpc(endpoint, 'chain_getFinalizedHead', []);
  if (!/^0x[0-9a-f]{64}$/i.test(hash)) throw new Error('Invalid finalized hash.');
  const head = await finalizedInputs(endpoint, netuids, hash);
  const rows = await Promise.all(head.configs.map(config => finalizedSubnet(endpoint, hash, head, config)));
  return { data: { source: 'finney', block: head.block, economicsAt: head.capturedAt, pricedAt: head.capturedAt,
    priceBlock: head.block, pricesUnavailable: rows.some(r => !r.summary.price),
    subnets: Object.fromEntries(rows.map((row, i) => [netuids[i], row.summary])),
    ...(selected != null ? { metagraph: rows[0].graph } : {}) } };
}
