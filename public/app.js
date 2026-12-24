// Router and refresh loop. Routes: #overview, #events/<kind>/<netuid>, #sn/<netuid>/<section>/<param>.
import { watchBlocks } from './lib/live.js';
import { load, setRenderer, state } from './lib/store.js';
import { isRobotics, SUBNETS, subnetByNetuid, tabsOf } from './lib/subnets.js';
import { escape, icon, tickCountdowns } from './lib/ui.js';
import { eventsView, notifyNewAlerts, unseenAlerts } from './views/events.js';
import { overviewView } from './views/overview.js';
import { bindPalette } from './views/palette.js';
import { subnetView } from './views/subnet.js';

const $ = id => document.getElementById(id);
const VIEWS = { overview: overviewView, events: eventsView, subnet: subnetView };
// Addresses from the OpenRoboto-only monitor keep working.
const LEGACY = { tracks: 'sn/80/seasons', emissions: 'sn/80/miners', submissions: 'sn/80/submissions', github: 'sn/80/github', robotics: 'overview' };

function parse() {
  const [head, ...rest] = location.hash.replace(/^#\/?/, '').split('/');
  if (LEGACY[head]) {
    const target = head === 'robotics' && /^\d+$/.test(rest[0] || '') ? 'sn/' + rest[0] : head === 'submissions' && rest[0] ? LEGACY[head] + '/' + rest[0] : LEGACY[head];
    history.replaceState(null, '', '#' + target);
    return parse();
  }
  if (head === 'sn' && subnetByNetuid(rest[0])) {
    const meta = subnetByNetuid(rest[0]);
    const sections = tabsOf(meta).map(([id]) => id);
    return { page: 'subnet', netuid: meta.netuid, section: sections.includes(rest[1]) ? rest[1] : 'competitions', param: rest[2] || null };
  }
  return head === 'events' ? { page: 'events', kind: rest[0], subnet: rest[1] } : { page: 'overview' };
}

function title(route) {
  const view = VIEWS[route.page];
  return typeof view.title === 'function' ? view.title(route) : view.title;
}

function navigation(route) {
  for (const item of document.querySelectorAll('[data-nav]')) {
    const current = item.dataset.nav === route.page;
    if (current) item.setAttribute('aria-current', 'page'); else item.removeAttribute('aria-current');
  }
  $('subnet-picker').value = route.netuid || '';
  for (const item of $('subnet-strip').querySelectorAll('a')) {
    const current = Number(item.dataset.netuid) === route.netuid;
    // Switching subnets keeps the section when the other subnet has it.
    const section = route.section && tabsOf(subnetByNetuid(item.dataset.netuid)).some(([id]) => id === route.section) ? route.section : 'competitions';
    item.href = '#sn/' + item.dataset.netuid + '/' + section;
    if (current) { item.setAttribute('aria-current', 'page'); item.scrollIntoView({ block: 'nearest', inline: 'nearest' }); } else item.removeAttribute('aria-current');
  }
  document.title = (route.page === 'overview' ? '' : title(route) + ' · ') + 'Robotics Subnets Monitor';
}

function render() {
  const route = state.route;
  VIEWS[route.page].update(route);
  tickCountdowns();
  const unseen = route.page === 'events' ? 0 : unseenAlerts();
  $('event-count').hidden = !unseen;
  $('event-count').firstChild.textContent = unseen > 99 ? '99+' : unseen;
  const overview = state.data.overview?.data;
  const liveKey = route.page === 'subnet' ? 'chain-' + route.netuid : 'chain';
  const subnets = overview?.subnets || [];
  const visible = route.page === 'subnet' ? subnets.filter(subnet => subnet.netuid === route.netuid) : route.page === 'overview' ? subnets : [];
  const delayed = visible.filter(subnet => subnet.health.some(source => !source.ok));
  const failures = delayed.flatMap(subnet => subnet.health.filter(source => !source.ok).map(source =>
    (route.page === 'subnet' ? '' : subnet.name + ': ') + source.name));
  if (state.errors[liveKey] && route.page !== 'events') failures.unshift('Finney');
  if (state.errors.overview || state.data.overview?.stale) failures.unshift('Subnet snapshot');
  if (state.errors.events && route.page === 'events') failures.unshift('Events');
  if (route.page === 'overview' && overview?.staleCandidates) failures.push('Subnet registry');
  if (route.page === 'subnet') {
    const key = route.section === 'github' ? 'github-' + subnetByNetuid(route.netuid).github :
      route.section === 'discord' ? 'discord' : 'details-' + route.netuid;
    if (state.errors[key] || state.data[key]?.stale) failures.push(
      route.section === 'github' ? 'GitHub' : route.section === 'discord' ? 'Discord' : 'Project details');
  }
  for (const item of $('subnet-strip').querySelectorAll('a')) {
    const subnet = subnets.find(row => row.netuid === Number(item.dataset.netuid));
    const late = subnet?.health.filter(source => !source.ok).map(source => source.name) || [];
    item.classList.toggle('late', late.length > 0);
    item.title = item.dataset.name + (late.length ? ' · delayed: ' + late.join(', ') : '');
  }
  const sources = [...new Set(failures)];
  const loaded = state.data.overview || (route.page === 'events' && state.data.events);
  const indicator = $('source-status');
  const label = sources.length ? (sources.length === 1 && route.page === 'subnet' ? sources[0] + ' delayed' : sources.length + (sources.length === 1 ? ' source delayed' : ' sources delayed'))
    : loaded ? 'Sources connected' : 'Connecting';
  indicator.className = 'source-status' + (sources.length ? ' partial' : loaded ? ' live' : '');
  indicator.title = sources.join(', ');
  if (indicator.dataset.label !== label) {
    indicator.dataset.label = label;
    // Phones have room for the count but not the sentence.
    indicator.innerHTML = '<i></i><span class="status-text">' + escape(label) + '</span>' + (sources.length ? '<span class="status-short" aria-hidden="true">' + sources.length + ' late</span>' : '');
  }
}

function show() {
  const route = parse();
  state.route = route;
  const root = document.createElement('div');
  $('view').replaceChildren(root);
  VIEWS[route.page].mount(root, route);
  navigation(route);
  window.scrollTo(0, 0);
  render();
  VIEWS[route.page].load(load, route, false);
}

function refresh(force) {
  const route = state.route;
  VIEWS[route.page].load(load, route, force);
  // The event log is always polled so browser alerts work from any page.
  load('events', '/api/events', force).then(notifyNewAlerts);
}

setRenderer(render);
for (const [label, robotics] of [['Robotics', true], ['Also watched', false]]) {
  const options = SUBNETS.filter(subnet => isRobotics(subnet) === robotics).map(subnet =>
    '<option value="' + subnet.netuid + '">' + escape(subnet.name) + ' · SN' + subnet.netuid + '</option>').join('');
  $('subnet-picker').insertAdjacentHTML('beforeend', '<optgroup label="' + label + '">' + options + '</optgroup>');
  $('subnet-strip').insertAdjacentHTML('beforeend', '<div role="group" aria-label="' + label + '">' + SUBNETS.filter(subnet => isRobotics(subnet) === robotics).map(subnet =>
    '<a href="#sn/' + subnet.netuid + '" data-netuid="' + subnet.netuid + '" data-name="' + escape(subnet.name) + '"><small>' + subnet.netuid + '</small>' + escape(subnet.short) + '</a>').join('') + '</div>');
}
$('subnet-picker').addEventListener('change', event => {
  const subnet = subnetByNetuid(event.target.value);
  if (!subnet) {
    event.target.value = state.route.netuid || '';
    return;
  }
  const section = tabsOf(subnet).some(([id]) => id === state.route.section) ? state.route.section : 'competitions';
  location.hash = '#sn/' + subnet.netuid + '/' + section;
});
document.querySelector('.skip').addEventListener('click', event => {
  event.preventDefault();
  $('view').focus();
  $('view').scrollIntoView();
});
for (const element of document.querySelectorAll('[data-icon]')) element.innerHTML = icon(element.dataset.icon);
$('time-zone').textContent = 'Times in ' + (Intl.DateTimeFormat().resolvedOptions().timeZone || 'your local time zone');
const isDark = () => (document.documentElement.dataset.theme || (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light')) === 'dark';
function drawTheme() { $('theme').innerHTML = icon(isDark() ? 'sun' : 'moon'); }
drawTheme();
matchMedia('(prefers-color-scheme: dark)').addEventListener('change', drawTheme);
$('theme').addEventListener('click', () => {
  const root = document.documentElement;
  root.dataset.theme = isDark() ? 'light' : 'dark';
  drawTheme();
  try { localStorage.setItem('robotics-theme', root.dataset.theme); } catch { /* This page only. */ }
});
$('refresh').addEventListener('click', () => { refresh(true); pollChain(); });
window.addEventListener('hashchange', () => { show(); pollChain(); });
document.addEventListener('click', async event => {
  const copy = event.target.closest('button')?.dataset.copy;
  if (!copy) return;
  try { await navigator.clipboard.writeText(copy); announce('Address copied'); }
  catch { announce('Copy unavailable. The address is in the link.'); }
});

let toastTimer;
function announce(message) {
  clearTimeout(toastTimer);
  $('toast').hidden = false;
  $('toast').textContent = message;
  toastTimer = setTimeout(() => { $('toast').hidden = true; }, 2600);
}

bindPalette($('open-palette'));
show();
load('events', '/api/events').then(notifyNewAlerts);

function pollChain() {
  const route = state.route;
  if (document.hidden || route.page === 'events') return;
  if (route.page === 'subnet') return load('chain-' + route.netuid, '/api/chain?netuid=' + route.netuid, true);
  return load('chain', '/api/chain', true);
}
watchBlocks(pollChain);
// A countdown that reaches zero redraws the page, which moves it on to the next step.
setInterval(() => { if (!document.hidden && tickCountdowns()) render(); }, 1000);
let last = Date.now();
setInterval(() => {
  if (document.hidden || Date.now() - last < 120_000) return;
  last = Date.now();
  refresh(true);
}, 30_000);
document.addEventListener('visibilitychange', () => {
  if (!document.hidden && Date.now() - last >= 120_000) { last = Date.now(); refresh(true); }
});
