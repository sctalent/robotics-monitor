import { competitionChoices, competitionIsArchived, competitionSections, competitionStatus, podiumShares, selectCompetition } from '../lib/competitions.js';
import { matchIdentity } from '../lib/roles.js';
import { chainOf, graphOf, load as loadFeed, note, overviewOf, state } from '../lib/store.js';
import { badge, countdown, date, empty, escape, link, money, number, relative, score, share, switcher, table, timestamp } from '../lib/ui.js';
import { competitionStandings, nextStep, scheduleTrack, who } from './common.js';
import { bindDetails, renderDetailSections } from './details.js';
import { alphaToTao, dailyAllocation } from '../lib/money.js';
import { quoteOf, valuationNote } from '../lib/valuation.js';

// The reward published for one competition, with the basis it was published on.
function emission(item, netuid) {
  const rewards = item.rewards || {};
  const quote = quoteOf(netuid);
  const gross = dailyAllocation(chainOf(netuid)).minerGross;
  if (Number.isFinite(rewards.dailyAlpha)) return { value: alphaToTao(rewards.dailyAlpha, quote), unit: 'TAO-eq / day', basis: 'Reported by the project' };
  if (Number.isFinite(rewards.targetShare)) return { value: gross == null ? null : gross * rewards.targetShare, unit: 'TAO-eq / day', basis: 'Target, ' + share(rewards.targetShare) + ' of miners' };
  if (Number.isFinite(rewards.configuredShare)) return { value: gross == null ? null : gross * rewards.configuredShare, unit: 'TAO-eq / day', basis: 'Configured, ' + share(rewards.configuredShare) + ' of miners' };
  if (Number.isFinite(rewards.poolAlpha)) return { value: alphaToTao(rewards.poolAlpha, quote), unit: 'TAO-eq', basis: 'Season pool' };
  return null;
}

function seasonCompetition(row, current) {
  return { ...current, id: String(row.id), name: row.label, status: row.status, stage: row.status,
    kind: row.track, entries: row.submission_count ?? current?.entries ?? state.data['sn80-submissions-' + row.id]?.data?.length ?? null, url: 'https://openroboto.ai/',
    schedule: [['Submissions open', row.submit_opens_at], ['Submissions close', row.submit_closes_at]].filter(([, at]) => at).map(([label, at]) => ({ label, at })),
    champion: current?.champion || (typeof row.champion === 'object' ? row.champion : null), leaders: current?.leaders || [] };
}

export function loadCompetitionDashboard(load, meta, id, force) {
  if (meta.details && meta.netuid !== 42) load('details-' + meta.netuid, '/api/details?netuid=' + meta.netuid, force);
  if (meta.netuid !== 80) return;
  load('sn80-tracks', '/api/sn80/tracks', force).then(feed => {
    const season = feed?.data?.find(row => String(row.id) === String(id)) || feed?.data?.find(row => !/archived|ended|completed/.test(row.status)) || feed?.data?.[0];
    if (season) loadSeason(load, season, force);
  });
  load('sn80-settlements', '/api/sn80/settlements', force);
}

function loadSeason(load, season, force = false) {
  if (!['task', 'sim', 'real'].includes(season.track)) return;
  load('sn80-submissions-' + season.id, '/api/sn80/submissions?' + new URLSearchParams({ id: season.id, track: season.track }), force);
  load('sn80-season-' + season.id, '/api/sn80/leaderboard?' + new URLSearchParams({ id: season.id, track: season.track }), force);
}

