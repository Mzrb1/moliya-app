'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),C=require('./financial-coach.cjs');
const today='2026-11-29';
function sample(count=6){
 const rows=[];
 for(let p=0;p<count;p++){
  const start=C.offset(today,-30*(p+1));
  for(let d=0;d<12;d++){
   rows.push({day:C.offset(start,d),kind:'expense',category:'Transport',amount:p===0?50000:30000,note:'taksi'});
   if(d===0)rows.push({day:C.offset(start,d),kind:'income',category:'Maosh',amount:2000000,note:'oylik'});
  }
  for(let d=0;d<3;d++)rows.push({day:C.offset(start,d),kind:'expense',category:'Shaxsiy xarid',amount:10000,note:'kola'});
 }
 return rows;
}
test('insufficient age and activity do not unlock monthly coach',()=>{
 assert.equal(C.coach({today,firstDay:C.offset(today,-10),rows:sample()}).current,null);
 assert.equal(C.coach({today,firstDay:C.offset(today,-31),rows:sample().slice(0,2)}).current,null);
});
test('monthly arithmetic and saving scenarios, category suggestions',()=>{
 const r=C.coach({today,firstDay:C.offset(today,-30),rows:sample(),categories:['Transport','Shaxsiy xarid','Kommunal']});
 assert.equal(r.current.income,2000000);assert.equal(r.current.expense,630000);assert.equal(r.current.net,1370000);
 assert.equal(r.current.savingRate,68.5);assert.equal(r.previous,null);
 assert.equal(r.advice.find(x=>x.kind==='saving'&&x.category==='Transport').monthly,150000);
 assert.equal(r.advice.find(x=>x.kind==='saving'&&x.category==='Transport').annual,1800000);
 assert.ok(r.advice.some(x=>x.kind==='unused'&&x.category==='Kommunal'));
 assert.ok(r.advice.some(x=>x.kind==='add'&&x.category==='Shirinlik va ichimlik'));
});
test('60/90/180 stages need actual data for each period',()=>{
 const r=C.coach({today,firstDay:C.offset(today,-180),rows:sample(),categories:[]});
 assert.ok(r.previous);assert.ok(r.habits);assert.ok(r.longTerm);
 assert.ok(r.advice.some(x=>x.kind==='trend'&&x.category==='Transport'));
 assert.equal(C.coach({today,firstDay:C.offset(today,-180),rows:sample(1)}).longTerm,null);
});
test('AI aggregate excludes notes, identities and custom category labels',()=>{
 const rows=sample();rows[0].category='Private client name';rows[0].note='Secret note';
 const r=C.coach({today,firstDay:C.offset(today,-30),rows,categories:['Private client name']});
 const raw=JSON.stringify(C.aggregateForAI(r));
 assert.ok(!raw.includes('Private client name'));assert.ok(!raw.includes('Secret note'));
});

test('weekly advice reflects recorded deficit without assuming debt',()=>{
 const rows=[{day:C.offset(today,-3),kind:'income',category:'Maosh',amount:1940000},{day:C.offset(today,-2),kind:'expense',category:'Transport',amount:2085000}];
 const r=C.coach({today,firstDay:C.offset(today,-7),rows});
 assert.equal(r.weekly.net,-145000);assert.ok(r.weeklyAdvice.some(a=>a.kind==='deficit'&&a.text.includes('qarzdorlik degani emas')));assert.equal(r.fortnight,null);
});
test('15-day optimization requires sufficient data and labels projections',()=>{
 const rows=Array.from({length:8},(_,i)=>({day:C.offset(today,-15+i),kind:'expense',category:'Transport',amount:10000,note:'taksi'}));
 const r=C.coach({today,firstDay:C.offset(today,-15),rows});
 assert.equal(r.current,null);assert.equal(r.fortnight.expense,80000);assert.equal(r.fortnight.savingRate,null);
 assert.ok(r.advice.some(a=>a.kind==='record'));
 assert.equal(r.advice.find(a=>a.kind==='saving').monthly,40000);
 assert.equal(r.advice.find(a=>a.kind==='saving').annual,480000);
 assert.ok(r.levels.find(l=>l.day===15).open);
 assert.equal(C.coach({today,firstDay:C.offset(today,-15),rows:rows.slice(0,4)}).fortnight,null);
 assert.equal(C.coach({today,firstDay:C.offset(today,-14),rows}).fortnight,null);
 assert.throws(()=>C.aggregateForAI(r),/30 kun/);
});

test('compact advice has at most three items and preserves full advice',()=>{
 const r=C.coach({today,firstDay:C.offset(today,-30),rows:sample(),categories:['Transport','Shaxsiy xarid','Kommunal']});
 assert.ok(r.advice.length>3);
 assert.equal(r.shortAdvice.length,3);
 assert.ok(r.shortAdvice.every(s=>typeof s==='string'&&s.length>0));
 assert.ok(r.shortAdvice.some(s=>s.includes('taxmin')));
});

