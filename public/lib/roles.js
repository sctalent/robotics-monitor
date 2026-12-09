// The permit describes the UID's current authority. Incentive and dividends describe the last epoch.
export function roleOf(row, ownerHotkey) {
  if (!row) return ['Unregistered'];
  const roles = [];
  if (ownerHotkey && row.hotkey === ownerHotkey) roles.push('Owner');
  if (row.is_burn_uid) roles.push('Burn');
  else if (row.mining_share > 0) roles.push('Miner');
  if (row.validator_permit) roles.push('Validator');
  else if (row.dividends > 0) roles.push('Dividend recipient');
  return roles.length ? roles : ['Registered'];
}

const graphIndexes = new WeakMap();

// Entries can outlive a UID registration. Match a recorded hotkey first so a recycled UID
// cannot silently transfer a historical submission or championship to its new occupant.
export function matchIdentity(entry, graph, ownerHotkey) {
  if (!entry || !graph?.neurons || (!entry.hotkey && entry.uid == null)) return entry;
  let index = graphIndexes.get(graph);
  if (!index) {
    index = { byKey: new Map(graph.neurons.map(row => [row.hotkey, row])), byUid: new Map(graph.neurons.map(row => [row.uid, row])) };
    graphIndexes.set(graph, index);
  }
  const row = entry.hotkey ? index.byKey.get(entry.hotkey) : index.byUid.get(Number(entry.uid));
  return { ...entry, uid: row?.uid ?? null, coldkey: row?.coldkey ?? null, hotkey: row?.hotkey || entry.hotkey || null, role: roleOf(row, ownerHotkey) };
}
