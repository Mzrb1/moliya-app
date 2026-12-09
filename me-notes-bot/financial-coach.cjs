'use strict';
const F=require('../me-notes-sahifalab/finance-core.js');
const Pro=require('./ai-pro.cjs');
const DAY=86400000;
const offset=(d,n)=>new Date(Date.parse(d+'T12:00:00Z')+n*DAY).toISOString().slice(0,10);
const days=(a,b)=>Math.round((Date.parse(b+'T12:00:00Z')-Date.parse(a+'T12:00:00Z'))/DAY);
const pct=(n,d)=>d>0?Math.round(n/d*1000)/10:null;
const groups=[['Transport',/\b(taksi|taxi|avtobus|benzin|transport)\b/i],['Shirinlik va ichimlik',/\b(kola|cola|fanta|shirinlik|shokolad|muzqaymoq)\b/i],['Ovqatlanish',/\b(kafe|restoran|burger|tushlik|nonushta)\b/i],['Aloqa',/\b(internet|wifi|telefon|tarif)\b/i]];
const flexible=/^(Dam olish|Shaxsiy xarid|Sovg.a|Tug.ilgan kun|Shirinlik va ichimlik|O.yin.kulgi|Transport)$/i;
function coach({rows,categories=[],budgets={},firstDay,today=F.today()}){
 const valid=rows.filter(r=>F.validDay(r.day)&&r.day<=today&&['income','expense'].includes(r.kind)&&Number.isSafeInteger(Number(r.amount))&&Number(r.amount)>0);
 const age=firstDay&&F.validDay(firstDay)?Math.max(0,days(firstDay,today)):0;
 const sum=(from,to)=>{
  const list=valid.filter(r=>r.day>=from&&r.day<=to),map=new Map();let income=0,expense=0;
  for(const r of list){const n=Number(r.amount);if(r.kind==='income')income+=n;else{expense+=n;map.set(String(r.category),(map.get(String(r.category))||0)+n);}}
  return {from,to,income,expense,net:income-expense,savingRate:pct(income-expense,income),count:list.length,activeDays:new Set(list.map(r=>r.day)).size,categories:[...map].map(([name,amount])=>({name,amount,share:pct(amount,expense)})).sort((a,b)=>b.amount-a.amount)};
 };
 // Only completed days; rolling 30-day windows avoid comparing incomplete calendar months.
 const end=offset(today,-1),current=sum(offset(today,-30),end),previous=sum(offset(today,-60),offset(today,-31)),week=sum(offset(today,-7),end);
 const fortnight=sum(offset(today,-15),end);
 const early=age>=15&&fortnight.count>=8&&fortnight.activeDays>=5&&fortnight.expense>0;
 const enough=s=>s.count>=10&&s.activeDays>=7&&s.income>0&&s.expense>0;
 const monthly=age>=30&&enough(current),compare=monthly&&age>=60&&enough(previous);
 const levels=[{day:1,name:'Oddiy moliyaviy hisobot',open:valid.length>0},{day:7,name:'Haftalik xarajatlar tahlili',open:age>=7&&week.activeDays>=2},{day:15,name:'Dastlabki optimallashtirish va tejash',open:early},{day:30,name:'Moliyaviy murabbiy',open:monthly},{day:60,name:'Ikki oyni solishtirish',open:compare},{day:90,name:'Xarajat odatlari tahlili',open:false},{day:180,name:'Uzoq muddatli moliyaviy rejalashtirish',open:false}];
 const periods=Array.from({length:6},(_,i)=>sum(offset(today,-30*(i+1)),offset(today,-30*i-1)));
 levels[5].open=age>=90&&periods.slice(0,3).every(enough);
 levels[6].open=age>=180&&periods.every(enough);
 const advice=[];
 if(monthly){
  const spend=current.categories;
  const candidates=spend.filter(x=>flexible.test(x.name)).slice(0,5);
  for(const x of candidates){const saved=Math.floor(x.amount*.25);if(saved>0)advice.push({kind:'saving',category:x.name,amount:x.amount,percent:25,monthly:saved,annual:saved*12,text:x.name+' xarajatini imkoningiz bo‘lsa 25% kamaytirish ssenariysi. Zarur xarajatlarni qisqartirmang.'});}
  for(const x of spend.slice(0,3))advice.push({kind:'share',category:x.name,amount:x.amount,share:x.share,text:x.name+' jami xarajatning '+x.share+'% ini tashkil qiladi. Bu o‘z-o‘zidan ortiqcha xarajat degani emas.'});
  for(const name of categories.filter(c=>!spend.some(x=>x.name===c)).slice(0,8))advice.push({kind:'unused',category:name,text:name+' bo‘limida 30 kun yozuv yo‘q. Agar kelajakda kerak bo‘lmasa, ixchamlashtirishni ko‘rib chiqing; avtomatik o‘chirilmaydi.'});
  const recent=valid.filter(r=>r.kind==='expense'&&r.day>=current.from&&r.day<=current.to);
  for(const [name,re] of groups){if(categories.includes(name))continue;const matches=recent.filter(r=>re.test(String(r.note||''))&&r.category!==name);
   if(matches.length>=3&&new Set(matches.map(r=>r.day)).size>=2)advice.push({kind:'add',category:name,count:matches.length,text:name+' uchun '+matches.length+' ta takroriy yozuv bor. Alohida bo‘lim ochishni ko‘rib chiqing.'});}
  const delta=spend.map(x=>{const prior=previous.categories.find(y=>y.name===x.name)?.amount||0;return {name:x.name,amount:x.amount,prior,percent:pct(x.amount-prior,prior)};});
  if(compare)for(const x of delta.filter(x=>x.percent!==null&&x.percent>=20).sort((a,b)=>b.percent-a.percent).slice(0,5))advice.push({kind:'trend',category:x.name,percent:x.percent,text:x.name+' xarajati oldingi 30 kunga nisbatan '+x.percent+'% oshgan. Sababini tekshiring.'});
  if(current.net<0)advice.push({kind:'deficit',text:'Yozilgan xarajat daromaddan '+F.money(-current.net)+' ko‘p. Avval majburiy to‘lovlar va yetishmayotgan yozuvlarni tekshiring.'});
  const calendarMonth=offset(today,-1).slice(0,7);
  const monthSpend=sum(calendarMonth+'-01',end).categories;
  for(const x of monthSpend){const limit=Number(budgets[x.name]||0);if(limit>0&&x.amount>limit)advice.push({kind:'limit',category:x.name,text:x.name+' '+calendarMonth+' oylik limiti '+F.money(x.amount-limit)+' ga oshgan.'});}
 }
 // Early advice is calculated locally. Never treat a short window as actual monthly spending.
 const earlyAdvice=(p,n)=>{
  const out=[];
  if(p.income>0&&p.net<0)out.push({kind:'deficit',text:n+' kunlik yozuvlarda xarajat daromaddan '+F.money(-p.net)+' ko‘p. Oldingi jamg‘arma va yozilmagan kirimlarni tekshiring; bu qarzdorlik degani emas.'});
  else if(!p.income)out.push({kind:'record',text:n+' kunlik davrda kirim yozuvi yo‘q. Daromadlar to‘liq yozilganini tekshiring; hozircha tejash ulushi aniqlanmaydi.'});
  for(const x of p.categories.slice(0,3))out.push({kind:'share',category:x.name,amount:x.amount,share:x.share,text:x.name+' '+n+' kunlik xarajatlarning '+x.share+'% ini tashkil etdi. Bu o‘z-o‘zidan ortiqcha xarajat degani emas.'});
  if(n===15){
   for(const x of p.categories.filter(x=>flexible.test(x.name)).slice(0,5)){
    const projected=Math.round(x.amount*30/n),saved=Math.floor(projected*.25);
    if(saved>0)out.push({kind:'saving',category:x.name,amount:x.amount,percent:25,monthly:saved,annual:saved*12,text:x.name+' xarajatini imkoningiz bo‘lsa 25% kamaytirish ssenariysi. 15 kunlik xarajat sur’ati davom etadi deb taxmin qilindi; zarur xarajatlarni qisqartirmang.'});
   }
   const recent=valid.filter(r=>r.kind==='expense'&&r.day>=p.from&&r.day<=p.to);
   for(const [name,re] of groups){if(categories.includes(name))continue;const matches=recent.filter(r=>re.test(String(r.note||''))&&r.category!==name);
    if(matches.length>=3&&new Set(matches.map(r=>r.day)).size>=2)out.push({kind:'add',category:name,count:matches.length,text:name+' uchun '+matches.length+' ta takroriy yozuv bor. Alohida bo‘lim ochishni ko‘rib chiqing.'});}
  }
  return out;
 };
 const weeklyAdvice=levels[1].open?earlyAdvice(week,7):[];
 if(!monthly&&early)advice.push(...earlyAdvice(fortnight,15));
 else if(!monthly)advice.push(...weeklyAdvice);
 const priority={record:0,deficit:0,limit:1,trend:2,saving:3,add:4,share:5,unused:6};
 const topAdvice=[...advice].sort((a,b)=>(priority[a.kind]??99)-(priority[b.kind]??99)||(b.monthly||0)-(a.monthly||0)).slice(0,5);
 const shortAdvice=topAdvice.slice(0,3).map(a=>{
  const name=a.category||'';
  switch(a.kind){
   case 'deficit': return 'Chiqim kirimdan ko‘p. Oldingi jamg‘arma va yozilmagan kirimlarni tekshiring.';
   case 'record': return 'Kirimlarni ham yozib boring.';
   case 'saving': return name+': imkon bo‘lsa 25% tejang ('+F.money(a.monthly)+'/oy, taxmin). Zarur xarajatlarni saqlang.';
   case 'share': return name+': xarajatlarning '+a.share+'%. Sababini ko‘rib chiqing.';
   case 'add': return name+' uchun alohida bo‘lim ochishni ko‘rib chiqing.';
   case 'unused': return name+' bo‘limi kerakligini tekshiring.';
   case 'trend': return name+' xarajati '+a.percent+'% oshgan. Sababini tekshiring.';
   default: return a.text;
  }
 });
 const habits=levels[5].open?periods[0].categories.filter(x=>periods.slice(1,3).every(p=>p.categories.some(c=>c.name===x.name))).map(x=>({category:x.name,average:Math.round(periods.slice(0,3).reduce((n,p)=>n+(p.categories.find(c=>c.name===x.name)?.amount||0),0)/3)})):null;
 const longTerm=levels[6].open?{averageNet:Math.round(periods.reduce((n,p)=>n+p.net,0)/6),monthly:periods.map(p=>p.net).reverse()}:null;
 return {age,levels,weekly:levels[1].open?week:null,weeklyAdvice,fortnight:early?fortnight:null,current:monthly?current:null,previous:compare?previous:null,advice,topAdvice,shortAdvice,habits,longTerm,criteria:'7 kun: kamida 2 faol kun. 15 kun: kamida 8 yozuv, 5 faol kun va xarajat. 30 kun: kamida 10 yozuv, 7 faol kun, kirim va chiqim. Faqat yakunlangan kunlar; yozilmagan pul hisobga olinmaydi.'};
}
// Calendar totals use exactly the same date scope as the ledger, not the rolling coaching window.
function monthScope(month,today=F.today()){
 if(!F.validMonth(month))throw Error('Hisobot oyi noto‘g‘ri');
 const start=month+'-01';
 const [y,m]=month.split('-').map(Number);
 const end=new Date(Date.UTC(y,m,1)).toISOString().slice(0,10);
 return {month,start,end,analysisDay:month<today.slice(0,7)?end:today,future:month>today.slice(0,7)};
}
async function load(db,uid,wid,categories,today=F.today(),month=today.slice(0,7)){
 const scope=monthScope(month,today),asOf=scope.analysisDay;
 const [q,first,budget,calendar]=await db.batch([
 {sql:'SELECT kind,category,amount,note,day FROM mn_transactions WHERE uid=? AND workspace_id=? AND day>=? AND day<=? ORDER BY day LIMIT 20001',args:[uid,wid,offset(asOf,-180),asOf]},
 {sql:"SELECT MAX(MIN(day),MIN(date(created,'+5 hours'))) AS first_day FROM mn_transactions WHERE uid=? AND workspace_id=? AND day<=?",args:[uid,wid,asOf]},
 {sql:'SELECT category,limit_amount FROM mn_budgets WHERE workspace_id=? AND month=?',args:[wid,offset(asOf,-1).slice(0,7)]},
 {sql:"SELECT COALESCE(SUM(CASE WHEN kind='income' THEN amount ELSE 0 END),0) AS income,COALESCE(SUM(CASE WHEN kind='expense' THEN amount ELSE 0 END),0) AS expense FROM mn_transactions WHERE uid=? AND workspace_id=? AND day>=? AND day<?",args:[uid,wid,scope.start,scope.end]}
 ],'read');
 if(q.rows.length>20000&&!scope.future)throw Error('Tahlil uchun 20 000 dan ortiq yozuv bor; hisobotni bo‘laklash kerak.');
 const income=Number(calendar.rows[0].income),expense=Number(calendar.rows[0].expense);
 const report=coach({rows:scope.future?[]:q.rows,firstDay:scope.future?null:first.rows[0]?.first_day,today:asOf,categories,budgets:Object.fromEntries(budget.rows.map(x=>[x.category,Number(x.limit_amount)]))});
 return {...report,calendar:{month,income,expense,net:income-expense},analysisDay:asOf,future:scope.future};
}
function aiAvailable(){return Pro.publicEnabled();}
async function init(db){await db.execute("CREATE TABLE IF NOT EXISTS mn_coach_ai_usage(uid TEXT NOT NULL, day TEXT NOT NULL, PRIMARY KEY(uid,day))");}
function aggregateForAI(report){
 if(!report.current)throw Error('Avval 30 kunlik yetarli ma’lumot kerak.');
 const names=new Map(),known=new Set(Object.values(F.BASE).flatMap(k=>k.expense));
 const label=name=>{if(!names.has(name))names.set(name,known.has(name)?name:'Maxsus bo‘lim '+(names.size+1));return names.get(name);};
 const pack=p=>p?{income:p.income,expense:p.expense,net:p.net,categories:p.categories.slice(0,25).map(x=>({category:label(x.name),amount:x.amount,share:x.share}))}:null;
 return {current:pack(report.current),previous:pack(report.previous),options:report.advice.slice(0,30).map((a,i)=>({id:i,kind:a.kind,category:a.category?label(a.category):null,percent:a.percent,monthly:a.monthly,annual:a.annual,share:a.share,count:a.count}))};
}
async function aiAdvice(db,uid,report,{fetcher=fetch}={}){
 if(!aiAvailable())throw Error('AI murabbiy hozircha faollashtirilmagan. Oddiy maslahatlar ishlaydi.');
 const data=aggregateForAI(report),day=F.today();
 const claim=await db.execute({sql:"INSERT OR IGNORE INTO mn_coach_ai_usage(uid,day) SELECT ?,? WHERE (SELECT COUNT(*) FROM mn_coach_ai_usage WHERE day=?)<100",args:[uid,day,day]});
 if(!claim.rowsAffected)throw Error('Bugungi AI tahlil limiti tugagan.');
 if(Pro.provider()==='groq'){
  let decoded;try{decoded=JSON.parse(await Pro.groqJSON('Choose up to 5 relevant numbered budget suggestions from the aggregates. Return JSON {ids:array of integer IDs, explanation:short Uzbek text}. No invented figures, no investment recommendations, no automatic edits, protect essential expenses. Data: '+JSON.stringify(data),process.env.GROQ_API_KEY,fetcher));}catch(_){throw Error('AI javobi kelmadi. Oddiy maslahatlar mavjud.');}
  if(!Array.isArray(decoded.ids)||typeof decoded.explanation!=='string')throw Error('AI javobi noto‘g‘ri.');
  const ids=[...new Set(decoded.ids.filter(i=>Number.isInteger(i)&&i>=0&&i<data.options.length))].slice(0,5);
  return {explanation:decoded.explanation.slice(0,600),recommended:ids.map(i=>report.advice[i]),notice:'AI tavsiyasi; raqamlar dasturda hisoblangan, hech narsa avtomatik o‘zgartirilmaydi.'};
 }
 const model=process.env.GEMINI_MODEL;
 if(!/^[a-zA-Z0-9._-]+$/.test(model))throw Error('AI modeli sozlanmagan');
 let r;
 try{r=await fetcher('https://generativelanguage.googleapis.com/v1beta/models/'+model+':generateContent',{method:'POST',headers:{'content-type':'application/json','x-goog-api-key':process.env.GEMINI_API_KEY},signal:AbortSignal.timeout(30000),body:JSON.stringify({contents:[{parts:[{text:'You are an Uzbek budgeting coach. Given the anonymous computed aggregates and numbered options below, choose up to 5 most relevant option IDs, prioritize avoiding harm to essential needs, and provide a short Uzbek explanation without inventing amounts, facts or investment recommendations. Return JSON object with ids (array of integers) and explanation (string, max 600 chars). Never instruct automatic edits. Data: '+JSON.stringify(data)}]}],generationConfig:{responseMimeType:'application/json',maxOutputTokens:700,...(/^gemini-3(?:[.-]|$)/.test(model)?{thinkingConfig:{thinkingLevel:'MINIMAL'}}:{})}})});}catch(_){throw Error('AI javobi kelmadi. Oddiy maslahatlar mavjud.');}
 if(!r.ok)throw Error('AI hozir javob bermadi. Oddiy maslahatlar mavjud.');
 const result=await r.json();let decoded;try{decoded=JSON.parse((result.candidates?.[0]?.content?.parts||[]).filter(p=>!p.thought).map(p=>p.text||'').join(''));}catch(_){throw Error('AI javobi noto‘g‘ri. Oddiy maslahatlar mavjud.');}
 if(!Array.isArray(decoded.ids)||typeof decoded.explanation!=='string')throw Error('AI javobi noto‘g‘ri.');
 const ids=[...new Set(decoded.ids.filter(i=>Number.isInteger(i)&&i>=0&&i<data.options.length))].slice(0,5);
 return {explanation:decoded.explanation.slice(0,600),recommended:ids.map(i=>report.advice[i]),notice:'AI tavsiyasi; raqamlar dasturda hisoblangan, hech narsa avtomatik o‘zgartirilmaydi.'};
}
// Free-tier coach: a fixed, public educational prompt. No report, identity, amount,
// category name, note or user-specific signal is included in the outbound request.
const FREE_TOPICS=['deficit','record','saving','share','add','unused','trend','limit'];
const FREE_PROMPT='Write one short general Uzbek (Latin script) budgeting tip for EACH of these fixed topics: deficit, record, saving, share, add, unused, trend, limit. Return one JSON object whose keys are exactly those topic names and whose values are single sentences under 140 characters. No figures, personal references, specific people, account data, investment advice or automatic changes. Protect necessary expenses. These are generic educational templates, not a personal financial analysis.';
function freeAvailable(){return process.env.ME_NOTES_AI_PAUSED!=='1'&&Pro.provider()==='gemini'&&!!process.env.GEMINI_API_KEY&&!Pro.publicEnabled();}
async function freeAdvice(db,uid,report,{fetcher=fetch}={}){
 if(!freeAvailable())throw Error('Gemini Free sinovi mavjud emas.');
 const model=process.env.GEMINI_MODEL||'gemini-3.1-flash-lite';
 if(!/^[a-zA-Z0-9._-]+$/.test(model))throw Error('AI modeli sozlanmagan.');
 const day=F.today();
 const claim=await db.execute({sql:"INSERT OR IGNORE INTO mn_coach_ai_usage(uid,day) SELECT ?,? WHERE (SELECT COUNT(*) FROM mn_coach_ai_usage WHERE day=?)<100",args:[uid,day,day]});
 if(!claim.rowsAffected)throw Error('Bugungi AI murabbiy sinovi ishlatilgan. Oddiy maslahatlar mavjud.');
 let r;
 try{r=await fetcher('https://generativelanguage.googleapis.com/v1beta/models/'+model+':generateContent',{method:'POST',headers:{'content-type':'application/json','x-goog-api-key':process.env.GEMINI_API_KEY},signal:AbortSignal.timeout(30000),body:JSON.stringify({contents:[{parts:[{text:FREE_PROMPT}]}],generationConfig:{responseMimeType:'application/json',maxOutputTokens:700,...(/^gemini-3(?:[.-]|$)/.test(model)?{thinkingConfig:{thinkingLevel:'MINIMAL'}}:{})}})});}catch(_){throw Error('Gemini javob bermadi. Oddiy maslahatlar mavjud.');}
 if(!r.ok)throw Error('Gemini sinovi bajarilmadi (HTTP '+r.status+').');
 let decoded;
 try{const x=await r.json();decoded=JSON.parse((x.candidates?.[0]?.content?.parts||[]).filter(p=>!p.thought).map(p=>p.text||'').join(''));}catch(_){throw Error('Gemini javobi noto‘g‘ri.');}
 const clean={};
 for(const key of FREE_TOPICS){const v=decoded?.[key];if(typeof v==='string'&&v.trim()&&v.length<=180&&!/[0-9<>]/.test(v))clean[key]=v.trim();}
 const selected=[...new Set((report?.topAdvice||[]).slice(0,3).map(a=>a.kind))];
 const topics=selected.length?selected:['record','saving','share'];
 const tips=topics.filter(k=>clean[k]).map(k=>clean[k]).slice(0,3);
 if(!tips.length)throw Error('Gemini mos maslahat qaytarmadi.');
 return {tips,notice:'Gemini umumiy tavsiyalari. Sizning ma’lumotlaringiz Google’ga yuborilmadi; mavzular ME Notes ichida tanlandi.'};
}
module.exports={coach,load,monthScope,offset,init,aiAvailable,aggregateForAI,aiAdvice,freeAvailable,freeAdvice};
