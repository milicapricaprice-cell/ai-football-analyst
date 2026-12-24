import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { FootballApi, sleep, apiDateKey } from './lib/api.mjs';
import { leaguePriority, groupForFixture, isPriorityFixture, FREE_TIER } from './lib/leagues.mjs';
import { computeLambdas, analyzeMatch, buildTips, FORMULA_VERSION } from './lib/formula.mjs';
import { settleTip, normalizeResult, summarizeTips } from './lib/settle.mjs';
import * as store from './lib/store.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const DATA_DIR = process.env.DATA_DIR ? path.resolve(process.env.DATA_DIR) : path.join(ROOT, 'public', 'data');
const STATE_FILE = path.join(DATA_DIR, 'state.json');
const STANDINGS_CACHE_DIR = path.join(ROOT, 'pipeline', 'cache', 'standings');
const SYNC_NOW = process.env.SYNC_NOW ? new Date(process.env.SYNC_NOW) : new Date();
const API_KEY = process.env.FOOTBALL_DATA_KEY || process.env.API_FOOTBALL_KEY || '';
const API_KEY_VALID = API_KEY.length > 0 && !/[^A-Za-z0-9]/.test(API_KEY);
const DAILY_API_BUDGET = Number(process.env.API_DAILY_BUDGET || 96);
const DAILY_ANALYSIS_CAP = Number(process.env.ANALYSIS_DAILY_CAP || 10);
const MIN_INTERVAL_MS = Number(process.env.API_MIN_INTERVAL_MS || 6500);
const API_BASE_URL = process.env.API_BASE_URL || 'https://api.football-data.org/v4';
const BELGRADE_TZ = 'Europe/Belgrade';
const HORIZON_DAYS = Number(process.env.SYNC_HORIZON_DAYS || 3);

function log(...args) { console.log('[sync]', ...args); }

function belgradeDateKey(date = SYNC_NOW) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: BELGRADE_TZ, year: 'numeric', month: '2-digit', day: '2-digit' })
    .format(date);
}

