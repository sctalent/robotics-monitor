// SN58 Attune: Vector skills. Each skill has an Expert leaf (King of the Hill on policy images, paid by rank)
// and a Contribution leaf (people solving scenes for the data pool), both run in rounds.
const VECTOR = 'https://vector.robotensor.ai';

function attuneLeaf(skill, leaf, detail) {
  const round = detail?.round || leaf.round;
  const steps = schedule([
    ['Round ' + (round?.n ?? '') + ' starts', round?.starts_at ?? detail?.rounds?.find(item => item.current)?.starts_at],
    ['Round ' + (round?.n ?? '') + ' ends', round?.ends_at],
    ...(leaf.next ? [['Round ' + leaf.next.n + ' starts', leaf.next.starts_at]] : []),
  ]);
  const base = {
    id: leaf.id, name: skill.name + ' · ' + leaf.name, status: leaf.status,
    stage: round?.n != null ? 'round ' + round.n : leaf.status, url: VECTOR + '/skills/' + encodeURIComponent(skill.id), schedule: steps,
  };
  if (leaf.kind !== 'expert') {
    const kpis = detail?.kpis || {};
    return {
      ...base, kind: 'Contribution', champion: null, leaders: [], entries: null,
      entryCounts: { contributors: finite(kpis.contributors_round), scenesSolved: finite(kpis.solved_round) },
      rules: rulesOf({ round_mode: leaf.round_mode, interval_s: leaf.interval_s, final_round: leaf.final_round, points_per_scene: leaf.points_per_scene }),
      note: [skill.summary, Number.isFinite(kpis.solved_round) ? kpis.solved_round + ' scenes solved this round' : '',
        Number.isFinite(kpis.waiting) ? kpis.waiting + ' waiting' : ''].filter(Boolean).join(' · ') || null,
    };
  }
  const king = detail?.king;
  const counts = detail?.counts || {};
  const current = (detail?.rounds || []).find(item => item.current);
  return {
    ...base, kind: 'King of the Hill',
    // The evaluation settings come with the leaf's detail; without it there is nothing to compare.
    rules: detail ? rulesOf({
      scenes: detail.scenes, phase2_scenes: detail.phase2_scenes, wall_s: detail.wall_s, margin: detail.margin, phase2_eval: detail.phase2_eval,
      rank_shares: detail.rank_shares, fee_tao: detail.fee?.tao, registries: detail.registries,
      round_mode: leaf.round_mode, interval_s: leaf.interval_s, final_round: leaf.final_round,
    }) : null,
    champion: king ? { uid: king.uid ?? null, hotkey: king.hotkey || null, score: finite(king.score), since: king.since_round != null ? 'round ' + king.since_round : null } : null,
    leaders: (detail?.ranks || []).slice(0, 5).map(row => ({
      rank: row.rank, uid: row.uid ?? null, hotkey: row.hotkey || null, score: finite(row.score),
      detail: Number.isFinite(row.share) ? Math.round(row.share * 100) + '% of rewards' : null,
    })),
    entries: finite(current?.submissions),
    rewards: { note: 'Rank shares divide this Expert competition’s rewards. Its separate alpha emission is not published.' },
    note: [skill.summary,
      detail?.bar == null ? 'No bar yet' : 'Bar ' + (typeof detail.bar === 'number' ? detail.bar.toFixed(3) : JSON.stringify(detail.bar)),
      Number.isFinite(detail?.queue) ? detail.queue + ' in the evaluation queue' : '',
      Number.isFinite(counts.ranked) ? counts.ranked + ' ranked, ' + (counts.not_ranked ?? 0) + ' not ranked' : '',
      detail?.fee?.tao != null ? 'Entry fee ' + detail.fee.tao + ' TAO' : ''].filter(Boolean).join(' · ') || null,
  };
}

async function readAttuneSkills() {
  const { data: skills } = await upstream(VECTOR + '/v1/skills', 'Attune');
  if (!Array.isArray(skills)) throw new Error('Attune returned an invalid skills list.');
  return skills;
}

