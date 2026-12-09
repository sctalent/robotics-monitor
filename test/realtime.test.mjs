import test from 'node:test';
import assert from 'node:assert/strict';
import { Option, Tuple, Vector, compactBn, compactNumber, u8, u16, u32, u64, bool } from '@polkadot-api/substrate-bindings';
import { serverSource } from '../scripts/bundle.mjs';
import { watchBlocks } from '../public/lib/live.js';
import { roleOf, matchIdentity } from '../public/lib/roles.js';

const hex = bytes => '0x' + Buffer.from(bytes).toString('hex');

test('consecutive finalized responses update the injected share, distribution and UID permit together', async t => {
  const bundle = 'const assets = {};\n' + await serverSource();
  const worker = (await import('data:text/javascript;base64,' + Buffer.from(bundle).toString('base64'))).default;
  let height = 100;
  const bytes32 = Vector(u8, 32);
  const fields = {
    5: bytes32, 6: bytes32, 7: compactNumber, 8: compactNumber, 14: compactBn, 15: compactBn, 17: compactBn,
    30: compactNumber, 31: compactNumber, 32: compactBn, 34: bool, 52: Vector(bytes32), 53: Vector(bytes32),
    56: Vector(bool), 57: Vector(bool), 60: Vector(compactBn), 61: Vector(compactNumber), 62: Vector(compactNumber),
  };
  const graph = Option(Tuple(compactNumber, ...Array.from({ length: 62 }, (_, i) => fields[i + 1] ? Option(fields[i + 1]) : u8)));
  const split = Option(Tuple(compactNumber, Vector(compactBn), ...Array(7).fill(compactBn), bool, Vector(Tuple(compactNumber, compactBn))));
  const max = 0xffffffffffffffffn;
  const owner = Array(32).fill(1), hotkey = Array(32).fill(2);
  const rpc = ({ id, method, params }) => {
    const hash = '0x' + height.toString(16).padStart(64, '0');
    let result;
    if (method === 'chain_getFinalizedHead') result = hash;
    else if (method === 'state_queryStorageAt') {
      assert.equal(params[1], hash);
      const values = [hex(u32.enc(height)), hex(u64.enc(BigInt(Date.now()))), null, null, null, hex(u64.enc(10000000n))];
      result = [{ block: hash, changes: params[0].map((key, i) => [key, values[i]]) }];
    } else if (method === 'eth_call') {
      assert.equal(Number(params[1]), height);
      result = '0x' + (10n ** 18n).toString(16).padStart(64, '0');
    } else {
      assert.equal(params[2], hash);
      if (params[0].endsWith('get_block_emission')) result = hex(u64.enc(500000000n));
      if (params[0].endsWith('get_selective_mechagraph')) {
        const row = Array(63).fill(0);
        Object.assign(row, { 0: 44, 5: owner, 6: owner, 7: height, 8: 360, 14: 1n, 15: 1000000000n,
          17: height === 100 ? 10000000n : 20000000n, 30: 1, 31: 256, 32: 1n, 34: true,
          52: [hotkey], 53: [height === 102 ? owner : hotkey], 56: [true], 57: [height > 100], 60: [100n], 61: [42], 62: [1] });
        result = hex(graph.enc(row));
      }
      if (params[0].endsWith('get_subnet_emission_weights_v2')) {
        const miner = height === 100 ? max / 2n : max / 4n;
        result = hex(split.enc([44, [], 0n, 0n, 0n, max - miner, miner, 0n, 0n, false, []]));
      }
    }
    assert.ok(result, method);
    return { jsonrpc: '2.0', id, result };
  };
  t.mock.method(globalThis, 'fetch', async (_url, init) => {
    const body = JSON.parse(init.body);
    return Response.json(Array.isArray(body) ? body.map(rpc).reverse() : rpc(body));
  });
  const read = async () => (await (await worker.fetch(new Request('https://monitor.test/api/chain?netuid=44'))).json()).data;
  for (const [expected, injected, miner, roles] of [
    [100, 0.02, 0.5, ['Miner', 'Dividend recipient']], [101, 0.04, 0.25, ['Miner', 'Validator']],
    [102, 0.04, 0.25, ['Burn', 'Validator']],
  ]) {
    height = expected;
    const data = await read();
    assert.equal(data.source, 'finney');
    const chain = data.subnets[44];
    assert.deepEqual([data.block, chain.emissionBlock, chain.emissionSplit.observedBlock, data.metagraph.block_number], Array(4).fill(height));
    assert.deepEqual([chain.emissionShare, chain.totalEmissionShare, chain.emissionSplit.miner, chain.minerPoolPerDay],
      [injected, injected + 0.02, miner, 7200 * miner]);
    const row = data.metagraph.neurons[0];
    assert.deepEqual(roleOf(row, chain.ownerHotkey), roles);
    assert.deepEqual(matchIdentity({ hotkey: row.hotkey, uid: 99 }, data.metagraph, chain.ownerHotkey).role, roles);
  }
});

test('head subscription catches updates during reads, ignores duplicates and polls after disconnect', async t => {
  const doc = new EventTarget();
  const win = new EventTarget();
  const sockets = [];
  class Socket {
    constructor() { sockets.push(this); }
    close() { this.onclose?.(); }
    send() {}
    head(n) { this.onmessage({ data: JSON.stringify({ method: 'chain_finalizedHead', params: { result: { number: n } } }) }); }
  }
  win.WebSocket = Socket;
  const originals = Object.fromEntries(['window', 'document', 'WebSocket'].map(k => [k, Object.getOwnPropertyDescriptor(globalThis, k)]));
  Object.assign(globalThis, { document: doc, window: win, WebSocket: Socket });
  t.after(() => { for (const [k, descriptor] of Object.entries(originals)) {
    if (descriptor) Object.defineProperty(globalThis, k, descriptor);
    else delete globalThis[k];
  } });
  t.mock.timers.enable({ apis: ['setTimeout'] });
  let calls = 0, release;
  watchBlocks(() => { calls++; if (calls === 1) return new Promise(resolve => { release = resolve; }); });
  const socket = sockets[0];
  socket.head('0x1'); socket.head('0x2');
  release();
  await Promise.resolve(); await Promise.resolve();
  assert.equal(calls, 2);
  socket.head('0x2');
  assert.equal(calls, 2);
  socket.close();
  t.mock.timers.tick(20000);
  assert.equal(calls, 3);
  assert.equal(sockets.length, 2);
  doc.hidden = true; doc.dispatchEvent(new Event('visibilitychange'));
  await Promise.resolve();
  t.mock.timers.tick(40000);
  assert.equal(calls, 3);
  doc.hidden = false; doc.dispatchEvent(new Event('visibilitychange'));
  assert.equal(calls, 4);
  win.dispatchEvent(new Event('pagehide'));
});
