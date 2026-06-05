const fs = require('fs');
const fetch = require('node-fetch');
(async ()=>{
  try{
    const env = fs.readFileSync('.env','utf8');
    const m = env.match(/VITE_CAPTCHA\s*=\s*([A-Za-z0-9]+)/);
    const key = m ? m[1] : null;
    console.log('using key', key && (key.slice(0,8) + '...'));
    const base64 = fs.readFileSync('./last_cleaned_captcha.png', {encoding:'base64'});
    for (const type of ['ImageToTextTask','ImageToTextTaskM1']){
      console.log('trying', type);
      const body = JSON.stringify({ clientKey: key, task: { type: type, body: base64 } });
      const res = await fetch('https://api.yescaptcha.com/createTask', { method: 'POST', headers: {'Content-Type':'application/json'}, body});
      const txt = await res.text();
      console.log('resp', txt);
    }
  }catch(e){ console.error(e); process.exit(1);} 
})();
