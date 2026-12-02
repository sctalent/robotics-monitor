// SN58 Attune: Vector skills. Each skill has an Expert leaf (King of the Hill on policy images, paid by rank)
// and a Contribution leaf (people solving scenes for the data pool), both run in rounds.
const VECTOR = 'https://vector.robotensor.ai';

function attuneLeaf(skill, leaf, detail) {
  const round = detail?.round || leaf.round;
  const steps = schedule([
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
      ...base, kind: 'Contribution', champion: null, leaders: [], entries: finite(kpis.contributors_round),
      note: [skill.summary, Number.isFinite(kpis.solved_round) ? kpis.solved_round + ' scenes solved this round' : '',
        Number.isFinite(kpis.waiting) ? kpis.waiting + ' waiting' : ''].filter(Boolean).join(' · ') || null,
    };
  }
  const king = detail?.king;
  const counts = detail?.counts || {};
  const current = (detail?.rounds || []).find(item => item.current);
  return {
    ...base, kind: 'King of the Hill',
    champion: king ? { uid: king.uid ?? null, hotkey: king.hotkey || null, score: finite(king.score), since: king.since_round != null ? 'round ' + king.since_round : null } : null,
    leaders: (detail?.ranks || []).slice(0, 5).map(row => ({
      rank: row.rank, uid: row.uid ?? null, hotkey: row.hotkey || null, score: finite(row.score),
      detail: Number.isFinite(row.share) ? Math.round(row.share * 100) + '% of rewards' : null,
    })),
    entries: finite(current?.submissions),
    note: [skill.summary,
      detail?.bar == null ? 'No bar yet' : 'Bar ' + (typeof detail.bar === 'number' ? detail.bar.toFixed(3) : JSON.stringify(detail.bar)),
      Number.isFinite(detail?.queue) ? detail.queue + ' in the evaluation queue' : '',
      Number.isFinite(counts.ranked) ? counts.ranked + ' ranked, ' + (counts.not_ranked ?? 0) + ' not ranked' : '',
      detail?.fee?.tao != null ? 'Entry fee ' + detail.fee.tao + ' TAO' : ''].filter(Boolean).join(' · ') || null,
  };
}

async function readAttune() {
  const { data: skills } = await upstream(VECTOR + '/v1/skills', 'Attune');
  const active = (Array.isArray(skills) ? skills : []).filter(skill => skill.active !== false);
  const competitions = await Promise.all(active.flatMap(skill => (skill.leaves || []).map(async leaf => {
    const detail = await upstream(VECTOR + '/v1/skills/' + encodeURIComponent(skill.id) + '/' + encodeURIComponent(leaf.kind), 'Attune')
      .then(result => result.data, () => null);
    return attuneLeaf(skill, leaf, detail);
  })));
  return { competitions, note: 'Vector is Attune’s policy competition; the subnet also pays other programs.' };
}
