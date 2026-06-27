const fs = require('fs');
let code = fs.readFileSync('scrape_participated.js', 'utf-8');

const search = "const exactSearch = document.querySelector('input[name=\"exact_search\"][value=\"exact\"]');";
const replace = "const exactSearch = document.querySelector('input[name=\"exact_search\"][value=\"exact\"]');\n            if (exactSearch) { exactSearch.click(); } else if (typeof searchType === 'function') { searchType('exact'); }";

if (code.includes(search)) {
    code = code.replace(search, replace);
    fs.writeFileSync('scrape_participated.js', code);
    console.log('Fixed scrape_participated.js');
} else {
    console.log('Not found in scrape_participated.js');
}
