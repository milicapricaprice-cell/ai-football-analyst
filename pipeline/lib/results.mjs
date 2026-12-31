// Helpers for matching teams between sources and reading free results.

const TEAM_STOPWORDS = new Set([
  'fc', 'afc', 'cf', 'cd', 'cs', 'sc', 'ac', 'sl', 'ca', 'sd', 'ud', 'rcd', 'ssc', 'ss', 'us', 'as',
  'ogc', 'rc', 'club', 'de', 'do', 'da', 'di', 'del', 'della', 'the',
  'gd', 'gk', 'fk', 'sk', 'sv', 'tsg', 'vfb', 'fsv', 'ofk', 'nk', 'hnk', 'bk', 'ce',
]);

// Common short names used by API-Football and other sources.
const TEAM_ALIASES = {
  'wolves': 'wolverhampton wanderers',
  'qpr': 'queens park rangers',
  'west brom': 'west bromwich albion',
  'man utd': 'manchester united',
  'man united': 'manchester united',
  'man city': 'manchester city',
  'spurs': 'tottenham hotspur',
  'nottm forest': 'nottingham forest',
  'forest': 'nottingham forest',
  'newcastle': 'newcastle united',
  'brighton': 'brighton hove albion',
  'west ham': 'west ham united',
  'stoke': 'stoke city',
  'swansea': 'swansea city',
  'hull': 'hull city',
  'cardiff': 'cardiff city',
  'norwich': 'norwich city',
  'leeds': 'leeds united',
  'coventry': 'coventry city',
  'ipswich': 'ipswich town',
  'derby': 'derby county',
  'preston': 'preston north end',
  'blackburn': 'blackburn rovers',
  'birmingham': 'birmingham city',
  'lincoln': 'lincoln city',
  'palace': 'crystal palace',
  'villa': 'aston villa',
  'leicester': 'leicester city',
  'sheffield utd': 'sheffield united',
  'sheffield wed': 'sheffield wednesday',
};

export function stripDiacritics(value) {
  return String(value || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '');
}

export function teamKey(name) {
  const key = stripDiacritics(name)
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
    .split(/\s+/)
    .filter((token) => token && !TEAM_STOPWORDS.has(token))
    .join(' ')
    .trim();
  return TEAM_ALIASES[key] || key;
}

