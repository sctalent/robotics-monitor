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
