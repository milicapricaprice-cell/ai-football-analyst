// Maps Football-Data.org and other source status names to short status codes.
const STATUS_MAP = {
  SCHEDULED: 'NS',
  TIMED: 'NS',
  IN_PLAY: 'LIVE',
  PAUSED: 'HT',
  FINISHED: 'FT',
  POSTPONED: 'PST',
  SUSPENDED: 'SUSP',
  CANCELLED: 'CANC',
  AWARDED: 'AWD',
};

export function mapStatus(raw) {
  const value = String(raw || '').toUpperCase();
  if (!value) return 'NS';
  return STATUS_MAP[value] || value;
}

export function normalizeResult(fixture) {
  if (!fixture) return null;
  const status = mapStatus(fixture.status?.short || fixture.status?.long || '');
  const score = fixture.score || {};
  const goals = fixture.goals || {};
  const ftHome = score.fulltime?.home;
  const ftAway = score.fulltime?.away;
  const useGoals = status === 'FT' && Number.isFinite(goals.home) && Number.isFinite(goals.away);
  const home90 = Number.isFinite(ftHome) ? ftHome : (useGoals ? goals.home : null);
  const away90 = Number.isFinite(ftAway) ? ftAway : (useGoals ? goals.away : null);
  return {
    statusShort: status,
    home90: Number.isFinite(home90) ? home90 : null,
    away90: Number.isFinite(away90) ? away90 : null,
    htHome: Number.isFinite(score.halftime?.home) ? score.halftime.home : null,
    htAway: Number.isFinite(score.halftime?.away) ? score.halftime.away : null,
  };
}

export function settleTip(tip, result) {
  if (!result) return 'pending';
  const status = mapStatus(result.statusShort);
  const finished = ['FT', 'AET', 'PEN'].includes(status);
  const cancelled = ['CANC', 'ABD', 'INT'].includes(status);
  const voided = ['AWD', 'WO'].includes(status);
  if (cancelled || voided) return 'void';
  if (['PST', 'SUSP', 'TBD', 'NS', '1H', 'HT', '2H', 'ET', 'BT', 'P', 'LIVE'].includes(status)) return 'pending';

  if (!finished) return 'pending';

  const home = result.home90;
  const away = result.away90;
  if (!Number.isFinite(home) || !Number.isFinite(away)) return 'void';

  const total = home + away;
  const htHome = result.htHome;
  const htAway = result.htAway;
  const key = tip.key;

  if (key === '1x2') {
    const outcome = home > away ? '1' : home < away ? '2' : 'X';
    return outcome === tip.selectionCode ? 'won' : 'lost';
  }
  if (key === 'gg') {
    const gg = home > 0 && away > 0;
    return (tip.selectionCode === 'GG') === gg ? 'won' : 'lost';
  }
  if (key === '3plus') {
    const over = total >= 3;
    return (tip.selectionCode === '3+') === over ? 'won' : 'lost';
  }
  if (key === '2plus') {
    const over = total >= 2;
    return (tip.selectionCode === '2+') === over ? 'won' : 'lost';
  }
  if (key === 'home_1plus') {
    const ok = home >= 1;
    return (tip.selectionCode === 'DA') === ok ? 'won' : 'lost';
  }
  if (key === 'home_2plus') {
    const ok = home >= 2;
    return (tip.selectionCode === 'DA') === ok ? 'won' : 'lost';
  }
  if (key === 'away_1plus') {
    const ok = away >= 1;
    return (tip.selectionCode === 'DA') === ok ? 'won' : 'lost';
  }
  if (key === 'away_2plus') {
    const ok = away >= 2;
    return (tip.selectionCode === 'DA') === ok ? 'won' : 'lost';
  }
  if (key === 'ht_1x2') {
    if (!Number.isFinite(htHome) || !Number.isFinite(htAway)) return 'void';
    const outcome = htHome > htAway ? '1' : htHome < htAway ? '2' : 'X';
    return outcome === tip.selectionCode ? 'won' : 'lost';
  }
  if (key === 'ht_1plus') {
    if (!Number.isFinite(htHome) || !Number.isFinite(htAway)) return 'void';
    const ok = htHome + htAway >= 1;
    return (tip.selectionCode === 'DA') === ok ? 'won' : 'lost';
  }
  if (key.startsWith('combo_')) {
    let ok = false;
    if (key === 'combo_1x_gg') ok = home >= away && home > 0 && away > 0;
    if (key === 'combo_1x_3plus') ok = home >= away && total >= 3;
    if (key === 'combo_x2_gg') ok = away >= home && home > 0 && away > 0;
    if (key === 'combo_home_gg') ok = home > away && home > 0 && away > 0;
    return (tip.selectionCode === 'DA') === ok ? 'won' : 'lost';
  }
  return 'pending';
}

export function selectionCodeForTip(tip) {
  const selection = String(tip.selection || '');
  const key = tip.key;
  if (key === '1x2' || key === 'ht_1x2') {
    if (selection.includes('(1)')) return '1';
    if (selection.includes('(2)')) return '2';
    if (selection.includes('(X)')) return 'X';
    if (selection.startsWith('1')) return '1';
    if (selection.startsWith('2')) return '2';
    if (selection.startsWith('X')) return 'X';
  }
  if (key === 'gg') return selection.startsWith('GG') ? 'GG' : 'NG';
  if (key === '3plus') return selection.startsWith('3+') ? '3+' : '0-2';
  if (key === '2plus') return selection.startsWith('2+') ? '2+' : '0-1';
  if (key.startsWith('combo_')) return 'DA';
  if (key.startsWith('home_') || key.startsWith('away_') || key === 'ht_1plus') return selection.startsWith('DA') ? 'DA' : 'NE';
  return 'DA';
}

export function summarizeTips(tips) {
  const summary = {
    total: tips.length,
    settled: 0,
    won: 0,
    lost: 0,
    void: 0,
    pending: 0,
    hitRate: null,
    byMarket: {},
  };
  for (const tip of tips) {
    const key = tip.key;
    if (!summary.byMarket[key]) {
      summary.byMarket[key] = {
        label: tip.label,
        total: 0,
        settled: 0,
        won: 0,
        lost: 0,
        void: 0,
        pending: 0,
        hitRate: null,
      };
    }
    const bucket = summary.byMarket[key];
    bucket.total += 1;
    if (tip.status === 'won') { bucket.won += 1; summary.won += 1; }
    else if (tip.status === 'lost') { bucket.lost += 1; summary.lost += 1; }
    else if (tip.status === 'void') { bucket.void += 1; summary.void += 1; }
    else { bucket.pending += 1; summary.pending += 1; }
    if (tip.status === 'won' || tip.status === 'lost') {
      bucket.settled += 1;
      summary.settled += 1;
    }
  }
  for (const bucket of Object.values(summary.byMarket)) {
    const settled = bucket.won + bucket.lost;
    bucket.hitRate = settled > 0 ? bucket.won / settled : null;
  }
  const settled = summary.won + summary.lost;
  summary.hitRate = settled > 0 ? summary.won / settled : null;
  return summary;
}
