'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {parseBankImport,canonicalBankImport}=require('./bank-import.cjs');
const Debt=require('./debts.cjs');
const F=require('../me-notes-sahifalab/finance-core.js');
const input="/kreditlar 2027-01 TASDIQ\nBank A | 120000 | 40000 | 3\nBank B | 50000 | 25000 | 2 | 15";
test('bank batch validates and fingerprints normalized replays',()=>{
 const b=parseBankImport(input,'2026-12');
 assert.equal(b.month,'2027-01');assert.equal(b.rows.length,2);
 assert.equal(b.rows[0].due_day,null);assert.equal(b.rows[1].due_day,15);
 assert.equal(canonicalBankImport(b),canonicalBankImport(parseBankImport('/kreditlar 2027-01 TASDIQ\nBank B|50000|25000|2|15\nbank a|120000|40000|3','2026-12')));
 for(const bad of [input.replace('TASDIQ',''),input.replace('2027-01','2027-02'),input.replace('120000','120001'),input.replace('40000','60000'),input.replace('Bank B','Bank A'),input.replace('| 15','| 32'),input.replace('25000','-25000')])assert.throws(()=>parseBankImport(bad,'2026-12'));
});
test('bank entries do not add cash; future start and due schedule',()=>{
 const b=parseBankImport(input,'2026-12');
 const rows=b.rows.map(row=>{
  const args=Debt.create('u','w',row,b.month,0,{allowUnknownBankDay:true}).statement.args;
  return {id:args[0],name:args[3],principal:args[4],months:args[10],start_month:args[6],debt_kind:args[7],monthly_due:args[8],due_day:args[9]};
 });
 assert.throws(()=>Debt.create('u','w',b.rows[0],b.month,0));
 assert.equal(F.debtCash(rows,'2027-01').received,0);
 assert.equal(F.debtMonth(rows,'2026-12').due,0);
 assert.equal(F.debtMonth(rows,'2027-01').due,65000);
 assert.equal(F.debtMonth(rows.map((r,i)=>({...r,paid_before:i?50000:80000})),'2027-03').due,40000);
});

test('Simple bank text, explicit remainder and headerless safety',()=>{
 const b=F.bankImportDraft('Kreditlar keyingi oy\nBank A: 250 000 x 6\nBank B | 130000 | 70000 | 2','2026-12');
 assert.equal(b.month,'2027-01');assert.equal(b.total,1630000);assert.equal(b.monthly,320000);
 assert.equal(parseBankImport(b.text,'2026-12').rows.length,2);
 assert.throws(()=>F.bankImportDraft('Bank A | 120000 | 40000 | 3','2026-12'));
 assert.throws(()=>F.bankImportDraft('Kreditlar keyingi oy\nBank A: 0 x 4','2026-12'));
 assert.equal(F.bankImportDraft('25000 taksi','2026-12'),null);
});