test('calendar month includes today and matches ledger while advice uses completed days',async()=>{
 const rows=[{day:'2026-11-14',kind:'income',category:'Maosh',amount:5500000},...Array.from({length:7},(_,i)=>({day:C.offset(today,-15+i),kind:'expense',category:'Transport',amount:i===0?4088000:50000})),{day:today,kind:'expense',category:'Transport',amount:163000}];
 const db={batch:async(queries,mode)=>{
  assert.equal(mode,'read');
  assert.deepEqual(queries[3].args,['u','w','2026-11-01','2026-12-01']);
  assert.match(queries[3].sql,/uid=\? AND workspace_id=\? AND day>=\? AND day<\?/);
  const monthRows=rows.filter(x=>x.day>=queries[3].args[2]&&x.day<queries[3].args[3]);
  return [{rows},{rows:[{first_day:'2026-11-14'}]},{rows:[]},{rows:[{income:monthRows.filter(x=>x.kind==='income').reduce((n,x)=>n+x.amount,0),expense:monthRows.filter(x=>x.kind==='expense').reduce((n,x)=>n+x.amount,0)}]}];
 }};
 const r=await C.load(db,'u','w',['Transport'],today);
 assert.deepEqual(r.calendar,{month:'2026-11',income:5500000,expense:4551000,net:949000});
 assert.equal(r.fortnight.expense,4388000);assert.equal(r.fortnight.net,1112000);
 assert.equal(r.fortnight.from,'2026-11-14');assert.equal(r.fortnight.to,'2026-11-28');
});
test('selected month boundaries and historical analysis are explicit',()=>{
 assert.deepEqual(C.monthScope('2026-10',today),{month:'2026-10',start:'2026-10-01',end:'2026-11-01',analysisDay:'2026-11-01',future:false});
 assert.equal(C.monthScope('2026-12',today).future,true);
 assert.equal(C.monthScope('2026-12',today).end,'2027-01-01');
 assert.throws(()=>C.monthScope('bad',today),/oyi/);
});

test('Free Gemini prompt never includes report or user identity; topic selection stays local',async()=>{
 const keys=['GEMINI_API_KEY','GEMINI_MODEL','ME_NOTES_AI_PROVIDER','ME_NOTES_AI_ENABLED'];
 const old=Object.fromEntries(keys.map(k=>[k,process.env[k]]));
 try{
  process.env.GEMINI_API_KEY='fake';process.env.GEMINI_MODEL='gemini-3.1-flash-lite';process.env.ME_NOTES_AI_PROVIDER='gemini';process.env.ME_NOTES_AI_ENABLED='false';
  const bodies=[];
  const opts={fetcher:async(url,req)=>{bodies.push(req.body);return {ok:true,json:async()=>({candidates:[{content:{parts:[{text:JSON.stringify({saving:'Zarur xarajatlarni saqlang.',record:'Yozuvlarni muntazam kiriting.',share:'Xarajat ulushini tekshiring.'})}]}}]})};}};
  const db={execute:async()=>({rowsAffected:1})};
  const a=await C.freeAdvice(db,'PRIVATE_UID',{topAdvice:[{kind:'saving',category:'SECRET_NAME',monthly:987654321}]},opts);
  const b=await C.freeAdvice(db,'ANOTHER_UID',{topAdvice:[{kind:'record'}]},opts);
  assert.equal(bodies[0],bodies[1]);assert.ok(!/PRIVATE_UID|SECRET_NAME|987654321/.test(bodies[0]));
  assert.deepEqual(a.tips,['Zarur xarajatlarni saqlang.']);assert.deepEqual(b.tips,['Yozuvlarni muntazam kiriting.']);
  await assert.rejects(C.freeAdvice({execute:async()=>({rowsAffected:0})},'u',{},opts),/ishlatilgan/);
  assert.equal(bodies.length,2);
 }finally{for(const k of keys){if(old[k]===undefined)delete process.env[k];else process.env[k]=old[k];}}
});

test('explicit AI pause blocks paid and free providers even when an API key exists',async()=>{
 const keys=['ME_NOTES_AI_PAUSED','GEMINI_API_KEY','GEMINI_MODEL','ME_NOTES_AI_PROVIDER','ME_NOTES_AI_ENABLED','ME_NOTES_AI_PAID_PRIVACY_CONFIRMED'],old=Object.fromEntries(keys.map(k=>[k,process.env[k]]));
 try{
 Object.assign(process.env,{ME_NOTES_AI_PAUSED:'1',GEMINI_API_KEY:'fake',GEMINI_MODEL:'fake-model',ME_NOTES_AI_PROVIDER:'gemini',ME_NOTES_AI_ENABLED:'true',ME_NOTES_AI_PAID_PRIVACY_CONFIRMED:'true'});
 const C=require('./financial-coach.cjs'),P=require('./ai-pro.cjs');assert.equal(C.freeAvailable(),false);assert.equal(C.aiAvailable(),false);assert.equal(P.publicEnabled(),false);
 const never=()=>{throw Error('AI request attempted')};await assert.rejects(C.freeAdvice({},'u',{}, {fetcher:never}),/mavjud emas/);await assert.rejects(C.aiAdvice({},'u',{}, {fetcher:never}),/faollashtirilmagan/);
 }finally{for(const k of keys){if(old[k]===undefined)delete process.env[k];else process.env[k]=old[k];}}
});
