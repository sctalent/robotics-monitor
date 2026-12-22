// SN116 Carbon: King of the Hill per physics-surrogate challenge board. Not robotics; watched alongside.
// The board files allow no browsers (no CORS), so the build reads them and the page shows the snapshot.
const CARBON = 'https://dashboard.carbonphysics.ai/data';
const CARBON_SITE = 'https://dashboard.carbonphysics.ai/';

async function carbonBoards() {
  const { data: index } = await upstream(CARBON + '/index.json', 'Carbon');
  if (!Array.isArray(index?.boards)) throw new Error('Carbon returned an incomplete board index.');
  return Promise.all(index.boards.map(async entry => {
    const { data: board } = await upstream(CARBON + '/boards/' + encodeURIComponent(entry.slug) + '.json', 'Carbon');
    if (!board?.challenge) throw new Error('Carbon returned an incomplete board for ' + entry.slug + '.');
    return { entry, board };
  }));
}

function carbonName(challenge, slug) {
  return challenge?.id ? challenge.id + (challenge.version ? ' ' + challenge.version : '') : slug;
}

// How a board decides its king: challenge version and rule, exam version, to-beat rule. The margin follows the king, so it is left out.
function carbonRules(board, entry) {
  const launch = board?.launch || {};
  const challenge = board?.challenge || entry.challenge || {};
  return rulesOf({ challenge: challenge.id, version: challenge.version, rule_digest: challenge.rule_digest, rule: challenge.rule,
    device_class: board?.device_class ?? entry.device_class, exam_version: launch.exam_version_label, to_beat_rule: launch.to_beat_rule,
    network: launch.network });
}

async function readCarbon() {
  const boards = await carbonBoards();
  const competitions = boards.map(({ entry, board }) => {
    const launch = board?.launch || {};
    const counts = launch.counts || {};
    const king = board?.incumbent?.hotkey || entry.incumbent || null;
    const standing = board?.standing || [];
    return {
      id: entry.slug, name: carbonName(board?.challenge || entry.challenge, entry.slug), kind: 'King of the Hill',
      status: board?.feed_state?.state || entry.state || null,
      // The exam version label is just 'exam' until a board names a version, so only a named one is shown.
      stage: [...(board?.labels || entry.labels || []), launch.exam_version_label && launch.exam_version_label !== 'exam' ? 'exam ' + launch.exam_version_label : '']
        .filter(Boolean).join(' · ') || null,
      url: CARBON_SITE, schedule: [],
      champion: king ? {
        hotkey: king, score: finite(board?.incumbent?.sections?.total),
        since: launch.crowned_utc || (launch.king_since_epoch == null ? null : 'epoch ' + launch.king_since_epoch),
      } : null,
      leaders: standing.slice(0, 5).map((row, index) => ({
        rank: row.rank ?? index + 1, hotkey: row.hotkey, score: finite(row.best?.total), detail: row.hotkey === king ? 'king' : null,
      })),
      entries: finite(counts.graded),
      entryCounts: { scored: finite(counts.scored), gateFailed: finite(counts.gate_failed) },
      rewards: { note: 'This board publishes scores and crown changes. An individual board’s alpha emission is not published in the board feed.' },
      note: [
        Number.isFinite(launch.to_beat) ? 'To beat ' + launch.to_beat + (Number.isFinite(launch.margin) ? ' (margin ' + launch.margin + ')' : '') + '.' : '',
        counts.graded != null ? counts.graded + ' graded, ' + (counts.scored ?? 0) + ' scored, ' + (counts.gate_failed ?? 0) + ' failed a gate.' : '',
        launch.king_stability ? 'King ' + String(launch.king_stability).toLowerCase() + '.' : '',
      ].filter(Boolean).join(' ') || null,
      rules: carbonRules(board, entry),
    };
  });
  return { competitions, note: 'Carbon is not a robotics subnet: miners build fast stand-ins for engineering physics simulations. Watched alongside the robotics subnets.' };
}

async function readCarbonDetails() {
  const boards = await carbonBoards();
  const rows = [], crowns = [];
  for (const { entry, board } of boards) {
    const launch = board?.launch || {};
    const counts = launch.counts || {};
    const name = carbonName(board?.challenge || entry.challenge, entry.slug);
    rows.push({
      competitionId: entry.slug, id: entry.slug, board: name, hotkey: board?.incumbent?.hotkey || entry.incumbent || null, total: finite(board?.incumbent?.sections?.total),
      to_beat: finite(launch.to_beat), margin: finite(launch.margin), graded: finite(counts.graded), scored: finite(counts.scored),
      gate_failed: finite(counts.gate_failed), stability: launch.king_stability || '', crowned: launch.crowned_utc || null,
      state: board?.feed_state?.state || entry.state || '',
    });
    for (const change of launch.crown_changes || []) {
      crowns.push({ competitionId: entry.slug, id: entry.slug, board: name, hotkey: change.hotkey, total: finite(change.total), from: change.from_hotkey || '', epoch: finite(change.since_epoch) });
    }
  }
  return {
    boards: [
      { type: 'table', title: 'Boards', note: 'One King of the Hill per challenge version, from dashboard.carbonphysics.ai. To beat is the king\'s total plus the margin.',
        columns: [['board', 'Board', 'text'], ['hotkey', 'King', 'hotkey'], ['total', 'King total', 'score'], ['to_beat', 'To beat', 'score'],
          ['margin', 'Margin', 'score'], ['graded', 'Graded', 'number'], ['scored', 'Scored', 'number'], ['gate_failed', 'Gate failed', 'number'],
          ['stability', 'Stability', 'badge'], ['crowned', 'Crowned', 'date'], ['state', 'Board', 'badge']],
        rows },
      { type: 'table', title: 'Crown changes', note: 'Most recent first, per board.', search: true,
        columns: [['board', 'Board', 'text'], ['hotkey', 'New king', 'hotkey'], ['total', 'Total', 'score'], ['from', 'Took it from', 'mono'], ['epoch', 'Epoch', 'number']],
        rows: crowns },
    ],
  };
}
