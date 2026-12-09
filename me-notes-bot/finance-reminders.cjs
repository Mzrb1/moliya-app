'use strict';
const {randomUUID}=require('node:crypto');
const F=require('../me-notes-sahifalab/finance-core.js');
const defaults={payments:false,savings:false,investment:false,debt:false,daily:false,weekly:false,monthly:false,mentor:false,time:'09:00',day:6,debtDay:10};
const flags=['payments','savings','investment','debt','daily','weekly','monthly','mentor'];
function clean(raw){const p={...defaults};for(const k of flags)p[k]=raw?.[k]===true;for(const k of ['day','debtDay'])if(Number.isInteger(raw?.[k])&&raw[k]>=1&&raw[k]<=31)p[k]=raw[k];if(typeof raw?.time==='string'&&/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(raw.time))p.time=raw.time;return p;}
function readPrefs(s){try{return clean(JSON.parse(s));}catch{return clean(null);}}
function clock(now=new Date()){const parts=Object.fromEntries(new Intl.DateTimeFormat('en-GB',{timeZone:'Asia/Tashkent',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).formatToParts(now).map(x=>[x.type,x.value]));return {day:parts.year+'-'+parts.month+'-'+parts.day,time:parts.hour+':'+parts.minute};}
function shift(day,n){const d=new Date(day+'T12:00:00Z');d.setUTCDate(d.getUTCDate()+n);return d.toISOString().slice(0,10);}
function dueDay(day,month){return Math.min(day,new Date(Date.UTC(+month.slice(0,4),+month.slice(5),0)).getUTCDate());}
async function init(db){await db.batch([
'CREATE TABLE IF NOT EXISTS mn_reminder_prefs(uid TEXT NOT NULL,workspace_id TEXT NOT NULL,prefs TEXT NOT NULL,PRIMARY KEY(uid,workspace_id))',
'CREATE TABLE IF NOT EXISTS mn_reminder_sent(uid TEXT NOT NULL,workspace_id TEXT NOT NULL,key TEXT NOT NULL,created TEXT NOT NULL,PRIMARY KEY(uid,workspace_id,key))',
'CREATE TABLE IF NOT EXISTS mn_purchase_wait(id TEXT PRIMARY KEY,uid TEXT NOT NULL,workspace_id TEXT NOT NULL,name TEXT NOT NULL,amount INTEGER NOT NULL,due_ms INTEGER NOT NULL,status TEXT NOT NULL)'
],'write');}
async function read(db,uid,wid){const q=await db.execute({sql:'SELECT prefs FROM mn_reminder_prefs WHERE uid=? AND workspace_id=?',args:[uid,wid]});const w=await db.execute({sql:"SELECT id,name,amount,due_ms,status FROM mn_purchase_wait WHERE uid=? AND workspace_id=? AND status IN ('pending','sent','failed') ORDER BY due_ms DESC LIMIT 30",args:[uid,wid]});return {prefs:readPrefs(q.rows[0]?.prefs),purchases:w.rows.map(r=>({...r,amount:Number(r.amount),due_ms:Number(r.due_ms)}))};}
async function write(db,uid,wid,body){
 if(body.action==='prefs'){const p=clean(body.prefs);await db.execute({sql:'INSERT INTO mn_reminder_prefs(uid,workspace_id,prefs) VALUES(?,?,?) ON CONFLICT(uid,workspace_id) DO UPDATE SET prefs=excluded.prefs',args:[uid,wid,JSON.stringify(p)]});return {};}
 if(body.action==='purchase'){const name=String(body.name||'').trim().slice(0,80),amount=Number(body.amount),hours=body.hours===undefined?24:body.hours;if(![24,72].includes(hours))throw Error('24 yoki 72 soatni tanlang');if(!name||!Number.isSafeInteger(amount)||amount<=0||amount>1e12)throw Error('Xarid nomi va summasini tekshiring');const q=await db.execute({sql:"INSERT INTO mn_purchase_wait(id,uid,workspace_id,name,amount,due_ms,status) SELECT ?,?,?,?,?,?,'pending' WHERE (SELECT COUNT(*) FROM mn_purchase_wait WHERE uid=? AND workspace_id=? AND status='pending')<20",args:[randomUUID(),uid,wid,name,amount,Date.now()+hours*3600000,uid,wid]});if(!q.rowsAffected)throw Error('20 tadan ortiq kutish rejasi mumkin emas');return {};}
 if(body.action==='cancel'){await db.execute({sql:"UPDATE mn_purchase_wait SET status='cancelled' WHERE uid=? AND workspace_id=? AND id=? AND status IN ('pending','sent','failed')",args:[uid,wid,String(body.id||'')]});return {};}
 throw Error('Eslatma amali noto‘g‘ri');
}
function start({db,financeApi,send,url}){
 let running=false;
 const link={reply_markup:{inline_keyboard:[[{text:'Me Notes’ni ochish',web_app:{url}}]]}};
 async function sendOnce(uid,wid,key,message){
  const claim=await db.execute({sql:'INSERT OR IGNORE INTO mn_reminder_sent(uid,workspace_id,key,created) VALUES(?,?,?,?)',args:[uid,wid,key,new Date().toISOString()]});
  if(!claim.rowsAffected)return false;
  // Do not retry uncertain Telegram delivery: prevents duplicates.
  try{await send(Number(uid),message,link);return true;}catch{console.error('Finance reminder delivery failed');return false;}
 }
 async function cycle(){
  if(running)return;running=true;
  try{
   const now=new Date(),c=clock(now),m=c.day.slice(0,7),d=Number(c.day.slice(8)),weekday=new Date(c.day+'T12:00:00Z').getUTCDay();
   const rows=await db.execute("SELECT p.uid,p.workspace_id,p.prefs FROM mn_reminder_prefs p JOIN mn_workspaces w ON w.id=p.workspace_id AND w.uid=p.uid WHERE NOT EXISTS(SELECT 1 FROM mn_workspace_archive a WHERE a.workspace_id=w.id)");
   for(const r of rows.rows){try{
    const uid=String(r.uid),wid=String(r.workspace_id),p=readPrefs(r.prefs);
    if(c.time<p.time||!flags.some(k=>p[k]))continue;
    const claimed=await db.execute({sql:'SELECT 1 FROM mn_reminder_sent WHERE uid=? AND workspace_id=? AND key=?',args:[uid,wid,'daily:'+c.day]});if(claimed.rows.length)continue;
    const lines=[],pay=p.payments?await financeApi.calendar(uid,wid,m):{rules:[]};
    for(const x of pay.rules.filter(x=>!x.paid&&x.day<=d+1&&x.day>=d))lines.push((x.day===d?'Bugun':'Ertaga')+': '+x.name+' — '+F.money(x.amount));
    const needLedger=(p.savings||p.investment)&&d===dueDay(p.day,m)||p.debt||p.daily;
    const l=needLedger?await financeApi.ledger(uid,wid,m):null;
    if(p.savings&&d===dueDay(p.day,m)&&l?.plan?.savingsKey){const planned=Number(l.plan[l.plan.savingsKey]||0),actual=Number(l.savings_confirmed||0);if(planned>actual)lines.push('Jamg‘arma: reja '+F.money(planned)+', ajratildi '+F.money(actual)+', qoldi '+F.money(planned-actual));}
    if(p.investment&&d===dueDay(p.day,m)&&l?.plan){const target=l.plan.targets?.['Investitsiya'];const planned=typeof target==='number'?target:Number(target?.limit||0);if(planned>0){const actual=l.transactions.filter(t=>t.kind==='expense'&&t.category==='Investitsiya').reduce((s,t)=>s+t.amount,0);if(planned>actual)lines.push('Investitsiya rejasi qoldig‘i: '+F.money(planned-actual)+' (yozuvlar bo‘yicha).');}else lines.push('Investitsiya rejangizni Kelajak bo‘limida tekshiring.');}
    if(p.debt&&l){const debt=F.debtMonth(l.debts,m);for(const x of debt.active){const day=dueDay(x.due_day||p.debtDay,m);if(x.outstanding>0&&(d===day||d===day-1))lines.push((d===day?'Bugun':'Ertaga')+' qarz to‘lovi: '+x.name+' — '+F.money(x.outstanding));}}
    if(p.daily&&l&&!l.transactions.some(t=>t.date===c.day))lines.push('Bugungi kirim va chiqimlaringizni yozib qo‘ying.');
    if(p.weekly&&weekday===1){const a=shift(c.day,-7),q=await db.execute({sql:"SELECT kind,SUM(amount) AS total FROM mn_transactions WHERE uid=? AND workspace_id=? AND day>=? AND day<? GROUP BY kind",args:[uid,wid,a,c.day]});const t=Object.fromEntries(q.rows.map(x=>[x.kind,Number(x.total)]));lines.push('O‘tgan 7 kun: kirim '+F.money(t.income||0)+', chiqim '+F.money(t.expense||0));}
    if(p.monthly&&d===1){const prev=shift(c.day,-1).slice(0,7),last=await financeApi.ledger(uid,wid,prev),cal=await financeApi.calendar(uid,wid,prev);lines.push('O‘tgan oy: kirim '+F.money(last.totals.income)+', chiqim '+F.money(last.totals.expense)+'. Kalendar bo‘yicha tasdiqlangan to‘lovlar '+cal.rules.filter(x=>x.paid).length+'/'+cal.rules.length+'. Me Mentor’da tahlilni ko‘ring.');}
    if(p.mentor&&(d===7||d===15||d===1)){const month=d===1?shift(c.day,-1).slice(0,7):m,report=await financeApi.ledger(uid,wid,month),advice=F.mentorCheckpoint(report,d===1?30:d);if(advice)lines.push(advice);}
    if(lines.length)await sendOnce(uid,wid,'daily:'+c.day,'🔔 Me Notes\n\n'+lines.join('\n\n')+'\n\nTasdiqlash va tahrirlash — Mini App ichida.');
   }catch{console.error('Finance reminder check failed');}}
   const purchases=await db.execute({sql:"SELECT p.* FROM mn_purchase_wait p JOIN mn_workspaces w ON w.id=p.workspace_id AND w.uid=p.uid WHERE p.status='pending' AND p.due_ms<=? AND NOT EXISTS(SELECT 1 FROM mn_workspace_archive a WHERE a.workspace_id=w.id) ORDER BY p.due_ms LIMIT 100",args:[now.getTime()]});
   for(const r of purchases.rows){try{const u=await db.execute({sql:"UPDATE mn_purchase_wait SET status='sent' WHERE id=? AND uid=? AND status='pending'",args:[r.id,r.uid]});if(u.rowsAffected){const ok=await sendOnce(String(r.uid),String(r.workspace_id),'purchase:'+r.id,'🕒 Xaridni o‘ylash muddati tugadi\n'+r.name+' — '+F.money(r.amount)+'\nHali ham xarid zarurmi? Qarorni o‘zingiz qabul qiling.');if(!ok)await db.execute({sql:"UPDATE mn_purchase_wait SET status='failed' WHERE id=? AND uid=? AND status='sent'",args:[r.id,r.uid]});}}catch{console.error('Finance purchase reminder failed');}}
  }catch{console.error('Finance reminder worker failed');}finally{running=false;}
 }
 setTimeout(cycle,5000).unref();setInterval(cycle,60000).unref();
}
module.exports={init,read,write,start,clean,clock,dueDay,shift};
