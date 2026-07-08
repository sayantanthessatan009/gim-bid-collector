import { promises as fs } from 'node:fs';
import { collectGemBids } from './gemCollector.js';
import { toCsv } from './exporters.js';
import { readCandidates, recordRun, upsertCandidates } from './store.js';

const [command, ...args] = process.argv.slice(2);
const flags = parseFlags(args);

if (command === 'collect') {
  const queries = flags.query?.length ? flags.query : [''];
  const limit = Number(flags.limit?.[0] || 100);
  const started = Date.now();
  try {
    const result = await collectGemBids({ queries, limit, headless: !flags.headful });
    await upsertCandidates(result.candidates);
    await recordRun({
      status: result.errors.length ? 'partial' : 'ok',
      queries,
      found: result.candidates.length,
      errors: result.errors,
      ms: Date.now() - started
    });
    console.log(`Collected ${result.candidates.length} candidate(s).`);
    if (result.errors.length) console.error(result.errors.join('\n'));
  } catch (err) {
    await recordRun({ status: 'failed', queries, found: 0, errors: [err.message], ms: Date.now() - started });
    console.error(err.message);
    process.exitCode = 1;
  }
} else if (command === 'export') {
  const out = flags.out?.[0] || 'data/psmc-gem-candidates.csv';
  await fs.writeFile(out, toCsv(await readCandidates()), 'utf8');
  console.log(`Exported ${out}`);
} else {
  console.log('Usage: node src/cli.js collect --query motor --limit 100');
  console.log('       node src/cli.js export --out data/psmc-gem-candidates.csv');
  process.exitCode = 1;
}

function parseFlags(values) {
  const flags = {};
  for (let i = 0; i < values.length; i += 1) {
    const item = values[i];
    if (!item.startsWith('--')) continue;
    const key = item.slice(2);
    if (key === 'headful') {
      flags.headful = true;
      continue;
    }
    flags[key] ||= [];
    flags[key].push(values[i + 1]);
    i += 1;
  }
  return flags;
}
