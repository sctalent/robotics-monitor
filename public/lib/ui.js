// Formatting and HTML helpers shared by every view.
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
export const quoteDateFormat = timestampFormat;

export const amt = value => typeof value === 'number' && Number.isFinite(value) ? amountFormat.format(value) : '—';
export const pct = value => typeof value === 'number' && Number.isFinite(value) ? percentFormat.format(value) : '—';
export const share = value => Number.isFinite(value) ? (value * 100).toFixed(2) + '%' : '—';
export const signedShare = value => Number.isFinite(value) ? (value > 0 ? '+' : '') + (value * 100).toFixed(1) + '%' : '—';
export const tao = value => Number.isFinite(value) ? (value >= 100 ? number.format(Math.round(value)) : value.toPrecision(3)) + ' τ' : '—';
export const score = value => Number.isFinite(value) ? value.toFixed(4) : '—';
export const toAlpha = value => value == null ? null : Number(value) / 1e9;
export const timestamp = value => value && Number.isFinite(new Date(value).getTime()) ? timestampFormat.format(new Date(value)) : '—';
export const date = timestamp;
export const short = value => value?.length > 20 ? value.slice(0, 8) + '…' + value.slice(-6) : value;
export const empty = text => '<div class="empty">' + escape(text) + '</div>';

export function relative(at) {
  const ms = Date.parse(at) - Date.now();
  if (!Number.isFinite(ms)) return '—';
  const minutes = Math.round(Math.abs(ms) / 60_000);
  const text = minutes < 1 ? 'under a minute' : minutes < 60 ? minutes + ' min' : minutes < 2880 ? Math.round(minutes / 60) + ' h' : Math.round(minutes / 1440) + ' d';
  return ms >= 0 ? 'in ' + text : text + ' ago';
}

export function when(at) {
  const text = timestamp(at);
  if (text === '—') return text;
  return '<time datetime="' + new Date(at).toISOString() + '" title="' + escape(relative(at)) + '">' + escape(text) + '</time>';
}

export function badge(value, label = String(value).replaceAll('_', ' ')) {
  return '<span class="badge ' + escape(String(value).toLowerCase().replaceAll('_', '-').replaceAll(' ', '-')) + '">' + escape(label) + '</span>';
}

export function badges(labels) {
  return '<div class="badge-list">' + [...new Set(labels)].map(item => badge(item)).join('') + '</div>';
}

export function table(headers, rows, label = 'Results', rowNotes = null) {
  const labels = headers.map(item => escape(Array.isArray(item) ? item[0] : item));
  const width = headers.length > 10 ? 'wide' : headers.length >= 8 ? 'comparison' : headers.length >= 4 ? 'medium' : 'narrow';
  return '<div class="table-wrap"><table class="field-table field-table-' + width + '" role="table" aria-label="' + escape(label) +
    '"><thead role="rowgroup"><tr role="row">' +
    headers.map((item, index) => '<th scope="col" role="columnheader"' + (Array.isArray(item) ? ' class="numeric"' : '') +
      '>' + labels[index] + '</th>').join('') +
    '</tr></thead><tbody role="rowgroup">' + rows.map((cells, rowIndex) => {
      const note = rowNotes?.values[rowIndex];
      const fields = cells.map((item, index) => '<td role="cell"' + (Array.isArray(item) ? ' class="numeric"' : '') +
        '><span class="field-label" aria-hidden="true">' + labels[index] + '</span><div class="field-value">' +
        (Array.isArray(item) ? item[0] : item) + '</div></td>').join('');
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
