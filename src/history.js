// Daily series from the same public index used by the monitor's chain views.
async function readSubnetHistory(netuid) {
  const base = CHAIN + '/subnets/' + netuid;
  const [candles, metagraph, lifecycle] = await Promise.allSettled([
    upstream(base + '/ohlc?interval=1d&days=90', 'Metagraphed prices'),
    upstream(base + '/history?window=90d', 'Metagraphed history'),
    upstream(CHAIN + '/chain/subnet-lifecycle?limit=500', 'Metagraphed lifecycle'),
  ]);
  const registeredAt = lifecycle.value?.data?.data?.entries?.find(row => row.netuid === netuid && row.event === 'registered')?.observed_at;
  const oldest = Date.parse(registeredAt);
  const sameRegistration = time => !Number.isFinite(oldest) || time >= oldest;
  const today = new Date().toISOString().slice(0, 10);
  const prices = candles.value?.data?.data?.candles;
  const points = metagraph.value?.data?.data?.points;
  if (!Array.isArray(prices) && !Array.isArray(points)) throw new Error('Daily chain history is unavailable.');
  return { data: {
    registeredAt: registeredAt || null,
    price: Array.isArray(prices) ? prices.flatMap(row => {
      const start = Date.parse(row.bucket_start_iso);
      if (!Number.isFinite(start) || !sameRegistration(start) || row.bucket_start_iso.slice(0, 10) >= today || !(finite(row.close) > 0)) return [];
      return [{ at: start + 86_400_000 - 1, price: row.close }];
    }) : null,
    metagraph: Array.isArray(points) ? points.flatMap(row => {
      const at = Date.parse(row.snapshot_date + 'T00:00:00Z');
      if (!Number.isFinite(at) || !sameRegistration(at) || row.snapshot_date > today) return [];
      return [{ at, uids: finite(row.neuron_count), epochEmission: finite(row.total_emission_alpha) }];
    }) : null,
  } };
}

async function readPublishedHistoryEvents() {
  const base = 'https://sctalent.github.io/robotics-monitor/api-data/';
  try {
    const { data } = await upstream(base + 'history-events.json', 'Published event history');
    return data;
  } catch (error) {
    if (error.status !== 404) throw error;
    const { data } = await upstream(base + 'events.json', 'Published events');
    return { data: data.data, coverageFrom: data.data.at(-1)?.at || data.checkedAt, through: data.checkedAt };
  }
}
