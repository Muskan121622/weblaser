const http = require('http');
const fs = require('fs');
const path = require('path');
const url = require('url');

const port = Number(process.argv[2] || process.env.PORT || 8081);
const bind = process.env.BIND || '0.0.0.0';
const root = process.cwd();

const MIME = {
  '.html':'text/html', '.htm':'text/html', '.js':'application/javascript', '.css':'text/css', '.json':'application/json',
  '.png':'image/png', '.jpg':'image/jpeg', '.jpeg':'image/jpeg', '.gif':'image/gif', '.svg':'image/svg+xml', '.pdf':'application/pdf',
  '.txt':'text/plain', '.csv':'text/csv', '.xml':'application/xml', '.xlsx':'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
};

function send404(res){ res.statusCode = 404; res.end('Not found'); }

const server = http.createServer((req,res)=>{
  try{
    const parsed = url.parse(req.url);
    let pathname = decodeURIComponent(parsed.pathname || '/');

    // POST handler for manual overrides
    if (req.method === 'POST' && pathname === '/api/save-override') {
      let body = '';
      req.on('data', chunk => { body += chunk; });
      req.on('end', () => {
        try {
          const data = JSON.parse(body);
          const { id, status, keyword } = data;
          if (!id) {
            res.statusCode = 400;
            res.setHeader('Content-Type', 'application/json');
            return res.end(JSON.stringify({ error: 'Missing tender ID' }));
          }
          
          // 1. Update user_overrides.json
          const overridesPath = path.join(root, 'user_overrides.json');
          let overrides = {};
          if (fs.existsSync(overridesPath)) {
            try { overrides = JSON.parse(fs.readFileSync(overridesPath, 'utf8')); } catch(e) {}
          }
          
          if (!status && !keyword) {
            delete overrides[id];
          } else {
            overrides[id] = { status: status || '', keyword: keyword || '' };
          }
          fs.writeFileSync(overridesPath, JSON.stringify(overrides, null, 4));
          
          // 2. Update scraped_tenders.json for consistency
          const scrapedJsonPath = path.join(root, 'scraped_tenders.json');
          if (fs.existsSync(scrapedJsonPath)) {
            try {
              let scraped = JSON.parse(fs.readFileSync(scrapedJsonPath, 'utf8'));
              let modified = false;
              scraped.forEach(t => {
                const tid = t.TenderID || t.tender_id || t.tenderId || t.id || '';
                if (tid === id) {
                  t.StatusCategory = status || '';
                  t.Keyword = keyword || '';
                  modified = true;
                }
              });
              if (modified) {
                fs.writeFileSync(scrapedJsonPath, JSON.stringify(scraped, null, 4));
              }
            } catch(e) { console.warn('Error updating scraped_tenders.json', e); }
          }
          
          res.setHeader('Content-Type', 'application/json');
          res.end(JSON.stringify({ success: true }));
        } catch (e) {
          res.statusCode = 500;
          res.setHeader('Content-Type', 'application/json');
          res.end(JSON.stringify({ error: e.message }));
        }
      });
      return;
    }

    if (pathname.endsWith('/')) pathname += 'index.html';
    const safePath = path.normalize(path.join(root, pathname));
    if (!safePath.startsWith(root)) return send404(res);
    fs.stat(safePath, (err, stats)=>{
      if (err) return send404(res);
      if (stats.isDirectory()){
        const index = path.join(safePath, 'index.html');
        return fs.readFile(index, (e,d)=>{ if (e) return send404(res); res.setHeader('Content-Type','text/html'); res.end(d); });
      }
      const ext = path.extname(safePath).toLowerCase();
      const ct = MIME[ext] || 'application/octet-stream';
      res.setHeader('Content-Type', ct);
      const stream = fs.createReadStream(safePath);
      stream.on('error', ()=> send404(res));
      stream.pipe(res);
    });
  }catch(e){ send404(res); }
});

server.listen(port, bind, ()=>{
  console.log(`Serving ${root} on http://${bind}:${port}/`);
});
