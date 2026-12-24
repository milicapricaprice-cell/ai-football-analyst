import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { FootballApi, sleep, apiDateKey } from './lib/api.mjs';
import { leaguePriority, groupForFixture, isPriorityFixture } from './lib/leagues.mjs';
import { computeLambdas, analyzeMatch, buildTips, FORMULA_VERSION } from './lib/formula.mjs';
import { settleTip, normalizeResult, summarizeTips } from './lib/settle.mjs';
import * as store from './lib/store.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const DATA_DIR = process.env.DATA_DIR ? path.resolve(process.env.DATA_DIR) : path.join(ROOT, 'public', 'data');
const STATE_FILE = path.join(DATA_DIR, 'state.json');
const STANDINGS_CACHE_DIR = path.join(ROOT, 'pipeline', 'cache', 'standings');
const SYNC_NOW = process.env.SYNC_NOW ? new Date(process.env.SYNC_NOW) : new Date();
const API_KEY = process.env.API_FOOTBALL_KEY || '';
const API_KEY_VALID = API_KEY.length > 0 && !/[^A-Za-z0-9]/.test(API_KEY);
const DAILY_API_BUDGET = Number(process.env.API_DAILY_BUDGET || 96);
const DAILY_ANALYSIS_CAP = Number(process.env.ANALYSIS_DAILY_CAP || 10);
const MIN_INTERVAL_MS = Number(process.env.API_MIN_INTERVAL_MS || 6500);
const API_BASE_URL = process.env.API_BASE_URL || 'https://v3.football.api-sports.io';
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

