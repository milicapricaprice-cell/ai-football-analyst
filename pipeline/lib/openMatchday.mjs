import { createHash } from 'node:crypto';

// open-matchday: free 2026/27 fixtures CSV for ~150 competitions.
// No API key, no rate limit; data refreshed daily on GitHub.
// Attribution: https://github.com/oladeeayo/open-matchday
export const OMD_SOURCE = 'open-matchday';
const BASE = 'https://raw.githubusercontent.com/oladeeayo/open-matchday/master';
const BELGRADE_TZ = 'Europe/Belgrade';

// Competitions already covered by Football-Data.org free tier (fixtures come from there).
const FD_COVERED = new Set([
  'ENG_1_premier-league',
  'ENG_2_championship',
  'ESP_1_la-liga',
  'GER_1_bundesliga',
  'ITA_1_serie-a',
  'FRA_1_ligue-1',
  'NED_1_eredivisie',
  'POR_1_primeira-liga',
  'BRA_1_serie-a',
  'UEFA_1_champions-league',
]);

const COUNTRY_SR = {
  ALB: 'Albanija', ALG: 'Alžir', ARG: 'Argentina', AUS: 'Australija', AUT: 'Austrija',
  BEL: 'Belgija', BHR: 'Bahrein', BIH: 'Bosna i Hercegovina', BOL: 'Bolivija', BRA: 'Brazil',
  BUL: 'Bugarska', CHI: 'Čile', CHN: 'Kina', COL: 'Kolumbija', CRC: 'Kostarika',
  CRO: 'Hrvatska', CYP: 'Kipar', CZE: 'Češka', DEN: 'Danska', ECU: 'Ekvador',
  EGY: 'Egipat', ENG: 'Engleska', ESP: 'Španija', FIN: 'Finska', FRA: 'Francuska',
  GER: 'Nemačka', GHA: 'Gana', GRE: 'Grčka', HKG: 'Hongkong', HUN: 'Mađarska',
  IDN: 'Indonezija', IND: 'Indija', IRE: 'Irska', IRQ: 'Irak', ISL: 'Island',
  ISR: 'Izrael', ITA: 'Italija', JAM: 'Jamajka', JOR: 'Jordan', JPN: 'Japan',
  KAZ: 'Kazahstan', KOR: 'Južna Koreja', KUW: 'Kuvajt', MAR: 'Maroko', MEX: 'Meksiko',
  MKD: 'Severna Makedonija', NED: 'Holandija', NGA: 'Nigerija', NOR: 'Norveška', PER: 'Peru',
  POL: 'Poljska', POR: 'Portugal', ROU: 'Rumunija', RSA: 'Južna Afrika', RUS: 'Rusija',
  SAU: 'Saudijska Arabija', SCO: 'Škotska', SUI: 'Švajcarska', SVK: 'Slovačka', SVN: 'Slovenija',
  SWE: 'Švedska', TAN: 'Tanzanija', THA: 'Tajland', TUR: 'Turska', UAE: 'Ujedinjeni Arapski Emirati',
  UEFA: 'Evropa', UKR: 'Ukrajina', USA: 'SAD', WAL: 'Vels',
};

