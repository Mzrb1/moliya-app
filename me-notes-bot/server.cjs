'use strict';
// ME Notes: Telegram financial management backend.
// Secrets required at runtime: BOT_TOKEN, TELEGRAM_WEBHOOK_SECRET,
// TURSO_DATABASE_URL, TURSO_AUTH_TOKEN.
const http=require('node:http');
const {randomUUID,timingSafeEqual}=require('node:crypto');
const {createClient}=require('@libsql/client');
const F=require('../me-notes-sahifalab/finance-core.js');
const Debt=require('./debts.cjs');
const Daily=require('./daily-balance.cjs');
const {listLineUpdateId,listRangeForId}=require('./list-utils.cjs');
const undo=require('./entry-undo.cjs');
const {makeFinanceApi}=require('./miniapp-api.cjs');
const early=require('./early-access.cjs');
const pro=require('./ai-pro.cjs');
const Coach=require('./financial-coach.cjs');
const Savings=require('./savings-tracker.cjs');
const administrator=require('./admin-access.cjs');
const {createAdminBot}=require('./admin-bot.cjs');
const {createCommunityBot}=require('./community.cjs');
const backups=require('./automatic-backup.cjs');
const {requestRoute}=require('./request-route.cjs');
function env(key){const x=process.env[key];if(!x)throw Error('Missing '+key);return x;}
const token=env('BOT_TOKEN');
const secret=env('TELEGRAM_WEBHOOK_SECRET');
const url=env('TURSO_DATABASE_URL');
const authToken=env('TURSO_AUTH_TOKEN');
if(!/^[A-Za-z0-9_-]{1,256}$/.test(secret))throw Error('Invalid webhook secret');
if(!/^(libsql|https):\/\//.test(url))throw Error('Only secure Turso remote URLs supported');
const db=createClient({url,authToken});
const financeApi=makeFinanceApi({db,botToken:token,ensure:uid=>ensure(uid)});
const today=()=>F.today(),thisMonth=()=>today().slice(0,7);
const nextMonth=m=>{const [y,n]=m.split('-').map(Number);return (n===12?y+1:y)+'-'+String(n===12?1:n+1).padStart(2,'0');};
async function init(){
 await db.batch([
  "CREATE TABLE IF NOT EXISTS mn_users(uid TEXT PRIMARY KEY, active TEXT)",
  "CREATE TABLE IF NOT EXISTS mn_workspaces(id TEXT PRIMARY KEY, uid TEXT NOT NULL, kind TEXT NOT NULL, name TEXT NOT NULL, created TEXT NOT NULL)",
  "CREATE INDEX IF NOT EXISTS mn_idx_ws_uid ON mn_workspaces(uid)",
  "CREATE TABLE IF NOT EXISTS mn_transactions(id TEXT PRIMARY KEY, uid TEXT NOT NULL, workspace_id TEXT NOT NULL, update_id INTEGER NOT NULL UNIQUE, kind TEXT NOT NULL, category TEXT NOT NULL, amount INTEGER NOT NULL CHECK(amount>0), note TEXT, day TEXT NOT NULL, created TEXT NOT NULL)",
  "CREATE INDEX IF NOT EXISTS mn_idx_tx_day ON mn_transactions(workspace_id, day)",
  "CREATE TABLE IF NOT EXISTS mn_budgets(workspace_id TEXT NOT NULL, month TEXT NOT NULL, category TEXT NOT NULL, limit_amount INTEGER NOT NULL CHECK(limit_amount>=0), PRIMARY KEY(workspace_id,month,category))",
  "CREATE TABLE IF NOT EXISTS mn_processed_lists(update_id INTEGER PRIMARY KEY, uid TEXT NOT NULL, workspace_id TEXT NOT NULL, created TEXT NOT NULL)"
 ],'write');
}
async function api(method,params){
 const binaryPhoto=method==='sendPhoto'&&Buffer.isBuffer(params.photo);
 let body,headers;
 if(binaryPhoto){
  body=new FormData();
  for(const [key,value] of Object.entries(params)){
   if(key==='photo')body.append(key,new Blob([value],{type:'image/png'}),'me-notes.png');
   else body.append(key,typeof value==='object'?JSON.stringify(value):String(value));
  }
 }else{body=JSON.stringify(params);headers={'content-type':'application/json'};}
 const res=await fetch('https://api.telegram.org/bot'+token+'/'+method,{
  method:'POST',headers,body,signal:AbortSignal.timeout(12000)
 });
 const x=await res.json().catch(()=>({ok:false}));
 if(!res.ok||!x.ok)throw Error('Telegram '+method+' status '+res.status);
 return x.result;
}
const FINANCE_MINI_APP_URL='https://me-notes-sahifalab.onrender.com/finance-unified.html';
const financeMenuButton=()=>({type:'web_app',text:'Moliya boshqaruvi',web_app:{url:FINANCE_MINI_APP_URL}});
const send=(chat_id,text,extra={})=>api('sendMessage',{chat_id,text,...extra});
const communityBot=createCommunityBot({db,telegram:api,send,answerCallback:(id)=>api('answerCallbackQuery',{callback_query_id:id})});
const adminBot=createAdminBot({db,send,answerCallback:(id,message)=>api('answerCallbackQuery',{
 callback_query_id:id,...(message?{text:message,show_alert:true}:{})
}),lookupName:async(uid)=>{
 try{
  const person=await api('getChat',{chat_id:Number(uid)});
  if(person?.type!=='private'||String(person.id)!==String(uid))return false;
  return await administrator.capture(db,person);
 }catch(_){return false;}
}});
async function ensure(uid){
 uid=String(uid);
 await db.execute({sql:'INSERT OR IGNORE INTO mn_users(uid) VALUES(?)',args:[uid]});
 await early.register(db,uid);
 const existing=await db.execute({sql:"SELECT w.id FROM mn_workspaces w WHERE w.uid=? AND NOT EXISTS(SELECT 1 FROM mn_workspace_archive a WHERE a.workspace_id=w.id) ORDER BY w.created,w.id LIMIT 1",args:[uid]});
 if(!existing.rows.length){
  // Atomic INSERT ... SELECT prevents duplicate default workspaces from webhook retries.
  const id=F.newWorkspaceId('personal',randomUUID(),process.env.ME_NOTES_STANDARD_NEW==='1'),now=new Date().toISOString();
  await db.execute({sql:"INSERT INTO mn_workspaces(id,uid,kind,name,created) SELECT ?,?,?,?,? WHERE NOT EXISTS (SELECT 1 FROM mn_workspaces w WHERE w.uid=? AND NOT EXISTS(SELECT 1 FROM mn_workspace_archive a WHERE a.workspace_id=w.id))",
   args:[id,uid,'personal',F.KINDS.personal,now,uid]});
 }
 const activeRows=await db.execute({sql:"SELECT w.id FROM mn_workspaces w WHERE w.uid=? AND NOT EXISTS(SELECT 1 FROM mn_workspace_archive a WHERE a.workspace_id=w.id) ORDER BY w.created,w.id",args:[uid]});
 if(!activeRows.rows.length)throw Error('Hisobni ochib bo‘lmadi');
 const current=await db.execute({sql:"SELECT u.active FROM mn_users u JOIN mn_workspaces w ON w.id=u.active AND w.uid=u.uid WHERE u.uid=? AND NOT EXISTS(SELECT 1 FROM mn_workspace_archive a WHERE a.workspace_id=w.id)",args:[uid]});
 if(!current.rows.length)await db.execute({sql:'UPDATE mn_users SET active=? WHERE uid=?',args:[activeRows.rows[0].id,uid]});
 return uid;
}
async function active(uid){
 const q=await db.execute({sql:'SELECT w.id,w.kind,w.name FROM mn_users u JOIN mn_workspaces w ON u.active=w.id WHERE u.uid=? AND w.uid=? AND NOT EXISTS (SELECT 1 FROM mn_workspace_archive a WHERE a.workspace_id=w.id)',args:[uid,uid]});
 return q.rows[0];
}
async function choose(uid,expanded=false){
 // The Mini App stays in the bottom Telegram Menu/Main Mini App.
 // Chat messages lead with the chat-based expense/income workflow instead.
 const keyboard=[
  [{text:'👛 Hamyonlar',callback_data:'mn:wallets'},{text:'💳 Qarzdorlik',callback_data:'mn:debts'}],
  [{text:'🎯 Kelajak',callback_data:'future:menu'},{text:'💡 Me Mentor',callback_data:'help:coach'}],
  [{text:'❓ Yordam',callback_data:'help:chat'},{text:'⚙️ Boshqa',callback_data:'mn:more'}]
 ];
 if(administrator.isAdmin(uid))keyboard.push([{text:'🛡 Admin boshqaruvi',callback_data:'adm:home'}]);
 if(expanded){
  const [q,w]=await Promise.all([
   db.execute({sql:'SELECT id,kind,name FROM mn_workspaces w WHERE uid=? AND NOT EXISTS (SELECT 1 FROM mn_workspace_archive a WHERE a.workspace_id=w.id) ORDER BY created,id',args:[uid]}),
   active(uid)
  ]);
  keyboard.push(...q.rows.map(x=>[{
   text:(x.id===w.id?'✅ ':'📂 ')+x.name+' · '+F.KINDS[x.kind]+' · '+String(x.id).slice(-6),
   callback_data:'use:'+x.id
  }]));
  keyboard.push([{text:'⚙️ Hisoblarni boshqarish yo‘li',callback_data:'help:accounts'}]);
 }
 return {inline_keyboard:keyboard};
}
const starsEnabled=async()=>false;
const aiEnabled=()=>false;
const help='📒 ME Notes — tezkor yozuv\n\n25 ming taksi\ntushlik 35000\n+3 mln oylik\n\n'+
 '📋 Bir nechta xarajatni har qatorda yozing (20 tagacha):\nTushlik 98000\n18 ming yo‘lga\n\n'+
 '📁 /hisob — hisobni almashtirish\n📊 /hisobot yoki /hisobot 2026-10 — kerakli oy\n🧮 /taqsimot yoki /taqsimot 2026-10 — oylik reja\n'+
 '🌱 /jamgarma — jamg‘arma holati; /jamgarma 300000 — oylik jami tasdiq\n🎯 /maqsadlar — jamg‘arma maqsadlari\n📅 /qoldiq — oy boshidagi qoldiqni tasdiqlash\n👛 /hamyonlar — bo‘limlar va yig‘ilgan tarix\n📈 /investitsiyalar — sarmoya va natija\n'+
 '🎯 /limit Transport 100000 — limit\n↩️ /bekor — oxirgi yozuvni avval ko‘rsatib, tasdiq bilan bekor qilish\n'+
 '📅 /kun 850000 — kun oxirida shu hisobdagi haqiqiy jami pul; /hafta — oxirgi 7 kun tekshiruvi\n'+
 '💳 /kredit_hisob ID SUMMA — bankdagi erta yopish summasini solishtirish\n'+
 '💳 /kreditlar YYYY-MM TASDIQ — eski bank kreditlari; keyingi qatorlarda nom | qoldiq | oylik | oy | kun (ixtiyoriy)\n'+
 'ℹ️ /yordam — yordam\n'+
 '👥 /guruh — hamjamiyatga qo‘shilish\n🔔 /obuna — yangilik va reklama xabarnomalari\n'+
 '📱 Mini App — pastdagi Menyu yoki bot profilidagi Ochish tugmasi';
function checkSecret(input){
 if(typeof input!=='string')return false;
 const a=Buffer.from(input),b=Buffer.from(secret);
 return a.length===b.length&&timingSafeEqual(a,b);
}
// Chatdagi rejalar serverdagi TURSO yozuvlaridan hisoblanadi, Mini App localStorage’dan emas.
async function monthlySalaryPlan(uid,w,range=thisMonth()){
 if(!F.validMonth(range))throw Error('Oy noto‘g‘ri');
 const q=await db.execute({sql:"SELECT kind,category,amount,note,day FROM mn_transactions WHERE uid=? AND workspace_id=? AND day>=? AND day<?",
 args:[uid,w.id,range+'-01',nextMonth(range)+'-01']});
 if(!q.rows.length)return null;
 const b=await db.execute({sql:'SELECT category,limit_amount FROM mn_budgets WHERE workspace_id=? AND month=?',args:[w.id,range]});
 const hard=Object.fromEntries(b.rows.map(row=>[row.category,Number(row.limit_amount)]));
 const prefs=await financeApi.preferences(w);
 const settings=await db.execute({sql:'SELECT enabled FROM mn_workspace_allocation WHERE workspace_id=? AND uid=?',args:[w.id,uid]});
 const temp={strategy:await financeApi.strategyPlan(uid,w.id,range),debts:await Debt.list(db,uid,w.id,range),kind:w.kind,allocation_rules:await financeApi.allocationRules(uid,w.id,range),allocation_enabled:settings.rows.length?Number(settings.rows[0].enabled)===1:w.kind==='personal',categories:prefs.categories,keywords:prefs.keywords,transactions:q.rows.map(row=>({kind:String(row.kind),category:String(row.category),note:String(row.note||''),amount:Number(row.amount),date:String(row.day)})),budgets:{[range]:hard}};
 return F.salaryAllocation(temp,range);
}
function salaryText(plan){
 if(!plan)return '';
 const f=F.money,lines=['🎯 Oylik taqsimot · '+plan.month,'Jami kirim: '+f(plan.salary)];
 if(plan.reservePlan){const r=plan.reservePlan;lines.push('🛡 Yostiqcha rejasi: '+f(r.planned),'Taqsimlanadigan pul: '+f(plan.budgetSalary));if(r.redirected)lines.push('Yangi yo‘nalish: '+r.destinationLabel+' '+f(r.redirected));if(r.goal>0&&r.confirmed>=r.goal&&!r.destination)lines.push('🎉 Yostiqcha to‘ldi! Moliyaviy rejada yangi yo‘nalishni tanlang.');if(r.needsReview)lines.push('⚠️ Zaxira rejasi moslashtirildi.');if(r.essentialGap)lines.push('⚠️ Ro‘zg‘orga yetishmaydi: '+f(r.essentialGap));if(r.incomeGap)lines.push('⚠️ Majburiy xarajatlarga yetishmaydi: '+f(r.incomeGap));}
 for(const [key,label] of plan.buckets||F.SALARY_BUCKETS)lines.push(label+': '+f(plan[key]));
 if(plan.debt?.shortfall>0)lines.push('⚠️ Qarz uchun yetishmaydi: '+f(plan.debt.shortfall));
 if(plan.hardShortfall>0)lines.push('⚠️ Qat’iy limitga yetishmaydi: '+f(plan.hardShortfall));
 if(plan.leisureShortfall>0)lines.push('⚠️ Dam olish limitiga yetishmaydi: '+f(plan.leisureShortfall));
 return lines.join('\n');
}
function incomeReceipt(w,cat,amount){
 return '✅ Daromad saqlandi: '+F.money(amount)+'\n'+w.name+' · '+cat;
}
const salaryDetailsButton=()=>[{text:'📊 Taqsimot tafsilotlari',callback_data:'mn:wallets'}];

const budgetButton=()=>[{text:'🎯 Byudjet va jamg‘arma',web_app:{url:FINANCE_MINI_APP_URL+'?view=budget'}}];
async function futureView(chat,uid,w){
 const rows=await Savings.investments(db,uid,w.id),sum=Savings.investmentSummary(rows);
 const msg='🎯 Kelajak — '+w.name+'\n\n📈 Investitsiyalar\nKiritilgan: '+F.money(sum.principal)+'\nJoriy qiymat: '+F.money(sum.value)+'\nFoyda/zarar: '+(sum.profit<0?'−':'+')+F.money(Math.abs(sum.profit))+'\n'+rows.map(r=>r.name+': '+F.money(r.principal)+' → '+F.money(r.value)).join('\n')+'\n\nQo‘shish yoki bir xil nom bilan yangilash: /investitsiya Oltin | 2000000 | 2200000\nQiymatlar qo‘lda kiritiladi. Bu bank o‘tkazmasi emas va balansga qo‘shilmaydi.';
 await send(chat,msg,{reply_markup:{inline_keyboard:[[{text:'🌱 Jamg‘arma va maqsadlar',web_app:{url:FINANCE_MINI_APP_URL+'?view=budget'}}]]}});
}
async function walletText(uid,w,month){
 const ledger=await financeApi.ledger(uid,w.id,month);
 if(!ledger.allocation_enabled)return 'Bu hisobda avtomatik taqsimot o‘chiq. Mini App → Byudjet.';
 const shadow={strategy:ledger.strategy,debts:ledger.debts,kind:w.kind,allocation_rules:ledger.allocation_rules,allocation_enabled:true,categories:ledger.category_options,transactions:ledger.transactions,budgets:{[month]:ledger.budgets}};
 const current=F.walletMonth(shadow,month,ledger.savings_confirmed);
 const past=new Map(ledger.wallet_history.map(b=>[b.id,b]));
 let msg='👛 Hamyonlar — '+w.name+' · '+month;
 for(const b of current){
  const h=past.get(b.id),prior=b.savings?(h?.totalConfirmed||0):(h?.totalExpense||0);
  msg+='\n\n'+b.label+'\nReja: '+F.money(b.planned)+' · '+(b.savings?'Ajratildi: ':'To‘landi: ')+F.money(b.paid)+'\nQoldiq: '+F.money(b.remaining)+'\nOldingi oylar: '+F.money(prior)+'\nJami '+(b.savings?'tasdiqlangan: ':'sarflangan: ')+F.money(prior+b.paid);
  if(b.savings&&b.expense)msg+='\nAlohida xarajat yozuvlari: '+F.money(b.expense);
 }
 if(month===thisMonth()){const goals=F.goalWalletPlan(ledger.savings_goals,ledger.strategy,current,month);if(goals.groups.length){msg+='\n\n📅 Rejali xarajatlar (oyiga)';for(const g of goals.groups)msg+='\n'+g.label+': '+F.money(g.required)+(g.shortfall?' · yetishmaydi '+F.money(g.shortfall):'');}if(goals.unassigned)msg+='\nHamyon tanlanmagan: '+F.money(goals.unassigned);}
 return msg+'\n\nJami — tarixiy summa, bank balansi emas. Jamg‘arma: /jamgarma 300000 (shu oyning jami).';
}
async function savingsReminder(uid,w,plan){
 if(!plan?.savingsKey)return '';
 const p=Savings.progress(plan[plan.savingsKey],await Savings.read(db,uid,w.id,plan.month));
 return p.remaining?'\n🌱 Jamg‘armaga ajratish qoldi: '+F.money(p.remaining):'\n🌱 Jamg‘arma rejasi bajarildi.';
}
async function saveTelegramList(update,uid,w,chat_id,raw){
 const parsed=F.parseList(raw,w.kind);
 if(!parsed)return false;
 if(parsed.errors.length){
  const sample=parsed.errors.slice(0,5).map(e=>e.line+'-qator: '+e.reason).join('\n');
  await send(chat_id,'⚠️ Ro‘yxatdagi ayrim qatorlarni tushunmadim:\n'+sample+
   (parsed.errors.length>5?'\n... yana '+(parsed.errors.length-5)+' ta xato':'')+
   '\n\n❌ Hech bir xarajat saqlanmadi. Qatorlarni tuzatib, ro‘yxatni qaytadan yuboring.');
  return true;
 }
 const prefs=await financeApi.preferences(w);
 const result=parsed.items.map((t,i)=>({
  ...t,category:F.categoryFor({kind:w.kind,categories:prefs.categories,keywords:prefs.keywords},t.kind,t.note),
  id:randomUUID(),updateId:listLineUpdateId(update.update_id,i)
 }));
 // The durable marker survives /bekor, so Telegram retries can never recreate
 // a list that a user has already deliberately undone.
 const exists=await db.execute({sql:'SELECT update_id FROM mn_processed_lists WHERE update_id=?',args:[update.update_id]});
 if(exists.rows.length)return true;
 const day=today(),now=new Date().toISOString();
 const commands=[
  {sql:'INSERT INTO mn_processed_lists(update_id,uid,workspace_id,created) VALUES(?,?,?,?)',
   args:[update.update_id,uid,w.id,now]},
  ...result.map(t=>({
   sql:'INSERT INTO mn_transactions(id,uid,workspace_id,update_id,kind,category,amount,note,day,created) VALUES(?,?,?,?,?,?,?,?,?,?)',
   args:[t.id,uid,w.id,t.updateId,t.kind,t.category,t.amount,t.note,day,now]
  }))
 ];
 try{
  // libSQL batch("write") is a transaction: never save half a list.
  await db.batch(commands,'write');
 }catch(error){
  // Another webhook retry can race with the first request.
  const already=await db.execute({sql:'SELECT update_id FROM mn_processed_lists WHERE update_id=?',args:[update.update_id]});
  if(already.rows.length)return true;
  throw error;
 }
 const totals={income:0,expense:0},cats=new Map();
 const lines=result.map((t,i)=>{
  totals[t.kind]+=t.amount;
  if(t.kind==='expense')cats.set(t.category,(cats.get(t.category)||0)+t.amount);
  return (i+1)+'. '+(t.kind==='income'?'➕ ':'➖ ')+t.category+
   ' — '+F.money(t.amount)+' ('+t.note.slice(0,70)+')';
 });
 let answer='✅ '+result.length+' ta yozuv saqlandi\n📁 '+w.name+'\n\n'+lines.join('\n')+
  '\n\n➖ Jami xarajat: '+F.money(totals.expense)+
  (totals.income?'\n➕ Jami daromad: '+F.money(totals.income):'');
 const warnings=[];
 if(cats.size){
  const prior=await db.execute({sql:"SELECT category,COALESCE(SUM(amount),0) AS total FROM mn_transactions WHERE workspace_id=? AND kind='expense' AND day>=? AND day<? GROUP BY category",
   args:[w.id,thisMonth()+'-01',nextMonth(thisMonth())+'-01']});
  const full=Object.fromEntries(prior.rows.map(row=>[String(row.category),Number(row.total)]));
  const budget=await db.execute({sql:'SELECT category,limit_amount FROM mn_budgets WHERE workspace_id=? AND month=?',args:[w.id,thisMonth()]});
  const fixed=Object.fromEntries(budget.rows.map(row=>[String(row.category),Number(row.limit_amount)]));
  const plan=await monthlySalaryPlan(uid,w);
  for(const [cat,added] of cats){
   const limit=(fixed[cat]||0) || (plan?.targets[cat]?.limit||0);
   if(limit<=0)continue;
   const after=full[cat]||0,before=after-added;
   if(before<limit&&after>=limit)warnings.push('⛔ '+cat+': oylik limit tugadi yoki oshdi.');
   else if(before<limit*.8&&after>=limit*.8)warnings.push('⚠️ '+cat+': limitning 80% iga yetdingiz.');
  }
 }
 if(warnings.length)answer+='\n\n'+warnings.join('\n');
 const hasIncome=result.some(F.salaryIncome);
 if(hasIncome){
  const plan=await monthlySalaryPlan(uid,w);
  if(plan)answer+='\n\n'+salaryText(plan)+await savingsReminder(uid,w,plan);
 }
 answer+='\n↩️ Shu ro‘yxatni bekor qilish uchun pastdagi tugmani bosing.';
 await send(chat_id,answer.slice(0,3900),{reply_markup:{inline_keyboard:[...undo.listButton(update.update_id).inline_keyboard,...(hasIncome?[salaryDetailsButton(),budgetButton()]:[])]}});
 return true;
}

async function aiEntitlement(uid){
 const [paid,legacy,trial]=await Promise.all([pro.status(db,uid),early.status(db,uid),pro.trialStatus(db,uid)]);
 const privileged=!!legacy?.free_forever||administrator.isAdmin(uid);
 return {paid,trial,legacy:privileged,limit:pro.voiceLimit(paid.pro||privileged||trial.plan==='pro')};
}
async function proMenu(uid,chat){
 const ent=await aiEntitlement(uid),isAdmin=administrator.isAdmin(uid),sales=await pro.salesStatus(db);
 const usage=await db.execute({sql:'SELECT used FROM mn_ai_voice_usage WHERE uid=? AND period=?',args:[uid,pro.voicePeriod()]});
 const left=Math.max(0,ent.limit-Number(usage.rows[0]?.used||0));
 let msg='⭐ ME Notes — Obunalar\nAsosiy tarif: '+(ent.legacy?'Doimiy bepul':ent.paid.pro?'AI Pro':ent.trial.plan==='pro'?'Sovg‘a Pro':'Free');
 if(ent.trial.active)msg+='\nSinov: '+ent.trial.plan.toUpperCase()+' · '+new Date(ent.trial.expires).toLocaleDateString('uz-UZ',{timeZone:'Asia/Tashkent'})+' gacha (to‘lovsiz).';
 if(ent.paid.pro)msg+='\nPro muddati: '+new Date(ent.paid.expires).toLocaleDateString('uz-UZ',{timeZone:'Asia/Tashkent'});
 msg+='\n'+(aiEnabled()?'Ovozli so‘rov: '+left+'/'+ent.limit:'Ovozli AI: faqat sinov; haqiqiy yozuv yopiq.');
 const buttons=[[{text:'🆓 Free',callback_data:'aip:freeinfo'},{text:'⭐ AI Pro',callback_data:'aip:proinfo'}],[{text:'🎟 Kodni faollashtirish',callback_data:'aip:redeem'}]];
 if(Coach.freeAvailable()&&(isAdmin||ent.legacy||ent.trial.active||ent.paid.pro))buttons.push([{text:'✨ Gemini maslahat',callback_data:'aip:coach'}]);
 
 msg+='\nSavdo: '+(sales.open?'ochiq':sales.start+' · reja, hali ochilmagan');
 buttons.push([{text:'⭐ Pro xaridi — 120 Stars',callback_data:'aip:buy'}],[{text:'🎁 Bepul Pro so‘rash',callback_data:'aip:request'}]);
 if(isAdmin)buttons.push([{text:'🛡 Obuna boshqaruvi',callback_data:'aip:admin'}]);
 buttons.push([{text:'🔄 Yangilash',callback_data:'aip:menu'},{text:'🏠 Bosh menyu',callback_data:'aip:home'}]);
 await send(chat,msg,{reply_markup:{inline_keyboard:buttons}});
}
async function redeemTrial(uid,chat,code){
 const x=await pro.redeemTrialCode(db,uid,code);
 if(!x.redeemed){await send(chat,'Kod noto‘g‘ri, ishlatilgan yoki muddati tugagan.');return;}
 await send(chat,'✅ '+x.plan.toUpperCase()+' sinov tarifi faollashdi. To‘lov olinmadi.');
 await proMenu(uid,chat);
}
async function sendFreeCoach(uid,chat){
 const ent=await aiEntitlement(uid);
 if(!(ent.legacy||ent.trial.active||ent.paid.pro)||!Coach.freeAvailable()){await send(chat,'Gemini sinovi uchun administrator bergan kod kerak.');return;}
 try{
  const w=await active(uid),prefs=await financeApi.preferences(w),report=await Coach.load(db,uid,w.id,prefs.categories.expense);
  const result=await Coach.freeAdvice(db,uid,report);
  await send(chat,'✨ Gemini Free — maslahatlar\n'+result.tips.map((t,i)=>(i+1)+'. '+t).join('\n')+'\n\n'+result.notice);
 }catch(e){await send(chat,'AI sinovi: '+String(e.message||'Xatolik').slice(0,160));}
}
async function purchaseMenu(uid,chat){
   const s=await pro.salesStatus(db),ent=await aiEntitlement(uid);
   if(ent.legacy||ent.paid.pro||ent.trial.plan==='pro'){await send(chat,'Sizda Pro huquqi bor. /pro');return;}
   if(!s.open){await send(chat,'⭐ AI Pro — 120 Stars / 30 kun.\nSavdo reja sanasi: '+s.start+'. Hozir to‘lov olinmaydi.',{reply_markup:{inline_keyboard:[[{text:'🎁 Bepul Pro so‘rash',callback_data:'aip:request'}],[{text:'Orqaga',callback_data:'aip:menu'}]]}});return;}

   await send(chat,'120 Stars / 30 kun. Avtomatik uzaytirilmaydi. 300 ovozli so‘rov har kalendar oyiga; so‘rovlar limitga kiradi. AI xato qilishi mumkin. Shartlar: /terms. To‘lov yordami va qaytarish: /paysupport. Davom etish orqali shartlarni o‘qiganingizni va roziligingizni tasdiqlaysiz.',{reply_markup:{inline_keyboard:[[{text:'Roziman — 120 Stars',callback_data:'aip:accept'},{text:'Bekor',callback_data:'aip:menu'}]]}});return;
  }

async function promoMenu(uid,chat){
   const ent=await aiEntitlement(uid);
   if(ent.legacy||ent.paid.pro||ent.trial.plan==='pro'){await send(chat,'Sizda Pro huquqi bor. /pro');return;}
   await send(chat,'Admin belgilagan shartlarni bajargan bo‘lsangiz, so‘rov yuboring. Tasdiqlash avtomatik emas.',{reply_markup:{inline_keyboard:[[{text:'So‘rov yuborish',callback_data:'aip:requestconfirm'}],[{text:'Orqaga',callback_data:'aip:menu'}]]}});return;
  }

async function salesMenu(chat){
 const s=await pro.salesStatus(db);
 const [pay,req,gifts]=await Promise.all([
 db.execute("SELECT COUNT(*) n,COALESCE(SUM(stars),0) stars FROM mn_pro_star_payments p WHERE NOT EXISTS(SELECT 1 FROM mn_pro_refunds r WHERE r.charge_id=p.charge_id)"),
 db.execute("SELECT COUNT(*) n FROM mn_pro_promo_requests WHERE state='pending'"),
 db.execute({sql:'SELECT COUNT(DISTINCT uid) n FROM (SELECT uid,expires_ms,revoked_ms FROM mn_pro_promos UNION ALL SELECT uid,expires_ms,revoked_ms FROM mn_pro_trial_codes) WHERE expires_ms>? AND revoked_ms IS NULL',args:[Date.now()]})]);
 await send(chat,'🛡 Obuna boshqaruvi\nSana: '+s.start+'\nSavdo: '+(s.open?'ochiq':s.armed?'rejalashtirilgan':'pauza')+'\nAI tayyorligi: '+(s.ready?'sozlangan':'maxfiylik va API sozlamalari kutilmoqda')+'\nStars: '+pay.rows[0].stars+' · '+pay.rows[0].n+' to‘lov\nFaol sovg‘a/sinov: '+gifts.rows[0].n+'\nPromo so‘rovlar: '+req.rows[0].n+'\n/prokod ID pro 60 — shaxsiy kod\n/promogrant ID 60 TASDIQ — bevosita sovg‘a\n/probekor ID TASDIQ — bekor qilish\n/prosavdo sana YYYY-MM-DD — boshqa sana\n/procharges ID · /prorefund · /paytickets',{reply_markup:{inline_keyboard:[[{text:'🎁 Promo so‘rovlar',callback_data:'aip:requests'}],[{text:'20-dekabr',callback_data:'aip:date:2026-12-20'},{text:'5-yanvar',callback_data:'aip:date:2027-01-05'}],[{text:'Savdoni rejalashtirish',callback_data:'aip:arm'},{text:'Savdoni to‘xtatish',callback_data:'aip:pause'}],[{text:'🎟 Kod yaratish',callback_data:'aip:issue'}],[{text:'🧪 Free sinov (o‘zimga)',callback_data:'aip:self:free'},{text:'🧪 Pro sinov (o‘zimga)',callback_data:'aip:self:pro'}],[{text:'🔄 Yangilash',callback_data:'aip:admin'},{text:'⬅️ Admin',callback_data:'adm:home'}]]}});
}
async function promoQueue(chat){
 const rows=await pro.promoRequests(db);
 if(!rows.length){await send(chat,'Yangi promo so‘rov yo‘q.');return;}
 for(const r of rows)await send(chat,'🎁 Pro so‘rovi\n'+(r.name||'Ism olinmagan')+'\nID: '+r.uid+'\nShartlarni bajarganini tekshirib tasdiqlang.',{reply_markup:{inline_keyboard:[[{text:'30 kun',callback_data:'aip:gift:'+r.uid+':30'},{text:'60 kun',callback_data:'aip:gift:'+r.uid+':60'},{text:'Rad etish',callback_data:'aip:gift:'+r.uid+':0'}]]}});
}
// One-shot administrator-only audio probe; no financial entries are created.
const aiVoiceProbes=new Map();
async function adminVoiceProbe(update,uid,w,chat){
 const voice=update.message.voice;
 if(!Number.isFinite(voice.duration)||voice.duration<=0||voice.duration>30||Number(voice.file_size||0)>1000000){
  await send(chat,'Sinov uchun 30 soniyagacha ovoz yuboring. /ai_voice_test');return;
 }
 const config=pro.configured();
 if(!config.key){await send(chat,'AI kaliti topilmadi.');return;}
 const period='probe:'+today();
 const r=await pro.reserve(db,{uid,workspaceId:w.id,updateId:update.update_id,limit:3,period,dailyCap:100});
 if(r==='duplicate')return;
 if(r!=='reserved'){await send(chat,'Bugungi AI sinov limiti tugadi.');return;}
 let transcript=null,diagnostic='UNKNOWN';
 try{transcript=await pro.transcribe({api,token,voice,...config});}catch(e){diagnostic=/^[A-Z0-9_]+$/.test(e.voiceCode||'')?e.voiceCode:'UNKNOWN';console.warn('ME Notes AI voice probe:',diagnostic);}
 await db.execute({sql:"UPDATE mn_ai_voice_requests SET state='done',transcript=NULL WHERE uid=? AND update_id=?",args:[uid,update.update_id]});
 await send(chat,transcript?'✅ AI ovozni tushundi (sinov):\n'+transcript+'\n\nHech qanday moliyaviy yozuv saqlanmadi.':'⚠️ AI ovozni aniqlay olmadi yoki so‘rov bajarilmadi. Hech narsa saqlanmadi. Xato kodi: '+diagnostic+'\n/ai_voice_test');
}
async function handleVoice(update,uid,w,chat){
 if(process.env.ME_NOTES_AI_PAUSED==='1'){await send(chat,'Ovozli AI hozircha o‘chiq. Matnli yozuv ishlaydi.');return;}
 if(administrator.isAdmin(uid)&&(aiVoiceProbes.get(uid)||0)>Date.now()){
  aiVoiceProbes.delete(uid);
  await adminVoiceProbe(update,uid,w,chat);return;
 }
 const voice=update.message.voice;
 await db.execute({sql:"UPDATE mn_ai_voice_requests SET transcript=NULL,state='done' WHERE state='ready' AND created_ms<?",args:[Date.now()-86400000]});
 if(!aiEnabled()){await send(chat,administrator.isAdmin(uid)?'Ovozli AI hozircha ommaga ochilmagan. Admin sinovi: /ai_voice_test yoki Mini App → Ovozli yozuv.':'Ovozli AI hozircha o‘chiq. Matnli yozuv ishlaydi.');return;}
 if(!await pro.hasConsent(db,uid)){await send(chat,'AI ovozingizni tanlangan xizmatga yuboradi (' + pro.providerName() + '). Maxfiy ma’lumotlarni aytmang. Rozilik uchun /ai_on; bekor qilish /ai_off.');return;}
 if(!Number.isFinite(voice.duration)||voice.duration<=0||voice.duration>30||Number(voice.file_size||0)>1000000){await send(chat,'30 soniyagacha ovozli xabar yuboring.');return;}
 const ent=await aiEntitlement(uid);
 const dailyCap=Math.max(1,Math.min(10000,Number(process.env.ME_NOTES_AI_DAILY_CAP)||100));
 const r=await pro.reserve(db,{uid,workspaceId:w.id,updateId:update.update_id,limit:ent.limit,dailyCap});
 if(r==='duplicate')return;
 if(r!=='reserved'){await send(chat,r==='limit'?'Bu oy ovozli limit tugadi. /pro':'AI umumiy limiti tugadi. Matnli yozuvdan foydalaning.');return;}
 let transcript=null;
 try{transcript=await pro.transcribe({api,token,voice,...pro.configured()});}catch(_){}
 await pro.finish(db,update.update_id,uid,transcript);
 if(!transcript){await send(chat,'Ovozni aniq tushunmadim. Matnda yozing. AI so‘rovi limitga kirdi.');return;}
 // Explicit review before financial data is saved.
 const used=await db.execute({sql:'SELECT used FROM mn_ai_voice_usage WHERE uid=? AND period=?',args:[uid,pro.voicePeriod()]});
 const left=Math.max(0,ent.limit-Number(used.rows[0]?.used||0));
 await send(chat,'🎙 AI tushungan yozuvlar (hali saqlanmadi):\n'+transcript+'\n\nHisob: '+w.name+'\nOvozli limit: '+left+'/'+ent.limit+' ta qoldi. Xato bo‘lsa bekor qiling va matnli yozuv yuboring.',{reply_markup:{inline_keyboard:[[{text:'✅ Saqlash',callback_data:'aiv:'+update.update_id},{text:'✕ Bekor',callback_data:'aix:'+update.update_id}]]}});
}
async function confirmVoice(uid,cb,cmd){
 const id=Number(cmd.slice(4));
 if(!Number.isSafeInteger(id)||id<0)return;
 const q=await db.execute({sql:"SELECT workspace_id,transcript,created_ms FROM mn_ai_voice_requests WHERE uid=? AND update_id=? AND state='ready'",args:[uid,id]});
 const v=q.rows[0];
 if(!v){await api('answerCallbackQuery',{callback_query_id:cb.id,text:'Bu yozuv mavjud emas yoki ishlatilgan.'});return;}
 await api('answerCallbackQuery',{callback_query_id:cb.id});
 const chat=cb.message.chat.id;
 const clear=()=>db.execute({sql:"UPDATE mn_ai_voice_requests SET state='done',transcript=NULL WHERE uid=? AND update_id=? AND state='ready'",args:[uid,id]});
 if(cmd.startsWith('aix:')||Date.now()-Number(v.created_ms)>86400000||!await pro.hasConsent(db,uid)){await clear();await send(chat,'AI yozuvi bekor qilindi yoki muddati tugadi.');return;}
 const w=await active(uid);
 if(!w||w.id!==v.workspace_id){await send(chat,'Avval dastlabki hisobni tanlang. Yozuv saqlanmadi.');return;}
 const raw=pro.normalizeTranscript(v.transcript);
 if(!raw){await clear();return;}
 // Existing deterministic parser and durable update markers prevent duplicate writes.
 // The original voice update_id is retained for retries.
 const closed=await db.execute({sql:'SELECT 1 FROM mn_closed_months WHERE workspace_id=? AND month=?',args:[w.id,thisMonth()]});
 if(closed.rows.length){await send(chat,'Bu oy yopilgan. Yozuv saqlanmadi.');return;}
 if(raw.includes('\n')){
  if(!await saveTelegramList({update_id:id},uid,w,chat,raw)){await send(chat,'Ro‘yxatni matnda qayta yuboring.');return;}
 }else{
  const parsed=F.parseFast(raw,w.kind);
  if(!parsed){await send(chat,'Yozuvni matnda qayta yuboring.');return;}
  const prefs=await financeApi.preferences(w);
  const category=F.categoryFor({kind:w.kind,categories:prefs.categories,keywords:prefs.keywords},parsed.kind,parsed.note);
  const savedId=await undo.saveSingle(db,{uid,workspaceId:w.id,updateId:id,kind:parsed.kind,category,amount:parsed.amount,note:parsed.note,day:today()});
  if(savedId)await send(chat,'✅ Ovozli yozuv saqlandi\n'+category+' — '+F.money(parsed.amount),{reply_markup:undo.singleButton(savedId)});
 }
 await clear();
}
async function openingPrompt(chat,uid,w,force=false){
 if(!w)return;
 const month=thisMonth(),info=await Savings.openingInfo(db,uid,w.id,month,true);
 if(!force&&(!Number(info.has_history)||info.confirmed!==null))return;
 if(force){
  await send(chat,'📅 '+month+' · '+w.name+'\nBoshlang‘ich qoldiq: '+F.money(Number(info.net))+(info.confirmed!==null?' (tasdiqlangan)':' (hisobiy)')+'\nHaqiqiy oy boshidagi qoldiqni yozing: /qoldiq 750000. Bu yangi daromad emas.');return;
 }
 const n=Number(info.net);
 if(Savings.openingAmount(n)===null||!await Savings.claimOpeningPrompt(db,uid,w.id,month,n))return;
 try{
  await send(chat,'📅 Yangi oy — '+month+'\n📂 '+w.name+'\nO‘tgan oydan hisobiy qoldiq: '+F.money(n)+'\nOy boshida haqiqatan shuncha pul qolganmi? Jamg‘arma va investitsiyani alohida qayd eting; bu qoldiq yangi daromadga qo‘shilmaydi.',{reply_markup:{inline_keyboard:[[{text:'✅ Ha, tasdiqlash',callback_data:'carry:y:'+w.id+':'+month}],[{text:'✏️ Boshqa summa',callback_data:'carry:e:'+w.id+':'+month},{text:'Keyinroq',callback_data:'carry:l:'+w.id+':'+month}]]}});
 }catch(err){
  await db.execute({sql:'DELETE FROM mn_month_opening WHERE uid=? AND workspace_id=? AND month=? AND confirmed IS NULL',args:[uid,w.id,month]});throw err;
 }
}
async function handleMessage(update){
 const m=update.message;
 if(!m)return;
 if(m.chat?.type==='group'||m.chat?.type==='supergroup'){
  await communityBot.handleGroupMessage(m);return;
 }
 if(m.chat?.type!=='private'||m.chat.id!==m.from?.id)return;
 const uid=await ensure(m.from.id),chat_id=m.chat.id;
 await administrator.capture(db,m.from);
 if(m.refunded_payment){
  await pro.recordRefund(db,uid,m.refunded_payment);
  return;
 }
 if(m.successful_payment){
  const paid=await pro.recordStars(db,uid,m.successful_payment);
  if(paid.inserted)await send(chat_id,'✅ AI Pro faollashtirildi. Muddat: '+new Date(paid.expires).toISOString().slice(0,10)+' (UTC).');
  return;
 }
 if(await communityBot.handlePrivateMessage(m))return;
 const w=await active(uid);
 if(m.voice){await send(chat_id,'Ovozli yozuv hozircha mavjud emas. Har qatorda bittadan matn yozing, masalan: 25 ming taksi.');return;}
 if(typeof m.text!=='string')return;
 const text=m.text.trim(),command=text.split(/\s+/)[0].replace(/@[\w]+$/,'').toLowerCase();
 if(['/kun','/farq','/hafta','/tuzat','/kredit_hisob','/kredit_yopish'].includes(command)){
  if(!w){await send(chat_id,'Faol hisob topilmadi.');return;}
  const raw=text.replace(/^\/[^\s]+\s*/,'').trim(),day=today(),month=thisMonth(),f=F.money;
  try{
   if(command==='/kun'){
    const n=Daily.amount(raw);
    if(!raw){const current=await Daily.get(db,uid,w.id,day);await send(chat_id,'📅 '+w.name+' · '+day+'\nHisobiy qoldiq: '+f(await Daily.expected(db,uid,w.id,day))+(current?'\nOxirgi kiritilgan haqiqiy qoldiq: '+f(Number(current.actual)):'')+'\nShu hisobdagi naqd pul va kartalardagi jami qoldiqni yozing: /kun 850000. Bir pulni ikki marta sanamang.');return;}
    if(n===null)throw Error('Misol: /kun 850000 (butun so‘mda)');
    const r=await Daily.snapshot(db,{uid,wid:w.id,actual:n,updateId:update.update_id,day});
    if(r.already){await send(chat_id,'Bu qoldiq avval saqlangan yoki yangi tekshiruv mavjud. /kun');return;}
    const difference=Number(r.expected)-Number(r.actual);
    let msg='✅ Kunlik qoldiq — '+w.name+' · '+day+'\nHisobiy: '+f(Number(r.expected))+'\nHaqiqiy: '+f(Number(r.actual));
    if(difference>0)msg+='\nAniqlanmagan farq: '+f(difference)+'\nQarz, karta o‘tkazmasi va unutilgan kirim/chiqimlarni tekshiring. Agar bu haqiqatan yozilmagan xarajat bo‘lsa: /farq '+difference+' TASDIQ';
    else if(difference<0)msg+='\nHaqiqiy qoldiq '+f(-difference)+' ko‘p. Unutilgan daromad yoki qoldiqni tekshiring; avtomatik daromad yozilmadi.';
    else msg+='\nHisob mos keldi.';
    await send(chat_id,msg+'\nHozircha daromad va xarajat o‘zgarmadi. /hafta');return;
   }
   if(command==='/farq'){
    const m=raw.match(/^(\d+)\s+TASDIQ$/i);
    if(!m)throw Error('Avval /kun orqali farqni ko‘ring. Misol: /farq 80000 TASDIQ');
    const cats=(await financeApi.preferences(w)).categories,category=cats.expense.includes('Boshqa xarajatlar')?'Boshqa xarajatlar':F.fallbackCategory(cats,'expense');
    const r=await Daily.confirm(db,{uid,wid:w.id,missing:Number(m[1]),updateId:update.update_id,category,day});
    if(r.already){await send(chat_id,'Bu tasdiq avval ishlatilgan.');return;}
    await send(chat_id,'✅ '+f(r.amount)+' «'+category+'» kategoriyasiga yozildi. /hafta orqali summani yoki kategoriyani tuzatish mumkin.',{reply_markup:undo.singleButton(r.id)});return;
   }
   if(command==='/hafta'){
    const rows=await Daily.weekly(db,uid,w.id,day);
    let msg='📅 Oxirgi 7 kun — '+w.name+'\n';
    if(!rows.length)msg+='Qoldiq tekshiruvlari yo‘q. /kun 850000';
    for(const r of rows){const difference=Number(r.expected)-Number(r.actual);msg+='\n'+r.day+' · haqiqiy '+f(Number(r.actual))+'\nTekshiruv paytidagi farq: '+(difference<0?'−':'+')+f(Math.abs(difference))+(r.adjusted!=null?'\nXarajat sifatida: '+f(Number(r.adjusted))+' · '+r.adjusted_category:'\nFarq xarajat sifatida yozilmagan.');}
    msg+='\n\nFarqlar yig‘ilmaydi: bir xil yozilmagan summa bir necha kunda takror ko‘rinishi mumkin.\nTasdiqlangan farqni tuzatish: /tuzat YYYY-MM-DD | 30000 | Boshqa\n0 yozilsa faqat tasdiqlangan farq xarajati o‘chadi. Keyin /kun bilan hisobni qayta tekshiring.';
    await send(chat_id,msg);return;
   }
   if(command==='/tuzat'){
    const [date,rawAmount,category,...extra]=raw.split('|').map(x=>x.trim()),n=Daily.amount(rawAmount);
    const cats=(await financeApi.preferences(w)).categories.expense;
    if(extra.length||n===null||(n>0&&!cats.includes(category)))throw Error('Misol: /tuzat '+day+' | 30000 | '+F.fallbackCategory({expense:cats},'expense')+'. Kategoriyalar: '+cats.join(', '));
    const r=await Daily.correct(db,{uid,wid:w.id,day:date,actualAmount:n,category,updateId:update.update_id,today:day});
    await send(chat_id,r.already?'Bu tuzatish avval ishlatilgan.':'✅ Farq yozuvi tuzatildi. /kun orqali joriy qoldiqni qayta tekshiring.');return;
   }
   const [id,rawCash,rawRemaining,confirmation,...extra]=raw.split(/\s+/),cash=Daily.amount(rawCash);
   if(cash===null||cash<1||extra.length)throw Error('Misol: /kredit_hisob ID 1800000. ID /qarzlar da. Faqat bank ko‘rsatgan yopish summasini kiriting.');
   if(command==='/kredit_hisob'){
    if(rawRemaining!==undefined)throw Error('Misol: /kredit_hisob ID 1800000');
    const q=await Debt.settlementQuote(db,{uid,wid:w.id,id,cash,month});
    await send(chat_id,'💳 '+q.name+'\nJadval qoldig‘i: '+f(q.remaining)+'\nBank ko‘rsatgan yopish: '+f(q.cash)+'\nFarq (tejalishi mumkin): '+f(q.saving)+'\nBu taxmin emas, siz kiritgan bank summasi bilan taqqoslash. Bankda haqiqatda to‘lab, yopilganidan keyin: /kredit_yopish '+id+' '+cash+' '+q.remaining+' TASDIQ');return;
   }
   const expectedRemaining=Daily.amount(rawRemaining);
   if(expectedRemaining===null||confirmation?.toUpperCase()!=='TASDIQ')throw Error('Avval /kredit_hisob bilan hisoblang. Faqat bankda haqiqiy yopish amalga oshganda tasdiqlang.');
   const q=await Debt.settleBank(db,{uid,wid:w.id,id,cash,expectedRemaining,updateId:update.update_id,month});
   await send(chat_id,q.already?'Bu yopish avval saqlangan.':'✅ Kredit yopildi: '+q.name+'\nPuldan ayirildi: '+f(q.cash)+'\nJadvaldan chiqarilgan ustama/farq: '+f(q.saving)+'\nBot bankka to‘lov qilmaydi; faqat hisobni yangiladi.');return;
  }catch(e){await send(chat_id,'⚠️ '+String(e.message).slice(0,330));return;}
 }
 if(/^\/?kreditlar?\b/i.test(text)||text.split(/\r?\n/).some(l=>(l.match(/\|/g)||[]).length>=2)&&!command.startsWith('/')){
  if(!w)return;
  try{
   const draft=F.bankImportDraft(text,thisMonth());
   if(!draft?.confirmed){await send(chat_id,'Kreditlarni saqlash uchun birinchi qatorga TASDIQ qo‘shing. Masalan: Kreditlar keyingi oy TASDIQ\nBank A: 250000 x 6\nJami qoldiq oylik × oy hisoblanadi; farq bo‘lsa nom | qoldiq | oylik | oy shaklini ishlating.');return;}
   const r=await financeApi.execute(uid,{action:'debt_import_bank',workspace_id:w.id,op_id:'bank-msg:'+uid+':'+update.update_id,text:draft.text});
   if(r.already){await send(chat_id,'Bu kreditlar ro‘yxati avval saqlangan. Takroran yozilmadi.');return;}
   await send(chat_id,'✅ '+r.count+' ta bank krediti saqlandi.\nHisob: '+w.name+'\nBoshlanish: '+r.month+'\nJami qoldiq: '+F.money(r.total)+'\nBirinchi oy to‘lovi: '+F.money(r.monthly)+'\nPul qoldig‘i va daromad o‘zgarmadi. Kreditlar Qarzdorlik bo‘limida darhol ko‘rinadi. To‘lov kuni yozilmagan bo‘lsa, eslatma umumiy sozlamaga bog‘liq.');
  }catch(e){await send(chat_id,'⚠️ Kreditlar saqlanmadi. '+(/UNIQUE|NOT NULL|constraint/i.test(String(e.message))?'Takroriy kredit nomi yoki yozuv. Ro‘yxatni tekshiring.':String(e.message).slice(0,220)));}
  return;
 }
 if(command==='/qoldiq'){
  if(!w)return;
  const raw=text.split(/\s+/).slice(1).join(' ');
  if(!raw){await openingPrompt(chat_id,uid,w,true);return;}
  const n=Savings.openingAmount(raw);
  if(n===null){await send(chat_id,'Qoldiqni butun so‘mda kiriting: /qoldiq 750000');return;}
  const result=await db.execute(Savings.openingWrite(uid,w.id,thisMonth(),n,update.update_id));
  await send(chat_id,Number(result.rowsAffected)?'✅ Oy boshidagi qoldiq: '+F.money(n)+'\nYangi daromad sifatida yozilmadi.':'Qoldiq o‘zgarmadi: oy yopilgan yoki so‘rov eskirgan.');return;
 }
 // A monthly question must never prevent the original income or expense from saving.
 if(w)try{await openingPrompt(chat_id,uid,w);}catch(e){console.error('Opening prompt failed:',String(e.message).slice(0,100));}
 if(command==='/reklama'){
  if(!administrator.isAdmin(uid)){await send(chat_id,'Bu buyruq administrator uchun.');return;}
  await require('./promo-card.cjs').sendPromo(api,chat_id,m);return;
 }
 if(await adminBot.handleMessage(uid,text))return;
 if(command==='/share'){await send(chat_id,'ME Notes — bepul moliyaviy kundalik. Do‘stlaringizga ulashing!',{reply_markup:{inline_keyboard:[[{text:'↗ Ulashish',url:'https://t.me/share/url?url=https%3A%2F%2Ft.me%2FME_notes_bot&text=ME%20Notes%20%E2%80%94%20bepul%20moliyaviy%20kundalik'}]]}});return;}
 if(command==='/manaman'){await send(chat_id,'ManAmaN — Telegram savdo botlari, Mini App va Instagram avtomatlashtirish. Tanishing yoki ixtiyoriy bog‘laning.',{reply_markup:{inline_keyboard:[[{text:'ManAmaN bilan bog‘lanish',url:'https://t.me/manaman_service_bot'}]]}});return;}
 // Public edition: legacy payment support/refunds remain available, but no new purchases or AI requests.
 if(command==='/ai_off'){await pro.consent(db,uid,false);return;}
 if(/^\/(?:ai(?:_|$)|pro(?:$|kod$|bekor$|savdo$|stats$)|tarif$|kod$|promogrant$|promolar$)/.test(command)||/^MN-[0-9A-F]{32}$/i.test(text)){
  await send(chat_id,'ME Notes endi barcha uchun bepul. Obuna, promo kod va AI xizmatlari talab qilinmaydi.',{reply_markup:await choose(uid)});return;
 }
 if(command==='/ai_murabbiy'){await sendFreeCoach(uid,chat_id);return;}
 if(command==='/ai_voice_test'&&administrator.isAdmin(uid)){
  aiVoiceProbes.set(uid,Date.now()+5*60000);
  await send(chat_id,'🎙 Faqat sinov: 5 daqiqa ichida bitta 30 soniyagacha ovoz yuboring. '+pro.providerName()+' ovozni qayta ishlaydi. Faqat uydirma misol ayting: 25 ming taksi, 100 ming bozor. Shaxsiy yoki haqiqiy moliyaviy ma’lumot yubormang. Hisobga hech narsa yozilmaydi. Kuniga 3 ta sinov.');
  return;
 }
 if(command==='/ai_text_test'&&administrator.isAdmin(uid)){
  const key=process.env.GEMINI_API_KEY,model=process.env.GEMINI_MODEL||'gemini-3.1-flash-lite';
  if(!key||!/^[a-zA-Z0-9._-]+$/.test(model)){await send(chat_id,'Gemini konfiguratsiyasi noto‘g‘ri.');return;}
  const gate=await pro.reserve(db,{uid,workspaceId:w.id,updateId:update.update_id,limit:3,period:'text-probe:'+today(),dailyCap:100});
  if(gate==='duplicate')return;
  if(gate!=='reserved'){await send(chat_id,'Bugungi matnli sinov limiti tugadi.');return;}
  const start=Date.now();
  let msg='';
  try{
   const response=await fetch('https://generativelanguage.googleapis.com/v1beta/models/'+model+':generateContent',{method:'POST',headers:{'x-goog-api-key':key,'content-type':'application/json'},body:JSON.stringify({contents:[{parts:[{text:'Reply with exactly OK.'}]}],generationConfig:{maxOutputTokens:128,...(/^gemini-3(?:[.-]|$)/.test(model)?{thinkingConfig:{thinkingLevel:'MINIMAL'}}:{})}}),signal:AbortSignal.timeout(45000)});
   const result=await response.json().catch(()=>({}));
   const status=String(result.error?.status||'').replace(/[^A-Z_]/g,'').slice(0,60);
   const visible=(result.candidates?.[0]?.content?.parts||[]).filter(p=>!p.thought).map(p=>p.text||'').join('').trim();
   msg=response.ok?(visible?'✅ Gemini matnli so‘rov muvaffaqiyatli.':'⚠️ Gemini HTTP 200, lekin matnli javob bo‘sh.'):'⚠️ Gemini HTTP '+response.status+' '+status;
  }catch(e){
   const raw=String(e.cause?.code||e.code||e.name||'UNKNOWN');
   const code=/^[A-Za-z0-9_]+$/.test(raw)?raw:'UNKNOWN';
   msg='⚠️ Gemini tarmoq xatosi: '+code;
  }
  await db.execute({sql:"UPDATE mn_ai_voice_requests SET state='done',transcript=NULL WHERE uid=? AND update_id=?",args:[uid,update.update_id]});
  await send(chat_id,msg+' · '+Math.round((Date.now()-start)/1000)+' s. Model: '+model+'. Hisob yozuvi yaratilmadi.');
  return;
 }
 if(command==='/ai_test'&&administrator.isAdmin(uid)){
  const key=process.env.GEMINI_API_KEY,model=process.env.GEMINI_MODEL||'gemini-3.1-flash-lite';
  if(!key){await send(chat_id,'Gemini API kaliti serverda topilmadi.');return;}
  if(!/^[a-zA-Z0-9._-]+$/.test(model)){await send(chat_id,'Gemini model nomi noto‘g‘ri.');return;}
  try{
   const r=await fetch('https://generativelanguage.googleapis.com/v1beta/models/'+model,{headers:{'x-goog-api-key':key},signal:AbortSignal.timeout(10000)});
   await send(chat_id,r.ok?'✅ Gemini kaliti va model tekshirildi. Hali ovozli AI yoqilmagan.':'Gemini model tekshiruvi: HTTP '+r.status);
  }catch(_){await send(chat_id,'Gemini ulanishini tekshirib bo‘lmadi.');}
  return;
 }
 if(command==='/murabbiy'){
  const day=F.today(),month=text.split(/\s+/)[1]||day.slice(0,7);
  if(!F.validMonth(month)){await send(chat_id,'Oy noto‘g‘ri. Misol: /murabbiy 2026-11');return;}
  const prefs=await financeApi.preferences(w),r=await Coach.load(db,uid,w.id,prefs.categories.expense,day,month);
  const period=r.current||r.fortnight||r.weekly;
  const cal=r.calendar;
  let msg='💡 Moliyaviy murabbiy — '+w.name+'\n'+cal.month+' · Oylik hisob\nKirim: '+F.money(cal.income)+'\nChiqim: '+F.money(cal.expense)+'\nHisobiy qoldiq: '+F.money(cal.net);
  if(period){
   const n=r.current?30:r.fortnight?15:7;
   msg+='\n\nMaslahatlar · '+n+' kun ('+period.from+' — '+period.to+')\nMaslahat faqat shu davr yozuvlariga asoslangan.';
   if(r.shortAdvice?.length)msg+='\n\n'+r.shortAdvice.map((s,i)=>(i+1)+'. '+s).join('\n');
  }else msg+='\n'+(r.future?'Kelajak oy uchun maslahat hali mavjud emas.':'Maslahat uchun 7 kun va kamida 2 faol kun kerak.');
  await send(chat_id,msg.slice(0,3900)+'\nTo‘liq tahlil va kalkulyator: Mini App → Hisobot → Me Mentor.');return;
 }
 if(command==='/pro'||command==='/tarif'){await proMenu(uid,chat_id);return;}
 if(command==='/prokod'&&administrator.isAdmin(uid)){
  const [,target,plan='pro',rawDays='30']=text.split(/\s+/);
  if(!administrator.validUid(target)||!['free','pro'].includes(plan)||!/^[0-9]{1,3}$/.test(rawDays)||Number(rawDays)<1||Number(rawDays)>365){await send(chat_id,'Misol: /prokod ID pro 30 yoki /prokod ID free 7');return;}
  const x=await pro.createTrialCode(db,target,plan,Number(rawDays));
  await send(chat_id,'🎟 '+x.plan.toUpperCase()+' sinov kodi · '+x.days+' kun\nFaqat belgilangan ID uchun; 7 kun ichida faollashtiriladi. To‘lov olinmaydi.\nFoydalanuvchiga yuboring:\n/kod '+x.code);return;
 }
 if(command==='/kod'||/^MN-[0-9A-F]{32}$/i.test(text)){
  const code=command==='/kod'?text.split(/\s+/)[1]:text;
  if(!code){await send(chat_id,'Administrator bergan MN- kodini shu chatga yuboring.');return;}
  await redeemTrial(uid,chat_id,code);return;
 }
 if(command==='/probekor'&&administrator.isAdmin(uid)){
  const [,target,confirm]=text.split(/\s+/);
  if(!administrator.validUid(target)||confirm!=='TASDIQ'){await send(chat_id,'Misol: /probekor ID TASDIQ');return;}
  const count=await pro.revokeTrials(db,target);
  await send(chat_id,count+' ta sinov kodi bekor qilindi. Doimiy bepul va haqiqiy to‘lov huquqlari o‘zgarmadi.');return;
 }
 if(command==='/promogrant'&&administrator.isAdmin(uid)){
  const [,target,rawDays,confirm]=text.split(/\s+/),days=Number(rawDays);
  if(!administrator.validUid(target)||!Number.isInteger(days)||days<1||days>365||confirm!=='TASDIQ'){await send(chat_id,'Misol: /promogrant ID 60 TASDIQ');return;}
  await pro.grantPro(db,target,days);
  await send(chat_id,'✅ '+days+' kunlik Pro sovg‘a berildi. To‘lov olinmadi.');
  await send(Number(target),'🎁 Sizga '+days+' kunlik bepul Pro berildi! /pro').catch(()=>{});return;
 }
 if(command==='/promolar'&&administrator.isAdmin(uid)){await promoQueue(chat_id);return;}
 if(command==='/prosavdo'&&administrator.isAdmin(uid)){
  const [,action,value,confirm]=text.split(/\s+/);
  if(action==='sana'&&value){try{await pro.setSales(db,{start:value});}catch(e){await send(chat_id,e.message);return;}}
  else if(action==='yoq'&&value==='TASDIQ')await pro.setSales(db,{armed:true});
  else if(action==='ochir'&&value==='TASDIQ')await pro.setSales(db,{armed:false});
  else if(action){await send(chat_id,'/prosavdo sana 2027-01-05 yoki /prosavdo yoq TASDIQ yoki /prosavdo ochir TASDIQ');return;}
  await salesMenu(chat_id);return;
 }
 if(command==='/terms'){await send(chat_id,'ME Notes — bepul moliyaviy kundalik. Hisob-kitob, taqsimot va murabbiy mavjud. Hisobiy qoldiq bankdagi haqiqiy qoldiq emas. Eski to‘lovlar bo‘yicha yordam: /paysupport.');return;}
 if(command==='/privacy'){await send(chat_id,'ME Notes yozuvlarni tanlangan hisobda saqlaydi. Moliyaviy hisoblar va tavsiyalar algoritm bilan hisoblanadi; Gemini va Groq faol emas. Shaxsiy moliyaviy yozuvlar reklama uchun ishlatilmaydi. Hisob ma’lumotlarini o‘chirish: Mini App → Sozlamalar. Eski to‘lov yozuvlari nizolar va qaytarish uchun saqlanadi.');return;}
 if(command==='/paysupport'){
  const note=text.slice(text.indexOf(' ')+1).trim();
  if(!text.includes(' ')||!note){await send(chat_id,'To‘lov muammosini shaxsiy chatda yuboring: /paysupport Muammo tavsifi. Xabar ME Notes administratoriga yuboriladi. Karta raqami, parol yoki chekdagi shaxsiy ma’lumotlarni kiritmang.');return;}
  if(note.length>500){await send(chat_id,'Xabar 500 belgidan oshmasin.');return;}
  const recent=await db.execute({sql:'SELECT COUNT(*) n FROM mn_pro_support WHERE uid=? AND created_ms>=?',args:[uid,Date.now()-86400000]});
  if(Number(recent.rows[0].n)>=3){await send(chat_id,'Bugungi yordam so‘rovlari limiti tugadi.');return;}
  const r=await db.execute({sql:'INSERT INTO mn_pro_support(uid,message,created_ms) VALUES(?,?,?) RETURNING id',args:[uid,note,Date.now()]});
  const id=String(r.rows[0].id);
  const admins=String(process.env.ME_NOTES_ADMIN_IDS||'').split(/[,\s;]+/).filter(administrator.validUid);
  await Promise.allSettled(admins.map(target=>send(Number(target),'💬 To‘lov yordami #'+id+'\nID: '+uid+'\n'+note+'\nJavob: /payreply '+id+' Javob matni')));
  await send(chat_id,'Yordam so‘rovi #'+id+' saqlandi. Administrator javob beradi.');return;
 }
 if(administrator.isAdmin(uid)&&command==='/paytickets'){
  const r=await db.execute({sql:'SELECT id,uid,message FROM mn_pro_support WHERE closed_ms IS NULL ORDER BY id DESC LIMIT 5'});
  await send(chat_id,r.rows.length?r.rows.map(x=>'#'+x.id+' · '+x.uid+'\n'+x.message).join('\n\n'):'Ochiq yordam so‘rovlari yo‘q.');return;
 }
 if(administrator.isAdmin(uid)&&command==='/payreply'){
  const match=/^\/payreply\s+(\d+)\s+([\s\S]{1,500})$/u.exec(text);
  if(!match){await send(chat_id,'Misol: /payreply 1 To‘lovingiz tekshirildi');return;}
  const r=await db.execute({sql:'SELECT uid FROM mn_pro_support WHERE id=? AND closed_ms IS NULL',args:[Number(match[1])]});
  if(!r.rows.length){await send(chat_id,'Ochiq so‘rov topilmadi.');return;}
  await send(Number(r.rows[0].uid),'ME Notes yordam #'+match[1]+':\n'+match[2]);
  await db.execute({sql:'UPDATE mn_pro_support SET closed_ms=? WHERE id=?',args:[Date.now(),Number(match[1])]});
  await send(chat_id,'Javob yuborildi.');return;
 }
 if(administrator.isAdmin(uid)&&command==='/prostats'){
  const [p,r,v]=await Promise.all([
   db.execute("SELECT COUNT(*) n,COALESCE(SUM(stars),0) stars FROM mn_pro_star_payments p WHERE NOT EXISTS(SELECT 1 FROM mn_pro_refunds r WHERE r.charge_id=p.charge_id)"),
   db.execute("SELECT COUNT(*) n FROM mn_pro_refunds"),
   db.execute({sql:'SELECT COALESCE(SUM(used),0) n FROM mn_ai_voice_usage WHERE period=?',args:[pro.voicePeriod()]})
  ]);
  await send(chat_id,'AI Pro boshqaruvi\nAI: '+(aiEnabled()?'faol':'o‘chiq')+'\nStars: '+((await starsEnabled())?'faol':'o‘chiq')+'\nTo‘lovlar: '+p.rows[0].n+' · '+p.rows[0].stars+' Stars\nQaytarishlar: '+r.rows[0].n+'\nBu oy ovozli so‘rovlar: '+v.rows[0].n+'\nYordam: /paytickets\nTo‘lov tarixi: /procharges ID');return;
 }
 if(administrator.isAdmin(uid)&&command==='/procharges'){
  const target=text.split(/\s+/)[1];if(!administrator.validUid(target)){await send(chat_id,'Misol: /procharges 123456789');return;}
  const r=await db.execute({sql:'SELECT p.charge_id,p.stars,p.paid_ms,r.refunded_ms FROM mn_pro_star_payments p LEFT JOIN mn_pro_refunds r ON p.charge_id=r.charge_id WHERE p.uid=? ORDER BY p.paid_ms DESC LIMIT 8',args:[target]});
  await send(chat_id,(r.rows.length?r.rows.map(x=>x.stars+' Stars · '+new Date(Number(x.paid_ms)).toISOString().slice(0,10)+(x.refunded_ms?' · qaytarilgan':'')+'\n'+x.charge_id).join('\n\n'):'To‘lov topilmadi.')+'\n\nQaytarish: /prorefund ID CHARGE_ID TASDIQ');return;
 }
 if(administrator.isAdmin(uid)&&command==='/prorefund'){
  const [,target,charge,confirm]=text.split(/\s+/);
  if(!administrator.validUid(target)||!charge||charge.length>256||confirm!=='TASDIQ'){await send(chat_id,'Qaytarishdan oldin /procharges ID orqali tekshiring. /prorefund ID CHARGE_ID TASDIQ');return;}
  try{await pro.refundCharge(db,api,target,charge);await send(chat_id,'✅ Stars qaytarildi va Pro muddati qayta hisoblandi.');}
  catch(e){await send(chat_id,'Qaytarish tasdiqlanmadi. To‘lov tarixini tekshiring.');}
  return;
 }
 if(command==='/ai_on'&&!aiEnabled()&&administrator.isAdmin(uid)&&Coach.freeAvailable()){aiVoiceProbes.set(uid,Date.now()+5*60000);await send(chat_id,'Gemini Free sinovi: 5 daqiqa ichida 30 soniyagacha faqat uydirma misol ayting. Ism, haqiqiy summa yoki shaxsiy ma’lumot yubormang. Hisobga yozilmaydi. AI maslahat: /ai_murabbiy.');return;}
 if(command==='/ai_on'){if(!aiEnabled()){await send(chat_id,'Ovozli AI hozircha o‘chiq.');return;}await send(chat_id,''+pro.providerName()+' ovozingizni qayta ishlaydi. Moliyaviy yozuvni faqat tasdiqdan keyin saqlaymiz. Maxfiylik: /privacy. Ovozli AI faqat 18 yoshdan kattalar uchun. 18 yoshga to‘lganingizni va roziligingizni tasdiqlaysizmi?',{reply_markup:{inline_keyboard:[[{text:'18+ va roziman',callback_data:'aip:consent:'+pro.provider()}]]}});return;}
 if(command==='/ai_off'){aiVoiceProbes.delete(uid);await pro.consent(db,uid,false);await db.execute({sql:"UPDATE mn_ai_voice_requests SET transcript=NULL,state='done' WHERE uid=? AND state='ready'",args:[uid]});await send(chat_id,'AI roziligi bekor qilindi. Matnli yozuv ishlaydi.');return;}
 if(command==='/start'){
  const start=text.split(/\s+/)[1];
  // Old subscription deep links open the same free welcome menu.
  try{await api('setChatMenuButton',{chat_id,menu_button:financeMenuButton()});}
  catch(e){console.error('ME Notes chat menu setup failed:',String(e.message).slice(0,100));}
  await send(chat_id,'📒 ME Notes — bepul\n📂 Faol hisob: '+w.name+'\n\n✍️ Xarajat va daromadni shu chatning o‘zida yozishingiz mumkin!\n➖ Xarajat: 25 ming taksi\n➕ Daromad: +3 mln oylik\n📊 Hisobot: /hisobot\n\n❓ Quyidagi Yordam tugmasida boshqa buyruqlar ham bor.\n📱 Mini App: pastdagi Menyu yoki bot profilidagi Ochish.',{reply_markup:await choose(uid)});return;
 }
 if(command==='/hisob'){await send(chat_id,'Faol hisob: '+w.name+'\nHisobni tanlang yoki boshqaring:',{reply_markup:await choose(uid,true)});return;}
 if(command==='/yordam'||command==='/help'){await send(chat_id,help);return;}
 if(command==='/kelajak'||command==='/investitsiyalar'||command==='/investitsiya'){
  if(!w){await send(chat_id,'Faol hisob topilmadi.');return;}
  if(command==='/investitsiya'){
   const g=Savings.parseInvestment(text.slice(command.length).trim());
   if(!g){await send(chat_id,'Misol: /investitsiya Oltin | 2000000 | 2200000\nNom | Kiritilgan jami | Joriy qiymat');return;}
   if(!await Savings.saveInvestment(db,uid,w.id,g,update.update_id)){await send(chat_id,'Yozuv saqlanmadi: limit, eski so‘rov yoki hisob yopilgan.');return;}
  }
  await futureView(chat_id,uid,w);return;
 }
 if(command==='/jamgarma'||command==='/maqsad'||command==='/maqsadlar'){
  const args=text.slice(text.indexOf(' ')>=0?text.indexOf(' '):text.length).trim();
  if(!w){await send(chat_id,'Faol hisob topilmadi.');return;}
  if(command==='/jamgarma'){
   if(args){
    const n=Savings.amount(args);
    if(n===null){await send(chat_id,'Bu oy haqiqatan ajratgan JAMI summani raqamlarda yozing: /jamgarma 300000. Bu qo‘shimcha kirim yoki xarajat emas.');return;}
    const changed=await Savings.set(db,uid,w.id,thisMonth(),n,update.update_id);
    if(!changed){await send(chat_id,'Yozuv o‘zgarmadi: oy yopilgan yoki eski so‘rov.');return;}
   }
   const plan=await monthlySalaryPlan(uid,w),confirmed=await Savings.read(db,uid,w.id,thisMonth());
   const p=Savings.progress(plan?.savingsKey?plan[plan.savingsKey]:0,confirmed);
   const prior=(await financeApi.walletHistory(uid,w.id,thisMonth())).reduce((n,b)=>n+b.totalConfirmed,0);
   await send(chat_id,'🌱 Jamg‘arma — '+w.name+' · '+thisMonth()+'\nReja: '+(plan?F.money(p.planned):'Belgilanmagan')+'\nTasdiqlangan: '+F.money(p.confirmed)+(plan?'\nQolgan reja: '+F.money(p.remaining):'')+'\nOldingi oylar: '+F.money(prior)+'\nJami tasdiqlangan: '+F.money(prior+confirmed)+'\n\nBank tekshirilmaydi. Bu oy ajratgan jami summani yangilang: /jamgarma 300000. Pul qayta xarajat sifatida yozilmaydi.');return;
  }
  if(command==='/maqsad'&&args){
   const goal=Savings.parseGoal(args);
   if(!goal){await send(chat_id,'Misol: /maqsad Zaxira | 10000000 | 2500000\nNom | Maqsad summasi | Haqiqatan yig‘ilgan JAMI summa');return;}
   if(!await Savings.saveGoal(db,uid,w.id,goal,update.update_id)){await send(chat_id,'Maqsad saqlanmadi: 20 ta limit yoki eski so‘rov.');return;}
  }
  const rows=await Savings.goals(db,uid,w.id);
  let msg='🎯 Maqsadlar — '+w.name;
  for(const row of rows){const p=Savings.progress(row.target,row.saved);msg+='\n\n'+row.name+' · '+p.percent+'%\n'+F.money(p.confirmed)+' / '+F.money(p.planned)+'\nQoldi: '+F.money(p.remaining);}
  await send(chat_id,msg+'\n\nQo‘shish yoki yangilash (bir xil nom):\n/maqsad Zaxira | 10000000 | 2500000\nBu summalar hisobiy balansni o‘zgartirmaydi.');return;
 }
 if(command==='/hamyonlar'){
  const month=text.split(/\s+/)[1]||thisMonth();
  if(!F.validMonth(month)){await send(chat_id,'Misol: /hamyonlar 2026-11');return;}
  await send(chat_id,(await walletText(uid,w,month)).slice(0,3900),{reply_markup:{inline_keyboard:[budgetButton()]}});return;
 }
 if(command==='/taqsimot'||command==='/hisobot'){
  const month=(text.split(/\s+/)[1]||thisMonth());
  if(!F.validMonth(month)){await send(chat_id,'Oy noto‘g‘ri. Misol: '+command+' 2026-10');return;}
  if(command==='/taqsimot'){
   const plan=await monthlySalaryPlan(uid,w,month);
   const p=Savings.progress(plan?.savingsKey?plan[plan.savingsKey]:0,await Savings.read(db,uid,w.id,month));
   const extra='\n\n🌱 Haqiqatan ajratilgan (tasdiqlangan): '+F.money(p.confirmed)+(plan?'\nQolgan jamg‘arma rejasi: '+F.money(p.remaining):'')+(month===thisMonth()?'\nYangilash: /jamgarma 300000 (oylik jami summa)\nMaqsadlar: /maqsadlar':'');
   await send(chat_id,(await walletText(uid,w,month)+extra).slice(0,3900),{reply_markup:{inline_keyboard:[budgetButton()]}});return;
  }
  const ledger=await financeApi.ledger(uid,w.id,month);
  const comparison=F.reportComparison({expense:ledger.totals.expense,budgets:ledger.categories});
  const f=F.money;
  let heading='📊 '+w.name+' — '+month+(ledger.closed_at?' · Yopilgan arxiv':month<thisMonth()?' · O‘tgan oy arxivi':'')+'\n➕ Daromad: '+f(ledger.totals.income)+'\n➖ Xarajat: '+f(ledger.totals.expense)+'\n📌 Hisobiy farq: '+f(ledger.totals.net)+'\n(Bankdagi haqiqiy qoldiq emas)';
  heading+='\nQarz kirimi: '+f(ledger.debt_cash.received)+' · Qarz to‘lovi: '+f(ledger.debt_cash.paid);
  heading+='\nOydan oldingi hisobiy qoldiq: '+f(ledger.totals.opening_balance)+'\nOy oxiridagi hisobiy qoldiq: '+f(ledger.totals.closing_balance)+'\nOldingi qoldiq daromadga qo‘shilmaydi.';
  if(comparison.hasPlan)heading+='\n\nReja: '+f(comparison.plannedTotal)+'\nLimitli xarajat: '+f(comparison.plannedSpent)+'\nLimitdan oshgan: '+f(comparison.over);
  else heading+='\n\nBu oyga limit belgilanmagan.';
  if(comparison.unplannedSpent>0)heading+='\nRejasiz xarajat: '+f(comparison.unplannedSpent);
  let chunk=heading;
  for(const row of comparison.rows){
   const diff=row.remaining===null?'Reja yo‘q':row.remaining<0?'Oshgan: '+f(-row.remaining):'Qolgan limit: '+f(row.remaining);
   const part='\n\n'+row.category+' ('+row.share.toFixed(1)+'%)\nReja: '+(row.limit===null?'—':f(row.limit))+' · Haqiqiy: '+f(row.spent)+'\n'+diff;
   if(chunk.length+part.length>3500){await send(chat_id,chunk);chunk='📊 Hisobot davomi';}
   chunk+=part;
  }
  await send(chat_id,chunk);
  return;
 }
 if(command==='/bekor'){
  // Old /bekor links cannot reveal which confirmation message was tapped.
  // Do NOT delete the latest entry immediately; ask the user to confirm the
  // precise last transaction/list with a scoped inline button instead.
  const last=await db.execute({sql:'SELECT id,update_id,category,kind,amount FROM mn_transactions WHERE uid=? AND workspace_id=? ORDER BY rowid DESC LIMIT 1',args:[uid,w.id]});
  if(!last.rows.length){await send(chat_id,'Bekor qilinadigan yozuv yo‘q.');return;}
  const item=last.rows[0],tag=Number(item.update_id);
  if(tag<0){
   const {source,lower,upper}=listRangeForId(tag);
   const data=await db.execute({sql:'SELECT COUNT(*) AS n,COALESCE(SUM(amount),0) AS total FROM mn_transactions WHERE uid=? AND workspace_id=? AND update_id BETWEEN ? AND ?',args:[uid,w.id,lower,upper]});
   await send(chat_id,'⚠️ Eski /bekor havolasi xabarga bog‘lanmagan.\n\nOxirgi ro‘yxat: '+Number(data.rows[0].n)+' ta yozuv · '+F.money(Number(data.rows[0].total))+'\nFaqat shu ro‘yxatni bekor qilishni tasdiqlaysizmi?',{reply_markup:undo.listButton(source)});
  }else{
   await send(chat_id,'⚠️ Eski /bekor havolasi xabarga bog‘lanmagan.\n\nOxirgi yozuv: '+(item.kind==='income'?'Daromad':'Xarajat')+' · '+item.category+' · '+F.money(Number(item.amount))+'\nFaqat shu yozuvni bekor qilishni tasdiqlaysizmi?',{reply_markup:undo.singleButton(String(item.id))});
  }
  return;
 }
 if(command==='/limit'){
  const m2=text.match(/^\/limit(?:@\w+)?\s+(.+?)\s+(\d[\d .,]*(?:\s*(?:ming|mln|k))?)$/i);
  if(!m2){await send(chat_id,'Misol: /limit Transport 100000');return;}
  const prefs=await financeApi.preferences(w);
   const cat=prefs.categories.expense.find(c=>c.toLowerCase()===m2[1].toLowerCase());
  let parsed;try{parsed=F.parseFast(m2[2]+' limit');}catch(e){parsed=null;}
  if(!cat||!parsed){await send(chat_id,'Kategoriya yoki summa noto‘g‘ri. /limit Transport 100000');return;}
  await db.execute({sql:'INSERT INTO mn_budgets(workspace_id,month,category,limit_amount) VALUES(?,?,?,?) ON CONFLICT(workspace_id,month,category) DO UPDATE SET limit_amount=excluded.limit_amount',args:[w.id,thisMonth(),cat,parsed.amount]});
  await send(chat_id,'🎯 '+cat+' uchun limit: '+F.money(parsed.amount));return;
 }
 const quickDebt=F.parseDebtQuick(text);
 // Chat has no preview: a debt inferred without the word qarz needs explicit wording.
 if(quickDebt?.implicit){await send(chat_id,'Qarz sifatida tushundim: '+quickDebt.name+' · '+(quickDebt.action==='debt_create'?'+':'−')+F.money(quickDebt.amount)+'. Saqlash uchun '+(quickDebt.action==='debt_create'?'«'+quickDebt.name+'dan '+quickDebt.amount+' qarz oldim»':'«'+quickDebt.name+'ga '+quickDebt.amount+' qarzimni qaytardim»')+' deb yozing yoki Mini App tezkor yozuvini ishlating.');return;}
 if(command==='/qarzlar'||command==='/qarz'||command==='/qarz_tolash'||quickDebt){
  try{
   if(command==='/qarzlar'){
    const rows=await Debt.list(db,uid,w.id,thisMonth()),d=F.debtMonth(rows,thisMonth()),future=await Debt.upcoming(db,uid,w.id,thisMonth());
    await send(chat_id,('💳 Qarzdorlik — '+w.name+'\n'+(d.active.some(x=>x.remaining>0)?d.active.filter(x=>x.remaining>0).map(x=>x.name+' · '+F.money(x.remaining)+' qoldi · reja '+F.money(x.due)+' · to‘landi '+F.money(x.paid)+'\nID: '+x.id).join('\n\n'):'Faol qarz yo‘q.')+(future.length?'\n\nKelgusi kreditlar:\n'+future.map(x=>x.name+' · '+F.money(x.principal)+' · '+x.start_month+' dan '+F.money(x.monthly_due)+'/oy').join('\n'):'')+'\n\n/qarz Ali | 6000000 | 12\n/qarz_tolash ID 500000\nBank krediti: /kredit_hisob ID SUMMA\nQarz kirimi daromad emas; qarz to‘lovi oddiy xarajat emas.').slice(0,3900),{reply_markup:{inline_keyboard:[budgetButton()]}});return;
   }
   let body,action='debt_create';
   if(command==='/qarz_tolash'){const [,id,amount]=text.split(/\s+/);body={debt_id:id,amount:Number(amount)};action='debt_payment';}
   else if(command==='/qarz'){const [name,amount,months]=text.replace(/^\/qarz(?:@\w+)?\s*/i,'').split('|').map(x=>x.trim());body={name,amount:Number(amount),months:months?Number(months):null};}
   else {if(!quickDebt||quickDebt.invalid)throw Error('Misol: Akamdan 200 ming qarz oldim yoki Akamga 100 ming qarzni qaytardim');body={text};action='debt_quick';}
   if(!body||body.invalid){await send(chat_id,'Misol: Alidan 6 mln qarz oldim yoki /qarz Ali | 6000000 | 12');return;}
   const result=await financeApi.execute(uid,{...body,op_id:'debt:'+uid+':'+update.update_id,workspace_id:w.id,action,month:thisMonth()});
   if(result.already)return;
   await send(chat_id,((action==='debt_create'||quickDebt?.action==='debt_create')?'✅ Qarz saqlandi · '+result.months+' oy':'✅ Qarz to‘lovi saqlandi'+(result.remaining==null?'':' · Qoldiq: '+F.money(result.remaining)))+'\nQarz amali pul qoldig‘ida hisoblandi. /qarzlar',{reply_markup:{inline_keyboard:[budgetButton()]}});
  }catch(e){await send(chat_id,'⚠️ '+String(e.message).slice(0,180));}return;
 }
 if(command.startsWith('/')){await send(chat_id,'Buyruq topilmadi. /yordam');return;}
 if(await saveTelegramList(update,uid,w,chat_id,text))return;
 let parsed;try{parsed=F.parseFast(text,w.kind);}catch(e){parsed=null;}
 if(!parsed){await send(chat_id,'Yozuvni tushunmadim. Masalan:\n25 ming taksi\n+3 mln oylik');return;}
 const prefs=await financeApi.preferences(w);
 const cat=F.categoryFor({kind:w.kind,categories:prefs.categories,keywords:prefs.keywords},parsed.kind,parsed.note);
 const beforeQuery=await db.execute({sql:"SELECT COALESCE(SUM(amount),0) AS total FROM mn_transactions WHERE workspace_id=? AND kind='expense' AND category=? AND day>=? AND day<?",args:[w.id,cat,thisMonth()+'-01',nextMonth(thisMonth())+'-01']});
 const before=Number(beforeQuery.rows[0].total);
 const savedId=await undo.saveSingle(db,{
  uid,workspaceId:w.id,updateId:update.update_id,kind:parsed.kind,category:cat,
  amount:parsed.amount,note:parsed.note,day:today()
 });
 if(!savedId)return; // durable duplicate webhook marker survives cancellation
 let warning='',walletInfo='';
 if(parsed.kind==='expense'){
  const q=await db.execute({sql:'SELECT limit_amount FROM mn_budgets WHERE workspace_id=? AND month=? AND category=?',args:[w.id,thisMonth(),cat]});
  const fixed=Number(q.rows[0]?.limit_amount||0);
   const plan=await monthlySalaryPlan(uid,w);
   const limit=fixed>0?fixed:(plan?.targets[cat]?.limit||0),after=before+parsed.amount;
   const rules=await financeApi.allocationRules(uid,w.id,thisMonth());
   const id=F.walletBucket({kind:w.kind,allocation_rules:rules},{category:cat,note:parsed.note});
   if(plan&&plan.walletUsage[id]){const name=plan.buckets.find(b=>b[0]===id)?.[1]||id;walletInfo='\n👛 Bo‘lim: '+name+'\nBo‘limda sarflandi: '+F.money(plan.walletUsage[id].spent)+'\nXarajat bo‘yicha qoldiq: '+F.money(plan.walletUsage[id].remaining);if(plan.walletUsage[id].remaining<0)walletInfo+='\n⚠️ Bo‘lim rejasi oshdi.';}
  if(limit>0&&before<limit&&after>=limit)warning='\n⛔ Limit tugadi yoki oshdi!';
  else if(limit>0&&before<.8*limit&&after>=.8*limit)warning='\n⚠️ Limitning 80% iga yetdingiz.';
 }
 const planForIncome=parsed.kind==='income'?await monthlySalaryPlan(uid,w):null;
 const salaryInfo=planForIncome?'\n\n'+salaryText(planForIncome)+await savingsReminder(uid,w,planForIncome):'';
 const receipt=parsed.kind==='income'?incomeReceipt(w,cat,parsed.amount)+salaryInfo:'✅ Xarajat saqlandi\n📁 '+w.name+'\n🏷 '+cat+'\n💰 '+F.money(parsed.amount)+'\n📝 '+parsed.note+warning+walletInfo+'\n↩️ Xato bo‘lsa, pastdagi tugmani bosing.';
 await send(chat_id,receipt,{reply_markup:{inline_keyboard:[...undo.singleButton(savedId).inline_keyboard,...(parsed.kind==='income'?[...(planForIncome?[salaryDetailsButton()]:[]),budgetButton()]:[])]}});
}
async function handleCallback(update){
 const cb=update.callback_query;
 if(!cb||cb.message?.chat?.type!=='private'||cb.message.chat.id!==cb.from?.id)return;
 const uid=await ensure(cb.from.id),cmd=String(cb.data||'');
 await administrator.capture(db,cb.from);
 if(await communityBot.handleCallback(uid,cmd,cb.id))return;
 if(await adminBot.handleCallback(uid,cmd,cb.id))return;
 if(/^(?:aip|aiv|aix):/.test(cmd)){await api('answerCallbackQuery',{callback_query_id:cb.id});await send(cb.message.chat.id,'ME Notes barcha uchun bepul. Eski tugma faol emas.',{reply_markup:await choose(uid)});return;}
 if(cmd.startsWith('aip:')){
  await api('answerCallbackQuery',{callback_query_id:cb.id});
  if(cmd==='aip:menu'){await proMenu(uid,cb.message.chat.id);return;}
  if(cmd==='aip:home'){await send(cb.message.chat.id,'📒 ME Notes — bosh menyu',{reply_markup:await choose(uid)});return;}
  if(cmd==='aip:freeinfo'||cmd==='aip:proinfo'){
   const isPro=cmd==='aip:proinfo',sale=await pro.salesStatus(db);
   await send(cb.message.chat.id,(isPro?'⭐ AI Pro — 120 Stars / 30 kun':'🆓 Free — bepul')+'\nHisob-kitob, hisobot, moliyaviy murabbiy.\nOylik ovoz limiti: '+pro.voiceLimit(isPro)+'.'+(aiEnabled()?'':' AI ovoz hali ochilmagan.')+(isPro?'\nSavdo: '+(sale.open?'ochiq':sale.start+' (reja, hozir yopiq)'):''),{reply_markup:{inline_keyboard:[[{text:'🎟 Kodni faollashtirish',callback_data:'aip:redeem'}],[{text:'⬅️ Obunalar',callback_data:'aip:menu'}]]}});return;
  }
  if(cmd==='aip:redeem'){await send(cb.message.chat.id,'🎟 Administrator bergan MN- bilan boshlanuvchi kodni shu chatga yuboring.',{reply_markup:{force_reply:true,input_field_placeholder:'MN- kod'}});return;}
  if(cmd==='aip:coach'){await sendFreeCoach(uid,cb.message.chat.id);return;}
  if(cmd==='aip:self:free'||cmd==='aip:self:pro'){
   if(!administrator.isAdmin(uid))return;
   const plan=cmd.endsWith(':pro')?'pro':'free',x=await pro.createTrialCode(db,uid,plan,plan==='pro'?30:7);
   await send(cb.message.chat.id,'🎟 '+plan.toUpperCase()+' sinov kodi · '+x.days+' kun\n'+x.code+'\nShu kodni chatga yuboring. To‘lov olinmaydi.');return;
  }
  if(cmd==='aip:issue'){
   if(!administrator.isAdmin(uid))return;
   await send(cb.message.chat.id,'Boshqa foydalanuvchi uchun: Mini App → Obunalar → Admin kod yaratish. Yoki /prokod ID pro 30.');return;
  }
  if(cmd==='aip:consent:'+pro.provider()&&aiEnabled()){await pro.consent(db,uid,true);await send(cb.message.chat.id,'✅ Ovozli AI roziligi saqlandi. 30 soniyagacha xabar yuboring.');}
  if(cmd==='aip:request'){await promoMenu(uid,cb.message.chat.id);return;}
  if(cmd==='aip:requestconfirm'){
   const ent=await aiEntitlement(uid);
   if(ent.legacy||ent.paid.pro||ent.trial.plan==='pro'){await send(cb.message.chat.id,'Sizda Pro huquqi bor. /pro');return;}
   const ok=await pro.requestPromo(db,uid);
   await send(cb.message.chat.id,ok?'✅ So‘rov administratorga yuborildi.':'So‘rov avval yuborilgan yoki 7 kunlik kutish muddati tugamagan.');
   if(ok)for(const id of String(process.env.ME_NOTES_ADMIN_IDS||'').split(/[,;\s]+/).filter(administrator.validUid)){await send(Number(id),'🎁 Yangi Pro so‘rovi. /promolar',{reply_markup:{inline_keyboard:[[{text:'Ko‘rib chiqish',callback_data:'aip:requests'}]]}}).catch(()=>{});}
   return;
  }
  if(cmd==='aip:admin'||cmd==='aip:requests'||cmd==='aip:arm'||cmd==='aip:armconfirm'||cmd==='aip:pause'||cmd.startsWith('aip:date:')||cmd.startsWith('aip:gift:')){
   if(!administrator.isAdmin(uid))return;
   if(cmd==='aip:requests'){await promoQueue(cb.message.chat.id);return;}
   if(cmd==='aip:arm'){await send(cb.message.chat.id,'Tasdiqlasangiz, belgilangan sanada va AI tayyor bo‘lgandagina haqiqiy Stars savdosi ochiladi.',{reply_markup:{inline_keyboard:[[{text:'Tasdiqlash',callback_data:'aip:armconfirm'},{text:'Bekor',callback_data:'aip:admin'}]]}});return;}
   if(cmd==='aip:armconfirm')await pro.setSales(db,{armed:true});
   if(cmd==='aip:pause')await pro.setSales(db,{armed:false});
   if(cmd.startsWith('aip:date:'))await pro.setSales(db,{start:cmd.slice(9)});
   if(cmd.startsWith('aip:gift:')){
    const [, ,target,rawDays]=cmd.split(':'),days=Number(rawDays);
    if(!administrator.validUid(target)||![0,30,60].includes(days))return;
    const ok=await pro.decidePromo(db,target,days);
    await send(cb.message.chat.id,ok?'✅ So‘rov ko‘rib chiqildi.':'So‘rov allaqachon ko‘rib chiqilgan.');
    if(ok)await send(Number(target),days?'🎁 '+days+' kunlik bepul Pro berildi. /pro':'Promo so‘rovi hozircha tasdiqlanmadi.').catch(()=>{});return;
   }
   await salesMenu(cb.message.chat.id);return;
  }
  if(cmd==='aip:buy'){await purchaseMenu(uid,cb.message.chat.id);return;}
  if(cmd==='aip:accept'){
   if(!await starsEnabled()){await send(cb.message.chat.id,'Savdo hozir yopiq. To‘lov olinmadi.');return;}
   const ent=await aiEntitlement(uid);
   if(ent.legacy||ent.paid.pro||ent.trial.plan==='pro'){await proMenu(uid,cb.message.chat.id);return;}
   await pro.invoice(api,uid,db);
  }
  return;
 }
 const cancelled=await undo.fromCallback(db,uid,cmd);
 if(cancelled){
  const successful=cancelled.status==='deleted';
  const response=successful?'Yozuv bekor qilindi.':
   cancelled.status==='closed'?'Bu oy arxivlangan. Avval oyni qayta oching.':
   cancelled.status==='archived'?'Hisob yopilgan. Avval hisobni qayta oching.':
   cancelled.status==='gone'?'Bu yozuv allaqachon o‘chirilgan.':
   cancelled.status==='invalid'?'Eski yoki noto‘g‘ri tugma.':'Yozuv o‘zgarmadi. Hisob holatini tekshiring.';
  try{await api('answerCallbackQuery',{callback_query_id:cb.id,text:response,show_alert:!successful});}
  catch(e){console.error('Undo callback answer failed:',String(e.message).slice(0,100));}
  if(successful){
   try{await api('editMessageReplyMarkup',{chat_id:cb.message.chat.id,message_id:cb.message.message_id,reply_markup:{inline_keyboard:[]}});}
   catch(e){console.error('Undo button cleanup failed:',String(e.message).slice(0,100));}
   const summary=cancelled.list?
    '↩️ Shu xabardagi '+cancelled.count+' ta yozuv bekor qilindi. Jami '+F.money(cancelled.total)+' (hisobiy).':
    '↩️ Shu '+(cancelled.kind==='income'?'daromad':'xarajat')+' bekor qilindi: '+cancelled.category+' '+F.money(cancelled.amount);
   await send(cb.message.chat.id,summary);
  }
  return;
 }
 await api('answerCallbackQuery',{callback_query_id:cb.id});
 if(cmd.startsWith('carry:')){
  const [,action,wid,month]=cmd.split(':');
  if(month!==thisMonth()||!['y','e','l'].includes(action)){await send(cb.message.chat.id,'Bu eski oy tugmasi. /qoldiq orqali joriy oyni tekshiring.');return;}
  const w=await active(uid);
  if(!w||w.id!==wid){await send(cb.message.chat.id,'Avval ushbu hisobni tanlang: /hisob');return;}
  if(action==='y'){
   const ok=await Savings.acceptOpeningPrompt(db,uid,wid,month,update.update_id);
   await send(cb.message.chat.id,ok?'✅ Oy boshidagi qoldiq tasdiqlandi. Yangi kirimga qo‘shilmadi.':'Qoldiq allaqachon tasdiqlangan yoki oy yopilgan.');
  }else if(action==='e')await send(cb.message.chat.id,'Oy boshidagi haqiqiy qoldiqni yozing, masalan: /qoldiq 750000. Faol hisob: '+w.name);
  else await send(cb.message.chat.id,'Istalgan vaqtda /qoldiq orqali tasdiqlashingiz mumkin.');
  return;
 }
 if(cmd==='mn:wallets'){const w=await active(uid);if(w)await send(cb.message.chat.id,(await walletText(uid,w,thisMonth())).slice(0,3900),{reply_markup:{inline_keyboard:[budgetButton()]}});return;}
 if(cmd==='mn:debts'){const w=await active(uid);if(w){const d=F.debtMonth(await Debt.list(db,uid,w.id,thisMonth()),thisMonth());await send(cb.message.chat.id,('💳 Qarzdorlik\n'+(d.active.some(x=>x.remaining>0)?d.active.filter(x=>x.remaining>0).map(x=>x.name+' · '+F.money(x.remaining)+' qoldi\nID: '+x.id).join('\n'):'Faol qarz yo‘q.')+'\nBatafsil: /qarzlar\nBank kreditini ertaroq yopish: /kredit_hisob ID SUMMA').slice(0,3900),{reply_markup:{inline_keyboard:[budgetButton()]}});}return;}
 if(cmd==='mn:balance'){await send(cb.message.chat.id,'📅 Kun oxirida shu hisobdagi naqd va kartalardagi jami pulni yozing: /kun 850000\nOxirgi 7 kunni tekshirish: /hafta');return;}
 if(cmd==='mn:more'){await send(cb.message.chat.id,'⚙️ Boshqa bo‘limlar',{reply_markup:{inline_keyboard:[[{text:'📅 Kunlik qoldiq va hafta',callback_data:'mn:balance'}],[{text:'👥 Hamjamiyat',callback_data:'cm:group'},{text:'🔔 Xabarnomalar',callback_data:'cm:optmenu'}],[{text:'↗ Ulashish',url:'https://t.me/share/url?url=https%3A%2F%2Ft.me%2FME_notes_bot'}],[{text:'📁 Hisoblar',callback_data:'help:accounts'},{text:'⬅️ Bosh menyu',callback_data:'mn:home'}]]}});return;}
 if(cmd==='mn:home'){await send(cb.message.chat.id,'📒 ME Notes',{reply_markup:await choose(uid)});return;}
 if(cmd==='future:menu'){const w=await active(uid);if(w)await futureView(cb.message.chat.id,uid,w);return;}
 if(cmd==='help:coach'){await send(cb.message.chat.id,'💡 Moliyaviy tahlil uchun /murabbiy buyrug‘ini yuboring yoki Mini App → Hisobot → Moliyaviy murabbiy.');return;}
 if(cmd==='help:chat'){await send(cb.message.chat.id,help);return;}
 if(cmd==='help:accounts'){
  await send(cb.message.chat.id,'📁 Hisoblarni almashtirish: /hisob buyrug‘ini yuboring va ro‘yxatdan tanlang.\n\n➕ Yangi hisob yaratish, nomini o‘zgartirish, yopish va tiklash: pastdagi Menyu → ⚙️ Boshqarish.\n\n✍️ Xarajat va daromadni shu chatning o‘zida yozishingiz mumkin.');
  return;
 }
 if(cmd.startsWith('use:')){
  const id=cmd.slice(4);
  const q=await db.execute({sql:'SELECT id,name FROM mn_workspaces w WHERE id=? AND uid=? AND NOT EXISTS (SELECT 1 FROM mn_workspace_archive a WHERE a.workspace_id=w.id)',args:[id,uid]});
  if(!q.rows.length)return;
  await db.execute({sql:'UPDATE mn_users SET active=? WHERE uid=?',args:[id,uid]});
  await send(cb.message.chat.id,'✅ Tanlangan hisob: '+q.rows[0].name);
  try{await openingPrompt(cb.message.chat.id,uid,await active(uid));}catch(e){console.error('Opening prompt failed');}
 }
 if(cmd.startsWith('new:')){
  // Old Telegram messages may contain obsolete quick-create callback buttons.
  // Never create duplicate accounts from stale messages.
  await send(cb.message.chat.id,'Hisob yaratish va boshqarish: pastdagi Menyu → ⚙️ Boshqarish. Hisobni almashtirish: /hisob.');
 }
}
async function main(){
 await init();
 await financeApi.init();
 await pro.init(db);
 await pro.setSales(db,{armed:false});
 const cleanAi=()=>db.execute({sql:"UPDATE mn_ai_voice_requests SET transcript=NULL,state='done' WHERE state IN ('ready','pending') AND created_ms<?",args:[Date.now()-86400000]});
 await cleanAi();
 setInterval(()=>cleanAi().catch(()=>console.error('AI cleanup failed')),3600000).unref();
 await communityBot.init();
 communityBot.start();
 require('./finance-reminders.cjs').start({db,financeApi,send,url:FINANCE_MINI_APP_URL});
 http.createServer(async(req,res)=>{
  const route=requestRoute(req.method,req.url);
  if(route==='health'){res.writeHead(200,{'content-type':'application/json'});res.end('{"ok":true}');return;}
  if(route==='api'){await financeApi.handle(req,res);return;}
  if(route==='not_found'){res.writeHead(404);res.end();return;}
  if(!checkSecret(req.headers['x-telegram-bot-api-secret-token'])){res.writeHead(403);res.end();return;}
  try{
   let body='';for await(const part of req){body+=part;if(body.length>64000){res.writeHead(413);res.end();return;}}
   const update=JSON.parse(body);
   if(!Number.isSafeInteger(update.update_id)){res.writeHead(400);res.end();return;}
   if(update.pre_checkout_query){
    const q=update.pre_checkout_query;
    let ok=false;
    try{
     if(await starsEnabled()&&pro.validPayment(q.from?.id,q)){
      const ent=await aiEntitlement(String(q.from.id));ok=!ent.legacy&&!ent.paid.pro&&ent.trial.plan!=='pro'&&await pro.approveCheckout(db,String(q.from.id),q);
     }
    }catch(_){ok=false;}
    await api('answerPreCheckoutQuery',{pre_checkout_query_id:q.id,ok,...(ok?{}:{error_message:'To‘lovni hozir qabul qilib bo‘lmaydi.'})});
   }
   if(update.message)await handleMessage(update);
   if(update.callback_query)await handleCallback(update);
   res.writeHead(200);res.end('ok');
  }catch(e){console.error('Webhook handling failed:',String(e.message).slice(0,120));res.writeHead(503);res.end('retry');}
 }).listen(Number(process.env.PORT||10000),'0.0.0.0',async()=>{
  console.log('ME Notes Telegram chat listener started');
  // Faqat Render environmentda maxsus yoqilgandagina webhook almashtiriladi.
  // Daily encrypted recovery copies; catch missed days on service restart.
  // This is a logical, same-Turso-DB backup, not an external disaster copy.
  let backupKey=null;
  try{backupKey=backups.keyFromEnv();}
  catch(e){console.error('ME Notes backup disabled:',String(e.message).slice(0,120));}
  if(backupKey){
   let working=false;
   const cycle=async()=>{
    if(working)return;
    working=true;
    try{
     const result=await backups.sweep(db,{key:backupKey});
     console.log('ME Notes daily backup cycle:',JSON.stringify(result));
    }catch(e){console.error('ME Notes daily backup cycle failed:',String(e.message).slice(0,120));}
    finally{working=false;}
   };
   setTimeout(cycle,3000).unref();
   setInterval(cycle,6*60*60*1000).unref();
  }else console.warn('ME Notes daily backup is not enabled: ME_NOTES_BACKUP_KEY_B64 missing');
  if(process.env.AUTO_SET_WEBHOOK==='true'){
   const base=String(process.env.PUBLIC_BASE_URL||'').trim();
   if(!/^https:\/\/[a-zA-Z0-9.-]+(?::443)?\/?$/.test(base)){
    console.error('AUTO_SET_WEBHOOK skipped: PUBLIC_BASE_URL is not a clean HTTPS domain');
    return;
   }
   try{
    await api('setWebhook',{url:base.replace(/\/$/,'')+'/telegram/webhook',
      secret_token:secret,allowed_updates:['message','callback_query','pre_checkout_query'],drop_pending_updates:false});
    console.log('Telegram webhook installed by explicit AUTO_SET_WEBHOOK flag');
   }catch(err){console.error('Telegram webhook setup failed:',String(err.message).slice(0,120));}
   try{
    await api('setChatMenuButton',{menu_button:financeMenuButton()});
    console.log('ME Notes default menu is finance Mini App');
   }catch(err){console.error('ME Notes default menu setup failed:',String(err.message).slice(0,120));}
  }
 });
}
if(require.main===module)main().catch(e=>{console.error(e.message);process.exit(1);});
module.exports={nextMonth,checkSecret};

