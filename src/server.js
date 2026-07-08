import express from 'express';
import path from 'node:path';
import { collectGemBids } from './gemCollector.js';
import { importCsv, importWorkbook } from './importers.js';
import { toCsv } from './exporters.js';
import { ensureStore, readCandidates, readRuns, recordRun, upsertCandidates } from './store.js';

const app = express();
const PORT = Number(process.env.PORT || 8787);

app.use(express.json({ limit: '2mb' }));
app.use(express.raw({
  type: [
    'text/csv',
    'application/vnd.ms-excel',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
  ],
  limit: '25mb'
}));
app.use(express.static(path.resolve('public')));

app.get('/api/candidates', async (_req, res) => {
  res.json(await readCandidates());
});

app.get('/api/runs', async (_req, res) => {
  res.json(await readRuns());
});

app.post('/api/collect', async (req, res) => {
  const queries = normalizeQueries(req.body?.queries);
  const limit = clamp(Number(req.body?.limit || 100), 1, 300);
  const started = Date.now();

  try {
    const result = await collectGemBids({ queries, limit, headless: req.body?.headless !== false });
    const records = await upsertCandidates(result.candidates);
    await recordRun({
      status: result.errors.length ? 'partial' : 'ok',
      queries,
      found: result.candidates.length,
      errors: result.errors,
      ms: Date.now() - started
    });
    res.json({ ...result, records });
  } catch (err) {
    await recordRun({ status: 'failed', queries, found: 0, errors: [err.message], ms: Date.now() - started });
    res.status(502).json({ error: err.message });
  }
});

app.post('/api/import', async (req, res) => {
  const contentType = req.headers['content-type'] || '';
  const candidates = contentType.includes('csv') ? importCsv(req.body) : importWorkbook(req.body);
  const records = await upsertCandidates(candidates);
  await recordRun({ status: 'imported', queries: [], found: candidates.length, errors: [], ms: 0 });
  res.json({ imported: candidates.length, records });
});

app.get('/api/export.csv', async (_req, res) => {
  res.setHeader('content-type', 'text/csv; charset=utf-8');
  res.setHeader('content-disposition', 'attachment; filename="psmc-gem-candidates.csv"');
  res.send(toCsv(await readCandidates()));
});

app.get('/healthz', (_req, res) => {
  res.json({ ok: true });
});

await ensureStore();
app.listen(PORT, () => {
  console.log(`PSMC GeM Bid Collector running at http://localhost:${PORT}`);
});

function normalizeQueries(value) {
  if (Array.isArray(value)) return value.map(String).map((s) => s.trim()).filter(Boolean);
  if (typeof value === 'string') return value.split(/\r?\n|,/).map((s) => s.trim()).filter(Boolean);
  return [''];
}

function clamp(value, min, max) {
  if (!Number.isFinite(value)) return min;
  return Math.min(max, Math.max(min, value));
}
