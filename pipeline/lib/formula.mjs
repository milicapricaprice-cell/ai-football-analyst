export const FORMULA_VERSION = '1.0';

export function poissonPmf(k, lambda) {
  if (lambda <= 0) return k === 0 ? 1 : 0;
  if (k < 0) return 0;
  let result = Math.exp(-lambda);
  for (let i = 1; i <= k; i += 1) result *= lambda / i;
  return result;
}

export function poissonCdf(k, lambda) {
  let sum = 0;
  for (let i = 0; i <= k; i += 1) sum += poissonPmf(i, lambda);
  return Math.min(1, Math.max(0, sum));
}

export function poissonAtLeast(k, lambda) {
  return Math.max(0, 1 - poissonCdf(k - 1, lambda));
}

export function computeLambdas(homeStats, awayStats) {
  const homeGoalsFor = safeAvg(homeStats.map((m) => m.goalsFor));
  const homeGoalsAgainst = safeAvg(homeStats.map((m) => m.goalsAgainst));
  const awayGoalsFor = safeAvg(awayStats.map((m) => m.goalsFor));
  const awayGoalsAgainst = safeAvg(awayStats.map((m) => m.goalsAgainst));
  const lambdaHome = (homeGoalsFor + awayGoalsAgainst) / 2;
  const lambdaAway = (awayGoalsFor + homeGoalsAgainst) / 2;
  return {
    lambdaHome: clamp(lambdaHome, 0.05, 4.5),
    lambdaAway: clamp(lambdaAway, 0.05, 4.5),
    homeGoalsFor,
    homeGoalsAgainst,
    awayGoalsFor,
    awayGoalsAgainst,
  };
}

function safeAvg(values) {
  const nums = values.filter((v) => Number.isFinite(v));
  if (nums.length === 0) return 0;
  return nums.reduce((a, b) => a + b, 0) / nums.length;
}

function clamp(value, min, max) {
  if (!Number.isFinite(value)) return min;
  return Math.min(max, Math.max(min, value));
}

export function analyzeMatch({ lambdaHome, lambdaAway }) {
  const lambdaTotal = lambdaHome + lambdaAway;
  const matrix = [];
  const maxGoals = 10;
  for (let h = 0; h <= maxGoals; h += 1) {
    matrix[h] = [];
    for (let a = 0; a <= maxGoals; a += 1) {
      matrix[h][a] = poissonPmf(h, lambdaHome) * poissonPmf(a, lambdaAway);
    }
  }

  let pHome = 0;
  let pDraw = 0;
  let pAway = 0;
  for (let h = 0; h <= maxGoals; h += 1) {
    for (let a = 0; a <= maxGoals; a += 1) {
      const p = matrix[h][a];
      if (h > a) pHome += p;
      else if (h === a) pDraw += p;
      else pAway += p;
    }
  }

  const pGG = (1 - Math.exp(-lambdaHome)) * (1 - Math.exp(-lambdaAway));
  const pOver3 = 1 - poissonCdf(2, lambdaTotal);
  const pUnder3 = 1 - pOver3;
  const pOver2 = poissonAtLeast(2, lambdaTotal);
  const pUnder2 = 1 - pOver2;
  const pHome1Plus = poissonAtLeast(1, lambdaHome);
  const pHome2Plus = poissonAtLeast(2, lambdaHome);
  const pAway1Plus = poissonAtLeast(1, lambdaAway);
  const pAway2Plus = poissonAtLeast(2, lambdaAway);

  const htLambdaHome = lambdaHome / 2;
  const htLambdaAway = lambdaAway / 2;
  const htLambdaTotal = htLambdaHome + htLambdaAway;
  const ht = analyzeOutcomeProbabilities(htLambdaHome, htLambdaAway, htLambdaTotal);
  const pHtOver1 = poissonAtLeast(1, htLambdaTotal);

  const topScores = [];
  for (let h = 0; h <= maxGoals; h += 1) {
    for (let a = 0; a <= maxGoals; a += 1) {
      topScores.push({ home: h, away: a, prob: matrix[h][a] });
    }
  }
  topScores.sort((a, b) => b.prob - a.prob);
  const bestScore = topScores[0];

  const favorite = favoriteLabel(pHome, pDraw, pAway);
  const flow = flowLabel(lambdaTotal, favorite, pGG);

  return {
    lambdaHome,
    lambdaAway,
    lambdaTotal,
    probabilities: {
      homeWin: pHome,
      draw: pDraw,
      awayWin: pAway,
      gg: pGG,
      noGoal: 1 - pGG,
      over3: pOver3,
      under3: pUnder3,
      over2: pOver2,
      under2: pUnder2,
      home1Plus: pHome1Plus,
      home2Plus: pHome2Plus,
      homeUnder2: 1 - pHome2Plus,
      away1Plus: pAway1Plus,
      away2Plus: pAway2Plus,
      awayUnder2: 1 - pAway2Plus,
      htHome: ht.homeWin,
      htDraw: ht.draw,
      htAway: ht.awayWin,
      htOver1: pHtOver1,
      htUnder1: 1 - pHtOver1,
    },
    prediction: {
      score: { home: bestScore.home, away: bestScore.away, prob: bestScore.prob },
      topScores: topScores.slice(0, 3).map((s) => ({ home: s.home, away: s.away, prob: s.prob })),
      expectedGoals: { home: lambdaHome, away: lambdaAway, total: lambdaTotal },
      flow: { headline: flow.headline, detail: flow.detail, favoriteLabel: favorite.label },
    },
  };
}

