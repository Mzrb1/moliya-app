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
