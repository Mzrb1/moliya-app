'use strict';
// Balance differences are not salary, normal expenditure or debt.
const {randomUUID}=require('node:crypto');
function amount(raw){
 const s=String(raw).trim();
 if(!/^\d{1,14}$/.test(s))return null;
 const n=Number(s);return Number.isSafeInteger(n)?n:null;
}
function difference(expected,actual){
 if(!Number.isSafeInteger(expected)||!Number.isSafeInteger(actual)||actual<0)throw Error('Qoldiq noto‘g‘ri');
 const delta=actual-expected;
 if(!Number.isSafeInteger(delta))throw Error('Qoldiq farqi juda katta');
 return {expected,actual,delta,direction:delta<0?'unknown_out':delta>0?'unknown_in':'matched'};
}
async function init(db){
 await db.execute("CREATE TABLE IF NOT EXISTS mn_balance_reconciliations(id TEXT PRIMARY KEY,uid TEXT NOT NULL,workspace_id TEXT NOT NULL,day TEXT NOT NULL,period TEXT NOT NULL CHECK(period IN ('daily','weekly')),expected INTEGER NOT NULL,actual INTEGER NOT NULL CHECK(actual>=0),delta INTEGER NOT NULL CHECK(delta=actual-expected),created TEXT NOT NULL,confirmed_at TEXT)");
 await db.execute("CREATE INDEX IF NOT EXISTS mn_recon_scope ON mn_balance_reconciliations(uid,workspace_id,day,confirmed_at)");
}
function sumQuery(uid,wid,start,end){
 return {sql:"SELECT COALESCE(SUM(delta),0) AS delta FROM mn_balance_reconciliations WHERE uid=? AND workspace_id=? AND day>=? AND day<? AND confirmed_at IS NOT NULL",args:[uid,wid,start,end]};
}
async function writable(tx,uid,wid,month){
 const r=await tx.execute({sql:"SELECT w.id FROM mn_workspaces w JOIN mn_users u ON u.active=w.id AND u.uid=w.uid WHERE w.id=? AND w.uid=? AND NOT EXISTS(SELECT 1 FROM mn_workspace_archive a WHERE a.workspace_id=w.id) AND NOT EXISTS(SELECT 1 FROM mn_closed_months c WHERE c.workspace_id=w.id AND c.month=?)",args:[wid,uid,month]});
 if(!r.rows.length)throw Error('Faol hisob o‘zgargan yoki oy yopilgan.');
}
async function balance(tx,uid,wid,day,openingQuery){
 const month=day.slice(0,7),start=month+'-01';
 const [y,m]=month.split('-').map(Number),end=(m===12?y+1:y)+'-'+String(m===12?1:m+1).padStart(2,'0')+'-01';
 const prior=await tx.execute(openingQuery(uid,wid,month,true));
 const cash=await tx.execute({sql:"SELECT COALESCE(SUM(CASE WHEN kind='income' THEN amount WHEN kind='expense' THEN -amount ELSE 0 END),0) AS net FROM mn_transactions WHERE uid=? AND workspace_id=? AND day>=? AND day<?",args:[uid,wid,start,end]});
 const loans=await tx.execute({sql:"SELECT COALESCE(SUM(principal),0) AS total FROM mn_debts WHERE uid=? AND workspace_id=? AND start_month=? AND debt_kind='new'",args:[uid,wid,month]});
 const paid=await tx.execute({sql:"SELECT COALESCE(SUM(p.amount),0) AS total FROM mn_debt_payments p JOIN mn_debts d ON d.id=p.debt_id AND d.uid=p.uid AND d.workspace_id=p.workspace_id WHERE p.uid=? AND p.workspace_id=? AND p.month=? AND d.start_month<=?",args:[uid,wid,month,month]});
 const adj=await tx.execute(sumQuery(uid,wid,start,end));
 const n=Number(prior.rows[0].net)+Number(cash.rows[0].net)+Number(loans.rows[0].total)-Number(paid.rows[0].total)+Number(adj.rows[0].delta);
 if(!Number.isSafeInteger(n))throw Error('Hisobiy qoldiq noto‘g‘ri');
 return n;
}
async function atomic(db,fn){
 const tx=await db.transaction('write');
 try{const result=await fn(tx);await tx.commit();return result;}
 catch(e){await tx.rollback().catch(()=>{});throw e;}
 finally{tx.close();}
}
async function preview(db,{uid,wid,day,period,actual,openingQuery}){
 if(!['daily','weekly'].includes(period))throw Error('Davr noto‘g‘ri');
 return atomic(db,async tx=>{
  await writable(tx,uid,wid,day.slice(0,7));
  const result=difference(await balance(tx,uid,wid,day,openingQuery),actual);
  const id=randomUUID();
  await tx.execute({sql:"INSERT INTO mn_balance_reconciliations(id,uid,workspace_id,day,period,expected,actual,delta,created) VALUES(?,?,?,?,?,?,?,?,?)",args:[id,uid,wid,day,period,result.expected,result.actual,result.delta,new Date().toISOString()]});
  return {...result,id};
 });
}
async function confirm(db,{uid,wid,day,id,openingQuery}){
 return atomic(db,async tx=>{
  await writable(tx,uid,wid,day.slice(0,7));
  const r=await tx.execute({sql:"SELECT * FROM mn_balance_reconciliations WHERE id=? AND uid=? AND workspace_id=?",args:[id,uid,wid]});
  const row=r.rows[0];
  if(!row)throw Error('Tasdiqlash boshqa hisobga tegishli yoki topilmadi.');
  if(row.confirmed_at)return {already:true};
  if(row.day!==day||Date.now()-Date.parse(row.created)>15*60*1000)throw Error('So‘rov eskirgan. Qoldiqni qayta kiriting.');
  const expected=await balance(tx,uid,wid,day,openingQuery);
  if(expected!==Number(row.expected))throw Error('Hisob o‘zgardi. Qoldiqni qayta kiriting.');
  const result=difference(expected,Number(row.actual));
  await tx.execute({sql:"UPDATE mn_balance_reconciliations SET confirmed_at=? WHERE id=? AND uid=? AND workspace_id=? AND confirmed_at IS NULL",args:[new Date().toISOString(),id,uid,wid]});
  return result;
 });
}
module.exports={amount,difference,init,sumQuery,preview,confirm};
