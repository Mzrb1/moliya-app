'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const Daily=require('./daily-balance.cjs'),Savings=require('./savings-tracker.cjs');
const F=require('../me-notes-sahifalab/finance-core.js');
// Use the production driver in CI; local offline tests use the real Node SQLite engine.
function client(){
 try{return require('@libsql/client').createClient({url:':memory:'});}catch(e){if(e.code!=='MODULE_NOT_FOUND')throw e;}
 const {DatabaseSync}=require('node:sqlite'),db=new DatabaseSync(':memory:');
 const execute=async input=>{
  const {sql,args=[]}=typeof input==='string'?{sql:input}:input;
  const stmt=db.prepare(sql);
  if(stmt.columns().length)return {rows:stmt.all(...args)};
  return {rows:[],rowsAffected:Number(stmt.run(...args).changes)};
 };
 return {execute,transaction:async()=>{db.exec('BEGIN IMMEDIATE');return {execute,commit:async()=>db.exec('COMMIT'),rollback:async()=>db.exec('ROLLBACK'),close:()=>{}};},batch:async list=>{db.exec('BEGIN');try{const rs=[];for(const q of list)rs.push(await execute(q));db.exec('COMMIT');return rs;}catch(e){db.exec('ROLLBACK');throw e;}},close:()=>db.close()};
}
const day=F.today(),month=day.slice(0,7),first=month+'-01';
const d=new Date(first+'T12:00:00Z');d.setUTCDate(0);const prior=d.toISOString().slice(0,10),pm=prior.slice(0,7);
async function fixture(){
 const db=client();
 await db.batch([
 'CREATE TABLE mn_workspaces(id TEXT PRIMARY KEY,uid TEXT)',
 'CREATE TABLE mn_processed_lists(update_id INTEGER PRIMARY KEY,uid TEXT,workspace_id TEXT,created TEXT)',
 'CREATE TABLE mn_workspace_archive(workspace_id TEXT)',
 'CREATE TABLE mn_closed_months(uid TEXT,workspace_id TEXT,month TEXT)',
 'CREATE TABLE mn_transactions(uid TEXT,workspace_id TEXT,kind TEXT,amount INTEGER,day TEXT)',
 'CREATE TABLE mn_debts(uid TEXT,workspace_id TEXT,debt_kind TEXT,principal INTEGER,start_month TEXT)',
 'CREATE TABLE mn_debt_payments(uid TEXT,workspace_id TEXT,amount INTEGER,month TEXT)',
 "INSERT INTO mn_workspaces VALUES('w','u'),('other','v'),('w2','u')",
 {sql:"INSERT INTO mn_transactions VALUES('u','w','income',1200000,?),('u','w','expense',200000,?),('u','w','expense',100000,?),('v','other','income',9000000,?)",args:[prior,prior,day,day]},
 {sql:"INSERT INTO mn_debts VALUES('u','w','new',500000,?),('u','w','bank',8000000,?),('u','w','new',300000,?)",args:[pm,month,month]},
 {sql:"INSERT INTO mn_debt_payments VALUES('u','w',100000,?),('u','w',200000,?)",args:[pm,month]}
 ],'write');
 await Savings.init(db);await Daily.init(db);return db;
}
test('daily snapshot includes previous month carry and debt cash, bank legacy is not income',async()=>{
 const db=await fixture();try{
 const r=await Daily.save(db,'u','w','920 000',101);
 assert.deepEqual(r,{day,actual:920000,expected:1400000,difference:-480000,update_id:101,adjusted:false});
 assert.equal((await db.execute('SELECT COUNT(*) AS n FROM mn_transactions')).rows[0].n,4);
 assert.equal((await Savings.openingInfo(db,'u','w',month,true)).net,1400000);
 }finally{db.close();}
});
test('newer daily check replaces same day, duplicate and stale update cannot overwrite',async()=>{
 const db=await fixture();try{
 await Daily.save(db,'u','w','920000',101);
 assert.equal(await Daily.save(db,'u','w','1',101),null);
 assert.equal(await Daily.save(db,'u','w','1',100),null);
 await db.execute({sql:"INSERT INTO mn_transactions VALUES('u','w','expense',480000,?)",args:[day]});
 const r=await Daily.save(db,'u','w','920000',102);assert.equal(r.difference,0);
 const h=await Daily.history(db,'u','w');assert.equal(h.length,1);assert.equal(h[0].difference,0);
 }finally{db.close();}
});
test('closed, archived and foreign workspaces cannot write or expose daily checks',async()=>{
 const db=await fixture();try{
 assert.equal(await Daily.save(db,'v','w','1',101),null);
 await Daily.save(db,'u','w','1',102);
 assert.deepEqual(await Daily.history(db,'v','w'),[]);
 assert.deepEqual(await Daily.history(db,'u','w2'),[]);
 await db.execute({sql:"INSERT INTO mn_closed_months VALUES('u','w',?)",args:[month]});
 assert.equal(await Daily.save(db,'u','w','2',103),null);
 await db.execute("INSERT INTO mn_workspace_archive VALUES('w')");
 assert.deepEqual(await Daily.history(db,'u','w'),[]);
 assert.equal(await Daily.save(db,'u','w','2',104),null);
 }finally{db.close();}
});
test('confirmed opening replaces older cash, but remains separate from ordinary income',async()=>{
 const db=await fixture();try{
 await db.execute(Savings.openingWrite('u','w',month,750000,91));
 const r=await Daily.save(db,'u','w','750000',101);assert.equal(r.expected,750000);
 assert.equal(r.difference,0);
 }finally{db.close();}
});
test('weekly window across month boundary, no cumulative double counting',async()=>{
 const db=await fixture();try{
 const cutoff='2026-12-03';const ago=n=>{const x=new Date(cutoff+'T12:00:00Z');x.setUTCDate(x.getUTCDate()-n);return x.toISOString().slice(0,10);};
 for(const n of [0,1,6,7])await db.execute({sql:"INSERT INTO mn_daily_balance_checks(uid,workspace_id,day,actual,expected,update_id) VALUES('u','w',?,900,1000,?)",args:[ago(n),100+n]});
 const rows=await Daily.history(db,'u','w',cutoff);assert.equal(rows.length,3);assert.equal(rows[0].difference,-100);assert.equal(rows[2].day,ago(6));assert.match(Daily.weekly(rows),/Farqlar qo‘shilmaydi/);
 }finally{db.close();}
});
test('balance input accepts zero and grouped amounts, rejects malformed and past capture',async()=>{
 assert.equal(Daily.messageDay(Date.parse('2026-12-31T19:00:00Z')/1000),'2027-01-01');assert.equal(Daily.messageDay(null),null);
 assert.equal(Daily.parseActual('0'),0);assert.equal(Daily.parseActual('920 000'),920000);
 for(const s of ['-1','1.5','abc','900 00','1e5',''])assert.equal(Daily.parseActual(s),null);
 const db=await fixture();try{await assert.rejects(()=>Daily.save(db,'u','w','1',100,prior));}finally{db.close();}
});
test('variable 12-month average times 80%, no mandatory savings for low income',()=>{
 const base={kind:'personal',allocation_enabled:true,categories:F.BASE.personal,budgets:{},debts:[],strategy:{month,budget80:true,mode:'variable',total:60000000,months:12,essential:500000,emergency:0,emergencyMonths:3}};
 const plan=income=>F.salaryAllocation({...base,transactions:[{kind:'income',amount:income,date:day,category:'Maosh',note:'oylik'}]},month);
 const high=plan(7000000);assert.equal(high.budgetSalary,4000000);assert.equal(high.reservePlan.planned,3000000);assert.equal(high.salary,7000000);
 const low=plan(3000000);assert.equal(low.reservePlan.planned,0);assert.equal(low.budgetSalary,3000000);
});

test('legacy daily observations survive additive migration and repeated initialization',async()=>{
 const db=client();
 try{
  await db.execute('CREATE TABLE mn_daily_balance_checks(uid TEXT NOT NULL,workspace_id TEXT NOT NULL,day TEXT NOT NULL,actual INTEGER NOT NULL CHECK(actual>=0),expected INTEGER NOT NULL,update_id INTEGER NOT NULL,PRIMARY KEY(uid,workspace_id,day))');
  await db.execute({sql:"INSERT INTO mn_daily_balance_checks VALUES('u','w',?,750000,800000,123)",args:[day]});
  await Daily.init(db);await Daily.init(db);
  const row=(await db.execute('SELECT * FROM mn_daily_balance_checks')).rows[0];
  assert.equal(row.actual,750000);assert.equal(row.expected,800000);assert.equal(row.update_id,123);
  assert.equal(row.adjustment_id,null);assert.equal(row.adjustment_amount,null);assert.equal(row.classified,0);
 }finally{db.close();}
});
