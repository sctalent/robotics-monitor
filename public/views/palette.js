// Jump search: any subnet, section, running competition or miner from the keyboard.
import { SUBNETS, tabsOf } from '../lib/subnets.js';
import { overview, state } from '../lib/store.js';
import { escape, icon } from '../lib/ui.js';
import { matchItems } from '../lib/timeline.js';
import { isOpen } from './common.js';

const SECTION_ICONS = { competitions: 'flag', emissions: 'chart', miners: 'robot', github: 'git', discord: 'chat' };

function catalog() {
  return [
    { label: 'Overview', detail: 'All subnets', href: '#overview', icon: 'grid', common: true },
    { label: 'Events', detail: 'Every recorded change', href: '#events', icon: 'bell', common: true },
    { label: 'Alerts', detail: 'Events also sent to Telegram', href: '#events/alerts', icon: 'bell' },
    ...SUBNETS.map(subnet => ({ label: subnet.name, detail: 'SN' + subnet.netuid, keywords: subnet.focus, href: '#sn/' + subnet.netuid, icon: 'layers',
      exact: [String(subnet.netuid), 'sn' + subnet.netuid, subnet.name.toLowerCase()], common: true })),
    ...overview().flatMap(subnet => subnet.competitions.filter(isOpen).map(item => ({ label: item.name, detail: subnet.name + ' · SN' + subnet.netuid,
      keywords: 'competition', href: '#sn/' + subnet.netuid + '/competitions/' + encodeURIComponent(item.id), icon: 'flag' }))),
    ...SUBNETS.flatMap(subnet => [...tabsOf(subnet).map(([id, label]) => ({ label: subnet.name + ' · ' + label, detail: 'SN' + subnet.netuid,
      href: '#sn/' + subnet.netuid + '/' + id, icon: SECTION_ICONS[id] || 'task' })),
      { label: subnet.name + ' · Events', detail: 'SN' + subnet.netuid, href: '#events/all/' + subnet.netuid, icon: 'bell' }]),
  ];
}

// "#160", "uid 160" or a pasted address looks up a miner: on the open subnet, or on whichever one is picked.
function accountItems(query) {
  const uid = /^(?:uid\s*|#)(\d{1,5})$/i.exec(query.trim())?.[1];
  const key = /^5[1-9A-HJ-NP-Za-km-z]{7,47}$/.exec(query.trim())?.[0];
  if (!uid && !key) return [];
  const here = state.route.netuid;
  return SUBNETS.filter(subnet => !here || subnet.netuid === here).map(subnet => ({ label: uid ? 'UID ' + uid : key.slice(0, 12) + (key.length > 12 ? '…' : ''),
    detail: 'Find in ' + subnet.name + ' miners · SN' + subnet.netuid, href: '#sn/' + subnet.netuid + '/miners/' + (uid || key), icon: 'search' }));
}

let dialog;
let items = [];
let active = 0;

function draw() {
  const query = dialog.querySelector('input').value;
  items = [...accountItems(query), ...matchItems(catalog(), query)];
  active = 0;
  dialog.querySelector('ul').innerHTML = items.map((item, index) => '<li role="option" id="palette-' + index + '" data-index="' + index + '">' + icon(item.icon) +
    '<strong>' + escape(item.label) + '</strong><small>' + escape(item.detail) + '</small></li>').join('');
  dialog.querySelector('p').hidden = items.length > 0;
  mark();
}

function mark() {
  for (const row of dialog.querySelectorAll('li')) row.setAttribute('aria-selected', String(Number(row.dataset.index) === active));
  const input = dialog.querySelector('input');
  if (items.length) input.setAttribute('aria-activedescendant', 'palette-' + active); else input.removeAttribute('aria-activedescendant');
  dialog.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest' });
}

function go(index) {
  const item = items[index];
  if (!item) return;
  dialog.close();
  location.hash = item.href;
}

function create() {
  dialog = document.createElement('dialog');
  dialog.className = 'palette';
  dialog.setAttribute('aria-label', 'Go to');
  dialog.innerHTML = '<label class="search"><span>' + icon('search') + '</span><input type="text" role="combobox" aria-expanded="true" aria-controls="palette-list" aria-autocomplete="list" ' +
    'autocomplete="off" spellcheck="false" placeholder="Subnet, section, competition, UID or address" aria-label="Go to a subnet, section, competition, UID or address"></label>' +
    '<ul id="palette-list" role="listbox" aria-label="Matches"></ul><p class="empty" hidden>Nothing matches. Try a subnet number, “80 miners”, or “#160”.</p>' +
    '<footer><span><kbd>↑</kbd><kbd>↓</kbd> to move</span><span><kbd>Enter</kbd> to open</span><span><kbd>Esc</kbd> to close</span></footer>';
  document.body.append(dialog);
  dialog.querySelector('input').addEventListener('input', draw);
  dialog.addEventListener('keydown', event => {
    if (event.isComposing) return;
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      if (items.length) active = (active + (event.key === 'ArrowDown' ? 1 : items.length - 1)) % items.length;
      mark();
    } else if (event.key === 'Enter') { event.preventDefault(); go(active); }
  });
  dialog.addEventListener('click', event => {
    if (event.target === dialog) return dialog.close();
    const row = event.target.closest('li');
    if (row) go(Number(row.dataset.index));
  });
  dialog.querySelector('ul').addEventListener('pointermove', event => {
    const row = event.target.closest('li');
    if (row && Number(row.dataset.index) !== active) { active = Number(row.dataset.index); mark(); }
  });
}

export function openPalette() {
  if (!dialog) create();
  if (dialog.open) return;
  dialog.querySelector('input').value = '';
  dialog.showModal();
  draw();
  dialog.querySelector('input').focus();
}

export function bindPalette(button) {
  const mac = /Mac|iPhone|iPad/.test(navigator.platform);
  button.querySelector('kbd').textContent = mac ? '⌘ K' : 'Ctrl K';
  button.addEventListener('click', openPalette);
  document.addEventListener('keydown', event => {
    const typing = event.target.closest?.('input, select, textarea, [contenteditable]');
    if ((event.key.toLowerCase() === 'k' && (event.ctrlKey || event.metaKey) && !event.altKey && !event.shiftKey) ||
        (event.key === '/' && !typing && !event.ctrlKey && !event.metaKey && !event.altKey)) {
      event.preventDefault();
      openPalette();
    }
  });
}
