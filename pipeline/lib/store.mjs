import { mkdir, readFile, writeFile, readdir, unlink, stat } from 'node:fs/promises';
import path from 'node:path';

export async function ensureDir(dir) {
  await mkdir(dir, { recursive: true });
}

export async function readJson(filePath, fallback = null) {
  try {
    const raw = await readFile(filePath, 'utf8');
    return JSON.parse(raw);
  } catch {
    return fallback;
  }
}

export async function writeJson(filePath, value) {
  await ensureDir(path.dirname(filePath));
  await writeFile(filePath, JSON.stringify(value, null, 2) + '\n', 'utf8');
}

export async function listFiles(dir, extension = '.json') {
  try {
    const entries = await readdir(dir, { withFileTypes: true });
    return entries
      .filter((entry) => entry.isFile() && entry.name.endsWith(extension))
      .map((entry) => path.join(dir, entry.name));
  } catch {
    return [];
  }
}

export async function deleteOlderThan(dir, days, now = new Date()) {
  const files = await listFiles(dir);
  const cutoff = now.getTime() - days * 24 * 60 * 60 * 1000;
  for (const file of files) {
    try {
      const info = await stat(file);
      if (info.mtimeMs < cutoff) await unlink(file);
    } catch {
      // ignore
    }
  }
}

export function dayFilePath(dataDir, date) {
  return path.join(dataDir, 'days', `${date}.json`);
}

export function analysisFilePath(dataDir, fixtureId) {
  return path.join(dataDir, 'analyses', `${fixtureId}.json`);
}

export function tipsFilePath(dataDir) {
  return path.join(dataDir, 'tips.json');
}

export function metaFilePath(dataDir) {
  return path.join(dataDir, 'meta.json');
}
