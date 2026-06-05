const fs = require('fs');
const fetch = require('node-fetch');
(async ()=>{
  const env = fs.readFileSync('.env','utf8');
  const m = env.match(/VITE_CAPTCHA\s*=\s*([A-Za-z0-9]+)/);
  const key = m ? m[1] : null;
  const ids = ['a0dde0d2-5e63-11f1-930c-525400f34fdb','a1a57110-5e63-11f1-b419-525400a79520'];
  for (const id of ids){
    console.log('polling',id);
    const start = Date.now();
    while (Date.now()-start < 120000){
      const body = JSON.stringify({ clientKey: key, taskId: id });
      const res = await fetch('https://api.yescaptcha.com/getTaskResult', { method: 'POST', headers:{'Content-Type':'application/json'}, body});
      const txt = await res.text();
      console.log(' ->',txt);
      const pj = JSON.parse(txt);
      if (pj.status === 'ready') break;
      await new Promise(r=>setTimeout(r,3000));
    }
  }
})();
