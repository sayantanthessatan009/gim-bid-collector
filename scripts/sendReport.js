// scripts/sendReport.js
// Sends the latest gem-candidates.csv to a fixed recipient via Gmail SMTP.
// Designed to be called from the GitHub Action (or locally) after `npm run export`.

import { promises as fs } from 'node:fs';
import path from 'node:path';
import nodemailer from 'nodemailer';

const TO = 'precision.spares@yahoo.co.in';
const FROM = 'sayantanacharya7776969@gmail.com';
const CSV_PATH = path.resolve('gem-candidates.csv');
const RUNS_PATH = path.resolve('data/gem-collector-runs.json');

function nowIstParts() {
  // Return date/time in Asia/Kolkata (IST, UTC+05:30) regardless of the runner's TZ.
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', hour12: false
  }).formatToParts(new Date());
  const get = (t) => parts.find((p) => p.type === t)?.value || '';
  return {
    date: `${get('year')}-${get('month')}-${get('day')}`,
    time: `${get('hour')}:${get('minute')}`,
    day: new Intl.DateTimeFormat('en-IN', { timeZone: 'Asia/Kolkata', weekday: 'long' }).format(new Date())
  };
}

function buildSubject({ date, time, total, newToday }) {
  return `PSMC GeM Bid Report — ${date} ${time} IST | ${total} active, ${newToday} new today`;
}

function buildBody({ date, day, time, total, newToday, topItems, runSummary, signatureLines }) {
  const itemLines = topItems.length
    ? topItems.map((c, i) => `  ${i + 1}. ${c.bidNumber} — ${c.item || 'Item TBD'} (Qty: ${c.quantity || '—'}, End: ${c.bidEnd || '—'})`).join('\n')
    : '  (no candidates collected)';

  return [
    `Good morning,`,
    ``,
    `Please find attached the latest PSMC GeM bid candidate report.`,
    ``,
    `Run summary`,
    `------------`,
    `  Date / Day       : ${date} (${day})`,
    `  Generated at     : ${time} IST (08:00 IST daily automation)`,
    `  Active candidates: ${total}`,
    `  New since last   : ${newToday}`,
    `  Last run status  : ${runSummary.status}${runSummary.errors.length ? ` (${runSummary.errors.length} issue(s))` : ''}`,
    ``,
    `Top ${Math.min(topItems.length, 5)} candidates this run`,
    `---------------------------------`,
    itemLines,
    ``,
    `The full dataset is in the attached CSV. Rows are de-duplicated by Bid Number;`,
    `each row carries the raw block captured from the GeM listing for eligibility review.`,
    ``,
    `— ${signatureLines}`
  ].join('\n');
}

async function readRunsSummary() {
  try {
    const raw = await fs.readFile(RUNS_PATH, 'utf8');
    const runs = JSON.parse(raw);
    const latest = runs[0] || {};
    return {
      status: latest.status || 'unknown',
      found: latest.found ?? 0,
      errors: Array.isArray(latest.errors) ? latest.errors : []
    };
  } catch {
    return { status: 'unknown', found: 0, errors: [] };
  }
}

async function main() {
  // 1. Load the CSV that `npm run export` produced in the workflow.
  const csv = await fs.readFile(CSV_PATH, 'utf8');

  // 2. Parse the CSV to compute the run summary without re-running collection.
  const lines = csv.split('\n').filter(Boolean);
  const total = Math.max(0, lines.length - 1); // minus header

  // "New today" = unique bid numbers whose row was emitted today.
  // exporters.js writes today's date in the first column, so we count by it.
  const { date, time, day } = nowIstParts();
  const newToday = lines.slice(1).filter((line) => line.startsWith(date)).length;

  // 3. Pull the top items out of the CSV for the email body.
  const topItems = [];
  for (const line of lines.slice(1, 6)) {
    // Simple CSV cell split (rows are well-formed by toCsv; quoted commas are rare in top items).
    const cells = parseCsvLine(line);
    topItems.push({
      bidNumber: cells[1],
      item: cells[3],
      quantity: cells[5],
      bidEnd: cells[4]
    });
  }

  // 4. Read the latest collector run record.
  const runSummary = await readRunsSummary();

  // 5. Compose subject + body.
  const subject = buildSubject({ date, time, total, newToday });
  const signature = `Sayantan Acharya | PSMC Precision Spares | sayantanacharya7776969@gmail.com`;
  const body = buildBody({
    date, day, time,
    total, newToday, topItems, runSummary,
    signatureLines: signature
  });

  // 6. Build the transporter from env. GMAIL_APP_PASSWORD is the 16-char app password.
  const user = process.env.GMAIL_USER || FROM;
  const pass = process.env.GMAIL_APP_PASSWORD;
  if (!pass) {
    throw new Error(
      'GMAIL_APP_PASSWORD is not set. Add it as a GitHub Actions secret (or env var locally).'
    );
  }

  const transporter = nodemailer.createTransport({
    service: 'gmail',
    auth: { user, pass }
  });

  const stamp = date.replace(/-/g, '');
  const attachmentName = `psmc-gem-bids_${stamp}.csv`;

  const info = await transporter.sendMail({
    from: `"PSMC GeM Automation" <${user}>`,
    to: TO,
    subject,
    text: body,
    attachments: [
      {
        filename: attachmentName,
        content: csv,
        contentType: 'text/csv; charset=utf-8'
      }
    ]
  });

  console.log(`Email sent: ${info.messageId}`);
  console.log(`To: ${TO}`);
  console.log(`Subject: ${subject}`);
}

// Minimal CSV line parser that respects double-quoted cells with "" escapes.
function parseCsvLine(line) {
  const cells = [];
  let cur = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (inQuotes) {
      if (ch === '"' && line[i + 1] === '"') { cur += '"'; i += 1; }
      else if (ch === '"') { inQuotes = false; }
      else { cur += ch; }
    } else {
      if (ch === ',') { cells.push(cur); cur = ''; }
      else if (ch === '"' && cur === '') { inQuotes = true; }
      else { cur += ch; }
    }
  }
  cells.push(cur);
  return cells;
}

main().catch((err) => {
  console.error('sendReport failed:', err.message);
  process.exit(1);
});
