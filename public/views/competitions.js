import { competitionChoices, competitionIsArchived, competitionSections, competitionStatus, podiumShares, selectCompetition } from '../lib/competitions.js';
import { matchIdentity } from '../lib/roles.js';
import { chainOf, graphOf, load as loadFeed, note, overviewOf, state } from '../lib/store.js';
import { badge, date, empty, escape, link, number, relative, score, share, table, when } from '../lib/ui.js';
import { competitionStandings, nextStep, who } from './common.js';
import { bindDetails, renderDetailSections } from './details.js';
import { alphaToTao, dailyAllocation, taoText } from '../lib/money.js';
import { quoteOf, valuationNote } from '../lib/valuation.js';

const count = value => Number.isFinite(value) ? number.format(value) : 'Not published';

function emission(item, netuid) {
  const rewards = item.rewards || {};
  const quote = quoteOf(netuid);
  const gross = dailyAllocation(chainOf(netuid)).minerGross;
  if (Number.isFinite(rewards.dailyAlpha)) return taoText(alphaToTao(rewards.dailyAlpha, quote)) + ' / day (reported)';
  if (Number.isFinite(rewards.targetShare)) return taoText(gross == null ? null : gross * rewards.targetShare) + ' / day (target)';
  if (Number.isFinite(rewards.configuredShare)) return taoText(gross == null ? null : gross * rewards.configuredShare) + ' / day (configured)';
  if (Number.isFinite(rewards.poolAlpha)) return taoText(alphaToTao(rewards.poolAlpha, quote)) + ' season pool';
  return 'Not published per competition';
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
      ['model', 'Model', 'text'], ['status', 'State', 'badge'], ['score', 'Score', 'score'], ['reason', 'Rejection reason', 'text']],
    rows: feed.data.map(row => ({ submitted: row.submittedAt, uid: row.uid, hotkey: row.hotkey, model: row.model || row.taskId, status: row.status, score: row.score, reason: row.rejection }))
      .sort((a, b) => Date.parse(b.submitted) - Date.parse(a.submitted)) });
  const leaders = (Array.isArray(board?.data) ? board.data : board?.data?.rows) || [];
  if (leaders.length) sections.push({ type: 'table', title: 'Season results', search: true,
    columns: [['rank', 'Rank', 'number'], ['uid', 'UID', 'uid'], ['role', 'Role now', 'role'], ['hotkey', 'Hotkey', 'hotkey'], ['status', 'State', 'badge'], ['score', 'Score', 'score']],
    rows: leaders.map(row => ({ rank: row.rank, uid: row.uid ?? row.miner_uid, hotkey: row.hotkey || row.miner?.hotkey,
      status: row.status, score: row.score?.mean ?? row.total_score ?? (typeof row.score === 'number' ? row.score : null) })) });
  return sections;
}

function rewardDetail(item, netuid) {
  const rewards = item.rewards || {};
  const shares = podiumShares(rewards.podiumSplit);
  const facts = [
    ...(Number.isFinite(rewards.totalAlpha) ? [['Reported total earnings at this quote', taoText(alphaToTao(rewards.totalAlpha, quoteOf(netuid)))]] : []),
    ...(Number.isFinite(rewards.poolAlpha) ? [['Published season pool at this quote', taoText(alphaToTao(rewards.poolAlpha, quoteOf(netuid)))]] : []),
    ...(rewards.status ? [['Reward status', rewards.status]] : []),
    ...(shares.length ? [['Podium split', shares.map(share).join(' / ')]] : []),
    ...(Number.isFinite(rewards.leaderShare) ? [['Leader bonus when eligible', taoText(dailyAllocation(chainOf(netuid)).minerGross == null ? null :
      dailyAllocation(chainOf(netuid)).minerGross * rewards.leaderShare) + ' / day (' + share(rewards.leaderShare) + ')']] : []),
  ];
  return '<details class="competition-disclosure"><summary>Reward details and valuation</summary>' +
    (facts.length ? table(['Figure', 'Published value'], facts.map(([label, value]) => [escape(label), escape(value)])) : '') +
    '<div class="table-note">' + escape(rewards.note || 'Competition reward figures use the subnet’s on-chain quote.') +
    '</div>' + valuationNote(netuid, true) + '</details>';
}

function competitionSnapshot(item, netuid, champion) {
  const step = nextStep(item);
  const milestone = step ? escape(step.label) + ' · ' + escape(relative(step.at)) : 'None scheduled';
  const stats = [
    ['Leader', champion ? who(champion) : 'None published', Number.isFinite(champion?.score) ? 'Score ' + score(champion.score) : ''],
    ['Submissions', count(item.entries), item.acceptingSubmissions === true ? 'Accepting entries' : item.acceptingSubmissions === false && !item.testMode ? 'Entries closed' : ''],
    ['Next milestone', milestone, step ? when(step.at) : ''],
    ['Competition reward', escape(emission(item, netuid)), '<a href="#sn/' + netuid + '/emissions">Subnet emissions ↗</a>'],
  ];
  return '<div class="competition-snapshot"><div class="competition-title"><h2>' + link(item.url, item.name) + '</h2>' + badge(competitionStatus(item)) + '</div>' +
    '<dl class="competition-facts">' + stats.map(([label, value, detail]) => '<div><dt>' + label + '</dt><dd>' + value +
      (detail ? '<small>' + detail + '</small>' : '') + '</dd></div>').join('') + '</dl></div>';
}