const LEAGUE_NAMES = {
  'UEFA_1_europa-league': 'UEFA Europa League',
  'UEFA_1_conference-league': 'UEFA Conference League',
  'UEFA_CUP_nations-league': 'UEFA Nations League',
  'ENG_CUP_efl-cup': 'EFL Cup',
  'ENG_CUP_efl-trophy': 'EFL Trophy',
  'ENG_CUP_fa-cup': 'FA Cup',
  'ENG_CUP_fa-trophy': 'FA Trophy',
  'ENG_3_league-one': 'EFL League One',
  'ENG_4_league-two': 'EFL League Two',
  'ENG_5_national-league': 'National League',
  'ESP_CUP_copa-del-rey': 'Copa del Rey',
  'ITA_CUP_coppa-italia': 'Coppa Italia',
  'ITA_CUP_supercoppa': 'Supercoppa Italiana',
  'GER_2_2-bundesliga': '2. Bundesliga',
  'GER_3_3-liga': '3. Liga',
  'GER_CUP_dfb-pokal': 'DFB-Pokal',
  'NED_CUP_knvb-beker': 'KNVB Beker',
  'FRA_CUP_coupe-de-france': 'Coupe de France',
  'POR_CUP_taca-de-portugal': 'Taça de Portugal',
  'POR_2_liga-portugal-2': 'Liga Portugal 2',
  'SCO_1_premiership': 'Scottish Premiership',
  'SCO_CUP_scottish-cup': 'Scottish Cup',
  'SCO_CUP_league-cup': 'Scottish League Cup',
  'SUI_1_super-league': 'Swiss Super League',
  'SUI_CUP_swiss-cup': 'Swiss Cup',
  'AUT_1_bundesliga': 'Austrian Bundesliga',
  'AUT_CUP_ofb-cup': 'OFB Cup',
  'BEL_1_pro-league': 'Belgian Pro League',
  'TUR_1_super-lig': 'Süper Lig',
  'TUR_2_1-lig': '1. Lig',
  'GRE_1_super-league': 'Super League Greece',
  'BRA_2_serie-b': 'Brasileirão Série B',
  'JPN_1_j1-league': 'J1 League',
  'KOR_1_k-league-1': 'K League 1',
  'SAU_1_pro-league': 'Saudi Pro League',
  'USA_1_mls': 'Major League Soccer',
  'USA_2_usl-championship': 'USL Championship',
  'MEX_1_liga-mx': 'Liga MX',
  'UAE_1_uae-league': 'UAE Pro League',
  'UKR_1_premier-league': 'Ukrainian Premier League',
  'RUS_1_premier-liga': 'Russian Premier League',
  'ISL_1_besta-deild-karla': 'Besta deild karla',
  'MKD_1_1-mfl': 'Prva liga (Severna Makedonija)',
  'BIH_1_wwin-liga': 'Premijer liga BiH',
  'SVK_1_nike-liga': 'Niké liga',
  'CZE_1_chance-liga': 'Chance Liga',
  'ALB_1_abissnet-superiore': 'Abissnet Superiore',
  'BUL_1_efbet-liga': 'efbet Liga',
  'ROU_1_liga-1': 'Liga I',
};

const TOP_UEFA = /^UEFA_/;

function titleCase(slug) {
  return slug
    .split('-')
    .filter(Boolean)
    .map((w) => (w.length <= 2 && /^[a-z]+\d*$/.test(w) && /\d/.test(w) ? w.toUpperCase() : w[0].toUpperCase() + w.slice(1)))
    .join(' ');
}

export function leagueMeta(folder, seasonCode = '2627') {
  const parts = folder.split('_');
  const code = parts[0] || '';
  const slug = parts.slice(2).join('_') || folder;
  const name = LEAGUE_NAMES[folder] || titleCase(slug);
  const season = /^\d{4}$/.test(seasonCode) ? `20${seasonCode.slice(0, 2)}/${seasonCode.slice(2)}` : '2026/27';
  return {
    folder,
    id: `omd:${folder}`,
    name,
    country: COUNTRY_SR[code] || code,
    flag: null,
    logo: null,
    season,
    group: TOP_UEFA.test(folder) ? 'top' : 'ostalo',
  };
}

export function isOpenMatchdayFixture(fixture) {
  return fixture?.source === OMD_SOURCE || String(fixture?.id || '').startsWith('omd-');
}

function belgradeKeyOf(iso) {
  try {
    return new Intl.DateTimeFormat('en-CA', { timeZone: BELGRADE_TZ, year: 'numeric', month: '2-digit', day: '2-digit' })
      .format(new Date(iso));
  } catch {
    return String(iso).slice(0, 10);
  }
}

function parseCsv(text) {
  const rows = [];
  let row = [];
  let field = '';
  let inQuotes = false;
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') { field += '"'; i += 1; } else inQuotes = false;
      } else field += ch;
    } else if (ch === '"') inQuotes = true;
    else if (ch === ',') { row.push(field); field = ''; }
    else if (ch === '\n') { row.push(field); field = ''; rows.push(row); row = []; }
    else if (ch !== '\r') field += ch;
  }
  if (field.length > 0 || row.length > 0) { row.push(field); rows.push(row); }
  return rows;
}

function normalizeFixtureName(name) {
  return String(name || '').replace(/\s+/g, ' ').trim();
}