function openRobotoResults(item) {
  const feed = state.data['sn80-submissions-' + item.id];
  const board = state.data['sn80-season-' + item.id];
  const sections = [];
  if (feed) sections.push({ type: 'table', title: 'Submissions', search: true, rowNote: 'reason',
    note: 'Published records for this season only. Submission times use your local time zone.',
    columns: [['submitted', 'Submission time', 'timestamp'], ['uid', 'UID', 'uid'], ['role', 'Role now', 'role'], ['hotkey', 'Hotkey', 'hotkey'],
      ['model', 'Model or task', 'text'], ['status', 'State', 'badge'], ['score', 'Score', 'score'], ['reason', 'Rejection reason', 'text']],
    rows: feed.data.map(row => ({ submitted: row.submittedAt, uid: row.uid, hotkey: row.hotkey, model: row.model || row.taskId, status: row.status, score: row.score, reason: row.rejection }))
      .sort((a, b) => Date.parse(b.submitted) - Date.parse(a.submitted)) });
  const leaders = (Array.isArray(board?.data) ? board.data : board?.data?.rows) || [];
  if (leaders.length) sections.push({ type: 'table', title: 'Season results', search: true,
    columns: [['rank', 'Rank', 'number'], ['task', 'Task', 'text'], ['uid', 'UID', 'uid'], ['role', 'Role now', 'role'], ['hotkey', 'Hotkey', 'hotkey'], ['status', 'State', 'badge'], ['score', 'Score', 'score']],
    rows: leaders.map(row => ({ rank: row.rank, task: row.summary?.title || row.task_id, uid: row.uid ?? row.miner_uid, hotkey: row.hotkey || row.miner?.hotkey,
      status: row.status, score: row.score?.mean ?? row.total_score ?? (typeof row.score === 'number' ? row.score : null) })) });
  return sections;
}

function rewardDetail(item, netuid, notes) {
  const rewards = item.rewards || {};
  const shares = podiumShares(rewards.podiumSplit);
  const quote = quoteOf(netuid);
  const gross = dailyAllocation(chainOf(netuid)).minerGross;
  const facts = [
    ...(Number.isFinite(rewards.totalAlpha) ? [['Reported total earnings at this quote', money(alphaToTao(rewards.totalAlpha, quote))]] : []),
    ...(Number.isFinite(rewards.poolAlpha) ? [['Published season pool at this quote', money(alphaToTao(rewards.poolAlpha, quote))]] : []),
    ...(rewards.status ? [['Reward status', escape(rewards.status)]] : []),
    ...(shares.length ? [['Podium split', escape(shares.map(share).join(' / '))]] : []),
    ...(Number.isFinite(rewards.leaderShare) ? [['Leader bonus when eligible', money(gross == null ? null : gross * rewards.leaderShare, 'TAO-eq / day') +
      ' (' + share(rewards.leaderShare) + ')']] : []),
  ];
  return '<details class="competition-disclosure"><summary>Rewards and notes</summary>' +
    (facts.length ? '<dl class="fact-list">' + facts.map(([label, value]) => '<div><dt>' + escape(label) + '</dt><dd>' + value + '</dd></div>').join('') + '</dl>' : '') +
    (rewards.note ? '<div class="table-note">' + escape(rewards.note) + '</div>' : '') +
    (notes ? '<div class="table-note">' + escape(notes) + '</div>' : '') + valuationNote(netuid, true) + '</details>';
}

// Only published figures get a tile; the rest is named once underneath, so an empty board does not look like a full one.
function competitionSnapshot(item, netuid, champion) {
  const step = nextStep(item);
  const reward = emission(item, netuid);
  const since = /^\d{4}-\d{2}-\d{2}T/.test(champion?.since || '') ? date(champion.since) : champion?.since;
  const stats = [
    champion && ['Leader', who(champion), [Number.isFinite(champion.score) ? 'Score ' + score(champion.score) : '', since ? 'since ' + since : ''].filter(Boolean).join(' · ')],
    Number.isFinite(item.entries) && ['Submissions', number.format(item.entries), item.acceptingSubmissions === true ? 'Accepting entries' : item.acceptingSubmissions === false && !item.testMode ? 'Entries closed' : ''],
    step && ['Next milestone', countdown(step.at), step.label + ' · ' + date(step.at)],
    reward && ['Reward', money(reward.value, reward.unit), reward.basis],
  ].filter(Boolean);
  const missing = [!champion && !item.leaders?.length && 'leader', !Number.isFinite(item.entries) && 'submission count', !step && !competitionIsArchived(item) && 'upcoming dates', !reward && 'reward for this competition'].filter(Boolean);
  return '<div class="board"><div class="competition-title"><h2>' + escape(item.name) + '</h2>' + badge(competitionStatus(item)) + (item.url ? link(item.url, 'Open source ↗', 'detail-link') : '') + '</div>' +
    (stats.length ? '<div class="stat-row inset">' + stats.map(([label, value, detail]) => '<div class="stat"><span>' + label + '</span><strong>' + value +
      '</strong><small>' + escape(detail) + '</small></div>').join('') + '</div>' : '') +
    (missing.length ? '<div class="table-note">Not published: ' + escape(missing.join(', ')) + '. <a href="#sn/' + netuid + '/emissions">See subnet emissions</a></div>' : '') +
    scheduleTrack(item.schedule) + '</div>';
}

