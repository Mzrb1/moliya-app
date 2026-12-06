'use strict';
const F=require('../me-notes-sahifalab/finance-core.js');
const {randomUUID}=require('node:crypto');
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
}
async function list(db,uid,wid,month){
 const r=await db.execute({sql:"SELECT d.*, COALESCE(SUM(CASE WHEN p.month<? THEN p.amount ELSE 0 END),0) AS paid_before,COALESCE(SUM(CASE WHEN p.month=? THEN p.amount ELSE 0 END),0) AS paid_month FROM mn_debts d LEFT JOIN mn_debt_payments p ON p.debt_id=d.id AND p.uid=d.uid AND p.workspace_id=d.workspace_id WHERE d.uid=? AND d.workspace_id=? AND d.start_month<=? GROUP BY d.id ORDER BY d.start_month,d.id",args:[month,month,uid,wid,month]});
 return r.rows.map(x=>({id:String(x.id),name:String(x.name),principal:Number(x.principal),months:Number(x.term_months||x.months),debt_kind:String(x.debt_kind||'new'),monthly_due:x.monthly_due==null?null:Number(x.monthly_due),due_day:x.due_day==null?null:Number(x.due_day),start_month:String(x.start_month),paid_before:Number(x.paid_before),paid_month:Number(x.paid_month)}));
}
function create(uid,wid,body,month,available){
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
 if(kind==='bank'&&day===null)throw Error('Bank to‘lov kunini kiriting');
 const id=randomUUID();
 return {id,months,capacity:rec.capacity,statement:{sql:'INSERT INTO mn_debts(id,uid,workspace_id,name,principal,months,start_month,debt_kind,monthly_due,due_day,term_months) VALUES(?,?,?,?,?,?,?,?,?,?,?)',args:[id,uid,wid,name,principal,Math.min(24,months),month,kind,monthly,day,months]}};
}
function payment(uid,wid,body,month){
 const id=String(body.debt_id||''),amount=Number(body.amount);
 const demoId=process.env.TURSO_DATABASE_URL==='file:/tmp/me-notes-isolated-qa.db'&&/^demo_year_[0-9a-f]{32}$/.test(wid)&&id===wid+'_loan';
 if((!demoId&&!/^[0-9a-f-]{36}$/i.test(id))||!Number.isSafeInteger(amount)||amount<1||amount>1e12)throw Error('Qarz yoki to‘lov summasi noto‘g‘ri');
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
module.exports={init,list,create,payment,parse};
