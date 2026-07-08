import { chromium } from 'playwright';

const GEM_ALL_BIDS_URL = 'https://bidplus.gem.gov.in/all-bids';
const BID_NUMBER_RE = /GEM\/\d{4}\/[A-Z]+\/\d+/gi;
const BRAND_WORDS = ['ABB', 'SIEMENS', 'CGL', 'CROMPTON', 'HAVELLS', 'SCHNEIDER', 'L&T', 'LARSEN', 'BHEL', 'HONEYWELL', 'KIRLOSKAR', 'LEGRAND', 'POLYCAB', 'FINOLEX', 'BAJAJ', 'ALSTOM'];

export async function collectGemBids(options = {}) {
  const { queries = [''], limit = 100, headless = true, timeoutMs = 90000 } = options;
  const browser = await chromium.launch({ headless });
  const context = await browser.newContext({
    viewport: { width: 1440, height: 1000 },
    userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/126 Safari/537.36'
  });

  const seenJsonPayloads = [];
  const page = await context.newPage();
  page.on('response', async (response) => {
    const contentType = response.headers()['content-type'] || '';
    if (!contentType.includes('json')) return;
    try {
      seenJsonPayloads.push({ url: response.url(), json: await response.json() });
    } catch {
      // Some GeM responses advertise JSON but return blocked or empty bodies.
    }
  });

  const all = [];
  const errors = [];
  try {
    for (const query of queries) {
      const result = await collectForQuery(page, query, { limit, timeoutMs });
      all.push(...result.candidates);
      errors.push(...result.errors);
    }
    all.push(...extractCandidatesFromNetwork(seenJsonPayloads));
  } finally {
    await browser.close();
  }

  return {
    candidates: dedupeCandidates(all).slice(0, limit),
    errors,
    source: GEM_ALL_BIDS_URL
  };
}

async function collectForQuery(page, query, { limit, timeoutMs }) {
  const errors = [];
  await page.goto(GEM_ALL_BIDS_URL, { waitUntil: 'domcontentloaded', timeout: timeoutMs });
  await dismissPopups(page);

  if (query) {
    await typeIntoSearch(page, query).catch((err) => {
      errors.push(`Could not use GeM search box for "${query}": ${err.message}`);
    });
  }

  await page.waitForLoadState('networkidle', { timeout: 30000 }).catch(() => {});
  await autoScroll(page, 5);

  const text = await page.locator('body').innerText({ timeout: 15000 });
  const candidates = extractCandidatesFromText(text, { query, sourceUrl: page.url() });
  if (!candidates.length && looksBlocked(text)) errors.push('GeM returned a blocking page, CAPTCHA, or unavailable listing.');
  return { candidates: candidates.slice(0, limit), errors };
}

async function typeIntoSearch(page, query) {
  const selectors = ['input[type="search"]', 'input[placeholder*="Search" i]', 'input[name*="search" i]', 'input[id*="search" i]', 'input[type="text"]'];
  for (const selector of selectors) {
    const input = page.locator(selector).first();
    if (!(await input.count())) continue;
    await input.fill(query, { timeout: 5000 });
    await input.press('Enter');
    return;
  }
  throw new Error('no search input found');
}

async function dismissPopups(page) {
  for (const label of ['OK', 'Close', 'Cancel']) {
    const button = page.getByText(label, { exact: true }).first();
    if (await button.count()) await button.click({ timeout: 1000 }).catch(() => {});
  }
}

async function autoScroll(page, turns) {
  for (let i = 0; i < turns; i += 1) {
    await page.mouse.wheel(0, 1400);
    await page.waitForTimeout(700);
  }
}

function extractCandidatesFromText(text, meta = {}) {
  const matches = [...text.matchAll(BID_NUMBER_RE)];
  return matches.map((match, index) => {
    const start = Math.max(0, match.index - 700);
    const end = matches[index + 1]?.index ?? Math.min(text.length, match.index + 1600);
    const block = normalizeWhitespace(text.slice(start, end));
    return buildCandidate(match[0], block, meta);
  });
}

function extractCandidatesFromNetwork(payloads) {
  const candidates = [];
  for (const payload of payloads) {
    candidates.push(...extractCandidatesFromText(JSON.stringify(payload.json), { sourceUrl: payload.url, sourceType: 'network-json' }));
  }
  return candidates;
}

function buildCandidate(bidNumber, rawBlock, meta = {}) {
  return {
    bidNumber,
    organisation: pickField(rawBlock, ['Organisation Name', 'Organization Name', 'Buyer', 'Department Name', 'Ministry']),
    item: pickField(rawBlock, ['Item Category', 'Items', 'BOQ Title', 'Description', 'Category']),
    quantity: pickField(rawBlock, ['Total Quantity', 'Quantity', 'Qty']),
    bidEnd: pickField(rawBlock, ['Bid End Date/Time', 'Bid End Date', 'End Date', 'Closing Date']),
    emd: pickField(rawBlock, ['EMD', 'Earnest Money']),
    brandLock: detectBrandLock(rawBlock),
    query: meta.query || '',
    sourceUrl: meta.sourceUrl || GEM_ALL_BIDS_URL,
    sourceType: meta.sourceType || 'rendered-page',
    rawBlock: rawBlock.slice(0, 1500)
  };
}

function pickField(text, labels) {
  for (const label of labels) {
    const escaped = label.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const match = text.match(new RegExp(`${escaped}\\s*[:\\-]?\\s*([^|\\n]{2,160})`, 'i'));
    if (match?.[1]) return match[1].trim();
  }
  return '';
}

function detectBrandLock(text) {
  const found = BRAND_WORDS.filter((brand) => new RegExp(`\\b${brand.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i').test(text));
  const makeClause = /\b(make|brand|oem)\b\s*[:\-]/i.test(text);
  if (!found.length && !makeClause) return '';
  return `Y?${found.length ? ` - possible mention: ${found.join('/')}` : ' - possible make/brand clause'}`;
}

function dedupeCandidates(items) {
  const byBid = new Map();
  for (const item of items) {
    const key = String(item.bidNumber || '').toUpperCase();
    if (key) byBid.set(key, { ...(byBid.get(key) || {}), ...item });
  }
  return [...byBid.values()];
}

function normalizeWhitespace(value) {
  return String(value || '').replace(/\s+/g, ' ').trim();
}

function looksBlocked(text) {
  return /captcha|access denied|forbidden|please wait|temporarily unavailable/i.test(text);
}
