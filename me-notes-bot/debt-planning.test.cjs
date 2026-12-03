'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const F=require('../me-notes-sahifalab/finance-core.js');
const Debt=require('./debts.cjs');
const month='2026-12', row={id:'a',name:'Ali',principal:6000000,months:12,start_month:month,paid_before:0,paid_month:0};
const w={kind:'personal',categories:F.BASE.personal,transactions:[{kind:'income',amount:5000000,date:month+'-01',category:'Maosh'}],budgets:{}};
test('debt leaves protected wallets unchanged and reserves once',()=>{const old=F.salaryAllocation(w,month),p=F.salaryAllocation({...w,debts:[row]},month);for(const k of ['ehson','kelajak','oyin'])assert.equal(p[k],old[k]);assert.equal(p.qarz,500000);assert.equal(p.rozgor+p.biznes,old.rozgor+old.biznes-500000);assert.equal(p.buckets.reduce((s,[k])=>s+p[k],0),5000000);});
test('custom allocation and insufficient funds',()=>{const p=F.salaryAllocation({...w,allocation_rules:F.defaultAllocationRules(),debts:[{...row,principal:60000000}]},month);assert.equal(p.rozgor+p.biznes,0);assert.ok(p.debt.shortfall>0);});
test('overdue, partial and closed debt',()=>{assert.equal(F.debtMonth([{...row,paid_before:300000}], '2027-01').due,700000);assert.equal(F.debtMonth([{...row,paid_before:6000000}], '2027-01').active.length,0);assert.equal(F.debtMonth([{...row,paid_month:200000}],month).paid,200000);});
test('term bounds and natural input',()=>{assert.equal(F.debtMonths(6000000,0).months,24);assert.equal(F.debtMonths(1000,1000000).months,3);assert.equal(Debt.parse('Alidan 6 mln qarz oldim').amount,6000000);});

test('debt cash never increases salary allocation',()=>{const r=F.debtCash([{...row,paid_month:200000}],month);assert.deepEqual(r,{received:6000000,paid:200000});assert.equal(F.salaryAllocation({...w,debts:[row]},month).salary,5000000);});
