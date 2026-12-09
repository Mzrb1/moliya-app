'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {createClient}=require('@libsql/client');
const F=require('../me-notes-sahifalab/finance-core.js');
const {makeFinanceApi}=require('./miniapp-api.cjs');
const uid='user1',wid='workspace1';
test('real SQLite rollover preserves old balance without creating income and isolates accounts',async()=>{
 const db=createClient({url:':memory:'});
 try{
 await db.batch([
 'CREATE TABLE mn_users(uid TEXT PRIMARY KEY, active TEXT)',
 'CREATE TABLE mn_workspaces(id TEXT PRIMARY KEY,uid TEXT NOT NULL,kind TEXT NOT NULL,name TEXT NOT NULL,created TEXT NOT NULL)',
 'CREATE TABLE mn_transactions(id TEXT PRIMARY KEY,uid TEXT NOT NULL,workspace_id TEXT NOT NULL,update_id INTEGER NOT NULL UNIQUE,kind TEXT NOT NULL,category TEXT NOT NULL,amount INTEGER NOT NULL CHECK(amount>0),note TEXT,day TEXT NOT NULL,created TEXT NOT NULL)',
 'CREATE TABLE mn_budgets(workspace_id TEXT NOT NULL,month TEXT NOT NULL,category TEXT NOT NULL,limit_amount INTEGER NOT NULL CHECK(limit_amount>=0),PRIMARY KEY(workspace_id,month,category))',
 {sql:'INSERT INTO mn_users VALUES(?,?)',args:[uid,wid]},
 {sql:'INSERT INTO mn_users VALUES(?,?)',args:['other','workspace2']},
 {sql:'INSERT INTO mn_workspaces VALUES(?,?,?,?,?)',args:[wid,uid,'personal','Shaxsiy','2026-10-01']},
 {sql:'INSERT INTO mn_workspaces VALUES(?,?,?,?,?)',args:['workspace2','other','personal','Begona','2026-10-01']},
 {sql:'INSERT INTO mn_budgets VALUES(?,?,?,?)',args:[wid,'2026-10','Transport',100000]}
 ],'write');
 const api=makeFinanceApi({db,botToken:'test',ensure:async()=>{}});await api.init();
 const entries=[
 [uid,wid,'2026-11-01','income',5000000,'Maosh'],
 [uid,wid,'2026-11-20','expense',3800000,'Transport'],
 [uid,wid,'2026-12-02','expense',100000,'Transport'],
 ['other','workspace2','2026-11-01','income',9999999,'Maosh']
 ];
 for(const [i,[u,w,day,kind,amount,category]] of entries.entries())await db.execute({sql:'INSERT INTO mn_transactions VALUES(?,?,?,?,?,?,?,?,?,?)',args:['row-'+i,u,w,100+i,kind,category,amount,'',day,day]});
 const nov=await api.ledger(uid,wid,'2026-11'),dec=await api.ledger(uid,wid,'2026-12');
 assert.equal(nov.totals.opening_balance,0);assert.equal(nov.totals.closing_balance,1200000);
 assert.equal(dec.totals.opening_balance,1200000);assert.equal(dec.totals.income,0);
 assert.equal(dec.totals.expense,100000);assert.equal(dec.totals.closing_balance,1100000);assert.equal(dec.plan,null);
 const history=await api.monthHistory(uid,wid);
 assert.ok(history.some(r=>r.month==='2026-10'));assert.ok(history.some(r=>r.month===F.today().slice(0,7)));
 await assert.rejects(()=>api.ledger('other',wid,'2026-12'));
 const count=await db.execute('SELECT COUNT(*) AS n FROM mn_transactions');assert.equal(Number(count.rows[0].n),4);
 }finally{db.close();}
});
