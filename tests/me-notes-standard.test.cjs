const test=require('node:test');const assert=require('node:assert/strict');const F=require('../me-notes-sahifalab/finance-core.js');
test('one standard category per entry and no mutation or duplicate money',()=>{
 const rows=[{kind:'expense',category:'Bolalar',note:'bolaga tufli',amount:180000},{kind:'expense',category:'Kommunal',note:'telefon tarifi',amount:50000},{kind:'expense',category:'Oziq-ovqat',note:'non',amount:6000},{kind:'income',category:'Maosh',note:'avans',amount:2000000}];const original=JSON.stringify(rows);const out=F.standardReport(rows,'personal');
 assert.equal(JSON.stringify(rows),original);assert.equal(out.expense.reduce((s,r)=>s+r.amount,0),236000);assert.equal(out.income.reduce((s,r)=>s+r.amount,0),2000000);assert.deepEqual(out.expense.map(x=>x.id),['clothing','tech','food']);
});
test('existing allocation untouched and new reports never change stored balance',()=>{const s=F.fresh(),w=F.create(s,'personal');F.addTransaction(w,{kind:'income',amount:5000000,date:'2026-12-01',category:'Maosh',note:'oylik'});F.addTransaction(w,{kind:'expense',amount:6000,date:'2026-12-02',category:'Oziq-ovqat',note:'non'});const before=JSON.stringify(F.salaryAllocation(w,'2026-12'));F.standardReport(w.transactions,w.kind);assert.equal(JSON.stringify(F.salaryAllocation(w,'2026-12')),before);});
test('protection formulas and missing denominators',()=>{assert.deepEqual(F.protectionCalc('installment',[3000000,350000,12,0,0]),{total:4200000,extra:1200000,percent:40});assert.deepEqual(F.protectionCalc('cpw',[900000,0,0,600]),{perUse:1500});assert.equal(F.protectionCalc('unit',[10000,0]),null);assert.deepEqual(F.protectionCalc('goal',[600000,100000,5]),{monthly:100000});assert.equal(F.protectionCalc('audit',[5000,0]),null);assert.equal(F.protectionCalc('cash3',[2000000,6000000]).passes,true);});
test('business categories preserved and custom keyword precedence',()=>{assert.equal(F.standardCategory('expense','Tovar','non','business').label,'Tovar');const w=F.create(F.fresh(),'personal');F.addKeyword(w,'expense','Transport','gazeta');assert.equal(F.categoryFor(w,'expense','gazeta'),'Transport');});

test('new categories and legacy account isolation',()=>{
 const w={kind:'personal',id:F.newWorkspaceId('personal','12345678',true)},old={kind:'personal',id:'12345678'};
 w.categories=F.baseCategories(w);w.keywords={income:{},expense:{}};
 assert.equal(w.categories.income.length,7);assert.equal(w.categories.expense.length,16);assert.equal(new Set(w.categories.expense).size,16);
 assert.equal(F.baseCategories(old),F.BASE.personal);assert.equal(F.newWorkspaceId('business','12345678',true),'12345678');
 for(const [note,category] of [['bolaga tufli','Kiyim-kechak'],['bolaga dori','Salomatlik'],['telefon tarifi','Aloqa va texnologiya'],['maktab sumkasi','Ta’lim va rivojlanish'],['zapravka','Transport'],['sovga telefon','Sovg‘a va marosimlar'],['shampun','Shaxsiy parvarish'],['noma’lum','Boshqa xarajatlar']])assert.equal(F.categoryFor(w,'expense',note),category,note);
 assert.equal(F.categoryFor(w,'income','premya'),'Asosiy ish');
 assert.equal(F.expenseBucket({category:'Sovg‘a va marosimlar'},w),'oyin');
 assert.equal(F.expenseBucket({category:'Ehson va yordam'},w),'ehson');
 assert.equal(F.expenseBucket({category:'Boshqa',note:'shampun'},old),'rozgor');
});

test('period totals never impute missing months; plans and audit preserve ledger',()=>{
 const rows=[{month:'2025-01',income:500,expense:200,count:2,closed_at:'x'},{month:'2025-02',income:0,expense:0,count:0},{month:'2025-12',income:100,expense:80,count:2}];
 const result=F.periodTotals(rows,2025);assert.deepEqual(result[0],{label:'Qish',known:2,closed:1,total:3,income:600,expense:280});assert.equal(result.at(-1).known,2);
 assert.deepEqual(F.goalSchedule(2400000,600000,'2026-09','2026-04'),{remaining:1800000,months:6,monthly:300000,overdue:false});assert.equal(F.goalSchedule(100,20,'','2026-04'),null);assert.equal(F.goalSchedule(100,20,'2026-03','2026-04').overdue,true);
 const entries=[{id:'1',kind:'expense',amount:100,note:'bank komissiyasi'},{id:'2',kind:'expense',amount:50,note:'non'}];const before=JSON.stringify(entries);assert.equal(F.auditCandidates(entries).length,1);assert.equal(JSON.stringify(entries),before);
});
