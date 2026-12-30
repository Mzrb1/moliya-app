'use strict';
// An observation, not an income/expense or an adjustment of the opening balance.
const F=require('../me-notes-sahifalab/finance-core.js');
const Savings=require('./savings-tracker.cjs');
const TABLE='mn_daily_balance_checks';
const NOTE='Tasniflanmagan xarajat · kunlik qoldiq farqi',CATEGORY='Tasniflanmagan xarajat';
const {randomUUID,createHash}=require('node:crypto');
async function init(db){
 await db.execute('CREATE TABLE IF NOT EXISTS '+TABLE+' (uid TEXT NOT NULL,workspace_id TEXT NOT NULL,day TEXT NOT NULL,actual INTEGER NOT NULL CHECK(actual>=0),expected INTEGER NOT NULL,update_id INTEGER NOT NULL,PRIMARY KEY(uid,workspace_id,day))');
 const cols=new Set((await db.execute('PRAGMA table_info('+TABLE+')')).rows.map(r=>String(r.name)));
 for(const [k,v] of [['adjustment_id','TEXT'],['adjustment_amount','INTEGER'],['classified','INTEGER NOT NULL DEFAULT 0']])if(!cols.has(k))await db.execute('ALTER TABLE '+TABLE+' ADD COLUMN '+k+' '+v);
}
function parseActual(raw){
 const value=String(raw).trim();
 if(!/^(?:\d{1,14}|\d{1,3}(?:[ ]\d{3}){1,4})$/.test(value))return null;
 return Savings.amount(value.replace(/ /g,''));
}
function messageDay(seconds){
 if(!Number.isSafeInteger(seconds)||seconds<=0)return null;
 const date=new Date(seconds*1000);if(!Number.isFinite(+date))return null;
 return new Intl.DateTimeFormat('sv-SE',{year:'numeric',month:'2-digit',day:'2-digit',timeZone:'Asia/Tashkent'}).format(date);
}
function describe(row){
 if(!row)return null;
 const actual=Number(row.actual),expected=Number(row.expected);
 if(!Number.isSafeInteger(actual)||actual<0||!Number.isSafeInteger(expected)||!Number.isSafeInteger(actual-expected))throw Error('Qoldiq chegaradan oshgan');
 return {day:String(row.day),actual,expected,difference:actual-expected};
}
// Debt events have month precision only: capture current month-to-date totals NOW,
// not a reconstructed balance for a historical day.
function expectedQuery(uid,wid,day){
 if(!F.validDay(day))throw Error('Sana noto‘g‘ri');
 const month=day.slice(0,7),opening=Savings.openingQuery(uid,wid,month,true);
 return {sql:"SELECT net + COALESCE((SELECT SUM(CASE WHEN kind='income' THEN amount WHEN kind='expense' THEN -amount ELSE 0 END) FROM mn_transactions WHERE uid=? AND workspace_id=? AND day>=? AND day<=?),0) + COALESCE((SELECT SUM(principal) FROM mn_debts WHERE uid=? AND workspace_id=? AND debt_kind='new' AND start_month=?),0) - COALESCE((SELECT SUM(amount) FROM mn_debt_payments WHERE uid=? AND workspace_id=? AND month=?),0) AS expected FROM ("+opening.sql+")",args:[uid,wid,month+'-01',day,uid,wid,month,uid,wid,month,...opening.args]};
}
async function save(db,uid,wid,raw,updateId,day=F.today()){
 const actual=parseActual(raw);
 if(actual===null||!Number.isSafeInteger(updateId)||updateId<=0||day!==F.today())throw Error('Bugungi qoldiqni butun so‘mda yozing');
 const q=expectedQuery(uid,wid,day);
 const old=await db.execute({sql:'SELECT 1 FROM mn_processed_lists WHERE update_id=?',args:[updateId]});
 if(old.rows.length)return null;
 const guard='EXISTS(SELECT 1 FROM mn_workspaces WHERE uid=? AND id=? AND NOT EXISTS(SELECT 1 FROM mn_workspace_archive WHERE workspace_id=?)) AND NOT EXISTS(SELECT 1 FROM mn_closed_months WHERE uid=? AND workspace_id=? AND month=?)';
 const args=[uid,wid,wid,uid,wid,day.slice(0,7)];
 // One write batch claims the Telegram update and captures cash under the
 // same lock. The marker binds a retry to the original owner/workspace.
 const result=await db.batch([
  {sql:'INSERT OR IGNORE INTO mn_processed_lists(update_id,uid,workspace_id,created) SELECT ?,?,?,? WHERE '+guard,args:[updateId,uid,wid,new Date().toISOString(),...args]},
  {sql:'INSERT INTO '+TABLE+'(uid,workspace_id,day,actual,expected,update_id) SELECT ?,?,?,?,expected,? FROM ('+q.sql+') WHERE '+guard+' AND EXISTS(SELECT 1 FROM mn_processed_lists WHERE update_id=? AND uid=? AND workspace_id=?) ON CONFLICT(uid,workspace_id,day) DO UPDATE SET actual=excluded.actual,expected=excluded.expected,update_id=excluded.update_id WHERE excluded.update_id>'+TABLE+'.update_id RETURNING day,actual,expected,adjustment_id',args:[uid,wid,day,actual,updateId,...q.args,...args,updateId,uid,wid]}
 ],'write');
 const saved=describe(result[1].rows[0]);
 return saved&&{...saved,update_id:updateId,adjusted:!!result[1].rows[0].adjustment_id};
}
async function history(db,uid,wid,day=F.today()){
 if(!F.validDay(day))throw Error('Sana noto‘g‘ri');
 const d=new Date(day+'T12:00:00Z');d.setUTCDate(d.getUTCDate()-6);
 const start=d.toISOString().slice(0,10);
 const q=await db.execute({sql:'SELECT day,actual,expected FROM '+TABLE+' WHERE uid=? AND workspace_id=? AND day BETWEEN ? AND ? AND EXISTS(SELECT 1 FROM mn_workspaces WHERE uid=? AND id=? AND NOT EXISTS(SELECT 1 FROM mn_workspace_archive WHERE workspace_id=?)) ORDER BY day DESC',args:[uid,wid,start,day,uid,wid,wid]});
 return q.rows.map(describe);
}
function gapText(x){
 if(x.difference===0)return '✅ Farq yo‘q.';
 return (x.difference<0?'🟡 Hisobdan kam: ':'🟡 Hisobdan ko‘p: ')+F.money(Math.abs(x.difference))+'. Sababini tekshiring.';
}
function receipt(x){
 return '📌 '+x.day+' · Qoldiq tekshiruvi\nHisobiy: '+F.money(x.expected)+'\nHaqiqiy: '+F.money(x.actual)+'\n'+gapText(x)+'\nBu farq avtomatik xarajat yoki daromad qilinmadi.'+(process.env.ME_NOTES_RECONCILIATION_ENABLED!=='0'&&x.difference<0&&x.update_id&&!x.adjusted?'\nFaqat bu haqiqatan unutilgan xarajat bo‘lsa, tasdiqlang:\n/farq '+x.update_id+' '+(-x.difference)+' TASDIQ':'')+(x.adjusted&&x.difference<0?'\nBugungi bitta tasniflanmagan xarajat avval qayd etilgan. Yangi farqni odatiy yozuv orqali kiriting.':'')+'\nSabab ma’lum bo‘lsa, unutilgan yozuvni odatdagidek kiriting va /kunlik orqali qayta tekshiring.';
}
function confirmButton(x){
 if(process.env.ME_NOTES_RECONCILIATION_ENABLED==='0'||!x||x.adjusted||!Number.isSafeInteger(x.update_id)||x.difference>=0||-x.difference>1e12)return {};
 return {reply_markup:{inline_keyboard:[[{text:'✓ '+F.money(-x.difference)+' xarajatni tasdiqlash',callback_data:'mn:gap:'+x.update_id+':'+(-x.difference)}]]}};
}
function weekly(rows){
 if(!rows.length)return 'Oxirgi 7 kunda qoldiq tekshiruvi yo‘q. Masalan: /kunlik 920000';
 return '📅 Oxirgi 7 kun · '+rows.length+' kun tekshirildi\n'+rows.map(x=>x.day+' — '+F.money(x.actual)+' · farq '+(x.difference>0?'+':'')+F.money(x.difference)).join('\n')+'\n\nOxirgi qayd: '+gapText(rows[0])+'\nFarqlar qo‘shilmaydi: bir xil yozilmagan xarajat qayta sanalishi mumkin. Unutilgan xarajat yoki kirimni oddiy yozuv orqali tuzating, keyin bugungi qoldiqni qayta kiriting. Eski qaydlar o‘sha paytdagi holatni ko‘rsatadi.';
}
// Recheck the observed amount against the CURRENT ledger and bind explicit
// confirmation to the exact observation. No automatic positive-gap income.
async function write(db,fn){
 const tx=await db.transaction('write');
 try{const value=await fn(tx);await tx.commit();return value;}
 catch(e){await tx.rollback().catch(()=>{});throw e;}
 finally{tx.close();}
}
async function writable(tx,uid,wid,day){
 const q=await tx.execute({sql:'SELECT 1 FROM mn_workspaces WHERE uid=? AND id=? AND NOT EXISTS(SELECT 1 FROM mn_workspace_archive WHERE workspace_id=?) AND NOT EXISTS(SELECT 1 FROM mn_closed_months WHERE uid=? AND workspace_id=? AND month=?)',args:[uid,wid,wid,uid,wid,day.slice(0,7)]});
 if(!q.rows.length)throw Error('Hisob topilmadi yoki oy yopilgan');
}
async function checkRow(db,uid,wid,day){
 const q=await db.execute({sql:'SELECT * FROM '+TABLE+' WHERE uid=? AND workspace_id=? AND day=?',args:[uid,wid,day]});
 return q.rows[0]||null;
}
async function confirmExpense(db,uid,wid,{observationId,missing,updateId,day=F.today()}){
 if(process.env.ME_NOTES_RECONCILIATION_ENABLED==='0')throw Error('Farqni tasdiqlash vaqtincha o‘chirilgan');
 if(day!==F.today()||![observationId,updateId,missing].every(Number.isSafeInteger)||updateId<=observationId||observationId<1||missing<1||missing>1e12)throw Error('Qoldiq farqini qayta tekshiring');
 return write(db,async tx=>{
  await writable(tx,uid,wid,day);
  const duplicate=await tx.execute({sql:'SELECT 1 FROM mn_processed_lists WHERE update_id=? AND uid=? AND workspace_id=?',args:[updateId,uid,wid]});
  if(duplicate.rows.length)return {already:true};
  const check=await checkRow(tx,uid,wid,day);
  if(!check||Number(check.update_id)!==observationId||check.adjustment_id)throw Error('Tekshiruv eskirgan yoki bugungi farq allaqachon yozilgan. /kunlik orqali tekshiring.');
  const expected=Number((await tx.execute(expectedQuery(uid,wid,day))).rows[0].expected);
  if(expected!==Number(check.expected)||expected-Number(check.actual)!==missing)throw Error('Hisob o‘zgargan. /kunlik orqali qayta tekshiring.');
  const id=randomUUID(),now=new Date().toISOString();
  await tx.execute({sql:'INSERT INTO mn_processed_lists(update_id,uid,workspace_id,created) VALUES(?,?,?,?)',args:[updateId,uid,wid,now]});
  // An explicit, ordinary expense with a dedicated category is counted
  // exactly once by every existing ledger and report path.
  await tx.execute({sql:"INSERT OR IGNORE INTO mn_extra_categories(workspace_id,kind,name) VALUES(?,'expense',?)",args:[wid,CATEGORY]});
  await tx.execute({sql:"INSERT INTO mn_transactions(id,uid,workspace_id,update_id,kind,category,amount,note,day,created) VALUES(?,?,?,?,'expense',?,?,?,?,?)",args:[id,uid,wid,updateId,CATEGORY,missing,NOTE,day,now]});
  await tx.execute({sql:'UPDATE '+TABLE+' SET adjustment_id=?,adjustment_amount=?,expected=actual,update_id=? WHERE uid=? AND workspace_id=? AND day=?',args:[id,missing,updateId,uid,wid,day]});
  return {id,amount:missing};
 });
}
function firstDay(day){const d=new Date(day+'T12:00:00Z');d.setUTCDate(d.getUTCDate()-6);return d.toISOString().slice(0,10);}
async function corrections(db,uid,wid,day=F.today()){
 const q=await db.execute({sql:"SELECT c.day,c.adjustment_amount FROM mn_daily_balance_checks c JOIN mn_transactions t ON t.id=c.adjustment_id AND t.uid=c.uid AND t.workspace_id=c.workspace_id AND t.day=c.day WHERE c.uid=? AND c.workspace_id=? AND c.day BETWEEN ? AND ? AND c.classified=0 AND t.kind='expense' AND t.category=? AND t.note=? AND t.amount=c.adjustment_amount AND EXISTS(SELECT 1 FROM mn_workspaces w WHERE w.uid=c.uid AND w.id=c.workspace_id AND NOT EXISTS(SELECT 1 FROM mn_workspace_archive a WHERE a.workspace_id=w.id)) AND NOT EXISTS(SELECT 1 FROM mn_closed_months m WHERE m.uid=c.uid AND m.workspace_id=c.workspace_id AND m.month=substr(c.day,1,7)) ORDER BY c.day DESC",args:[uid,wid,firstDay(day),day,CATEGORY,NOTE]});
 return q.rows.map(r=>({day:String(r.day),amount:Number(r.adjustment_amount)}));
}
function parseParts(raw,categories){
 const pieces=String(raw).split('|').map(x=>x.trim());
 if(!pieces.length||pieces.length>10)return null;
 const rows=[];
 for(const p of pieces){
  const i=p.lastIndexOf(':');if(i<1)return null;
  const rawCategory=p.slice(0,i).trim().toLocaleLowerCase('uz'),amount=parseActual(p.slice(i+1));
  const category=categories.find(c=>c.toLocaleLowerCase('uz')===rawCategory&&c!==CATEGORY);
  if(!category||amount===null||amount<1||amount>1e12)return null;
  rows.push({category,amount});
 }
 return rows;
}
function splitUpdateId(updateId,index){return 1000000000000+createHash('sha256').update('daily-correction:'+updateId+':'+index).digest().readUIntBE(0,6);}
async function reclassify(db,uid,wid,{day,parts,updateId,today=F.today()}){
 if(process.env.ME_NOTES_RECONCILIATION_ENABLED==='0')throw Error('Haftalik taqsimlash vaqtincha o‘chirilgan');
 if(today!==F.today()||!F.validDay(day)||day<firstDay(today)||day>today||!Number.isSafeInteger(updateId)||updateId<1||!Array.isArray(parts)||!parts.length||parts.length>10||parts.some(x=>!x.category||x.category===CATEGORY||!Number.isSafeInteger(x.amount)||x.amount<1||x.amount>1e12))throw Error('Sana yoki kategoriyalar noto‘g‘ri');
 return write(db,async tx=>{
  await writable(tx,uid,wid,day);
  const duplicate=await tx.execute({sql:'SELECT 1 FROM mn_processed_lists WHERE update_id=? AND uid=? AND workspace_id=?',args:[updateId,uid,wid]});
  if(duplicate.rows.length)return {already:true};
  const check=await checkRow(tx,uid,wid,day);
  if(!check?.adjustment_id||Number(check.classified)||updateId<=Number(check.update_id))throw Error('Tasniflanmagan farq topilmadi yoki avval tuzatilgan');
  const sum=parts.reduce((a,x)=>a+x.amount,0);
  if(!Number.isSafeInteger(sum)||sum!==Number(check.adjustment_amount))throw Error('Taqsimot jami aynan '+F.money(Number(check.adjustment_amount))+' bo‘lishi kerak');
  const w=(await tx.execute({sql:'SELECT id,kind FROM mn_workspaces WHERE uid=? AND id=?',args:[uid,wid]})).rows[0];
  const extra=(await tx.execute({sql:"SELECT name FROM mn_extra_categories WHERE workspace_id=? AND kind='expense'",args:[wid]})).rows.map(r=>String(r.name));
  const allowed=new Set([...F.baseCategories(w).expense,...extra]);
  if(parts.some(x=>!allowed.has(x.category)))throw Error('Kategoriya topilmadi');
  const old=await tx.execute({sql:"SELECT id,created FROM mn_transactions WHERE id=? AND uid=? AND workspace_id=? AND day=? AND kind='expense' AND category=? AND note=? AND amount=?",args:[String(check.adjustment_id),uid,wid,day,CATEGORY,NOTE,sum]});
  if(!old.rows.length)throw Error('Asl yozuv o‘zgargan. Uni odatiy tahrir orqali tekshiring.');
  const now=new Date().toISOString(),note='Kunlik qoldiqdan tasniflandi';
  await tx.execute({sql:'INSERT INTO mn_processed_lists(update_id,uid,workspace_id,created) VALUES(?,?,?,?)',args:[updateId,uid,wid,now]});
  // Preserve original ID and date; additional parts split the SAME amount.
  await tx.execute({sql:'UPDATE mn_transactions SET category=?,amount=?,note=? WHERE id=? AND uid=? AND workspace_id=?',args:[parts[0].category,parts[0].amount,note,String(check.adjustment_id),uid,wid]});
  for(let i=1;i<parts.length;i++)await tx.execute({sql:"INSERT INTO mn_transactions(id,uid,workspace_id,update_id,kind,category,amount,note,day,created) VALUES(?,?,?,?,'expense',?,?,?,?,?)",args:[randomUUID(),uid,wid,splitUpdateId(updateId,i),parts[i].category,parts[i].amount,note,day,String(old.rows[0].created)]});
  await tx.execute({sql:'UPDATE '+TABLE+' SET classified=1,update_id=? WHERE uid=? AND workspace_id=? AND day=?',args:[updateId,uid,wid,day]});
  return {amount:sum,count:parts.length};
 });
}
module.exports={init,parseActual,messageDay,describe,expectedQuery,save,history,receipt,confirmButton,weekly,confirmExpense,corrections,parseParts,reclassify,CATEGORY,NOTE};
