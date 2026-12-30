'use strict';
// Non-destructive merge from a validated, signed-owner encrypted snapshot.
// Keep current values; insert only rows missing since the snapshot was created.
const backup=require('./automatic-backup.cjs');
async function restoreMissing(db,uid,day,body,{key}={}){
 if(body?.confirm!=='TIKLA')throw Error('Tiklash uchun TIKLA deb tasdiqlang');
 const snapshot=await backup.exportBackup(db,uid,day,{key});
 const tables=snapshot.tables;
 const current=await db.execute({sql:'SELECT id FROM mn_workspaces WHERE uid=?',args:[uid]});
 const allowed=new Set(current.rows.map(r=>String(r.id)));
 for(const w of tables.mn_workspaces||[]){
  if(!allowed.has(String(w.id)))throw Error('Zaxiradagi hisob endi mavjud emas. Qo‘lda tiklash talab qilinadi');
 }
 const layouts=[
  ['mn_extra_categories',['workspace_id','kind','name']],
  ['mn_keyword_aliases',['workspace_id','kind','category','word']],
  ['mn_budgets',['workspace_id','month','category','limit_amount']],
  ['mn_workspace_allocation',['workspace_id','uid','enabled','updated_at']],
  ['mn_allocation_rules',['uid','workspace_id','month','rules']],
  ['mn_strategy_plans',['uid','workspace_id','month','settings']],
  ['mn_savings_confirmations',['uid','workspace_id','month','amount','update_id']],
  ['mn_month_opening',['uid','workspace_id','month','suggested','confirmed','update_id']],
  ['mn_daily_balance_checks',['uid','workspace_id','day','actual','expected','update_id','adjustment_id','adjustment_amount','classified']],
  ['mn_investments',['uid','workspace_id','name','principal','value','update_id']],
  ['mn_savings_goals',['uid','workspace_id','name','target','saved','update_id']],
  ['mn_debts',['id','uid','workspace_id','name','principal','months','start_month','debt_kind','monthly_due','due_day','term_months']],
  ['mn_debt_payments',['id','uid','workspace_id','debt_id','amount','month','waived','settled']],
  ['mn_transactions',['id','uid','workspace_id','update_id','kind','category','amount','note','day','created']]
 ];
 const statements=[];
 for(const [table,cols] of layouts){
  const rows=tables[table]||[];
  if(!Array.isArray(rows))throw Error('Zaxira jadvali noto‘g‘ri');
  for(const original of (table==='mn_debt_payments'?[...rows].sort((a,b)=>Number(a.settled||0)-Number(b.settled||0)):rows)){
   const row=table==='mn_debts'?{debt_kind:'new',monthly_due:null,due_day:null,term_months:null,...original}:table==='mn_debt_payments'?{waived:0,settled:0,...original}:table==='mn_daily_balance_checks'?{adjustment_id:null,adjustment_amount:null,classified:0,...original}:original;
   if(!allowed.has(String(row.workspace_id)))throw Error('Boshqa hisobga tiklash mumkin emas');
   if('uid' in row&&String(row.uid)!==String(uid))throw Error('Zaxira egasi mos kelmadi');
   if(cols.some(col=>row[col]===undefined))throw Error('Zaxira maydonlari yetishmayapti');
   statements.push({sql:'INSERT OR IGNORE INTO '+table+'('+cols.join(',')+') VALUES('+cols.map(()=>'?').join(',')+')',
    args:cols.map(col=>row[col])});
  }
 }
 if(statements.length>2500)throw Error('Juda katta tiklash paketi. Qo‘lda zaxira tiklash talab qilinadi');
 if(!statements.length)return {restored:0,checked:0};
 // All inserts commit together or none; current transactions, budgets and categories never overwritten.
 const out=await db.batch(statements,'write');
 return {restored:out.reduce((sum,result)=>sum+Number(result.rowsAffected||0),0),checked:statements.length};
}
module.exports={restoreMissing};
