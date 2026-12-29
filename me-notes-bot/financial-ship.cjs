'use strict';
// Read-only presentation of ME Notes data. No ledger/strategy/debt writes.
const F=require('../me-notes-sahifalab/finance-core.js');
const Daily=require('./daily-balance.cjs');
const STAGES=[
 {title:'Bo‘ron',reason:'Tasdiqlangan yozuvlarda xarajat va qarz to‘lovlari kirimdan oshgan yoki kalendarda muddati o‘tgan to‘lov tasdiqlanmagan.',advice:'To‘lovlar va yozuvlarni tekshirib, eng zarur xarajatlarni ustuvor qiling.'},
 {title:'To‘lqinlar',reason:'Qayd etilgan kirimdan xarajatlar va qarz to‘lovlari ayirilganda farq manfiy emas, lekin zaxira yoki jamg‘arma hali yetarli emas.',advice:'Imkoningizga qarab kichik zaxira yarating.'},
 {title:'Tinch suv',reason:'Zaxira va tasdiqlangan jamg‘arma bor. Rejadagi to‘liq zaxira yoki xarajat qoplovi hali bajarilmagan.',advice:'Zaxira va to‘lovlar rejasini davom ettiring.'},
 {title:'Barqaror suzish',reason:'Tasdiqlangan yozuvlar va amaldagi reja bo‘yicha zaxira maqsadi, jamg‘arma va to‘lov qoplovi mos.',advice:'Rejangizni muntazam tekshirib boring.'},
 {title:'Yangi ufq',reason:'Barqaror suzish shartlari bajarilgan va foydalanuvchi maqsad yo‘lida pul yig‘ganini qayd etgan.',advice:'Keyingi maqsadni rejalashtiring; natija o‘zgarishi mumkin.'}
];
const unknown=reason=>({stage:null,title:'Aniqlashtirish kerak',reason,advice:'Bu holatga yakuniy baho berilmaydi. Hisoblarni tasdiqlang.'});
const n=x=>typeof x==='number'&&Number.isSafeInteger(x)&&x>=0;
function assess({ledger,calendar,check,savingsConfirmed,day}){
 const month=day.slice(0,7);
 if(ledger?.month!==month||ledger.closed_at||ledger.workspace?.kind==='business')return unknown('Hozirgi shaxsiy yoki oilaviy hisob uchun baholash mavjud.');
 const t=ledger.totals||{},cash=ledger.debt_cash||{},rows=ledger.transactions||[];
 if(!rows.length||rows.some(x=>x.date>day||!F.validDay(x.date)||!n(x.amount)||x.amount===0||!['income','expense'].includes(x.kind)))return unknown('Joriy oy yozuvlarini tekshiring.');
 if(Number(day.slice(8))<7||new Set(rows.map(x=>x.date)).size<2||Date.parse(day)-Date.parse(rows.map(x=>x.date).sort()[0])<6*86400000)return unknown('Kamida 7 kunlik davr va ikki faol kun yozuvi kerak.');
 if(![t.income,t.expense,cash.paid,cash.received].every(n)||!Number.isSafeInteger(t.closing_balance))return unknown('Hisobiy qoldiq hali aniqlanmagan.');
 if(ledger.opening_confirmation?.has_history&&typeof ledger.opening_confirmation.confirmed!=='number')return unknown('Oy boshidagi qoldiqni tasdiqlang.');
 if(!check||check.day!==day||!n(check.actual)||check.actual!==check.expected||check.expected!==t.closing_balance)return unknown('Botda bugungi haqiqiy qoldiqni /kunlik orqali tekshiring. Hisobiy va haqiqiy qoldiq teng bo‘lishi kerak.');
 if(!Array.isArray(calendar?.rules)||!Array.isArray(ledger.debts))return unknown('Majburiy to‘lovlar ma’lumotlari yuklanmagan.');
 // Use the existing scheduled debt calculation; receipts are never taken as earned income.
 const debts=F.debtMonth(ledger.debts,month);
 if(![debts.due,debts.paid,debts.outstanding].every(n))return unknown('Qarz jadvalini tekshiring.');
 const date=Number(day.slice(8)),last=new Date(Date.UTC(+month.slice(0,4),+month.slice(5,7),0)).getUTCDate();
 const pending=calendar.rules.filter(x=>!x.paid);
 if(pending.some(x=>!n(x.amount)||!Number.isInteger(x.day)||x.day<1||x.day>last))return unknown('Kalendar to‘lovlarini tekshiring.');
 const overdue=pending.some(x=>x.day<date)||debts.active.some(x=>x.outstanding>0&&Number.isInteger(x.due_day)&&x.due_day>=1&&Math.min(x.due_day,last)<date);
 const actualFlow=t.income-t.expense-cash.paid;
 if(!Number.isSafeInteger(actualFlow))return unknown('Kirim va to‘lov chegarasini tekshiring.');
 if(overdue||actualFlow<0)return {stage:0,...STAGES[0]};
 if(debts.active.some(x=>x.outstanding>0&&(!Number.isInteger(x.due_day)||x.due_day<1||x.due_day>31)))return unknown('Qarzlarning to‘lov sanasi noma’lum. Qarz rejasini tekshiring.');
 const plan=ledger.strategy;
 if(!plan||plan.month!==month||!n(plan.essential)||plan.essential<=0||!n(plan.emergency)||![3,6].includes(plan.emergencyMonths))return unknown('Moliyaviy poydevorda shu oy uchun zarur xarajat va haqiqiy zaxirani tasdiqlang.');
 if(!n(savingsConfirmed))return unknown('Kelajak bo‘limidagi shu oy haqiqiy jamg‘armangizni tasdiqlang (0 ham mumkin).');
 const reserveTarget=plan.essential*plan.emergencyMonths;
 const unpaidCalendar=pending.reduce((sum,x)=>sum+x.amount,0);
 // A positive stage is deliberately conservative: no double credit from borrowing,
 // no claim that calendar spending is paid unless marked. This is coverage, not a cash ledger.
 const coverage=Math.max(t.expense,plan.essential)+cash.paid+debts.outstanding+unpaidCalendar+savingsConfirmed,unpaid=debts.outstanding+unpaidCalendar;
 const covered=t.income>=coverage;
 const safeCash=check.actual>=unpaid;
 if(![reserveTarget,unpaidCalendar,coverage,unpaid].every(n)||savingsConfirmed>actualFlow)return unknown('Jamg‘arma tasdiqlangan kirim va to‘lovlar farqi bilan mos emas. Qiymatlarni tekshiring.');
 if(!plan.emergency||!savingsConfirmed||!actualFlow)return {stage:1,...STAGES[1]};
 if(plan.emergency<reserveTarget||!covered||!safeCash)return {stage:2,...STAGES[2]};
 const goal=(ledger.savings_goals||[]).some(g=>n(g.saved)&&n(g.target)&&g.target>0&&g.saved>0);
 const stage=goal?4:3;return {stage,...STAGES[stage]};
}
function caption(stage,previous=null,example=false){
 if(!Number.isInteger(stage)||stage<0||stage>4)throw Error('Bosqich noto‘g‘ri');
 const q=STAGES[stage];
 if(example)return '🚢 ME Notes · SINOV GIF\n'+q.title+'\nBu namunaviy xabar, moliyaviy holatingizga baho emas.';
 const heading=previous!==null&&stage<previous?'Yo‘nalishni qayta tekshiramiz':stage===0?'Keling, yo‘lni tekshiramiz':'Yangi bosqich: '+q.title;
 return '🚢 ME Notes · '+heading+'\n'+q.title+'\n'+q.reason+'\n'+q.advice+'\nFaqat tasdiqlangan ME Notes yozuvlari bo‘yicha.';
}
async function init(db){
 await db.batch([
  'CREATE TABLE IF NOT EXISTS mn_ship_state(uid TEXT NOT NULL,workspace_id TEXT NOT NULL,enabled INTEGER NOT NULL CHECK(enabled IN (0,1)),month TEXT,stage INTEGER,revision INTEGER NOT NULL DEFAULT 0,checked_at INTEGER NOT NULL DEFAULT 0,PRIMARY KEY(uid,workspace_id))',
  'CREATE TABLE IF NOT EXISTS mn_ship_samples(uid TEXT NOT NULL,day TEXT NOT NULL,stage INTEGER NOT NULL,PRIMARY KEY(uid,day,stage))'
 ],'write');
}
async function status(db,uid,wid){
 const r=await db.execute({sql:'SELECT enabled FROM mn_ship_state WHERE uid=? AND workspace_id=?',args:[uid,wid]});return Number(r.rows[0]?.enabled)===1;
}
async function setEnabled(db,uid,wid,enabled,assessment,month){
 const stage=enabled&&Number.isInteger(assessment?.stage)?assessment.stage:null;
 // Enrollment is explicit. Repeated enabling does not reset the comparison baseline.
 await db.execute({sql:'INSERT INTO mn_ship_state(uid,workspace_id,enabled,month,stage,revision,checked_at) SELECT ?,?,?,?,?,1,0 WHERE EXISTS(SELECT 1 FROM mn_workspaces w WHERE w.uid=? AND w.id=? AND NOT EXISTS(SELECT 1 FROM mn_workspace_archive a WHERE a.workspace_id=w.id)) ON CONFLICT(uid,workspace_id) DO UPDATE SET enabled=excluded.enabled,month=excluded.month,stage=excluded.stage,revision=mn_ship_state.revision+1,checked_at=0 WHERE mn_ship_state.enabled<>excluded.enabled',args:[uid,wid,enabled?1:0,month,stage,uid,wid]});
 return status(db,uid,wid);
}
async function load(db,financeApi,uid,wid,month,day=F.today()){
 if(month!==day.slice(0,7))return unknown('Kema faqat joriy oy uchun baholanadi.');
 const l=await financeApi.ledger(uid,wid,month);
 const [checks,calendar,savings]=await Promise.all([Daily.history(db,uid,wid,day),financeApi.calendar(uid,wid,month),db.execute({sql:'SELECT amount FROM mn_savings_confirmations WHERE uid=? AND workspace_id=? AND month=?',args:[uid,wid,month]})]);
 return assess({ledger:l,calendar,check:checks.find(x=>x.day===day),savingsConfirmed:savings.rows.length?Number(savings.rows[0].amount):null,day});
}
async function sample(db,uid,stage,send,day=F.today()){
 if(!Number.isInteger(stage)||stage<0||stage>4)throw Error('Sinov bosqichi noto‘g‘ri');
 // At most one explicitly requested example per stage, per user and local day.
 const q=await db.execute({sql:'INSERT OR IGNORE INTO mn_ship_samples(uid,day,stage) SELECT ?,?,? WHERE EXISTS(SELECT 1 FROM mn_users WHERE uid=?)',args:[uid,day,stage,uid]});
 if(!q.rowsAffected)return {already:true};
 try{await send(uid,stage,caption(stage,null,true));return {sent:true};}
 catch{ return {sent:false,error:'Telegram yetkazilishi tasdiqlanmadi. Takroriy xabar yuborilmadi.'};}
}
async function checkOne(db,row,assessment,month,send,now=Date.now()){
 const old=Number.isInteger(row.stage)?row.stage:row.stage===null?null:Number(row.stage);
 const next=Number.isInteger(assessment?.stage)?assessment.stage:null;
 const sameMonth=row.month===month;
 const stage=next===null?(sameMonth?old:null):next;
 const changed=sameMonth&&Number.isInteger(old)&&next!==null&&next!==old;
 // Claim the revision before a Telegram send. No duplicate even on concurrent workers.
 const q=await db.execute({sql:'UPDATE mn_ship_state SET month=?,stage=?,checked_at=?,revision=revision+1 WHERE uid=? AND workspace_id=? AND enabled=1 AND revision=? AND EXISTS(SELECT 1 FROM mn_workspaces w WHERE w.uid=mn_ship_state.uid AND w.id=mn_ship_state.workspace_id AND NOT EXISTS(SELECT 1 FROM mn_workspace_archive a WHERE a.workspace_id=w.id))',args:[month,stage,now,String(row.uid),String(row.workspace_id),Number(row.revision)]});
 if(!q.rowsAffected||!changed)return false;
 const alive=await db.execute({sql:'SELECT 1 FROM mn_ship_state s JOIN mn_workspaces w ON w.id=s.workspace_id AND w.uid=s.uid WHERE s.uid=? AND s.workspace_id=? AND s.enabled=1 AND s.revision=? AND NOT EXISTS(SELECT 1 FROM mn_workspace_archive a WHERE a.workspace_id=w.id)',args:[String(row.uid),String(row.workspace_id),Number(row.revision)+1]});
 if(!alive.rows.length)return false;
 try{await send(String(row.uid),next,caption(next,old));return true;}catch{console.error('Ship GIF delivery unconfirmed');return false;}
}
async function observe(db,financeApi,uid,wid,send,day=F.today()){
 if(typeof send!=='function')return false;
 const q=await db.execute({sql:'SELECT s.* FROM mn_ship_state s JOIN mn_workspaces w ON w.id=s.workspace_id AND w.uid=s.uid WHERE s.uid=? AND s.workspace_id=? AND s.enabled=1 AND NOT EXISTS(SELECT 1 FROM mn_workspace_archive a WHERE a.workspace_id=w.id)',args:[uid,wid]});
 if(!q.rows.length)return false;
 const month=day.slice(0,7),assessment=await load(db,financeApi,uid,wid,month,day);
 return checkOne(db,q.rows[0],assessment,month,send);
}
function start({db,financeApi,send}){
 let running=false;
 async function cycle(){
  if(running)return;running=true;
  try{
   const day=F.today(),month=day.slice(0,7),now=Date.now();
   const q=await db.execute({sql:'SELECT s.* FROM mn_ship_state s JOIN mn_workspaces w ON w.id=s.workspace_id AND w.uid=s.uid WHERE s.enabled=1 AND s.checked_at<=? AND NOT EXISTS(SELECT 1 FROM mn_workspace_archive a WHERE a.workspace_id=w.id) ORDER BY s.checked_at LIMIT 20',args:[now-300000]});
   for(const row of q.rows){
    let a;try{a=await load(db,financeApi,String(row.uid),String(row.workspace_id),month,day);}catch{a=null;console.error('Ship assessment unavailable');}
    try{await checkOne(db,row,a,month,send,now);}catch{console.error('Ship check failed');}
   }
   await db.execute({sql:'DELETE FROM mn_ship_samples WHERE day<?',args:[day.slice(0,7)+'-01']});
  }catch{console.error('Ship worker failed');}finally{running=false;}
 }
 const t=setTimeout(cycle,10000);t.unref();const i=setInterval(cycle,60000);i.unref();return cycle;
}
module.exports={STAGES,unknown,assess,caption,init,status,setEnabled,load,sample,checkOne,observe,start};
