// THOR publishes customer payments and executed buybacks in a server-rendered table.
const THOR_REVENUE = 'https://thormachines.ai/revenue';
const THOR_COLUMNS = [['date', 'Date', 'text'], ['ref', 'Ref', 'mono'], ['type', 'Type', 'badge'],
  ['status', 'Status', 'text'], ['amount', 'Amount', 'text'], ['transaction', 'Transaction', 'mono']];
let thorPending;

async function fetchThorTransactions() {
  const response = await fetch(THOR_REVENUE, {
    headers: { Accept: 'text/html', ...monitorAgent }, signal: AbortSignal.timeout(55000),
  });
  if (!response.ok) throw new SourceError('THOR', response);
  // The revenue chart and wallet data can keep streaming after the transactions table.
  const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
  let html = '';
  try {
    for (let chunk = await reader.read(); !chunk.done; chunk = await reader.read()) {
      html += chunk.value;
      const end = html.lastIndexOf('</table>') + '</table>'.length;
      if (end < '</table>'.length) continue;
      const transactions = htmlTables(html.slice(0, end)).find(table =>
        table.headers.length === THOR_COLUMNS.length && THOR_COLUMNS.every(([, label], i) => table.headers[i] === label));
      if (transactions) {
        if (transactions.rows.some(cells => cells.length !== THOR_COLUMNS.length)) {
          throw new Error('THOR revenue transactions table has incomplete rows.');
        }
        return transactions.rows.map(cells => Object.fromEntries(THOR_COLUMNS.map(([key], i) => [key, cells[i]])));
      }
      html = html.slice(end);
    }
    throw new Error('THOR revenue transactions table could not be read.');
  } finally {
    await reader.cancel().catch(() => {});
  }
}

function readThorTransactions() {
  thorPending ||= fetchThorTransactions().finally(() => { thorPending = null; });
  return thorPending;
}

async function readThor() {
  await readThorTransactions();
  return { competitions: [], note: 'THOR publishes customer payments and executed buybacks in the Revenue tab.' };
}

async function readThorDetails() {
  return {
    revenue: [{ type: 'table', title: 'Revenue and buybacks',
      note: 'Customer payments and executed SN112 alpha buybacks reported by THOR.',
      columns: THOR_COLUMNS, rows: await readThorTransactions() }],
  };
}