function railItem(row, netuid, selected) {
  const step = nextStep(row);
  const reward = emission(row, netuid);
  const meta = [Number.isFinite(row.entries) ? number.format(row.entries) + (row.entries === 1 ? ' submission' : ' submissions') : '', row.champion ? 'leader ' + who(row.champion) : ''].filter(Boolean).join(' · ');
  return '<li><button type="button" data-pick-competition="' + escape(row.id) + '"' + (String(row.id) === selected ? ' aria-current="true"' : '') + '><strong>' + escape(row.name) + '</strong>' +
    '<span class="rail-line">' + badge(competitionStatus(row)) + (step ? '<small title="' + escape(step.label + ' · ' + timestamp(step.at)) + '">' + escape(step.label + ' ' + relative(step.at)) + '</small>' : '') + '</span>' +
    (meta || reward ? '<span class="rail-line"><small>' + meta + '</small>' + (reward ? '<small>' + money(reward.value, reward.unit) + '</small>' : '') + '</span>' : '') + '</button></li>';
}

export function mountCompetitionDashboard(body, meta, initialId, onSelection) {
  body.innerHTML = '<div class="competition-layout"><aside class="competition-rail" aria-label="Competitions" hidden><div class="switcher" id="competition-scope" role="group" aria-label="Competition catalog"></div>' +
    '<label class="rail-select"><span class="sr-only">Competition</span><select id="competition-select" disabled></select></label><ul id="competition-list"></ul></aside>' +
    '<div class="competition-main"><div id="competition-notice"></div><div id="competition-result"></div><div id="competition-standings"></div><div id="competition-records"></div><div id="competition-rewards"></div></div></div>';
  const $ = id => body.querySelector('#competition-' + id);
  const records = $('records');
  bindDetails(records);
  let selected = initialId || '';
  let last;
  let scope = null;
  let catalog = [];
  let selectionKey;
  let requestedSeason;
  const update = () => {
    const subnet = overviewOf(meta.netuid);
    const feed = state.data['details-' + meta.netuid];
    // Details can arrive before the overview. Choosing then would settle on an archived contest and stay there.
    const ready = subnet || state.errors.overview;
    const choices = ready ? competitionChoices(subnet?.competitions, feed?.data?.tabs) : [];
    if (ready && meta.netuid === 80) for (const season of state.data['sn80-tracks']?.data || []) {
      const index = choices.findIndex(item => String(item.id) === String(season.id));
      let item = seasonCompetition(season, choices[index]);
      const pool = state.data['sn80-settlements']?.data?.find(row => String(row.competition_id) === String(season.id));
      if (pool) item = { ...item, rewards: { poolAlpha: Number(pool.pool_total_rao) / 1e9, status: pool.status } };
      if (index >= 0) choices[index] = item; else choices.push(item);
    }
    const catalogLoading = meta.netuid === 80 ? !state.data['sn80-tracks'] && !state.errors['sn80-tracks'] :
      Boolean(meta.netuid !== 42 && meta.details && !feed && !state.errors['details-' + meta.netuid]);
    let item = selectCompetition(choices, selected, catalogLoading);
    if (item) {
      selected = String(item.id);
      scope = competitionIsArchived(item) ? 'archive' : 'current';
    }
    catalog = choices;
    const visible = choices.filter(row => competitionIsArchived(row) === (scope === 'archive'));
    if (meta.netuid === 80 && item) {
      const season = state.data['sn80-tracks']?.data?.find(row => String(row.id) === selected);
      if (season && requestedSeason !== selected) { requestedSeason = selected; loadSeason(loadFeed, season); }
      const pool = state.data['sn80-settlements']?.data?.find(row => String(row.competition_id) === selected);
      if (pool) item = { ...item, champion: item.champion || (pool.champion_hotkey ? { hotkey: pool.champion_hotkey } : null),
        rewards: { poolAlpha: Number(pool.pool_total_rao) / 1e9, status: pool.status,
        note: 'This is the published settlement pool for this season, not a daily emission rate or a confirmed transfer.' } };
    }
    const graph = graphOf(meta.netuid);
    const owner = chainOf(meta.netuid).ownerHotkey;
    const quote = quoteOf(meta.netuid);
    const fill = entry => matchIdentity(entry, graph, owner);
    const inputs = [subnet, feed, graph, owner, selected, scope, Math.floor(Date.now() / 60000), state.errors['details-' + meta.netuid], state.data['sn80-tracks'],
      state.data['sn80-submissions-' + selected], state.data['sn80-season-' + selected], state.data['sn80-settlements'],
      state.errors['sn80-submissions-' + selected], state.errors['sn80-season-' + selected], quote?.price, quote?.block, quote?.at];
    if (!last?.every((value, i) => value === inputs[i])) {
      last = inputs;
      $('notice').innerHTML = (subnet?.staleCompetitions ? '<div class="notice">Competition data is delayed. Showing the last good results.</div>' : '') +
        note('details-' + meta.netuid) +
        (!feed && state.errors['details-' + meta.netuid] ? '<div class="notice">' + escape(state.errors['details-' + meta.netuid]) + '</div>' : '') +
        (meta.netuid === 80 ? note('sn80-submissions-' + selected) + note('sn80-season-' + selected) : '');
      const options = visible.map(row => '<option value="' + escape(row.id) + '">' + escape(row.name) + '</option>').join('');
      const select = $('select');
      const list = visible.map(row => railItem({ ...row, champion: fill(row.champion) }, meta.netuid, selected)).join('');
      const archived = choices.filter(competitionIsArchived).length;
      const scopes = archived && archived < choices.length ? switcher([['current', 'Current ' + (choices.length - archived)], ['archive', 'Archive ' + archived]], scope || 'current', 'competition-scope') : '';
      for (const [element, html] of [[select, options], [$('list'), list], [$('scope'), scopes]]) {
        if (element.markup === html) continue;
        // Redrawing the list on a chain update must not drop keyboard focus.
        const focused = element.contains(document.activeElement) ? { ...document.activeElement.dataset } : null;
        element.markup = html;
        element.innerHTML = html;
        if (focused) [...element.querySelectorAll('button')].find(button => Object.entries(focused).every(([key, value]) => button.dataset[key] === value))?.focus({ preventScroll: true });
      }
      select.disabled = !item;
      if (item) select.value = selected;
      $('scope').hidden = !scopes;
      body.querySelector('.competition-rail').hidden = choices.length < 2;
      body.querySelector('.competition-layout').classList.toggle('single', choices.length < 2);
      const champion = fill(item?.champion);
      const result = item ? competitionSnapshot(item, meta.netuid, champion)
        : catalogLoading && selected ? empty('Loading the selected competition…') : !subnet ? empty('Loading competitions…') :
          '<div class="empty-state"><h2>No public competitions</h2><p>' + escape(subnet.note || 'This subnet lists no competitions right now.') + '</p><div>' +
          '<a class="button" href="#sn/' + meta.netuid + '/emissions">Emissions</a><a class="button" href="#sn/' + meta.netuid + '/miners">Miners</a><a class="button" href="#sn/' + meta.netuid + '/github">GitHub</a></div></div>';
      const counts = Object.entries(item?.entryCounts || {}).filter(([, n]) => Number.isFinite(n)).map(([name, n]) =>
        number.format(n) + ' ' + name.replace(/[A-Z]/g, char => ' ' + char.toLowerCase()).replaceAll('_', ' '));
      const notes = [item?.kind, ...counts, subnet?.note].filter(Boolean).join(' · ');
      const rewards = item ? rewardDetail(item, meta.netuid, notes) : '';
      const standings = item ? competitionStandings({ ...item, champion, leaders: item.leaders?.map(fill) }) : '';
      for (const [id, html] of [['result', result], ['rewards', rewards], ['standings', standings]]) {
        const element = $(id);
        if (element.markup === html) continue;
        const open = selected === element.competitionId ? [...element.querySelectorAll('details[open]')]
          .map(details => details.querySelector('summary')?.textContent) : [];
        element.competitionId = selected;
        element.markup = html;
        element.innerHTML = html;
        for (const details of element.querySelectorAll('details')) {
          details.open = open.includes(details.querySelector('summary')?.textContent);
        }
      }
      const current = item && !competitionIsArchived(item);
      let sections = item ? competitionSections(feed?.data?.tabs, selected).filter(section => section.rows.length || (current && /submissions/i.test(section.title))) : [];
      if (meta.netuid === 80 && item) sections = openRobotoResults(item);
      // The page already names the competition, so its own tables do not repeat it on every row.
      sections = sections.map(section => ({ ...section, columns: section.columns.filter(([, label, kind]) =>
        !(['link', 'text'].includes(kind) && /^(Competition|Challenge|Board|Family|Tournament)$/.test(label))) }));
      const snapshot = meta.netuid === 80 ? state.data['sn80-submissions-' + selected] : feed;
      if (item && sections.length) renderDetailSections(records, meta.netuid, sections,
        'competition:' + meta.netuid + ':' + selected + ':' + snapshot?.checkedAt + ':' + (state.data['sn80-season-' + selected]?.checkedAt || ''), '', 'competition:' + meta.netuid + ':' + selected);
      else {
        delete records.dataset.detail;
        records.sections = [];
        records.innerHTML = item ? empty(state.errors['sn80-submissions-' + selected] ||
          (meta.netuid === 80 && !snapshot ? 'Loading this season’s submissions…' :
            // A failed or pending download says nothing about what the project publishes.
            meta.netuid !== 42 && meta.details && !feed ? (state.errors['details-' + meta.netuid] ? 'Submission records could not be loaded. The page tries again every two minutes, or use Refresh.' : 'Loading submission records…') : standings ? 'No submission records are published for this competition.' : 'No standings or submission records are published for this competition.')) : '';
      }
      // Changing the selected board also changes the history window, including archived contests.
      const nextKey = selected + ':' + (item?.schedule || []).map(step => step.at).join('|');
      if (selectionKey !== nextKey) { selectionKey = nextKey; onSelection(item); }
    }
  };
  const choose = id => {
    selected = String(id);
    history.replaceState(null, '', '#sn/' + meta.netuid + '/competitions/' + encodeURIComponent(selected));
    body.dispatchEvent(new CustomEvent('competitionchange'));
  };
  $('scope').addEventListener('click', event => {
    const target = event.target.closest('button')?.dataset.competitionScope;
    const first = target && catalog.find(row => competitionIsArchived(row) === (target === 'archive'));
    if (first) choose(first.id);
  });
  $('select').addEventListener('change', event => choose(event.target.value));
  body.addEventListener('click', event => {
    const id = event.target.closest('[data-pick-competition]')?.dataset.pickCompetition;
    if (id != null) choose(id);
  });
  return update;
}
