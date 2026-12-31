// Temporary probe: checks what the API-Football free plan allows.
// Prints only summaries and error messages. Never prints the key.
const KEY = process.env.API_FOOTBALL_KEY || '';
const BASE = 'https://v3.football.api-sports.io';
const KEY_VALID = KEY.length > 0 && /^[A-Za-z0-9]+$/.test(KEY);

function log(...args) { console.log('[af-probe]', ...args); }

async function call(path, params = {}) {
  const url = new URL(BASE + path);
  for (const [k, v] of Object.entries(params)) {
    if (v !== undefined && v !== null && v !== '') url.searchParams.set(k, v);
  }
  let res;
  try {
    res = await fetch(url, { headers: { 'x-apisports-key': KEY, Accept: 'application/json' } });
  } catch (e) {
    return { ok: false, error: `network: ${e?.message || e}` };
  }
  let json = null;
  try { json = await res.json(); } catch { /* ignore */ }
  const errors = json?.errors;
  const hasErrors = errors && (Array.isArray(errors) ? errors.length > 0 : Object.keys(errors).length > 0);
  return {
    ok: res.ok && !hasErrors,
    http: res.status,
    errors: hasErrors ? errors : undefined,
    results: Array.isArray(json?.results) ? json.results : (typeof json?.results === 'number' ? json.results : undefined),
    paging: json?.paging,
    json,
  };
}

function summarizeFixtures(r) {
  const list = r?.json?.response || [];
  if (!Array.isArray(list)) return {};
  const leagues = {};
  for (const f of list) {
    const name = f?.league?.name || '?';
    leagues[name] = (leagues[name] || 0) + 1;
  }
  return {
    count: list.length,
    leagueCount: Object.keys(leagues).length,
    topLeagues: Object.entries(leagues).sort((a, b) => b[1] - a[1]).slice(0, 8),
    sample: list.slice(0, 2).map((f) => ({
      id: f?.fixture?.id,
      date: f?.fixture?.date,
      status: f?.fixture?.status?.short,
      league: f?.league?.name,
      country: f?.league?.country,
      season: f?.league?.season,
      home: f?.teams?.home?.name,
      away: f?.teams?.away?.name,
      goals: f?.goals,
    })),
  };
}

async function main() {
  if (!KEY_VALID) {
    log('API_FOOTBALL_KEY missing or has invalid characters. length=' + KEY.length + ' alnum=' + /^[A-Za-z0-9]+$/.test(KEY));
    process.exit(0);
  }
  log('key present, length=' + KEY.length);

  const status = await call('/status');
  log('status:', JSON.stringify({
    ok: status.ok, http: status.http, errors: status.errors,
    account: status.json?.response?.account,
    subscription: status.json?.response?.subscription,
    requests: status.json?.response?.requests,
  }));

  const tests = [
    ['fixtures date 2026-12-31', '/fixtures', { date: '2026-12-31', timezone: 'Europe/Belgrade' }],
    ['fixtures date 2026-12-26', '/fixtures', { date: '2026-12-26', timezone: 'Europe/Belgrade' }],
    ['fixtures date 2025-12-31', '/fixtures', { date: '2025-12-31', timezone: 'Europe/Belgrade' }],
    ['fixtures id 560702', '/fixtures', { id: '560702' }],
    ['fixtures ids 560702-560703', '/fixtures', { ids: '560702-560703' }],
    ['fixtures live', '/fixtures', { live: 'all' }],
    ['standings league 39 season 2026', '/standings', { league: '39', season: '2026' }],
    ['standings league 39 season 2025', '/standings', { league: '39', season: '2025' }],
    ['leagues 39 season 2026', '/leagues', { id: '39', season: '2026' }],
    ['h2h 33-34 last 3', '/fixtures/headtohead', { h2h: '33-34', last: '3' }],
    ['team 33 season 2026 last 5', '/fixtures', { team: '33', season: '2026', last: '5' }],
    ['injuries fixture sample', '/injuries', { fixture: '560702' }],
  ];
  for (const [name, path, params] of tests) {
    const r = await call(path, params);
    const base = { ok: r.ok, http: r.http, errors: r.errors, results: r.results };
    if (path === '/fixtures') Object.assign(base, summarizeFixtures(r));
    else if (path === '/standings') {
      base.summary = (r.json?.response || []).map((s) => ({ league: s?.league?.name, season: s?.league?.season, groups: (s?.league?.standings || []).length }));
    } else if (path === '/leagues') {
      base.summary = (r.json?.response || []).map((s) => ({ league: s?.league?.name, seasons: (s?.seasons || []).length }));
    } else if (path === '/fixtures/headtohead') {
      Object.assign(base, summarizeFixtures(r));
    } else if (path === '/injuries') {
      base.summary = (r.json?.response || []).slice(0, 2).map((x) => ({ team: x?.team?.name, player: x?.player?.name, type: x?.player?.type, reason: x?.player?.reason }));
    }
    log(name + ':', JSON.stringify(base));
  }
}

main().catch((e) => { console.error('[af-probe] fatal:', e?.message || e); process.exitCode = 1; });
