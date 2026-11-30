'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const R=require('./savings-reminders.cjs');
test('Tashkent evening window',()=>{
 assert.deepEqual(R.localWindow(new Date('2026-11-30T14:00:00Z')),{day:'2026-11-30',due:true});
 assert.equal(R.localWindow(new Date('2026-11-30T13:59:00Z')).due,false);
 assert.equal(R.localWindow(new Date('2026-11-30T17:00:00Z')).due,false);
});
test('only one claim and send; plan used as source',async()=>{
 let claimed=false,notes=[];
 const db={execute:async q=>{
  if(q.sql.startsWith('SELECT'))return {rows:[{uid:'123',workspace_id:'w',name:'Uy',kind:'personal'}]};
  const rowsAffected=claimed?0:1;claimed=true;return {rowsAffected};
 }};
 const cfg={now:new Date('2026-11-30T14:00:00Z'),loadPlan:async()=>({savingsKey:'custom_a',custom_a:1200000}),loadConfirmed:async()=>300000,notify:async(uid,w,p)=>notes.push([uid,w.id,p.remaining])};
 assert.equal(await R.tick(db,cfg),1);
 assert.equal(await R.tick(db,cfg),0);
 assert.deepEqual(notes,[['123','w',900000]]);
});
test('completed plan and disabled allocation do not send',async()=>{
 const db={execute:async q=>q.sql.startsWith('SELECT')?{rows:[{uid:'123',workspace_id:'w',name:'Uy',kind:'personal'}]}:{rowsAffected:1}};
 const cfg={now:new Date('2026-11-30T14:00:00Z'),loadConfirmed:async()=>500000,notify:async()=>assert.fail('Unexpected reminder')};
 assert.equal(await R.tick(db,{...cfg,loadPlan:async()=>({savingsKey:'kelajak',kelajak:500000})}),0);
 assert.equal(await R.tick(db,{...cfg,loadPlan:async()=>null}),0);
});
