'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const F=require('../me-notes-sahifalab/finance-core.js');
const Debt=require('./debts.cjs');
const month='2026-12', row={id:'a',name:'Ali',principal:6000000,months:12,start_month:month,paid_before:0,paid_month:0};
const w={kind:'personal',categories:F.BASE.personal,transactions:[{kind:'income',amount:5000000,date:month+'-01',category:'Maosh'}],budgets:{}};
test('debt leaves protected wallets unchanged and reserves once',()=>{const old=F.salaryAllocation(w,month),p=F.salaryAllocation({...w,debts:[row]},month);for(const k of ['ehson','kelajak','oyin'])assert.equal(p[k],old[k]);assert.equal(p.qarz,500000);assert.equal(p.rozgor+p.biznes,old.rozgor+old.biznes-500000);assert.equal(p.buckets.reduce((s,[k])=>s+p[k],0),5000000);});
test('custom allocation and insufficient funds',()=>{const p=F.salaryAllocation({...w,allocation_rules:F.defaultAllocationRules(),debts:[{...row,principal:60000000}]},month);assert.equal(p.rozgor+p.biznes,0);assert.ok(p.debt.shortfall>0);});
test('overdue, partial and closed debt',()=>{assert.equal(F.debtMonth([{...row,paid_before:300000}], '2027-01').due,700000);assert.equal(F.debtMonth([{...row,paid_before:6000000}], '2027-01').active.length,0);assert.equal(F.debtMonth([{...row,paid_month:200000}],month).paid,200000);});
test('term bounds and natural input',()=>{assert.equal(F.debtMonths(6000000,0).months,24);assert.equal(F.debtMonths(1000,1000000).months,1);assert.equal(Debt.parse('Alidan 6 mln qarz oldim').amount,6000000);});

test('debt cash never increases salary allocation',()=>{const r=F.debtCash([{...row,paid_month:200000}],month);assert.deepEqual(r,{received:6000000,paid:200000});assert.equal(F.salaryAllocation({...w,debts:[row]},month).salary,5000000);});

test('1 and 2 month plans accepted; bounds 0 and 25 rejected',()=>{
 for(const months of [1,2,24])assert.equal(Debt.create('u','w',{name:'Ali',amount:50000,months},month,1000000).months,months);
 for(const months of [0,25,1.5])assert.throws(()=>Debt.create('u','w',{name:'Ali',amount:50000,months},month,1000000));
 assert.equal(F.debtMonth([{...row,principal:50000,months:1}],month).due,50000);
});
test('legacy 3-month constraint migrates atomically without losing debt or payments',async()=>{
 const {createClient}=require('@libsql/client');
 const db=createClient({url:':memory:'});
 await db.execute('CREATE TABLE mn_debts(id TEXT PRIMARY KEY,uid TEXT NOT NULL,workspace_id TEXT NOT NULL,name TEXT NOT NULL,principal INTEGER NOT NULL CHECK(principal>0),months INTEGER NOT NULL CHECK(months BETWEEN 3 AND 24),start_month TEXT NOT NULL)');
 await db.execute("INSERT INTO mn_debts VALUES('old','u','w','Ali',90000,3,'2026-12')");
 await db.execute('CREATE TABLE mn_debt_payments(id TEXT PRIMARY KEY,uid TEXT NOT NULL,workspace_id TEXT NOT NULL,debt_id TEXT NOT NULL,amount INTEGER NOT NULL CHECK(amount>0),month TEXT NOT NULL)');
 await db.execute({sql:'INSERT INTO mn_debt_payments(id,uid,workspace_id,debt_id,amount,month) VALUES(?,?,?,?,?,?)',args:['oldpay','u','w','old',10000,month]});
 await Debt.init(db);
 const migrated=(await db.execute("SELECT amount,waived,settled FROM mn_debt_payments WHERE id='oldpay'")).rows[0];
 assert.equal(migrated.amount,10000);assert.equal(migrated.waived,0);assert.equal(migrated.settled,0);
 await Debt.init(db);
 await db.execute(Debt.create('u','w',{name:'New',amount:50000,months:1},month,1000000).statement);
 await db.execute(Debt.create('u','w',{name:'Two',amount:50000,months:2},month,1000000).statement);
 const rows=await Debt.list(db,'u','w',month);
 assert.equal(rows.length,3);assert.equal(rows.find(r=>r.id==='old').paid_month,10000);
 await assert.rejects(()=>db.execute({sql:'INSERT INTO mn_debt_payments(id,uid,workspace_id,debt_id,amount,month) VALUES(?,?,?,?,?,?)',args:['over','u','w','old',100000,month]}));
 db.close();
});
