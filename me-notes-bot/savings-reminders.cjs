'use strict';
// Best-effort daily reminders; opt-in per workspace. Render Free may sleep.
const {progress}=require('./savings-tracker.cjs');
function localWindow(now=new Date()){
 const local=new Date(now.getTime()+5*3600000);
 const hour=local.getUTCHours();
 return {day:local.toISOString().slice(0,10),due:hour>=19&&hour<22};
}
async function init(db){
 await db.execute('CREATE TABLE IF NOT EXISTS mn_savings_reminder_prefs(uid TEXT NOT NULL,workspace_id TEXT NOT NULL,enabled INTEGER NOT NULL CHECK(enabled IN (0,1)),last_day TEXT,PRIMARY KEY(uid,workspace_id))');
}
async function enabled(db,uid,wid){
 const r=await db.execute({sql:'SELECT enabled FROM mn_savings_reminder_prefs WHERE uid=? AND workspace_id=?',args:[uid,wid]});
 return Number(r.rows[0]?.enabled)===1;
}
async function set(db,uid,wid,on){
 await db.execute({sql:'INSERT INTO mn_savings_reminder_prefs(uid,workspace_id,enabled) SELECT ?,?,? WHERE EXISTS(SELECT 1 FROM mn_workspaces WHERE uid=? AND id=?) ON CONFLICT(uid,workspace_id) DO UPDATE SET enabled=excluded.enabled',args:[uid,wid,on?1:0,uid,wid]});
}
async function tick(db,{loadPlan,loadConfirmed,notify,now=new Date()}){
 const {day,due}=localWindow(now);if(!due)return 0;
 const month=day.slice(0,7);
 const list=await db.execute({sql:"SELECT p.uid,p.workspace_id,w.kind,w.name FROM mn_savings_reminder_prefs p JOIN mn_workspaces w ON w.id=p.workspace_id AND w.uid=p.uid WHERE p.enabled=1 AND (p.last_day IS NULL OR p.last_day<?) AND NOT EXISTS(SELECT 1 FROM mn_workspace_archive a WHERE a.workspace_id=w.id) AND NOT EXISTS(SELECT 1 FROM mn_closed_months c WHERE c.workspace_id=w.id AND c.month=?) ORDER BY p.last_day,p.workspace_id LIMIT 100",args:[day,month]});
 let sent=0;
 for(const row of list.rows){
  const uid=String(row.uid),w={id:String(row.workspace_id),kind:row.kind,name:row.name};
  try{
   const plan=await loadPlan(uid,w,month);
   const p=plan?.savingsKey?progress(plan[plan.savingsKey],await loadConfirmed(uid,w.id,month)):null;
   // Claim once before any delivery; no repeated notifications on restart or failure.
   const claim=await db.execute({sql:'UPDATE mn_savings_reminder_prefs SET last_day=? WHERE uid=? AND workspace_id=? AND enabled=1 AND (last_day IS NULL OR last_day<?) AND EXISTS(SELECT 1 FROM mn_workspaces w WHERE w.id=? AND w.uid=? AND NOT EXISTS(SELECT 1 FROM mn_workspace_archive a WHERE a.workspace_id=w.id) AND NOT EXISTS(SELECT 1 FROM mn_closed_months c WHERE c.workspace_id=w.id AND c.month=?))',args:[day,uid,w.id,day,w.id,uid,month]});
   if(!claim.rowsAffected||!p||p.remaining<=0)continue;
   await notify(uid,w,p);sent++;
  }catch(e){console.error('Savings reminder failed:',String(e.message).slice(0,80));}
 }
 return sent;
}
module.exports={localWindow,init,enabled,set,tick};
