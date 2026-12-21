// Renders a subnet's detail tabs from its build snapshot (details-<netuid>.json). The server describes each tab
// as sections (facts or tables with typed columns), so every subnet's extra tabs use this one renderer.
import { matchIdentity } from '../lib/roles.js';
import { chainOf, graphOf, note, state, unavailable } from '../lib/store.js';
import { badge, date, empty, escape, keyCell, link, number, relative, timestamp } from '../lib/ui.js';
import { roleBadge } from './common.js';

const PAGE = 25;
const NUMERIC = new Set(['number', 'score', 'pct', 'tao']);
const view = { key: null, tables: {} };

function cell(kind, value) {
  if (value == null || value === '' || (Array.isArray(value) && !value.length)) return '—';
  switch (kind) {
    case 'uid': return '<strong>#' + escape(value) + '</strong>';
    case 'role': return roleBadge(value);
    case 'hotkey': case 'coldkey': return keyCell(value);
    case 'score': return Number.isFinite(value) ? value.toFixed(4) : escape(value);
    case 'pct': return Number.isFinite(value) ? (value * 100).toFixed(1) + '%' : escape(value);
    case 'tao': return Number.isFinite(value) ? value + ' τ' : escape(value);
    case 'number': return Number.isFinite(value) ? number.format(value) : escape(value);
    case 'date': return '<span class="nowrap" title="' + escape(relative(value)) + '">' + escape(date(value)) + '</span>';
    case 'timestamp': return '<time class="nowrap" datetime="' + escape(value) + '" title="' + escape(relative(value)) + '">' + escape(timestamp(value)) + '</time>';
    case 'badge': return badge(value);
    case 'link': return value.href ? link(value.href, value.text || value.href, 'detail-link') : escape(value.text || '');
    case 'mono': return '<span class="mono clip" title="' + escape(value) + '">' + escape(value) + '</span>';
    default: return '<span class="clip-text" title="' + escape(value) + '">' + escape(value) + '</span>';
  }
}

function searchable(row) {
  return Object.values(row).map(value => value && typeof value === 'object' ? (Array.isArray(value) ? value.join(' ') : value.text || '') : String(value ?? ''))
    .join(' ').toLowerCase();
}

function tableBody(section, index) {
  const settings = view.tables[index] ||= { q: '', page: 1 };
  const query = settings.q.trim().toLowerCase();
  const rows = query ? section.rows.filter(row => searchable(row).includes(query)) : section.rows;
  if (!rows.length) return empty(query ? 'No rows match this search.' : 'Nothing published here yet.');
  const pages = Math.max(1, Math.ceil(rows.length / PAGE));
  settings.page = Math.min(Math.max(1, settings.page), pages);
  const start = (settings.page - 1) * PAGE;
  const head = section.columns.map(([, label, kind]) => '<th scope="col"' + (NUMERIC.has(kind) ? ' class="numeric"' : '') + '>' + escape(label) + '</th>').join('');
  const body = rows.slice(start, start + PAGE).map(row => '<tr>' + section.columns.map(([key, , kind]) =>
    '<td' + (NUMERIC.has(kind) ? ' class="numeric"' : '') + '>' + cell(kind, row[key]) + '</td>').join('') + '</tr>').join('');
  return '<div class="table-wrap" tabindex="0" role="region" aria-label="' + escape(section.title) + '"><table><thead><tr>' + head + '</tr></thead><tbody>' + body + '</tbody></table></div>' +
    (pages > 1 ? '<div class="pager"><span>' + (start + 1) + '–' + Math.min(rows.length, start + PAGE) + ' of ' + rows.length + '</span><div>' +
      '<button class="button" type="button" data-detail-page="' + index + ':-1"' + (settings.page > 1 ? '' : ' disabled') + '>Previous</button>' +
      '<button class="button" type="button" data-detail-page="' + index + ':1"' + (settings.page < pages ? '' : ' disabled') + '>Next</button></div></div>' : '');
}

function sectionHtml(section, index) {
  const heading = '<h3 class="split-heading">' + escape(section.title) + (section.type === 'table' ? ' <span class="count">' + section.rows.length + '</span>' : '') + '</h3>' +
    (section.note ? '<div class="table-note">' + escape(section.note) + '</div>' : '');
  if (section.type === 'facts') {
    return heading + (section.items.length ? '<div class="detail-facts inline">' + section.items.map(([label, value, sub]) =>
      '<div><span>' + escape(label) + '</span><strong>' + escape(value) + '</strong><small>' + escape(sub || '') + '</small></div>').join('') + '</div>' : empty('Nothing published.'));
  }
  const search = section.search && section.rows.length > 10 ? '<div class="table-controls"><label class="search"><input type="search" data-detail-search="' + index +
    '" value="' + escape(view.tables[index]?.q || '') + '" placeholder="Search UID, key, name or status" aria-label="Search ' + escape(section.title) + '"></label></div>' : '';
  return heading + search + '<div data-detail-table="' + index + '">' + tableBody(section, index) + '</div>';
}

export function bindDetails(body) {
  body.addEventListener('input', event => {
    const index = event.target.dataset.detailSearch;
    if (index == null) return;
    view.tables[index] = { q: event.target.value, page: 1 };
    body.querySelector('[data-detail-table="' + index + '"]').innerHTML = tableBody(body.sections[index], index);
  });
  body.addEventListener('click', event => {
    const step = event.target.closest('button')?.dataset.detailPage;
    if (!step) return;
    const [index, delta] = step.split(':');
    view.tables[index].page += Number(delta);
    body.querySelector('[data-detail-table="' + index + '"]').innerHTML = tableBody(body.sections[index], index);
  });
}

export function renderDetails(body, netuid, tab) {
  const key = 'details-' + netuid;
  const feed = state.data[key];
  if (!feed) { body.innerHTML = unavailable(key, 'Loading…'); return; }
  const sections = feed.data?.tabs?.[tab];
  if (!sections) { body.innerHTML = note(key) + empty('This tab is not in the latest snapshot yet.'); return; }
  // Re-rendering on every refresh would drop the search box's focus, so only a new snapshot redraws the tab.
  const id = key + ':' + tab + ':' + feed.checkedAt;
  const graph = graphOf(netuid);
  const owner = chainOf(netuid).ownerHotkey;
  const identity = graph ? graph.block_number + ':' + owner : '';
  if (body.dataset.detail === id && body.dataset.identity === identity) return;
  if (view.key !== key + ':' + tab) { view.key = key + ':' + tab; view.tables = {}; }
  body.sections = sections.map(section => section.columns?.some(([, , kind]) => kind === 'role') && graph
    ? { ...section, rows: section.rows.map(row => matchIdentity(row, graph, owner)) } : section);
  body.dataset.identity = identity;
  if (body.dataset.detail === id) {
    body.querySelectorAll('[data-detail-table]').forEach(table => {
      const index = Number(table.dataset.detailTable);
      table.innerHTML = tableBody(body.sections[index], index);
    });
    return;
  }
  body.dataset.detail = id;
  body.innerHTML = note(key) + '<div class="table-note">Snapshot ' + escape(relative(feed.checkedAt)) +
    '. UIDs, roles and coldkeys are matched by hotkey (or UID where the source gives no hotkey) and update with the subnet metagraph.</div>' +
    body.sections.map(sectionHtml).join('');
}
