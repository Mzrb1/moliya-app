'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {createClient}=require('@libsql/client');
const P=require('./ai-pro.cjs');
const {mkdtempSync,rmSync}=require('node:fs');
const {tmpdir}=require('node:os');
const {join}=require('node:path');
test('Stars payload binds user, amount and currency',()=>{
 const p={invoice_payload:P.paymentPayload('123'),currency:'XTR',total_amount:120};
 assert.equal(P.validPayment('123',p),true);
 assert.equal(P.validPayment('124',p),false);
 assert.equal(P.validPayment('123',{...p,total_amount:119}),false);
 assert.equal(P.validPayment('123',{...p,currency:'UZS'}),false);
});
test('Only explicit numeric entry lines; no commands',()=>{
 assert.equal(P.normalizeTranscript('150000 bozor\n+500000 avans'),'150000 bozor\n+500000 avans');
 for(const v of ['INVALID','/start','0 taksi','5000','5000 taksi\n/bekor'])assert.equal(P.normalizeTranscript(v),null);
 assert.equal(P.voiceLimit(false),5);assert.equal(P.voiceLimit(true),300);
 assert.equal(P.voicePeriod(new Date('2026-11-30T19:00:00Z')),'2026-12');
});
test('Stars duplicate charge never extends expiry; separate users isolated',async()=>{
 const db=createClient({url:':memory:'});try{
 await P.init(db);const now=1000000000;
 const p={invoice_payload:P.paymentPayload('123'),currency:'XTR',total_amount:120,telegram_payment_charge_id:'charge1'};
 const a=await P.recordStars(db,'123',p,now);assert.equal(a.inserted,true);assert.equal(a.expires,now+30*86400000);
 const b=await P.recordStars(db,'123',p,now+100);assert.equal(b.inserted,false);assert.equal(b.expires,a.expires);
 assert.equal((await P.status(db,'124',now)).pro,false);
 const c=await P.recordStars(db,'123',{...p,telegram_payment_charge_id:'charge2'},now);assert.equal(c.expires,a.expires+30*86400000);
 }finally{db.close();}
});
test('quota reserves once, enforces free cap, isolates users and checks global cap',async()=>{
 const dir=mkdtempSync(join(tmpdir(),'mn-ai-'));
 const db=createClient({url:'file:'+join(dir,'test.db')});try{
 await P.init(db);const base={uid:'1',workspaceId:'w',limit:5,dailyCap:6,period:'2026-11',now:Date.now()};
 assert.equal(await P.reserve(db,{...base,updateId:1}),'reserved');
 assert.equal(await P.reserve(db,{...base,updateId:1}),'duplicate');
 for(let i=2;i<=5;i++)assert.equal(await P.reserve(db,{...base,updateId:i}),'reserved');
 assert.equal(await P.reserve(db,{...base,updateId:6}),'limit');
 assert.equal(await P.reserve(db,{...base,uid:'2',updateId:7}),'reserved');
 assert.equal(await P.reserve(db,{...base,uid:'3',updateId:8}),'capacity');
 }finally{db.close();rmSync(dir,{recursive:true,force:true});}
});
