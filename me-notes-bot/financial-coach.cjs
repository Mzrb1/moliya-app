'use strict';
const F=require('../me-notes-sahifalab/finance-core.js');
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
 const enough=s=>s.count>=10&&s.activeDays>=7&&s.income>0&&s.expense>0;
 const monthly=age>=30&&enough(current),compare=monthly&&age>=60&&enough(previous);
 const levels=[{day:1,name:'Oddiy moliyaviy hisobot',open:valid.length>0},{day:7,name:'Haftalik xarajatlar tahlili',open:age>=7&&week.activeDays>=2},{day:30,name:'Moliyaviy murabbiy',open:monthly},{day:60,name:'Ikki oyni solishtirish',open:compare},{day:90,name:'Xarajat odatlari tahlili',open:false},{day:180,name:'Uzoq muddatli moliyaviy rejalashtirish',open:false}];
 const periods=Array.from({length:6},(_,i)=>sum(offset(today,-30*(i+1)),offset(today,-30*i-1)));
 levels[4].open=age>=90&&periods.slice(0,3).every(enough);
 levels[5].open=age>=180&&periods.every(enough);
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
  if(current.from.slice(0,7)===calendarMonth&&current.to.slice(0,7)===calendarMonth)for(const x of spend){const limit=Number(budgets[x.name]||0);if(limit>0&&x.amount>limit)advice.push({kind:'limit',category:x.name,text:x.name+' limiti '+F.money(x.amount-limit)+' ga oshgan.'});}
 }
 const habits=levels[4].open?periods[0].categories.filter(x=>periods.slice(1,3).every(p=>p.categories.some(c=>c.name===x.name))).map(x=>({category:x.name,average:Math.round(periods.slice(0,3).reduce((n,p)=>n+(p.categories.find(c=>c.name===x.name)?.amount||0),0)/3)})):null;
 const longTerm=levels[5].open?{averageNet:Math.round(periods.reduce((n,p)=>n+p.net,0)/6),monthly:periods.map(p=>p.net).reverse()}:null;
 return {age,levels,weekly:levels[1].open?week:null,current:monthly?current:null,previous:compare?previous:null,advice,habits,longTerm,criteria:'30 kun, kamida 10 yozuv, 7 faol kun, kirim va chiqim mavjud. Faqat yakunlangan kunlar; yozilmagan pul hisobga olinmaydi.'};
}
async function load(db,uid,wid,categories,today=F.today()){
 const [q,first,budget]=await db.batch([
 {sql:'SELECT kind,category,amount,note,day FROM mn_transactions WHERE uid=? AND workspace_id=? AND day>=? AND day<=? ORDER BY day LIMIT 20001',args:[uid,wid,offset(today,-180),today]},
 {sql:'SELECT MIN(day) AS first_day FROM mn_transactions WHERE uid=? AND workspace_id=? AND day<=?',args:[uid,wid,today]},
 {sql:'SELECT category,limit_amount FROM mn_budgets WHERE workspace_id=? AND month=?',args:[wid,offset(today,-1).slice(0,7)]}
 ],'read');
 if(q.rows.length>20000)throw Error('Tahlil uchun 20 000 dan ortiq yozuv bor; hisobotni bo‘laklash kerak.');
 return coach({rows:q.rows,firstDay:first.rows[0]?.first_day,today,categories,budgets:Object.fromEntries(budget.rows.map(x=>[x.category,Number(x.limit_amount)]))});
}
module.exports={coach,load,offset};
