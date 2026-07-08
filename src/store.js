import { promises as fs } from 'node:fs';
import path from 'node:path';

const DATA_DIR = path.resolve('data');
const CANDIDATES_PATH = path.join(DATA_DIR, 'gem-candidates.json');
const RUNS_PATH = path.join(DATA_DIR, 'gem-collector-runs.json');

export async function ensureStore() {
  await fs.mkdir(DATA_DIR, { recursive: true });
  await writeJsonIfMissing(CANDIDATES_PATH, []);
  await writeJsonIfMissing(RUNS_PATH, []);
}

export async function readCandidates() {
  await ensureStore();
  return readJson(CANDIDATES_PATH, []);
}

export async function upsertCandidates(incoming) {
  await ensureStore();
  const existing = await readCandidates();
  const byBid = new Map(existing.map((item) => [normalizeBidNumber(item.bidNumber), item]));
  const now = new Date().toISOString();

  for (const item of incoming) {
    const key = normalizeBidNumber(item.bidNumber);
    if (!key) continue;
    const previous = byBid.get(key);
    byBid.set(key, {
      ...(previous || {}),
      ...item,
      bidNumber: item.bidNumber.trim(),
      firstSeenAt: previous?.firstSeenAt || now,
      lastSeenAt: now
    });
  }

  const merged = [...byBid.values()].sort((a, b) => String(b.lastSeenAt || '').localeCompare(String(a.lastSeenAt || '')));
  await fs.writeFile(CANDIDATES_PATH, JSON.stringify(merged, null, 2), 'utf8');
  return merged;
}

export async function recordRun(run) {
  await ensureStore();
  const runs = await readJson(RUNS_PATH, []);
  runs.unshift({ id: `run_${Date.now().toString(36)}`, at: new Date().toISOString(), ...run });
  await fs.writeFile(RUNS_PATH, JSON.stringify(runs.slice(0, 100), null, 2), 'utf8');
}

export async function readRuns() {
  await ensureStore();
  return readJson(RUNS_PATH, []);
}

export function normalizeBidNumber(value) {
  return String(value || '').trim().toUpperCase();
}

async function readJson(file, fallback) {
  try {
    return JSON.parse(await fs.readFile(file, 'utf8'));
  } catch {
    return fallback;
  }
}

async function writeJsonIfMissing(file, value) {
  try {
    await fs.access(file);
  } catch {
    await fs.writeFile(file, JSON.stringify(value, null, 2), 'utf8');
  }
}
