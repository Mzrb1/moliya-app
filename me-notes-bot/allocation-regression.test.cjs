'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const F=require('../me-notes-sahifalab/finance-core.js');
function sample(){
 const w={kind:'personal',categories:F.BASE.personal,transactions:[],budgets:{}};
 for(const [raw,date] of [['3560000 oylik','2026-11-01'],['1900000 avans','2026-11-10'],['+540000 kichik ish','2026-11-25'],['25 ming taksi','2026-11-26'],['+500000','2026-12-01']]){
  const t=F.parseFast(raw,w.kind);assert.ok(t);
  w.transactions.push({...t,date,category:F.categoryFor(w,t.kind,t.note)});
 }
 return w;
}
test('all income in the selected month is allocated; expenses and other months are excluded',()=>{
 const w=sample(),p=F.salaryAllocation(w,'2026-11');
 assert.equal(p.salary,6000000);assert.equal(p.sourceCount,3);
 assert.equal(p.buckets.reduce((s,[k])=>s+p[k],0),p.salary);
 assert.equal(p.walletUsage.rozgor.spent,25000);
 assert.equal(F.salaryAllocation(w,'2026-12').salary,500000);
});
test('custom allocation can add and remove buckets and uses designated savings',()=>{
 const w=sample();w.allocation_rules={buckets:[{id:'custom_a',label:'Zaxira',bps:2000},{id:'rozgor',label:'Uy',bps:8000}],savings:'custom_a',mapping:{Transport:'rozgor'}};
 const p=F.salaryAllocation(w,'2026-11');
 assert.equal(p.buckets.length,2);assert.equal(p[p.savingsKey],1200000);
 assert.equal(p.rozgor,4800000);assert.equal(p.walletUsage.rozgor.spent,25000);
 assert.equal(p.buckets.reduce((s,[k])=>s+p[k],0),6000000);
});
test('invalid percentages are rejected; enabled state stays per account',()=>{
 assert.throws(()=>F.validateAllocationRules({buckets:[{id:'rozgor',label:'Uy',bps:9000}],savings:'rozgor'}));
 const w=sample();w.allocation_enabled=false;assert.equal(F.salaryAllocation(w,'2026-11'),null);
});
test('explicit positive amounts and common salary notes parse correctly',()=>{
 assert.equal(F.parseFast('+500000','personal').kind,'income');
 assert.equal(F.parseFast('+1 mln','personal').amount,1000000);
 assert.equal(F.parseFast('500 ming premya','personal').kind,'income');
 assert.equal(F.parseFast('25 ming taksi','personal').kind,'expense');
});

test('Adaptive 80/20 protects the existing wallet plan, never changes actual cash or earlier months',()=>{
 const F=require('../me-notes-sahifalab/finance-core.js');
 const month='2026-12',w={kind:'personal',allocation_enabled:true,categories:F.BASE.personal,budgets:{},transactions:[{kind:'income',amount:7000000,date:month+'-01',category:'Maosh',note:'oylik'}],debts:[]};
 const old=F.salaryAllocation(w,month);
 const strategy={month,budget80:true,mode:'fixed',essential:1000000,emergency:200000,emergencyMonths:3};
 const p=F.salaryAllocation({...w,strategy},month);
 assert.equal(p.salary,7000000);assert.equal(p.budgetSalary,5600000);assert.equal(p.reservePlan.planned,1400000);assert.equal(p.reservePlan.confirmed,200000);
 assert.equal(p.buckets.reduce((n,[key])=>n+p[key],0)+p.reservePlan.planned,p.salary);
 assert.equal(F.salaryAllocation({...w,strategy:{...strategy,month:'2027-01'}},month).rozgor,old.rozgor);
 const tight=F.salaryAllocation({...w,strategy:{...strategy,essential:5000000}},month);
 assert.equal(tight.reservePlan.planned,0);assert.ok(tight.reservePlan.essentialGap>0);assert.equal(tight.rozgor,old.rozgor);
 const debt=F.salaryAllocation({...w,strategy:{...strategy,essential:2000000},debts:[{id:'a',principal:5000000,months:1,start_month:month,paid_before:0,paid_month:0}]},month);
 assert.equal(debt.reservePlan.planned,0);assert.ok(debt.reservePlan.needsReview);
 assert.equal(w.transactions.length,1);
});
