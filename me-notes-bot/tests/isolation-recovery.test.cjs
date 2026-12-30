'use strict';
// Real libSQL file, real production API handler and HTTPS-style signed initData.
// Neither remote Turso, Telegram, nor any real user's information is involved.
const test=require('node:test'),assert=require('node:assert/strict');
const {createHash,createHmac}=require('node:crypto');
const {mkdtemp,readFile,writeFile,stat,rm}=require('node:fs/promises');
const {tmpdir}=require('node:os');
const {join}=require('node:path');
const {pathToFileURL}=require('node:url');
const {createServer}=require('node:http');
const {execFile}=require('node:child_process');
const {promisify}=require('node:util');
const {createClient}=require('@libsql/client');
const F=require('../../me-notes-sahifalab/finance-core.js');
const backup=require('../automatic-backup.cjs');
const {makeFinanceApi}=require('../miniapp-api.cjs');
const {CORE_SCHEMA,exportEnvelope,restoreLocal,initLocalFinance}=require('../independent-recovery.cjs');
const TOKEN='123456:FAKE_TEST_TOKEN_ONLY';
const KEY=Buffer.alloc(32,81),UID='987650001',OTHER='987650002';
const A='ws-test-A',B='ws-test-B';
const month=F.today().slice(0,7),day=month+'-10',backupDate='2026-12-29';
function signed(uid){
 const fields=new URLSearchParams({auth_date:String(Math.floor(Date.now()/1000)),user:JSON.stringify({id:Number(uid),first_name:'Synthetic test'})});
 const secret=createHmac('sha256','WebAppData').update(TOKEN).digest();
 fields.set('hash',createHmac('sha256',secret).update([...fields].map(([k,v])=>k+'='+v).sort().join('\n')).digest('hex'));
 return fields.toString();
}
async function newSource(t){
 const folder=await mkdtemp(join(tmpdir(),'me-notes-isolated-'));
 t.after(()=>rm(folder,{force:true,recursive:true}));
 const source=join(folder,'source.db'),db=createClient({url:pathToFileURL(source).href});
 await initLocalFinance(db);
 for(const [uid,id,name] of [[UID,A,'Synthetic A'],[OTHER,B,'Synthetic B']]){
  await db.batch([
   {sql:'INSERT INTO mn_users(uid,active) VALUES(?,?)',args:[uid,id]},
   {sql:'INSERT INTO mn_workspaces(id,uid,kind,name,created) VALUES(?,?,?,?,?)',args:[id,uid,'personal',name,day]},
   {sql:'INSERT INTO mn_early_access(uid,first_seen,free_forever,reason) VALUES(?,?,?,?)',args:[uid,day+'T01:00:00.000Z',0,'standard']}
  ],'write');
 }
 const api=makeFinanceApi({db,botToken:TOKEN,ensure:async()=>{},bankSettlementEnabled:true});
 return {folder,source,db,api};
}
function op(workspace_id,op_id,action,data={}){return {workspace_id,op_id,action,...data};}
async function liveApi(t,api){
 const server=createServer((req,res)=>api.handle(req,res));
 await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',resolve);});
 t.after(()=>new Promise(resolve=>server.close(resolve)));
 return async (uid,method,path,body,override)=>{
  const response=await fetch('http://127.0.0.1:'+server.address().port+'/api/v1'+path,{method,headers:{'x-telegram-init-data':override??signed(uid),'content-type':'application/json'},...(body!==undefined?{body:JSON.stringify(body)}:{})});
  return {status:response.status,json:await response.json()};
 };
}
test('Offline schema mirrors currently deployed bot core schema',async()=>{
 const source=await readFile(join(__dirname,'../server.cjs'),'utf8');
 for(const sql of CORE_SCHEMA)assert.ok(source.includes('"'+sql+'"')||source.includes("'"+sql+"'"),sql);
});
test('Two distinct users via real HTTP signed Mini App entry point remain isolated on file-backed libSQL',async t=>{
 const {db,api}=await newSource(t);t.after(()=>db.close());
 const call=await liveApi(t,api),post=(uid,input)=>call(uid,'POST','/op',input),ledger=(uid,wid)=>call(uid,'GET','/ledger?workspace='+wid+'&month='+month);
 const a=op(A,'web_testA_income_1234','add',{entry:{kind:'income',amount:1000000,date:day,note:'Synthetic A salary'}});
 const b=op(B,'web_testB_expense_1234','add',{entry:{kind:'expense',amount:23000,date:day,note:'Synthetic B taxi'}});
 assert.equal((await post(UID,a)).status,200);
 assert.equal((await post(OTHER,b)).status,200);
 const lA=await ledger(UID,A),lB=await ledger(OTHER,B);
 assert.equal(lA.json.totals.income,1000000);assert.equal(lA.json.totals.expense,0);
 assert.equal(lB.json.totals.expense,23000);assert.equal(lB.json.totals.income,0);
 assert.deepEqual((await call(UID,'GET','/workspaces')).json.workspaces.map(x=>x.id),[A]);
 assert.deepEqual((await call(OTHER,'GET','/workspaces')).json.workspaces.map(x=>x.id),[B]);
 for(const path of ['/ledger?workspace=','/months?workspace=','/month-export?workspace=','/calendar?workspace=','/reminders?workspace=','/coach?workspace=','/ship?workspace=']){
  assert.equal((await call(OTHER,'GET',path+A+'&month='+month)).status,403,path);
 }
 assert.equal((await post(OTHER,{...a,op_id:'web_cross_add_12345',uid:UID})).status,403);
 assert.equal((await post(OTHER,{...a,workspace_id:B})).status,403,'foreign operation replay');
 const tx=lA.json.transactions[0].id;
 assert.equal((await post(OTHER,op(B,'web_cross_edit_12345','edit',{transaction_id:tx,entry:{amount:1}}))).status,400);
 const del=await post(OTHER,op(B,'web_cross_delete_12345','delete',{transaction_id:tx}));
 assert.equal(del.status,200);assert.equal(del.json.deleted,0); // idempotent absent; not a foreign delete
 assert.equal((await post(OTHER,op(A,'web_cross_budget_123','budget',{month,category:'Transport',limit:9}))).status,403);
 assert.equal((await call(OTHER,'POST','/calendar',{workspace:A,action:'add',name:'Foreign',day:1,amount:1,category:'Transport'})).status,403);
 const forged=signed(UID).replace(UID,OTHER);
 assert.equal((await call(UID,'GET','/workspaces',undefined,forged)).status,401);
 // Attempt to impersonate A in data fields of B's successful operation; server must still write for B.
 assert.equal((await post(OTHER,op(B,'web_B_own_12345','add',{uid:UID,entry:{kind:'expense',amount:1000,date:day,note:'Only B'}}))).status,200);
 assert.equal((await ledger(UID,A)).json.totals.income,1000000);
 assert.equal((await ledger(OTHER,B)).json.totals.expense,24000);
 assert.equal((await post(UID,a)).json.already,true);
 const loan=await post(UID,op(A,'web_A_debt_12345','debt_create',{month,name:'Synthetic debt',amount:100000,months:2,debt_kind:'existing'}));
 assert.equal(loan.status,200);
 assert.equal((await post(OTHER,op(B,'web_B_loan_attack_123','debt_payment',{month,debt_id:loan.json.debt_id,amount:1}))).status,400);
 assert.equal((await ledger(UID,A)).json.debts[0].paid_month,0);
 assert.equal((await ledger(OTHER,B)).json.debts.length,0);
});
test('Encrypted package is independently restored after source DB is closed and removed; financial and replay data preserved',async t=>{
 const {db,api,source,folder}=await newSource(t);
 const add=op(A,'web_A_offline_12345','add',{entry:{kind:'income',amount:1000000,date:day,note:'Private synthetic marker A'}});
 await api.execute(UID,add);
 await api.execute(UID,op(A,'web_A_expense_12345','add',{entry:{kind:'expense',amount:200000,date:day,note:'Synthetic expense'}}));
 await api.execute(UID,op(A,'web_A_budget_12345','budget',{month,category:'Transport',limit:250000}));
 const loan=await api.execute(UID,op(A,'web_A_loan_123456','debt_create',{month,name:'Synthetic existing loan',amount:400000,months:4,debt_kind:'existing'}));
 await api.execute(UID,op(A,'web_A_pay_123456','debt_payment',{month,debt_id:loan.debt_id,amount:100000}));
 const bank=await api.execute(UID,op(A,'web_A_bank_123456','debt_create',{month,name:'Synthetic bank loan',amount:400000,months:8,monthly_due:50000,due_day:10,debt_kind:'bank'}));
 await api.execute(UID,op(A,'web_A_bank_pay_123456','debt_payment',{month,debt_id:bank.debt_id,amount:50000}));
 await api.execute(UID,op(A,'web_A_bank_settle_123456','debt_settle',{month,debt_id:bank.debt_id,cash:250000,expected_remaining:350000,confirm:true}));
 const Daily=require('../daily-balance.cjs');
 const observation=await Daily.save(db,UID,A,'350000',20101);
 assert.equal(observation.difference,-50000);
 await Daily.confirmExpense(db,UID,A,{observationId:20101,missing:50000,updateId:20102});
 await api.execute(OTHER,op(B,'web_B_new_123456','add',{entry:{kind:'income',amount:999999,date:day,note:'Private synthetic marker B'}}));
 const prior=await api.ledger(UID,A,month);
 const snap=await backup.create(db,UID,{key:KEY,now:new Date(backupDate+'T12:00:00Z')});
 const packet=join(folder,'independent.encrypted.json');
 const exported=await exportEnvelope(db,UID,snap.day,{key:KEY,path:packet});
 assert.ok(exported.bytes>0);
 const raw=await readFile(packet,'utf8');
 assert.ok(!raw.includes('Private synthetic marker'));
 assert.equal((await stat(packet)).mode&0o777,0o600);
 await assert.rejects(()=>exportEnvelope(db,UID,snap.day,{key:KEY,path:packet}),/EEXIST/);
 await assert.rejects(()=>exportEnvelope(db,OTHER,snap.day,{key:KEY,path:join(folder,'foreign.json')}),/not found/);
 const expected=await backup.exportBackup(db,UID,snap.day,{key:KEY});
 db.close(); // Prove loss of source; restore operates only on the encrypted file.
 await rm(source);for(const suffix of ['-wal','-shm','-journal'])await rm(source+suffix,{force:true});
 await assert.rejects(()=>stat(source),/ENOENT/);
 const target=join(folder,'restored.db');
 const restored=await restoreLocal({path:packet,target,uid:UID,key:KEY});
 assert.ok(restored.rows>6);assert.equal((await stat(target)).mode&0o777,0o600);
 // Also rehearse the documented CLI in a new process with only a synthetic key.
 const processTarget=join(folder,'restored-separate-process.db');
 const run=await promisify(execFile)(process.execPath,[join(__dirname,'../scripts/independent-backup.cjs'),'restore-local',UID,packet,processTarget],{env:{ME_NOTES_BACKUP_KEY_B64:KEY.toString('base64')}});
 assert.match(run.stdout,/Local independent restore passed; rows:/);
 const processDb=createClient({url:pathToFileURL(processTarget).href});
 try{
  const processApi=makeFinanceApi({db:processDb,botToken:TOKEN,ensure:async()=>{}});
  assert.deepEqual((await processApi.ledger(UID,A,month)).totals,prior.totals);
 }finally{processDb.close();}
 const recovered=createClient({url:pathToFileURL(target).href});t.after(()=>recovered.close());
 for(const [table,rows] of Object.entries(expected.tables)){
  const saved=await recovered.execute('SELECT * FROM '+table);
  const plain=saved.rows.map(r=>Object.fromEntries(saved.columns.map((c,i)=>[c,r[i]])));
  const subset=plain.map(row=>Object.fromEntries(Object.keys(rows[0]||{}).map(key=>[key,row[key]])));
  const compare=xs=>xs.map(x=>JSON.stringify(x,Object.keys(x).sort())).sort();
  assert.deepEqual(compare(subset),compare(rows),'typed rows: '+table);
 }
 const recoveredApi=makeFinanceApi({db:recovered,botToken:TOKEN,ensure:async()=>{}});
 const after=await recoveredApi.ledger(UID,A,month);
 assert.deepEqual(after.totals,prior.totals);assert.deepEqual(after.budgets,prior.budgets);
 assert.equal(after.debts.find(d=>d.id===loan.debt_id).paid_month,100000);
 const bankAfter=after.debts.find(d=>d.id===bank.debt_id);
 assert.equal(bankAfter.paid_month,300000);assert.equal(bankAfter.waived_month,100000);assert.equal(F.debtRemaining(bankAfter),0);
 assert.equal(after.totals.closing_balance,350000);
 assert.deepEqual(await Daily.corrections(recovered,UID,A),[{day:F.today(),amount:50000}]);
 assert.equal((await recoveredApi.execute(UID,add)).already,true,'replay marker survives');
 await assert.rejects(()=>recoveredApi.ledger(OTHER,A,month));
 assert.deepEqual((await recoveredApi.workspaces(OTHER)).workspaces,[]);
 await assert.rejects(()=>restoreLocal({path:packet,target,uid:UID,key:KEY}),/EEXIST/);
});
test('Independent restore denies wrong owner, wrong key, tampering, foreign workspace, and remote or existing targets',async t=>{
 const {db,folder}=await newSource(t);t.after(()=>db.close());
 await backup.create(db,UID,{key:KEY,now:new Date(backupDate+'T10:00:00Z')});
 const packet=join(folder,'sealed.json'),target=join(folder,'never-created.db');
 await exportEnvelope(db,UID,backupDate,{key:KEY,path:packet});
 const raw=JSON.parse(await readFile(packet,'utf8'));
 await assert.rejects(()=>restoreLocal({path:packet,target,uid:OTHER,key:KEY}),/owner/);
 await assert.rejects(()=>restoreLocal({path:packet,target,uid:UID,key:Buffer.alloc(32,5)}));
 await assert.rejects(()=>restoreLocal({path:packet,target:'libsql://example.invalid',uid:UID,key:KEY}),/local file path/);
 const wrong=join(folder,'tampered.json');
 await writeFile(wrong,JSON.stringify({...raw,sha256:'0'.repeat(64)}));
 await assert.rejects(()=>restoreLocal({path:wrong,target,uid:UID,key:KEY}),/integrity/);
 // Authorized but invalid payload (simulate corrupt legacy data) must also fail owner/workspace checks.
 const foreign=JSON.parse(backup.unpack(raw.payload,KEY));foreign.tables.mn_workspaces[0].uid=OTHER;
 const payload=JSON.stringify(foreign);
 await writeFile(wrong,JSON.stringify({...raw,payload:backup.pack(payload,KEY),sha256:createHash('sha256').update(payload).digest('hex')}));
 await assert.rejects(()=>restoreLocal({path:wrong,target,uid:UID,key:KEY}),/Foreign owner/);
 await assert.rejects(()=>stat(target),/ENOENT/);
 await writeFile(target,'Existing data stays');
 await assert.rejects(()=>restoreLocal({path:packet,target,uid:UID,key:KEY}),/EEXIST/);
 assert.equal(await readFile(target,'utf8'),'Existing data stays');
});
