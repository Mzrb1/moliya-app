'use strict';
// An observation, not an income/expense or an adjustment of the opening balance.
const F=require('../me-notes-sahifalab/finance-core.js');
const Savings=require('./savings-tracker.cjs');
const TABLE='mn_daily_balance_checks';
async function init(db){
 await db.execute('CREATE TABLE IF NOT EXISTS '+TABLE+' (uid TEXT NOT NULL,workspace_id TEXT NOT NULL,day TEXT NOT NULL,actual INTEGER NOT NULL CHECK(actual>=0),expected INTEGER NOT NULL,update_id INTEGER NOT NULL,PRIMARY KEY(uid,workspace_id,day))');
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
 // One SQL statement: concurrent ledger writes cannot split the calculation and saving.
 const result=await db.execute({sql:'INSERT INTO '+TABLE+'(uid,workspace_id,day,actual,expected,update_id) SELECT ?,?,?,?,expected,? FROM ('+q.sql+') WHERE EXISTS(SELECT 1 FROM mn_workspaces WHERE uid=? AND id=? AND NOT EXISTS(SELECT 1 FROM mn_workspace_archive WHERE workspace_id=?)) AND NOT EXISTS(SELECT 1 FROM mn_closed_months WHERE uid=? AND workspace_id=? AND month=?) ON CONFLICT(uid,workspace_id,day) DO UPDATE SET actual=excluded.actual,expected=excluded.expected,update_id=excluded.update_id WHERE excluded.update_id>'+TABLE+'.update_id RETURNING day,actual,expected',args:[uid,wid,day,actual,updateId,...q.args,uid,wid,wid,uid,wid,day.slice(0,7)]});
 return describe(result.rows[0]);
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
 return '📌 '+x.day+' · Qoldiq tekshiruvi\nHisobiy: '+F.money(x.expected)+'\nHaqiqiy: '+F.money(x.actual)+'\n'+gapText(x)+'\nBu farq avtomatik xarajat yoki daromad qilinmadi. Unutilgan yozuvni odatdagidek kiriting va /kunlik orqali qayta tekshiring.';
}
function weekly(rows){
 if(!rows.length)return 'Oxirgi 7 kunda qoldiq tekshiruvi yo‘q. Masalan: /kunlik 920000';
 return '📅 Oxirgi 7 kun · '+rows.length+' kun tekshirildi\n'+rows.map(x=>x.day+' — '+F.money(x.actual)+' · farq '+(x.difference>0?'+':'')+F.money(x.difference)).join('\n')+'\n\nOxirgi qayd: '+gapText(rows[0])+'\nFarqlar qo‘shilmaydi: bir xil yozilmagan xarajat qayta sanalishi mumkin. Unutilgan xarajat yoki kirimni oddiy yozuv orqali tuzating, keyin bugungi qoldiqni qayta kiriting. Eski qaydlar o‘sha paytdagi holatni ko‘rsatadi.';
}
module.exports={init,parseActual,messageDay,describe,expectedQuery,save,history,receipt,weekly};
