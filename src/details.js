// Subnet detail tabs: each adapter's read<Name>Details() returns { <tab id>: [section, …] }, with sections of these shapes:
//   { type: 'facts', title, note, items: [[label, value, sub]] }
//   { type: 'table', title, note, columns: [[key, label, kind]], rows: [{ … }], search: true }
// Column kinds tell the page how to show a value: text, mono, number, score, pct, tao, date, badge, link ({ href, text }),
// and the identity kinds uid, role, hotkey, coldkey. Rows that carry a hotkey or UID get the current UID, coldkey and role here.
const DETAIL_READERS = {
  42: () => readCadmindDetails(), 49: () => readNepherDetails(), 58: () => readAttuneDetails(),
  112: () => readThorDetails(), 116: () => readCarbonDetails(), 124: () => readSwarmDetails(), 131: () => readUnidroidDetails(),
};

const IDENTITY = [['uid', 'UID', 'uid'], ['role', 'Role', 'role'], ['hotkey', 'Hotkey', 'hotkey'], ['coldkey', 'Coldkey', 'coldkey']];

function enrichRows(rows, graph, ownerHotkey) {
  if (!graph?.neurons?.length) return rows;
  const byHotkey = new Map(graph.neurons.map(row => [row.hotkey, row]));
  const byUid = new Map(graph.neurons.map(row => [row.uid, row]));
  return rows.map(entry => {
    if (!entry.hotkey && entry.uid == null) return entry;
    const row = entry.hotkey ? byHotkey.get(entry.hotkey) : byUid.get(Number(entry.uid));
    if (!row) return entry.hotkey ? { ...entry, uid: null, role: ['Unregistered'] } : entry;
    return { ...entry, uid: row.uid, hotkey: entry.hotkey || row.hotkey, coldkey: row.coldkey, role: roleOf(row, ownerHotkey) };
  });
}

// Parses every <table> on a server-rendered page into header names and cell texts.
function htmlTables(page) {
  return [...page.matchAll(/<table[\s\S]*?<\/table>/g)].map(([table]) => ({
    headers: [...table.matchAll(/<th[^>]*>([\s\S]*?)<\/th>/g)].map(cell => cellText(cell[1])),
    rows: [...table.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/g)].map(row => [...row[1].matchAll(/<td[^>]*>([\s\S]*?)<\/td>/g)].map(cell => cellText(cell[1])))
      .filter(cells => cells.length > 1),
  }));
}

async function readDetails(netuid) {
  const reader = DETAIL_READERS[netuid];
  if (!reader) throw Object.assign(new Error('No detail tabs for SN' + netuid + '.'), { status: 404 });
  const [tabs, graph, owner] = await Promise.all([
    reader(),
    readMetagraph(netuid).then(result => result.data, () => null),
    readOwnerCut(netuid).then(result => result.data.hotkey, () => null),
  ]);
  for (const sections of Object.values(tabs)) {
    for (const section of sections) {
      if (section.type !== 'table') continue;
      const identified = section.rows.some(row => row.hotkey || row.uid != null);
      if (!identified) continue;
      section.rows = enrichRows(section.rows, graph, owner);
      // Identity columns go right after the first column, in a fixed order, unless the section placed them itself.
      if (!section.columns.some(([, , kind]) => kind === 'role')) {
        const rest = section.columns.filter(([key]) => !IDENTITY.some(([id]) => id === key));
        section.columns = [rest[0], ...IDENTITY, ...rest.slice(1)].filter(Boolean);
      }
    }
  }
  return { data: { netuid, tabs, matchedAt: graph?.captured_at || null } };
}
