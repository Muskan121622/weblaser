const fs = require('fs');
const path = require('path');
let xlsx;
try { xlsx = require('xlsx'); } catch (e) {
  console.error('xlsx not found. Run: npm install xlsx');
  process.exit(1);
}

const argv = process.argv.slice(2);
if (!argv[0]){
  console.error('Usage: node import_keywords_auto.js <excel-file.xlsx> [sheetName]');
  process.exit(1);
}

const file = path.resolve(argv[0]);
const sheetName = argv[1] || null;
if (!fs.existsSync(file)){
  console.error('File not found:', file);
  process.exit(1);
}

const wb = xlsx.readFile(file);
const sheet = sheetName ? wb.Sheets[sheetName] : wb.Sheets[wb.SheetNames[0]];
if (!sheet){ console.error('Sheet not found'); process.exit(1); }

const rows = xlsx.utils.sheet_to_json(sheet, { header:1, defval: '' });
if (!rows || rows.length === 0){ console.error('No rows in sheet'); process.exit(1); }

// Detect header row: choose the row index with the most non-empty cells
let bestRow = 0; let bestCount = 0;
for (let r = 0; r < Math.min(rows.length, 10); r++){
  const cnt = rows[r].filter(c=>String(c||'').trim()).length;
  if (cnt > bestCount){ bestCount = cnt; bestRow = r; }
}
if (bestCount < 1){ console.error('Could not detect header row'); process.exit(1); }

const headers = rows[bestRow].map(h => (h||'').toString().trim()).map(h=>h || null);

const cols = {};
for (let c = 0; c < headers.length; c++){
  const key = headers[c] || `COLUMN_${c+1}`;
  cols[key] = [];
  for (let r = bestRow+1; r < rows.length; r++){
    const cell = rows[r][c];
    if (!cell) continue;
    const v = String(cell).trim();
    if (!v) continue;
    const parts = v.split(/[,;]\s*/).map(s => s.trim()).filter(Boolean);
    for (const p of parts) cols[key].push(p.toUpperCase());
  }
  cols[key] = Array.from(new Set(cols[key]));
}

// Load existing keywords.json
const kwFile = path.join(__dirname, 'keywords.json');
let existing = { columns: {} };
if (fs.existsSync(kwFile)){
  try{ existing = JSON.parse(fs.readFileSync(kwFile, 'utf8')); }catch(e){ console.error('Failed to parse keywords.json', e); process.exit(1); }
}

for (const h of Object.keys(cols)){
  const list = cols[h];
  existing.columns = existing.columns || {};
  const cur = Array.isArray(existing.columns[h]) ? existing.columns[h].map(s=>s.toString().toUpperCase()) : [];
  const merged = Array.from(new Set([...cur, ...list]));
  existing.columns[h] = merged;
}

fs.writeFileSync(kwFile, JSON.stringify(existing, null, 2), 'utf8');
console.log('Imported columns:', Object.keys(cols).join(', '));
console.log('Wrote ->', kwFile);
