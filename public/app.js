// Router and refresh loop. Routes: #overview, #events, #sn/<netuid>/<section>/<param>.
import { load, setRenderer, state } from './lib/store.js';
import { SUBNETS, subnetByNetuid, tabsOf } from './lib/subnets.js';
import { escape, icon } from './lib/ui.js';
import { eventsView, notifyNewAlerts } from './views/events.js';
import { overviewView } from './views/overview.js';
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
  return { page: head === 'events' ? 'events' : 'overview' };
}

function title(route) {
  const view = VIEWS[route.page];
  return typeof view.title === 'function' ? view.title(route) : view.title;
}

function navigation(route) {
  for (const item of document.querySelectorAll('[data-nav]')) {
    const target = item.dataset.nav;
    const current = target === route.page || (route.page === 'subnet' && target === 'sn' + route.netuid);
    if (current) item.setAttribute('aria-current', 'page'); else item.removeAttribute('aria-current');
  }
  $('breadcrumb').textContent = title(route);
  document.title = (route.page === 'overview' ? '' : title(route) + ' · ') + 'Robotics Subnets Monitor';
}

function render() {
  const route = state.route;
  VIEWS[route.page].update(route);
  const failed = ['overview', 'events'].some(key => state.errors[key]);
  const loaded = state.data.overview;
  $('source-status').className = 'source-status' + (failed ? ' partial' : loaded ? ' live' : '');
  $('source-status').innerHTML = '<i></i>' + (failed ? 'Source delayed' : loaded ? 'Sources connected' : 'Connecting');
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
$('subnet-nav').innerHTML = SUBNETS.map(subnet => '<a href="#sn/' + subnet.netuid + '" data-nav="sn' + subnet.netuid + '"><span class="nav-id">SN' + subnet.netuid +
  '</span>' + escape(subnet.name) + '</a>').join('');
for (const element of document.querySelectorAll('[data-icon]')) element.innerHTML = icon(element.dataset.icon);
$('refresh').addEventListener('click', () => refresh(true));
window.addEventListener('hashchange', show);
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

show();
load('events', '/api/events').then(notifyNewAlerts);

// Chain figures (price, emission, registration) are read live every 20 seconds, faster than the build's snapshots,
// and so is the metagraph table on a Miners page.
function pollChain() {
  if (document.hidden) return;
  load('chain', '/api/chain', true);
  const route = state.route;
  if (route.page === 'subnet' && route.section === 'miners') {
    load('metagraph-' + route.netuid, '/api/metagraph?netuid=' + route.netuid, true);
    load('price-' + route.netuid, '/api/price?netuid=' + route.netuid, true);
  }
}
pollChain();
setInterval(pollChain, 20_000);
let last = Date.now();
setInterval(() => {
  if (document.hidden || Date.now() - last < 120_000) return;
  last = Date.now();
  refresh(true);
}, 30_000);
document.addEventListener('visibilitychange', () => {
  if (!document.hidden && Date.now() - last >= 120_000) { last = Date.now(); refresh(true); }
});
