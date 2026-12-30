'use strict';
const {createHash,randomUUID}=require('node:crypto');
const F=require('../me-notes-sahifalab/finance-core.js');
const Debt=require('./debts.cjs');
const BankImport=require('./bank-import.cjs');
const {validateInitData}=require('./miniapp-auth.cjs');
const {closedMonthPermitted,monthOfDay,monthRange}=require('./month-guard.cjs');
const early=require('./early-access.cjs');
const Coach=require('./financial-coach.cjs');
const Ship=require('./financial-ship.cjs');
const Savings=require('./savings-tracker.cjs');
const Reminders=require('./finance-reminders.cjs');
const Pro=require('./ai-pro.cjs');
const admin=require('./admin-access.cjs');
const backup=require('./automatic-backup.cjs');
const {erase}=require('./account-erasure.cjs');
const {restoreMissing}=require('./backup-recovery.cjs');

const ORIGIN='https://me-notes-sahifalab.onrender.com';
const MAX_LIST=20;
function validId(x){return typeof x==='string'&&/^[a-zA-Z0-9:_-]{8,96}$/.test(x);}
function validMonth(s){return F.validMonth(s);}
function nextMonth(s){const [y,m]=s.split('-').map(Number);return (m===12?y+1:y)+'-'+String(m===12?1:m+1).padStart(2,'0');}
function updateId(opId,index){
 const hash=createHash('sha256').update(opId+':'+index).digest();
 return 1000000000000+hash.readUIntBE(0,6);
}
function positiveAmount(x){return F.amount(x);}
function prepareEntries(entries,kind,categories=F.BASE[kind]){
 if(!Array.isArray(entries)||!entries.length||entries.length>MAX_LIST)throw Error('Bir amalda 1–20 ta yozuv bo‘lsin');
 return entries.map((x)=>{
  if(!x||!['expense','income'].includes(x.kind))throw Error('Yozuv turi noto‘g‘ri');
  const date=x.date;
  if(!F.validDay(date))throw Error('Yozuv sanasi noto‘g‘ri');
  const note=String(x.note||'').trim().slice(0,160);
  if(!note)throw Error('Izoh majburiy');
  const category=String(x.category||F.categoryFor({kind,categories},x.kind,note)).slice(0,80);
  if(!categories[x.kind].includes(category))throw Error('Kategoriya noto‘g‘ri: '+category);
  return {kind:x.kind,amount:positiveAmount(x.amount),date,category,note};
 });
}
function json(res,status,data,headers={}){
 res.writeHead(status,{'content-type':'application/json; charset=utf-8','cache-control':'no-store','x-content-type-options':'nosniff',...headers});
 res.end(JSON.stringify(data));
}
async function readJson(req,maxBytes=40000){
 let body='',size=0;
 for await(const chunk of req){
  size+=chunk.length;
  if(size>maxBytes)throw Error('Xabar juda katta');
  body+=chunk;
 }
 return JSON.parse(body);
}
function respondError(res,e,headers){
 const isAuth=e.status===401;
 const status=e.status||(e.message.includes('UNIQUE')?409:400);
 json(res,status,{ok:false,error:isAuth?'Telegram Mini App orqali qayta kiring':String(e.message||'Xato').slice(0,180)},headers);
}
function forbidden(message,status=403){const e=new Error(message);e.status=status;return e;}
function validateStrategy(raw){
 if(!raw||!['fixed','variable'].includes(raw.mode))throw Error('Daromad turini tanlang');
 const {mode,months,total,stable,emergency,essential,emergencyMonths}=raw;
 const num=(v,max)=>Number.isSafeInteger(v)&&v>=0&&v<=max;
 if(!Number.isInteger(months)||months<1||months>12||!num(total,12000000000000)||![stable,emergency,essential].every(v=>num(v,1000000000000))||![3,6].includes(emergencyMonths))throw Error('Moliyaviy reja raqamlarini tekshiring');
 if(mode==='variable'&&total===0)throw Error('Sof daromadni kiriting');
 if(!raw.deadlines||typeof raw.deadlines!=='object'||Array.isArray(raw.deadlines)||Object.keys(raw.deadlines).length>20)throw Error('Maqsad muddatlari noto‘g‘ri');
 const deadlines=Object.create(null);
 for(const [name,end] of Object.entries(raw.deadlines)){
  if(!name||name.length>60||!validMonth(end))throw Error('Maqsad muddati noto‘g‘ri');
  deadlines[name]=end;
 }
 const goalSources=Object.create(null);
 if(raw.goalSources!==undefined){if(!raw.goalSources||typeof raw.goalSources!=='object'||Array.isArray(raw.goalSources)||Object.keys(raw.goalSources).length>20)throw Error('Maqsad hamyonlarini tekshiring');for(const [name,id] of Object.entries(raw.goalSources)){if(!name||name.length>60||typeof id!=='string'||!/^(ehson|kelajak|oyin|rozgor|biznes|custom_[a-z0-9]{1,24})$/.test(id))throw Error('Maqsad hamyoni noto‘g‘ri');goalSources[name]=id;}}
 const allowed=id=>typeof id==='string'&&/^(ehson|kelajak|oyin|rozgor|biznes|custom_[a-z0-9]{1,24})$/.test(id);
 const extraReserve=Object.create(null),smallReserves=Object.create(null);
 for(const [key,out] of [['extraReserve',extraReserve],['smallReserves',smallReserves]]){if(raw[key]===undefined)continue;if(!raw[key]||typeof raw[key]!=='object'||Array.isArray(raw[key])||Object.keys(raw[key]).length>12)throw Error('Zaxira sozlamasi noto‘g‘ri');for(const [id,v] of Object.entries(raw[key])){if(!allowed(id))throw Error('Hamyon noto‘g‘ri');if(key==='extraReserve'){if(!num(v,1e12))throw Error('Qo‘shimcha reja summasi noto‘g‘ri');out[id]=v;}else{if(!v||!num(v.monthly,1e12)||!num(v.saved,1e12))throw Error('Kichik zaxira summasi noto‘g‘ri');out[id]={monthly:v.monthly,saved:v.saved};}}}
 if(raw.extraMonth!==undefined&&!validMonth(raw.extraMonth))throw Error('Zaxira oyi noto‘g‘ri');
 if(raw.reserveDestination!==undefined&&raw.reserveDestination!==''&&!allowed(raw.reserveDestination))throw Error('Yostiqcha yo‘nalishi noto‘g‘ri');
 if(raw.budget80===true&&essential<=0)throw Error('Bir oy yashash uchun kerakli pulni kiriting');
 return {mode,months,total,stable,emergency,essential,emergencyMonths,deadlines,...(raw.extraReserve!==undefined?{extraReserve,extraMonth:raw.extraMonth}:{}),...(raw.smallReserves!==undefined?{smallReserves}:{}),...(raw.reserveDestination!==undefined?{reserveDestination:raw.reserveDestination}:{}),...(raw.goalSources!==undefined?{goalSources}:{}),...(typeof raw.budget80==='boolean'?{budget80:raw.budget80}:{})};
}
function makeFinanceApi({db,botToken,ensure,sendShip=null,standardNew=process.env.ME_NOTES_STANDARD_NEW==='1',bankSettlementEnabled=process.env.ME_NOTES_BANK_SETTLEMENT_ENABLED==='1'}){
 const sendCors={'access-control-allow-origin':ORIGIN,'vary':'Origin','access-control-allow-methods':'GET,POST,OPTIONS','access-control-allow-headers':'Content-Type,X-Telegram-Init-Data','access-control-max-age':'600'};
 async function init(){
  await db.batch([
  'CREATE TABLE IF NOT EXISTS mn_api_ops (id TEXT PRIMARY KEY,uid TEXT NOT NULL,workspace_id TEXT NOT NULL,kind TEXT NOT NULL,created TEXT NOT NULL)',
  'CREATE TABLE IF NOT EXISTS mn_import_rows (uid TEXT NOT NULL,source_workspace TEXT NOT NULL,source_txid TEXT NOT NULL,workspace_id TEXT NOT NULL,transaction_id TEXT NOT NULL,PRIMARY KEY(uid,source_workspace,source_txid))',
  'CREATE TABLE IF NOT EXISTS mn_extra_categories (workspace_id TEXT NOT NULL,kind TEXT NOT NULL,name TEXT NOT NULL,PRIMARY KEY(workspace_id,kind,name))',
  'CREATE TABLE IF NOT EXISTS mn_keyword_aliases (workspace_id TEXT NOT NULL,kind TEXT NOT NULL,category TEXT NOT NULL,word TEXT NOT NULL,PRIMARY KEY(workspace_id,kind,word))',
  'CREATE TABLE IF NOT EXISTS mn_closed_months (workspace_id TEXT NOT NULL, uid TEXT NOT NULL, month TEXT NOT NULL, closed_at TEXT NOT NULL, PRIMARY KEY(workspace_id,month))',
  'CREATE TABLE IF NOT EXISTS mn_month_reset_meta (id TEXT PRIMARY KEY,uid TEXT NOT NULL,workspace_id TEXT NOT NULL,month TEXT NOT NULL,created TEXT NOT NULL,restored_at TEXT)',
  'CREATE TABLE IF NOT EXISTS mn_month_reset_tx (reset_id TEXT NOT NULL,id TEXT NOT NULL,uid TEXT NOT NULL,workspace_id TEXT NOT NULL,update_id INTEGER NOT NULL,kind TEXT NOT NULL,category TEXT NOT NULL,amount INTEGER NOT NULL,note TEXT,day TEXT NOT NULL,created TEXT NOT NULL,PRIMARY KEY(reset_id,id))',
  'CREATE TABLE IF NOT EXISTS mn_month_reset_budget (reset_id TEXT NOT NULL,workspace_id TEXT NOT NULL,month TEXT NOT NULL,category TEXT NOT NULL,limit_amount INTEGER NOT NULL,PRIMARY KEY(reset_id,category))',
  'CREATE TABLE IF NOT EXISTS mn_workspace_archive (workspace_id TEXT PRIMARY KEY,uid TEXT NOT NULL,archived_at TEXT NOT NULL)',
  'CREATE TABLE IF NOT EXISTS mn_workspace_allocation (workspace_id TEXT PRIMARY KEY,uid TEXT NOT NULL,enabled INTEGER NOT NULL CHECK(enabled IN (0,1)),updated_at TEXT NOT NULL)'
 ],'write');
  await db.execute('CREATE TABLE IF NOT EXISTS mn_allocation_rules(uid TEXT NOT NULL,workspace_id TEXT NOT NULL,month TEXT NOT NULL,rules TEXT NOT NULL,PRIMARY KEY(uid,workspace_id,month))');
  await db.execute('CREATE TABLE IF NOT EXISTS mn_calendar_rules(id TEXT PRIMARY KEY,uid TEXT NOT NULL,workspace_id TEXT NOT NULL,name TEXT NOT NULL,day INTEGER NOT NULL,amount INTEGER NOT NULL,category TEXT NOT NULL,created_month TEXT NOT NULL,removed_month TEXT)');
  await db.execute('CREATE TABLE IF NOT EXISTS mn_strategy_plans(uid TEXT NOT NULL,workspace_id TEXT NOT NULL,month TEXT NOT NULL,settings TEXT NOT NULL,PRIMARY KEY(uid,workspace_id,month))');
  await Savings.init(db);
  await require('./daily-balance.cjs').init(db);
  await Reminders.init(db);
  await Debt.init(db);
  await early.initEarlyAccess(db);
  await backup.init(db);
  await admin.init(db);
  await Coach.init(db);
  await Ship.init(db);
 }
 async function owned(uid,wid){
  const r=await db.execute({sql:'SELECT id,kind,name FROM mn_workspaces WHERE uid=? AND id=? AND NOT EXISTS (SELECT 1 FROM mn_workspace_archive a WHERE a.workspace_id=mn_workspaces.id)',args:[uid,wid]});
  if(!r.rows.length)throw forbidden('Bu hisob serverda mavjud emas yoki unga kirish uchun ruxsat yo‘q');
  return r.rows[0];
 }
 // Allocation is account-scoped, never tied to the Telegram user's current workspace.
 async function allocationEnabled(uid,w){
  const rs=await db.execute({sql:'SELECT enabled FROM mn_workspace_allocation WHERE uid=? AND workspace_id=?',args:[uid,w.id]});
  return rs.rows.length?Number(rs.rows[0].enabled)===1:w.kind==='personal';
 }
 async function allocationRules(uid,wid,month){
  const r=await db.execute({sql:'SELECT rules FROM mn_allocation_rules WHERE uid=? AND workspace_id=? AND month<=? ORDER BY month DESC LIMIT 1',args:[uid,wid,month]});
  return r.rows.length?F.validateAllocationRules(JSON.parse(r.rows[0].rules)):null;
 }
 async function preferences(w){
  const cats=JSON.parse(JSON.stringify(F.baseCategories(w)));
  const keywords={income:{},expense:{}};
  const [extra,alias]=await Promise.all([
   db.execute({sql:'SELECT kind,name FROM mn_extra_categories WHERE workspace_id=? ORDER BY rowid',args:[w.id]}),
   db.execute({sql:'SELECT kind,category,word FROM mn_keyword_aliases WHERE workspace_id=? ORDER BY rowid',args:[w.id]})
  ]);
  for(const r of extra.rows)if(cats[r.kind]&&!cats[r.kind].includes(String(r.name)))cats[r.kind].push(String(r.name));
  for(const r of alias.rows){
   if(!keywords[r.kind]||!cats[r.kind]?.includes(String(r.category)))continue;
   (keywords[r.kind][r.category]??=[]).push(String(r.word));
  }
  return {categories:cats,keywords};
 }
 async function closed(uid,wid,month){
  if(!F.validMonth(month))throw Error('Oy noto‘g‘ri');
  const result=await db.execute({sql:'SELECT closed_at FROM mn_closed_months WHERE uid=? AND workspace_id=? AND month=?',args:[uid,wid,month]});
  return result.rows.length?String(result.rows[0].closed_at):null;
 }
 async function assertMonthWritable(uid,wid,month){
  if(await closed(uid,wid,month))throw Error(month+' arxivlangan. Tahrirlashdan oldin oyni qayta oching');
 }
 async function monthHistory(uid,wid){
  await owned(uid,wid);
  const [active,closedMonths,budgetMonths]=await db.batch([
   {sql:"SELECT substr(day,1,7) AS month,COUNT(*) AS n,COALESCE(SUM(CASE WHEN kind='income' THEN amount ELSE 0 END),0) AS income,COALESCE(SUM(CASE WHEN kind='expense' THEN amount ELSE 0 END),0) AS expense FROM mn_transactions WHERE uid=? AND workspace_id=? GROUP BY substr(day,1,7) ORDER BY month DESC LIMIT 120",args:[uid,wid]},
   {sql:'SELECT month,closed_at FROM mn_closed_months WHERE uid=? AND workspace_id=? ORDER BY month DESC LIMIT 120',args:[uid,wid]},
   {sql:'SELECT DISTINCT month FROM mn_budgets WHERE workspace_id=? ORDER BY month DESC LIMIT 120',args:[wid]}
  ],'read');
  const current=F.today().slice(0,7);
  const months=new Map();
  const get=month=>{
   if(!months.has(month))months.set(month,{month,count:0,income:0,expense:0,closed_at:null,period_status:month<current?'past':month===current?'current':'future'});
   return months.get(month);
  };
  get(current);
  for(const row of active.rows)Object.assign(get(String(row.month)),{count:Number(row.n),income:Number(row.income),expense:Number(row.expense)});
  for(const row of budgetMonths.rows)get(String(row.month));
  for(const row of closedMonths.rows)Object.assign(get(String(row.month)),{closed_at:String(row.closed_at),period_status:'closed'});
  return [...months.values()].sort((a,b)=>b.month.localeCompare(a.month));

 }
 async function exportMonth(uid,wid,month){
  const w=await owned(uid,wid);
  const {start,end}=monthRange(month);
  const [rows,budgets]=await Promise.all([
   db.execute({sql:'SELECT id,kind,category,amount,note,day FROM mn_transactions WHERE uid=? AND workspace_id=? AND day>=? AND day<? ORDER BY day,rowid LIMIT 10001',args:[uid,wid,start,end]}),
   db.execute({sql:'SELECT category,limit_amount FROM mn_budgets WHERE workspace_id=? AND month=?',args:[wid,month]})
  ]);
  if(rows.rows.length>10000)throw Error('10 000 tadan ko‘p yozuv. Katta arxivni bo‘laklab eksport qilish kerak; hech narsa o‘chirilmaydi');
  const transactions=rows.rows.map(x=>({id:String(x.id),kind:x.kind,category:String(x.category),amount:Number(x.amount),note:String(x.note||''),date:String(x.day)}));
  const totals=transactions.reduce((acc,x)=>{acc[x.kind]+=x.amount;return acc;},{income:0,expense:0});
  return {format:'me-notes-finance-month-v1',exported_at:new Date().toISOString(),workspace:{id:w.id,kind:w.kind,name:w.name},
   month,closed_at:await closed(uid,wid,month),transactions,debts:await Debt.list(db,uid,wid,month),
   budgets:Object.fromEntries(budgets.rows.map(x=>[String(x.category),Number(x.limit_amount)])),totals};
 }
 async function resetBackup(uid,wid,month){
  if(!validMonth(month))throw Error('Oy noto‘g‘ri');
  const r=await db.execute({sql:'SELECT id,created FROM mn_month_reset_meta WHERE uid=? AND workspace_id=? AND month=? AND restored_at IS NULL ORDER BY created DESC LIMIT 1',
    args:[uid,wid,month]});
  if(!r.rows.length)return null;
  const info=r.rows[0];
  const [rows,budgets]=await Promise.all([
   db.execute({sql:'SELECT COUNT(*) AS n,COALESCE(SUM(CASE WHEN kind=? THEN amount ELSE 0 END),0) AS income,COALESCE(SUM(CASE WHEN kind=? THEN amount ELSE 0 END),0) AS expense FROM mn_month_reset_tx WHERE reset_id=?',
    args:['income','expense',info.id]}),
   db.execute({sql:'SELECT COUNT(*) AS n FROM mn_month_reset_budget WHERE reset_id=?',args:[info.id]})
  ]);
  return {id:String(info.id),created:String(info.created),count:Number(rows.rows[0].n),
   income:Number(rows.rows[0].income),expense:Number(rows.rows[0].expense),budgets:Number(budgets.rows[0].n)};
 }
 async function workspaces(uid){
  const [ws,arch,user]=await Promise.all([
   db.execute({sql:"SELECT w.id,w.kind,w.name,(SELECT COUNT(*) FROM mn_transactions t WHERE t.uid=? AND t.workspace_id=w.id) AS records FROM mn_workspaces w WHERE w.uid=? AND NOT EXISTS (SELECT 1 FROM mn_workspace_archive a WHERE a.workspace_id=w.id) ORDER BY w.created,w.id",args:[uid,uid]}),
   db.execute({sql:"SELECT w.id,w.kind,w.name,a.archived_at,(SELECT COUNT(*) FROM mn_transactions t WHERE t.uid=? AND t.workspace_id=w.id) AS records FROM mn_workspaces w JOIN mn_workspace_archive a ON a.workspace_id=w.id WHERE w.uid=? AND a.uid=? ORDER BY a.archived_at DESC",args:[uid,uid,uid]}),
   db.execute({sql:'SELECT active FROM mn_users WHERE uid=?',args:[uid]})
  ]);
  const activeList=ws.rows.map(w=>({id:String(w.id),kind:w.kind,name:String(w.name),records:Number(w.records)}));
  const archivedList=arch.rows.map(w=>({id:String(w.id),kind:w.kind,name:String(w.name),archived_at:String(w.archived_at),records:Number(w.records)}));
  const requested=String(user.rows[0]?.active||'');
  return {workspaces:activeList,archived:archivedList,
    active:activeList.some(w=>w.id===requested)?requested:(activeList[0]?.id||null)};
 }
 async function walletHistory(uid,wid,month){
  const w=await owned(uid,wid);
  if(!validMonth(month))throw Error('Hisobot oyi noto‘g‘ri');
  const [tx,ruleRows,confirmations]=await db.batch([
   {sql:"SELECT substr(day,1,7) AS month,category,note,SUM(amount) AS amount FROM mn_transactions WHERE uid=? AND workspace_id=? AND kind='expense' AND day<? GROUP BY substr(day,1,7),category,note",args:[uid,wid,month+'-01']},
   {sql:'SELECT month,rules FROM mn_allocation_rules WHERE uid=? AND workspace_id=? AND month<=? ORDER BY month',args:[uid,wid,month]},
   {sql:'SELECT month,amount FROM mn_savings_confirmations WHERE uid=? AND workspace_id=? AND month<? ORDER BY month',args:[uid,wid,month]}
  ],'read');
  return F.walletHistory({kind:w.kind,allocation_enabled:true,categories:(await preferences(w)).categories},month,tx.rows.map(t=>({kind:'expense',category:String(t.category),note:String(t.note||''),amount:Number(t.amount),date:String(t.month)+'-01'})),ruleRows.rows.map(r=>({month:String(r.month),rules:F.validateAllocationRules(JSON.parse(r.rules))})),confirmations.rows);
 }
 async function strategyPlan(uid,wid,month){
  const r=await db.execute({sql:'SELECT month,settings FROM mn_strategy_plans WHERE uid=? AND workspace_id=? AND month<=? ORDER BY month DESC LIMIT 1',args:[uid,wid,month]});
  if(!r.rows.length)return null;
  return {...validateStrategy(JSON.parse(r.rows[0].settings)),month:String(r.rows[0].month)};
 }
 async function ledger(uid,wid,month){
  const w=await owned(uid,wid);
  if(!validMonth(month))throw Error('Hisobot oyi noto‘g‘ri');
  // Opening balance is derived, never inserted as income. Read it with the selected month in one snapshot.
  const [rows,bs,prior]=await db.batch([
   {sql:'SELECT id,kind,category,amount,note,day FROM mn_transactions WHERE uid=? AND workspace_id=? AND day>=? AND day<? ORDER BY day DESC,rowid DESC LIMIT 10001',args:[uid,wid,month+'-01',nextMonth(month)+'-01']},
   {sql:'SELECT category,limit_amount FROM mn_budgets WHERE workspace_id=? AND month=?',args:[wid,month]},
   Savings.openingQuery(uid,wid,month,true)
  ],'read');
  if(rows.rows.length>10000)throw Error('Oylik hisobot uchun 10 000 tadan ortiq yozuv bor. Hisob noto‘g‘ri chiqmasligi uchun bu oy bo‘laklab tekshirilishi kerak.');
  const transactions=rows.rows.map(r=>({id:String(r.id),kind:r.kind,category:String(r.category),amount:Number(r.amount),note:String(r.note||''),date:String(r.day)}));
  const budgets=Object.fromEntries(bs.rows.map(r=>[String(r.category),Number(r.limit_amount)]));
  const prefs=await preferences(w);
  const [allocation_enabled,allocation_rules,savings_confirmed,goalRows,investmentRows]=await Promise.all([allocationEnabled(uid,w),allocationRules(uid,wid,month),Savings.read(db,uid,wid,month),Savings.goals(db,uid,wid),Savings.investments(db,uid,wid)]);
  const debts=await Debt.list(db,uid,wid,month);
  const upcoming_debts=month===F.today().slice(0,7)?await Debt.upcoming(db,uid,wid,month):[];
  const strategy=await strategyPlan(uid,wid,month);
  const shadow={kind:w.kind,allocation_enabled,allocation_rules,strategy,categories:prefs.categories,keywords:prefs.keywords,budgets:{[month]:budgets},transactions,debts};
  const summary=F.summary(shadow,month),debt_cash=F.debtCash(debts,month);
  const closing=F.cashBalance(Number(prior.rows[0].net),summary.income,summary.expense,debt_cash.received,debt_cash.paid);
  if(closing===null)throw Error('Qoldiq hisoblash chegarasidan oshgan');
  const closedAt=await closed(uid,wid,month);
  const plan=F.salaryAllocation(shadow,month);
  const wallet_history=await walletHistory(uid,wid,month);
  return {workspace:{id:w.id,kind:w.kind,name:w.name},month,closed_at:closedAt,reset_backup:await resetBackup(uid,wid,month),transactions,debts,upcoming_debts,debt_cash,bank_settlement_enabled:bankSettlementEnabled,more:false,opening_confirmation:{has_history:!!Number(prior.rows[0].has_history),confirmed:prior.rows[0].confirmed===null?null:Number(prior.rows[0].confirmed)},
    totals:{income:summary.income,expense:summary.expense,net:summary.net,opening_balance:Number(prior.rows[0].net),closing_balance:closing},categories:summary.budgets,category_options:prefs.categories,keywords:prefs.keywords,budgets,plan,strategy,allocation_enabled,allocation_rules,savings_confirmed,wallet_history,investments:investmentRows,savings_goals:goalRows.map(g=>({name:String(g.name),target:Number(g.target),saved:Number(g.saved)}))};
 }
 async function execute(uid,body){
  let opId=body?.op_id;const wid=body?.workspace_id,action=body?.action;
  if(!validId(opId)||typeof wid!=='string'||wid.length>128)throw Error('Amal ID yoki hisob noto‘g‘ri');
  if(!['add','add_many','budget','delete','edit','switch','new_workspace','import','category_add','category_delete','keyword_add','keyword_delete','month_close','month_reopen','month_clear','month_unclear','workspace_rename','workspace_archive','workspace_restore','allocation_toggle','allocation_rules','savings_confirm','savings_goal','investment_save','opening_confirm','debt_create','debt_payment','debt_settle','debt_quick','debt_import_bank','debt_correct','debt_convert_expense','strategy_save'].includes(action))throw Error('Amal turi noto‘g‘ri');
  const bankBatch=action==='debt_import_bank'?BankImport.parseBankImport(body.text,F.today().slice(0,7)):null;
  if(bankBatch)opId='bank-import:'+createHash('sha256').update(JSON.stringify([uid,wid,BankImport.canonicalBankImport(bankBatch)])).digest('hex');
  const previous=await db.execute({sql:'SELECT uid FROM mn_api_ops WHERE id=?',args:[opId]});
  if(previous.rows.length){
   if(previous.rows[0].uid!==uid)throw forbidden('Amal boshqa foydalanuvchiga tegishli');
   return {already:true};
  }
  const w=await owned(uid,wid),now=new Date().toISOString(),steps=[];
  const prefs=await preferences(w);
  const temp={kind:w.kind,categories:prefs.categories,keywords:prefs.keywords};
  let result={};
  if(action==='strategy_save'){
   const month=F.today().slice(0,7);
   if(body.month!==month)throw Error('Moliyaviy rejani joriy oyda saqlang');
   await assertMonthWritable(uid,wid,month);
   const prior=await strategyPlan(uid,wid,month);
   const settings=validateStrategy({...prior,...body.settings});
   if(settings.extraMonth&&settings.extraMonth>month)throw Error('Qo‘shimcha ajratma faqat joriy oy uchun');
   const rules=(await allocationRules(uid,wid,month))||F.defaultAllocationRules();
   const validWallet=id=>rules.buckets.some(b=>b.id===id);
   if(settings.reserveDestination&&!validWallet(settings.reserveDestination))throw Error('Mavjud hamyonni tanlang');
   if(settings.reserveDestination!==prior?.reserveDestination&&settings.reserveDestination&&(!settings.essential||settings.emergency<settings.essential*settings.emergencyMonths))throw Error('Avval yostiqcha maqsadini to‘ldiring');
   const goals=await Savings.goals(db,uid,wid);
   if([...Object.keys(settings.deadlines),...Object.keys(settings.goalSources||{})].some(name=>!goals.some(g=>String(g.name)===name)))throw Error('Maqsad ro‘yxatini yangilang');
   steps.push({sql:'INSERT INTO mn_api_ops(id,uid,workspace_id,kind,created) VALUES(?,?,?,?,?)',args:[opId,uid,wid,action,now]});
   steps.push({sql:'INSERT INTO mn_strategy_plans(uid,workspace_id,month,settings) VALUES(?,?,?,?) ON CONFLICT(uid,workspace_id,month) DO UPDATE SET settings=excluded.settings',args:[uid,wid,month,JSON.stringify(settings)]});
   result={strategy:{...settings,month}};
  }else if(action==='debt_convert_expense'){
   const month=F.today().slice(0,7),id=body.transaction_id;
   if(body.month!==month||body.confirm!==true||!validId(id))throw Error('Joriy oy qarz to‘lovini tasdiqlang');
   await assertMonthWritable(uid,wid,month);
   const q=await db.execute({sql:"SELECT id,amount,note,day FROM mn_transactions WHERE id=? AND uid=? AND workspace_id=? AND kind='expense' AND day>=? AND day<?",args:[id,uid,wid,month+'-01',nextMonth(month)+'-01']});
   const old=q.rows[0];if(!old)throw Error('Chiqim topilmadi yoki avval o‘tkazilgan');
   const quick=F.debtFromExpense(old.note,Number(old.amount));if(!quick)throw Error('Qarz qaytarish yozuvi aniqlanmadi');
   const plan=F.debtPaymentPlan(await Debt.list(db,uid,wid,month),quick.name,quick.amount);
   // A transaction-specific operation key prevents converting the same expense twice.
   const key='debt_convert:'+createHash('sha256').update(id).digest('hex');
   steps.push({sql:'INSERT INTO mn_api_ops(id,uid,workspace_id,kind,created) VALUES(?,?,?,?,?)',args:[opId,uid,wid,action,now]});
   steps.push({sql:"INSERT INTO mn_api_ops(id,uid,workspace_id,kind,created) VALUES(?,?,?,CASE WHEN EXISTS(SELECT 1 FROM mn_transactions WHERE id=? AND uid=? AND workspace_id=? AND kind='expense' AND amount=? AND note=? AND day=?) THEN ? ELSE NULL END,?)",args:[key,uid,wid,id,uid,wid,Number(old.amount),String(old.note),String(old.day),action,now]});
   for(const payment of plan.payments)steps.push(Debt.payment(uid,wid,payment,month));
   steps.push({sql:'DELETE FROM mn_transactions WHERE id=? AND uid=? AND workspace_id=?',args:[id,uid,wid]});
   result={remaining:plan.remaining,paid:quick.amount};
  }else if(action==='debt_settle'){
   if(!bankSettlementEnabled)throw Error('Bank kreditini muddatidan oldin yopish hozircha sinov rejimida');
   const month=F.today().slice(0,7);
   if(body.month!==month||body.confirm!==true)throw Error('Faqat joriy oyda yopish amalini tasdiqlang');
   await assertMonthWritable(uid,wid,month);
   const q=await Debt.settlementQuote(db,{uid,wid,id:body.debt_id,cash:body.cash,month});
   if(q.remaining!==body.expected_remaining)throw Error('Jadval qoldig‘i o‘zgargan. Bank bilan qayta tekshiring.');
   // Owner/month protection and quote-dependent trigger execute atomically.
   steps.push({sql:"INSERT INTO mn_api_ops(id,uid,workspace_id,kind,created) VALUES(?,?,?,CASE WHEN EXISTS(SELECT 1 FROM mn_workspaces WHERE uid=? AND id=? AND NOT EXISTS(SELECT 1 FROM mn_workspace_archive WHERE workspace_id=?)) AND NOT EXISTS(SELECT 1 FROM mn_closed_months WHERE uid=? AND workspace_id=? AND month=?) THEN ? ELSE NULL END,?)",args:[opId,uid,wid,uid,wid,wid,uid,wid,month,action,now]});
   steps.push(Debt.settlement(uid,wid,body,month));
   result={paid:q.cash,waived:q.saving,remaining:0};
  }else if(action==='debt_correct'){
   const month=F.today().slice(0,7);
   if(body.month!==month)throw Error('Qarz amali faqat joriy oyda tahrirlanadi');
   await assertMonthWritable(uid,wid,month);
   const correction=await Debt.correction(db,uid,wid,body,month);
   steps.push({sql:'INSERT INTO mn_api_ops(id,uid,workspace_id,kind,created) VALUES(?,?,?,?,?)',args:[opId,uid,wid,action,now]},correction);
   result={corrected:true};
  }else if(action==='debt_import_bank'){
   const {month,rows}=bankBatch;
   await assertMonthWritable(uid,wid,month);
   steps.push({sql:'INSERT INTO mn_api_ops(id,uid,workspace_id,kind,created) VALUES(?,?,?,?,?)',args:[opId,uid,wid,action,now]});
   for(const row of rows){
    // The guard and all inserts are in the same write batch. A duplicate name in the same starting month aborts the entire import.
    const rowKey='bank-row:'+createHash('sha256').update(JSON.stringify([uid,wid,month,row.name.toLowerCase()])).digest('hex');
    steps.push({sql:"INSERT INTO mn_api_ops(id,uid,workspace_id,kind,created) VALUES(?,?,?,CASE WHEN EXISTS(SELECT 1 FROM mn_debts WHERE uid=? AND workspace_id=? AND start_month=? AND lower(trim(name))=lower(?) AND debt_kind='bank') THEN NULL ELSE ? END,?)",args:[rowKey,uid,wid,uid,wid,month,row.name,action,now]});
    steps.push(Debt.create(uid,wid,row,month,0,{allowUnknownBankDay:true}).statement);
   }
   result={count:rows.length,month,total:rows.reduce((sum,r)=>sum+r.amount,0),monthly:rows.reduce((sum,r)=>sum+r.monthly_due,0)};
  }else if(action==='debt_create'||action==='debt_payment'||action==='debt_quick'){

   const month=F.today().slice(0,7);if(body.month!==month)throw Error('Qarz amali faqat joriy oyda');
   await assertMonthWritable(uid,wid,month);
   steps.push({sql:'INSERT INTO mn_api_ops(id,uid,workspace_id,kind,created) VALUES(?,?,?,?,?)',args:[opId,uid,wid,action,now]});
   const quick=action==='debt_quick'?F.parseDebtQuick(body.text):null;
   if(action==='debt_quick'&&(!quick||quick.invalid))throw Error('Misol: Akamdan 200 ming qarz oldim yoki Akamga 100 ming qarzni qaytardim');
   if(action==='debt_create'||quick?.action==='debt_create'){
    const data=await ledger(uid,wid,month),p=data.plan;
    const available=p? (p.buckets||[]).filter(([id])=>!['ehson','kelajak','oyin','qarz'].includes(id)).reduce((s,[id])=>s+Number(p[id]||0),0):0;
    const d=Debt.create(uid,wid,quick||body,month,available);steps.push(d.statement);result={debt_id:d.id,months:d.months,capacity:d.capacity};
   }else if(quick){
    const plan=F.debtPaymentPlan(await Debt.list(db,uid,wid,month),quick.name,quick.amount);
    for(const payment of plan.payments)steps.push(Debt.payment(uid,wid,payment,month));
    result={remaining:plan.remaining,paid:quick.amount};
   }else steps.push(Debt.payment(uid,wid,body,month));
  }else if(action==='opening_confirm'){
   if(body.month!==F.today().slice(0,7))throw Error('Faqat joriy oy qoldig‘i tahrirlanadi');
   await assertMonthWritable(uid,wid,body.month);
   const n=Savings.openingAmount(body.amount);if(n===null)throw Error('Qoldiq noto‘g‘ri');
   steps.push({sql:'INSERT INTO mn_api_ops(id,uid,workspace_id,kind,created) VALUES(?,?,?,?,?)',args:[opId,uid,wid,action,now]});
   steps.push(Savings.openingWrite(uid,wid,body.month,n));
  }else if(action==='add'||action==='add_many'){
   const entries=prepareEntries(action==='add'?[body.entry]:body.entries,w.kind,prefs.categories);
   for(const month of new Set(entries.map(x=>monthOfDay(x.date))))await assertMonthWritable(uid,wid,month);
   steps.push({sql:'INSERT INTO mn_api_ops(id,uid,workspace_id,kind,created) VALUES(?,?,?,?,?)',args:[opId,uid,wid,action,now]});
   for(let i=0;i<entries.length;i++){
    const x=entries[i];
    steps.push({sql:'INSERT INTO mn_transactions(id,uid,workspace_id,update_id,kind,category,amount,note,day,created) VALUES(?,?,?,?,?,?,?,?,?,?)',
      args:[randomUUID(),uid,wid,updateId(opId,i),x.kind,x.category,x.amount,x.note,x.date,now]});
   }
   result={saved:entries.length};
  }else if(action==='import'){
   const source=body.source_workspace;
   if(typeof source!=='string'||!/^[a-zA-Z0-9:_-]{1,100}$/.test(source))throw Error('Eski hisob manbasi noto‘g‘ri');
   if(body.source_kind!==w.kind)throw Error('Eski va yangi hisob turlari bir xil bo‘lishi shart');
   if(!Array.isArray(body.entries)||!body.entries.length||body.entries.length>20)throw Error('Bir paketda 1–20 ta yozuv');
   const ids=new Set(),entries=body.entries.map(x=>{
    if(!x||typeof x.source_id!=='string'||!/^[a-zA-Z0-9:_-]{1,100}$/.test(x.source_id)||ids.has(x.source_id))throw Error('Eski yozuv ID noto‘g‘ri');
    ids.add(x.source_id);
    const note=String(x.note||'').trim();
    const originalCategory=String(x.category||'').slice(0,80);
    const category=prefs.categories[x.kind]?.includes(originalCategory)?originalCategory:F.fallbackCategory(prefs.categories,x.kind);
    const transformed={kind:x.kind,date:x.date,amount:x.amount,category,
      note:category!==originalCategory?('['+originalCategory+'] '+note).slice(0,160):(note||originalCategory)};
    return {...prepareEntries([transformed],w.kind,prefs.categories)[0],source_id:x.source_id};
   });
   for(const month of new Set(entries.map(x=>monthOfDay(x.date))))await assertMonthWritable(uid,wid,month);
   steps.push({sql:'INSERT INTO mn_api_ops(id,uid,workspace_id,kind,created) VALUES(?,?,?,?,?)',args:[opId,uid,wid,action,now]});
   for(const x of entries){
    const transactionId=randomUUID();
    steps.push({sql:'INSERT INTO mn_transactions(id,uid,workspace_id,update_id,kind,category,amount,note,day,created) SELECT ?,?,?,?,?,?,?,?,?,? WHERE NOT EXISTS (SELECT 1 FROM mn_import_rows WHERE uid=? AND source_workspace=? AND source_txid=?)',
      args:[transactionId,uid,wid,updateId('import:'+uid+':'+source+':'+x.source_id,0),x.kind,x.category,x.amount,x.note,x.date,now,uid,source,x.source_id]});
    steps.push({sql:'INSERT OR IGNORE INTO mn_import_rows(uid,source_workspace,source_txid,workspace_id,transaction_id) VALUES(?,?,?,?,?)',
     args:[uid,source,x.source_id,wid,transactionId]});
   }
   result={attempted:entries.length};
  }else if(action==='allocation_rules'||action==='savings_confirm'||action==='savings_goal'||action==='investment_save'){
   steps.push({sql:'INSERT INTO mn_api_ops(id,uid,workspace_id,kind,created) VALUES(?,?,?,?,?)',args:[opId,uid,wid,action,now]});
   if(action==='allocation_rules'){
    if(body.month!==F.today().slice(0,7))throw Error('Taqsimotni faqat joriy oyda o‘zgartiring');
    await assertMonthWritable(uid,wid,body.month);
    const rules=F.validateAllocationRules(body.rules);
    if(Object.keys(rules.mapping).some(cat=>!prefs.categories.expense.includes(cat)))throw Error('Kategoriya topilmadi');
    steps.push({sql:'INSERT INTO mn_allocation_rules(uid,workspace_id,month,rules) VALUES(?,?,?,?) ON CONFLICT(uid,workspace_id,month) DO UPDATE SET rules=excluded.rules',args:[uid,wid,body.month,JSON.stringify(rules)]});
   }else if(action==='investment_save'){
    const g=body.investment&&Savings.parseInvestment([body.investment.name,body.investment.principal,body.investment.value].join('|'));
    if(!g)throw Error('Investitsiya ma’lumoti noto‘g‘ri');
    const list=await Savings.investments(db,uid,wid);
    if(list.length>=20&&!list.some(x=>x.name===g.name))throw Error('20 ta investitsiya chegarasi');
    steps.push(Savings.investmentStatement(uid,wid,g));
   }else if(action==='savings_confirm'){
    if(body.month!==F.today().slice(0,7))throw Error('Jamg‘armani faqat joriy oyda tahrirlang');
    await assertMonthWritable(uid,wid,body.month);
    const n=Savings.amount(body.amount);if(n===null)throw Error('Jamg‘arma summasi noto‘g‘ri');
    steps.push({sql:'INSERT INTO mn_savings_confirmations(uid,workspace_id,month,amount,update_id) VALUES(?,?,?,?,0) ON CONFLICT(uid,workspace_id,month) DO UPDATE SET amount=excluded.amount',args:[uid,wid,body.month,n]});
   }else{
    const g=body.goal&&Savings.parseGoal([body.goal.name,body.goal.target,body.goal.saved].join('|'));
    if(!g)throw Error('Maqsad noto‘g‘ri');
    const list=await Savings.goals(db,uid,wid);
    if(list.length>=20&&!list.some(x=>x.name===g.name))throw Error('20 ta maqsad chegarasi');
    steps.push({sql:'INSERT INTO mn_savings_goals(uid,workspace_id,name,target,saved,update_id) SELECT ?,?,?,?,?,0 WHERE EXISTS(SELECT 1 FROM mn_savings_goals WHERE uid=? AND workspace_id=? AND name=?) OR (SELECT COUNT(*) FROM mn_savings_goals WHERE uid=? AND workspace_id=?)<20 ON CONFLICT(uid,workspace_id,name) DO UPDATE SET target=excluded.target,saved=excluded.saved',args:[uid,wid,g.name,g.target,g.saved,uid,wid,g.name,uid,wid]});
    if(Object.hasOwn(body.goal,'deadline')||Object.hasOwn(body.goal,'source')){
     const month=F.today().slice(0,7),deadline=body.goal.deadline;
     await assertMonthWritable(uid,wid,month);
     if(deadline!==undefined&&deadline!==''&&!validMonth(deadline))throw Error('Maqsad muddati noto‘g‘ri');
     const prior=await strategyPlan(uid,wid,month);
     const settings=prior||{mode:'fixed',months:12,total:0,stable:0,emergency:0,essential:0,emergencyMonths:6,deadlines:{}};
     const deadlines=Object.assign(Object.create(null),settings.deadlines);
     if(deadline!==undefined){if(deadline)deadlines[g.name]=deadline;else delete deadlines[g.name];}
     const goalSources=Object.assign(Object.create(null),settings.goalSources||{});
     if(Object.hasOwn(body.goal,'source')){const source=body.goal.source,rules=await allocationRules(uid,wid,month);if(source!==''&&!(rules||F.defaultAllocationRules()).buckets.some(b=>b.id===source))throw Error('Maqsad hamyonini tanlang');if(source)goalSources[g.name]=source;else delete goalSources[g.name];}
     const validated=validateStrategy({...settings,deadlines,goalSources});
     steps.push({sql:'INSERT INTO mn_strategy_plans(uid,workspace_id,month,settings) VALUES(?,?,?,?) ON CONFLICT(uid,workspace_id,month) DO UPDATE SET settings=excluded.settings',args:[uid,wid,month,JSON.stringify(validated)]});
    }
   }
  }else if(action==='allocation_toggle'){
   if(typeof body.enabled!=='boolean')throw Error('Taqsimot holati noto‘g‘ri');
   steps.push({sql:'INSERT INTO mn_api_ops(id,uid,workspace_id,kind,created) VALUES(?,?,?,?,?)',args:[opId,uid,wid,action,now]});
   steps.push({sql:'INSERT INTO mn_workspace_allocation(workspace_id,uid,enabled,updated_at) VALUES(?,?,?,?) ON CONFLICT(workspace_id) DO UPDATE SET enabled=excluded.enabled,updated_at=excluded.updated_at WHERE mn_workspace_allocation.uid=excluded.uid',
    args:[wid,uid,body.enabled?1:0,now]});
   result={allocation_enabled:body.enabled};
  }else if(action==='budget'){
   if(!prefs.categories.expense.includes(body.category))throw Error('Kategoriya noto‘g‘ri');
   if(!validMonth(body.month))throw Error('Oy noto‘g‘ri');
   await assertMonthWritable(uid,wid,body.month);
   const limit=Number(body.limit);
   if(!Number.isSafeInteger(limit)||limit<0||limit>1000000000000)throw Error('Limit noto‘g‘ri');
   steps.push({sql:'INSERT INTO mn_api_ops(id,uid,workspace_id,kind,created) VALUES(?,?,?,?,?)',args:[opId,uid,wid,action,now]});
   if(limit===0)steps.push({sql:'DELETE FROM mn_budgets WHERE workspace_id=? AND month=? AND category=?',args:[wid,body.month,body.category]});
   else steps.push({sql:'INSERT INTO mn_budgets(workspace_id,month,category,limit_amount) VALUES(?,?,?,?) ON CONFLICT(workspace_id,month,category) DO UPDATE SET limit_amount=excluded.limit_amount',args:[wid,body.month,body.category,limit]});
  }else if(action==='delete'){
   if(!validId(body.transaction_id)||body.transaction_id.startsWith('pending:'))throw Error('Yozuv ID noto‘g‘ri');
   const row=await db.execute({sql:'SELECT day FROM mn_transactions WHERE uid=? AND workspace_id=? AND id=?',args:[uid,wid,body.transaction_id]});
   // Delete is idempotent within the authenticated user's owned workspace.
   // A stale queued delete must not block later operations; never touch other accounts.
   steps.push({sql:'INSERT INTO mn_api_ops(id,uid,workspace_id,kind,created) VALUES(?,?,?,?,?)',args:[opId,uid,wid,action,now]});
   if(row.rows.length){
    await assertMonthWritable(uid,wid,monthOfDay(String(row.rows[0].day)));
    steps.push({sql:'DELETE FROM mn_transactions WHERE uid=? AND workspace_id=? AND id=?',args:[uid,wid,body.transaction_id]});
    result={deleted:1};
   }else result={deleted:0,already_absent:true};
  }else if(action==='edit'){
   if(typeof body.transaction_id!=='string'||body.transaction_id.length>96)throw Error('Yozuv ID noto‘g‘ri');
   const prev=await db.execute({sql:'SELECT id,kind,category,amount,note,day FROM mn_transactions WHERE uid=? AND workspace_id=? AND id=?',args:[uid,wid,body.transaction_id]});
   if(!prev.rows.length)throw Error('Yozuv topilmadi');
   const old=prev.rows[0];
   await assertMonthWritable(uid,wid,monthOfDay(String(old.day)));
   const entry=prepareEntries([{kind:body.entry?.kind??old.kind,amount:body.entry?.amount??Number(old.amount),
    category:body.entry?.category??old.category,note:body.entry?.note??old.note,date:body.entry?.date??old.day}],w.kind,prefs.categories)[0];
   await assertMonthWritable(uid,wid,monthOfDay(entry.date));
   steps.push({sql:'INSERT INTO mn_api_ops(id,uid,workspace_id,kind,created) VALUES(?,?,?,?,?)',args:[opId,uid,wid,action,now]});
   steps.push({sql:'UPDATE mn_transactions SET kind=?,category=?,amount=?,note=?,day=? WHERE id=? AND uid=? AND workspace_id=?',
    args:[entry.kind,entry.category,entry.amount,entry.note,entry.date,body.transaction_id,uid,wid]});
   result={updated:1};
  }else if(action==='category_add'){
   const kind=body.kind,name=String(body.name||'').trim();
   F.addCategory(temp,kind,name);
   steps.push({sql:'INSERT INTO mn_api_ops(id,uid,workspace_id,kind,created) VALUES(?,?,?,?,?)',args:[opId,uid,wid,action,now]});
   steps.push({sql:'INSERT INTO mn_extra_categories(workspace_id,kind,name) VALUES(?,?,?)',args:[wid,kind,name]});
   result={category:name};
  }else if(action==='category_delete'){
   const kind=body.kind,name=body.name;
   if(!['income','expense'].includes(kind)||typeof name!=='string'||F.baseCategories(w)[kind].includes(name)||!prefs.categories[kind].includes(name))throw Error('Faqat qo‘shimcha kategoriyani o‘chirish mumkin');
   const [used,limits]=await Promise.all([
    db.execute({sql:'SELECT COUNT(*) AS n FROM mn_transactions WHERE workspace_id=? AND uid=? AND kind=? AND category=?',args:[wid,uid,kind,name]}),
    db.execute({sql:'SELECT COUNT(*) AS n FROM mn_budgets WHERE workspace_id=? AND category=?',args:[wid,name]})
   ]);
   if(Number(used.rows[0].n)||Number(limits.rows[0].n))throw Error('Avval ushbu kategoriya yozuvlari yoki limitlarini boshqa kategoriyaga o‘tkazing');
   steps.push({sql:'INSERT INTO mn_api_ops(id,uid,workspace_id,kind,created) VALUES(?,?,?,?,?)',args:[opId,uid,wid,action,now]});
   steps.push({sql:'DELETE FROM mn_keyword_aliases WHERE workspace_id=? AND kind=? AND category=?',args:[wid,kind,name]});
   steps.push({sql:'DELETE FROM mn_extra_categories WHERE workspace_id=? AND kind=? AND name=?',args:[wid,kind,name]});
  }else if(action==='keyword_add'||action==='keyword_delete'){
   const kind=body.kind,category=body.category,word=String(body.word||'');
   if(action==='keyword_add'){
    const normalized=F.addKeyword(temp,kind,category,word);
    steps.push({sql:'INSERT INTO mn_api_ops(id,uid,workspace_id,kind,created) VALUES(?,?,?,?,?)',args:[opId,uid,wid,action,now]});
    steps.push({sql:'INSERT INTO mn_keyword_aliases(workspace_id,kind,category,word) VALUES(?,?,?,?)',args:[wid,kind,category,normalized]});
   }else{
    F.removeKeyword(temp,kind,category,word);
    steps.push({sql:'INSERT INTO mn_api_ops(id,uid,workspace_id,kind,created) VALUES(?,?,?,?,?)',args:[opId,uid,wid,action,now]});
    steps.push({sql:'DELETE FROM mn_keyword_aliases WHERE workspace_id=? AND kind=? AND category=? AND word=?',
     args:[wid,kind,category,F.normalizeKeyword(word)]});
   }
  }else if(action==='month_clear'){
   const month=body.month,includeBudgets=body.include_budgets;
   if(!validMonth(month)||body.confirm!=='TOZALA'||typeof includeBudgets!=='boolean')throw Error('Tozalash ma’lumotlari yoki tasdiq noto‘g‘ri');
   await assertMonthWritable(uid,wid,month);
   if((await Debt.list(db,uid,wid,month)).some(d=>d.start_month===month||d.paid_month>0))throw Error('Bu oyda qarz amallari mavjud. Qarz tarixini asrash uchun tozalash bloklandi.');
   if(await resetBackup(uid,wid,month))throw Error('Bu oyda oldingi tozalash zaxirasi mavjud. Yangi tozalashdan oldin uni qayta tiklang');
   const {start,end}=monthRange(month);
   const [r,bs]=await Promise.all([
    db.execute({sql:'SELECT COUNT(*) AS n FROM mn_transactions WHERE uid=? AND workspace_id=? AND day>=? AND day<?',args:[uid,wid,start,end]}),
    db.execute({sql:'SELECT COUNT(*) AS n FROM mn_budgets WHERE workspace_id=? AND month=?',args:[wid,month]})
   ]);
   const count=Number(r.rows[0].n),budgetCount=includeBudgets?Number(bs.rows[0].n):0;
   if(count>10000)throw Error('10 000 tadan ko‘p yozuvni bu usulda tozalash mumkin emas');
   if(count+budgetCount===0)throw Error('Tanlangan oyda tozalanadigan yozuv yoki limit yo‘q');
   steps.push({sql:'INSERT INTO mn_api_ops(id,uid,workspace_id,kind,created) VALUES(?,?,?,?,?)',args:[opId,uid,wid,action,now]});
   steps.push({sql:'INSERT INTO mn_month_reset_meta(id,uid,workspace_id,month,created,restored_at) VALUES(?,?,?,?,?,NULL)',args:[opId,uid,wid,month,now]});
   steps.push({sql:'INSERT INTO mn_month_reset_tx(reset_id,id,uid,workspace_id,update_id,kind,category,amount,note,day,created) SELECT ?,id,uid,workspace_id,update_id,kind,category,amount,note,day,created FROM mn_transactions WHERE uid=? AND workspace_id=? AND day>=? AND day<?',args:[opId,uid,wid,start,end]});
   if(includeBudgets)steps.push({sql:'INSERT INTO mn_month_reset_budget(reset_id,workspace_id,month,category,limit_amount) SELECT ?,workspace_id,month,category,limit_amount FROM mn_budgets WHERE workspace_id=? AND month=?',args:[opId,wid,month]});
   steps.push({sql:'DELETE FROM mn_transactions WHERE uid=? AND workspace_id=? AND day>=? AND day<?',args:[uid,wid,start,end]});
   if(includeBudgets)steps.push({sql:'DELETE FROM mn_budgets WHERE workspace_id=? AND month=?',args:[wid,month]});
   result={month,cleared:count,cleared_budgets:budgetCount,backup_id:opId};
  }else if(action==='month_unclear'){
   const month=body.month;
   if(!validMonth(month)||body.confirm!=='TIKLA')throw Error('Tiklash tasdiqi noto‘g‘ri');
   await assertMonthWritable(uid,wid,month);
   const backup=await resetBackup(uid,wid,month);
   if(!backup)throw Error('Bu oy uchun tiklanadigan nusxa yo‘q');
   const {start,end}=monthRange(month);
   const [r,bs]=await Promise.all([
    db.execute({sql:'SELECT COUNT(*) AS n FROM mn_transactions WHERE uid=? AND workspace_id=? AND day>=? AND day<?',args:[uid,wid,start,end]}),
    db.execute({sql:'SELECT COUNT(*) AS n FROM mn_budgets WHERE workspace_id=? AND month=?',args:[wid,month]})
   ]);
   if(Number(r.rows[0].n)>0||backup.budgets>0&&Number(bs.rows[0].n)>0)
    throw Error('Tiklash xavfsizligi: bu oyda yangi yozuv yoki limit bor. Avval ularning zaxirasini olib, alohida tahrir qiling');
   steps.push({sql:'INSERT INTO mn_api_ops(id,uid,workspace_id,kind,created) VALUES(?,?,?,?,?)',args:[opId,uid,wid,action,now]});
   steps.push({sql:'INSERT INTO mn_transactions(id,uid,workspace_id,update_id,kind,category,amount,note,day,created) SELECT id,uid,workspace_id,update_id,kind,category,amount,note,day,created FROM mn_month_reset_tx WHERE reset_id=? AND uid=? AND workspace_id=?',args:[backup.id,uid,wid]});
   steps.push({sql:'INSERT INTO mn_budgets(workspace_id,month,category,limit_amount) SELECT workspace_id,month,category,limit_amount FROM mn_month_reset_budget WHERE reset_id=? AND workspace_id=? AND month=?',args:[backup.id,wid,month]});
   steps.push({sql:'UPDATE mn_month_reset_meta SET restored_at=? WHERE id=? AND uid=? AND workspace_id=?',args:[now,backup.id,uid,wid]});
   result={month,restored:backup.count,restored_budgets:backup.budgets};
  }else if(action==='month_close'){
   const month=body.month;
   closedMonthPermitted(month);
   if(await closed(uid,wid,month))throw Error(month+' oyi allaqachon arxivlangan');
   steps.push({sql:'INSERT INTO mn_api_ops(id,uid,workspace_id,kind,created) VALUES(?,?,?,?,?)',args:[opId,uid,wid,action,now]});
   steps.push({sql:'INSERT INTO mn_closed_months(workspace_id,uid,month,closed_at) VALUES(?,?,?,?)',args:[wid,uid,month,now]});
   result={month,closed_at:now};
  }else if(action==='month_reopen'){
   const month=body.month;
   if(!F.validMonth(month))throw Error('Oy noto‘g‘ri');
   if(!(await closed(uid,wid,month)))throw Error('Bu oy arxivlanmagan');
   steps.push({sql:'INSERT INTO mn_api_ops(id,uid,workspace_id,kind,created) VALUES(?,?,?,?,?)',args:[opId,uid,wid,action,now]});
   steps.push({sql:'DELETE FROM mn_closed_months WHERE workspace_id=? AND uid=? AND month=?',args:[wid,uid,month]});
   result={month,reopened:true};
  }else if(action==='workspace_rename'){
   const name=String(body.name||'').trim().replace(/\s+/g,' ');
   if(name.length<2||name.length>60)throw Error('Hisob nomi 2–60 belgidan iborat bo‘lsin');
   const duplicate=await db.execute({sql:"SELECT id FROM mn_workspaces WHERE uid=? AND lower(name)=lower(?) AND id<>? AND NOT EXISTS (SELECT 1 FROM mn_workspace_archive a WHERE a.workspace_id=mn_workspaces.id) LIMIT 1",args:[uid,name,wid]});
   if(duplicate.rows.length)throw Error('Bunday nomli boshqa hisob bor');
   steps.push({sql:'INSERT INTO mn_api_ops(id,uid,workspace_id,kind,created) VALUES(?,?,?,?,?)',args:[opId,uid,wid,action,now]});
   steps.push({sql:'UPDATE mn_workspaces SET name=? WHERE id=? AND uid=?',args:[name,wid,uid]});
   result={renamed:name};
  }else if(action==='workspace_archive'){
   if(body.confirm!=='YOP')throw Error('Hisobni yopish uchun YOP deb tasdiqlang');
   const others=await db.execute({sql:"SELECT id FROM mn_workspaces w WHERE uid=? AND id<>? AND NOT EXISTS(SELECT 1 FROM mn_workspace_archive a WHERE a.workspace_id=w.id) ORDER BY created,id LIMIT 1",args:[uid,wid]});
   if(!others.rows.length)throw Error('Oxirgi faol hisobni yopib bo‘lmaydi');
   const nextId=String(others.rows[0].id);
   steps.push({sql:'INSERT INTO mn_api_ops(id,uid,workspace_id,kind,created) VALUES(?,?,?,?,?)',args:[opId,uid,wid,action,now]});
   steps.push({sql:'INSERT INTO mn_workspace_archive(workspace_id,uid,archived_at) VALUES(?,?,?)',args:[wid,uid,now]});
   steps.push({sql:'UPDATE mn_users SET active=? WHERE uid=? AND active=?',args:[nextId,uid,wid]});
   result={archived:wid,active:nextId};
  }else if(action==='workspace_restore'){
   const target=body.target_workspace_id;
   if(body.confirm!=='TIKLA'||typeof target!=='string'||target.length>128)throw Error('Tiklash ma’lumotlari noto‘g‘ri');
   const archived=await db.execute({sql:"SELECT w.id FROM mn_workspaces w JOIN mn_workspace_archive a ON a.workspace_id=w.id WHERE w.id=? AND w.uid=? AND a.uid=?",args:[target,uid,uid]});
   if(!archived.rows.length)throw Error('Tiklanadigan hisob topilmadi');
   const duplicate=await db.execute({sql:"SELECT id FROM mn_workspaces WHERE uid=? AND id<>? AND lower(name)=(SELECT lower(name) FROM mn_workspaces WHERE id=?) AND NOT EXISTS(SELECT 1 FROM mn_workspace_archive a WHERE a.workspace_id=mn_workspaces.id) LIMIT 1",args:[uid,target,target]});
   if(duplicate.rows.length)throw Error('Bir xil nomli faol hisob mavjud. Avval unga boshqa nom bering');
   const count=await db.execute({sql:"SELECT COUNT(*) AS n FROM mn_workspaces w WHERE uid=? AND NOT EXISTS(SELECT 1 FROM mn_workspace_archive a WHERE a.workspace_id=w.id)",args:[uid]});
   if(Number(count.rows[0].n)>=12)throw Error('12 tadan ko‘p faol hisob bo‘lishi mumkin emas');
   steps.push({sql:'INSERT INTO mn_api_ops(id,uid,workspace_id,kind,created) VALUES(?,?,?,?,?)',args:[opId,uid,wid,action,now]});
   steps.push({sql:'DELETE FROM mn_workspace_archive WHERE workspace_id=? AND uid=?',args:[target,uid]});
   result={restored:target};
  }else if(action==='switch'){
   steps.push({sql:'INSERT INTO mn_api_ops(id,uid,workspace_id,kind,created) VALUES(?,?,?,?,?)',args:[opId,uid,wid,action,now]});
   steps.push({sql:'UPDATE mn_users SET active=? WHERE uid=?',args:[wid,uid]});
  }else if(action==='new_workspace'){
   const kind=body.new_kind,name=String(body.name||'').trim().replace(/\s+/g,' ').slice(0,60);
   if(!F.KINDS[kind])throw Error('Hisob turi noto‘g‘ri');
   const display=name||F.KINDS[kind];
   if(display.length<2||display.length>60)throw Error('Hisob nomi noto‘g‘ri');
   const count=await db.execute({sql:"SELECT COUNT(*) AS n FROM mn_workspaces w WHERE uid=? AND NOT EXISTS(SELECT 1 FROM mn_workspace_archive a WHERE a.workspace_id=w.id)",args:[uid]});
   if(Number(count.rows[0].n)>=12)throw Error('12 tadan ortiq faol hisob ochilmaydi');
   const duplicate=await db.execute({sql:"SELECT id FROM mn_workspaces w WHERE uid=? AND lower(name)=lower(?) AND NOT EXISTS(SELECT 1 FROM mn_workspace_archive a WHERE a.workspace_id=w.id) LIMIT 1",args:[uid,display]});
   if(duplicate.rows.length)throw Error('Bunday hisob allaqachon mavjud. Hisoblar ro‘yxatidan tanlang');
   const id=F.newWorkspaceId(kind,randomUUID(),standardNew);
   steps.push({sql:'INSERT INTO mn_api_ops(id,uid,workspace_id,kind,created) VALUES(?,?,?,?,?)',args:[opId,uid,wid,action,now]});
   steps.push({sql:'INSERT INTO mn_workspaces(id,uid,kind,name,created) VALUES(?,?,?,?,?)',args:[id,uid,kind,display,now]});
   steps.push({sql:'UPDATE mn_users SET active=? WHERE uid=?',args:[id,uid]});
   result={workspace_id:id};
  }
  try{await db.batch(steps,'write');}
  catch(e){
   const retry=await db.execute({sql:'SELECT uid FROM mn_api_ops WHERE id=?',args:[opId]});
   if(retry.rows.length&&retry.rows[0].uid===uid)return {already:true};
   throw e;
  }
  return result;
 }

 async function calendar(uid,wid,month){
  await owned(uid,wid);if(!validMonth(month))throw Error('Oy noto‘g‘ri');
  const q=await db.execute({sql:'SELECT id,name,day,amount,category FROM mn_calendar_rules WHERE uid=? AND workspace_id=? AND created_month<=? AND (removed_month IS NULL OR removed_month>?) ORDER BY day,id',args:[uid,wid,month,month]});
  const rules=[];
  for(const r of q.rows){
   const u=updateId('cal:'+uid+':'+wid+':'+r.id+':'+month,0);
   const p=await db.execute({sql:'SELECT amount FROM mn_transactions WHERE uid=? AND workspace_id=? AND update_id=? AND kind=? AND substr(day,1,7)=?',args:[uid,wid,u,'expense',month]});
   rules.push({id:r.id,name:r.name,day:Math.min(Number(r.day),new Date(Date.UTC(Number(month.slice(0,4)),Number(month.slice(5)),0)).getUTCDate()),amount:Number(r.amount),category:r.category,paid:p.rows.length>0});
  }return {rules};
 }
 async function calendarWrite(uid,body){
  const wid=body.workspace,w=await owned(uid,wid),nowMonth=F.today().slice(0,7);
  if(body.action==='add'){
   const name=String(body.name||'').trim().slice(0,100),day=Number(body.day),amount=F.amount(body.amount),category=String(body.category||'');
   const prefs=await preferences(w);
   if(!name||!Number.isInteger(day)||day<1||day>31||!prefs.categories.expense.includes(category))throw Error('To‘lov ma’lumotlari noto‘g‘ri');
   const r=await db.execute({sql:'INSERT INTO mn_calendar_rules(id,uid,workspace_id,name,day,amount,category,created_month) SELECT ?,?,?,?,?,?,?,? WHERE (SELECT COUNT(*) FROM mn_calendar_rules WHERE uid=? AND workspace_id=? AND removed_month IS NULL)<50',args:[randomUUID(),uid,wid,name,day,amount,category,nowMonth,uid,wid]});
   if(!r.rowsAffected)throw Error('50 tadan ortiq reja qo‘shilmaydi');
   return {};
  }
  const q=await db.execute({sql:'SELECT * FROM mn_calendar_rules WHERE id=? AND uid=? AND workspace_id=? AND removed_month IS NULL',args:[String(body.id||''),uid,wid]});
  if(!q.rows.length)throw Error('To‘lov topilmadi');const r=q.rows[0];
  if(body.action==='remove'){
   await db.execute({sql:'UPDATE mn_calendar_rules SET removed_month=? WHERE id=? AND uid=? AND workspace_id=?',args:[nowMonth,r.id,uid,wid]});return {};
  }
  if(body.action!=='pay'||body.month!==nowMonth)throw Error('To‘lov faqat joriy oyda tasdiqlanadi');
  await assertMonthWritable(uid,wid,nowMonth);
  const prefs=await preferences(w),category=prefs.categories.expense.includes(r.category)?r.category:F.categoryFor({kind:w.kind,categories:prefs.categories,keywords:prefs.keywords},'expense',r.name);
  const u=updateId('cal:'+uid+':'+wid+':'+r.id+':'+nowMonth,0);
  const result=await db.execute({sql:'INSERT INTO mn_transactions(id,uid,workspace_id,update_id,kind,category,amount,note,day,created) SELECT ?,?,?,?,?,?,?,?,?,? WHERE NOT EXISTS(SELECT 1 FROM mn_transactions WHERE update_id=?) AND NOT EXISTS(SELECT 1 FROM mn_closed_months WHERE workspace_id=? AND month=?) ON CONFLICT(update_id) DO NOTHING',args:[randomUUID(),uid,wid,u,'expense',category,Number(r.amount),r.name,F.today(),new Date().toISOString(),u,wid,nowMonth]});
  if(!result.rowsAffected){const exists=await db.execute({sql:'SELECT 1 FROM mn_transactions WHERE update_id=? AND uid=? AND workspace_id=?',args:[u,uid,wid]});if(!exists.rows.length)throw Error('To‘lov yozilmadi; oyni tekshiring');}
  return {already:!result.rowsAffected};
 }

 async function handle(req,res){
  const origin=req.headers.origin;
  if(origin&&origin!==ORIGIN){json(res,403,{ok:false,error:'Ruxsat etilmagan sayt'});return true;}
  const headers=sendCors;
  if(req.method==='OPTIONS'){res.writeHead(204,headers);res.end();return true;}
  try{
   let uid,authDate;
   try{({uid,authDate}=validateInitData(req.headers['x-telegram-init-data'],botToken));}
   catch(e){throw forbidden('Telegram Mini App sessiyasi noto‘g‘ri yoki eskirgan',401);}
   await ensure(uid);
   await early.register(db,uid);
   // The Telegram name comes only from signature-validated initData, never from arbitrary body input.
   const rawUser=new URLSearchParams(req.headers['x-telegram-init-data']).get('user');
   if(rawUser){try{const signedUser=JSON.parse(rawUser);if(String(signedUser?.id)===uid)await admin.capture(db,signedUser);}catch(e){console.error('Telegram name cache failed:',String(e.message).slice(0,80));}}
   // Free public edition: reject old clients before any AI request, promo mutation or purchase.
   if(/^\/api\/v1\/(voice-status|voice-preview|trial-redeem|trial-issue|promo-grant|coach-free|coach-ai)(?:\?|$)/.test(req.url||'')){
    json(res,403,{ok:false,error:'ME Notes bepul. Bu eski xizmat faol emas.'},headers);return true;
   }
   if(req.method==='GET'&&req.url==='/api/v1/account-status'){
    const membership=await early.status(db,uid);
    const copies=await backup.list(db,uid);
    json(res,200,{ok:true,early_access:membership,is_admin:admin.isAdmin(uid),plan:{name:'Bepul',ai_enabled:false,stars_enabled:false},backups:copies.slice(0,31),
      backup_enabled:!!backup.keyFromEnv(),backup_location:'same_database',retention_days:backup.DAYS},headers);return true;
   }
   if(req.method==='GET'&&req.url?.startsWith('/api/v1/backup-export?')){
    const url=new URL(req.url,'https://localhost');
    const day=url.searchParams.get('day');
    const file=await backup.exportBackup(db,uid,day);
    json(res,200,{ok:true,backup:file},headers);return true;
   }
   if(req.method==='POST'&&req.url==='/api/v1/backup-restore'){
    if(Math.floor(Date.now()/1000)-authDate>600)
     throw forbidden('Tiklash uchun Telegram Mini App’ni qayta oching',401);
    const input=await readJson(req);
    const result=await restoreMissing(db,uid,input.day,input);
    json(res,200,{ok:true,...result},headers);return true;
   }
   if(req.method==='POST'&&req.url==='/api/v1/delete-account'){
    // Financial records are sensitive. Require a freshly opened Telegram Mini App
    // in addition to a typed confirmation and a second UI confirm.
    if(Math.floor(Date.now()/1000)-authDate>600)
      throw forbidden('O‘chirish uchun Telegram Mini App’ni qayta oching',401);
    const data=await readJson(req);
    const result=await erase(db,uid,data);
    json(res,200,{ok:true,...result},headers);return true;
   }
   if(req.method==='GET'&&req.url?.startsWith('/api/v1/reminders?')){const u=new URL(req.url,'https://localhost'),wid=u.searchParams.get('workspace');await owned(uid,wid);json(res,200,{ok:true,...await Reminders.read(db,uid,wid)},headers);return true;}
   if(req.method==='POST'&&req.url==='/api/v1/reminders'){const body=await readJson(req),wid=body.workspace;await owned(uid,wid);json(res,200,{ok:true,...await Reminders.write(db,uid,wid,body)},headers);return true;}
   if(req.method==='GET'&&req.url?.startsWith('/api/v1/calendar?')){const u=new URL(req.url,'https://localhost');json(res,200,{ok:true,...await calendar(uid,u.searchParams.get('workspace'),u.searchParams.get('month'))},headers);return true;}
   if(req.method==='POST'&&req.url==='/api/v1/calendar'){json(res,200,{ok:true,...await calendarWrite(uid,await readJson(req))},headers);return true;}
   if(req.method==='GET'&&req.url==='/api/v1/workspaces'){
    json(res,200,{ok:true,...await workspaces(uid)},headers);return true;
   }
   if(req.method==='GET'&&req.url?.startsWith('/api/v1/ship?')){
    const u=new URL(req.url,'https://localhost'),w=await owned(uid,u.searchParams.get('workspace')),month=u.searchParams.get('month');
    if(!validMonth(month))throw Error('Oy noto‘g‘ri');
    const assessment=await Ship.load(db,{ledger,calendar},uid,w.id,month);
    json(res,200,{ok:true,workspace:w.id,month,assessment,enabled:await Ship.status(db,uid,w.id),sample_available:typeof sendShip==='function'},headers);return true;
   }
   if(req.method==='POST'&&req.url==='/api/v1/ship'){
    const body=await readJson(req),w=await owned(uid,body.workspace),month=F.today().slice(0,7);
    if(body.month!==month)throw Error('Kema sozlamalari faqat joriy oyda o‘zgartiriladi');
    if(body.action==='sample'){
     if(typeof sendShip!=='function')throw Error('GIF yuborish mavjud emas');
     json(res,200,{ok:true,...await Ship.sample(db,uid,body.stage,sendShip)},headers);return true;
    }
    if(body.action!=='enable'&&body.action!=='disable')throw Error('Kema amali noto‘g‘ri');
    const enabled=body.action==='enable';
    if(enabled&&typeof sendShip!=='function')throw Error('GIF yuborish mavjud emas');
    const assessment=enabled?await Ship.load(db,{ledger,calendar},uid,w.id,month):null;
    json(res,200,{ok:true,enabled:await Ship.setEnabled(db,uid,w.id,enabled,assessment,month)},headers);return true;
   }
   if(req.method==='GET'&&req.url?.startsWith('/api/v1/coach?')){
    const u=new URL(req.url,'https://localhost');
    const w=await owned(uid,u.searchParams.get('workspace'));
    const prefs=await preferences(w);
    const day=F.today(),month=u.searchParams.get('month')||day.slice(0,7);
    const report=await Coach.load(db,uid,w.id,prefs.categories.expense,day,month);
    json(res,200,{ok:true,report,free_ai_available:false,ai_available:false},headers);return true;
   }
   if(req.method==='POST'&&req.url==='/api/v1/coach-free'){
    if(!(admin.isAdmin(uid)||(await early.status(db,uid))?.free_forever||(await Pro.status(db,uid)).pro||(await Pro.trialStatus(db,uid)).active)||!Coach.freeAvailable())throw forbidden('Gemini Free faqat taklif qilingan sinovchilarga ochiq.');
    const body=await readJson(req);
    const w=await owned(uid,body.workspace),day=F.today();
    if(body?.consent!==true||body?.adult!==true||body.month!==day.slice(0,7))throw Error('Joriy oy va sinov roziligi kerak.');
    const prefs=await preferences(w),report=await Coach.load(db,uid,w.id,prefs.categories.expense,day);
    const advice=await Coach.freeAdvice(db,uid,report);
    json(res,200,{ok:true,advice},headers);return true;
   }
   if(req.method==='POST'&&req.url==='/api/v1/coach-ai'){
    const body=await readJson(req);
    if(body?.consent!==true||body?.adult!==true||body?.provider!==Pro.provider())throw Error('Tanlangan AI xizmati uchun alohida rozilik zarur.');
    const w=await owned(uid,body.workspace);
    const paid=await Pro.status(db,uid).catch(()=>({pro:false})),legacy=await early.status(db,uid),trial=await Pro.trialStatus(db,uid);
    if(!paid.pro&&!legacy?.free_forever&&!admin.isAdmin(uid)&&trial.plan!=='pro')throw Error('AI murabbiy Pro tarifida mavjud.');
    const day=F.today();
    if(body.month&&body.month!==day.slice(0,7))throw Error('AI tahlili faqat joriy oy uchun mavjud.');
    const prefs=await preferences(w),report=await Coach.load(db,uid,w.id,prefs.categories.expense,day);
    const advice=await Coach.aiAdvice(db,uid,report);
    json(res,200,{ok:true,advice},headers);return true;
   }
   if(req.method==='GET'&&req.url?.startsWith('/api/v1/ledger?')){
    const u=new URL(req.url,'https://localhost');
    const data=await ledger(uid,u.searchParams.get('workspace'),u.searchParams.get('month'));
    // Old cached shells cannot interpret contractual waiver fields. Refuse a
    // misleading debt view instead of silently converting waiver into cash.
    if(u.searchParams.get('ledger_version')!=='2'&&data.debts.some(d=>d.waived_before>0||d.waived_month>0))throw forbidden('Yangi hisob formati. Mini App’ni to‘liq yopib, Telegramdan qayta oching.',409);
    json(res,200,{ok:true,...data},headers);return true;
   }
   if(req.method==='GET'&&req.url?.startsWith('/api/v1/months?')){
    const u=new URL(req.url,'https://localhost');
    json(res,200,{ok:true,months:await monthHistory(uid,u.searchParams.get('workspace'))},headers);return true;
   }
   if(req.method==='GET'&&req.url?.startsWith('/api/v1/month-export?')){
    const u=new URL(req.url,'https://localhost');
    json(res,200,{ok:true,...await exportMonth(uid,u.searchParams.get('workspace'),u.searchParams.get('month'))},headers);return true;
   }
   if(req.method==='POST'&&req.url==='/api/v1/op'){
    const data=await readJson(req);
    const result=await execute(uid,data);
    json(res,200,{ok:true,...result},headers);
    if(sendShip&&['savings_confirm','savings_goal','strategy_save','opening_confirm','debt_payment','debt_settle','debt_quick','add','add_many','edit','delete'].includes(data.action))Ship.observe(db,{ledger,calendar},uid,data.workspace_id,sendShip).catch(()=>console.error('Ship observation failed'));
    return true;
   }
   json(res,404,{ok:false,error:'API topilmadi'},headers);return true;
  }catch(e){respondError(res,e,headers);return true;}
 }
 return {init,handle,ledger,execute,preferences,allocationRules,strategyPlan,walletHistory,monthHistory,exportMonth,closed,resetBackup,workspaces,calendar};
}
module.exports={makeFinanceApi,prepareEntries,updateId,ORIGIN};
