// Renders a subnet's detail tabs from its build snapshot (details-<netuid>.json). The server describes each tab
// as sections (facts or tables with typed columns), so every subnet's extra tabs use this one renderer.
import { matchIdentity } from '../lib/roles.js';
import { chainOf, graphOf, note, state, unavailable } from '../lib/store.js';
import { badge, date, empty, escape, exactTime, icon, keyCell, link, number, table, when } from '../lib/ui.js';
import { accountCell, roleBadge } from './common.js';
import { competitionChoices, competitionSections } from '../lib/competitions.js';
import { overviewOf } from '../lib/store.js';
import { alphaTao, quoteOf, valuationNote } from '../lib/valuation.js';

// A competition page shows several tables under each other, so each one starts shorter than on its own tab.
const pageSize = () => view.key?.startsWith('competition:') ? 10 : 25;
const NUMERIC = new Set(['number', 'score', 'pct', 'tao', 'alpha']);
const view = { key: null, netuid: null, tables: {} };

function cell(kind, value) {
  if (value == null || value === '' || (Array.isArray(value) && !value.length)) return '—';
  switch (kind) {
    case 'uid': return '<strong>#' + escape(value) + '</strong>';
    case 'role': return roleBadge(value);
    case 'hotkey': case 'coldkey': return keyCell(value);
    case 'score': return Number.isFinite(value) ? value.toFixed(4) : escape(value);
    case 'pct': return Number.isFinite(value) ? (value * 100).toFixed(1) + '%' : escape(value);
    case 'tao': return Number.isFinite(value) ? value + ' τ' : escape(value);
    case 'alpha': return alphaTao(value, view.netuid);
    case 'number': return Number.isFinite(value) ? number.format(value) : escape(value);
    case 'date': return when(value);
    case 'timestamp': return exactTime(value);
    case 'account': return accountCell(value);
    case 'badge': return badge(value);
    case 'link': return value.href ? link(value.href, value.text || value.href, 'detail-link') : escape(value.text || '');
    case 'mono': return '<span class="mono' + (String(value).length > 40 ? ' field-prose' : '') + '">' + escape(value) + '</span>';
    default: return String(value).length > 96 ? '<span class="field-prose">' + escape(value) + '</span>' : escape(value);
  }
}

function searchable(row) {
  return Object.values(row).map(value => value && typeof value === 'object' ? (Array.isArray(value) ? value.join(' ') : value.text || '') : String(value ?? ''))
    .join(' ').toLowerCase();
}

// One cell for UID, role and hotkey, and no column for a field that no row publishes.
function tableColumns(section) {
  const kinds = new Set(section.columns.map(([, , kind]) => kind));
  const joined = kinds.has('uid') && kinds.has('hotkey');
  const blank = value => value == null || value === '' || (Array.isArray(value) && !value.length);
  const columns = [];
  const missing = [];
  for (const [key, label, kind] of section.columns) {
    if (joined && (kind === 'role' || kind === 'hotkey')) continue;
    const account = joined && kind === 'uid';
    if (section.rows.every(row => blank(row[key]) && (!account || blank(row.hotkey)))) missing.push(account ? 'UID and hotkey' : label);
    else columns.push(account ? ['account', 'UID and hotkey', 'account'] : [key, label, kind]);
  }
  return { columns, missing };
}

function tableBody(section, index) {
  const settings = view.tables[index] ||= { q: '', page: 1 };
  const query = settings.q.trim().toLowerCase();
  const rows = query ? section.rows.filter(row => searchable(row).includes(query)) : section.rows;
  if (!rows.length) return empty(query ? 'No rows match this search.' : 'Nothing published here yet.');
  const size = pageSize();
  const pages = Math.max(1, Math.ceil(rows.length / size));
  settings.page = Math.min(Math.max(1, settings.page), pages);
  const start = (settings.page - 1) * size;
  const page = rows.slice(start, start + size);
  const noteColumn = section.columns.find(([key]) => key === section.rowNote);
  const { columns, missing } = tableColumns({ ...section, columns: section.columns.filter(column => column !== noteColumn) });
  const headers = columns.map(([, label, kind]) => NUMERIC.has(kind) ? [label] : label);
  const visible = page.map(row => columns.map(([key, , kind]) => {
    const value = cell(kind, kind === 'account' ? row : row[key]);
    return NUMERIC.has(kind) ? [value] : value;
  }));
  const notes = noteColumn ? { label: noteColumn[1], values: page.map(row => row[noteColumn[0]]) } : null;
  return table(headers, visible, section.title, notes) +
    (missing.length ? '<div class="table-note">Not published: ' + escape(missing.filter(Boolean).join(', ').toLowerCase().replace(/\buid\b/g, 'UID')) + '.</div>' : '') +
    (pages > 1 ? '<div class="pager"><span>' + (start + 1) + '–' + Math.min(rows.length, start + size) + ' of ' + number.format(rows.length) + '</span><div>' +
      '<button class="button" type="button" data-detail-page="' + index + ':-1"' + (settings.page > 1 ? '' : ' disabled') + '>Previous</button>' +
      '<button class="button" type="button" data-detail-page="' + index + ':1"' + (settings.page < pages ? '' : ' disabled') + '>Next</button></div></div>' : '');
}

