'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const S=require('./savings-tracker.cjs');
test('planned versus confirmed savings',()=>{
 assert.deepEqual(S.progress(500000,300000),{planned:500000,confirmed:300000,remaining:200000,percent:60});
 assert.deepEqual(S.progress(500000,600000),{planned:500000,confirmed:600000,remaining:0,percent:100});
 assert.equal(S.progress(0,100).percent,null);
});
test('amount validation',()=>{
 for(const x of ['-1','1.5','1e5','', 'NaN','99999999999999999'])assert.equal(S.amount(x),null);
 assert.equal(S.amount('300000'),300000);
 assert.equal(S.amount('0'),0);
});
test('goal validation',()=>{
 assert.deepEqual(S.parseGoal('Zaxira | 10000000 | 2500000'),{name:'Zaxira',target:10000000,saved:2500000});
 assert.equal(S.parseGoal('Zaxira | 0 | 0'),null);
 assert.equal(S.parseGoal('Zaxira | 100 | -1'),null);
});
test('confirmation is scoped and monotonic',async()=>{
 let q;const db={execute:async x=>{q=x;return {rowsAffected:1}}};
 assert.equal(await S.set(db,'user-a','workspace-a','2026-11',300000,123),true);
 assert.deepEqual(q.args,['user-a','workspace-a','2026-11',300000,123,'workspace-a','2026-11']);
 assert.match(q.sql,/excluded\.update_id>mn_savings_confirmations\.update_id/);
 assert.match(q.sql,/mn_closed_months/);
});

test('investment validation and signed gain',()=>{
 assert.deepEqual(S.parseInvestment('Oltin | 2000000 | 2200000'),{name:'Oltin',principal:2000000,value:2200000});
 assert.equal(S.parseInvestment('Oltin | 0 | 10'),null);
 assert.equal(S.parseInvestment('Oltin | 10 | -1'),null);
 assert.deepEqual(S.investmentSummary([{principal:100,value:90},{principal:200,value:240}]),{principal:300,value:330,profit:30});
 assert.equal(S.investmentSummary([{principal:100,value:0}]).profit,-100);
});
test('investment write scoped to owner and workspace with replay guard',()=>{
 const q=S.investmentStatement('a','w',{name:'Oltin',principal:100,value:90},123);
 assert.deepEqual(q.args,['a','w','Oltin',100,90,123,'w','a','a','w','Oltin','a','w']);
 assert.match(q.sql,/w.id=\? AND w.uid=\?/);
 assert.match(q.sql,/excluded.update_id>mn_investments.update_id/);
});
