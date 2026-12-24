// Formatting and HTML helpers shared by every view.
import { taoCompact, taoText } from './money.js';
import { countdownText } from './timeline.js';

const ICONS = {
  grid: '<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/>',
  bell: '<path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9m4.3 13a1.94 1.94 0 0 0 3.4 0"/>',
  layers: '<path d="m12 3 9 5-9 5-9-5 9-5Zm-9 9 9 5 9-5M3 16l9 5 9-5"/>',
  chart: '<path d="M3 3v18h18M8 16v-4m5 4V8m5 8V5"/>',
  git: '<circle cx="6" cy="5" r="2"/><circle cx="6" cy="19" r="2"/><circle cx="18" cy="7" r="2"/><path d="M6 7v10m12-8c0 5-4 6-12 6"/>',
  commit: '<circle cx="12" cy="12" r="4"/><path d="M3 12h5m8 0h5"/>',
  arrow: '<path d="M4 12h15m-6-6 6 6-6 6"/>',
  out: '<path d="M13 5h6v6m0-6-9 9m8-1v6H5V6h6"/>',
  refresh: '<path d="M20 7v5h-5M4 17v-5h5m10-1a7 7 0 0 0-12-5m-2 7a7 7 0 0 0 12 5"/>',
  task: '<rect x="5" y="4" width="14" height="17" rx="2"/><path d="M9 4V2h6v2M8 12l2 2 5-5m-6 8h6"/>',
  robot: '<rect x="4" y="8" width="16" height="12" rx="3"/><path d="M12 8V4m-3 9h.01m6 0h.01M9 17h6M1 13v3m22-3v3"/>',
  chat: '<path d="M21 12a8 8 0 0 1-11.6 7.1L4 20l1-4.6A8 8 0 1 1 21 12Z"/>',
  download: '<path d="M12 3v12m-5-5 5 5 5-5M4 16v4h16v-4"/>',
  search: '<circle cx="10" cy="10" r="6"/><path d="m15 15 5 5"/>',
  copy: '<rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V5a1 1 0 0 0-1-1H5a1 1 0 0 0-1 1v10a1 1 0 0 0 1 1h3"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M4.9 4.9l1.4 1.4m11.4 11.4 1.4 1.4M2 12h2m16 0h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>',
  trophy: '<path d="M8 4h8v5a4 4 0 0 1-8 0V4Zm0 2H4v1a4 4 0 0 0 4 4m8-5h4v1a4 4 0 0 1-4 4m-4 2v4m-4 3h8m-6 0 .5-3h3l.5 3"/>',
  clock: '<circle cx="12" cy="12" r="8.5"/><path d="M12 7v5l3.5 2"/>',
  rules: '<path d="M6 3h9l4 4v14H6V3Zm9 0v4h4M9.5 12h6m-6 4h6"/>',
  flag: '<path d="M5 21V4m0 1c5-3 8 3 14 0v9c-6 3-9-3-14 0"/>',
  plug: '<path d="M9 3v5m6-5v5M6 8h12v3a6 6 0 0 1-12 0V8Zm6 9v4"/>',
  moon: '<path d="M20 14.5A8.5 8.5 0 0 1 9.5 4 8.5 8.5 0 1 0 20 14.5Z"/>',
  star: '<path d="m12 3 2.7 5.7 6.3.9-4.5 4.4 1 6.3-5.5-3-5.5 3 1-6.3L3 9.6l6.3-.9L12 3Z"/>',
};

export function icon(name) {
  return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + (ICONS[name] || '') + '</svg>';
}

export function escape(value) {
  return String(value ?? '').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);
}

export function link(href, text, classes = '') {
  let url;
  try { url = new URL(href); } catch { return escape(text); }
  if (url.protocol !== 'https:') return escape(text);
  return '<a class="' + classes + '" href="' + escape(url.href) + '" target="_blank" rel="noopener">' + escape(text) + '</a>';
}