function factValues(section) {
  return section.items.length ? '<div class="stat-row inset">' + section.items.map(([label, value, sub, kind]) => {
    let output = kind === 'alpha' ? alphaTao(value, view.netuid) : escape(kind === 'timestamp' ? date(value) : value);
    // Older, retained Nepher snapshots stored their token-fee range as text.
    if (label === 'Alpha fee' && typeof value === 'string') {
      const range = /^(\d+(?:\.\d+)?)–(\d+(?:\.\d+)?) α$/.exec(value);
      if (range) output = alphaTao(Number(range[1]), view.netuid) + '–' + alphaTao(Number(range[2]), view.netuid);
      label = 'Token fee in TAO-eq';
    }
    return '<div class="stat"><span>' + escape(label) + '</span><strong>' + output + '</strong><small>' + escape(typeof sub === 'object' ? '' : sub || '') + '</small></div>';
  }).join('') + '</div>' : empty('Nothing published.');
}

function sectionHtml(section, index) {
  const heading = '<h3 class="split-heading">' + escape(section.title) + (section.type === 'table' ? ' <span class="count">' + number.format(section.rows.length) + '</span>' : '') + '</h3>';
  const about = section.note ? '<div class="table-note">' + escape(section.note) + '</div>' : '';
  if (section.type === 'facts') {
    return heading + '<div data-detail-facts="' + index + '">' + factValues(section) + '</div>' + about;
  }
  const search = section.search && section.rows.length > 10 ? '<label class="search"><span>' + icon('search') + '</span><input type="search" data-detail-search="' + index +
    '" value="' + escape(view.tables[index]?.q || '') + '" placeholder="Search UID, key, name or status" aria-label="Search ' + escape(section.title) + '"></label>' : '';
  return '<div class="section-bar">' + heading + search + '</div><div data-detail-table="' + index + '">' + tableBody(section, index) + '</div>' + about;
}

export function bindDetails(body) {
  body.addEventListener('change', event => {
    if (event.target.dataset.detailCompetition === undefined) return;
    body.detailCompetition = event.target.value;
    body.redrawDetails?.();
  });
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
  let sections = feed.data?.tabs?.[tab];
  if (!sections) { body.innerHTML = note(key) + empty('This tab is not in the latest snapshot yet.'); return; }
  body.redrawDetails = () => renderDetails(body, netuid, tab);
  const scoped = sections.some(section => section.rows?.some(row => row.competitionId != null));
  const choices = competitionChoices(overviewOf(netuid)?.competitions, feed.data.tabs);
  const selected = scoped ? body.detailCompetition || '' : '';
  const filter = scoped ? '<div class="table-controls"><label class="select">Competition <select data-detail-competition><option value="">All competitions</option>' +
    choices.map(item => '<option value="' + escape(item.id) + '"' + (String(item.id) === selected ? ' selected' : '') + '>' + escape(item.name) + '</option>').join('') + '</select></label></div>' : '';
  if (selected) sections = competitionSections({ [tab]: sections }, selected);
  const intro = note(key) + filter +
    (sections.some(section => section.items?.some(([label, , , kind]) => kind === 'alpha' || label === 'Alpha fee') || section.columns?.some(([, , kind]) => kind === 'alpha')) ? valuationNote(netuid) : '');
  const outro = '<div class="table-note">Snapshot ' + when(feed.checkedAt) + '. UIDs, roles and coldkeys are matched by hotkey and update with the subnet metagraph.</div>';
  renderDetailSections(body, netuid, sections, key + ':' + tab + ':' + feed.checkedAt + ':' + selected, intro, key + ':' + tab + ':' + selected, outro);
}

export function renderDetailSections(body, netuid, sections, id, intro = '', scope = id, outro = '') {
  // Re-rendering on every refresh would drop the search box's focus, so only a new snapshot redraws the tab.
  const graph = graphOf(netuid);
  const owner = chainOf(netuid).ownerHotkey;
  const quote = quoteOf(netuid);
  const quoteKey = [quote?.price, quote?.block, quote?.at].join(':');
  const identity = graph ? graph.block_number + ':' + owner : '';
  if (body.dataset.detail === id && body.dataset.identity === identity && body.dataset.quote === quoteKey) return;
  view.netuid = netuid;
  if (view.key !== scope) { view.key = scope; view.tables = {}; }
  body.sections = sections.map(section => section.columns?.some(([, , kind]) => kind === 'role') && graph
    ? { ...section, rows: section.rows.map(row => matchIdentity(row, graph, owner)) } : section);
  body.dataset.identity = identity;
  body.dataset.quote = quoteKey;
  if (body.dataset.detail === id) {
    body.querySelectorAll('[data-detail-table]').forEach(table => {
      const index = Number(table.dataset.detailTable);
      table.innerHTML = tableBody(body.sections[index], index);
    });
    body.querySelectorAll('[data-detail-facts]').forEach(facts => { facts.innerHTML = factValues(body.sections[Number(facts.dataset.detailFacts)]); });
    body.querySelectorAll('[data-valuation-netuid]').forEach(element => { element.outerHTML = valuationNote(Number(element.dataset.valuationNetuid), element.dataset.historical === 'true'); });
    return;
  }
  body.dataset.detail = id;
  body.innerHTML = intro + body.sections.map(sectionHtml).join('') + outro;
}
