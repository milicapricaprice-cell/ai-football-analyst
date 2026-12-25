import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as store from './lib/store.mjs';
import { leaguePriority } from './lib/leagues.mjs';
import { fetchOpenMatchdayFixtures, isOpenMatchdayFixture, OMD_SOURCE } from './lib/openMatchday.mjs';

// Adds the free open-matchday schedule (all competitions, no API key) to day files.
// Runs after pipeline/sync.mjs and before the data commit in the workflow.

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const DATA_DIR = process.env.DATA_DIR ? path.resolve(process.env.DATA_DIR) : path.join(ROOT, 'public', 'data');
const SYNC_NOW = process.env.SYNC_NOW ? new Date(process.env.SYNC_NOW) : new Date();
const HORIZON_DAYS = Number(process.env.SYNC_HORIZON_DAYS || 3);
const BELGRADE_TZ = 'Europe/Belgrade';

function log(...args) { console.log('[open-matchday]', ...args); }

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

async function main() {
  const todayKey = belgradeDateKey();
  const dates = [];
  for (let delta = -1; delta <= HORIZON_DAYS; delta += 1) dates.push(addDays(todayKey, delta));

  let extrasList;
  try {
    extrasList = await fetchOpenMatchdayFixtures({ dates, log });
  } catch (error) {
    // Not fatal: keep the existing schedule and let Football-Data.org data go live.
    log(`raspored nije dostupan: ${error?.message || error}`);
    return;
  }

  const byDate = new Map();
  for (const fixture of extrasList) {
    const key = belgradeDateKey(new Date(fixture.date));
    if (!byDate.has(key)) byDate.set(key, []);
    byDate.get(key).push({ ...fixture, analysisStatus: 'no_coverage' });
  }

  let added = 0;
  let written = 0;
  for (const date of dates) {
    const file = store.dayFilePath(DATA_DIR, date);
    const existing = await store.readJson(file, null);
    const previous = existing?.fixtures || [];
    const baseFixtures = previous.filter((f) => !isOpenMatchdayFixture(f));
    const extras = byDate.get(date) || [];
    if (extras.length === 0 && baseFixtures.length === previous.length) continue;
    const merged = sortFixtures([...baseFixtures, ...extras]);
    const dayData = {
      ...(existing || {}),
      schemaVersion: 1,
      date,
      updatedAt: SYNC_NOW.toISOString(),
      rawCount: existing?.rawCount ?? baseFixtures.length,
      openMatchdayCount: extras.length,
      fixtures: merged,
      analyses: existing?.analyses || [],
    };
    await store.writeJson(file, dayData);
    added += extras.length;
    written += 1;
  }

  const metaFile = store.metaFilePath(DATA_DIR);
  const meta = await store.readJson(metaFile, null);
  if (meta) {
    const dayFiles = await store.listFiles(path.join(DATA_DIR, 'days'));
    const availableDates = dayFiles
      .map((f) => path.basename(f, '.json'))
      .filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d))
      .sort();
    const unavailableDates = (meta.unavailableDates || [])
      .filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d) && !availableDates.includes(d))
      .sort();
    const nextMeta = {
      ...meta,
      availableDates,
      unavailableDates,
      scheduleSource: OMD_SOURCE,
      scheduleSourceUrl: 'https://github.com/oladeeayo/open-matchday',
      scheduleUpdatedAt: SYNC_NOW.toISOString(),
    };
    if (written > 0 || meta.scheduleSource !== OMD_SOURCE) nextMeta.updatedAt = SYNC_NOW.toISOString();
    await store.writeJson(metaFile, nextMeta);
  }

  log(`dodato ${added} utakmica u raspored (${written} dana ažurirano).`);
}

main().catch((error) => {
  console.error('[open-matchday] Fatal:', error);
  process.exitCode = 1;
});
