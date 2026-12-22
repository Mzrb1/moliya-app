'use strict';
const F=require('../me-notes-sahifalab/finance-core.js');
const {randomUUID}=require('node:crypto');
const Daily=require('./daily-balance.cjs');
async function init(db){
 await db.batch([
 'CREATE TABLE IF NOT EXISTS mn_debts(id TEXT PRIMARY KEY,uid TEXT NOT NULL,workspace_id TEXT NOT NULL,name TEXT NOT NULL,principal INTEGER NOT NULL CHECK(principal>0),months INTEGER NOT NULL CHECK(months BETWEEN 1 AND 24),start_month TEXT NOT NULL)',
 'CREATE TABLE IF NOT EXISTS mn_debt_payments(id TEXT PRIMARY KEY,uid TEXT NOT NULL,workspace_id TEXT NOT NULL,debt_id TEXT NOT NULL,amount INTEGER NOT NULL CHECK(amount>0),month TEXT NOT NULL)',
 'CREATE INDEX IF NOT EXISTS mn_debts_owner ON mn_debts(uid,workspace_id)',
 'CREATE INDEX IF NOT EXISTS mn_debt_pay_owner ON mn_debt_payments(uid,workspace_id,debt_id,month)',
 "CREATE TRIGGER IF NOT EXISTS mn_debt_payment_guard BEFORE INSERT ON mn_debt_payments BEGIN SELECT CASE WHEN NOT EXISTS(SELECT 1 FROM mn_debt_payments WHERE id=NEW.id) AND NOT EXISTS(SELECT 1 FROM mn_debts d WHERE d.id=NEW.debt_id AND d.uid=NEW.uid AND d.workspace_id=NEW.workspace_id AND d.start_month<=NEW.month AND d.principal>=NEW.amount+COALESCE((SELECT SUM(p.amount) FROM mn_debt_payments p WHERE p.debt_id=d.id AND p.uid=d.uid AND p.workspace_id=d.workspace_id),0)) THEN RAISE(ABORT,'Qarz topilmadi yoki summa qoldiqdan katta') END; END"
 ],'write');
 // SQLite cannot alter a CHECK constraint in place. Preserve all debt IDs and
 // payments; replace only the parent table in one atomic write transaction.
 const schema=await db.execute("SELECT sql FROM sqlite_master WHERE type='table' AND name='mn_debts'");
 if(/months\s+BETWEEN\s+3\s+AND\s+24/i.test(String(schema.rows[0]?.sql||''))){
  await db.batch([
   'DROP TRIGGER IF EXISTS mn_debt_payment_guard',
   'CREATE TABLE mn_debts_term_v2(id TEXT PRIMARY KEY,uid TEXT NOT NULL,workspace_id TEXT NOT NULL,name TEXT NOT NULL,principal INTEGER NOT NULL CHECK(principal>0),months INTEGER NOT NULL CHECK(months BETWEEN 1 AND 24),start_month TEXT NOT NULL)',
   'INSERT INTO mn_debts_term_v2(id,uid,workspace_id,name,principal,months,start_month) SELECT id,uid,workspace_id,name,principal,months,start_month FROM mn_debts',
   'DROP TABLE mn_debts',
   'ALTER TABLE mn_debts_term_v2 RENAME TO mn_debts',
   'CREATE INDEX IF NOT EXISTS mn_debts_owner ON mn_debts(uid,workspace_id)',
   "CREATE TRIGGER IF NOT EXISTS mn_debt_payment_guard BEFORE INSERT ON mn_debt_payments BEGIN SELECT CASE WHEN NOT EXISTS(SELECT 1 FROM mn_debt_payments WHERE id=NEW.id) AND NOT EXISTS(SELECT 1 FROM mn_debts d WHERE d.id=NEW.debt_id AND d.uid=NEW.uid AND d.workspace_id=NEW.workspace_id AND d.start_month<=NEW.month AND d.principal>=NEW.amount+COALESCE((SELECT SUM(p.amount) FROM mn_debt_payments p WHERE p.debt_id=d.id AND p.uid=d.uid AND p.workspace_id=d.workspace_id),0)) THEN RAISE(ABORT,'Qarz topilmadi yoki summa qoldiqdan katta') END; END"
  ],'write');
 }
 // Backward-compatible metadata; existing loans remain new cash loans.
 const columns=await db.execute("PRAGMA table_info(mn_debts)");
 const names=new Set(columns.rows.map(r=>String(r.name)));
 for(const [key,definition] of [['debt_kind',"TEXT NOT NULL DEFAULT 'new'"],['monthly_due','INTEGER'],['due_day','INTEGER'],['term_months','INTEGER']]){
  if(!names.has(key))await db.execute('ALTER TABLE mn_debts ADD COLUMN '+key+' '+definition);
 }
 // A bank settlement writes cash actually paid separately from the waived
 // contractual installments. Old payments keep their original cash-only meaning.
 const paymentColumns=await db.execute("PRAGMA table_info(mn_debt_payments)");
 const paymentNames=new Set(paymentColumns.rows.map(r=>String(r.name)));
 if(!paymentNames.has('waived'))await db.execute('ALTER TABLE mn_debt_payments ADD COLUMN waived INTEGER NOT NULL DEFAULT 0 CHECK(waived>=0)');
 if(!paymentNames.has('settled'))await db.execute('ALTER TABLE mn_debt_payments ADD COLUMN settled INTEGER NOT NULL DEFAULT 0 CHECK(settled IN (0,1))');
 // Correction safeguards also run inside the atomic write batch, including concurrent requests.
 await db.batch([
  'DROP TRIGGER IF EXISTS mn_debt_payment_guard',
  'DROP TRIGGER IF EXISTS mn_debt_edit_guard',
  'DROP TRIGGER IF EXISTS mn_debt_payment_edit_guard',
  "CREATE TRIGGER mn_debt_payment_guard BEFORE INSERT ON mn_debt_payments WHEN NOT EXISTS(SELECT 1 FROM mn_debt_payments WHERE id=NEW.id) BEGIN SELECT CASE WHEN NOT EXISTS(SELECT 1 FROM mn_debts d WHERE d.id=NEW.debt_id AND d.uid=NEW.uid AND d.workspace_id=NEW.workspace_id AND d.start_month<=NEW.month AND d.principal>=NEW.amount+NEW.waived+COALESCE((SELECT SUM(p.amount+p.waived) FROM mn_debt_payments p WHERE p.debt_id=d.id AND p.uid=d.uid AND p.workspace_id=d.workspace_id),0) AND ((NEW.settled=0 AND NEW.waived=0) OR (NEW.settled=1 AND d.debt_kind='bank' AND d.principal=NEW.amount+NEW.waived+COALESCE((SELECT SUM(p.amount+p.waived) FROM mn_debt_payments p WHERE p.debt_id=d.id AND p.uid=d.uid AND p.workspace_id=d.workspace_id),0)))) THEN RAISE(ABORT,'Qarz yoki yopish summasi noto‘g‘ri') END; END",
  "CREATE TRIGGER mn_debt_edit_guard BEFORE UPDATE OF principal ON mn_debts WHEN NEW.principal<COALESCE((SELECT SUM(p.amount+p.waived) FROM mn_debt_payments p WHERE p.debt_id=OLD.id AND p.uid=OLD.uid AND p.workspace_id=OLD.workspace_id),0) BEGIN SELECT RAISE(ABORT,'Qarz summasi to‘langan puldan kichik bo‘lmasin'); END",
  "CREATE TRIGGER IF NOT EXISTS mn_debt_delete_guard BEFORE DELETE ON mn_debts WHEN EXISTS(SELECT 1 FROM mn_debt_payments p WHERE p.debt_id=OLD.id AND p.uid=OLD.uid AND p.workspace_id=OLD.workspace_id) BEGIN SELECT RAISE(ABORT,'Avval qarz to‘lovlarini bekor qiling'); END",
  "CREATE TRIGGER mn_debt_payment_edit_guard BEFORE UPDATE OF amount,waived,settled ON mn_debt_payments WHEN OLD.settled=1 OR NEW.settled<>OLD.settled OR NEW.waived<>OLD.waived OR EXISTS(SELECT 1 FROM mn_debt_payments p WHERE p.debt_id=OLD.debt_id AND p.uid=OLD.uid AND p.workspace_id=OLD.workspace_id AND p.settled=1) OR NOT EXISTS(SELECT 1 FROM mn_debts d WHERE d.id=OLD.debt_id AND d.uid=OLD.uid AND d.workspace_id=OLD.workspace_id AND d.principal>=NEW.amount+COALESCE((SELECT SUM(p.amount+p.waived) FROM mn_debt_payments p WHERE p.debt_id=d.id AND p.uid=d.uid AND p.workspace_id=d.workspace_id AND p.id<>OLD.id),0)) BEGIN SELECT RAISE(ABORT,'To‘lovni tahrirlash mumkin emas'); END"
 ],'write');
}
async function list(db,uid,wid,month){
 const r=await db.execute({sql:"SELECT d.*, COALESCE(SUM(CASE WHEN p.month<? THEN p.amount ELSE 0 END),0) AS paid_before,COALESCE(SUM(CASE WHEN p.month=? THEN p.amount ELSE 0 END),0) AS paid_month,COALESCE(SUM(CASE WHEN p.month<? THEN p.waived ELSE 0 END),0) AS waived_before,COALESCE(SUM(CASE WHEN p.month=? THEN p.waived ELSE 0 END),0) AS waived_month FROM mn_debts d LEFT JOIN mn_debt_payments p ON p.debt_id=d.id AND p.uid=d.uid AND p.workspace_id=d.workspace_id WHERE d.uid=? AND d.workspace_id=? AND d.start_month<=? GROUP BY d.id ORDER BY d.start_month,d.id",args:[month,month,month,month,uid,wid,month]});
 const p=await db.execute({sql:'SELECT id,debt_id,amount,waived,settled FROM mn_debt_payments WHERE uid=? AND workspace_id=? AND month=? ORDER BY rowid',args:[uid,wid,month]});
 const byDebt=new Map();for(const x of p.rows){const id=String(x.debt_id);if(!byDebt.has(id))byDebt.set(id,[]);byDebt.get(id).push({id:String(x.id),amount:Number(x.amount),...(Number(x.settled)?{settled:true,waived:Number(x.waived)}:{})});}
 return r.rows.map(x=>({payments:byDebt.get(String(x.id))||[],id:String(x.id),name:String(x.name),principal:Number(x.principal),months:Number(x.term_months||x.months),debt_kind:String(x.debt_kind||'new'),monthly_due:x.monthly_due==null?null:Number(x.monthly_due),due_day:x.due_day==null?null:Number(x.due_day),start_month:String(x.start_month),paid_before:Number(x.paid_before),paid_month:Number(x.paid_month),waived_before:Number(x.waived_before),waived_month:Number(x.waived_month)}));
}
async function upcoming(db,uid,wid,month){
 const q=await db.execute({sql:"SELECT id,name,principal,monthly_due,months,term_months,start_month,due_day FROM mn_debts WHERE uid=? AND workspace_id=? AND debt_kind='bank' AND start_month>? ORDER BY start_month,id",args:[uid,wid,month]});
 return q.rows.map(x=>({id:String(x.id),name:String(x.name),principal:Number(x.principal),monthly_due:Number(x.monthly_due),months:Number(x.term_months||x.months),start_month:String(x.start_month),due_day:x.due_day==null?null:Number(x.due_day),debt_kind:'bank'}));
}
function create(uid,wid,body,month,available,{allowUnknownBankDay=false}={}){
 const name=String(body.name||'').trim(),principal=Number(body.amount);
 if(!name||name.length>80||!Number.isSafeInteger(principal)||principal<1||principal>1e12)throw Error('Qarz nomi yoki summasi noto‘g‘ri');
 const kind=body.debt_kind||'new';
 if(!['new','existing','bank'].includes(kind))throw Error('Qarz turi noto‘g‘ri');
 const rec=F.debtMonths(principal,available),months=body.months==null?rec.months:Number(body.months);
 if(!Number.isInteger(months)||months<1||months>(kind==='bank'?120:24))throw Error('Muddat noto‘g‘ri');
 const monthly=kind==='bank'?Number(body.monthly_due):null;
 const day=body.due_day==null?null:Number(body.due_day);
 if(kind==='bank'&&(!Number.isSafeInteger(monthly)||monthly<1||monthly>principal||monthly*months<principal))throw Error('Bank jadvalidagi oylik to‘lov va qolgan muddatni tekshiring');
 if(day!==null&&(!Number.isInteger(day)||day<1||day>31))throw Error('To‘lov kuni 1–31 bo‘lishi kerak');
 if(kind==='bank'&&day===null&&!allowUnknownBankDay)throw Error('Bank to‘lov kunini kiriting');
 const id=randomUUID();
 return {id,months,capacity:rec.capacity,statement:{sql:'INSERT INTO mn_debts(id,uid,workspace_id,name,principal,months,start_month,debt_kind,monthly_due,due_day,term_months) VALUES(?,?,?,?,?,?,?,?,?,?,?)',args:[id,uid,wid,name,principal,Math.min(24,months),month,kind,monthly,day,months]}};
}
function payment(uid,wid,body,month){
 const id=String(body.debt_id||''),amount=Number(body.amount);
 if(!/^[0-9a-f-]{36}$/i.test(id)||!Number.isSafeInteger(amount)||amount<1||amount>1e12)throw Error('Qarz yoki to‘lov summasi noto‘g‘ri');
 return {sql:'INSERT INTO mn_debt_payments(id,uid,workspace_id,debt_id,amount,month) VALUES(?,?,?,?,?,?)',args:[randomUUID(),uid,wid,id,amount,month]};
}
function parse(raw){
 const s=String(raw).trim();
 if(!/qarz\s+oldim/i.test(s))return null;
 const m=s.match(/^(.*?)\s*(\d[\d .,]*\s*(?:ming|mln|million|k)?)\s*(?:so[‘’ʻ']?m\s*)?qarz\s+oldim\s*$/i);
 if(!m)return {invalid:true};
 const a=F.parseFast(m[2].trim()+' qarz');
 if(!a)return {invalid:true};
 return {name:m[1].trim()||'Shaxsiy qarz',amount:a.amount};
}
async function correction(db,uid,wid,body,month){
 const id=String(body.target_id||''),type=body.target_type,mode=body.mode;
 if(!/^[0-9a-f-]{36}$/i.test(id)||!['loan','payment'].includes(type)||!['edit','delete'].includes(mode))throw Error('Qarz amali noto‘g‘ri');
 const table=type==='loan'?'mn_debts':'mn_debt_payments',date=type==='loan'?'start_month':'month';
 const q=await db.execute({sql:'SELECT * FROM '+table+' WHERE id=? AND uid=? AND workspace_id=? AND '+date+'=?',args:[id,uid,wid,month]});
 const old=q.rows[0];if(!old)throw Error('Qarz amali topilmadi yoki boshqa oyga tegishli');
 if(type==='loan'&&old.debt_kind==='bank')throw Error('Bank kreditining jadvalini bu yerda o‘zgartirib bo‘lmaydi');
 if(type==='payment'){
  const closed=await db.execute({sql:'SELECT 1 FROM mn_debt_payments WHERE debt_id=? AND uid=? AND workspace_id=? AND settled=1',args:[String(old.debt_id),uid,wid]});
  if(closed.rows.length&&!(mode==='delete'&&Number(old.settled)===1))throw Error('Avval kreditning muddatidan oldin yopish amalini bekor qiling');
 }
 if(mode==='delete'){
  if(type==='loan'){
   const p=await db.execute({sql:'SELECT id FROM mn_debt_payments WHERE debt_id=? AND uid=? AND workspace_id=? LIMIT 1',args:[id,uid,wid]});
   if(p.rows.length)throw Error('Avval qarz to‘lovlarini bekor qiling');
  }
  const guard=type==='payment'?" AND (settled=1 OR NOT EXISTS(SELECT 1 FROM mn_debt_payments p WHERE p.debt_id=mn_debt_payments.debt_id AND p.uid=mn_debt_payments.uid AND p.workspace_id=mn_debt_payments.workspace_id AND p.settled=1))":'';
  return {sql:'DELETE FROM '+table+' WHERE id=? AND uid=? AND workspace_id=? AND '+date+'=?'+guard,args:[id,uid,wid,month]};
 }
 const n=Number(body.amount);if(!Number.isSafeInteger(n)||n<1||n>1e12)throw Error('Summa noto‘g‘ri');
 if(type==='loan'){
  const name=String(body.name||'').trim();if(!name||name.length>80)throw Error('Qarz nomi noto‘g‘ri');
  const p=await db.execute({sql:'SELECT COALESCE(SUM(amount),0) AS total FROM mn_debt_payments WHERE debt_id=? AND uid=? AND workspace_id=?',args:[id,uid,wid]});
  if(n<Number(p.rows[0].total))throw Error('Qarz summasi to‘langan puldan kichik bo‘lmasin');
  return {sql:'UPDATE mn_debts SET name=?,principal=? WHERE id=? AND uid=? AND workspace_id=? AND start_month=?',args:[name,n,id,uid,wid,month]};
 }
 const p=await db.execute({sql:'SELECT d.principal,COALESCE(SUM(p.amount+p.waived),0) AS other FROM mn_debts d LEFT JOIN mn_debt_payments p ON p.debt_id=d.id AND p.uid=d.uid AND p.workspace_id=d.workspace_id AND p.id<>? WHERE d.id=? AND d.uid=? AND d.workspace_id=? GROUP BY d.id',args:[id,String(old.debt_id),uid,wid]});
 if(!p.rows.length||n+Number(p.rows[0].other)>Number(p.rows[0].principal))throw Error('To‘lov qarz qoldig‘idan katta');
 return {sql:'UPDATE mn_debt_payments SET amount=? WHERE id=? AND uid=? AND workspace_id=? AND month=?',args:[n,id,uid,wid,month]};
}
async function settlementQuote(db,{uid,wid,id,cash,month}){
 if(!/^[0-9a-f-]{36}$/i.test(String(id))||!Number.isSafeInteger(cash)||cash<1||cash>1e12)throw Error('Kredit ID yoki yopish summasi noto‘g‘ri');
 const loan=F.debtMonth(await list(db,uid,wid,month),month).active.find(d=>d.id===id&&d.debt_kind==='bank'&&d.remaining>0);
 if(!loan||cash>loan.remaining)throw Error('Faol bank krediti topilmadi yoki summa jadval qoldig‘idan katta');
 return {id,name:loan.name,remaining:loan.remaining,cash,saving:loan.remaining-cash};
}
async function settleBank(db,{uid,wid,id,cash,expectedRemaining,updateId,month=F.today().slice(0,7)}){
 if(month!==F.today().slice(0,7)||!Number.isSafeInteger(updateId)||updateId<0||!Number.isSafeInteger(expectedRemaining))throw Error('Joriy oy va jadval qoldig‘ini tekshiring');
 return Daily.write(db,async tx=>{
  await Daily.writable(tx,uid,wid,month);
  const prior=await tx.execute({sql:'SELECT 1 FROM mn_processed_lists WHERE update_id=?',args:[updateId]});
  if(prior.rows.length)return {already:true};
  const q=await settlementQuote(tx,{uid,wid,id,cash,month});
  if(expectedRemaining!==q.remaining)throw Error('Jadval qoldig‘i o‘zgargan. Bank bilan qayta tekshiring');
  await tx.execute({sql:'INSERT INTO mn_processed_lists(update_id,uid,workspace_id,created) VALUES(?,?,?,?)',args:[updateId,uid,wid,new Date().toISOString()]});
  await tx.execute({sql:'INSERT INTO mn_debt_payments(id,uid,workspace_id,debt_id,amount,month,waived,settled) VALUES(?,?,?,?,?,?,?,1)',args:[randomUUID(),uid,wid,id,cash,month,q.saving]});
  return q;
 });
}
module.exports={init,list,upcoming,create,payment,parse,correction,settlementQuote,settleBank};