export const number = new Intl.NumberFormat('en');
const amountFormat = new Intl.NumberFormat('en', { maximumFractionDigits: 6, minimumFractionDigits: 2 });
export const spotFormat = new Intl.NumberFormat('en', { maximumFractionDigits: 9, minimumFractionDigits: 6 });
const percentFormat = new Intl.NumberFormat('en', { style: 'percent', maximumFractionDigits: 3 });
const timestampFormat = new Intl.DateTimeFormat(undefined, { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', second: '2-digit', timeZoneName: 'short' });
const shortFormat = new Intl.DateTimeFormat(undefined, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
const shortYearFormat = new Intl.DateTimeFormat(undefined, { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });

export const amt = value => typeof value === 'number' && Number.isFinite(value) ? amountFormat.format(value) : '—';
export const pct = value => typeof value === 'number' && Number.isFinite(value) ? percentFormat.format(value) : '—';
export const share = value => Number.isFinite(value) ? (value * 100).toFixed(2) + '%' : '—';
export const signedShare = value => Number.isFinite(value) ? (value > 0 ? '+' : '') + (value * 100).toFixed(1) + '%' : '—';
export const tao = value => Number.isFinite(value) ? (value >= 100 ? number.format(Math.round(value)) : value.toPrecision(3)) + ' τ' : '—';
export const score = value => Number.isFinite(value) ? value.toFixed(4) : '—';
export const toAlpha = value => value == null ? null : Number(value) / 1e9;
export const timestamp = value => value && Number.isFinite(new Date(value).getTime()) ? timestampFormat.format(new Date(value)) : '—';
const exactFormat = new Intl.DateTimeFormat(undefined, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', second: '2-digit' });
const exactYearFormat = new Intl.DateTimeFormat(undefined, { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', second: '2-digit' });
// The year is left out only where it cannot be mistaken.
const isNearby = at => at.getFullYear() === new Date().getFullYear() || Math.abs(at - Date.now()) < 120 * 86400_000;
// Minutes are enough to read a page; the full timestamp with seconds and time zone goes in the title.
export function date(value) {
  const at = new Date(value);
  if (!value || !Number.isFinite(at.getTime())) return '—';
  return (isNearby(at) ? shortFormat : shortYearFormat).format(at);
}
export const short = value => value?.length > 20 ? value.slice(0, 8) + '…' + value.slice(-6) : value;
// Grey bars in the shape of the list that is on its way. The words stay for screen readers.
export const skeleton = (rows, text) => '<div class="skeleton"><span class="sr-only">' + escape(text) + '</span>' + '<i aria-hidden="true"></i>'.repeat(rows) + '</div>';
export const empty = text => '<div class="empty">' + escape(text) + '</div>';

export function relative(at) {
  const ms = Date.parse(at) - Date.now();
  if (!Number.isFinite(ms)) return '—';
  const minutes = Math.round(Math.abs(ms) / 60_000);
  const text = minutes < 1 ? 'under a minute' : minutes < 60 ? minutes + ' min' : minutes < 2880 ? Math.round(minutes / 60) + ' h' : Math.round(minutes / 1440) + ' d';
  return ms >= 0 ? 'in ' + text : text + ' ago';
}

function time(at, text, detail) {
  if (timestamp(at) === '—') return '—';
  return '<time datetime="' + new Date(at).toISOString() + '" title="' + escape(detail) + '">' + escape(text) + '</time>';
}

export function when(at) { return time(at, date(at), timestamp(at) + ' · ' + relative(at)); }
// Submission times decide ties, so they keep their seconds.
export function exactTime(at) {
  const nearby = isNearby(new Date(at));
  return time(at, timestamp(at) === '—' ? '' : (nearby ? exactFormat : exactYearFormat).format(new Date(at)), timestamp(at) + ' · ' + relative(at));
}
export function ago(at) { return time(at, relative(at), timestamp(at)); }

// A ticking countdown. The markup holds the rounded time, so a redraw is needed only once a minute; app.js fills in the seconds.
export function countdown(at) {
  return '<time class="countdown" data-countdown="' + escape(at) + '" datetime="' + escape(at) + '" title="' + escape(timestamp(at)) + '">' + escape(relative(at)) + '</time>';
}

export function tickCountdowns(now = Date.now()) {
  let due = false;
  for (const element of document.querySelectorAll('[data-countdown]')) {
    const text = countdownText(element.dataset.countdown, now);
    if (element.textContent === text) continue;
    if (text === 'now') due = true;
    element.textContent = text;
  }
  return due;
}

// Redraws only on a change, and keeps keyboard focus on the same link or button.
export function paint(element, html) {
  if (element.markup === html) return;
  const active = element.contains(document.activeElement) ? document.activeElement : null;
  const same = active && (active.id ? '#' + CSS.escape(active.id) : active.getAttribute('href') ? 'a[href="' + CSS.escape(active.getAttribute('href')) + '"]' : null);
  element.markup = html;
  element.innerHTML = html;
  if (same) element.querySelector(same)?.focus({ preventScroll: true });
}

// A TAO-equivalent amount, short on the page and exact in the title. Leave the unit out where the column header has it.
export function money(value, unit = 'TAO-eq') {
  if (!Number.isFinite(value)) return '<span class="none">Unavailable</span>';
  return '<span class="money" title="' + escape(taoText(value)) + '">' + escape(taoCompact(value)) + (unit ? ' <small>' + escape(unit) + '</small>' : '') + '</span>';
}

// A thin magnitude bar behind a printed figure. The figure carries the value, so the bar is decorative.
export function meter(value, max) {
  const width = Number.isFinite(value) && max > 0 ? Math.max(0, Math.min(1, value / max)) * 100 : 0;
  return '<span class="meter" aria-hidden="true"><i style="width:' + width.toFixed(1) + '%"></i></span>';
}

export function badge(value, label = String(value).replaceAll('_', ' ')) {
  // Some projects publish states in capitals (ACCEPTED, DEVELOPMENT).
  if (/^[A-Z ]{5,}$/.test(label)) label = label.toLowerCase();
  return '<span class="badge ' + escape(String(value).toLowerCase().replaceAll('_', '-').replaceAll(' ', '-')) + '">' + escape(label) + '</span>';
}

export function badges(labels) {
  return '<div class="badge-list">' + [...new Set(labels)].map(item => badge(item)).join('') + '</div>';
}

export function table(headers, rows, label = 'Results', rowNotes = null) {
  const labels = headers.map(item => escape(Array.isArray(item) ? item[0] : item));
  // Each size switches from columns to one block per row below the width its columns need (styles.css).
  const count = headers.length;
  const size = count > 12 ? 'xl' : count > 9 ? 'l' : count > 7 ? 'm' : count > 4 ? 's' : 'xs';
  return '<div class="table-wrap"><table class="field-table field-table-' + size + '" role="table" aria-label="' + escape(label) +
    '"><thead role="rowgroup"><tr role="row">' +
    headers.map((item, index) => '<th scope="col" role="columnheader"' + (Array.isArray(item) ? ' class="numeric"' : '') +
      '>' + labels[index] + '</th>').join('') +
    '</tr></thead><tbody role="rowgroup">' + rows.map((cells, rowIndex) => {
      const note = rowNotes?.values[rowIndex];
      const fields = cells.map((item, index) => '<td role="cell"' + (Array.isArray(item) ? ' class="numeric"' : '') +
        '><span class="field-label" aria-hidden="true">' + labels[index] + '</span><div class="field-value">' +
        ((Array.isArray(item) ? item[0] : item) === '—' ? '<span class="none">—</span>' : Array.isArray(item) ? item[0] : item) + '</div></td>').join('');
      const continuation = note ? '<tr class="field-note-row" role="row"><td role="cell" colspan="' + headers.length +
        '"><div class="field-note"><strong>' + escape(rowNotes.label) + '</strong> ' + escape(note) + '</div></td></tr>' : '';
      return '<tr role="row">' + fields + '</tr>' + continuation;
    }).join('') + '</tbody></table></div>';
}

const EXPLORER = 'https://bittensor.ai/explorer/account/';

export function keyCell(value) {
  if (!value) return '—';
  return '<span class="key mono" title="' + escape(value) + '">' + link(EXPLORER + encodeURIComponent(value), short(value)) +
    '<button type="button" class="icon-button" data-copy="' + escape(value) + '" aria-label="Copy address ' + escape(value) + '">' + icon('copy') + '</button></span>';
}

export function pager(key, text, hasPrevious, hasNext) {
  return '<div class="pager"><span>' + escape(text) + '</span><div><button class="button" type="button" data-' + key + '="-1"' +
    (hasPrevious ? '' : ' disabled') + '>Previous</button><button class="button" type="button" data-' + key + '="1"' +
    (hasNext ? '' : ' disabled') + '>Next</button></div></div>';
}

export function switcher(items, active, dataKey) {
  return items.map(([id, label]) => '<button type="button" data-' + dataKey + '="' + escape(id) + '" aria-pressed="' + (id === active) + '">' + escape(label) + '</button>').join('');
}

export function panel(title, description, body, actions = '') {
  return '<section class="panel"><div class="panel-heading"><div><h2>' + escape(title) + '</h2>' + (description ? '<p>' + description + '</p>' : '') +
    '</div>' + (actions ? '<div class="panel-actions">' + actions + '</div>' : '') + '</div>' + body + '</section>';
}
