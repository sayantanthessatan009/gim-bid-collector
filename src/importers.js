import { parse } from 'csv-parse/sync';
import XLSX from 'xlsx';

const BID_NUMBER_RE = /GEM\/\d{4}\/[A-Z]+\/\d+/i;

export function importCsv(buffer) {
  const rows = parse(buffer, {
    columns: true,
    skip_empty_lines: true,
    bom: true,
    relax_column_count: true
  });
  return rowsToCandidates(rows);
}

export function importWorkbook(buffer) {
  const workbook = XLSX.read(buffer, { type: 'buffer' });
  const sheet = workbook.Sheets[workbook.SheetNames[0]];
  return rowsToCandidates(XLSX.utils.sheet_to_json(sheet, { defval: '' }));
}

function rowsToCandidates(rows) {
  return rows.map((row) => {
    const flat = flattenRow(row);
    const bidNumber = pick(flat, ['bid no', 'bid number', 'bid/rfp no', 'bid/ra no', 'gem bid']) || findBidNumber(flat);
    if (!bidNumber) return null;
    return {
      bidNumber,
      organisation: pick(flat, ['organisation name', 'organization name', 'organisation', 'buyer', 'department name']),
      item: pick(flat, ['item category', 'item', 'description', 'boq title', 'category name']),
      quantity: pick(flat, ['total quantity', 'quantity', 'qty']),
      bidEnd: pick(flat, ['bid end date/time', 'bid end date', 'end date/time', 'closing date']),
      sourceType: 'file-import',
      rawBlock: Object.entries(row).map(([key, value]) => `${key}: ${value}`).join(' | ').slice(0, 1500)
    };
  }).filter(Boolean);
}

function flattenRow(row) {
  const out = {};
  for (const [key, value] of Object.entries(row)) {
    out[String(key || '').trim().toLowerCase()] = String(value || '').trim();
  }
  return out;
}

function pick(row, aliases) {
  for (const alias of aliases) {
    const found = Object.entries(row).find(([key]) => key.includes(alias));
    if (found?.[1]) return found[1];
  }
  return '';
}

function findBidNumber(row) {
  const text = Object.values(row).join(' ');
  return text.match(BID_NUMBER_RE)?.[0] || '';
}
