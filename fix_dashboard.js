const fs = require('fs');
let html = fs.readFileSync('detailed_dashboard_v2.html', 'utf-8');

html = html.replace('let excelParticipatedIds = new Set();', 'let excelParticipatedIds = new Map();');

html = html.replace(
  /excelParticipatedIds\.add\(tid\.toLowerCase\(\)\);/g,
  \excelParticipatedIds.set(tid.toLowerCase(), {
              title: String(r['Name of Work / Item Description?'] || r['Item Description'] || r['Name of Work'] || ''),
              org: String(r['Name of the Client?'] || r['Client'] || ''),
              keyword: String(r['Keyword'] || ''),
              sourceSheet: sheetName,
              submittedDate: String(r['Submitted Date'] || '')
            });\
);

const injection = \      // Step C.5: Inject any Excel Participated IDs that are completely missing
      excelParticipatedIds.forEach((data, idLow) => {
        if (!mergedMap.has(idLow)) {
          mergedMap.set(idLow, {
            id: idLow.toUpperCase(),
            portal: getPortalDomain(idLow),
            title: data.title || 'Pending Scrape / Blocked',
            org: data.org,
            status: 'Pending Scrape / Blocked by Firewall',
            keyword: data.keyword,
            submittedDate: data.submittedDate,
            sourceSheet: data.sourceSheet,
            bidsText: '',
            financialText: '',
            awardedText: '',
            contractText: '',
            hasPdfData: false
          });
        }
      });
      // Step C: Populate from tender_details.json (fallback status)\;
html = html.replace('// Step C: Populate from tender_details.json (fallback status)', injection);

// Date sorting logic
const sortLogic = \
  // Sort by Submitted Date descending
  allTenders.sort((a, b) => {
    const parseDate = d => {
      if (!d) return 0;
      const parts = d.split('-');
      if (parts.length === 3) {
        const months = {jan:0,feb:1,mar:2,apr:3,may:4,jun:5,jul:6,aug:7,sep:8,oct:9,nov:10,dec:11};
        const day = parseInt(parts[0]);
        const month = months[parts[1].toLowerCase().substring(0,3)];
        let year = parseInt(parts[2]);
        if (year < 100) year += 2000;
        return new Date(year, month, day).getTime();
      }
      return new Date(d).getTime() || 0;
    };
    return parseDate(b.submittedDate) - parseDate(a.submittedDate);
  });
  
  updateDashboard();\;
html = html.replace('updateDashboard();', sortLogic);

fs.writeFileSync('detailed_dashboard_v2.html', html);
console.log('Fixed dashboard!');
