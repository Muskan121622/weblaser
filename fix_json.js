const fs = require('fs');
const XLSX = require('xlsx');

const scraped = JSON.parse(fs.readFileSync('scraped_tenders.json', 'utf8'));
const wb = XLSX.readFile('Tender Status Sheet (1).xlsx');

const excelDataMap = {};

['LASER_Master_Tender_List', 'UIC_Master_Tender_List', 'GMD_Master_Tender_List'].forEach(sheet => {
    if (wb.Sheets[sheet]) {
        const rows = XLSX.utils.sheet_to_json(wb.Sheets[sheet], { defval: '', raw: false });
        rows.forEach(r => {
            const text = String(r['Tender No / NIT No with Date'] || '');
            const gepMatch = text.match(/\b(\d{4}_[A-Z0-9]+_\d+_\d+)\b/i);
            const gemMatch = text.match(/\b(GEM\/\d{4}\/[A-Z]\/\d+)\b/i);
            const id = gepMatch ? gepMatch[1] : (gemMatch ? gemMatch[1] : null);
            
            if (id && String(r['Participated'] || '').toLowerCase().includes('yes')) {
                excelDataMap[id] = {
                    submittedDate: String(r['Tender Submited Date'] || '').trim(),
                    sourceSheet: sheet.split('_')[0] // 'LASER', 'UIC', or 'GMD'
                };
            }
        });
    }
});

let updated = 0;
scraped.forEach(s => {
    if (String(s.Keyword || '').toLowerCase().includes('participated')) {
        s.Keyword = 'Participated'; // clean it up
        const data = excelDataMap[s.TenderID];
        if (data) {
            s.SubmittedDate = data.submittedDate;
            s.SourceSheet = data.sourceSheet;
            updated++;
        }
    }
});

fs.writeFileSync('scraped_tenders.json', JSON.stringify(scraped, null, 2));
console.log('Updated ' + updated + ' records with dates and source sheet.');
