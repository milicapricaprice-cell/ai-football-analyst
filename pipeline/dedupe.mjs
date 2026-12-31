import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as store from './lib/store.mjs';
import { sameTeams } from './lib/results.mjs';

// Removes API-Football schedule duplicates when the same match already exists
// from Football-Data.org or open-matchday (different short team names).

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const DATA_DIR = process.env.DATA_DIR ? path.resolve(process.env.DATA_DIR) : path.join(ROOT, 'public', 'data');
const SYNC_NOW = process.env.SYNC_NOW ? new Date(process.env.SYNC_NOW) : new Date();

function sameKickoff(a, b) {
  const da = new Date(a).getTime();
  const db = new Date(b).getTime();
  if (!Number.isFinite(da) || !Number.isFinite(db)) return false;
  return Math.abs(da - db) <= 6 * 60 * 60 * 1000;
}

function log(...args) { console.log('[dedupe]', ...args); }

async function main() {
  const files = await store.listFiles(path.join(DATA_DIR, 'days'));
  let removed = 0;
  for (const file of files) {
    const day = await store.readJson(file, null);
    if (!day?.fixtures?.length) continue;
    const list = day.fixtures;
    const keep = list.filter((f) => {
      if (f.source !== 'api-football') return true;
      const duplicate = list.some((other) => other !== f
        && other.source !== 'api-football'
        && sameKickoff(other.date, f.date)
        && sameTeams(other.teams?.home?.name, other.teams?.away?.name, f.teams?.home?.name, f.teams?.away?.name));
      if (duplicate) removed += 1;
      return !duplicate;
    });
    const seen = new Set();
    const clean = keep.filter((f) => {
      const key = String(f.id);
      if (seen.has(key)) { removed += 1; return false; }
      seen.add(key);
      return true;
    });
    if (clean.length !== list.length) {
      day.fixtures = clean;
      day.updatedAt = SYNC_NOW.toISOString();
      await store.writeJson(file, day);
    }
  }
  log(`uklonjeno duplikata: ${removed}`);
}

main().catch((error) => {
  console.error('[dedupe] Fatal:', error?.message || error);
  process.exitCode = 1;
});
