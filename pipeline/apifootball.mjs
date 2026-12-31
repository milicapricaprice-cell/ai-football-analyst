import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as store from './lib/store.mjs';
import { leaguePriority } from './lib/leagues.mjs';
import { isOpenMatchdayFixture } from './lib/openMatchday.mjs';
import { createApiFootball, apiFootballKeyValid, normalizeApiFootballFixture } from './lib/apiFootball.mjs';
import { normalizeResult, settleTip, summarizeTips } from './lib/settle.mjs';
import { teamKey, teamKeysMatch, sameTeams, fixtureKey, isoDateInBelgrade, fetchTheSportsDbResult } from './lib/results.mjs';

// Runs after sync.mjs and openmatchday.mjs.
// 1) Restores analysed Football-Data.org fixtures into day files if they were lost.
// 2) Adds API-Football fixtures for the dates the free plan allows (yesterday..tomorrow).
// 3) Copies API-Football results onto matching fixtures and settles pending tips.
// 4) Uses TheSportsDB (free test key) as a fallback result source for older matches.

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const DATA_DIR = process.env.DATA_DIR ? path.resolve(process.env.DATA_DIR) : path.join(ROOT, 'public', 'data');
const SYNC_NOW = process.env.SYNC_NOW ? new Date(process.env.SYNC_NOW) : new Date();
const HORIZON_DAYS = Number(process.env.SYNC_HORIZON_DAYS || 3);
const BACKFILL_DAYS = Number(process.env.RESULTS_BACKFILL_DAYS || 12);
const AF_DAILY_BUDGET = Number(process.env.AF_DAILY_BUDGET || 90);
const AF_MIN_INTERVAL_MS = Number(process.env.AF_MIN_INTERVAL_MS || 1200);
const TSDB_MAX_LOOKUPS = Number(process.env.TSDB_MAX_LOOKUPS || 15);
const KEY = process.env.API_FOOTBALL_KEY || '';
const BELGRADE_TZ = 'Europe/Belgrade';

function log(...args) { console.log('[apifootball]', ...args); }

function belgradeDateKey(date = SYNC_NOW) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: BELGRADE_TZ, year: 'numeric', month: '2-digit', day: '2-digit' })
    .format(date);
}