function normalizeFixture(raw, state, analysisIndex) {
  const league = raw.league || {};
  const status = raw.fixture?.status || {};
  const goals = raw.goals || {};
  const score = raw.score || {};
  const teams = raw.teams || {};
  const fixture = {
    id: raw.fixture?.id,
    date: raw.fixture?.date,
    timestamp: raw.fixture?.timestamp,
    timezone: raw.fixture?.timezone,
    status: {
      short: status.short || 'NS',
      long: status.long || '',
      elapsed: status.elapsed ?? null,
      extra: status.extra ?? null,
    },
    league: {
      id: league.id,
      name: league.name,
      country: league.country,
      logo: league.logo,
      flag: league.flag,
      round: league.round,
      season: league.season,
    },
    teams: {
      home: { id: teams.home?.id, name: teams.home?.name, logo: teams.home?.logo, winner: teams.home?.winner ?? null },
      away: { id: teams.away?.id, name: teams.away?.name, logo: teams.away?.logo, winner: teams.away?.winner ?? null },
    },
    goals: { home: goals.home ?? null, away: goals.away ?? null },
    score: {
      halftime: score.halftime ? { home: score.halftime.home ?? null, away: score.halftime.away ?? null } : null,
      fulltime: score.fulltime ? { home: score.fulltime.home ?? null, away: score.fulltime.away ?? null } : null,
      extratime: score.extratime ? { home: score.extratime.home ?? null, away: score.extratime.away ?? null } : null,
      penalty: score.penalty ? { home: score.penalty.home ?? null, away: score.penalty.away ?? null } : null,
    },
    venue: raw.fixture?.venue ? { id: raw.fixture.venue.id, name: raw.fixture.venue.name, city: raw.fixture.venue.city } : null,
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
    log('API_FOOTBALL_KEY nije podešen. Preskačem ažuriranje podataka.');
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
      const json = await api.request('/fixtures', { date, timezone: BELGRADE_TZ });
      const rawFixtures = json?.response || [];
      const selected = rawFixtures.filter((f) => isPriorityFixture(f));
      const normalized = selected.map((f) => normalizeFixture(f, state, analysisIndex));
      // assign analysis status later
      const dayData = {
        schemaVersion: 1,
        date,
        updatedAt: SYNC_NOW.toISOString(),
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
      if (isFreePlanDateError(error)) {
        if (!state.planUnavailableDates.includes(date)) state.planUnavailableDates.push(date);
        state.planUnavailableDates.sort();
        log(`Datum ${date} nije dostupan na besplatnom planu.`);
      }
      if (existing) {
        dayFiles[date] = existing;
        allFixturesByDate[date] = existing.fixtures || [];
      }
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
      const json = await api.request('/standings', { league: leagueId, season });
      const response = json?.response?.[0];
      const groups = response?.league?.standings || [];
      const flattened = groups.flat();
      const teams = {};
      for (const row of flattened) {
        if (!row?.team?.id) continue;
        teams[row.team.id] = {
          rank: row.rank,
          points: row.points,
          played: row.all?.played,
          win: row.all?.win,
          draw: row.all?.draw,
          lose: row.all?.lose,
          goalsFor: row.all?.goals?.for,
          goalsAgainst: row.all?.goals?.against,
          goalsDiff: row.goalsDiff,
          form: row.form,
          group: response?.league?.name,
        };
      }
      const fresh = {
        fetchedDate: today,
        updatedAt: SYNC_NOW.toISOString(),
        leagueName: response?.league?.name,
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
    const json = await api.request('/fixtures', {
      team: teamId,
      from: formFrom,
      to: formTo,
      status: 'FT-AET-PEN',
      timezone: BELGRADE_TZ,
    });
    const raw = json?.response || [];
    const finished = raw
      .filter((f) => f?.league?.id === leagueId)
      .filter((f) => (side === 'home' ? f?.teams?.home?.id === teamId : f?.teams?.away?.id === teamId))
      .sort((a, b) => (b.fixture?.timestamp || 0) - (a.fixture?.timestamp || 0))
      .slice(0, 5);
    return finished.map((f) => ({
      id: f.fixture.id,
      date: f.fixture.date,
      timestamp: f.fixture.timestamp,
      leagueName: f.league?.name,
      round: f.league?.round,
      home: { id: f.teams.home.id, name: f.teams.home.name, logo: f.teams.home.logo },
      away: { id: f.teams.away.id, name: f.teams.away.name, logo: f.teams.away.logo },
      goals: { home: f.goals.home, away: f.goals.away },
      goalsFor: side === 'home' ? (f.goals.home ?? 0) : (f.goals.away ?? 0),
      goalsAgainst: side === 'home' ? (f.goals.away ?? 0) : (f.goals.home ?? 0),
    }));
  }

  async function fetchH2H(homeId, awayId) {
    if (api.usedToday + 1 > DAILY_API_BUDGET - 2) throw new Error('Budget');
    const json = await api.request('/fixtures', {
      h2h: `${homeId}-${awayId}`,
      from: addDays(todayKey, -1825),
      to: todayKey,
      status: 'FT-AET-PEN',
      timezone: BELGRADE_TZ,
    });
    const raw = json?.response || [];
    const finished = raw
      .filter((f) => ['FT', 'AET', 'PEN'].includes(f?.fixture?.status?.short))
      .sort((a, b) => (b.fixture?.timestamp || 0) - (a.fixture?.timestamp || 0))
      .slice(0, 10);
    return finished.map((f) => ({
      id: f.fixture.id,
      date: f.fixture.date,
      timestamp: f.fixture.timestamp,
      league: { id: f.league?.id, name: f.league?.name, country: f.league?.country, logo: f.league?.logo },
      round: f.league?.round,
      home: { id: f.teams.home.id, name: f.teams.home.name, logo: f.teams.home.logo },
      away: { id: f.teams.away.id, name: f.teams.away.name, logo: f.teams.away.logo },
      goals: { home: f.goals.home, away: f.goals.away },
      statusShort: f.fixture?.status?.short,
    }));
  }

  async function fetchInjuries(fixtureId) {
    if (api.usedToday + 1 > DAILY_API_BUDGET - 2) throw new Error('Budget');
    const json = await api.request('/injuries', { fixture: fixtureId, timezone: BELGRADE_TZ });
    const raw = json?.response || [];
    return raw.map((item) => ({
      player: { id: item.player?.id, name: item.player?.name, photo: item.player?.photo, type: item.player?.type, reason: item.player?.reason },
      team: { id: item.team?.id, name: item.team?.name, logo: item.team?.logo },
      type: item.player?.type || item.type || '',
      reason: item.player?.reason || '',
    }));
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
      if (status !== 'NS' && status !== 'TBD') continue;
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
      const injuriesRaw = await fetchInjuries(fixture.id).catch(() => null);
      const standings = null;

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

      const injuries = injuriesRaw ? {
        available: true,
        home: injuriesRaw.filter((i) => i.team?.id === homeId),
        away: injuriesRaw.filter((i) => i.team?.id === awayId),
      } : { available: false, home: [], away: [] };

      const table = {
        available: false,
        home: null,
        away: null,
        note: 'Tabela za tekuću sezonu nije dostupna u besplatnoj verziji API-Footballa.',
      };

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
        dataSources: ['API-Football: fixtures', 'API-Football: injuries', 'API-Football: standings'],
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
        if (f.status?.short === 'NS' || f.status?.short === 'TBD') {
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
    source: 'API-Football',
    sourceUrl: 'https://www.api-football.com/',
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
