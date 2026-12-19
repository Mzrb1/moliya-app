'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {createClient}=require('@libsql/client');
const R=require('./balance-reconciliation.cjs');
const S=require('./savings-tracker.cjs');
const {makeFinanceApi}=require('./miniapp-api.cjs');
test('only integer amounts and separate directions',()=>{
 assert.equal(R.amount('0'),0);
 assert.equal(R.amount('900000'),900000);
 for(const x of ['-10','12.5','1e6','abc',''])assert.equal(R.amount(x),null);
 assert.deepEqual(R.difference(850000,600000),{expected:850000,actual:600000,delta:-250000,direction:'unknown_out'});
 assert.equal(R.difference(600000,850000).direction,'unknown_in');
});
test('daily and weekly reconciliation are atomic, isolated, carried forward, and do not alter income or expenses',async()=>{
 const db=createClient({url:':memory:'});
 try{
  await db.batch([
   'CREATE TABLE mn_users(uid TEXT PRIMARY KEY, active TEXT)',
   'CREATE TABLE mn_workspaces(id TEXT PRIMARY KEY,uid TEXT NOT NULL,kind TEXT NOT NULL,name TEXT NOT NULL,created TEXT NOT NULL)',
   'CREATE TABLE mn_transactions(id TEXT PRIMARY KEY,uid TEXT NOT NULL,workspace_id TEXT NOT NULL,update_id INTEGER NOT NULL UNIQUE,kind TEXT NOT NULL,category TEXT NOT NULL,amount INTEGER NOT NULL CHECK(amount>0),note TEXT,day TEXT NOT NULL,created TEXT NOT NULL)',
   'CREATE TABLE mn_budgets(workspace_id TEXT NOT NULL,month TEXT NOT NULL,category TEXT NOT NULL,limit_amount INTEGER NOT NULL CHECK(limit_amount>=0),PRIMARY KEY(workspace_id,month,category))',
   "INSERT INTO mn_users VALUES('u','w'),('v','x')",
   "INSERT INTO mn_workspaces VALUES('w','u','personal','A','2026-12-01'),('x','v','personal','B','2026-12-01')",
   "INSERT INTO mn_transactions VALUES('a','u','w',1,'income','Maosh',1000000,'','2026-12-01','2026-12-01'),('b','u','w',2,'expense','Transport',150000,'','2026-12-02','2026-12-02')"
  ],'write');
  const api=makeFinanceApi({db,botToken:'test',ensure:async()=>{}});await api.init();
  const args={uid:'u',wid:'w',day:'2026-12-19',openingQuery:S.openingQuery};
  const p=await R.preview(db,{...args,period:'daily',actual:600000});
  assert.equal(p.delta,-250000);
  assert.equal((await api.ledger('u','w','2026-12')).totals.closing_balance,850000);
  await assert.rejects(()=>R.confirm(db,{...args,uid:'v',wid:'x',id:p.id}));
  await R.confirm(db,{...args,id:p.id});
  assert.deepEqual(await R.confirm(db,{...args,id:p.id}),{already:true});
  const l=await api.ledger('u','w','2026-12');
  assert.equal(l.totals.closing_balance,600000);
  assert.equal(l.totals.income,1000000);
  assert.equal(l.totals.expense,150000);
  assert.equal(l.totals.unclassified_adjustment,-250000);
  assert.equal((await api.ledger('v','x','2026-12')).totals.closing_balance,0);
  const week=await R.preview(db,{...args,period:'weekly',actual:600000});
  assert.equal(week.delta,0);await R.confirm(db,{...args,id:week.id});
  const stale=await R.preview(db,{...args,period:'weekly',actual:500000});
  await db.execute("INSERT INTO mn_transactions VALUES('c','u','w',3,'expense','Transport',10000,'','2026-12-19','2026-12-19')");
  await assert.rejects(()=>R.confirm(db,{...args,id:stale.id}));
  const next=await api.ledger('u','w','2027-01');
  assert.equal(next.totals.opening_balance,590000);
  assert.equal(next.totals.income,0);
  await db.execute(S.openingWrite('u','w','2027-01',580000,100));
  assert.equal((await api.ledger('u','w','2027-01')).totals.opening_balance,580000);
  await db.execute("INSERT INTO mn_closed_months VALUES('w','u','2026-12','2026-12-20')");
  await assert.rejects(()=>R.preview(db,{...args,period:'daily',actual:1000}));
 }finally{db.close();}
});
