'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {createClient}=require('@libsql/client');
const P=require('./ai-pro.cjs');
const {mkdtempSync,rmSync}=require('node:fs');
const {tmpdir}=require('node:os');
const {join}=require('node:path');
test('Stars payload binds user, amount and currency',()=>{
 const p={invoice_payload:P.paymentPayload('123'),currency:'XTR',total_amount:120};
 assert.equal(P.validPayment('123',p),true);
 assert.equal(P.validPayment('124',p),false);
 assert.equal(P.validPayment('123',{...p,total_amount:119}),false);
 assert.equal(P.validPayment('123',{...p,currency:'UZS'}),false);
});
test('Only explicit numeric entry lines; no commands',()=>{
 assert.equal(P.normalizeTranscript('150000 bozor\n+500000 avans'),'150000 bozor\n+500000 avans');
 for(const v of ['INVALID','/start','0 taksi','5000','5000 taksi\n/bekor'])assert.equal(P.normalizeTranscript(v),null);
 assert.equal(P.voiceLimit(false),5);assert.equal(P.voiceLimit(true),300);
 assert.equal(P.voicePeriod(new Date('2026-11-30T19:00:00Z')),'2026-12');
});
test('Stars duplicate charge never extends expiry; separate users isolated',async()=>{
 const db=createClient({url:':memory:'});try{
 await P.init(db);const now=1000000000;
 const p={invoice_payload:P.paymentPayload('123'),currency:'XTR',total_amount:120,telegram_payment_charge_id:'charge1'};
 const a=await P.recordStars(db,'123',p,now);assert.equal(a.inserted,true);assert.equal(a.expires,now+30*86400000);
 const b=await P.recordStars(db,'123',p,now+100);assert.equal(b.inserted,false);assert.equal(b.expires,a.expires);
 assert.equal((await P.status(db,'124',now)).pro,false);
 const c=await P.recordStars(db,'123',{...p,telegram_payment_charge_id:'charge2'},now);assert.equal(c.expires,a.expires+30*86400000);
 }finally{db.close();}
});
test('quota reserves once, enforces free cap, isolates users and checks global cap',async()=>{
 const dir=mkdtempSync(join(tmpdir(),'mn-ai-'));
 const db=createClient({url:'file:'+join(dir,'test.db')});try{
 await P.init(db);const base={uid:'1',workspaceId:'w',limit:5,dailyCap:6,period:'2026-11',now:Date.now()};
 assert.equal(await P.reserve(db,{...base,updateId:1}),'reserved');
 assert.equal(await P.reserve(db,{...base,updateId:1}),'duplicate');
 for(let i=2;i<=5;i++)assert.equal(await P.reserve(db,{...base,updateId:i}),'reserved');
 assert.equal(await P.reserve(db,{...base,updateId:6}),'limit');
 assert.equal(await P.reserve(db,{...base,uid:'2',updateId:7}),'reserved');
 assert.equal(await P.reserve(db,{...base,uid:'3',updateId:8}),'capacity');
 }finally{db.close();rmSync(dir,{recursive:true,force:true});}
});