function analyzeOutcomeProbabilities(lambdaHome, lambdaAway, lambdaTotal) {
  const maxGoals = 10;
  let homeWin = 0;
  let draw = 0;
  let awayWin = 0;
  for (let h = 0; h <= maxGoals; h += 1) {
    for (let a = 0; a <= maxGoals; a += 1) {
      const p = poissonPmf(h, lambdaHome) * poissonPmf(a, lambdaAway);
      if (h > a) homeWin += p;
      else if (h === a) draw += p;
      else awayWin += p;
    }
  }
  return { homeWin, draw, awayWin, total: lambdaTotal };
}

function favoriteLabel(pHome, pDraw, pAway) {
  const max = Math.max(pHome, pDraw, pAway);
  if (max === pHome && pHome - Math.max(pDraw, pAway) >= 0.12) {
    return { code: '1', label: 'Domaćin favorit', strength: 'jak' };
  }
  if (max === pAway && pAway - Math.max(pHome, pDraw) >= 0.12) {
    return { code: '2', label: 'Gost favorit', strength: 'jak' };
  }
  if (max === pHome) return { code: '1', label: 'Domaćin blagi favorit', strength: 'blag' };
  if (max === pAway) return { code: '2', label: 'Gost blagi favorit', strength: 'blag' };
  return { code: 'X', label: 'Nema jasnog favorita', strength: 'izjednačeno' };
}

function flowLabel(lambdaTotal, favorite, pGG) {
  const openness = lambdaTotal >= 3.0 ? 'Otvorena utakmica' : lambdaTotal >= 2.2 ? 'Umereno otvorena' : 'Zatvorenija utakmica';
  const scoring = pGG >= 0.55 ? 'obe ekipe mogu da daju gol' : 'manja verovatnoća da obe ekipe daju gol';
  return {
    headline: favorite.label,
    detail: `${openness}; ${scoring}.`,
  };
}

export function confidenceForProbability(prob, samplesOk) {
  if (prob >= 0.7) return samplesOk ? 'high' : 'medium';
  if (prob >= 0.55) return samplesOk ? 'medium' : 'low';
  return 'low';
}

function selectionCodeForKey(key, selection) {
  const s = String(selection || '');
  if (key === '1x2' || key === 'ht_1x2') {
    if (s.includes('(1)')) return '1';
    if (s.includes('(2)')) return '2';
    if (s.includes('(X)')) return 'X';
    if (s.startsWith('1')) return '1';
    if (s.startsWith('2')) return '2';
    if (s.startsWith('X')) return 'X';
  }
  if (key === 'gg') return s.startsWith('GG') ? 'GG' : 'NG';
  if (key === '3plus') return s.startsWith('3+') ? '3+' : '0-2';
  if (key === '2plus') return s.startsWith('2+') ? '2+' : '0-1';
  if (key.startsWith('combo_')) return 'DA';
  if (key.startsWith('home_') || key.startsWith('away_') || key === 'ht_1plus') {
    return s.startsWith('DA') ? 'DA' : 'NE';
  }
  return 'DA';
}