export function mountCompetitionDashboard(body, meta, initialId, onSelection) {
  body.innerHTML = '<div class="competition-picker"><label>Competition <select id="competition-select" disabled></select></label>' +
    '<label><span class="sr-only">Competition catalog</span><select id="competition-scope"><option value="current">Current</option>' +
    '<option value="archive">Archive</option></select></label></div><div id="competition-notice"></div>' +
    '<div id="competition-result"></div>' +
    '<details class="competition-disclosure"><summary>Compare competitions</summary><div id="competition-summary"></div></details>' +
    '<div id="competition-rewards"></div><div id="competition-standings"></div><div id="competition-records"></div>';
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
    const choices = competitionChoices(subnet?.competitions, feed?.data?.tabs);
    if (meta.netuid === 80) for (const season of state.data['sn80-tracks']?.data || []) {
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
        (subnet?.note ? '<div class="table-note">' + escape(subnet.note) + '</div>' : '') + note('details-' + meta.netuid) +
        (!feed && state.errors['details-' + meta.netuid] ? '<div class="notice">' + escape(state.errors['details-' + meta.netuid]) + '</div>' : '') +
        (meta.netuid === 80 ? note('sn80-submissions-' + selected) + note('sn80-season-' + selected) : '');
      $('summary').innerHTML = visible.length ? table(['Competition', 'Status', ['Submissions'], 'Leader', 'Emission / allocation (TAO-eq)'], visible.map(row => [
        '<button class="competition-link" type="button" data-pick-competition="' + escape(row.id) + '">' + escape(row.name) + '</button>',
        badge(competitionStatus(row)), [count(row.entries)], who(fill(row.champion)), escape(emission(row, meta.netuid)),
      ])) : empty(subnet ? 'No public competitions are listed for this subnet.' : 'Loading competitions…');
      const select = $('select');
      const options = visible.map(row => '<option value="' + escape(row.id) + '">' + escape(row.name) + '</option>').join('');
      if (select.markup !== options) { select.markup = options; select.innerHTML = options; }
      select.disabled = !item;
      if (item) select.value = selected;
      $('scope').value = scope || 'current';
      $('scope').disabled = !choices.some(competitionIsArchived) || !choices.some(row => !competitionIsArchived(row));
      const champion = fill(item?.champion);
      const result = item ? competitionSnapshot(item, meta.netuid, champion)
        : empty(catalogLoading && selected ? 'Loading the selected competition…' : subnet ? 'No public competitions listed.' : 'Loading competitions…');
      const counts = Object.entries(item?.entryCounts || {}).filter(([, n]) => Number.isFinite(n)).map(([name, n]) =>
        number.format(n) + ' ' + name.replace(/[A-Z]/g, char => ' ' + char.toLowerCase()).replaceAll('_', ' '));
      const notes = [item?.kind, ...counts, subnet?.note].filter(Boolean).join(' · ');
      const sourceNotes = notes ? '<details class="competition-disclosure"><summary>Competition notes</summary><div class="table-note">' +
        escape(notes) + '</div></details>' : '';
      const rewards = item ? rewardDetail(item, meta.netuid) : '';
      const standings = item ? competitionStandings({ ...item, champion, leaders: item.leaders?.map(fill) }) : '';
      for (const [id, html] of [['result', result], ['rewards', rewards], ['standings', standings + sourceNotes]]) {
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
      const snapshot = meta.netuid === 80 ? state.data['sn80-submissions-' + selected] : feed;
      if (item && sections.length) renderDetailSections(records, meta.netuid, sections,
        'competition:' + meta.netuid + ':' + selected + ':' + snapshot?.checkedAt + ':' + (state.data['sn80-season-' + selected]?.checkedAt || ''), '<h3 class="split-heading">Results for this competition</h3>' +
        (snapshot?.checkedAt ? '<div class="table-note">Results snapshot ' + escape(date(snapshot.checkedAt)) + '.</div>' : ''), 'competition:' + meta.netuid + ':' + selected);
      else {
        delete records.dataset.detail;
        records.sections = [];
        records.innerHTML = item ? empty(state.errors['sn80-submissions-' + selected] ||
          (meta.netuid === 80 && !snapshot ? 'Loading this season’s submissions…' : 'No detailed public records for this competition in the latest snapshot. Published standings are shown above.')) : '';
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
  $('scope').addEventListener('change', event => {
    const archived = event.target.value === 'archive';
    const first = catalog.find(row => competitionIsArchived(row) === archived);
    if (first) choose(first.id);
  });
  $('select').addEventListener('change', event => choose(event.target.value));
  body.addEventListener('click', event => {
    const id = event.target.closest('[data-pick-competition]')?.dataset.pickCompetition;
    if (id != null) choose(id);
  });
  return update;
}