test('strict WAV duration, channels and size',()=>{
 const samples=1600,b=Buffer.alloc(44+samples*2);
 b.write('RIFF',0);b.writeUInt32LE(b.length-8,4);b.write('WAVEfmt ',8);b.writeUInt32LE(16,16);b.writeUInt16LE(1,20);b.writeUInt16LE(1,22);b.writeUInt32LE(16000,24);b.writeUInt32LE(32000,28);b.writeUInt16LE(2,32);b.writeUInt16LE(16,34);b.write('data',36);b.writeUInt32LE(samples*2,40);
 assert.equal(P.validateWav(b),true);
 const stereo=Buffer.from(b);stereo.writeUInt16LE(2,22);assert.throws(()=>P.validateWav(stereo),/AUDIO_FORMAT/);
 const bad=Buffer.from(b);bad.writeUInt32LE(200,40);assert.throws(()=>P.validateWav(bad),/AUDIO_FORMAT/);
 assert.throws(()=>P.validateWav(Buffer.alloc(960046)),/AUDIO_FORMAT/);
});
test('Mini App shares the Gemini pipeline and ignores thought parts',async()=>{
 let called=0;
 const response=await P.transcribeBytes({bytes:Buffer.from('fake'),mime:'audio/wav',key:'test',model:'gemini-3.1-flash-lite',fetcher:async(url,opts)=>{
  called++;assert.match(url,/generateContent$/);
  const req=JSON.parse(opts.body);assert.equal(req.contents[0].parts[0].inlineData.mimeType,'audio/wav');assert.equal(req.generationConfig.responseMimeType,'application/json');
  return {ok:true,json:async()=>({candidates:[{finishReason:'STOP',content:{parts:[{thought:true,text:'hidden'},{text:JSON.stringify({clear:true,entries:[{kind:'expense',amount:25000,note:'taksi'}]})}]}}]})};
 }});
 assert.equal(called,1);assert.equal(response,'25000 taksi');
 await assert.rejects(P.transcribeBytes({bytes:Buffer.from('fake'),mime:'audio/wav',key:'test',model:'gemini-3.1-flash-lite',fetcher:async()=>({ok:false,status:429})}),/GEMINI_HTTP_429/);
});

test('Structured audio preserves exact integer UZS and income markers',()=>{
 assert.equal(P.structuredTranscript(JSON.stringify({clear:true,entries:[{kind:'expense',amount:25000,note:'taksi'},{kind:'income',amount:500000,note:'avans'}]})),'25000 taksi\n+500000 avans');
 for(const v of [{clear:false,entries:[]},{clear:true,entries:[{kind:'expense',amount:25.5,note:'taksi'}]},{clear:true,entries:[{kind:'expense',amount:'25000',note:'taksi'}]},{clear:true,entries:[{kind:'unknown',amount:25000,note:'taksi'}]},{clear:true,entries:[{kind:'expense',amount:25000,note:'foo\n50000 bar'}]}])assert.equal(P.structuredTranscript(JSON.stringify(v)),null);
 assert.equal(P.structuredTranscript('25000 taksi'), '25000 taksi');
 assert.equal(P.structuredTranscript('Ovoz tushunilmadi'),null);
});

test('Stars refund revokes only the refunded entitlement and cannot be replayed',async()=>{
 const db=createClient({url:':memory:'});try{
 await P.init(db);const now=1000000000,day=86400000;
 const p={invoice_payload:P.paymentPayload('123'),currency:'XTR',total_amount:120,telegram_payment_charge_id:'ref1'};
 await P.recordStars(db,'123',p,now);await P.recordStars(db,'123',{...p,telegram_payment_charge_id:'ref2'},now+day);
 const r=await P.recordRefund(db,'123',p,now+2*day);
 assert.equal(r.inserted,true);assert.equal(r.expires,now+31*day);
 assert.equal((await P.recordRefund(db,'123',p,now+2*day)).inserted,false);
 await P.recordStars(db,'123',p,now+3*day);assert.equal((await P.status(db,'123',now+3*day)).expires,now+31*day);
 assert.equal((await P.status(db,'124',now)).pro,false);
 }finally{db.close();}
});

test('Groq routes audio and structured extraction without Gemini fallback',async()=>{
 let calls=[];
 const parsed=await P.transcribeBytes({bytes:Buffer.from('test'),mime:'audio/wav',key:'test',model:'whisper-large-v3-turbo',engine:'groq',fetcher:async(url,opts)=>{
  calls.push(url);assert.equal(opts.headers.authorization,'Bearer test');
  if(url.endsWith('/transcriptions')){assert.equal(opts.body.get('language'),'uz');return {ok:true,json:async()=>({text:'25 ming taksi'})};}
  assert.equal(JSON.parse(opts.body).response_format.type,'json_object');
  return {ok:true,json:async()=>({choices:[{message:{content:JSON.stringify({clear:true,entries:[{kind:'expense',amount:25000,note:'taksi'}]})}}]})};
 }});
 assert.equal(parsed,'25000 taksi');assert.equal(calls.length,2);assert.ok(calls.every(x=>x.startsWith('https://api.groq.com/')));
 await assert.rejects(P.transcribeBytes({bytes:Buffer.from('test'),mime:'audio/wav',key:'test',model:'whisper-large-v3-turbo',engine:'groq',fetcher:async()=>({ok:false,status:429})}),/GROQ_HTTP_429/);
});

