// SN112 THOR: a marketplace for robotics training data. Its orderbook (labelling orders) is only published
// as a server-rendered page, so this adapter reads the table rows. A layout change makes it fail loudly.
const THOR = 'https://thormachines.ai';

function cellText(html) {
  return html.replace(/<[^>]+>/g, ' ').replace(/&amp;/g, '&').replace(/&#x27;|&#39;/g, "'").replace(/&quot;/g, '"')
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/\s+/g, ' ').trim();
}

async function readThor() {
  const response = await fetch(THOR + '/dashboard', { headers: { Accept: 'text/html', ...monitorAgent }, signal: AbortSignal.timeout(15000) });
  if (!response.ok) throw new SourceError('THOR', response);
  const page = await response.text();
  const rows = [...page.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/g)].map(match => [...match[1].matchAll(/<td[^>]*>([\s\S]*?)<\/td>/g)].map(cell => cellText(cell[1])))
    .filter(cells => /^THR-\d+$/.test(cells[0] || ''));
  if (!rows.length && !/Orderbook/.test(page)) throw new Error('THOR changed its orderbook page; no orders could be read.');
  const organisations = page.match(/(\d+)\s*(?:<!-- -->)?\s*<\/[^>]+>\s*<[^>]+>\s*organisations/)?.[1];
  return {
    competitions: rows.map(([id, task, pool, rate, fill, status]) => ({
      id, name: id + ' · ' + task.replace(/\s+(Pilot|Beta)$/i, ''), kind: 'Labelling order', status: status || null,
      stage: (status || '').toLowerCase() || null, url: THOR + '/dashboard', schedule: [], champion: null, leaders: [], entries: null,
      note: ['Reward pool ' + pool, rate && 'rate ' + rate, fill && 'filled ' + fill.replace(/\s+/g, ''), /pilot/i.test(task) ? 'pilot' : ''].filter(Boolean).join(' · '),
    })),
    note: 'THOR routes robotics data work (egocentric and teleoperation labelling) to approved mining organisations' +
      (organisations ? ' (' + organisations + ' approved)' : '') + '. Orders come from its public orderbook.',
  };
}

async function readThorPage(path) {
  const response = await fetch(THOR + path, { headers: { Accept: 'text/html', ...monitorAgent }, signal: AbortSignal.timeout(15000) });
  if (!response.ok) throw new SourceError('THOR', response);
  return response.text();
}

async function readThorDetails() {
  const [dashboard, revenue] = await Promise.all([readThorPage('/dashboard'), readThorPage('/dashboard/revenue').catch(() => '')]);
  const tables = htmlTables(dashboard);
  const find = (list, header) => list.find(table => table.headers.includes(header));
  const orders = find(tables, 'Reward pool');
  const miners = find(tables, 'Country');
  const transactions = find(htmlTables(revenue), 'Revenue status');
  if (!orders && !miners) throw new Error('THOR changed its dashboard; no tables could be read.');
  const asRows = (table, keys) => (table?.rows || []).filter(cells => cells.length >= keys.length - 1)
    .map(cells => Object.fromEntries(keys.map((key, index) => [key, cells[index] ?? ''])));
  return {
    orders: [
      { type: 'table', title: 'Orderbook', note: 'Customer orders for egocentric and teleoperation labelling, as THOR publishes them.',
        columns: [['order', 'Order', 'mono'], ['task', 'Task', 'text'], ['pool', 'Reward pool', 'text'], ['rate', 'Hourly rate', 'text'], ['fill', 'Fill', 'text'], ['status', 'Status', 'badge']],
        rows: asRows(orders, ['order', 'task', 'pool', 'rate', 'fill', 'status']) },
      { type: 'table', title: 'Mining organisations', note: 'Approved labelling firms. Only they take orders while quality scoring is calibrated.',
        columns: [['rank', 'Rank', 'text'], ['miner', 'Organisation', 'text'], ['country', 'Country', 'text'], ['description', 'Description', 'text'], ['score', 'Score', 'text']],
        rows: asRows(miners, ['rank', 'miner', 'country', 'description', 'score']) },
    ],
    revenue: [{ type: 'table', title: 'Deposits and buybacks', note: 'Customer deposits become revenue when buyers accept the work; buybacks purchase SN112 alpha.',
      columns: [['paid', 'Paid on', 'text'], ['type', 'Type', 'badge'], ['status', 'Revenue status', 'text'], ['amount', 'Amount', 'text'], ['transaction', 'Transaction', 'mono']],
      rows: asRows(transactions, ['paid', 'type', 'status', 'amount', 'transaction']).filter(row => !/^No transactions/.test(row.paid)) }],
  };
}