export function buildTips(analysis, fixture) {
  const p = analysis.probabilities;
  const homeName = fixture.teams?.home?.name || 'Domaćin';
  const awayName = fixture.teams?.away?.name || 'Gost';
  const samplesOk = (analysis.formula?.homeSample || 0) >= 4 && (analysis.formula?.awaySample || 0) >= 4;
  const tips = [];

  const addTip = (group, key, label, selection, probability, reason) => {
    tips.push({
      key,
      group,
      label,
      selection,
      selectionCode: selectionCodeForKey(key, selection),
      probability: clampProb(probability),
      confidence: confidenceForProbability(probability, samplesOk),
      reason,
    });
  };

  // Core 1X2
  const core1x2 = [
    { code: '1', prob: p.homeWin, text: `${homeName} pobedi (1)` },
    { code: 'X', prob: p.draw, text: 'Nerešeno (X)' },
    { code: '2', prob: p.awayWin, text: `${awayName} pobedi (2)` },
  ].sort((a, b) => b.prob - a.prob)[0];
  addTip('Glavni ishod i golovi', '1x2', 'Glavni ishod (1X2)', core1x2.text, core1x2.prob,
    `Najveća procenjena verovatnoća ishoda prema Poasonovoj raspodeli.`);

  // GG
  addTip('Glavni ishod i golovi', 'gg', 'Oba tima daju gol (GG)', p.gg >= 0.5 ? 'GG' : 'NG (ne daju oba)',
    p.gg >= 0.5 ? p.gg : 1 - p.gg,
    p.gg >= 0.5 ? 'Verovatnoća da oba tima daju gol je iznad 50%.' : 'Verovatnoća da oba tima daju gol je ispod 50%.');

  // 3+
  addTip('Glavni ishod i golovi', '3plus', '3+ gola u utakmici', p.over3 >= 0.5 ? '3+ (3 ili više)' : 'Manje od 3 gola (0-2)',
    p.over3 >= 0.5 ? p.over3 : p.under3,
    p.over3 >= 0.5 ? 'Formula za 3+ daje verovatnoću iznad 50%.' : 'Formula za 3+ daje verovatnoću ispod 50%.');

  // 2+
  addTip('Glavni ishod i golovi', '2plus', '2+ gola u utakmici', p.over2 >= 0.55 ? '2+ (2 ili više)' : 'Manje od 2 gola (0-1)',
    p.over2 >= 0.55 ? p.over2 : 1 - p.over2,
    p.over2 >= 0.55 ? 'Procena ukupnog broja golova prelazi 2.' : 'Procena ukupnog broja golova je ispod 2.');

  // Team goals
  addTip('Golovi timova', 'home_1plus', `${homeName} daje 1+ gol`, p.home1Plus >= 0.6 ? 'DA' : 'NE', p.home1Plus >= 0.6 ? p.home1Plus : 1 - p.home1Plus,
    `λ domaćina = ${analysis.lambdaHome.toFixed(2)}.`);
  addTip('Golovi timova', 'home_2plus', `${homeName} daje 2+ gola`, p.home2Plus >= 0.5 ? 'DA' : 'NE', p.home2Plus >= 0.5 ? p.home2Plus : 1 - p.home2Plus,
    `Verovatnoća da domaćin postigne bar 2 gola.`);
  addTip('Golovi timova', 'away_1plus', `${awayName} daje 1+ gol`, p.away1Plus >= 0.6 ? 'DA' : 'NE', p.away1Plus >= 0.6 ? p.away1Plus : 1 - p.away1Plus,
    `λ gosta = ${analysis.lambdaAway.toFixed(2)}.`);
  addTip('Golovi timova', 'away_2plus', `${awayName} daje 2+ gola`, p.away2Plus >= 0.5 ? 'DA' : 'NE', p.away2Plus >= 0.5 ? p.away2Plus : 1 - p.away2Plus,
    `Verovatnoća da gost postigne bar 2 gola.`);

  // First half
  const ht1x2 = [
    { code: '1', prob: p.htHome, text: `${homeName} vodi na poluvremenu (1)` },
    { code: 'X', prob: p.htDraw, text: 'Nerešeno na poluvremenu (X)' },
    { code: '2', prob: p.htAway, text: `${awayName} vodi na poluvremenu (2)` },
  ].sort((a, b) => b.prob - a.prob)[0];
  addTip('Prvo poluvreme', 'ht_1x2', 'Ishod prvog poluvremena (1X2)', ht1x2.text, ht1x2.prob,
    'Procena na osnovu λ/2 za oba tima.');
  addTip('Prvo poluvreme', 'ht_1plus', '1+ gol u prvom poluvremenu', p.htOver1 >= 0.55 ? 'DA' : 'NE', p.htOver1 >= 0.55 ? p.htOver1 : p.htUnder1,
    'Procena da u prvom poluvremenu padne bar jedan gol.');

  // Combinations
  const combos = [
    {
      key: 'combo_1x_gg',
      label: 'Kombinacija: 1X + GG',
      selection: `${homeName} ne gubi + oba tima daju gol`,
      prob: p.homeWin * p.gg + p.draw * p.gg,
      reason: 'Domaćin ne gubi i oba tima daju gol.',
    },
    {
      key: 'combo_1x_3plus',
      label: 'Kombinacija: 1X + 3+',
      selection: `${homeName} ne gubi + 3+ gola`,
      prob: p.homeWin * p.over3 + p.draw * p.over3,
      reason: 'Domaćin ne gubi uz najmanje 3 gola.',
    },
    {
      key: 'combo_x2_gg',
      label: 'Kombinacija: X2 + GG',
      selection: `${awayName} ne gubi + oba tima daju gol`,
      prob: p.awayWin * p.gg + p.draw * p.gg,
      reason: 'Gost ne gubi i oba tima daju gol.',
    },
    {
      key: 'combo_home_gg',
      label: 'Kombinacija: 1 + GG',
      selection: `${homeName} pobedi + oba tima daju gol`,
      prob: p.homeWin * p.gg,
      reason: 'Domaćin pobedi uz gol oba tima.',
    },
  ];
  combos
    .sort((a, b) => b.prob - a.prob)
    .slice(0, 3)
    .forEach((combo) => {
      addTip('Kombinacije', combo.key, combo.label, combo.selection, combo.prob, combo.reason);
    });

  return tips;
}

function clampProb(value) {
  if (!Number.isFinite(value)) return 0;
  return Math.min(0.99, Math.max(0.01, value));
}
