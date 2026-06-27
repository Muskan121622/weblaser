const fs = require('fs');
let code = fs.readFileSync('scrape_participated.js', 'utf-8');
code = code.replace(/tablesInfo: \[\]/g, 'tablesInfo: [], id: gemId, timestamp: new Date().toISOString()');
fs.writeFileSync('scrape_participated.js', code);
console.log('Fixed scrape_participated.js');
