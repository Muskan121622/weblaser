const fs = require('fs');
const path = require('path');
let xlsx;
try { xlsx = require('xlsx'); } catch (e) {
  console.error('xlsx not found. Run: npm install xlsx');
  process.exit(1);
}

const argv = process.argv.slice(2);
if (!argv[0]){
  console.error('Usage: node import_keywords.js <excel-file.xlsx> [sheetName]');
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

// Convert sheet to JSON (array of rows)
const rows = xlsx.utils.sheet_to_json(sheet, { header: 1, defval: '' });
if (!rows || rows.length === 0){ console.error('No rows in sheet'); process.exit(1); }

// Heuristic: first row contains column headers; each column below contains keywords for that header
const headers = rows[0].map(h => (h || '').toString().trim()).filter(Boolean);
if (!headers.length){ console.error('No headers found in first row'); process.exit(1); }

const cols = {};
for (let c = 0; c < headers.length; c++){
  const key = headers[c] || `COLUMN_${c+1}`;
  cols[key] = [];
  for (let r = 1; r < rows.length; r++){
    const cell = rows[r][c];
    if (!cell) continue;
    const v = String(cell).trim();
    if (!v) continue;
    // split by commas or semicolon if multiple keywords in a cell
    const parts = v.split(/[,;]\s*/).map(s => s.trim()).filter(Boolean);
    for (const p of parts) cols[key].push(p);
  }
  // unique and uppercase
  cols[key] = Array.from(new Set(cols[key].map(s => s.toUpperCase())));
}

// Load existing keywords.json
const kwFile = path.join(__dirname, 'keywords.json');
let existing = { columns: {} };
if (fs.existsSync(kwFile)){
  try{ existing = JSON.parse(fs.readFileSync(kwFile, 'utf8')); }catch(e){ console.error('Failed to parse keywords.json', e); process.exit(1); }
}

// Merge: for each column, append unique keywords
for (const h of Object.keys(cols)){
  const list = cols[h];
  existing.columns = existing.columns || {};
  const cur = Array.isArray(existing.columns[h]) ? existing.columns[h].map(s=>s.toString().toUpperCase()) : [];
  const merged = Array.from(new Set([...cur, ...list]));
  existing.columns[h] = merged;
}

fs.writeFileSync(kwFile, JSON.stringify(existing, null, 2), 'utf8');
console.log('Updated keywords.json with columns:', Object.keys(cols).join(', '));
console.log('Wrote ->', kwFile);
