import { historySeries, historyWindow, inWindow, openingAt, seriesSegments } from '../lib/history.js';
import { overviewOf, state } from '../lib/store.js';
import { badge, empty, escape, link, number, spotFormat, date, switcher, table, timestamp } from '../lib/ui.js';
import { isOpen, leadCompetition } from './common.js';
import { alphaToTao, taoCompact, taoText } from '../lib/money.js';
import { quoteOf, valuationNote } from '../lib/valuation.js';

const DAY = 86_400_000;
const shortDate = new Intl.DateTimeFormat(undefined, { timeZone: 'UTC', day: 'numeric', month: 'short', year: 'numeric' });
const shortTime = new Intl.DateTimeFormat(undefined, { timeZone: 'UTC', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
const localDate = new Intl.DateTimeFormat(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
const localTime = new Intl.DateTimeFormat(undefined, { hour: '2-digit', minute: '2-digit', second: '2-digit', timeZoneName: 'short' });
const token = value => Number.isFinite(value) ? spotFormat.format(value) + ' τ' : '—';
const count = value => Number.isFinite(value) ? number.format(value) : '—';


const METRICS = {
  price: { label: 'Alpha price', feed: 'price', format: token, note: 'UTC daily closing trade price in TAO' },
  uids: { label: 'Registered UIDs', feed: 'metagraph', format: count, note: 'Daily metagraph count of registered UIDs' },
  epochEmission: { label: 'Epoch emission (TAO-eq)', feed: 'metagraph', format: taoText, note: 'Historical token emission per epoch valued at the displayed on-chain quote' },
};
const RANGES = [['auto', 'Challenge window'], ['7', 'Last 7 days'], ['30', 'Last 30 days']];
const METRIC_OPTIONS = Object.entries(METRICS).map(([id, metric]) => [id, metric.label]);

function selectedCompetition(subnet, id, now) {
  if (!subnet) return null;
  const selected = subnet.competitions.find(item => String(item.id) === id);
  if (selected) return selected;
  const dated = subnet.competitions.map(item => ({ item, opening: openingAt(item) }))
    .filter(({ item, opening }) => opening != null && opening <= now && isOpen(item) && isOpen({ status: item.status }))
    .sort((a, b) => b.opening - a.opening);
  return dated[0]?.item || leadCompetition(subnet);
}

function markerLabel(at, window) {
  return shortDate.format(at) + (window.end - window.start < 2 * DAY ? ' ' + shortTime.format(at) : '');
}

function seriesChart(points, window, milestones, metric) {
  const values = points.map(point => point.value);
  const min = Math.min(...values);
  const max = Math.max(...values);
  const padding = max === min ? Math.max(min * .06, metric === METRICS.uids ? 2 : min ? .000001 : 1) : (max - min) * .1;
  const lower = Math.max(0, min - padding);
  const upper = max + padding;
  const x = at => (at - window.start) / (window.end - window.start) * 1000;
  const y = value => (upper - value) / (upper - lower) * 164;
  const labels = [upper, (upper + lower) / 2, lower];
  const formatAxis = metric === METRICS.uids ? value => count(Math.round(value)) : metric === METRICS.price ? value => value.toPrecision(4) + ' τ' : taoCompact;
  const grid = labels.map((_, index) => {
    const height = index * 82;
    return '<line class="history-chart-grid" x1="0" x2="1000" y1="' + height + '" y2="' + height + '"/>';
  }).join('');
  const steps = milestones.map(({ at }) => {
    const position = x(at).toFixed(2);
    return '<line class="history-chart-milestone" x1="' + position + '" x2="' + position + '" y1="0" y2="164"/>';
  }).join('');
  const trace = seriesSegments(points).map(segment => {
    if (segment.length === 1) {
      const point = segment[0];
      const position = x(point.at).toFixed(2);
      const height = y(point.value).toFixed(2);
      return '<path class="history-chart-trace history-chart-dot" d="M' + position + ' ' + height + 'h.1"/>';
    }
    const plot = segment.map(point => x(point.at).toFixed(2) + ',' + y(point.value).toFixed(2)).join(' ');
    return '<polyline class="history-chart-trace" points="' + plot + '"/>';
  }).join('');
  const middle = Math.round((window.start + window.end) / 2);
  const readings = points.map(point => [Math.round(x(point.at)) / 1000, Math.round(y(point.value) * 10) / 10, shortDate.format(point.at), metric.format(point.value)]);
  return '<figure class="history-chart" role="img" data-readings="' + escape(JSON.stringify(readings)) + '" aria-label="' + escape(metric.label + ' · ' + points.length + ' daily readings') + '">' +
    '<div class="history-chart-scale" aria-hidden="true">' + labels.map(value => '<span>' + escape(formatAxis(value)) + '</span>').join('') + '</div>' +
    '<div class="history-chart-plot"><svg aria-hidden="true" viewBox="0 0 1000 164" preserveAspectRatio="none">' + grid + steps + trace + '</svg>' +
    '<div class="history-chart-cursor" hidden><i></i><span></span></div>' +
    '<div class="history-chart-dates" aria-hidden="true">' + [window.start, middle, window.end].map(at => '<span>' + escape(markerLabel(at, window)) + '</span>').join('') +
    '</div></div></figure>';
}

// Hovering or dragging anywhere on the plot reads the nearest day.
function readChart(event) {
  const plot = event.target.closest?.('.history-chart-plot');
  if (!plot) return;
  const cursor = plot.querySelector('.history-chart-cursor');
  if (event.type === 'pointerleave') { cursor.hidden = true; return; }
  const box = plot.getBoundingClientRect();
  const at = (event.clientX - box.left) / box.width;
  const readings = JSON.parse(plot.closest('.history-chart').dataset.readings);
  const [left, top, day, value] = readings.reduce((best, point) => Math.abs(point[0] - at) < Math.abs(best[0] - at) ? point : best);
  cursor.hidden = false;
  cursor.classList.toggle('flip', left > .6);
  cursor.style.left = left * 100 + '%';
  cursor.querySelector('i').style.top = top + 'px';
  const label = cursor.querySelector('span');
  label.replaceChildren(Object.assign(document.createElement('strong'), { textContent: value }), day);
}

function historyChart(feed, error, metricId, window, milestones, netuid) {
  const metric = METRICS[metricId];
  const rows = feed?.data?.[metric.feed];
  const source = historySeries(rows, metricId, window);
  const points = metricId === 'epochEmission' ? source.map(point => ({ ...point, value: alphaToTao(point.value, quoteOf(netuid)) })).filter(point => Number.isFinite(point.value)) : source;
  if (!points.length) {
    return empty(error || (metricId === 'epochEmission' && !quoteOf(netuid) ? 'A main-chain quote is needed to value emission history in TAO.' : !feed ? 'Loading daily chain history…' : rows == null ? 'This history source is unavailable.' : 'No daily readings in this window.'));
  }
  const last = points.at(-1);
  return (error ? '<div class="notice">' + escape(error) + ' Showing the last response.</div>' : '') +
    '<div class="history-chart-head"><strong>' + escape(metric.format(last.value)) + '</strong><span>' +
    escape('Latest chart reading · ' + shortDate.format(last.at) + ' UTC') + '</span></div>' +
    seriesChart(points, window, milestones, metric) + (metricId === 'epochEmission' ? valuationNote(netuid, true) : '') +
    '<div class="history-chart-note">' + [escape(metric.note), escape(points.length + (points.length === 1 ? ' reading' : ' readings') +
      ' · ' + shortDate.format(points[0].at) + (points.length > 1 ? '–' + shortDate.format(last.at) : '') + ' UTC'),
      milestones.length ? '<span class="history-chart-key">Scheduled milestone</span>' : ''].filter(Boolean).join('<span aria-hidden="true"> · </span>') +
    '</div><details class="history-data"><summary>Daily readings</summary>' +
    table(['Date (UTC)', [metric.label]], points.slice().reverse().map(point => [escape(shortDate.format(point.at)), [escape(metric.format(point.value))]])) + '</details>';
}

function historyEvents(feed, recent, window, netuid, registeredAt) {
  const cutoff = Date.parse(registeredAt);
  const logged = new Map((feed?.data || []).map(event => [event.id, event]));
  for (const event of recent?.data || []) logged.set(event.id, event);
  return [...logged.values()].filter(event => {
    const at = Date.parse(event.at);
    return event.netuid === netuid && inWindow(at, window) && (!Number.isFinite(cutoff) || at >= cutoff);
  });
}

function milestoneStrip(milestones) {
  if (!milestones.length) return '';
  return '<ol class="history-milestones" aria-label="Published milestones">' + milestones.slice().sort((a, b) => a.at - b.at).map(item =>
    '<li><span class="history-timeline-mark scheduled" aria-hidden="true"></span><strong>' + escape(item.label) +
    '</strong><time datetime="' + new Date(item.at).toISOString() + '">' + escape(date(item.at)) + '</time></li>').join('') + '</ol>';
}

function timeline(milestones, events, feed, recent, window, limit, error) {
  const coverage = Date.parse(feed?.coverageFrom || recent?.data?.at(-1)?.at);
  const through = Date.parse(feed?.through || recent?.checkedAt);
  const coverageNote = Number.isFinite(coverage) && coverage > window.start ? 'Events before ' + timestamp(coverage) + ' may be missing.' : '';
  const delay = Number.isFinite(through) && window.end - through > 30 * 60_000 ? 'Last event scan ' + timestamp(through) + '.' : '';
  const items = events.slice().sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
  const note = [coverageNote, delay].filter(Boolean).join(' ');
  return milestoneStrip(milestones) + (note ? '<div class="table-note">' + escape(note) + '</div>' : '') +
    (items.length ? '<ol class="history-timeline">' + items.slice(0, limit).map(item => {
      const at = Date.parse(item.at);
      return '<li><time datetime="' + new Date(at).toISOString() + '"><strong>' + escape(localDate.format(at)) +
        '</strong><small>' + escape(localTime.format(at)) + '</small></time><span class="history-timeline-mark" aria-hidden="true"></span><div>' +
        (item.url ? link(item.url, item.title, 'detail-link') : '<strong>' + escape(item.title) + '</strong>') +
        (item.detail ? '<p>' + escape(item.detail) + '</p>' : '') + '</div>' + badge(item.kind) + '</li>';
    }).join('') + '</ol>' : empty(feed || recent ? 'No recorded events in this window.' : error || 'Loading recorded events…')) +
    (items.length > limit ? '<div class="history-timeline-more"><button type="button" class="button" data-history-more>Show more events</button></div>' : '');
}

function replaceIfChanged(element, html) {
  if (element.historyMarkup === html) return;
  element.historyMarkup = html;
  element.innerHTML = html;
}

export function loadHistory(load, netuid, force) {
  load('history-events', '/api/history-events', force);
  load('history-' + netuid, '/api/subnet-history?netuid=' + netuid, force);
}

export function mountHistory(root, netuid, competitionId = null) {
  const view = { metric: 'price', range: 'auto', competitionId: null, limit: 15 };
  root.innerHTML = '<section class="panel"><div class="panel-heading"><div><h2>Subnet chain history</h2><p id="history-window"></p><p>Subnet-wide figures during the selected competition’s time window.</p></div></div>' +
    '<div class="history-controls"><label id="history-competition-label" hidden>Competition<select id="history-competition"></select></label>' +
    '<div class="switcher" role="group" aria-label="History range" id="history-ranges"></div></div>' +
    '<div class="history-metrics"><div class="switcher" role="group" aria-label="Chart metric" id="history-metrics"></div></div><div id="history-chart"></div></section>' +
    '<section class="panel section-block"><div class="panel-heading"><div><h2>Timeline</h2><p>Scheduled milestones and recorded subnet events for this window.</p></div></div>' +
    '<div id="history-timeline"></div></section>';
  const $ = id => root.querySelector('#history-' + id);
  $('chart').addEventListener('pointermove', readChart);
  $('chart').addEventListener('pointerleave', readChart, true);
  $('ranges').innerHTML = switcher(RANGES, 'auto', 'history-range');
  $('metrics').innerHTML = switcher(METRIC_OPTIONS, 'price', 'history-metric');
  $('competition').addEventListener('change', event => {
    view.competitionId = event.target.value;
    view.limit = 15;
    update();
  });
  root.addEventListener('click', event => {
    const { historyRange, historyMetric, historyMore } = event.target.closest('button')?.dataset || {};
    if (!historyRange && !historyMetric && historyMore === undefined) return;
    if (historyRange) { view.range = historyRange; view.limit = 15; }
    if (historyMetric) view.metric = historyMetric;
    if (historyMore !== undefined) view.limit += 15;
    update();
    if (historyMore !== undefined) {
      const firstNew = root.querySelectorAll('.history-timeline li')[view.limit - 15];
      const target = firstNew?.querySelector('a') || root.querySelector('[data-history-more]');
      if (target) target.focus({ preventScroll: true });
    }
  });

  function update() {
    const subnet = overviewOf(netuid);
    const now = Date.now();
    const requested = competitionId?.();
    const competition = requested && typeof requested === 'object' ? requested : selectedCompetition(subnet, requested ?? view.competitionId, now);
    const historyKey = 'history-' + netuid;
    const feed = state.data[historyKey];
    const error = state.errors[historyKey];
    const eventError = state.errors['history-events'];
    const archive = state.data['history-events'];
    const recent = state.data.events;
    const quote = quoteOf(netuid);
    const inputs = [quote?.price, quote?.block, quote?.at, subnet, competition, view.range, view.metric, view.limit, feed, error, eventError, archive, recent, Math.floor(now / 60_000)];
    if (view.inputs?.every((value, index) => value === inputs[index])) return;
    view.inputs = inputs;

    const select = $('competition');
    const choices = subnet?.competitions || [];
    $('competition-label').hidden = Boolean(competitionId) || choices.length === 0;
    replaceIfChanged(select, choices.map(item => '<option value="' + escape(item.id) + '">' + escape(item.name) + '</option>').join(''));
    if (competition) select.value = String(competition.id);
    for (const button of $('ranges').querySelectorAll('button')) button.setAttribute('aria-pressed', String(button.dataset.historyRange === view.range));
    for (const button of $('metrics').querySelectorAll('button')) button.setAttribute('aria-pressed', String(button.dataset.historyMetric === view.metric));
    const window = historyWindow(competition, view.range, now);
    const fallback = view.range === 'auto' && !window.round;
    const opening = openingAt(competition);
    $('window').textContent = (window.round ? 'Since the published opening' : view.range === '30' ? 'Last 30 days' : 'Last 7 days') +
      ' · ' + date(window.start) + ' – ' + date(window.end) +
      (fallback && competition ? (opening > now ? ' · Opens ' + date(opening) : ' · Opening date unavailable') : '');
    const milestones = (competition?.schedule || []).map(step => ({ ...step, at: Date.parse(step.at) }))
      .filter(step => inWindow(step.at, window));
    const chart = $('chart');
    const readingsOpen = chart.querySelector('details')?.open;
    replaceIfChanged(chart, historyChart(feed, error, view.metric, window, milestones, netuid));
    if (readingsOpen && chart.querySelector('details')) chart.querySelector('details').open = true;
    const events = historyEvents(archive, recent, window, netuid, feed?.data?.registeredAt);
    replaceIfChanged($('timeline'), timeline(milestones, events, archive, recent, window, view.limit, eventError));
  }

  return update;
}
