# PSMC GeM Bid Collector

This replaces browser-only GeM feed scraping with a small local collector.

The old standalone tracker can only parse pasted text or files. It cannot reliably fetch GeM directly because a local HTML page is blocked by CORS and cannot render/paginate GeM's dynamic pages safely. This project moves retrieval into a local Node service that uses Playwright to load GeM like a normal browser, extracts candidates, stores normalized records, and exports CSV for the existing tracker.

## Install

Install Node.js 20+ first, then run:

```powershell
npm install
npx playwright install chromium
```

## Run

```powershell
npm start
```

Open `http://localhost:8787`.

## CLI

```powershell
npm run collect -- --query motor --query bearing --limit 80
npm run export -- --out .\gem-candidates.csv
npm run send-report                         # emails the CSV via Gmail SMTP
```

Runtime data is stored under `data/`.

## Daily email automation (GitHub Actions)

`.github/workflows/gem-bid-daily.yml` runs every day at **08:00 IST** (02:30 UTC),
executes `npm run collect` against GeM, exports the CSV, and emails it to
`precision.spares@yahoo.co.in` from `sayantanacharya7776969@gmail.com` with the
latest `gem-candidates.csv` attached. Each email has an up-to-date subject
(`PSMC GeM Bid Report — YYYY-MM-DD HH:MM IST | N active, M new today`) and a
signature footer that doubles as the run metadata.

### One-time setup

1. **GitHub → Settings → Secrets and variables → Actions** and add a single secret:
   - `GMAIL_APP_PASSWORD` — a 16-character Gmail App Password (the
     `sayantanacharya7776969@gmail.com` account must have 2-Step Verification
     enabled; generate the app password at
     <https://myaccount.google.com/apppasswords>).
2. Commit and push to `main`. The workflow runs on schedule; you can also
   trigger it manually from the Actions tab via **Run workflow**.
3. The CSV is also saved as a workflow artifact for 30 days in case the
   email delivery needs to be re-sent.

### Local dry-run

```powershell
$env:GMAIL_APP_PASSWORD = 'xxxx xxxx xxxx xxxx'
npm run collect -- --query motor --limit 100
npm run export  -- --out gem-candidates.csv
npm run send-report
```

