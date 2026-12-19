'use strict';
// Savings confirmations are separate from cash-flow transactions.
// A confirmation is a user-reported monthly total, not a bank transfer.
function amount(value){
 const s=String(value).trim();
 if(!/^\d{1,14}$/.test(s))return null;
 const n=Number(s);return Number.isSafeInteger(n)&&n>=0?n:null;
}
function progress(planned,confirmed){
 const p=Math.max(0,Number(planned)||0),c=Math.max(0,Number(confirmed)||0);
 return {planned:p,confirmed:c,remaining:Math.max(0,p-c),percent:p?Math.min(100,Math.floor(c/p*100)):null};
}
async function init(db){
 await require('./balance-reconciliation.cjs').init(db);
 await db.batch([
  'CREATE TABLE IF NOT EXISTS mn_month_opening(uid TEXT NOT NULL,workspace_id TEXT NOT NULL,month TEXT NOT NULL,suggested INTEGER NOT NULL,confirmed INTEGER,update_id INTEGER NOT NULL DEFAULT 0,PRIMARY KEY(uid,workspace_id,month))',
  'CREATE TABLE IF NOT EXISTS mn_savings_confirmations(uid TEXT NOT NULL,workspace_id TEXT NOT NULL,month TEXT NOT NULL,amount INTEGER NOT NULL CHECK(amount>=0),update_id INTEGER NOT NULL,PRIMARY KEY(uid,workspace_id,month))',
  'CREATE TABLE IF NOT EXISTS mn_investments(uid TEXT NOT NULL,workspace_id TEXT NOT NULL,name TEXT NOT NULL,principal INTEGER NOT NULL CHECK(principal>0),value INTEGER NOT NULL CHECK(value>=0),update_id INTEGER NOT NULL,PRIMARY KEY(uid,workspace_id,name))',
  'CREATE TABLE IF NOT EXISTS mn_savings_goals(uid TEXT NOT NULL,workspace_id TEXT NOT NULL,name TEXT NOT NULL,target INTEGER NOT NULL CHECK(target>0),saved INTEGER NOT NULL CHECK(saved>=0),update_id INTEGER NOT NULL,PRIMARY KEY(uid,workspace_id,name))'
 ],'write');
}
async function read(db,uid,wid,month){
 const r=await db.execute({sql:'SELECT amount FROM mn_savings_confirmations WHERE uid=? AND workspace_id=? AND month=?',args:[uid,wid,month]});
 return Number(r.rows[0]?.amount||0);
}
async function set(db,uid,wid,month,n,updateId){
 if(amount(n)===null||!Number.isSafeInteger(updateId))throw Error('Invalid savings confirmation');
 // Atomic guard prevents stale or duplicate webhook deliveries from overwriting a newer total.
 const r=await db.execute({sql:'INSERT INTO mn_savings_confirmations(uid,workspace_id,month,amount,update_id) SELECT ?,?,?,?,? WHERE NOT EXISTS(SELECT 1 FROM mn_closed_months WHERE workspace_id=? AND month=?) ON CONFLICT(uid,workspace_id,month) DO UPDATE SET amount=excluded.amount,update_id=excluded.update_id WHERE excluded.update_id>mn_savings_confirmations.update_id',args:[uid,wid,month,n,updateId,wid,month]});
 return Number(r.rowsAffected)>0;
}
function parseGoal(s){
 const parts=String(s).split('|').map(x=>x.trim());
 if(parts.length!==3)return null;
 const [name,t,c]=parts,target=amount(t),saved=amount(c);
 if(!name||name.length>60||/[\x00-\x1f]/.test(name)||target===null||target===0||saved===null)return null;
 return {name,target,saved};
}
async function goals(db,uid,wid){
 const r=await db.execute({sql:'SELECT name,target,saved FROM mn_savings_goals WHERE uid=? AND workspace_id=? ORDER BY name LIMIT 20',args:[uid,wid]});
 return r.rows;
}
async function saveGoal(db,uid,wid,g,updateId){
 if(!parseGoal([g.name,g.target,g.saved].join('|'))||!Number.isSafeInteger(updateId))throw Error('Invalid goal');
 const r=await db.execute({sql:'INSERT INTO mn_savings_goals(uid,workspace_id,name,target,saved,update_id) SELECT ?,?,?,?,?,? WHERE EXISTS(SELECT 1 FROM mn_savings_goals WHERE uid=? AND workspace_id=? AND name=?) OR (SELECT COUNT(*) FROM mn_savings_goals WHERE uid=? AND workspace_id=?)<20 ON CONFLICT(uid,workspace_id,name) DO UPDATE SET target=excluded.target,saved=excluded.saved,update_id=excluded.update_id WHERE excluded.update_id>mn_savings_goals.update_id',args:[uid,wid,g.name,g.target,g.saved,updateId,uid,wid,g.name,uid,wid]});
 return Number(r.rowsAffected)>0;
}
// User-reported holdings only: never create cash-flow entries or add them to the ledger balance.
function parseInvestment(s){
 const parts=String(s).split('|').map(x=>x.trim());
 if(parts.length!==3)return null;
 const [name,p,v]=parts,principal=amount(p),value=amount(v);
 if(!name||name.length>60||/[\x00-\x1f]/.test(name)||principal===null||principal===0||value===null)return null;
 return {name,principal,value};
}
async function investments(db,uid,wid){
 const r=await db.execute({sql:'SELECT name,principal,value FROM mn_investments WHERE uid=? AND workspace_id=? ORDER BY name LIMIT 20',args:[uid,wid]});
 return r.rows.map(x=>({name:String(x.name),principal:Number(x.principal),value:Number(x.value)}));
}
function investmentSummary(rows){
 return rows.reduce((a,x)=>({principal:a.principal+x.principal,value:a.value+x.value,profit:a.profit+x.value-x.principal}),{principal:0,value:0,profit:0});
}
function investmentStatement(uid,wid,g,updateId=null){
 if(!parseInvestment([g.name,g.principal,g.value].join('|')))throw Error('Investitsiya ma’lumoti noto‘g‘ri');
 const guard=updateId===null?'':' WHERE excluded.update_id>mn_investments.update_id';
 return {sql:'INSERT INTO mn_investments(uid,workspace_id,name,principal,value,update_id) SELECT ?,?,?,?,?,? WHERE EXISTS(SELECT 1 FROM mn_workspaces w WHERE w.id=? AND w.uid=? AND NOT EXISTS(SELECT 1 FROM mn_workspace_archive a WHERE a.workspace_id=w.id)) AND (EXISTS(SELECT 1 FROM mn_investments WHERE uid=? AND workspace_id=? AND name=?) OR (SELECT COUNT(*) FROM mn_investments WHERE uid=? AND workspace_id=?)<20) ON CONFLICT(uid,workspace_id,name) DO UPDATE SET principal=excluded.principal,value=excluded.value,update_id=MAX(mn_investments.update_id,excluded.update_id)'+guard,args:[uid,wid,g.name,g.principal,g.value,updateId??0,wid,uid,uid,wid,g.name,uid,wid]};
}
async function saveInvestment(db,uid,wid,g,updateId){
 if(!Number.isSafeInteger(updateId))throw Error('Invalid update');
 const r=await db.execute(investmentStatement(uid,wid,g,updateId));return Number(r.rowsAffected)>0;
}
// An opening confirmation is a balance checkpoint, never an income or expense.
function openingAmount(raw){
 const s=String(raw).trim();if(!/^-?\d{1,14}$/.test(s))return null;
 const n=Number(s);return Number.isSafeInteger(n)?n:null;
}
function openingQuery(uid,wid,month,withDebt=false){
 const q={sql:"WITH anchor AS (SELECT month,confirmed FROM mn_month_opening WHERE uid=? AND workspace_id=? AND month<=? AND confirmed IS NOT NULL ORDER BY month DESC LIMIT 1) SELECT COALESCE((SELECT confirmed FROM anchor),0)+COALESCE((SELECT SUM(CASE WHEN kind='income' THEN amount WHEN kind='expense' THEN -amount ELSE 0 END) FROM mn_transactions WHERE uid=? AND workspace_id=? AND day<? AND day>=COALESCE((SELECT month||'-01' FROM anchor),'')),0) AS net, (EXISTS(SELECT 1 FROM mn_transactions WHERE uid=? AND workspace_id=? AND day<?) OR EXISTS(SELECT 1 FROM anchor)) AS has_history, (SELECT confirmed FROM mn_month_opening WHERE uid=? AND workspace_id=? AND month=?) AS confirmed",args:[uid,wid,month,uid,wid,month+'-01',uid,wid,month+'-01',uid,wid,month]};
 if(withDebt){q.sql=q.sql.replace(' AS net, (EXISTS'," + COALESCE((SELECT SUM(principal) FROM mn_debts WHERE debt_kind='new' AND uid=? AND workspace_id=? AND start_month<? AND start_month>=COALESCE((SELECT month FROM anchor),'')),0) - COALESCE((SELECT SUM(amount) FROM mn_debt_payments WHERE uid=? AND workspace_id=? AND month<? AND month>=COALESCE((SELECT month FROM anchor),'')),0) AS net, (EXISTS").replace(' OR EXISTS(SELECT 1 FROM anchor)) AS has_history',' OR EXISTS(SELECT 1 FROM mn_debts WHERE uid=? AND workspace_id=? AND start_month<?) OR EXISTS(SELECT 1 FROM anchor)) AS has_history');q.args.splice(6,0,uid,wid,month,uid,wid,month);q.args.splice(15,0,uid,wid,month);}
 // Confirmed differences carry forward only after the latest opening checkpoint.
 q.sql=q.sql.replace(' AS net, (EXISTS'," + COALESCE((SELECT SUM(delta) FROM mn_balance_reconciliations WHERE uid=? AND workspace_id=? AND day<? AND day>=COALESCE((SELECT month||'-01' FROM anchor),'') AND confirmed_at IS NOT NULL),0) AS net, (EXISTS");
 q.args.splice(withDebt?12:6,0,uid,wid,month+'-01');
 return q;
}
async function openingInfo(db,uid,wid,month,withDebt=false){
 const r=await db.execute(openingQuery(uid,wid,month,withDebt));return r.rows[0];
}
function openingWrite(uid,wid,month,n,updateId=0){
 if(openingAmount(n)===null||!/^\d{4}-(0[1-9]|1[0-2])$/.test(month))throw Error('Qoldiq noto‘g‘ri');
 return {sql:"INSERT INTO mn_month_opening(uid,workspace_id,month,suggested,confirmed,update_id) SELECT ?,?,?,?,?,? WHERE EXISTS(SELECT 1 FROM mn_workspaces WHERE id=? AND uid=? AND NOT EXISTS(SELECT 1 FROM mn_workspace_archive WHERE workspace_id=?)) AND NOT EXISTS(SELECT 1 FROM mn_closed_months WHERE workspace_id=? AND month=?) ON CONFLICT(uid,workspace_id,month) DO UPDATE SET confirmed=excluded.confirmed,update_id=MAX(mn_month_opening.update_id,excluded.update_id)"+(updateId?" WHERE excluded.update_id>mn_month_opening.update_id":""),args:[uid,wid,month,n,n,updateId,wid,uid,wid,wid,month]};
}
async function claimOpeningPrompt(db,uid,wid,month,n){
 const r=await db.execute({sql:"INSERT OR IGNORE INTO mn_month_opening(uid,workspace_id,month,suggested,confirmed,update_id) SELECT ?,?,?,?,NULL,0 WHERE NOT EXISTS(SELECT 1 FROM mn_closed_months WHERE workspace_id=? AND month=?)",args:[uid,wid,month,n,wid,month]});
 return Number(r.rowsAffected)>0;
}
async function acceptOpeningPrompt(db,uid,wid,month,updateId){
 const r=await db.execute({sql:"UPDATE mn_month_opening SET confirmed=suggested,update_id=? WHERE uid=? AND workspace_id=? AND month=? AND confirmed IS NULL AND NOT EXISTS(SELECT 1 FROM mn_closed_months WHERE workspace_id=? AND month=?) AND EXISTS(SELECT 1 FROM mn_workspaces WHERE id=? AND uid=? AND NOT EXISTS(SELECT 1 FROM mn_workspace_archive WHERE workspace_id=?))",args:[updateId,uid,wid,month,wid,month,wid,uid,wid]});return Number(r.rowsAffected)>0;
}
module.exports={amount,progress,init,read,set,parseGoal,goals,saveGoal,parseInvestment,investments,investmentSummary,investmentStatement,saveInvestment,openingAmount,openingQuery,openingInfo,openingWrite,claimOpeningPrompt,acceptOpeningPrompt};