test('trial codes are account-bound, one-use, hashed, expire and never grant paid status',async()=>{
 const db=createClient({url:':memory:'});const now=1000000000,day=86400000;
 try{
  await P.init(db);
  const x=await P.createTrialCode(db,'123','pro',30,now);
  assert.match(x.code,/^MN-[0-9A-F]{32}$/);
  const stored=await db.execute('SELECT code_hash FROM mn_pro_trial_codes');
  assert.notEqual(stored.rows[0].code_hash,x.code);
  assert.equal((await P.redeemTrialCode(db,'124',x.code,now)).redeemed,false);
  assert.equal((await P.redeemTrialCode(db,'123',x.code,now)).redeemed,true);
  assert.equal((await P.redeemTrialCode(db,'123',x.code,now+1)).redeemed,false);
  assert.deepEqual(await P.trialStatus(db,'123',now),{active:true,plan:'pro',expires:now+30*day});
  assert.equal((await P.status(db,'123',now)).pro,false);
  assert.equal((await P.trialStatus(db,'123',now+30*day)).active,false);
  const y=await P.createTrialCode(db,'123','free',7,now);
  assert.equal((await P.redeemTrialCode(db,'123',y.code,now+7*day)).redeemed,false);
  await P.revokeTrials(db,'123',now+day);
  assert.equal((await P.trialStatus(db,'123',now+day)).active,false);
  await assert.rejects(P.createTrialCode(db,'123','pro',366,now),/noto‘g‘ri/);
 }finally{db.close();}
});

test('Free release blocks legacy AI and promo endpoints including administrator',async()=>{
 const {createHmac}=require('node:crypto'),{Readable}=require('node:stream');
 const {makeFinanceApi}=require('./miniapp-api.cjs'),admin=require('./admin-access.cjs'),early=require('./early-access.cjs');
 const db=createClient({url:':memory:'}),token='fake-test-token',old=process.env.ME_NOTES_ADMIN_IDS;
 process.env.ME_NOTES_ADMIN_IDS='123';
 try{
  await db.execute('CREATE TABLE mn_users(uid TEXT PRIMARY KEY)');
  await P.init(db);await admin.init(db);await early.initEarlyAccess(db);
  const api=makeFinanceApi({db,botToken:token,ensure:async()=>{}});
  async function call(uid,path,body,invalid=false){
   const p=new URLSearchParams({auth_date:String(Math.floor(Date.now()/1000)),user:JSON.stringify({id:uid})});
   const key=createHmac('sha256','WebAppData').update(token).digest();
   p.set('hash',invalid?'0'.repeat(64):createHmac('sha256',key).update([...p].map(([k,v])=>k+'='+v).sort().join('\n')).digest('hex'));
   const req=Readable.from([Buffer.from(JSON.stringify(body))]);req.method='POST';req.url='/api/v1/'+path;req.headers={'x-telegram-init-data':p.toString()};
   let status,data;await api.handle(req,{writeHead:s=>{status=s;},end:s=>{data=JSON.parse(s);}});return {status,data};
  }
  assert.equal((await call(124,'trial-issue',{uid:'124',plan:'pro',days:30})).status,403);
  assert.equal((await call(123,'trial-issue',{uid:'124',plan:'pro',days:30},true)).status,401);
  for(const path of ['trial-issue','trial-redeem','promo-grant','voice-preview','coach-free','coach-ai']){
   for(const uid of [123,124])assert.equal((await call(uid,path,{})).status,403,path);
  }
  assert.equal((await P.status(db,'124')).pro,false);
  assert.equal((await P.trialStatus(db,'125')).active,false);
 }finally{db.close();if(old===undefined)delete process.env.ME_NOTES_ADMIN_IDS;else process.env.ME_NOTES_ADMIN_IDS=old;}
});

