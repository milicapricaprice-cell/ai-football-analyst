// Derives the counter (opposite) side of each tip. No invented data:
// the counter is the complement of the same market, so probabilities add to 100%.

export function oppositeStatus(status) {
  if (status === 'won') return 'lost';
  if (status === 'lost') return 'won';
  return status || 'pending';
}

function counterSelection(tip) {
  const key = tip.key;
  const code = tip.selectionCode;
  if (key === '1x2') {
    if (code === '1') return 'X ili 2 (domaćin ne pobedi)';
    if (code === '2') return '1 ili X (gost ne pobedi)';
    return '1 ili 2 (nema nerešenog)';
  }
  if (key === 'ht_1x2') {
    if (code === '1') return 'X ili 2 na poluvremenu';
    if (code === '2') return '1 ili X na poluvremenu';
    return '1 ili 2 na poluvremenu';
  }
  if (key === 'gg') return code === 'GG' ? 'NG (bar jedan tim bez gola)' : 'GG (oba tima daju gol)';
  if (key === '3plus') return code === '3+' ? 'Manje od 3 gola (0-2)' : '3+ gola (3 ili više)';
  if (key === '2plus') return code === '2+' ? 'Manje od 2 gola (0-1)' : '2+ gola (2 ili više)';
  if (key === 'home_1plus') {
    if (code === 'DA') return 'Domaćin ne daje gol (0)';
    return 'Domaćin daje 1+ gol';
  }
  if (key === 'home_2plus') {
    if (code === 'DA') return 'Domaćin daje manje od 2 gola';
    return 'Domaćin daje 2+ gola';
  }
  if (key === 'away_1plus') {
    if (code === 'DA') return 'Gost ne daje gol (0)';
    return 'Gost daje 1+ gol';
  }
  if (key === 'away_2plus') {
    if (code === 'DA') return 'Gost daje manje od 2 gola';
    return 'Gost daje 2+ gola';
  }
  if (key === 'ht_1plus') {
    if (code === 'DA') return 'Bez gola u prvom poluvremenu (0-0)';
    return '1+ gol u prvom poluvremenu';
  }
  if (key.startsWith('combo_')) return code === 'DA' ? 'Kombinacija ne prolazi (NE)' : 'Kombinacija prolazi (DA)';
  if (code === 'DA') return 'NE (nije ispunjeno)';
  return 'DA (ispunjeno)';
}

export function counterForTip(tip) {
  if (!tip) return null;
  const probability = Number.isFinite(tip.probability) ? 1 - tip.probability : null;
  return {
    label: tip.label,
    key: tip.key,
    selection: counterSelection(tip),
    selectionCode: tip.selectionCode === 'DA' ? 'NE' : 'DA',
    probability,
    status: oppositeStatus(tip.status),
    result: tip.result || null,
  };
}
