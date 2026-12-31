export const BELGRADE_TZ = 'Europe/Belgrade';

export function todayKeyInBelgrade() {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: BELGRADE_TZ,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date());
  const map = Object.fromEntries(parts.map((p) => [p.type, p.value]));
  return `${map.year}-${map.month}-${map.day}`;
}

export function addDaysKey(key, delta) {
  const d = new Date(`${key}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + delta);
  return d.toISOString().slice(0, 10);
}

export function dateLabelSr(key, style = 'short') {
  const d = new Date(`${key}T12:00:00Z`);
  if (style === 'relative') {
    const today = todayKeyInBelgrade();
    if (key === today) return 'Danas';
    if (key === addDaysKey(today, 1)) return 'Sutra';
    if (key === addDaysKey(today, -1)) return 'Juče';
  }
  return d.toLocaleDateString('sr-Latn-RS', { timeZone: BELGRADE_TZ, weekday: 'short', day: '2-digit', month: 'short' });
}

export function weekdayLongSr(key) {
  const d = new Date(`${key}T12:00:00Z`);
  return d.toLocaleDateString('sr-Latn-RS', { timeZone: BELGRADE_TZ, weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
}

export function dayKeyInBelgrade(iso) {
  if (!iso) return null;
  try {
    return new Intl.DateTimeFormat('en-CA', { timeZone: BELGRADE_TZ, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(iso));
  } catch {
    return null;
  }
}

export function timeSr(iso) {
  if (!iso) return '—';
  return new Date(iso).toLocaleTimeString('sr-Latn-RS', { timeZone: BELGRADE_TZ, hour: '2-digit', minute: '2-digit' });
}

export function dateTimeSr(iso) {
  if (!iso) return '—';
  return new Date(iso).toLocaleString('sr-Latn-RS', { timeZone: BELGRADE_TZ, day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' });
}

export function formatPct(value, digits = 0) {
  if (value === null || value === undefined || Number.isNaN(value)) return '—';
  return `${(value * 100).toFixed(digits)}%`;
}

export function formatNumber(value, digits = 2) {
  if (value === null || value === undefined || Number.isNaN(value)) return '—';
  return Number(value).toFixed(digits);
}

export function confidenceLabel(level) {
  if (level === 'high') return 'Visoka';
  if (level === 'medium') return 'Srednja';
  if (level === 'low') return 'Niska';
  return '—';
}

export function confidenceClass(level) {
  if (level === 'high') return 'conf-high';
  if (level === 'medium') return 'conf-medium';
  if (level === 'low') return 'conf-low';
  return '';
}

export function statusLabel(short) {
  const map = {
    TBD: 'Termin se određuje',
    NS: 'Nije počela',
    '1H': 'Prvo poluvreme',
    HT: 'Poluvreme',
    '2H': 'Drugo poluvreme',
    ET: 'Produžeci',
    BT: 'Pauza u produžecima',
    P: 'Penali',
    SUSP: 'Suspenzija',
    INT: 'Prekid',
    FT: 'Kraj',
    AET: 'Kraj (produžeci)',
    PEN: 'Kraj (penali)',
    PST: 'Odložena',
    CANC: 'Otkazana',
    ABD: 'Prekinuta',
    AWD: 'Službeni rezultat',
    WO: 'Bez borbe',
    LIVE: 'Uživo',
  };
  return map[short] || short || '—';
}

export function statusClass(short) {
  if (['FT', 'AET', 'PEN', 'AWD', 'WO'].includes(short)) return 'status-finished';
  if (['1H', 'HT', '2H', 'ET', 'BT', 'P', 'LIVE'].includes(short)) return 'status-live';
  if (['PST', 'CANC', 'ABD', 'SUSP', 'INT'].includes(short)) return 'status-problem';
  return 'status-scheduled';
}

export function teamInitials(name) {
  if (!name) return '?';
  const parts = String(name).trim().split(/\s+/);
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

export function sanitizeText(value) {
  if (value === null || value === undefined) return '';
  return String(value).replace(/\s+/g, ' ').trim();
}
