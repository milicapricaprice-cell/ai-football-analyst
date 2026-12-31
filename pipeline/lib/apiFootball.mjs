// Minimal API-Football (v3) client. Uses only endpoints that work on the free plan.
// The key comes from the API_FOOTBALL_KEY secret and is never logged.

export const AF_BASE = 'https://v3.football.api-sports.io';

export function apiFootballKeyValid(key) {
  return typeof key === 'string' && key.length > 0 && /^[A-Za-z0-9]+$/.test(key);
}

export class ApiFootballError extends Error {
  constructor(message, { plan = false, errors = null, http = null } = {}) {
    super(message);
    this.name = 'ApiFootballError';
    this.plan = plan;
    this.errors = errors;
    this.http = http;
  }
}

export function createApiFootball({ apiKey, state, now = new Date(), dailyBudget = 92, minIntervalMs = 1200, fetchImpl = fetch }) {
  let lastRequestAt = 0;

  function dayKey() {
    return now.toISOString().slice(0, 10);
  }

  function usedToday() {
    if (state.afDate !== dayKey()) {
      state.afDate = dayKey();
      state.afUsedToday = 0;
    }
    return state.afUsedToday || 0;
  }

  async function request(path, params = {}) {
    if (!apiFootballKeyValid(apiKey)) {
      throw new ApiFootballError('API_FOOTBALL_KEY nije podešen ili nije ispravan.');
    }
    usedToday();
    if ((state.afUsedToday || 0) + 1 > dailyBudget) {
      throw new ApiFootballError('Dnevni budžet API-Footballa je potrošen.');
    }
    const url = new URL(AF_BASE + path);
    for (const [key, value] of Object.entries(params)) {
      if (value !== undefined && value !== null && value !== '') url.searchParams.set(key, value);
    }
    const wait = minIntervalMs - (Date.now() - lastRequestAt);
    if (wait > 0) await new Promise((resolve) => setTimeout(resolve, wait));
    lastRequestAt = Date.now();
    let response;
    try {
      response = await fetchImpl(url.toString(), {
        headers: { 'x-apisports-key': apiKey, Accept: 'application/json' },
      });
    } catch (error) {
      throw new ApiFootballError(`Mrežna greška: ${error?.message || error}`);
    }
    state.afUsedToday = (state.afUsedToday || 0) + 1;
    let json;
    try {
      json = await response.json();
    } catch {
      throw new ApiFootballError(`Neispravan JSON odgovor (HTTP ${response.status}).`, { http: response.status });
    }
    if (!response.ok) {
      throw new ApiFootballError(`HTTP ${response.status}: ${json?.message || 'nepoznata greška'}`, { http: response.status });
    }
    const errors = json?.errors;
    const hasErrors = errors && (Array.isArray(errors) ? errors.length > 0 : Object.keys(errors).length > 0);
    if (hasErrors) {
      const message = Array.isArray(errors) ? errors.join('; ') : Object.values(errors).join('; ');
      throw new ApiFootballError(`API-Football: ${message}`, { plan: /plan/i.test(message), errors, http: response.status });
    }
    return json;
  }

  return {
    request,
    usedToday,
    status: () => request('/status'),
    fixturesByDate: (date, timezone = 'Europe/Belgrade') => request('/fixtures', { date, timezone }),
  };
}

export function normalizeApiFootballFixture(raw) {
  const fixture = raw?.fixture || {};
  const league = raw?.league || {};
  const teams = raw?.teams || {};
  const status = fixture.status || {};
  const score = raw?.score || {};
  const short = status.short || 'NS';
  const numberOrNull = (v) => (Number.isFinite(v) ? v : null);
  const ht = score.halftime || {};
  const ft = score.fulltime || {};
  const full = raw?.goals || {};
  return {
    id: `af-${fixture.id}`,
    apiFootballId: fixture.id,
    source: 'api-football',
    date: fixture.date,
    timestamp: fixture.timestamp ?? (fixture.date ? Math.floor(new Date(fixture.date).getTime() / 1000) : null),
    timezone: 'UTC',
    status: {
      short,
      long: status.long || short,
      elapsed: status.elapsed ?? null,
      extra: status.extra ?? null,
    },
    league: {
      id: `af:${league.id}`,
      apiFootballId: league.id,
      name: league.name || 'Nepoznata liga',
      country: league.country || null,
      logo: league.logo || null,
      flag: league.flag || null,
      round: league.round || null,
      season: league.season || null,
    },
    teams: {
      home: {
        id: teams.home?.id ? `af:${teams.home.id}` : null,
        apiFootballId: teams.home?.id ?? null,
        name: teams.home?.name || 'Domaćin',
        logo: teams.home?.logo || null,
        winner: teams.home?.winner ?? null,
      },
      away: {
        id: teams.away?.id ? `af:${teams.away.id}` : null,
        apiFootballId: teams.away?.id ?? null,
        name: teams.away?.name || 'Gost',
        logo: teams.away?.logo || null,
        winner: teams.away?.winner ?? null,
      },
    },
    goals: {
      home: numberOrNull(full.home),
      away: numberOrNull(full.away),
    },
    score: {
      halftime: (ht.home !== null && ht.home !== undefined) || (ht.away !== null && ht.away !== undefined)
        ? { home: numberOrNull(ht.home), away: numberOrNull(ht.away) }
        : null,
      fulltime: (ft.home !== null && ft.home !== undefined) || (ft.away !== null && ft.away !== undefined)
        ? { home: numberOrNull(ft.home), away: numberOrNull(ft.away) }
        : null,
      extratime: score.extratime || null,
      penalty: score.penalty || null,
    },
    venue: fixture.venue ? { id: fixture.venue.id ?? null, name: fixture.venue.name || null, city: fixture.venue.city || null } : null,
    group: 'ostalo',
  };
}
