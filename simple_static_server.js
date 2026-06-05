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
