// Carbon's King of the Hill dashboard uses the existing competition and board snapshots.
import { note, overviewOf, state, unavailable } from '../lib/store.js';
import { badge, date, empty, escape, keyCell, link, number, relative, score, table } from '../lib/ui.js';

const NETUID = 116;
const DETAILS = 'details-' + NETUID;
const formatCount = value => Number.isFinite(value) ? number.format(value) : '—';

function boardName(name) {
  return String(name).replaceAll('-', ' ').replace(/^./, char => char.toUpperCase());
}

function miner(row) {
  return row ? (row.uid != null ? '<strong>UID ' + escape(row.uid) + '</strong> ' : '') +
    (row.hotkey ? keyCell(row.hotkey) : row.uid == null ? '—' : '') : '—';
}

function boardData(competitions, rows) {
  const competitionIds = new Map(competitions.map(item => [item.name, String(item.id)]));
  const boards = new Map(competitions.map(item => [String(item.id), { id: String(item.id), name: item.name, competition: item }]));
  for (const row of rows) {
    const id = String(row.id ?? competitionIds.get(row.board) ?? row.board);
    boards.set(id, { ...boards.get(id), id, name: row.board, row });
  }
  return [...boards.values()];
}

function standings(competition) {
  const leaders = competition?.leaders || [];
  return leaders.length ? table(['Rank', 'Miner', ['Score']], leaders.map(row => [
    escape(row.rank), miner(row), [score(row.score)],
  ])) : empty('No standings published for this board.');
}

function crownHistory(crowns) {
  const rows = crowns.slice().sort((a, b) => (b.epoch ?? -1) - (a.epoch ?? -1));
  return rows.length ? table(['Epoch', 'New king', 'Previous king', ['Score']], rows.map(row => [
    formatCount(row.epoch), miner(row), row.from ? keyCell(row.from) : '—', [score(row.total)],
  ])) : empty('No crown changes published for this board.');
}

function boardDetail(board, crowns) {
  const { row, competition } = board;
  const king = row?.hotkey ? row : competition?.champion;
  const since = competition?.champion?.since;
  const crowned = row?.crowned || (/^\d{4}-\d{2}-\d{2}T/.test(since || '') ? since : null);
  const stage = competition?.stage;
  const metrics = [
    ['King score', score(row?.total ?? competition?.champion?.score)],
    ['Score to beat', score(row?.to_beat)],
    ['Required margin', score(row?.margin)],
    ['Submissions graded', formatCount(row?.graded ?? competition?.entries)],
  ];
  return '<div class="carbon-board-heading"><h3>' + escape(boardName(board.name)) + '</h3>' +
    '<div class="badge-list">' + (stage ? badge(stage) : '') + (row?.state ? badge(row.state) : '') + '</div></div>' +
    '<dl class="carbon-metrics">' + metrics.map(([label, value]) => '<div><dt>' + label + '</dt><dd>' + value + '</dd></div>').join('') + '</dl>' +
    '<div class="carbon-king"><span>Current king</span><div>' + (king ? miner(king) : 'Awaiting a king') + '</div>' +
    (crowned ? '<time datetime="' + escape(crowned) + '">Crowned ' + escape(date(crowned)) + '</time>' : '') + '</div>' +
    '<div class="carbon-board-tables"><section><h4>Leaderboard</h4>' + standings(competition) + '</section>' +
    '<section><h4>Crown changes</h4>' + crownHistory(crowns) + '</section></div>';
}

export function mountCarbonDashboard(body, onBoardChange) {
  body.innerHTML = '<div class="panel-heading"><div><h2>Challenge boards</h2><p id="carbon-board-summary">King of the Hill</p></div>' +
    link('https://dashboard.carbonphysics.ai/', 'Carbon source ↗', 'button') + '</div>' +
    '<div id="carbon-board-notice"></div><div class="carbon-board-picker"><label for="carbon-board-select">Challenge board</label>' +
    '<select id="carbon-board-select" disabled></select></div><div id="carbon-board-detail"></div>' +
    '<details class="carbon-chain-details"><summary>Top operators and source health</summary><div id="carbon-chain-details"></div></details>';
  const select = body.querySelector('#carbon-board-select');
  const summary = body.querySelector('#carbon-board-summary');
  const content = body.querySelector('#carbon-board-detail');
  const notice = body.querySelector('#carbon-board-notice');
  const chainDetails = body.querySelector('#carbon-chain-details');
  let selected = '';
  let publishedSelection;
  let lastInputs;
  const update = () => {
    const subnet = overviewOf(NETUID);
    const feed = state.data[DETAILS];
    const problem = state.errors[DETAILS];
    const inputs = [subnet, feed, problem, state.errors.overview, selected];
    if (lastInputs?.every((value, index) => value === inputs[index])) return;
    lastInputs = inputs;
    const sections = feed?.data?.tabs?.boards || [];
    const rows = sections.find(item => item.title === 'Boards')?.rows || [];
    const crowns = sections.find(item => item.title === 'Crown changes')?.rows || [];
    const boards = boardData(subnet?.competitions || [], rows);
    const board = boards.find(item => item.id === selected) || boards[0];
    if (board) selected = board.id;
    select.innerHTML = boards.map(item => '<option value="' + escape(item.id) + '">' + escape(boardName(item.name)) + '</option>').join('');
    select.disabled = !board;
    if (board) select.value = board.id;
    summary.textContent = ['King of the Hill', boards.length ? boards.length + (boards.length === 1 ? ' board' : ' boards') : '',
      feed?.checkedAt ? 'Updated ' + relative(feed.checkedAt) : ''].filter(Boolean).join(' · ');
    notice.innerHTML = note(DETAILS) || (board && problem ? '<div class="notice">' + escape(problem) + '</div>' : '') ||
      (subnet?.staleCompetitions ? '<div class="notice">Competition data is delayed. Showing the last available boards.</div>' : '');
    content.innerHTML = board ? boardDetail(board, crowns.filter(row => row.id != null ? String(row.id) === board.id : row.board === board.name)) :
      (feed || subnet ? empty(problem || 'No Carbon boards are published.') : unavailable(DETAILS, 'Loading Carbon boards…'));
    if (publishedSelection !== board?.id) {
      publishedSelection = board?.id;
      onBoardChange(publishedSelection);
    }
  };
  select.addEventListener('change', () => { selected = select.value; update(); });
  return getChainDetails => {
    update();
    const details = getChainDetails();
    if (chainDetails.carbonMarkup !== details) {
      chainDetails.carbonMarkup = details;
      chainDetails.innerHTML = details;
    }
  };
}
