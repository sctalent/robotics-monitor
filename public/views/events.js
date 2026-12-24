// Every recorded event, filterable by subnet and kind, with optional browser notifications for alerts.
import { SUBNETS } from '../lib/subnets.js';
import { state } from '../lib/store.js';
import { empty, escape, pager, switcher } from '../lib/ui.js';
import { EVENT_KINDS, eventList, matchesKind } from './common.js';

const PREFERENCE = 'robotics-browser-alerts-v1';
const PAGE = 30;
const view = { subnet: '', kind: 'all', page: 1 };

function readPreference() {
  try { return JSON.parse(localStorage.getItem(PREFERENCE) || 'null'); } catch { return null; }
}

function savePreference(value) {
  try { value ? localStorage.setItem(PREFERENCE, JSON.stringify(value)) : localStorage.removeItem(PREFERENCE); } catch { /* Session only. */ }
}

function alertsEnabled() {
  return 'Notification' in window && Notification.permission === 'granted' && Boolean(readPreference()?.enabledAt);
}

// Shows new alert events as browser notifications while a tab of this page is open.
export async function notifyNewAlerts(feed) {
  if (!feed?.data || !alertsEnabled()) return;
  const preference = readPreference();
  const seen = new Set(preference.seen || []);
  const fresh = feed.data.filter(event => event.severity === 'alert' && !seen.has(event.id) && Date.parse(event.at) >= preference.enabledAt);
  for (const event of feed.data) seen.add(event.id);
  savePreference({ ...preference, seen: [...seen].slice(-3000) });
  if (!fresh.length) return;
  const title = fresh.length === 1 ? 'Robotics subnets alert' : fresh.length + ' robotics subnets alerts';
  const body = fresh.slice(0, 3).map(event => (event.netuid ? 'SN' + event.netuid + ' · ' : '') + event.title).join('\n');
  try {
    const registration = await navigator.serviceWorker?.register(new URL('../sw.js', import.meta.url)).then(() => navigator.serviceWorker.ready);
    if (registration) return registration.showNotification(title, { body, tag: 'robotics-alerts' });
  } catch { /* Fall back to a page notification. */ }
  new Notification(title, { body, tag: 'robotics-alerts' });
}

export const eventsView = {
  title: 'Events',
  load(load, route, force) { load('events', '/api/events', force); },
  mount(root, route) {
    if (route.alerts) Object.assign(view, { subnet: '', kind: 'alert', page: 1 });
    else if (view.kind === 'alert') Object.assign(view, { kind: 'all', page: 1 });
    root.innerHTML = '<div class="view-heading"><h1>Events</h1><p id="browser-alert-note"></p><button type="button" class="button" id="browser-alerts"></button></div>' +
      '<section class="panel"><div class="table-controls">' +
      '<label class="select"><span class="sr-only">Subnet</span><select id="event-subnet"><option value="">All subnets</option>' +
      SUBNETS.map(subnet => '<option value="' + subnet.netuid + '">SN' + subnet.netuid + ' ' + escape(subnet.name) + '</option>').join('') + '</select></label>' +
      '<div class="switcher" id="event-kinds"></div></div>' +
      '<div id="event-results"></div></section>';
    const select = root.querySelector('#event-subnet');
    select.value = view.subnet;
    select.addEventListener('change', () => { view.subnet = select.value; view.page = 1; this.update(); });
    root.querySelector('#browser-alerts').addEventListener('click', async () => {
      if (alertsEnabled()) savePreference(null);
      else if ('Notification' in window && await Notification.requestPermission() === 'granted') {
        savePreference({ enabledAt: Date.now(), seen: (state.data.events?.data || []).map(event => event.id) });
      }
      this.update();
    });
    root.addEventListener('click', event => {
      const button = event.target.closest('button');
      if (button?.dataset.eventKind) {
        view.kind = button.dataset.eventKind;
        view.page = 1;
        history.replaceState(null, '', view.kind === 'alert' ? '#events/alerts' : '#events');
        this.update();
      }
      if (button?.dataset.eventPage) { view.page += Number(button.dataset.eventPage); this.update(); }
    });
  },
  update() {
    const all = (state.data.events?.data || []).filter(event => !view.subnet || String(event.netuid) === view.subnet);
    // Kinds without events are left out, except the one that is selected.
    const kinds = EVENT_KINDS.map(([id, label]) => [id, label, all.filter(event => matchesKind(event, id)).length])
      .filter(([id, , count]) => count || id === 'all' || id === view.kind).map(([id, label, count]) => [id, state.data.events ? label + ' ' + count : label]);
    const tabs = document.getElementById('event-kinds');
    const tabHtml = switcher(kinds, view.kind, 'event-kind');
    if (tabs.markup !== tabHtml) {
      const focused = tabs.contains(document.activeElement);
      tabs.markup = tabHtml;
      tabs.innerHTML = tabHtml;
      if (focused) tabs.querySelector('[aria-pressed="true"]')?.focus({ preventScroll: true });
    }
    const button = document.getElementById('browser-alerts');
    const supported = 'Notification' in window && window.isSecureContext;
    button.textContent = alertsEnabled() ? 'Stop browser alerts' : 'Turn on browser alerts';
    button.disabled = !supported;
    document.getElementById('browser-alert-note').textContent = !supported ? 'Browser notifications are unavailable here. Telegram alerts still work.' :
      Notification.permission === 'denied' ? 'Notifications are blocked in this browser’s site settings.' :
      alertsEnabled() ? 'Alerts go to Telegram, and to this browser while the page is open.' : 'Every change the monitor records. Alerts also go to Telegram.';
    const feed = state.data.events;
    const results = document.getElementById('event-results');
    if (!feed) { results.innerHTML = empty(state.errors.events || 'Loading events…'); return; }
    const rows = all.filter(event => matchesKind(event, view.kind));
    view.page = Math.max(1, Math.min(view.page, Math.ceil(rows.length / PAGE)));
    const start = (view.page - 1) * PAGE;
    results.innerHTML = (feed.note ? '<div class="table-note">' + escape(feed.note) + '</div>' : '') +
      (feed.baseline && !feed.data.length ? '<div class="table-note">The first snapshot set the baseline. Changes from the next build onwards appear here.</div>' : '') +
      eventList(rows.slice(start, start + PAGE), { byDay: true }) +
      (rows.length > PAGE ? pager('event-page', (start + 1) + '–' + Math.min(rows.length, start + PAGE) + ' of ' + rows.length, start > 0, start + PAGE < rows.length) : '');
  },
};
