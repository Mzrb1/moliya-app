'use strict';
// Dedicated QA only: never accept a production bot token or production database.
const http=require('node:http');
const {randomBytes}=require('node:crypto');
async function start(){
 const token=process.env.BOT_TOKEN;
 if(!token){http.createServer((req,res)=>{res.writeHead(req.url==='/health'?200:503,{'content-type':'application/json','access-control-allow-origin':'https://me-notes-simple-qa.onrender.com','access-control-allow-headers':'Content-Type,X-Telegram-Init-Data','access-control-allow-methods':'GET,POST,OPTIONS'});res.end(JSON.stringify({ok:false,error:'QA bot token is not configured',state:'setup_required'}));}).listen(Number(process.env.PORT||10000),'0.0.0.0');return;}
 const r=await fetch('https://api.telegram.org/bot'+token+'/getMe',{signal:AbortSignal.timeout(12000)});const x=await r.json();
 if(!x.ok||String(x.result?.username||'').toLowerCase()!=='oksalom_bot')throw Error('QA requires @oksalom_bot token; production token rejected');
 // Always use a separate local database. Free Render filesystem is ephemeral.
 process.env.TURSO_DATABASE_URL='file:/tmp/me-notes-isolated-qa.db';
 process.env.TURSO_AUTH_TOKEN='qa-local';
 process.env.TELEGRAM_WEBHOOK_SECRET=process.env.TELEGRAM_WEBHOOK_SECRET||randomBytes(24).toString('hex');
 process.env.AUTO_SET_WEBHOOK='true';
 process.env.PUBLIC_BASE_URL='https://me-notes-simple-qa-api.onrender.com';
 await require('./server.cjs').main();
}
start().catch(()=>{console.error('QA startup failed; check test token and configuration');process.exit(1)});
