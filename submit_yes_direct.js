const fetch = require('node-fetch');
const fs = require('fs');
(async ()=>{
  try{
    const env = fs.readFileSync('.env','utf8');
    const m = env.match(/VITE_CAPTCHA\s*=\s*([A-Za-z0-9]+)/);
    const key = m ? m[1] : null;
    if (!key) { console.error('No VITE_CAPTCHA key found in .env'); process.exit(1); }
    console.log('Using key:', key.slice(0,8)+'...');

    const base64 = `iVBORw0KGgoAAAANSUhEUgAAAMkAAAAuCAYAAACChz0/AAADM0lEQVR42u2cTU7EMAyFcwGOyqGQ
WHIU7mQ0gsUwamfq5NnPbl+k7ihNbH/+SyZjTA2z30dDQ+PqkNjGo6Gh8QSQi4PSwTkqyxEkpzRA
5P8VJBUAkQLgcpFhd/V6gmRfhnIegkSQ8CFRdOmcVlQBnQmuINFoEQ1fGOi/d50G/dJAHZCcx9iR
XiHTwzELbJt8or5fFBKKjgz0hBl3ZQFcCBJ6kd1RN25IbCJkRuenIQtXJDmV8wiFZCxCElzE7S3E
lbczPHlUbl4RkpnvJES2Kfu1CGOPVAAiyo1rQVKitu3SbXO/u+INrIh3OrNBVIWkc0t66j3PS4yc
Pzr0ko2Cnd62dxieeRgKkqPdkyFIykDCLNZH8v7IrJ0sy8jbAx89IOniPd17FZ7ODtqJPIMkQ38o
SBAfNksMsReCZMswpyABtFyXIWFEtBk7gc3rKCRDkKSngF75RMlxJu07XaPhlccatSBJy4U7FquZ
kDA2EWm6Yy2yGySBctpcEyUHD0j7KrSL6S22rp66GyQsuSLSviT92tJ3gWdbOrRYu0EClU8WJBRv
HrB286RUkd2RFpB8vb1boflVhoSa9ix+b/fvgJCUyx2h874D5VnnL6PTVRWSlNQncJ5wSBjHnem1
1A2UP1gECVY/FaKuIEF2dR5AUbpVExITJERIHkCJjhyCJGd+gmQE7A88FPRVIUmRRTFIoOutWLij
FplylP+uTqmYbkW3p6tEtazu2eELyUYjUPbWB08VEkHpDknVfSR4dMkI5UhQLBgS2yjoAT/tXT6W
krHRuZj+zXYHYUd2QiFh306yorwQSB7Sr0xIvCdxGZdjeC/z8Moudf+FCIn7DtrZ4yFhkGCKeleq
SLxmaWle2XYLnVtFSAbXGPyQYEFpAckY3NO/V4EEqozMwnl3DgEFPdAQwn5e0On62dB5MiGp0Dk6
bBRBbWKAsnWD++CS21L4oZ4PDEqQRxQ4SaCYIIkHRZDE27IGAxIgKFV/R15dxZ4OqsbR8fn9YbcH
DcpxWNz7JQ0iCSti3X+XdgO/YMFHFUGSMAdBUhmW5AOSqklUk+TDggCGcJpYkEiQPaNLrahybXv5
Aa3Py79huwCMAAAAAElFTkSuQmCC`;

    const createUrl = 'https://api.yescaptcha.com/createTask';
    const getUrl = 'https://api.yescaptcha.com/getTaskResult';
    const taskType = 'ImageToTextTaskM1'; // higher-accuracy async type

    console.log('Submitting createTask...');
    const createRes = await fetch(createUrl, { method: 'POST', headers: {'Content-Type':'application/json'}, body: JSON.stringify({ clientKey: key, task: { type: taskType, body: base64 } }) });
    const createJson = await createRes.json().catch(()=>null);
    console.log('createTask response:', createJson);
    if (!createJson) { console.error('No JSON from createTask'); process.exit(1); }
    if (createJson.errorId && createJson.errorId !== 0){ console.error('createTask error:', createJson); process.exit(1); }
    const taskId = createJson.taskId || createJson.request || createJson.task_id;
    if (!taskId){ console.error('No taskId returned'); process.exit(1); }
    console.log('TaskId:', taskId, ' polling for result...');

    const start = Date.now();
    while (Date.now() - start < 120000){
      await new Promise(r=>setTimeout(r,3000));
      const pollRes = await fetch(getUrl, { method: 'POST', headers: {'Content-Type':'application/json'}, body: JSON.stringify({ clientKey: key, taskId: taskId }) });
      const pollJson = await pollRes.json().catch(()=>null);
      console.log('poll:', pollJson);
      if (!pollJson) continue;
      if (pollJson.status === 'ready' && pollJson.solution){
        console.log('Solved:', pollJson.solution);
        process.exit(0);
      }
      if (pollJson.errorId && pollJson.errorId !== 0){
        console.error('Error polling:', pollJson);
        process.exit(1);
      }
    }
    console.error('Timed out waiting for solution');
    process.exit(1);
  }catch(e){ console.error('Exception',e); process.exit(1);} 
})();
