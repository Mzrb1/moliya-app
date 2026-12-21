'use strict';
const {timingSafeEqual}=require('node:crypto');
const FIELDS=Object.freeze({
  "asosiy": "Asosiy oylik daromad",
  "qoshimcha": "Jami qo‘shimcha daromad",
  "eng_katta_manba": "Bitta eng katta daromad manbai",
  "xarajat": "Jami oylik xarajat",
  "ortiqcha": "O‘zingiz ortiqcha deb belgilagan xarajat",
  "reja": "Rejalashtirilgan jamg‘arma",
  "jamgarma": "Haqiqiy oylik jamg‘arma",
  "qoldiq": "Hozirgi erkin pul qoldig‘i",
  "majburiyat": "Hali to‘lanmagan majburiyat va ajratmalar",
  "kun": "Oy oxirigacha qolgan kunlar",
  "aktiv": "Jami aktivlar qiymati (jamg‘armalar ham shu yerda)",
  "qarz": "Jami qolgan qarz",
  "qarz_tolov": "Oylik qarz to‘lovi",
  "maqsad": "Bitta moliyaviy maqsad summasi",
  "yigilgan": "Shu maqsad uchun yig‘ilgan summa",
  "oylik_jamgarma": "Maqsad uchun o‘rtacha oylik jamg‘arma",
  "zarur": "Zarur oylik xarajat",
  "zaxira": "Favqulodda likvid zaxira",
  "passiv": "Oylik sof passiv daromad"
});
function analyze(cur,prev={}){
  const n=k=>Number.isSafeInteger(cur[k])&&cur[k]>=0?cur[k]:null;
  const p=k=>Number.isSafeInteger(prev[k])&&prev[k]>=0?prev[k]:null;
  const ratio=(a,b)=>a!==null&&b!==null&&b>0?a/b*100:null;
  const sub=(a,b)=>a!==null&&b!==null?a-b:null;
  const growth=(a,b)=>a!==null&&b!==null&&b>0?(a-b)/b*100:null;
  const sum=(a,b)=>a!==null&&b!==null?a+b:null;
  const income=sum(n("asosiy"),n("qoshimcha")), prior=sum(p("asosiy"),p("qoshimcha"));
  const expense=n("xarajat"), saved=n("jamgarma"), assets=n("aktiv"), debt=n("qarz");
  const net=sub(assets,debt), oldNet=sub(p("aktiv"),p("qarz"));
  const ig=growth(income,prior), eg=growth(expense,p("xarajat"));
  const available=sub(n("qoldiq"),n("majburiyat"));
  const remaining=n("maqsad")===null||n("yigilgan")===null?null:Math.max(0,n("maqsad")-n("yigilgan"));
  const months=remaining===0?0:remaining!==null&&n("oylik_jamgarma")>0?Math.ceil(remaining/n("oylik_jamgarma")):null;
  return {income,expense,flow:sub(income,expense),discipline:ratio(saved,n("reja")),
    waste:ratio(n("ortiqcha"),income),dependency:ratio(n("eng_katta_manba"),income),
    lifestyle:sub(eg,ig),daily:available!==null&&n("kun")>0?Math.floor(Math.max(0,available)/n("kun")):null,
    shortfall:available!==null?Math.max(0,-available):null,net,wealthGrowth:sub(net,oldNet),
    extra:ratio(n("qoshimcha"),income),months,remaining,
    reserveMonths:n("zarur")>0&&n("zaxira")!==null?n("zaxira")/n("zarur"):null,
    reserveTarget:n("zarur")!==null?n("zarur")*3:null,
    debtBurden:ratio(n("qarz_tolov"),income),savingRate:ratio(saved,income),
    freedom:ratio(n("passiv"),expense),capital4:expense!==null?expense*12/.04:null,
    incomeGrowth:ig,expenseGrowth:eg};
}
function period(now=new Date()){
 return new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Tashkent',year:'numeric',month:'2-digit'}).formatToParts(now).filter(x=>x.type==='year'||x.type==='month').sort((a,b)=>a.type==='year'?-1:1).map(x=>x.value).join('-');
}
function previous(month){const [y,m]=month.split('-').map(Number);return m===1?String(y-1)+'-12':y+'-'+String(m-1).padStart(2,'0');}
function validMonth(m){return /^20\d{2}-(0[1-9]|1[0-2])$/.test(m)&&m<=period();}
function same(a,b){if(typeof a!=='string'||typeof b!=='string')return false;const x=Buffer.from(a),y=Buffer.from(b);return x.length===y.length&&timingSafeEqual(x,y);}
function normalizedDb(s){const u=new URL(s.replace(/^libsql:/,'https:'));return u.hostname.toLowerCase()+u.pathname.replace(/\/$/,'');}
function config(env){
 if(env.ME_MENTOR_ENABLED!=='true')return null;
 const token=env.ME_MENTOR_BOT_TOKEN,secret=env.ME_MENTOR_WEBHOOK_SECRET,url=env.ME_MENTOR_TURSO_URL,auth=env.ME_MENTOR_TURSO_TOKEN;
 if(!token||!secret||!url||!auth||!env.BOT_TOKEN||!env.TELEGRAM_WEBHOOK_SECRET||!env.TURSO_DATABASE_URL||!env.TURSO_AUTH_TOKEN)throw Error('Mentor isolation config missing');
 if(!/^\d+:[A-Za-z0-9_-]+$/.test(token)||!/^[A-Za-z0-9_-]{32,256}$/.test(secret)||token===env.BOT_TOKEN||token.split(':')[0]===env.BOT_TOKEN.split(':')[0]||secret===env.TELEGRAM_WEBHOOK_SECRET||normalizedDb(url)===normalizedDb(env.TURSO_DATABASE_URL)||auth===env.TURSO_AUTH_TOKEN)throw Error('Mentor requires independent bot and database');
 if(!/^(libsql|https):\/\//.test(url))throw Error('Mentor requires remote database');
 return {token,secret,url,auth};
}
const fmt=(x,s=' so‘m')=>x===null?'ma’lumot yetarli emas':new Intl.NumberFormat('uz-UZ',{maximumFractionDigits:1}).format(x)+s;
const MENU={keyboard:[[{text:'📊 Tahlil'},{text:'📝 Ma’lumot kiritish'}],[{text:'📚 Darslar'},{text:'🧮 Formulalar'}],[{text:'🛡 Xavfsizlik'},{text:'🎯 Maqsad'}]],resize_keyboard:true};
const GUIDE='Ma’lumotlar oylik va faqat sizning hisobingizga tegishli.\n/sozla asosiy 5000000\n/sozla qoshimcha 0\n/sozla xarajat 3500000\n/sozla 2026-11 xarajat 3000000 (oldingi oy)\n/qiymatlar — kiritilgan qiymatlar.\n0 — haqiqatan nol bo‘lsa; kiritilmagan qiymat nol emas.\nOldingi oy qoldig‘i daromadga kiritilmaydi.\n\n'+Object.entries(FIELDS).map(([k,v])=>k+' — '+v).join('\n');
const LESSON='1. Pul nazorati: kirim va chiqimlaringizni yozing.\n2. Jamg‘arma: reja va haqiqiy ajratmani farqlang.\n3. Xavfsizlik: likvid zaxira va qarzlarni hisoblang.\n4. Daromad: manbalar ulushini kuzating.\n5. Maqsad: aniq summa va oylik ajratma belgilang.\n6. Kapital: daromad, inflyatsiya va xavfni ajrating.\nBu umumiy ta’lim, individual investitsiya tavsiyasi emas.';
const FORMULAS='1. Intizom = jamg‘arma/reja × 100%.\n2. Ortiqcha xarajat = ortiqcha/daromad × 100%.\n3. Qaramlik = eng katta manba/daromad × 100%.\n4. Turmush tarzi = xarajat o‘sishi − daromad o‘sishi.\n5. Kunlik limit = (qoldiq − majburiyat)/kun.\n6. Sof boylik = aktiv − qarz; o‘sish = joriy − oldingi.\n7. Qo‘shimcha ulush = qo‘shimcha/daromad × 100%.\n8. Maqsad muddati = qolgan summa/o‘rtacha oylik ajratma.\n9. Zaxira muddati = zaxira/zarur xarajat.\n10. Qarz yuki = oylik qarz to‘lovi/daromad × 100%.\n11. Jamg‘arma ulushi = jamg‘arma/daromad × 100%.\n12. Moliyaviy erkinlik = passiv daromad/xarajat × 100%.\n13. 4% modeli = yillik xarajat/0.04 (nazariy, kafolat emas).';
function createMentor(env=process.env,clientFactory){
 let cfg;try{cfg=config(env);}catch(e){console.warn('Me Mentor disabled: invalid isolation configuration');}
 let db, ready;
 async function init(){
  if(!ready)ready=(async()=>{db=(clientFactory||require('@libsql/client').createClient)({url:cfg.url,authToken:cfg.auth});
  await db.execute('CREATE TABLE IF NOT EXISTS mentor_values (uid TEXT NOT NULL, month TEXT NOT NULL, field TEXT NOT NULL, value INTEGER NOT NULL, update_id INTEGER NOT NULL, PRIMARY KEY(uid,month,field))');})().catch(e=>{ready=null;throw e;});
  return ready;
 }
 async function api(method,body){const r=await fetch('https://api.telegram.org/bot'+cfg.token+'/'+method,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(body),signal:AbortSignal.timeout(8000)});const j=await r.json();if(!r.ok||!j.ok)throw Error('Mentor Telegram API failure');return j.result;}
 async function read(uid,month){const r=await db.execute({sql:'SELECT field,value FROM mentor_values WHERE uid=? AND month=?',args:[uid,month]});return Object.fromEntries(r.rows.map(x=>[x.field,Number(x.value)]));}
 async function handle(update){
  const m=update.message;if(!m||m.chat?.type!=='private'||m.from?.id!==m.chat?.id||!Number.isSafeInteger(m.from.id)||!Number.isSafeInteger(update.update_id))return;
  const uid=String(m.from.id),msg=String(m.text||'').trim(), parts=msg.split(/\s+/), command=parts[0].split('@')[0], current=period();
  const send=text=>api('sendMessage',{chat_id:m.chat.id,text,reply_markup:MENU});
  if(command==='/start')return send('ME MENTOR — moliyaviy murabbiy.\nMe Notesdan alohida hisob.\nBoshlash uchun Ma’lumot kiritish tugmasini bosing. Ma’lumotlar Telegram orqali yuboriladi; parol yoki karta raqamini yubormang.');
  if(command==='/help'||msg==='📝 Ma’lumot kiritish')return send(GUIDE);
  if(command==='/dars'||msg==='📚 Darslar')return send(LESSON);
  if(command==='/formula'||msg==='🧮 Formulalar')return send(FORMULAS);
  if(command==='/sozla'){
   const explicit=parts.length===4,month=explicit?parts[1]:current,key=parts[explicit?2:1],raw=parts[explicit?3:2],value=Number(raw);
   if(![3,4].includes(parts.length)||!validMonth(month)||!Object.hasOwn(FIELDS,key)||!/^\d{1,13}$/.test(raw||'')||!Number.isSafeInteger(value)||value>1e12||(key==='kun'&&value>31))return send('Noto‘g‘ri qiymat. Misol: /sozla asosiy 5000000. /help — barcha maydonlar.');
   await init();
   const result=await db.execute({sql:'INSERT INTO mentor_values(uid,month,field,value,update_id) VALUES (?,?,?,?,?) ON CONFLICT(uid,month,field) DO UPDATE SET value=excluded.value,update_id=excluded.update_id WHERE excluded.update_id>=mentor_values.update_id',args:[uid,month,key,value,update.update_id]});
   return send(result.rowsAffected?'✅ '+month+': '+FIELDS[key]+' = '+fmt(value,key==='kun'?' kun':' so‘m'):'Eski so‘rov. Yangiroq qiymat saqlandi.');
  }
  if(command==='/qiymatlar'||command==='/hisobot'||command==='/xavfsizlik'||command==='/maqsad'||['📊 Tahlil','🛡 Xavfsizlik','🎯 Maqsad'].includes(msg)){
   const month=command.startsWith('/')&&parts[1]?parts[1]:current;if(!validMonth(month))return send('Oy YYYY-MM formatida bo‘lishi va kelajakda bo‘lmasligi kerak.');
   await init();const c=await read(uid,month),p=await read(uid,previous(month)),a=analyze(c,p);
   if(command==='/qiymatlar')return send(month+' — qiymatlar\n'+Object.entries(FIELDS).map(([k,v])=>v+': '+fmt(c[k]??null,k==='kun'?' kun':' so‘m')).join('\n'));
   if(command==='/xavfsizlik'||msg==='🛡 Xavfsizlik')return send(month+' — xavfsizlik\nZaxira muddati: '+fmt(a.reserveMonths,' oy')+'\n3 oylik zaxira modeli: '+fmt(a.reserveTarget)+'\nQarz yuki: '+fmt(a.debtBurden,'%')+'\nSof boylik: '+fmt(a.net));
   if(command==='/maqsad'||msg==='🎯 Maqsad')return send(month+' — maqsad\nQolgan summa: '+fmt(a.remaining)+'\nTaxminiy muddat: '+fmt(a.months,' oy')+'\nPassiv daromad qoplashi: '+fmt(a.freedom,'%')+'\n4% kapital modeli: '+fmt(a.capital4)+' (kafolat emas)');
   const invalid=(c.ortiqcha!=null&&c.xarajat!=null&&c.ortiqcha>c.xarajat)||(a.income!==null&&c.eng_katta_manba>a.income);
   return send(month+' — shaxsiy tahlil\nDaromad: '+fmt(a.income)+'\nPul oqimi: '+fmt(a.flow)+'\n1. Intizom: '+fmt(a.discipline,'%')+'\n2. Ortiqcha xarajat: '+fmt(a.waste,'%')+'\n3. Qaramlik: '+fmt(a.dependency,'%')+'\n4. Xarajat va daromad o‘sishi farqi: '+fmt(a.lifestyle,' foiz punkt')+'\n5. Kunlik limit: '+fmt(a.daily)+'\nYetishmayotgan pul: '+fmt(a.shortfall)+'\n6. Sof boylik o‘sishi: '+fmt(a.wealthGrowth)+'\n7. Qo‘shimcha ulush: '+fmt(a.extra,'%')+'\n8. Maqsad muddati: '+fmt(a.months,' oy')+'\nJamg‘arma ulushi: '+fmt(a.savingRate,'%')+(invalid?'\n⚠️ Kiritilgan ayrim qiymatlar bir-biriga mos emas. /qiymatlar orqali tekshiring.':'')+'\nJoriy oy hali yakunlanmagan bo‘lsa, oylik o‘sish taqqosi vaqtinchalik.');
  }
  return send('Menyudan foydalaning yoki /help ni bosing.');
 }
 async function route(req,res){
  const end=(status)=>{res.writeHead(status);res.end();};
  if(!cfg)return end(404);
  if(req.method!=='POST')return end(405);
  if(!same(req.headers['x-telegram-bot-api-secret-token'],cfg.secret))return end(403);
  try{let size=0,chunks=[];for await(const part of req){size+=part.length;if(size>64000)return end(413);chunks.push(part);}
   let u;try{u=JSON.parse(Buffer.concat(chunks).toString('utf8'));}catch{return end(400);}
   if(!u||!Number.isSafeInteger(u.update_id))return end(400);
   await handle(u);return end(200);
  }catch{console.error('Me Mentor request failed');return end(503);}
 }
 return {route,enabled:!!cfg};
}
module.exports={createMentor,analyze,config,period,previous};