function addDays(key, delta) {
  const d = new Date(`${key}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + delta);
  return d.toISOString().slice(0, 10);
}

function isoDayKey(iso) {
  if (!iso) return null;
  try {
    return new Intl.DateTimeFormat('en-CA', { timeZone: BELGRADE_TZ, year: 'numeric', month: '2-digit', day: '2-digit' })
      .format(new Date(iso));
  } catch {
    return String(iso).slice(0, 10);
  }
}

function sortFixtures(list) {
  return [...list].sort((a, b) => {
    const pa = leaguePriority(a) ?? 9;
    const pb = leaguePriority(b) ?? 9;
    if (pa !== pb) return pa - pb;
    return new Date(a.date).getTime() - new Date(b.date).getTime();
  });
}

async function readState() {
  return store.readJson(STATE_FILE, {
    apiDate: null,
    apiUsedToday: 0,
    analysisDate: null,
    processedToday: 0,
    analyzedToday: 0,
    lastRunAt: null,
    availableDates: [],
    planUnavailableDates: [],
    lastCalendarFetch: {},
    standingsCache: {},
  });
}

async function writeState(state) {
  await store.ensureDir(path.dirname(STATE_FILE));
  await store.writeJson(STATE_FILE, state);
}

function buildTableSummary(standings, homeId, awayId) {
  if (!standings?.teams) return { available: false, home: null, away: null, note: 'Tabela nije dostupna.' };
  const home = standings.teams[homeId] || null;
  const away = standings.teams[awayId] || null;
  return { available: !!(home || away), home, away, note: null };
}

function normalizeFixture(raw, state, analysisIndex) {
  const competition = raw.competition || {};
  const area = raw.area || {};
  const season = raw.season || {};
  const status = raw.status || 'SCHEDULED';
  const score = raw.score || {};
  const ft = score.fullTime || {};
  const ht = score.halfTime || {};
  const homeTeam = raw.homeTeam || {};
  const awayTeam = raw.awayTeam || {};
  const league = { id: competition.id, name: competition.name, country: area.name, logo: competition.emblem, flag: area.flag, round: raw.matchday, season: season.id };
  const fixture = {
    id: raw.id,
    date: raw.utcDate,
    timestamp: raw.utcDate ? Math.floor(new Date(raw.utcDate).getTime() / 1000) : null,
    timezone: 'UTC',
    status: {
      short: status,
      long: status,
      elapsed: raw.minute ?? null,
      extra: raw.injuryTime ?? null,
    },
    league,
    teams: {
      home: { id: homeTeam.id, name: homeTeam.name, logo: homeTeam.crest, winner: score.winner === 'HOME_TEAM' ? true : (score.winner === 'AWAY_TEAM' ? false : null) },
      away: { id: awayTeam.id, name: awayTeam.name, logo: awayTeam.crest, winner: score.winner === 'AWAY_TEAM' ? true : (score.winner === 'HOME_TEAM' ? false : null) },
    },
    goals: { home: ft.home ?? null, away: ft.away ?? null },
    score: {
      halftime: (ht.home !== null || ht.away !== null) ? { home: ht.home ?? null, away: ht.away ?? null } : null,
      fulltime: (ft.home !== null || ft.away !== null) ? { home: ft.home ?? null, away: ft.away ?? null } : null,
      extratime: null,
      penalty: null,
    },
    venue: raw.venue ? { id: null, name: raw.venue, city: null } : null,
    group: groupForFixture({ league }),
  };
  const existingAnalysis = analysisIndex.get(String(fixture.id));
  if (existingAnalysis?.status === 'ready') fixture.analysisStatus = 'ready';
  else if (existingAnalysis?.status === 'unavailable') fixture.analysisStatus = 'insufficient';
  else fixture.analysisStatus = 'unknown';
  return fixture;
}

function hasAnalysisFile(analysis) {
  return !!analysis;
}

function isFreePlanDateError(error) {
  const message = String(error?.message || error || '');
  return /free plan/i.test(message) && /access to this date/i.test(message);
}

async function main() {
  const state = await readState();
  if (!Array.isArray(state.planUnavailableDates)) state.planUnavailableDates = [];
  const todayKey = belgradeDateKey(SYNC_NOW);
  const apiDate = apiDateKey(SYNC_NOW);

  // Reset daily counters
  if (state.apiDate !== apiDate) {
    state.apiDate = apiDate;
    state.apiUsedToday = 0;
    state.analysisDate = todayKey;
    state.processedToday = 0;
    state.analyzedToday = 0;
  }
  if (state.analysisDate !== todayKey) {
    state.analysisDate = todayKey;
    state.processedToday = 0;
    state.analyzedToday = 0;
  }

  const api = new FootballApi({
    apiKey: API_KEY,
    baseUrl: API_BASE_URL,
    dailyBudget: DAILY_API_BUDGET,
    minIntervalMs: MIN_INTERVAL_MS,
    headers: API_KEY ? { 'X-Auth-Token': API_KEY } : {},
    state: { apiDate: state.apiDate, apiUsedToday: state.apiUsedToday },
    now: SYNC_NOW,
  });

  // Load analysis index
  const analysisFiles = await store.listFiles(path.join(DATA_DIR, 'analyses'));
  const analysisIndex = new Map();
  for (const file of analysisFiles) {
    const data = await store.readJson(file, null);
    if (data?.fixtureId) analysisIndex.set(String(data.fixtureId), data);
  }

  if (!API_KEY) {
    log('FOOTBALL_DATA_KEY nije podešen. Preskačem ažuriranje podataka.');
    await finalizeMeta(state, api, analysisIndex);
    await writeState(state);
    return;
  }

  if (!API_KEY_VALID) {
    log('API_FOOTBALL_KEY nije ispravan. Ključ sme da sadrži samo engleska slova (A-Z, a-z) i brojeve (0-9), bez razmaka i naših slova (š, đ, č, ć, ž). Preskačem ažuriranje podataka.');
    await finalizeMeta(state, api, analysisIndex);
    await writeState(state);
    return;
  }

  // Calendar window
  const datesToFetch = [];
  const fetchRules = {};
  // always today
  datesToFetch.push(todayKey);
  fetchRules[todayKey] = 'always';
  // yesterday..+horizon
  for (let delta = -1; delta <= HORIZON_DAYS; delta += 1) {
    if (delta === 0) continue;
    const key = addDays(todayKey, delta);
    datesToFetch.push(key);
  }

  const lastFetch = state.lastCalendarFetch || {};
  const dayFiles = {};
  const allFixturesByDate = {};

  for (const date of [...new Set(datesToFetch)]) {
    const previous = lastFetch[date];
    let shouldFetch = false;
    if (!previous) shouldFetch = true;
    else {
      const previousDate = String(previous).slice(0, 10);
      const ageHours = (SYNC_NOW.getTime() - new Date(previous).getTime()) / 3600000;
      if (date === todayKey) shouldFetch = ageHours >= 1.5;
      else if (date === addDays(todayKey, -1)) shouldFetch = previousDate !== todayKey;
      else if (date === addDays(todayKey, 1)) shouldFetch = ageHours >= 8;
      else shouldFetch = previousDate !== todayKey;
    }
    // Budget guard
    if (shouldFetch && api.usedToday + 1 > DAILY_API_BUDGET - 4) {
      shouldFetch = false;
      log(`Preskačem ${date}: premalo budžeta.`);
    }

    const existing = await store.readJson(store.dayFilePath(DATA_DIR, date), null);
    if (existing && !shouldFetch) {
      dayFiles[date] = existing;
      allFixturesByDate[date] = existing.fixtures || [];
      continue;
    }

    if (!shouldFetch) {
      if (existing) {
        dayFiles[date] = existing;
        allFixturesByDate[date] = existing.fixtures || [];
      }
      continue;
    }

    try {
      log(`Dohvatam kalendar za ${date}...`);
      const rawFixtures = [];
      for (const compId of FREE_TIER) {
        try {
          const cjson = await api.request(`/competitions/${compId}/matches`, { dateFrom: date, dateTo: date });
          const cm = cjson?.matches || [];
          rawFixtures.push(...cm);
        } catch (e) {
          log(`  comp ${compId}: ${e?.message || e}`);
        }
      }
      log(`Datum ${date}: sirovo ${rawFixtures.length} utakmica`);
      const selected = rawFixtures.filter((f) => isPriorityFixture(f));
      const normalized = selected.map((f) => normalizeFixture(f, state, analysisIndex));
      // assign analysis status later
      const dayData = {
        schemaVersion: 1,
        date,
        updatedAt: SYNC_NOW.toISOString(),
        rawCount: rawFixtures.length,
        fixtures: normalized,
        analyses: [],
      };
      dayFiles[date] = dayData;
      allFixturesByDate[date] = normalized;
      lastFetch[date] = SYNC_NOW.toISOString();
      state.planUnavailableDates = state.planUnavailableDates.filter((d) => d !== date);
      await store.writeJson(store.dayFilePath(DATA_DIR, date), dayData);
    } catch (error) {
      log(`Greška za ${date}: ${error?.message || error}`);
      const errData = { schemaVersion: 1, date, updatedAt: SYNC_NOW.toISOString(), rawCount: 0, error: String(error?.message || error), fixtures: [], analyses: [] };
      dayFiles[date] = errData;
      allFixturesByDate[date] = [];
      await store.writeJson(store.dayFilePath(DATA_DIR, date), errData);
      if (existing) { /* keep existing fixtures as fallback */ }
    }
  }

  state.lastCalendarFetch = lastFetch;

  // Standings cache loader
  async function getStandings(leagueId, season) {
    const cacheKey = `${leagueId}-${season}`;
    const cacheFile = path.join(STANDINGS_CACHE_DIR, `${cacheKey}.json`);
    const cached = await store.readJson(cacheFile, null);
    const today = todayKey;
    if (cached && cached.fetchedDate === today) return cached;
    if (api.usedToday + 1 > DAILY_API_BUDGET - 2) return cached;
    try {
      log(`Dohvatam tabelu ${leagueId}/${season}...`);
      const json = await api.request(`/competitions/${leagueId}/standings`, {});
      const standing = (json?.standings || []).find((s) => s.type === 'TOTAL') || (json?.standings || [])[0];
      const rows = standing?.table || [];
      const teams = {};
      for (const row of rows) {
        if (!row?.team?.id) continue;
        teams[row.team.id] = {
          rank: row.position,
          points: row.points,
          played: row.playedGames,
          win: row.won,
          draw: row.draw,
          lose: row.lost,
          goalsFor: row.goalsFor,
          goalsAgainst: row.goalsAgainst,
          goalsDiff: row.goalDifference,
          form: row.form,
          group: json?.competition?.name,
        };
      }
      const fresh = {
        fetchedDate: today,
        updatedAt: SYNC_NOW.toISOString(),
        leagueName: json?.competition?.name,
        teams,
      };
      await store.writeJson(cacheFile, fresh);
      return fresh;
    } catch (error) {
      log(`Tabela ${leagueId}/${season}: ${error?.message || error}`);
      return cached;
    }
  }

  // Form fetcher
  const formFrom = addDays(todayKey, -150);
  const formTo = todayKey;
  async function fetchTeamForm(teamId, leagueId, side) {
    if (api.usedToday + 1 > DAILY_API_BUDGET - 2) throw new Error('Budget');
    const json = await api.request(`/teams/${teamId}/matches`, { status: 'FINISHED', limit: 15 });
    const raw = json?.matches || [];
    const finished = raw
      .filter((m) => (side === 'home' ? m?.homeTeam?.id === teamId : m?.awayTeam?.id === teamId))
      .sort((a, b) => new Date(b.utcDate).getTime() - new Date(a.utcDate).getTime())
      .slice(0, 5);
    return finished.map((m) => {
      const ft = m.score?.fullTime || {};
      const homeGoals = ft.home ?? 0;
      const awayGoals = ft.away ?? 0;
      const isHome = m.homeTeam?.id === teamId;
      return {
        id: m.id,
        date: m.utcDate,
        timestamp: m.utcDate ? Math.floor(new Date(m.utcDate).getTime() / 1000) : null,
        leagueName: m.competition?.name,
        round: m.matchday,
        home: { id: m.homeTeam?.id, name: m.homeTeam?.name, logo: m.homeTeam?.crest },
        away: { id: m.awayTeam?.id, name: m.awayTeam?.name, logo: m.awayTeam?.crest },
        goals: { home: homeGoals, away: awayGoals },
        goalsFor: isHome ? homeGoals : awayGoals,
        goalsAgainst: isHome ? awayGoals : homeGoals,
      };
    });
  }

  async function fetchH2H(homeId, awayId) {
    return [];
  }

  async function fetchInjuries(fixtureId) {
    return null;
  }

  // Candidate selection
  const candidateDays = [todayKey, addDays(todayKey, 1), addDays(todayKey, 2), addDays(todayKey, 3)];
  const candidateFixtures = [];
  for (const date of candidateDays) {
    const fixtures = allFixturesByDate[date] || [];
    for (const f of fixtures) {
      if (!f?.id) continue;
      if (analysisIndex.has(String(f.id))) continue;
      const status = f.status?.short;
      if (status !== 'NS' && status !== 'TBD' && status !== 'SCHEDULED' && status !== 'TIMED') continue;
      const kickoff = new Date(f.date).getTime();
      if (!Number.isFinite(kickoff) || kickoff <= SYNC_NOW.getTime() + 10 * 60 * 1000) continue;
      const horizon = SYNC_NOW.getTime() + HORIZON_DAYS * 24 * 60 * 60 * 1000;
      if (kickoff > horizon) continue;
      if (leaguePriority(f) === null) continue;
      candidateFixtures.push({ date, fixture: f });
    }
  }
  candidateFixtures.sort((a, b) => {
    const da = a.date < b.date ? -1 : a.date > b.date ? 1 : 0;
    if (da !== 0) return da;
    const pa = leaguePriority(a.fixture) ?? 9;
    const pb = leaguePriority(b.fixture) ?? 9;
    if (pa !== pb) return pa - pb;
    return new Date(a.fixture.date).getTime() - new Date(b.fixture.date).getTime();
  });

  // Process candidates up to cap
  for (const { date, fixture } of candidateFixtures) {
    if (state.processedToday >= DAILY_ANALYSIS_CAP) break;
    if (api.usedToday + 4 > DAILY_API_BUDGET) {
      log('Budžet nizak, prekidam analize.');
      break;
    }
    const homeId = fixture.teams.home.id;
    const awayId = fixture.teams.away.id;
    const leagueId = fixture.league.id;
    const season = fixture.league.season;
    if (!homeId || !awayId || !leagueId || !season) continue;

    try {
      log(`Analiziram ${fixture.teams.home.name} vs ${fixture.teams.away.name} (${date})...`);
      const homeForm = await fetchTeamForm(homeId, leagueId, 'home');
      const awayForm = await fetchTeamForm(awayId, leagueId, 'away');
      const h2h = await fetchH2H(homeId, awayId);
      const standings = await getStandings(leagueId, season).catch(() => null);

      const homeStats = homeForm.map((m) => ({ goalsFor: m.goalsFor, goalsAgainst: m.goalsAgainst }));
      const awayStats = awayForm.map((m) => ({ goalsFor: m.goalsFor, goalsAgainst: m.goalsAgainst }));

      const lambdas = computeLambdas(homeStats, awayStats);
      const analysisResult = analyzeMatch(lambdas);

      // Min sample
      if (homeForm.length < 3 || awayForm.length < 3) {
        const unavailable = {
          schemaVersion: 1,
          fixtureId: fixture.id,
          generatedAt: SYNC_NOW.toISOString(),
          status: 'unavailable',
          reason: `Nedovoljno ligaških utakmica: domaćin ${homeForm.length}/5 kod kuće, gost ${awayForm.length}/5 u gostu. Potrebno je najmanje 3.`,
          fixture: {
            id: fixture.id,
            date: fixture.date,
            league: fixture.league,
            teams: fixture.teams,
          },
          formula: {
            version: FORMULA_VERSION,
            homeSample: homeForm.length,
            awaySample: awayForm.length,
          },
        };
        await store.writeJson(store.analysisFilePath(DATA_DIR, fixture.id), unavailable);
        analysisIndex.set(String(fixture.id), unavailable);
        state.processedToday += 1;
        continue;
      }

      const injuries = { available: false, home: [], away: [] };

      const table = buildTableSummary(standings, homeId, awayId);

      const form = {
        home: {
          teamId: homeId,
          sampleSize: homeForm.length,
          required: 5,
          matches: homeForm,
          averages: {
            goalsFor: lambdas.homeGoalsFor,
            goalsAgainst: lambdas.homeGoalsAgainst,
            pointsPerGame: pointsPerGame(homeForm, homeId),
          },
        },
        away: {
          teamId: awayId,
          sampleSize: awayForm.length,
          required: 5,
          matches: awayForm,
          averages: {
            goalsFor: lambdas.awayGoalsFor,
            goalsAgainst: lambdas.awayGoalsAgainst,
            pointsPerGame: pointsPerGame(awayForm, awayId),
          },
        },
      };

      const h2hSummary = {
        homeWins: h2h.filter((m) => (m.goals.home ?? 0) > (m.goals.away ?? 0)).length,
        draws: h2h.filter((m) => (m.goals.home ?? 0) === (m.goals.away ?? 0)).length,
        awayWins: h2h.filter((m) => (m.goals.home ?? 0) < (m.goals.away ?? 0)).length,
        totalGoals: h2h.reduce((s, m) => s + (m.goals.home ?? 0) + (m.goals.away ?? 0), 0),
      };

      const tips = buildTips({
        ...analysisResult,
        formula: {
          version: FORMULA_VERSION,
          lambdaHome: lambdas.lambdaHome,
          lambdaAway: lambdas.lambdaAway,
          lambdaTotal: analysisResult.lambdaTotal,
          homeGoalsFor: lambdas.homeGoalsFor,
          homeGoalsAgainst: lambdas.homeGoalsAgainst,
          awayGoalsFor: lambdas.awayGoalsFor,
          awayGoalsAgainst: lambdas.awayGoalsAgainst,
          homeSample: homeForm.length,
          awaySample: awayForm.length,
        },
      }, fixture).map((tip) => ({
        ...tip,
        id: `${fixture.id}:${tip.key}`,
        fixtureId: fixture.id,
        kickoff: fixture.date,
        home: fixture.teams.home.name,
        away: fixture.teams.away.name,
        league: fixture.league.name,
        status: 'pending',
      }));

      const analysisDoc = {
        schemaVersion: 1,
        fixtureId: fixture.id,
        generatedAt: SYNC_NOW.toISOString(),
        status: 'ready',
        fixture: {
          id: fixture.id,
          date: fixture.date,
          timestamp: fixture.timestamp,
          league: fixture.league,
          teams: fixture.teams,
          venue: fixture.venue,
        },
        formula: {
          version: FORMULA_VERSION,
          lambdaHome: lambdas.lambdaHome,
          lambdaAway: lambdas.lambdaAway,
          lambdaTotal: analysisResult.lambdaTotal,
          homeGoalsFor: lambdas.homeGoalsFor,
          homeGoalsAgainst: lambdas.homeGoalsAgainst,
          awayGoalsFor: lambdas.awayGoalsFor,
          awayGoalsAgainst: lambdas.awayGoalsAgainst,
          homeSample: homeForm.length,
          awaySample: awayForm.length,
        },
        probabilities: analysisResult.probabilities,
        prediction: analysisResult.prediction,
        tips,
        form,
        h2h: {
          sampleSize: h2h.length,
          matches: h2h,
          summary: h2hSummary,
        },
        injuries,
        table,
        dataSources: ['Football-Data.org: fixtures', 'Football-Data.org: standings', 'Football-Data.org: team matches'],
        limitations: [
          'Formula koristi samo ligaške utakmice i prosečne golove.',
          'Prvo poluvreme je model (λ/2), ne stvarni poluvremenski podatak.',
          'Transferi, finansije, treneri, taktika, motivacija i vesti nisu dostupni u besplatnoj verziji.',
        ],
      };

      await store.writeJson(store.analysisFilePath(DATA_DIR, fixture.id), analysisDoc);
      analysisIndex.set(String(fixture.id), analysisDoc);

      // Append tips
      const tipsFile = store.tipsFilePath(DATA_DIR);
      const tipsData = await store.readJson(tipsFile, { schemaVersion: 1, updatedAt: null, tips: [], summary: {} });
      const existingIds = new Set((tipsData.tips || []).map((t) => t.id));
      for (const tip of tips) {
        if (!existingIds.has(tip.id)) tipsData.tips.unshift(tip);
      }
      tipsData.updatedAt = SYNC_NOW.toISOString();
      tipsData.summary = summarizeTips(tipsData.tips);
      await store.writeJson(tipsFile, tipsData);

      state.processedToday += 1;
      state.analyzedToday += 1;
      log(`Analiza završena (${state.analyzedToday}/${DAILY_ANALYSIS_CAP}).`);
    } catch (error) {
      log(`Analiza neuspešna za ${fixture.teams.home.name} vs ${fixture.teams.away.name}: ${error?.message || error}`);
    }
  }

  // Update day files with analysis status and analyses list
  for (const date of Object.keys(dayFiles)) {
    const dayData = dayFiles[date];
    if (!dayData) continue;
    const analysesForDay = [];
    for (const f of dayData.fixtures || []) {
      const analysis = analysisIndex.get(String(f.id));
      if (analysis?.status === 'ready') {
        f.analysisStatus = 'ready';
        analysesForDay.push({ fixtureId: f.id, status: 'ready', top: analysis.probabilities?.over3 });
      } else if (analysis?.status === 'unavailable') {
        f.analysisStatus = 'insufficient';
        analysesForDay.push({ fixtureId: f.id, status: 'unavailable' });
      } else {
        const kickoff = new Date(f.date).getTime();
        const dayOffset = Math.round((new Date(`${date}T12:00:00Z`).getTime() - new Date(`${todayKey}T12:00:00Z`).getTime()) / 86400000);
        if (f.status?.short === 'NS' || f.status?.short === 'TBD' || f.status?.short === 'SCHEDULED' || f.status?.short === 'TIMED') {
          if (dayOffset > 1) f.analysisStatus = 'upcoming';
          else f.analysisStatus = 'limit';
        } else {
          f.analysisStatus = 'not_eligible';
        }
      }
    }
    dayData.analyses = analysesForDay;
    dayData.updatedAt = SYNC_NOW.toISOString();
    await store.writeJson(store.dayFilePath(DATA_DIR, date), dayData);
  }

  // Settle tips using fresh day files
  await settlePendingTips(dayFiles, analysisIndex);

  // Prune old files
  await store.deleteOlderThan(path.join(DATA_DIR, 'days'), 14, SYNC_NOW);
  await store.deleteOlderThan(path.join(DATA_DIR, 'analyses'), 45, SYNC_NOW);

  // Meta
  await finalizeMeta(state, api, analysisIndex, dayFiles);
  await writeState(state);
  log('Završeno. API poziva danas:', api.usedToday);
}

function pointsPerGame(matches, teamId) {
  let points = 0;
  for (const m of matches) {
    const isHome = m.home?.id === teamId;
    const my = isHome ? m.goals?.home : m.goals?.away;
    const opp = isHome ? m.goals?.away : m.goals?.home;
    if (my > opp) points += 3;
    else if (my === opp) points += 1;
  }
  return matches.length ? points / matches.length : 0;
}

async function settlePendingTips(dayFiles, analysisIndex) {
  const tipsFile = store.tipsFilePath(DATA_DIR);
  const tipsData = await store.readJson(tipsFile, { schemaVersion: 1, updatedAt: null, tips: [], summary: {} });
  if (!tipsData.tips?.length) return;

  const fixtureMap = new Map();
  for (const dayData of Object.values(dayFiles)) {
    for (const f of dayData?.fixtures || []) fixtureMap.set(String(f.id), f);
  }

  let changed = false;
  for (const tip of tipsData.tips) {
    if (tip.status !== 'pending') continue;
    const fixture = fixtureMap.get(String(tip.fixtureId));
    if (!fixture) continue;
    const result = normalizeResult(fixture);
    const next = settleTip(tip, result);
    if (next !== tip.status) {
      tip.status = next;
      tip.result = result;
      tip.settledAt = next === 'pending' ? null : SYNC_NOW.toISOString();
      changed = true;
    }
  }
  if (changed) {
    tipsData.updatedAt = SYNC_NOW.toISOString();
    tipsData.summary = summarizeTips(tipsData.tips);
    await store.writeJson(tipsFile, tipsData);
  }
}

async function finalizeMeta(state, api, analysisIndex, dayFiles = {}) {
  const dayDir = path.join(DATA_DIR, 'days');
  const dayFilesList = await store.listFiles(dayDir);
  const availableDates = dayFilesList
    .map((f) => path.basename(f, '.json'))
    .filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d))
    .sort();

  const unavailableDates = (state.planUnavailableDates || [])
    .filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d) && !availableDates.includes(d))
    .sort();

  const meta = {
    schemaVersion: 1,
    configured: API_KEY_VALID,
    source: 'Football-Data.org',
    sourceUrl: 'https://www.football-data.org/',
    updatedAt: SYNC_NOW.toISOString(),
    apiDate: api.apiDate || state.apiDate,
    apiUsedToday: api.usedToday ?? state.apiUsedToday,
    apiDailyBudget: DAILY_API_BUDGET,
    apiLimit: 100,
    analysisDailyCap: DAILY_ANALYSIS_CAP,
    analyzedToday: state.analyzedToday,
    processedToday: state.processedToday,
    availableDates,
    unavailableDates,
    timezone: BELGRADE_TZ,
  };
  await store.writeJson(store.metaFilePath(DATA_DIR), meta);

  state.apiUsedToday = api.usedToday ?? state.apiUsedToday;
  state.lastRunAt = SYNC_NOW.toISOString();
}

main().catch((error) => {
  console.error('[sync] Fatal:', error);
  process.exitCode = 1;
});