async function readAttuneLeaf(base, kind) {
  const { data: detail } = await upstream(base, 'Attune');
  if (!detail || typeof detail !== 'object' || Array.isArray(detail) || (kind === 'expert' && !Object.hasOwn(detail, 'king'))) {
    throw new Error('Attune returned incomplete details for ' + new URL(base).pathname + '.');
  }
  return detail;
}

async function readAttune() {
  const skills = await readAttuneSkills();
  // Active skills, and inactive ones whose rounds are announced but not started, so a new skill alerts early.
  const active = skills.filter(skill => skill.active !== false ||
    (skill.leaves || []).some(leaf => /^(upcoming|scheduled|pending|planned|announced)/i.test(leaf.status || '')));
  const competitions = await Promise.all(active.flatMap(skill => (skill.leaves || []).map(async leaf => {
    const base = VECTOR + '/v1/skills/' + encodeURIComponent(skill.id) + '/' + encodeURIComponent(leaf.kind);
    const detail = await readAttuneLeaf(base, leaf.kind);
    return attuneLeaf(skill, leaf, detail);
  })));
  return { competitions, note: 'Vector is Attune’s policy competition; the subnet also pays other programs.' };
}

async function readAttuneDetails() {
  const active = (await readAttuneSkills()).filter(skill => skill.active !== false);
  const submissions = [], decisions = [], rounds = [], facts = [], contribution = [];
  for (const skill of active) {
    for (const leaf of skill.leaves || []) {
      const base = VECTOR + '/v1/skills/' + encodeURIComponent(skill.id) + '/' + encodeURIComponent(leaf.kind);
      const detail = await readAttuneLeaf(base, leaf.kind);
      const label = skill.name + ' · ' + leaf.name;
      if (leaf.kind !== 'expert') {
        const kpis = detail?.kpis || {};
        facts.push([label, (kpis.solved_round ?? '—') + ' solved', (kpis.contributors_round ?? '—') + ' contributors · ' + (kpis.waiting ?? '—') + ' waiting · median ' + (kpis.median_time_s ?? '—') + ' s']);
        for (const round of detail?.rounds || []) contribution.push({ competitionId: String(leaf.id), leaf: label, round: round.n, starts: round.starts_at, ends: round.ends_at, solved: round.solved, contributors: round.contributors });
        continue;
      }
      // Submissions come in pages of up to 100.
      for (let page = 1, pages = 1; page <= pages; page++) {
        const result = await upstream(base + '/submissions?per=100&page=' + page, 'Attune').then(response => response.data);
        if (!Array.isArray(result?.submissions)) throw new Error('Attune returned an incomplete submission list.');
        pages = result.pages || 1;
        if (!Number.isInteger(pages) || pages > 100 || pages < 1) throw new Error('Attune submission pagination is unavailable or too large.');
        for (const row of result.submissions || []) {
          submissions.push({
            competitionId: String(leaf.id), leaf: label, id: row.id, round: row.round, hotkey: row.hotkey, uid: row.uid ?? null, status: row.status, reason: row.reason || '',
            phase1: finite(row.phase1?.score), phase2: row.phase2 ? (row.phase2.passed ? 'passed' : row.phase2.done + '/' + row.phase2.total) : '',
            final: finite(row.final_score), rankAt: row.rank_at ?? null, committed: row.committed_at, image: row.image,
          });
        }
      }
      for (const decision of detail?.decisions || []) {
        for (const rank of decision.ranks || []) {
          decisions.push({ competitionId: String(leaf.id), leaf: label, round: decision.round, decided: decision.decided_at, rank: rank.rank, hotkey: rank.hotkey, score: finite(rank.score), share: finite(rank.share) });
        }
      }
      for (const round of detail?.rounds || []) rounds.push({ competitionId: String(leaf.id), leaf: label, round: round.n, starts: round.starts_at, ends: round.ends_at, submissions: round.submissions, current: round.current ? 'Current' : '' });
      const counts = detail?.counts || {};
      facts.push([label + ' · bar', detail?.bar == null ? 'None yet' : String(detail.bar), 'margin ' + (detail?.margin ?? '—') + ' · ' + (detail?.scenes ?? '—') + ' scenes per evaluation']);
      facts.push([label + ' · queue', (detail?.queue ?? '—') + ' queued', (detail?.evaluating ?? 0) + ' evaluating · ' + (counts.ranked ?? 0) + ' ranked · ' + (counts.disqualified ?? 0) + ' disqualified · ' + (counts.invalid ?? 0) + ' invalid']);
      if (detail?.fee) facts.push([label + ' · fee', detail.fee.tao + ' τ', 'paid to ' + String(detail.fee.vault || '').slice(0, 8) + '…']);
    }
  }
  const weights = await upstream(VECTOR + '/v1/weights', 'Attune').then(result => result.data, () => null);
  return {
    submissions: [{ type: 'table', title: 'Submissions', note: 'Every Expert submission: phase 1 is the scored run, phase 2 the repeat check; final is the score that ranks.', search: true,
      columns: [['committed', 'Submission time', 'timestamp'], ['leaf', 'Competition', 'text'], ['round', 'Round', 'number'], ['status', 'Status', 'badge'], ['phase1', 'Phase 1', 'score'], ['phase2', 'Phase 2', 'text'],
        ['final', 'Final', 'score'], ['rankAt', 'Ranked in round', 'number'], ['reason', 'Reason', 'text'], ['image', 'Image', 'mono']],
      rows: submissions }],
    rounds: [
      { type: 'facts', title: 'Current state', items: facts },
      { type: 'table', title: 'Decided rounds', note: 'The ranks each decided round paid, with each rank’s share of the competition’s emission.', search: true,
        columns: [['leaf', 'Competition', 'text'], ['round', 'Round', 'number'], ['decided', 'Decided', 'date'], ['rank', 'Rank', 'number'], ['score', 'Score', 'score'], ['share', 'Share', 'pct']],
        rows: decisions },
      { type: 'table', title: 'Rounds', columns: [['leaf', 'Competition', 'text'], ['round', 'Round', 'number'], ['starts', 'Starts', 'date'], ['ends', 'Ends', 'date'],
        ['submissions', 'Submissions', 'number'], ['current', '', 'badge']], rows: rounds },
      ...(contribution.length ? [{ type: 'table', title: 'Contribution rounds', note: 'Scenes solved by people for the data pool.',
        columns: [['leaf', 'Competition', 'text'], ['round', 'Round', 'number'], ['starts', 'Starts', 'date'], ['ends', 'Ends', 'date'], ['solved', 'Solved', 'number'], ['contributors', 'Contributors', 'number']],
        rows: contribution }] : []),
    ],
    weights: weights ? [
      { type: 'facts', title: 'Published weights', note: 'The weights Attune’s validator publishes, signed, for the current round.',
        items: [['Round', String(weights.round ?? '—'), ''], ['Published', weights.at, '', 'timestamp'],
          ['King UID', String(weights.king_uid ?? '—'), ''], ['Emission share', weights.emission_share != null ? Math.round(weights.emission_share * 100) + '%' : '—', weights.basis || ''],
          ['Mode', String(weights.mode || '—'), weights.format || '']] },
      { type: 'table', title: 'Weights by UID', columns: [['share', 'Weight', 'pct']],
        rows: Object.entries(weights.weights || {}).map(([uid, share]) => ({ uid: Number(uid), hotkey: weights.hotkeys?.[uid] || null, share }))
          .sort((a, b) => b.share - a.share) },
    ] : [{ type: 'facts', title: 'Published weights', items: [['Weights', 'Unavailable', 'The weights endpoint did not answer.']] }],
  };
}