// Short display name for third-party event search (e.g. "CD Santa Clara" -> "Santa Clara").
export function teamQueryName(name) {
  const tokens = stripDiacritics(name)
    .replace(/[^A-Za-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter(Boolean);
  while (tokens.length > 1 && TEAM_STOPWORDS.has(tokens[0].toLowerCase())) tokens.shift();
  while (tokens.length > 1 && TEAM_STOPWORDS.has(tokens[tokens.length - 1].toLowerCase())) tokens.pop();
  return tokens.join(' ').trim();
}

// Compact name without any club stopwords (e.g. "Estrela da Amadora" -> "Estrela Amadora").
export function teamQueryCompact(name) {
  return stripDiacritics(name)
    .replace(/[^A-Za-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((token) => token && !TEAM_STOPWORDS.has(token.toLowerCase()))
    .join(' ')
    .trim();
}

export function teamKeysMatch(a, b) {
  const ka = teamKey(a);
  const kb = teamKey(b);
  if (!ka || !kb) return false;
  if (ka === kb) return true;
  const ta = ka.split(' ');
  const tb = kb.split(' ');
  if (!ta.length || !tb.length) return false;
  const aInB = ta.every((t) => tb.includes(t));
  const bInA = tb.every((t) => ta.includes(t));
  return aInB || bInA;
}

export function sameTeams(fixtureHome, fixtureAway, homeName, awayName) {
  return teamKeysMatch(fixtureHome, homeName) && teamKeysMatch(fixtureAway, awayName);
}

export function fixtureKey(homeName, awayName) {
  return `${teamKey(homeName)}|${teamKey(awayName)}`;
}

function isoDateInBelgrade(iso) {
  try {
    return new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Belgrade', year: 'numeric', month: '2-digit', day: '2-digit' })
      .format(new Date(iso));
  } catch {
    return null;
  }
}

export { isoDateInBelgrade };

// TheSportsDB public test key. Free, no signup. Used only as a result fallback.
const TSDB_KEY = '123';
const TSDB_BASE = `https://www.thesportsdb.com/api/v1/json/${TSDB_KEY}`;

async function tsdbFetch(url, timeoutMs = 15000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, { headers: { Accept: 'application/json' }, signal: controller.signal });
    const text = await res.text();
    if (!res.ok || /^error code/i.test(text.trim())) {
      throw new Error(`TheSportsDB HTTP ${res.status}: ${text.trim().slice(0, 80)}`);
    }
    try {
      return JSON.parse(text);
    } catch {
      throw new Error('TheSportsDB: neispravan odgovor.');
    }
  } catch (error) {
    if (error?.name === 'AbortError') throw new Error('TheSportsDB: isteklo vreme.');
    throw error;
  } finally {
    clearTimeout(timer);
  }
}

function parseTsdbEvent(event, home, away, kickoff) {
  if (!event) return null;
  const statusRaw = String(event.strStatus || '').toUpperCase();
  const finished = ['FT', 'AET', 'PEN', 'AWD', 'WO'].includes(statusRaw);
  if (!finished) return null;
  const home90 = Number(event.intHomeScore);
  const away90 = Number(event.intAwayScore);
  if (!Number.isFinite(home90) || !Number.isFinite(away90)) return null;
  const eventHome = event.strHomeTeam || '';
  const eventAway = event.strAwayTeam || '';
  if (home && away) {
    const direct = teamKeysMatch(eventHome, home) && teamKeysMatch(eventAway, away);
    const swapped = teamKeysMatch(eventHome, away) && teamKeysMatch(eventAway, home);
    if (!direct && !swapped) return null;
    if (swapped) return { statusShort: 'FT', home90: away90, away90: home90, htHome: null, htAway: null, source: 'thesportsdb', sourceEvent: event.strEvent };
  }
  if (kickoff && event.strTimestamp) {
    const wantDay = isoDateInBelgrade(kickoff);
    const evDay = isoDateInBelgrade(event.strTimestamp);
    if (wantDay && evDay) {
      const diff = Math.abs(new Date(`${wantDay}T12:00:00Z`) - new Date(`${evDay}T12:00:00Z`)) / 86400000;
      if (diff > 1.5) return null;
    }
  }
  return { statusShort: 'FT', home90, away90, htHome: null, htAway: null, source: 'thesportsdb', sourceEvent: event.strEvent };
}

// Looks up a finished match by team search on TheSportsDB.
// Throws on network/rate-limit errors so callers do not cache a false negative.
export async function fetchTheSportsDbResult(home, away, kickoff) {
  const queries = [];
  const compactHome = teamQueryCompact(home);
  const compactAway = teamQueryCompact(away);
  if (compactHome && compactAway) queries.push(`${compactHome}_vs_${compactAway}`);
  const firstHome = compactHome.split(' ')[0];
  const firstAway = compactAway.split(' ')[0];
  if (firstHome && firstAway) queries.push(`${firstHome}_vs_${firstAway}`);
  const seen = new Set();
  let tried = 0;
  for (const q of queries) {
    if (seen.has(q)) continue;
    seen.add(q);
    tried += 1;
    const url = `${TSDB_BASE}/searchevents.php?e=${encodeURIComponent(q)}`;
    const json = await tsdbFetch(url);
    const events = json?.event || [];
    for (const event of events) {
      const parsed = parseTsdbEvent(event, home, away, kickoff);
      if (parsed) return parsed;
    }
    if (tried >= 2) break;
  }
  return null;
}

// One call per day (free key returns a small slice of events; used as a cheap batch check).
export async function fetchTheSportsDbDay(dayKey) {
  const url = `${TSDB_BASE}/eventsday.php?d=${dayKey}&s=Soccer`;
  let json;
  try {
    json = await tsdbFetch(url);
  } catch {
    return [];
  }
  const events = json?.events || [];
  return events.map((event) => ({
    event,
    home: event.strHomeTeam,
    away: event.strAwayTeam,
    kickoff: event.strTimestamp,
  }));
}