test('commercial promo requests, 60-day code and direct gifts remain distinct from Stars',async()=>{
 const db=createClient({url:':memory:'}),now=1000000000,day=86400000;
 try{
  await P.init(db);
  const code=await P.createTrialCode(db,'123','pro',60,now);
  assert.equal((await P.redeemTrialCode(db,'124',code.code,now)).redeemed,false);
  assert.equal((await P.redeemTrialCode(db,'123',code.code,now)).expires,now+60*day);
  assert.equal((await P.redeemTrialCode(db,'123',code.code,now)).redeemed,false);
  assert.equal(await P.requestPromo(db,'124',now),true);
  assert.equal(await P.requestPromo(db,'124',now+1),false);
  assert.equal(await P.decidePromo(db,'124',60,now),true);
  assert.equal(await P.decidePromo(db,'124',30,now+1),false);
  assert.equal((await P.trialStatus(db,'124',now)).expires,now+60*day);
  assert.equal((await P.grantPro(db,'125',45,now)).expires,now+45*day);
  assert.equal((await P.status(db,'125',now)).pro,false);
  assert.equal(await P.requestPromo(db,'126',now),true);
  assert.equal(await P.decidePromo(db,'126',0,now),true);
  assert.equal((await P.trialStatus(db,'126',now)).active,false);
  assert.equal((await P.trialStatus(db,'124',now+60*day)).active,false);
  await P.revokeTrials(db,'124',now+day);
  assert.equal((await P.trialStatus(db,'124',now+day)).active,false);
 }finally{db.close();}
});
test('sale stays paused by default, requires date, admin arming and AI configuration',async()=>{
 const db=createClient({url:':memory:'});
 const keys=['ME_NOTES_AI_ENABLED','ME_NOTES_AI_PROVIDER','ME_NOTES_AI_PAID_PRIVACY_CONFIRMED','GEMINI_API_KEY','GEMINI_MODEL'];
 const old=Object.fromEntries(keys.map(k=>[k,process.env[k]]));
 try{
  await P.init(db);
  process.env.ME_NOTES_AI_ENABLED='false';
  const date=new Date('2026-12-19T19:00:00Z');
  assert.deepEqual(await P.salesStatus(db,date),{start:'2026-12-20',armed:false,ready:false,open:false});
  await P.setSales(db,{armed:true});
  assert.equal((await P.salesStatus(db,date)).open,false);
  Object.assign(process.env,{ME_NOTES_AI_ENABLED:'true',ME_NOTES_AI_PROVIDER:'gemini',ME_NOTES_AI_PAID_PRIVACY_CONFIRMED:'true',GEMINI_API_KEY:'test-not-real',GEMINI_MODEL:'gemini-test'});
  assert.equal((await P.salesStatus(db,new Date('2026-12-19T18:59:59Z'))).open,false);
  assert.equal((await P.salesStatus(db,date)).open,true);
  await P.setSales(db,{start:'2027-01-05'});
  assert.equal((await P.salesStatus(db,date)).open,false);
  assert.equal((await P.salesStatus(db,new Date('2027-01-04T19:00:00Z'))).open,true);
  await assert.rejects(P.setSales(db,{start:'2027-02-30'}),/Sana/);
  await P.setSales(db,{armed:false});
  assert.equal((await P.salesStatus(db,new Date('2027-01-05T00:00:00Z'))).open,false);
 }finally{db.close();for(const k of keys){if(old[k]===undefined)delete process.env[k];else process.env[k]=old[k];}}
});