function addDays(key, delta) {
  const d = new Date(`${key}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + delta);
  return d.toISOString().slice(0, 10);
}

function sortPriority(fixture) {
  const priority = leaguePriority(fixture);
  if (priority !== null) return priority;
  if (fixture.source === 'api-football') return fixture.group === 'top' ? 3 : 6;
  if (isOpenMatchdayFixture(fixture)) return fixture.group === 'top' ? 2 : 5;
  return 9;
}

function sortFixtures(list) {
  return [...list].sort((a, b) => {
    const pa = sortPriority(a);
    const pb = sortPriority(b);
    if (pa !== pb) return pa - pb;
    return new Date(a.date).getTime() - new Date(b.date).getTime();
  });
}

function isScheduleOnlyFixture(fixture) {
  return fixture?.source === 'open-matchday' || fixture?.source === 'api-football' || fixture?.analysisStatus === 'no_coverage';
}

async function readState() {
  return store.readJson(path.join(DATA_DIR, 'state.json'), {
    apiDate: null,
    apiUsedToday: 0,
    afDate: null,
    afUsedToday: 0,
    afStatus: null,
    afDateCache: {},
    tsdbCache: {},
  });
}

function sameKickoff(a, b) {
  const da = new Date(a).getTime();
  const db = new Date(b).getTime();
  if (!Number.isFinite(da) || !Number.isFinite(db)) return false;
  return Math.abs(da - db) <= 6 * 60 * 60 * 1000;
}

function applyResult(fixture, afFixture, sourceLabel = 'api-football') {
  if (!fixture || !afFixture) return false;
  const status = afFixture.status?.short;
  const hasScore = afFixture.score?.fulltime?.home !== null || afFixture.goals?.home !== null;
  if (!status && !hasScore) return false;
  fixture.status = {
    short: status || fixture.status?.short || 'NS',
    long: afFixture.status?.long || status || fixture.status?.long,
    elapsed: afFixture.status?.elapsed ?? null,
    extra: null,
  };
  fixture.goals = { home: afFixture.goals?.home ?? null, away: afFixture.goals?.away ?? null };
  fixture.score = {
    halftime: afFixture.score?.halftime || null,
    fulltime: afFixture.score?.fulltime || ((status === 'FT' && afFixture.goals) ? { home: afFixture.goals.home, away: afFixture.goals.away } : null),
    extratime: afFixture.score?.extratime || null,
    penalty: afFixture.score?.penalty || null,
  };
  fixture.resultSource = sourceLabel;
  return true;
}

function parseTsdbResultToFixture(fixture, tsdb) {
  if (!fixture || !tsdb) return false;
  fixture.status = { short: tsdb.statusShort || 'FT', long: 'FT', elapsed: null, extra: null };
  fixture.goals = { home: tsdb.home90, away: tsdb.away90 };
  fixture.score = {
    halftime: null,
    fulltime: { home: tsdb.home90, away: tsdb.away90 },
    extratime: null,
    penalty: null,
  };
  fixture.resultSource = 'thesportsdb';
  return true;
}

async function main() {
  const state = await readState();
  if (!state.afDateCache) state.afDateCache = {};
  if (!state.tsdbCache) state.tsdbCache = {};
  const todayKey = belgradeDateKey();
  const dates = [];
  for (let delta = -BACKFILL_DAYS; delta <= HORIZON_DAYS; delta += 1) dates.push(addDays(todayKey, delta));

  const dayFiles = {};
  for (const date of dates) {
    const existing = await store.readJson(store.dayFilePath(DATA_DIR, date), null);
    if (existing) dayFiles[date] = existing;
  }

  // 1) Restore fixtures that have an analysis file but are missing from day files.
  const analysisFiles = await store.listFiles(path.join(DATA_DIR, 'analyses'));
  let restored = 0;
  for (const file of analysisFiles) {
    const analysis = await store.readJson(file, null);
    if (!analysis?.fixture?.id || !analysis?.fixture?.date) continue;
    if (!['ready', 'unavailable'].includes(analysis.status)) continue;
    const date = belgradeDateKey(new Date(analysis.fixture.date));
    if (!dates.includes(date)) continue;
    if (!dayFiles[date]) {
      dayFiles[date] = { schemaVersion: 1, date, updatedAt: SYNC_NOW.toISOString(), rawCount: 0, fixtures: [], analyses: [] };
    }
    const list = dayFiles[date].fixtures || [];
    if (list.some((f) => String(f.id) === String(analysis.fixture.id))) continue;
    const base = analysis.fixture;
    list.push({
      id: base.id,
      source: 'football-data',
      date: base.date,
      timestamp: base.timestamp ?? Math.floor(new Date(base.date).getTime() / 1000),
      timezone: 'UTC',
      status: { short: 'NS', long: 'SCHEDULED', elapsed: null, extra: null },
      league: base.league || {},
      teams: base.teams || {},
      goals: { home: null, away: null },
      score: { halftime: null, fulltime: null, extratime: null, penalty: null },
      venue: base.venue || null,
      group: 'top',
      analysisStatus: analysis.status === 'ready' ? 'ready' : 'insufficient',
    });
    dayFiles[date].fixtures = sortFixtures(list);
    restored += 1;
  }

  const fixtureById = new Map();
  for (const day of Object.values(dayFiles)) {
    for (const f of day.fixtures || []) fixtureById.set(String(f.id), f);
  }

  const metaFile = store.metaFilePath(DATA_DIR);
  const meta = await store.readJson(metaFile, null);
  let afInfo = meta?.apiFootball || { plan: null, accessibleDates: [], usedToday: 0, limit: 100 };
  const afResultsByTeams = new Map();
  const afResultsList = [];

  // 2) API-Football fixtures for the dates the free plan allows.
  if (apiFootballKeyValid(KEY)) {
    const client = createApiFootball({
      apiKey: KEY,
      state,
      now: SYNC_NOW,
      dailyBudget: AF_DAILY_BUDGET,
      minIntervalMs: AF_MIN_INTERVAL_MS,
    });
    try {
      const statusJson = await client.status();
      const info = statusJson?.response || {};
      afInfo = {
        ...afInfo,
        plan: info.subscription?.plan || afInfo.plan || null,
        active: info.subscription?.active ?? afInfo.active ?? null,
        requestsLimitDay: info.requests?.limit_day ?? afInfo.requestsLimitDay ?? 100,
        checkedAt: SYNC_NOW.toISOString(),
      };
      log(`plan=${afInfo.plan} limit=${afInfo.requestsLimitDay}`);
    } catch (error) {
      log(`status: ${error?.message || error}`);
    }

    const allowedDates = [addDays(todayKey, -1), todayKey, addDays(todayKey, 1)];
    const fetchedDates = [];
    for (const date of allowedDates) {
      const cachedAt = state.afDateCache[date];
      const ageMinutes = cachedAt ? (SYNC_NOW.getTime() - new Date(cachedAt).getTime()) / 60000 : Infinity;
      const isToday = date === todayKey;
      if (isToday ? ageMinutes < 45 : Number.isFinite(ageMinutes)) continue;
      if (client.usedToday() >= AF_DAILY_BUDGET) { log('budžet potrošen, prekidam dohvat datuma.'); break; }
      try {
        log(`Dohvatam API-Football utakmice za ${date}...`);
        const json = await client.fixturesByDate(date);
        const rawList = json?.response || [];
        fetchedDates.push(date);
        state.afDateCache[date] = SYNC_NOW.toISOString();
        log(`${date}: ${rawList.length} utakmica`);
        for (const raw of rawList) {
          const af = normalizeApiFootballFixture(raw);
          const afDay = belgradeDateKey(new Date(af.date));
          const day = dayFiles[afDay];
          if (day) {
            const list = day.fixtures || [];
            const match = list.find((f) => {
              if (String(f.id) === String(af.id)) return true;
              if (!sameKickoff(f.date, af.date)) return false;
              return sameTeams(f.teams?.home?.name, f.teams?.away?.name, af.teams.home.name, af.teams.away.name);
            });
            if (match) {
              applyResult(match, af, 'api-football');
              if (!match.analysisStatus) match.analysisStatus = match.source === 'api-football' ? 'no_coverage' : 'unknown';
            } else {
              list.push({ ...af, analysisStatus: 'no_coverage' });
            }
            day.fixtures = sortFixtures(list);
            for (const f of day.fixtures) fixtureById.set(String(f.id), f);
          }
          if (['FT', 'AET', 'PEN'].includes(af.status?.short)) {
            const result = normalizeResult(af);
            if (result && Number.isFinite(result.home90) && Number.isFinite(result.away90)) {
              afResultsList.push({ af, result });
              afResultsByTeams.set(fixtureKey(af.teams.home.name, af.teams.away.name), { result, date: afDay, source: 'api-football' });
            }
          }
        }
      } catch (error) {
        if (error?.plan) {
          log(`${date}: besplatan plan ne dozvoljava ovaj datum (${error.message}).`);
        } else {
          log(`${date}: ${error?.message || error}`);
        }
      }
    }
    afInfo.accessibleDates = [...new Set([...(afInfo.accessibleDates || []), ...fetchedDates])].sort();
    afInfo.usedToday = client.usedToday();
    afInfo.limit = afInfo.requestsLimitDay || 100;
    afInfo.updatedAt = SYNC_NOW.toISOString();
  } else {
    log('API_FOOTBALL_KEY nije podešen ili nije ispravan; preskačem API-Football.');
  }

  function findAfResult(home, away) {
    const exact = afResultsByTeams.get(fixtureKey(home, away));
    if (exact) return exact;
    for (const entry of afResultsList) {
      if (teamKeysMatch(entry.af.teams.home.name, home) && teamKeysMatch(entry.af.teams.away.name, away)) {
        return { result: entry.result, date: belgradeDateKey(new Date(entry.af.date)), source: 'api-football' };
      }
    }
    return null;
  }

  // Copy API-Football results onto fixtures that were not matched by date lookup.
  for (const f of fixtureById.values()) {
    if (['FT', 'AET', 'PEN'].includes(f.status?.short)) continue;
    const hit = findAfResult(f.teams?.home?.name, f.teams?.away?.name);
    if (!hit) continue;
    if (isoDateInBelgrade(f.date) !== hit.date) continue;
    f.status = { short: hit.result.statusShort, long: 'FT', elapsed: null, extra: null };
    f.goals = { home: hit.result.home90, away: hit.result.away90 };
    f.score = { halftime: null, fulltime: { home: hit.result.home90, away: hit.result.away90 }, extratime: null, penalty: null };
    f.resultSource = 'api-football';
  }

  // 3) TheSportsDB fallback for older unresolved matches (used only for real results).
  const tipsFile = store.tipsFilePath(DATA_DIR);
  const tipsData = await store.readJson(tipsFile, { schemaVersion: 1, updatedAt: null, tips: [], summary: {} });
  let tsdbLookups = 0;
  let tsdbSettled = 0;
  if (Array.isArray(tipsData.tips)) {
    const pendingMatches = new Map();
    for (const tip of tipsData.tips) {
      if (tip.status !== 'pending') continue;
      const kickoff = new Date(tip.kickoff).getTime();
      if (!Number.isFinite(kickoff) || kickoff > SYNC_NOW.getTime() - 3 * 60 * 60 * 1000) continue;
      if (kickoff < SYNC_NOW.getTime() - BACKFILL_DAYS * 24 * 60 * 60 * 1000) continue;
      const fid = String(tip.fixtureId);
      const fixture = fixtureById.get(fid);
      const res = fixture ? normalizeResult(fixture) : null;
      if (res && ['FT', 'AET', 'PEN'].includes(res.statusShort) && Number.isFinite(res.home90)) continue;
      if (findAfResult(tip.home, tip.away)) continue;
      if (!pendingMatches.has(fid)) pendingMatches.set(fid, { fixtureId: fid, home: tip.home, away: tip.away, kickoff: tip.kickoff, fixture });
    }
    log(`neresenih starih utakmica za rezultat: ${pendingMatches.size}`);
    for (const [fid, match] of pendingMatches) {
      if (tsdbLookups >= TSDB_MAX_LOOKUPS) break;
      let cached = state.tsdbCache[fid];
      if (cached?.none && SYNC_NOW.getTime() - new Date(cached.fetchedAt).getTime() > 6 * 60 * 60 * 1000) cached = null;
      if (!cached) {
        tsdbLookups += 1;
        if (tsdbLookups > 1) await new Promise((resolve) => setTimeout(resolve, 3000));
        try {
          const found = await fetchTheSportsDbResult(match.home, match.away, match.kickoff);
          cached = found ? { ...found, fetchedAt: SYNC_NOW.toISOString() } : { none: true, fetchedAt: SYNC_NOW.toISOString() };
          state.tsdbCache[fid] = cached;
          log(`TheSportsDB ${match.home} vs ${match.away}: ${found ? `${found.home90}:${found.away90}` : 'nema rezultata'}`);
        } catch (error) {
          log(`TheSportsDB ${match.home} vs ${match.away}: ${error?.message || error}`);
          cached = null;
        }
      }
      if (cached && !cached.none) {
        if (match.fixture) {
          parseTsdbResultToFixture(match.fixture, cached);
          tsdbSettled += 1;
        }
      }
    }
  }

  // Write day files that were loaded, changed, or restored.
  let writtenDays = 0;
  for (const date of dates) {
    const day = dayFiles[date];
    if (!day) continue;
    day.fixtures = sortFixtures(day.fixtures || []);
    day.updatedAt = SYNC_NOW.toISOString();
    day.scheduleCount = day.fixtures.length;
    await store.writeJson(store.dayFilePath(DATA_DIR, date), day);
    writtenDays += 1;
  }

  // 4) Settle all pending tips from fresh day data.
  const fixtureMap = new Map();
  for (const f of fixtureById.values()) fixtureMap.set(String(f.id), f);

  function resultForTip(tip) {
    const fixture = fixtureMap.get(String(tip.fixtureId));
    if (fixture) {
      const res = normalizeResult(fixture);
      if (res && ['FT', 'AET', 'PEN'].includes(res.statusShort) && Number.isFinite(res.home90) && Number.isFinite(res.away90)) {
        return { ...res, source: fixture.resultSource || 'fixture' };
      }
    }
    const hit = findAfResult(tip.home, tip.away);
    if (hit) return { ...hit.result, source: 'api-football' };
    return null;
  }

  let newlySettled = 0;
  const stillPendingPast = [];
  for (const tip of tipsData.tips || []) {
    if (tip.status !== 'pending') continue;
    const result = resultForTip(tip);
    if (!result) {
      const kickoff = new Date(tip.kickoff).getTime();
      if (Number.isFinite(kickoff) && kickoff < SYNC_NOW.getTime() - 3 * 60 * 60 * 1000) {
        stillPendingPast.push(tip);
      }
      continue;
    }
    const next = settleTip(tip, result);
    if (next !== tip.status) {
      tip.status = next;
      tip.result = {
        statusShort: result.statusShort,
        home90: result.home90,
        away90: result.away90,
        htHome: result.htHome ?? null,
        htAway: result.htAway ?? null,
      };
      tip.resultSource = result.source || null;
      tip.settledAt = next === 'pending' ? null : SYNC_NOW.toISOString();
      if (next === 'won' || next === 'lost' || next === 'void') newlySettled += 1;
    }
  }
  tipsData.updatedAt = SYNC_NOW.toISOString();
  tipsData.summary = summarizeTips(tipsData.tips || []);
  tipsData.unsettledPast = {
    count: new Set(stillPendingPast.map((t) => String(t.fixtureId))).size,
    fixtures: [...new Set(stillPendingPast.map((t) => `${t.home} — ${t.away} (${String(t.kickoff || '').slice(0, 10)})`))],
    checkedAt: SYNC_NOW.toISOString(),
  };
  await store.writeJson(tipsFile, tipsData);

  // 5) Update meta.
  const dayFileList = await store.listFiles(path.join(DATA_DIR, 'days'));
  const availableDates = dayFileList
    .map((f) => path.basename(f, '.json'))
    .filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d))
    .sort();
  if (meta) {
    const unavailableDates = (meta.unavailableDates || []).filter((d) => !availableDates.includes(d)).sort();
    await store.writeJson(metaFile, {
      ...meta,
      availableDates,
      unavailableDates,
      apiFootball: afInfo,
      sources: ['API-Football', 'Football-Data.org', 'open-matchday'],
      results: {
        settledNow: newlySettled,
        unmatchedPastFixtures: tipsData.unsettledPast.count,
        updatedAt: SYNC_NOW.toISOString(),
      },
      updatedAt: SYNC_NOW.toISOString(),
    });
  }

  state.afStatus = afInfo;
  state.lastResultsRunAt = SYNC_NOW.toISOString();
  await store.writeJson(path.join(DATA_DIR, 'state.json'), state);

  log(`gotovo: vraćeno analiziranih utakmica ${restored}, dana upisano ${writtenDays}, novo rešeno tipova ${newlySettled}, TheSportsDB rezultata ${tsdbSettled}, nerešenih starih utakmica ${tipsData.unsettledPast.count}.`);
}

main().catch((error) => {
  console.error('[apifootball] Fatal:', error?.message || error);
  process.exitCode = 1;
});
