'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {createClient}=require('@libsql/client');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const F=require('../me-notes-sahifalab/finance-core.js');
const Daily=require('./daily-balance.cjs'),Debt=require('./debts.cjs'),Savings=require('./savings-tracker.cjs');
const {makeFinanceApi}=require('./miniapp-api.cjs');
const backup=require('./automatic-backup.cjs'),{restoreMissing}=require('./backup-recovery.cjs'),{erase,CONFIRM}=require('./account-erasure.cjs');
const day=F.today(),month=day.slice(0,7);
const owner={uid:'111',wid:'ws-111'};
const nextMonth=m=>{const d=new Date(m+'-01T12:00:00Z');d.setUTCMonth(d.getUTCMonth()+1);return d.toISOString().slice(0,7);};
async function fixture(t){
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'me-notes-test-'));
 const db=createClient({url:'file:'+path.join(dir,'test.sqlite')});t.after(()=>{db.close();fs.rmSync(dir,{recursive:true,force:true});});
 await db.batch([
  'CREATE TABLE mn_users(uid TEXT PRIMARY KEY,active TEXT)',
  'CREATE TABLE mn_workspaces(id TEXT PRIMARY KEY,uid TEXT NOT NULL,kind TEXT NOT NULL,name TEXT NOT NULL,created TEXT NOT NULL)',
  'CREATE TABLE mn_transactions(id TEXT PRIMARY KEY,uid TEXT NOT NULL,workspace_id TEXT NOT NULL,update_id INTEGER NOT NULL UNIQUE,kind TEXT NOT NULL,category TEXT NOT NULL,amount INTEGER NOT NULL CHECK(amount>0),note TEXT,day TEXT NOT NULL,created TEXT NOT NULL)',
  'CREATE TABLE mn_budgets(workspace_id TEXT NOT NULL,month TEXT NOT NULL,category TEXT NOT NULL,limit_amount INTEGER NOT NULL,PRIMARY KEY(workspace_id,month,category))',
  'CREATE TABLE mn_processed_lists(update_id INTEGER PRIMARY KEY,uid TEXT NOT NULL,workspace_id TEXT NOT NULL,created TEXT NOT NULL)',
  "INSERT INTO mn_users VALUES('111','ws-111'),('222','ws-222')",
  "INSERT INTO mn_workspaces VALUES('ws-111','111','personal','Test','2026-11-12'),('ws-222','222','personal','Other','2026-11-12')"
 ],'write');
 const api=makeFinanceApi({db,botToken:'FAKE_TEST_ONLY',ensure:async()=>{}});
 await api.init();
 await db.execute(Savings.openingWrite(owner.uid,owner.wid,month,1000000,1));
 return {db,api};
}
async function entry(db,id,kind,n,date=day){
 await db.execute({sql:'INSERT INTO mn_transactions VALUES(?,?,?,?,?,?,?,?,?,?)',args:['test'+id,owner.uid,owner.wid,id,kind,'Boshqa',n,kind,date,date]});
}
async function bank(db,name,amount,monthly,months){
 const d=Debt.create(owner.uid,owner.wid,{name,amount,months,debt_kind:'bank',monthly_due:monthly,due_day:20},month,0);
 await db.execute(d.statement);return d.id;
}
test('Daily snapshot never creates income or expense; current debt cash and future entries handled',async t=>{
 const {db,api}=await fixture(t);
 await entry(db,2,'income',200000);await entry(db,3,'expense',100000);
 const b=await bank(db,'Kredit',300000,100000,3);
 await db.execute(Debt.payment(owner.uid,owner.wid,{debt_id:b,amount:100000},month));
 const future=new Date(day+'T12:00:00Z');future.setUTCDate(future.getUTCDate()+1);
 await entry(db,4,'income',999999,future.toISOString().slice(0,10));
 let r=await Daily.snapshot(db,{...owner,actual:930000,updateId:10});
 assert.equal(r.expected,1000000);assert.equal(r.actual,930000);
 assert.equal((await api.ledger(owner.uid,owner.wid,month)).transactions.filter(x=>x.date===day).length,2);
 assert.equal((await Daily.snapshot(db,{...owner,actual:10,updateId:9})).actual,930000);
 assert.equal(await Daily.get(db,'222',owner.wid,day),null);
 await assert.rejects(()=>Daily.snapshot(db,{uid:'222',wid:owner.wid,actual:0,updateId:11}));
});
test('Confirm requires exact live shortfall; one expense once and weekly correction edits rather than adds',async t=>{
 const {db}=await fixture(t);
 await Daily.snapshot(db,{...owner,actual:930000,updateId:10});
 await assert.rejects(()=>Daily.confirm(db,{...owner,missing:90000,updateId:11,category:'Boshqa'}));
 const r=await Daily.confirm(db,{...owner,missing:70000,updateId:12,category:'Boshqa'});
 assert.equal(await Daily.expected(db,owner.uid,owner.wid,day),930000);
 assert.equal((await Daily.confirm(db,{...owner,missing:70000,updateId:12,category:'Boshqa'})).already,true);
 await assert.rejects(()=>Daily.confirm(db,{...owner,missing:70000,updateId:13,category:'Boshqa'}));
 // A forgotten taxi expense is entered later; replace the placeholder portion.
 await entry(db,14,'expense',30000);
 await Daily.correct(db,{...owner,day,actualAmount:40000,category:'Oziq-ovqat',updateId:15});
 const rows=await Daily.weekly(db,owner.uid,owner.wid);
 assert.equal(rows.length,1);assert.equal(rows[0].adjustment_id,r.id);assert.equal(rows[0].adjusted,40000);
 assert.equal(rows[0].adjusted_category,'Oziq-ovqat');assert.equal(await Daily.expected(db,owner.uid,owner.wid,day),930000);
 assert.equal((await db.execute('SELECT COUNT(*) n FROM mn_transactions')).rows[0].n,2);
 await assert.rejects(()=>Daily.correct(db,{uid:'222',wid:owner.wid,day,actualAmount:1,category:'Boshqa',updateId:16}));
 await Daily.correct(db,{...owner,day,actualAmount:0,updateId:17});
 assert.equal((await Daily.weekly(db,owner.uid,owner.wid))[0].adjusted,null);
 assert.equal((await db.execute('SELECT COUNT(*) n FROM mn_transactions')).rows[0].n,1);
});
test('A missing entry recorded before confirmation prevents double counting; positive differences never create income',async t=>{
 const {db}=await fixture(t);
 await Daily.snapshot(db,{...owner,actual:930000,updateId:10});
 await entry(db,11,'expense',70000);
 await assert.rejects(()=>Daily.confirm(db,{...owner,missing:70000,updateId:12,category:'Boshqa'}),/o‘zgargan/);
 await Daily.snapshot(db,{...owner,actual:950000,updateId:13});
 await assert.rejects(()=>Daily.confirm(db,{...owner,missing:30000,updateId:14,category:'Boshqa'}));
 assert.equal((await db.execute('SELECT COUNT(*) n FROM mn_transactions')).rows[0].n,1);
});
test('Closed or archived accounts cannot change snapshots or settlement',async t=>{
 const {db}=await fixture(t);
 const id=await bank(db,'Kredit',300000,100000,3);
 await db.execute({sql:'INSERT INTO mn_closed_months VALUES(?,?,?,?)',args:[owner.wid,owner.uid,month,day]});
 await assert.rejects(()=>Daily.snapshot(db,{...owner,actual:0,updateId:10}));
 await assert.rejects(()=>Debt.settleBank(db,{...owner,id,cash:200000,expectedRemaining:300000,updateId:11}));
});
test('Synthetic bank schedules: accurate payoff total and waived amount, no extra cash deduction',async t=>{
 const {db,api}=await fixture(t);
 const rows=[[600000,200000,3,480000],[780000,130000,6,580000],[400000,80000,5,300000],[750000,150000,5,550000],[1080000,120000,9,790000],[2800000,280000,10,2000000]];
 let cash=0,saving=0,total=0,i=100;
 for(const [balance,monthly,months,paid] of rows){
  const id=await bank(db,'Bank '+i,balance,monthly,months);
  const quote=await Debt.settlementQuote(db,{...owner,id,cash:paid,month});
  assert.equal(quote.saving,balance-paid);cash+=quote.cash;saving+=quote.saving;total+=quote.remaining;
  await assert.rejects(()=>Debt.settleBank(db,{...owner,id,cash:paid,expectedRemaining:balance-1,updateId:i}));
  const r=await Debt.settleBank(db,{...owner,id,cash:paid,expectedRemaining:balance,updateId:i});
  assert.equal(r.saving,balance-paid);
  assert.equal((await Debt.settleBank(db,{...owner,id,cash:paid,expectedRemaining:balance,updateId:i})).already,true);
  await assert.rejects(()=>Debt.settleBank(db,{...owner,id,cash:paid,expectedRemaining:balance,updateId:i+1000}));
  i++;
 }
 assert.equal(total,6410000);assert.equal(cash,4700000);assert.equal(saving,1710000);
 const ledger=await api.ledger(owner.uid,owner.wid,month);
 assert.equal(ledger.debt_cash.paid,cash);assert.equal(ledger.totals.closing_balance,1000000-cash);
 assert.equal(ledger.totals.expense,0);assert.equal(F.debtMonth(ledger.debts,month).active.every(d=>d.remaining===0),true);
 assert.equal(F.debtMonth(await Debt.list(db,owner.uid,owner.wid,nextMonth(month)),nextMonth(month)).active.length,0);
});
test('Payoff is bank only, owned, and opening the payment again restores contractual balance',async t=>{
 const {db}=await fixture(t);
 const id=await bank(db,'Bank',300000,100000,3);
 await assert.rejects(()=>Debt.settlementQuote(db,{uid:'222',wid:owner.wid,id,cash:250000,month}));
 await db.execute(Debt.payment(owner.uid,owner.wid,{debt_id:id,amount:100000},month));
 await Debt.settleBank(db,{...owner,id,cash:150000,expectedRemaining:200000,updateId:10});
 const r=(await Debt.list(db,owner.uid,owner.wid,month))[0];
 assert.equal(r.paid_month,250000);assert.equal(r.waived_month,50000);
 const ordinary=r.payments.find(p=>!p.settled),settlement=r.payments.find(p=>p.settled);
 await assert.rejects(()=>Debt.correction(db,owner.uid,owner.wid,{target_id:ordinary.id,target_type:'payment',mode:'delete'},month));
 await db.execute(await Debt.correction(db,owner.uid,owner.wid,{target_id:settlement.id,target_type:'payment',mode:'delete'},month));
 assert.equal(F.debtMonth(await Debt.list(db,owner.uid,owner.wid,month),month).active[0].remaining,200000);
});
test('Backup preserves snapshot and discounts; account erasure removes sensitive snapshots',async t=>{
 const {db}=await fixture(t);const key=Buffer.alloc(32,7);
 await Daily.snapshot(db,{...owner,actual:900000,updateId:10});
 await Daily.confirm(db,{...owner,missing:100000,updateId:11,category:'Boshqa'});
 const id=await bank(db,'Bank',300000,100000,3);
 await Debt.settleBank(db,{...owner,id,cash:250000,expectedRemaining:300000,updateId:12});
 const created=await backup.create(db,owner.uid,{key});
 const payload=await backup.exportBackup(db,owner.uid,created.day,{key});
 assert.equal(payload.tables.mn_daily_checks[0].actual,900000);
 assert.equal(payload.tables.mn_debt_payments[0].waived,50000);
 await db.execute('DELETE FROM mn_daily_checks');await db.execute('DELETE FROM mn_debt_payments');
 await restoreMissing(db,owner.uid,created.day,{confirm:'TIKLA'},{key});
 assert.equal((await Daily.get(db,owner.uid,owner.wid,day)).adjusted,100000);
 assert.equal((await Debt.list(db,owner.uid,owner.wid,month))[0].waived_month,50000);
 await erase(db,owner.uid,{confirm:CONFIRM,telegram_id:owner.uid,workspace_count:1});
 assert.equal((await db.execute('SELECT COUNT(*) n FROM mn_daily_checks')).rows[0].n,0);
 assert.equal((await db.execute('SELECT COUNT(*) n FROM mn_debt_payments')).rows[0].n,0);
});
