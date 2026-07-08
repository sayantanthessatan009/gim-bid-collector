export function toCsv(records) {
  const headers = [
    'Date Logged',
    'Bid Number',
    'Organisation',
    'Item Category (short)',
    'Bid End Date',
    'Quantity',
    'EMD Amount',
    'Brand Lock (Y/N + brands)',
    'Verdict',
    'Primary Reason',
    'Docs Needed',
    'Notes'
  ];

  const rows = records.map((record) => [
    new Date().toISOString().slice(0, 10),
    record.bidNumber,
    record.organisation,
    record.item,
    record.bidEnd,
    record.quantity,
    record.emd,
    record.brandLock,
    'NEEDS INFO',
    'Collected from GeM feed - full PDF eligibility screening not yet run.',
    '',
    `Source: ${record.sourceUrl || record.sourceType || ''}\n${record.rawBlock || ''}`
  ]);

  return [headers, ...rows].map((row) => row.map(csvCell).join(',')).join('\n');
}

function csvCell(value) {
  const s = value == null ? '' : String(value);
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}