test('Stars checkout accepts only recorded user-bound invoice and rejects overlapping attempts',async()=>{
 const dir=mkdtempSync(join(tmpdir(),'mn-checkout-')),db=createClient({url:'file:'+join(dir,'test.db')});
 const now=1000000000;let first,second;
 try{
  await P.init(db);
  const api=async(method,args)=>{assert.equal(method,'sendInvoice');assert.equal(args.currency,'XTR');assert.equal(args.prices[0].amount,120);return args;};
  first=await P.invoice(api,'123',db,now);second=await P.invoice(api,'123',db,now);
  const query=(invoice,id)=>({id,invoice_payload:invoice.payload,total_amount:120,currency:'XTR'});
  assert.equal(await P.approveCheckout(db,'123',query({payload:P.paymentPayload('123')},'fake'),now),false);
  assert.equal(await P.approveCheckout(db,'124',query(first,'wrong-user'),now),false);
  assert.equal(await P.approveCheckout(db,'123',query(first,'q1'),now),true);
  assert.equal(await P.approveCheckout(db,'123',query(first,'q1'),now),true);
  assert.equal(await P.approveCheckout(db,'123',query(first,'q2'),now),false);
  assert.equal(await P.approveCheckout(db,'123',query(second,'q3'),now),false);
  assert.equal(await P.approveCheckout(db,'123',query(second,'q3'),now+86400001),false);
 }finally{db.close();rmSync(dir,{recursive:true,force:true});}
});
test('UI places ledger first and web sale preview stays isolated',()=>{
 const {readFileSync}=require('node:fs');
 const html=readFileSync(join(__dirname,'../me-notes-sahifalab/finance-unified.html'),'utf8');
 const js=readFileSync(join(__dirname,'../me-notes-sahifalab/finance-unified.js'),'utf8');
 const sales=readFileSync(join(__dirname,'../me-notes-sahifalab/web-sales.html'),'utf8');
 const ids=[...html.matchAll(/\bid="([^"]+)"/g)].map(x=>x[1]);
 assert.equal(new Set(ids).size,ids.length);
 for(const m of js.matchAll(/\$\('([^']+)'\)/g))assert.ok(ids.includes(m[1]),'Missing UI element: '+m[1]);
 assert.doesNotMatch(html,/id="(?:voice-start|open-subscriptions|subscription-panel|trial-redeem-form|pro-chat-buy)"/);
 assert.doesNotMatch(js,/\/coach-ai|\/coach-free|\/voice-preview|\/trial-issue/);
 assert.ok(html.indexOf('id="quick-form"')<html.indexOf('id="home-allocation"'));
 assert.ok(html.includes('id="share-app"'));
 assert.ok(html.indexOf('id="report-income"')<html.indexOf('id="coach-panel"'));
 assert.ok(!html.includes('web-sales.html'));assert.ok(!js.includes('web-sales.html'));
 assert.match(sales,/bepul/i);assert.doesNotMatch(sales,/18 000 so‘m|120 Stars|Payme|Click/);
 assert.doesNotMatch(sales,/<form\b|telegram-web-app\.js|<input\b/i);
});

test('Promotional message has only forwardable URL buttons and supports photo reply',async()=>{
 const {buildPromo,sendPromo}=require('./promo-card.cjs');
 const card=buildPromo(123);
 assert.equal(card.method,'sendPhoto');assert.equal(card.params.chat_id,123);
 assert.ok(Buffer.isBuffer(card.params.photo));
 assert.equal(require('node:crypto').createHash('sha256').update(card.params.photo).digest('hex'),'5891da85e5541f75f3be153a6ca2406f8def5576593d3c631bfe24d8fe21fa3a');
 assert.equal(card.params.photo.readUInt32BE(16),774);assert.equal(card.params.photo.readUInt32BE(20),504);
 assert.equal(card.params.caption,undefined);assert.equal(card.params.text,undefined);
 const defaultResult=await sendPromo(async(method,params)=>({method,params}),123,{});
 assert.deepEqual(defaultResult,card);
 const keys=card.params.reply_markup.inline_keyboard.flat();
 assert.equal(keys.length,2);assert.ok(keys.every(k=>Object.keys(k).length===2&&k.url.startsWith('https://t.me/')));
 assert.equal(keys[0].url,'https://t.me/ME_notes_bot');
 assert.equal(new URL(keys[1].url).searchParams.get('url'),keys[0].url);
 const result=await sendPromo(async(method,params)=>({method,params}),123,{reply_to_message:{photo:[{file_id:'small'},{file_id:'large'}]}});
 assert.equal(result.method,'sendPhoto');assert.equal(result.params.photo,'large');assert.equal(result.params.caption,undefined);assert.deepEqual(result.params.reply_markup,card.params.reply_markup);
});
