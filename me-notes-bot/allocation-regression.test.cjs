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

test('Planned expense sources aggregate by wallet, do not invent cash or erase goals',()=>{
 const F=require('../me-notes-sahifalab/finance-core.js');
 const goals=[{name:'School',target:1200000,saved:0},{name:'Winter',target:600000,saved:0},{name:'Phone',target:300000,saved:0}];
 const strategy={deadlines:{School:'2027-11',Winter:'2027-11',Phone:'2026-12'},goalSources:{School:'rozgor',Winter:'rozgor',Phone:'missing'}};
 const wallets=[{id:'rozgor',label:'Ro‘zg‘or',planned:120000,remaining:10000}];
 const p=F.goalWalletPlan(goals,strategy,wallets,'2026-12');
 assert.equal(p.groups[0].required,150000);assert.equal(p.groups[0].shortfall,30000);assert.equal(p.unassigned,300000);
 assert.equal(wallets[0].remaining,10000);assert.equal(goals[0].saved,0);
});

test('Reserve earmarks never exceed available plan, extra expires and confirmed small reserve persists',()=>{
 const w=[{id:'rozgor',label:'Uy',planned:1000,paid:100,expense:100}];
 const s={budget80:true,month:'2026-12',essential:600,smallReserves:{rozgor:{monthly:200,saved:50}},extraReserve:{rozgor:500},extraMonth:'2026-12'};
 let r=F.reserveEarmarks([],s,w,'2026-12')[0];assert.equal(r.small,200);assert.equal(r.extra,200);assert.equal(r.freePlan,0);
 r=F.reserveEarmarks([],s,w,'2027-01')[0];assert.equal(r.extra,0);assert.equal(r.smallSaved,50);assert.equal(w[0].planned,1000);
});
test('Only completed cushion redirects existing reserve; lower confirmed balance restores cushion',()=>{
 const month='2026-12',w={kind:'personal',categories:F.BASE.personal,budgets:{},transactions:[{kind:'income',amount:7000000,date:month+'-01',category:'Maosh',note:'oylik'}],debts:[]};
 const strategy={month,budget80:true,mode:'fixed',essential:1000000,emergency:3000000,emergencyMonths:3,reserveDestination:'biznes'};
 const p=F.salaryAllocation({...w,strategy},month);assert.equal(p.reservePlan.redirected,1400000);assert.equal(p.reservePlan.planned,0);assert.equal(p.buckets.reduce((n,[k])=>n+p[k],0),p.salary);
 const q=F.salaryAllocation({...w,strategy:{...strategy,emergency:2999999}},month);assert.equal(q.reservePlan.redirected,0);assert.equal(q.reservePlan.planned,1400000);
});
test('Mentor checkpoints require actual activity and closed month for month end',()=>{
 const transactions=[{kind:'income',amount:1000,date:'2026-12-01'},...Array.from({length:15},(_,i)=>({kind:'expense',amount:10,date:'2026-12-'+String(i+1).padStart(2,'0')}))];
 const ledger={transactions,plan:{rozgor:100,walletUsage:{rozgor:{spent:150}}}};
 assert.equal(F.mentorCheckpoint({...ledger,transactions:transactions.slice(0,3)},7),null);
 assert.match(F.mentorCheckpoint(ledger,7),/7 kunlik/);assert.match(F.mentorCheckpoint(ledger,15),/15 kunlik/);
 assert.equal(F.mentorCheckpoint(ledger,30),null);assert.match(F.mentorCheckpoint({...ledger,closed_at:'2027-01-01'},30),/Oy yakuni/);
});
