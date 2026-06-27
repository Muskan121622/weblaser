const fs = require('fs');
let code = fs.readFileSync('scrape_participated.js', 'utf8');

const searchCode = `        const isTechnicalTable = headersLower.some(h => h.includes('bidder name')) && !headersLower.some(h => h.includes('rank') || h.includes('price') || h.includes('value'));
        const isFinancialTable = headersLower.some(h => h.includes('rank') || h.includes('price') || h.includes('value') || h.includes('quote') || h.includes('offered'));`;

const replaceCode = `        const hasStatus = headersLower.some(h => h.includes('status') || h.includes('evalution') || h.includes('evaluation'));
        const hasRankPrice = headersLower.some(h => h.includes('rank') || h.includes('price') || h.includes('value') || h.includes('quote') || h.includes('offered') || h.includes('total price'));
        
        // A table is technical if it contains a bidder name AND (has a status column OR lacks a rank/price column)
        const isTechnicalTable = headersLower.some(h => h.includes('bidder name') || h.includes('seller name')) && (hasStatus || !hasRankPrice);
        
        // A table is financial if it has rank/price, and does NOT have a status column (status implies technical evaluation)
        const isFinancialTable = hasRankPrice && !hasStatus;`;

if (code.includes(searchCode)) {
    code = code.replace(searchCode, replaceCode);
    fs.writeFileSync('scrape_participated.js', code);
    console.log('Fixed table logic!');
} else {
    console.log('Could not find searchCode');
}
