'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),{createClient}=require('@libsql/client'),{createHmac}=require('node:crypto'),{readFileSync}=require('node:fs'),{join}=require('node:path');
const F=require('../me-notes-sahifalab/finance-core.js'),Ship=require('./financial-ship.cjs'),{makeFinanceApi}=require('./miniapp-api.cjs'),{telegramBody}=require('./telegram-body.cjs'),{erase,CONFIRM}=require('./account-erasure.cjs');
const day='2026-11-29',month='2026-11',M=1000000,TOKEN='123456:FAKE_ONLY_SHIP_TESTS';
function sample(){
 return {day,ledger:{month,workspace:{kind:'personal'},closed_at:null,totals:{income:5*M,expense:3*M,closing_balance:12*M},
  transactions:[{kind:'income',amount:5*M,date:'2026-11-01'},{kind:'expense',amount:3*M,date:'2026-11-20'}],opening_confirmation:{has_history:true,confirmed:10*M},
  debt_cash:{paid:0,received:0},debts:[],strategy:{month,essential:3*M,emergency:9*M,emergencyMonths:3},savings_goals:[]},
  calendar:{rules:[]},check:{day,actual:12*M,expected:12*M},savingsConfirmed:M};
}
function withChange(fn){const x=sample();fn(x);return Ship.assess(x);}
test('five stages are derived conservatively from confirmed ME Notes data',()=>{
 assert.equal(withChange(x=>{x.ledger.totals.expense=6*M;}).stage,0);
 assert.equal(withChange(x=>{x.ledger.strategy.emergency=0;x.savingsConfirmed=0;}).stage,1);
 assert.equal(withChange(x=>{x.ledger.strategy.emergency=M;}).stage,2);
 assert.equal(Ship.assess(sample()).stage,3);
 assert.equal(withChange(x=>{x.ledger.savings_goals=[{name:'goal',target:M,saved:1000}];}).stage,4);
});
test('missing/old or mismatched data never invents a stage',()=>{
 for(const mutate of [
  x=>{x.check=null;},x=>{x.check.actual++;},x=>{x.check.day='2026-11-28';},
  x=>{x.ledger.opening_confirmation.confirmed=null;},x=>{x.ledger.strategy.month='2026-10';},
  x=>{x.savingsConfirmed=null;},x=>{x.savingsConfirmed=3*M;},
  x=>{x.ledger.workspace.kind='business';},x=>{x.ledger.month='2026-10';},
  x=>{x.ledger.transactions[0].date='2026-11-27';x.ledger.transactions[1].date='2026-11-28';},
  x=>{x.ledger.transactions[1].date='2026-11-30';},x=>{x.calendar=null;},
  x=>{x.ledger.totals.closing_balance=undefined;},x=>{x.ledger.strategy.essential=0;}
 ]) assert.equal(withChange(mutate).stage,null);
});
test('borrowed money is not income, overdue triggers supportive status, due-date missing is unknown',()=>{
 const borrowed=withChange(x=>{x.ledger.debt_cash.received=15*M;x.ledger.debt_cash.paid=3*M;});assert.equal(borrowed.stage,0);
 const overdue=withChange(x=>{x.calendar.rules=[{day:15,paid:false,amount:1000}];});assert.equal(overdue.stage,0);
 const upcoming=withChange(x=>{x.calendar.rules=[{day:30,paid:false,amount:3*M}];});assert.equal(upcoming.stage,2);
 const unknown=withChange(x=>{x.ledger.debts=[{start_month:month,principal:M,months:4,monthly_due:250000,paid_month:0,paid_before:0,due_day:null}];});assert.equal(unknown.stage,null);
 assert.equal(withChange(x=>{x.ledger.strategy.emergencyMonths=6;}).stage,2);
});
test('Telegram captions differ by stage, downgrade is supportive, test never claims financial status',()=>{
 const captions=new Set([0,1,2,3,4].map(i=>Ship.caption(i,0)));assert.equal(captions.size,5);
 assert.match(Ship.caption(1,4),/qayta tekshiramiz/);assert.match(Ship.caption(2,null,true),/namunaviy/);
 assert.throws(()=>Ship.caption(-1));for(const s of captions)assert.ok(s.length<1024);
});
test('GIF assets are real GIFs and multipart animation upload preserves private chat, caption and reply markup',async()=>{
 for(let stage=0;stage<5;stage++){
  const asset=readFileSync(join(__dirname,'../me-notes-sahifalab/ship-gif/'+stage+'.gif'));
  assert.match(asset.subarray(0,6).toString(),/^GIF8[79]a$/);assert.ok(asset.length<1000000);
  const {body,headers}=telegramBody('sendAnimation',{chat_id:'111',animation:asset,caption:Ship.caption(stage,null,true),reply_markup:{inline_keyboard:[]}});
  assert.equal(headers,undefined);assert.ok(body instanceof FormData);assert.equal(body.get('chat_id'),'111');assert.equal(body.get('animation').type,'image/gif');
  assert.deepEqual(Buffer.from(await body.get('animation').arrayBuffer()),asset);assert.equal(JSON.parse(body.get('reply_markup')).inline_keyboard.length,0);
 }
 assert.equal(telegramBody('sendMessage',{chat_id:111,text:'salom'}).headers['content-type'],'application/json');
 assert.equal(telegramBody('sendPhoto',{chat_id:111,photo:Buffer.from([1])}).body.get('photo').type,'image/png');
});
async function fixture(){
 const db=createClient({url:':memory:'}),sent=[];
 await db.batch([
 'CREATE TABLE mn_users(uid TEXT PRIMARY KEY,active TEXT)',
 'CREATE TABLE mn_workspaces(id TEXT PRIMARY KEY,uid TEXT NOT NULL,kind TEXT NOT NULL,name TEXT NOT NULL,created TEXT NOT NULL)',
 'CREATE TABLE mn_transactions(id TEXT PRIMARY KEY,uid TEXT NOT NULL,workspace_id TEXT NOT NULL,update_id INTEGER NOT NULL UNIQUE,kind TEXT NOT NULL,category TEXT NOT NULL,amount INTEGER NOT NULL CHECK(amount>0),note TEXT,day TEXT NOT NULL,created TEXT NOT NULL)',
 'CREATE TABLE mn_budgets(workspace_id TEXT NOT NULL,month TEXT NOT NULL,category TEXT NOT NULL,limit_amount INTEGER NOT NULL,PRIMARY KEY(workspace_id,month,category))',
 'CREATE TABLE mn_processed_lists(update_id INTEGER PRIMARY KEY,uid TEXT NOT NULL,workspace_id TEXT NOT NULL,created TEXT NOT NULL)',
 "INSERT INTO mn_users VALUES('111','ws-a'),('222','ws-b')",
 "INSERT INTO mn_workspaces VALUES('ws-a','111','personal','A','2026-11-01'),('ws-b','222','personal','B','2026-11-01')"
 ],'write');
 const send=async(...args)=>sent.push(args);
 const api=makeFinanceApi({db,botToken:TOKEN,ensure:async()=>{},sendShip:send});await api.init();
 return {db,api,send,sent};
}
function signed(uid){const p=new URLSearchParams({auth_date:String(Math.floor(Date.now()/1000)),user:JSON.stringify({id:uid})});const key=createHmac('sha256','WebAppData').update(TOKEN).digest();p.set('hash',createHmac('sha256',key).update([...p].map(([k,v])=>k+'='+v).sort().join('\n')).digest('hex'));return p.toString();}
async function call(api,uid,method,path,body){
 const req={method,url:'/api/v1'+path,headers:{'x-telegram-init-data':signed(uid)},async *[Symbol.asyncIterator](){if(body!==undefined)yield Buffer.from(JSON.stringify(body));}};
 const res={code:0,data:'',writeHead(n){this.code=n;},end(x=''){this.data+=x;}};await api.handle(req,res);return {code:res.code,json:JSON.parse(res.data)};
}
async function row(db,uid='111',wid='ws-a'){return (await db.execute({sql:'SELECT * FROM mn_ship_state WHERE uid=? AND workspace_id=?',args:[uid,wid]})).rows[0];}
test('authenticated endpoints accept only owner and explicit sample, never read or send as another user',async()=>{
 const {api,db,sent}=await fixture();try{
 const m=F.today().slice(0,7);
 assert.equal((await call(api,222,'GET','/ship?workspace=ws-a&month='+m)).code,403);
 assert.equal((await call(api,222,'POST','/ship',{workspace:'ws-a',month:m,action:'sample',stage:1})).code,403);
 const first=await call(api,111,'GET','/ship?workspace=ws-a&month='+m);assert.equal(first.code,200);assert.equal(first.json.assessment.stage,null);assert.equal(first.json.enabled,false);assert.equal(sent.length,0);
 assert.equal((await call(api,111,'POST','/ship',{workspace:'ws-a',month:m,action:'sample',stage:9})).code,400);
 const s=await call(api,111,'POST','/ship',{workspace:'ws-a',month:m,action:'sample',stage:1});assert.equal(s.json.sent,true);assert.equal(sent[0][0],'111');assert.match(sent[0][2],/SINOV/);
 assert.equal((await call(api,111,'POST','/ship',{workspace:'ws-a',month:m,action:'sample',stage:1})).json.already,true);
 const on=await call(api,111,'POST','/ship',{workspace:'ws-a',month:m,action:'enable'});assert.equal(on.json.enabled,true);
 const off=await call(api,111,'POST','/ship',{workspace:'ws-a',month:m,action:'disable'});assert.equal(off.json.enabled,false);assert.equal(sent.length,1);
 }finally{db.close();}
});
test('transition claim handles concurrent cycles, same/unknown, downward and month baseline',async()=>{
 const {db,send,sent}=await fixture();try{
 await Ship.setEnabled(db,'111','ws-a',true,{stage:0},month);
 let r=await row(db);assert.equal(await Ship.checkOne(db,r,{stage:null},month,send),false);
 r=await row(db);assert.equal(await Ship.checkOne(db,r,{stage:0},month,send),false);
 r=await row(db);const a=await Promise.all([Ship.checkOne(db,r,{stage:1},month,send),Ship.checkOne(db,r,{stage:1},month,send)]);
 assert.equal(a.filter(Boolean).length,1);assert.equal(sent.length,1);
 r=await row(db);assert.equal(await Ship.checkOne(db,r,{stage:4},month,send),true);
 r=await row(db);assert.equal(await Ship.checkOne(db,r,{stage:2},month,send),true);assert.match(sent.at(-1)[2],/qayta/);
 r=await row(db);assert.equal(await Ship.checkOne(db,r,{stage:0},'2026-12',send),false);
 assert.equal(sent.length,3);assert.equal((await row(db)).month,'2026-12');
 }finally{db.close();}
});
test('archive and disable stop sends; repeated enable preserves prior baseline',async()=>{
 const {db,send,sent}=await fixture();try{
 await Ship.setEnabled(db,'111','ws-a',true,{stage:1},month);
 await Ship.setEnabled(db,'111','ws-a',true,{stage:3},month);assert.equal((await row(db)).stage,1);
 let old=await row(db);await Ship.setEnabled(db,'111','ws-a',false,null,month);
 assert.equal(await Ship.checkOne(db,old,{stage:4},month,send),false);
 await Ship.setEnabled(db,'111','ws-a',true,{stage:1},month);old=await row(db);
 await db.execute("INSERT INTO mn_workspace_archive VALUES('ws-a','111','2026-11-29')");
 assert.equal(await Ship.checkOne(db,old,{stage:4},month,send),false);assert.equal(sent.length,0);
 }finally{db.close();}
});
test('at-most-once on uncertain Telegram delivery',async()=>{
 const {db}=await fixture();try{
 await Ship.setEnabled(db,'111','ws-a',true,{stage:0},month);
 let count=0;const send=async()=>{count++;throw Error('uncertain');};
 await Ship.checkOne(db,await row(db),{stage:1},month,send);
 await Ship.checkOne(db,await row(db),{stage:1},month,send);
 assert.equal(count,1);
 }finally{db.close();}
});
test('account erasure deletes ship settings and sample dedupe rows only for owner',async()=>{
 const {db,send}=await fixture();try{
 await Ship.setEnabled(db,'111','ws-a',true,{stage:1},month);await Ship.sample(db,'111',1,send,day);
 await Ship.setEnabled(db,'222','ws-b',true,{stage:2},month);await Ship.sample(db,'222',2,send,day);
 await erase(db,'111',{confirm:CONFIRM,telegram_id:'111',workspace_count:1});
 assert.equal((await db.execute("SELECT * FROM mn_ship_state WHERE uid='111'")).rows.length,0);
 assert.equal((await db.execute("SELECT * FROM mn_ship_samples WHERE uid='111'")).rows.length,0);
 assert.equal((await db.execute("SELECT * FROM mn_ship_state WHERE uid='222'")).rows.length,1);
 assert.equal((await db.execute("SELECT * FROM mn_ship_samples WHERE uid='222'")).rows.length,1);
 }finally{db.close();}
});
test('real ledger read and reconciliation, savings rows and plans travel to assessment without mutating ledger',async()=>{
 const {db,api}=await fixture();try{
 await db.batch([
  "INSERT INTO mn_transactions VALUES('test-in','111','ws-a',1,'income','Maosh',5000000,'test','2026-11-01','2026-11-01')",
  "INSERT INTO mn_transactions VALUES('test-out','111','ws-a',2,'expense','Transport',3000000,'test','2026-11-20','2026-11-20')",
  "INSERT INTO mn_daily_balance_checks(uid,workspace_id,day,actual,expected,update_id) VALUES('111','ws-a','2026-11-29',2000000,2000000,12)",
  "INSERT INTO mn_savings_confirmations VALUES('111','ws-a','2026-11',500000,3)",
  {sql:"INSERT INTO mn_strategy_plans VALUES('111','ws-a','2026-11',?)",args:[JSON.stringify({mode:'fixed',months:12,total:0,stable:0,emergency:9000000,essential:3000000,emergencyMonths:3,deadlines:{}})]}
 ],'write');
 const before=await api.ledger('111','ws-a',month);
 assert.equal((await Ship.load(db,api,'111','ws-a',month,day)).stage,3);
 const after=await api.ledger('111','ws-a',month);assert.deepEqual(after,before);
 await assert.rejects(()=>Ship.load(db,api,'222','ws-a',month,day));
 await db.execute("UPDATE mn_daily_balance_checks SET actual=1999000 WHERE uid='111'");
 assert.equal((await Ship.load(db,api,'111','ws-a',month,day)).stage,null);
 }finally{db.close();}
});
