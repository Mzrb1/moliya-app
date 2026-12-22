'use strict';
const {randomUUID}=require('node:crypto');
const F=require('../me-notes-sahifalab/finance-core.js');
const Savings=require('./savings-tracker.cjs');
const NOTE='Kunlik qoldiq farqi';
const MAX=1e12;
function amount(raw){const s=String(raw).trim();return /^\d{1,13}$/.test(s)&&Number(s)<=MAX?Number(s):null;}
function firstDay(day){const d=new Date(day+'T12:00:00Z');d.setUTCDate(d.getUTCDate()-6);return d.toISOString().slice(0,10);}
async function init(db){
 await db.execute('CREATE TABLE IF NOT EXISTS mn_daily_checks(uid TEXT NOT NULL,workspace_id TEXT NOT NULL,day TEXT NOT NULL,actual INTEGER NOT NULL CHECK(actual>=0),expected INTEGER NOT NULL,update_id INTEGER NOT NULL,adjustment_id TEXT,PRIMARY KEY(uid,workspace_id,day))');
}
async function write(db,fn){
 const tx=await db.transaction('write');
 try{const result=await fn(tx);await tx.commit();return result;}
 catch(e){await tx.rollback().catch(()=>{});throw e;}
 finally{tx.close();}
}
async function writable(tx,uid,wid,month){
 const q=await tx.execute({sql:'SELECT 1 FROM mn_workspaces w WHERE w.id=? AND w.uid=? AND NOT EXISTS(SELECT 1 FROM mn_workspace_archive a WHERE a.workspace_id=w.id) AND NOT EXISTS(SELECT 1 FROM mn_closed_months c WHERE c.workspace_id=w.id AND c.month=?)',args:[wid,uid,month]});
 if(!q.rows.length)throw Error('Hisob topilmadi yoki oy yopilgan');
}
async function expected(db,uid,wid,day){
 const month=day.slice(0,7);
 const opening=await Savings.openingInfo(db,uid,wid,month,true);
 const q=await db.execute({sql:"SELECT COALESCE(SUM(CASE WHEN kind='income' THEN amount WHEN kind='expense' THEN -amount ELSE 0 END),0) AS n FROM mn_transactions WHERE uid=? AND workspace_id=? AND day>=? AND day<=?",args:[uid,wid,month+'-01',day]});
 // Debt cash is recorded by month in the legacy model. Only calculate a live
 // checkpoint for today; historical checkpoints retain their captured expected amount.
 const loans=await db.execute({sql:"SELECT COALESCE(SUM(principal),0) AS n FROM mn_debts WHERE uid=? AND workspace_id=? AND start_month=? AND debt_kind='new'",args:[uid,wid,month]});
 const payments=await db.execute({sql:'SELECT COALESCE(SUM(amount),0) AS n FROM mn_debt_payments WHERE uid=? AND workspace_id=? AND month=?',args:[uid,wid,month]});
 return Number(opening.net)+Number(q.rows[0].n)+Number(loans.rows[0].n)-Number(payments.rows[0].n);
}
async function get(db,uid,wid,day){
 const r=await db.execute({sql:"SELECT c.*,t.amount AS adjusted,t.category AS adjusted_category FROM mn_daily_checks c LEFT JOIN mn_transactions t ON t.id=c.adjustment_id AND t.uid=c.uid AND t.workspace_id=c.workspace_id AND t.kind='expense' AND t.day=c.day WHERE c.uid=? AND c.workspace_id=? AND c.day=?",args:[uid,wid,day]});
 return r.rows[0]||null;
}
async function snapshot(db,{uid,wid,actual,updateId,day=F.today()}){
 if(amount(actual)===null||!Number.isSafeInteger(updateId)||updateId<0||day!==F.today())throw Error('Qoldiq noto‘g‘ri');
 return write(db,async tx=>{
  await writable(tx,uid,wid,day.slice(0,7));
  const prior=await get(tx,uid,wid,day);
  const duplicate=await tx.execute({sql:'SELECT 1 FROM mn_processed_lists WHERE update_id=?',args:[updateId]});
  if(duplicate.rows.length)return prior?{...prior,already:true}:{already:true};
  if(prior&&Number(prior.update_id)>=updateId)return {...prior,already:true};
  const n=await expected(tx,uid,wid,day);
  await tx.execute({sql:'INSERT INTO mn_processed_lists(update_id,uid,workspace_id,created) VALUES(?,?,?,?)',args:[updateId,uid,wid,new Date().toISOString()]});
  await tx.execute({sql:'INSERT INTO mn_daily_checks(uid,workspace_id,day,actual,expected,update_id) VALUES(?,?,?,?,?,?) ON CONFLICT(uid,workspace_id,day) DO UPDATE SET actual=excluded.actual,expected=excluded.expected,update_id=excluded.update_id',args:[uid,wid,day,Number(actual),n,updateId]});
  return get(tx,uid,wid,day);
 });
}
async function confirm(db,{uid,wid,missing,updateId,category,day=F.today()}){
 if(amount(missing)===null||Number(missing)<1||!Number.isSafeInteger(updateId)||updateId<0||day!==F.today()||!category)throw Error('Farq noto‘g‘ri');
 return write(db,async tx=>{
  await writable(tx,uid,wid,day.slice(0,7));
  const duplicate=await tx.execute({sql:'SELECT 1 FROM mn_processed_lists WHERE update_id=?',args:[updateId]});
  if(duplicate.rows.length)return {already:true};
  const check=await get(tx,uid,wid,day);
  if(!check)throw Error('Avval /kun orqali qoldiqni kiriting');
  if(Number(check.update_id)>=updateId)throw Error('Eski tasdiq. Qoldiqni qayta tekshiring');
  if(check.adjusted!==null&&check.adjusted!==undefined)throw Error('Bugungi farq allaqachon yozilgan. /hafta orqali tahrirlang');
  const n=await expected(tx,uid,wid,day);
  if(n-Number(check.actual)!==Number(missing))throw Error('Hisob o‘zgargan. /kun orqali farqni qayta tekshiring');
  const id=randomUUID(),now=new Date().toISOString();
  await tx.execute({sql:'INSERT INTO mn_processed_lists(update_id,uid,workspace_id,created) VALUES(?,?,?,?)',args:[updateId,uid,wid,now]});
  await tx.execute({sql:"INSERT INTO mn_transactions(id,uid,workspace_id,update_id,kind,category,amount,note,day,created) VALUES(?,?,?,?,'expense',?,?,?,?,?)",args:[id,uid,wid,updateId,category,Number(missing),NOTE,day,now]});
  await tx.execute({sql:'UPDATE mn_daily_checks SET adjustment_id=?,update_id=? WHERE uid=? AND workspace_id=? AND day=?',args:[id,updateId,uid,wid,day]});
  return {id,amount:Number(missing)};
 });
}
async function weekly(db,uid,wid,day=F.today()){
 const r=await db.execute({sql:"SELECT c.*,t.amount AS adjusted,t.category AS adjusted_category FROM mn_daily_checks c LEFT JOIN mn_transactions t ON t.id=c.adjustment_id AND t.uid=c.uid AND t.workspace_id=c.workspace_id AND t.kind='expense' AND t.day=c.day WHERE c.uid=? AND c.workspace_id=? AND c.day BETWEEN ? AND ? ORDER BY c.day DESC",args:[uid,wid,firstDay(day),day]});
 return r.rows;
}
async function correct(db,{uid,wid,day,actualAmount,category,updateId,today=F.today()}){
 if(!F.validDay(day)||day<firstDay(today)||day>today||amount(actualAmount)===null||!Number.isSafeInteger(updateId)||updateId<0)throw Error('Oxirgi 7 kun ichidagi sana va summani kiriting');
 if(Number(actualAmount)>0&&!category)throw Error('Kategoriya kerak');
 return write(db,async tx=>{
  await writable(tx,uid,wid,day.slice(0,7));
  const duplicate=await tx.execute({sql:'SELECT 1 FROM mn_processed_lists WHERE update_id=?',args:[updateId]});
  if(duplicate.rows.length)return {already:true};
  const check=await get(tx,uid,wid,day);
  if(!check||check.adjusted==null)throw Error('Bu sanada tasdiqlangan farq topilmadi');
  if(Number(check.update_id)>=updateId)return {already:true};
  await tx.execute({sql:'INSERT INTO mn_processed_lists(update_id,uid,workspace_id,created) VALUES(?,?,?,?)',args:[updateId,uid,wid,new Date().toISOString()]});
  if(Number(actualAmount)===0)await tx.execute({sql:'DELETE FROM mn_transactions WHERE id=? AND uid=? AND workspace_id=? AND kind=? AND day=?',args:[check.adjustment_id,uid,wid,'expense',day]});
  else await tx.execute({sql:"UPDATE mn_transactions SET amount=?,category=? WHERE id=? AND uid=? AND workspace_id=? AND kind='expense' AND day=?",args:[Number(actualAmount),category,check.adjustment_id,uid,wid,day]});
  await tx.execute({sql:'UPDATE mn_daily_checks SET update_id=? WHERE uid=? AND workspace_id=? AND day=?',args:[updateId,uid,wid,day]});
  return {corrected:true};
 });
}
module.exports={init,amount,firstDay,write,writable,expected,get,snapshot,confirm,weekly,correct};