export function fixturesFromCsv(text, league) {
  const rows = parseCsv(text);
  if (rows.length < 2) return [];
  const header = rows[0].map((h) => h.trim().toLowerCase());
  const col = (name) => header.indexOf(name);
  const iGw = col('gw');
  const iDate = col('date');
  const iTime = col('time');
  const iHome = col('home');
  const iAway = col('away');
  if (iDate < 0 || iHome < 0 || iAway < 0) return [];
  const out = [];
  for (let r = 1; r < rows.length; r += 1) {
    const row = rows[r];
    const date = String(row[iDate] || '').trim();
    const home = normalizeFixtureName(row[iHome]);
    const away = normalizeFixtureName(row[iAway]);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !home || !away) continue;
    const time = String(iTime >= 0 ? row[iTime] || '' : '').trim();
    const hasTime = /^\d{2}:\d{2}$/.test(time);
    // open-matchday kickoff times are CET-1 fixed offset (as stated in its README).
    const parsedDate = hasTime ? new Date(`${date}T${time}:00+01:00`) : new Date(`${date}T12:00:00Z`);
    if (Number.isNaN(parsedDate.getTime())) continue;
    const iso = parsedDate.toISOString();
    const gw = String(iGw >= 0 ? row[iGw] || '' : '').trim();
    const idHash = createHash('sha1').update(`${league.folder}|${date}|${time}|${home}|${away}`).digest('hex').slice(0, 12);
    out.push({
      id: `omd-${idHash}`,
      date: iso,
      timestamp: Math.floor(parsedDate.getTime() / 1000),
      timezone: 'UTC',
      status: {
        short: hasTime ? 'NS' : 'TBD',
        long: hasTime ? 'Nije počela' : 'Termin se određuje',
        elapsed: null,
        extra: null,
      },
      league: {
        id: league.id,
        name: league.name,
        country: league.country,
        logo: null,
        flag: null,
        round: gw ? `${gw}. kolo` : null,
        season: league.season,
      },
      teams: {
        home: { id: null, name: home, logo: null, winner: null },
        away: { id: null, name: away, logo: null, winner: null },
      },
      goals: { home: null, away: null },
      score: { halftime: null, fulltime: null, extratime: null, penalty: null },
      venue: null,
      group: league.group,
      analysisStatus: 'no_coverage',
      source: OMD_SOURCE,
    });
  }
  return out;
}

export async function fetchOpenMatchdayFixtures({ dates = null, log = () => {}, fetchImpl = fetch } = {}) {
  const headers = {
    Accept: 'application/json, text/csv;q=0.9, */*;q=0.8',
    'User-Agent': 'ai-football-analyst/1.0',
  };
  const summaryRes = await fetchImpl(`${BASE}/build_summary.json`, { headers });
  if (!summaryRes.ok) throw new Error(`build_summary HTTP ${summaryRes.status}`);
  const summary = await summaryRes.json();
  const season = String(summary?.season || '2627');
  const folders = (summary?.leagues || [])
    .map((l) => String(l?.folder || '').replace(/^data\//, ''))
    .filter((f) => f && !FD_COVERED.has(f));
  if (folders.length === 0) throw new Error('nema liga u build_summary');
  const dateSet = dates ? new Set(dates) : null;
  const fixtures = [];
  let cursor = 0;
  let failed = 0;

  const worker = async () => {
    while (cursor < folders.length) {
      const folder = folders[cursor];
      cursor += 1;
      try {
        const res = await fetchImpl(`${BASE}/data/${folder}/fixtures_${season}.csv`, { headers });
        if (!res.ok) { failed += 1; continue; }
        const text = await res.text();
        const league = leagueMeta(folder, season);
        for (const fixture of fixturesFromCsv(text, league)) {
          if (dateSet && !dateSet.has(belgradeKeyOf(fixture.date))) continue;
          fixtures.push(fixture);
        }
      } catch (error) {
        failed += 1;
        log(`open-matchday ${folder}: ${error?.message || error}`);
      }
    }
  };

  await Promise.all(Array.from({ length: 8 }, () => worker()));
  if (failed > 0) log(`open-matchday: ${failed} liga nije učitano.`);
  fixtures.sort((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime());
  return fixtures;
}
