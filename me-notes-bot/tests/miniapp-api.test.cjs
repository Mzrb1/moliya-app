'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {createHmac}=require('node:crypto');
const {createClient}=require('@libsql/client');
const {validateInitData}=require('../miniapp-auth.cjs');
const {makeFinanceApi,prepareEntries,updateId}=require('../miniapp-api.cjs');

const TOKEN='123456:FAKE_TOKEN_ONLY_FOR_UNIT_TESTS';
function makeSigned(uid=12345,authDate=Math.floor(Date.now()/1000),withSignature=false){
 const user=JSON.stringify({id:uid,first_name:'Unit Test'});
 const fields=new URLSearchParams({auth_date:String(authDate),user});
 if(withSignature)fields.set('signature','telegram-signed-data-for-test_only');
 const payload=[...fields].map(([k,v])=>k+'='+v).sort().join('\n');
 const secret=createHmac('sha256','WebAppData').update(TOKEN).digest();
 fields.set('hash',createHmac('sha256',secret).update(payload).digest('hex'));
 return fields.toString();
}
async function freshDb(options={}){
 const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
 const dir=options.file?fs.mkdtempSync(path.join(os.tmpdir(),'me-notes-finance-')):null;
 const db=createClient({url:dir?'file:'+path.join(dir,'test.db'):':memory:'});
 if(dir){const close=db.close.bind(db);db.close=()=>{close();fs.rmSync(dir,{recursive:true,force:true});};}
 await db.batch([
  'CREATE TABLE mn_users(uid TEXT PRIMARY KEY, active TEXT)',
  'CREATE TABLE mn_workspaces(id TEXT PRIMARY KEY, uid TEXT NOT NULL, kind TEXT NOT NULL, name TEXT NOT NULL, created TEXT NOT NULL)',
  'CREATE TABLE mn_transactions(id TEXT PRIMARY KEY, uid TEXT NOT NULL,workspace_id TEXT NOT NULL,update_id INTEGER NOT NULL UNIQUE,kind TEXT NOT NULL,category TEXT NOT NULL,amount INTEGER NOT NULL CHECK(amount>0),note TEXT,day TEXT NOT NULL,created TEXT NOT NULL)',
  'CREATE TABLE mn_budgets(workspace_id TEXT NOT NULL,month TEXT NOT NULL,category TEXT NOT NULL,limit_amount INTEGER NOT NULL CHECK(limit_amount>=0),PRIMARY KEY(workspace_id,month,category))',
  {sql:'INSERT INTO mn_users(uid,active) VALUES(?,?)',args:['111','personal-111']},
  {sql:'INSERT INTO mn_workspaces(id,uid,kind,name,created) VALUES(?,?,?,?,?)',args:['personal-111','111','personal','Shaxsiy','2026-11-13']},
  {sql:'INSERT INTO mn_users(uid,active) VALUES(?,?)',args:['222','personal-222']},
  {sql:'INSERT INTO mn_workspaces(id,uid,kind,name,created) VALUES(?,?,?,?,?)',args:['personal-222','222','personal','Begona','2026-11-13']}
 ],'write');
 const api=makeFinanceApi({db,botToken:TOKEN,ensure:async()=>{},...options});
 await api.init();
 return {db,api};
}
test('Telegram haqiqiy signed initData o‘tadi',()=>{
 assert.equal(validateInitData(makeSigned(),TOKEN).uid,'12345');
});
test('Modern Telegram initData with signature is accepted by bot-token HMAC',()=>{
 assert.equal(validateInitData(makeSigned(12345,Math.floor(Date.now()/1000),true),TOKEN).uid,'12345');
});
test('Changing Telegram signature field invalidates HMAC',()=>{
 const signed=makeSigned(12345,Math.floor(Date.now()/1000),true);
 assert.throws(()=>validateInitData(signed.replace('telegram-signed-data-for-test_only','tampered-value'),TOKEN));
});
test('Telegram foydalanuvchi ID ni almashtirib bo‘lmaydi',()=>{
 const signed=makeSigned(),forged=signed.replace('12345','99999');
 assert.throws(()=>validateInitData(forged,TOKEN));
});
test('Telegram boshqa bot tokenini qabul qilmaydi',()=>assert.throws(()=>validateInitData(makeSigned(),'OTHER_TOKEN')));
test('Eski sessiya bloklanadi',()=>assert.throws(()=>validateInitData(makeSigned(123,Math.floor(Date.now()/1000)-172800),TOKEN)));
test('Imzosiz so‘rov rad qilinadi',()=>assert.throws(()=>validateInitData('user=123&auth_date=1',TOKEN)));
test('Takroriy imzolangan maydonlar rad qilinadi',()=>assert.throws(()=>validateInitData(makeSigned()+'&user=oops',TOKEN)));
test('Brauzerdan yuborilgan kirimlar tekshiriladi',()=>{
 assert.equal(prepareEntries([{kind:'expense',date:'2026-11-13',amount:25000,note:"yo‘lga"}],'personal')[0].category,'Transport');
 assert.throws(()=>prepareEntries([{kind:'expense',date:'2026-11-13',amount:-1,note:'yo‘lga'}],'personal'));
 assert.throws(()=>prepareEntries([{kind:'expense',date:'2026-11-13',amount:10,category:'xaker',note:'yo‘lga'}],'personal'));
});
test('Har bir offline amal va qator IDi takrorlanmaydi',()=>{
 const ids=new Set(Array.from({length:20},(_,i)=>updateId('web_AAAAAAA00001',i)));
 assert.equal(ids.size,20);
 assert.ok([...ids].every(Number.isSafeInteger));
});
test('Yozuv bir marta saqlanadi, API retry duplicate qilmaydi',async()=>{
 const {db,api}=await freshDb();
 const op={op_id:'web_aaaaaaaa00001',workspace_id:'personal-111',action:'add',entry:{kind:'expense',amount:25000,date:'2026-11-13',note:'taksi'}};
 assert.equal((await api.execute('111',op)).saved,1);
 assert.equal((await api.execute('111',op)).already,true);
 const report=await api.ledger('111','personal-111','2026-11');
 assert.equal(report.totals.expense,25000);
 assert.equal(report.transactions.length,1);
 db.close();
});
test('Chat bilan bitta Turso jadvali ishlatiladi',async()=>{
 const {db,api}=await freshDb();
 await db.execute({sql:'INSERT INTO mn_transactions(id,uid,workspace_id,update_id,kind,category,amount,note,day,created) VALUES(?,?,?,?,?,?,?,?,?,?)',
  args:['chat-1','111','personal-111',9000000,'expense','Transport',18000,'yo‘lga','2026-11-13','2026-11-13']});
 await api.execute('111',{op_id:'web_aaaaaaaa00002',workspace_id:'personal-111',action:'add',entry:{kind:'expense',amount:98000,date:'2026-11-13',note:'tushlik'}});
 const report=await api.ledger('111','personal-111','2026-11');
 assert.equal(report.totals.expense,116000);
 assert.equal(report.transactions.length,2);
 db.close();
});
test('Begona foydalanuvchining hisobi ko‘rinmaydi',async()=>{
 const {db,api}=await freshDb();
 await assert.rejects(()=>api.ledger('222','personal-111','2026-11'));
 await assert.rejects(()=>api.execute('222',{op_id:'web_aaaaaaaa00003',workspace_id:'personal-111',action:'add',entry:{kind:'expense',amount:1,date:'2026-11-13',note:'test'}}));
 db.close();
});
test('Ro‘yxat 2 xarajat atomik saqlanadi',async()=>{
 const {db,api}=await freshDb();
 const op={op_id:'web_aaaaaaaa00004',workspace_id:'personal-111',action:'add_many',entries:[
  {kind:'expense',amount:18000,date:'2026-11-13',note:'yo‘lga'},
  {kind:'expense',amount:98000,date:'2026-11-13',note:'tushlik'}
 ]};
 await api.execute('111',op);
 assert.equal((await api.ledger('111','personal-111','2026-11')).totals.expense,116000);
 await api.execute('111',op);
 assert.equal((await api.ledger('111','personal-111','2026-11')).transactions.length,2);
 db.close();
});
test('Xato qatordan hech bir ro‘yxat yozuvi saqlanmaydi',async()=>{
 const {db,api}=await freshDb();
 await assert.rejects(()=>api.execute('111',{op_id:'web_aaaaaaaa00005',workspace_id:'personal-111',action:'add_many',entries:[
  {kind:'expense',amount:18000,date:'2026-11-13',note:'yo‘lga'},
  {kind:'expense',amount:0,date:'2026-11-13',note:'noto‘g‘ri'}]}));
 assert.equal((await api.ledger('111','personal-111','2026-11')).transactions.length,0);
 db.close();
});
test('Qat’iy limit chat jadvaliga yoziladi',async()=>{
 const {db,api}=await freshDb();
 await api.execute('111',{op_id:'web_aaaaaaaa00006',workspace_id:'personal-111',action:'budget',month:'2026-11',category:'Transport',limit:200000});
 const report=await api.ledger('111','personal-111','2026-11');
 assert.equal(report.budgets.Transport,200000);
 db.close();
});
test('Eski yozuvlarni import qilish qayta yuborilganda ikki marta yozmaydi',async()=>{
 const {db,api}=await freshDb();
 const entry={source_id:'oldtx1',date:'2026-11-13',kind:'expense',amount:120000,category:'Transport',note:'taksi'};
 await api.execute('111',{op_id:'web_aaaaaaaa00007',workspace_id:'personal-111',action:'import',source_workspace:'legacy1',source_kind:'personal',entries:[entry]});
 await api.execute('111',{op_id:'web_aaaaaaaa00008',workspace_id:'personal-111',action:'import',source_workspace:'legacy1',source_kind:'personal',entries:[entry]});
 assert.equal((await api.ledger('111','personal-111','2026-11')).totals.expense,120000);
 db.close();
});
test('Import boshqa hisob turiga o‘tmaydi',async()=>{
 const {db,api}=await freshDb();
 await assert.rejects(()=>api.execute('111',{op_id:'web_aaaaaaaa00009',workspace_id:'personal-111',action:'import',source_workspace:'legacy1',source_kind:'family',
 entries:[{source_id:'oldtx1',date:'2026-11-13',kind:'expense',amount:120000,category:'Transport',note:'taksi'}]}));
 db.close();
});
test('Importdagi original kategoriya mos bo‘lmasa izohda saqlanadi',async()=>{
 const {db,api}=await freshDb();
 await api.execute('111',{op_id:'web_aaaaaaaa00010',workspace_id:'personal-111',action:'import',source_workspace:'legacy1',source_kind:'personal',
 entries:[{source_id:'oldtx2',date:'2026-11-13',kind:'expense',amount:50000,category:'Uy hayvonlari',note:'mushuk yemagi'}]});
 const r=await api.ledger('111','personal-111','2026-11');
 assert.equal(r.transactions[0].category,'Boshqa');
 assert.match(r.transactions[0].note,/Uy hayvonlari/);
 db.close();
});
test('O‘chirish qayta yuborilsa yozuv qayta paydo bo‘lmaydi',async()=>{
 const {db,api}=await freshDb();
 await api.execute('111',{op_id:'web_aaaaaaaa00011',workspace_id:'personal-111',action:'add',entry:{kind:'expense',amount:100,date:'2026-11-13',note:'non'}});
 const report=await api.ledger('111','personal-111','2026-11');
 const del={op_id:'web_aaaaaaaa00012',workspace_id:'personal-111',action:'delete',transaction_id:report.transactions[0].id};
 await api.execute('111',del);
 await api.execute('111',del);
 assert.equal((await api.ledger('111','personal-111','2026-11')).transactions.length,0);
 db.close();
});


test('Mini App custom categories are stored separately per account',async()=>{
 const {db,api}=await freshDb();
 const op={op_id:'web_custom_category_00001',workspace_id:'personal-111',action:'category_add',kind:'expense',name:'Uy hayvonlari'};
 await api.execute('111',op);
 assert.equal((await api.execute('111',op)).already,true);
 const a=await api.ledger('111','personal-111','2026-11');
 const b=await api.ledger('222','personal-222','2026-11');
 assert.ok(a.category_options.expense.includes('Uy hayvonlari'));
 assert.ok(!b.category_options.expense.includes('Uy hayvonlari'));
 db.close();
});
test('Custom keyword controls automatic chat category selection',async()=>{
 const {db,api}=await freshDb();
 const wid='personal-111';
 await api.execute('111',{op_id:'web_custom_keyword_00001',workspace_id:wid,action:'category_add',kind:'expense',name:'Uy hayvonlari'});
 await api.execute('111',{op_id:'web_custom_keyword_00002',workspace_id:wid,action:'keyword_add',kind:'expense',category:'Uy hayvonlari',word:'mushuk'});
 const prefs=await api.preferences({id:wid,kind:'personal'});
 const F=require('../../me-notes-sahifalab/finance-core.js');
 assert.equal(F.categoryFor({categories:prefs.categories,keywords:prefs.keywords},'expense','mushukka'), 'Uy hayvonlari');
 await api.execute('111',{op_id:'web_custom_keyword_00003',workspace_id:wid,action:'keyword_delete',kind:'expense',category:'Uy hayvonlari',word:'mushuk'});
 const after=await api.preferences({id:wid,kind:'personal'});
 assert.equal(after.keywords.expense['Uy hayvonlari']?.length||0,0);
 db.close();
});
test('Duplicate keyword for a different category is rejected',async()=>{
 const {db,api}=await freshDb();
 await api.execute('111',{op_id:'web_kw_unique_00001',workspace_id:'personal-111',action:'keyword_add',kind:'expense',category:'Transport',word:'mytrip'});
 await assert.rejects(()=>api.execute('111',{op_id:'web_kw_unique_00002',workspace_id:'personal-111',action:'keyword_add',kind:'expense',category:'Oziq-ovqat',word:'mytrip'}));
 db.close();
});
test('Edit transaction updates amount, category and date without creating duplicate row',async()=>{
 const {db,api}=await freshDb();
 await api.execute('111',{op_id:'web_edit_transaction_00001',workspace_id:'personal-111',action:'add',entry:{kind:'expense',amount:98000,date:'2026-11-13',note:'Tushlik'}});
 const prior=await api.ledger('111','personal-111','2026-11');
 const tx=prior.transactions[0];
 const op={op_id:'web_edit_transaction_00002',workspace_id:'personal-111',action:'edit',transaction_id:tx.id,
  entry:{kind:'expense',amount:18000,category:'Transport',date:'2026-11-14',note:'yo‘lga'}};
 assert.equal((await api.execute('111',op)).updated,1);
 assert.equal((await api.execute('111',op)).already,true);
 const after=await api.ledger('111','personal-111','2026-11');
 assert.equal(after.transactions.length,1);
 assert.equal(after.transactions[0].id,tx.id);
 assert.equal(after.transactions[0].amount,18000);
 assert.equal(after.transactions[0].category,'Transport');
 assert.equal(after.transactions[0].date,'2026-11-14');
 db.close();
});
test('Editing another person transaction cannot alter it',async()=>{
 const {db,api}=await freshDb();
 await api.execute('111',{op_id:'web_edit_ownership_001',workspace_id:'personal-111',action:'add',entry:{kind:'expense',amount:98000,date:'2026-11-13',note:'Tushlik'}});
 const tx=(await api.ledger('111','personal-111','2026-11')).transactions[0];
 await assert.rejects(()=>api.execute('222',{op_id:'web_edit_ownership_002',workspace_id:'personal-222',action:'edit',transaction_id:tx.id,entry:{amount:1}}));
 assert.equal((await api.ledger('111','personal-111','2026-11')).totals.expense,98000);
 db.close();
});
test('Built-in categories cannot be deleted',async()=>{
 const {db,api}=await freshDb();
 await assert.rejects(()=>api.execute('111',{op_id:'web_delete_default_001',workspace_id:'personal-111',action:'category_delete',kind:'expense',name:'Transport'}));
 db.close();
});
test('Used extra category cannot be deleted or orphan existing rows',async()=>{
 const {db,api}=await freshDb();
 const wid='personal-111';
 await api.execute('111',{op_id:'web_add_extra_category_001',workspace_id:wid,action:'category_add',kind:'expense',name:'Uy hayvonlari'});
 await api.execute('111',{op_id:'web_add_extra_tx_00001',workspace_id:wid,action:'add',entry:{kind:'expense',amount:13000,date:'2026-11-13',category:'Uy hayvonlari',note:'mushuk yemagi'}});
 await assert.rejects(()=>api.execute('111',{op_id:'web_delete_extra_cat_001',workspace_id:wid,action:'category_delete',kind:'expense',name:'Uy hayvonlari'}));
 assert.equal((await api.ledger('111',wid,'2026-11')).totals.expense,13000);
 db.close();
});
test('Custom categories still honor monthly fixed limits',async()=>{
 const {db,api}=await freshDb();
 const wid='personal-111';
 await api.execute('111',{op_id:'web_add_custom_cat_001',workspace_id:wid,action:'category_add',kind:'expense',name:'Uy hayvonlari'});
 await api.execute('111',{op_id:'web_add_custom_budget_001',workspace_id:wid,action:'budget',month:'2026-11',category:'Uy hayvonlari',limit:25000});
 const ledger=await api.ledger('111',wid,'2026-11');
 assert.equal(ledger.categories.find(x=>x.category==='Uy hayvonlari').limit,25000);
 db.close();
});


test('Monthly history separates October and November for one user',async()=>{
 const {db,api}=await freshDb();
 await api.execute('111',{op_id:'web_months_one_00001',workspace_id:'personal-111',action:'add',entry:{kind:'income',amount:50000,date:'2026-10-31',note:'October salary',category:'Maosh'}});
 await api.execute('111',{op_id:'web_months_two_00002',workspace_id:'personal-111',action:'add',entry:{kind:'expense',amount:8000,date:'2026-11-01',note:'taksi'}});
 const october=await api.ledger('111','personal-111','2026-10');
 const november=await api.ledger('111','personal-111','2026-11');
 assert.equal(october.totals.income,50000);
 assert.equal(october.totals.expense,0);
 assert.equal(november.totals.income,0);
 assert.equal(november.totals.expense,8000);
 const months=await api.monthHistory('111','personal-111');
 assert.equal(months.find(m=>m.month==='2026-10').count,1);
 assert.equal(months.find(m=>m.month==='2026-11').count,1);
 assert.ok(!((await api.monthHistory('222','personal-222')).some(m=>m.month==='2026-10')));
 db.close();
});
test('Closing a past month preserves rows and makes them read-only',async()=>{
 const {db,api}=await freshDb();
 const wid='personal-111',month='2026-10';
 await api.execute('111',{op_id:'web_archived_add_001',workspace_id:wid,action:'add',
  entry:{kind:'expense',amount:55000,date:'2026-10-21',note:'bozorga'}});
 const tx=(await api.ledger('111',wid,month)).transactions[0];
 const archive={op_id:'web_month_close_001',workspace_id:wid,action:'month_close',month};
 await api.execute('111',archive);
 assert.equal((await api.execute('111',archive)).already,true);
 const ledger=await api.ledger('111',wid,month);
 assert.equal(ledger.totals.expense,55000);
 assert.ok(ledger.closed_at);
 await assert.rejects(()=>api.execute('111',{op_id:'web_archived_add_002',workspace_id:wid,action:'add',entry:{kind:'expense',amount:100,date:'2026-10-21',note:'non'}}),/arxivlangan/);
 await assert.rejects(()=>api.execute('111',{op_id:'web_archived_edit_003',workspace_id:wid,action:'edit',transaction_id:tx.id,entry:{amount:1000}}),/arxivlangan/);
 await assert.rejects(()=>api.execute('111',{op_id:'web_archived_del_004',workspace_id:wid,action:'delete',transaction_id:tx.id}),/arxivlangan/);
 await assert.rejects(()=>api.execute('111',{op_id:'web_archived_budget_005',workspace_id:wid,action:'budget',month,category:'Transport',limit:200000}),/arxivlangan/);
 const newer=await api.execute('111',{op_id:'web_new_month_ok_006',workspace_id:wid,action:'add',
  entry:{kind:'expense',amount:7000,date:'2026-11-01',note:'taksi'}});
 assert.equal(newer.saved,1);
 assert.equal((await api.ledger('111',wid,'2026-11')).totals.expense,7000);
 const backup=await api.exportMonth('111',wid,month);
 assert.equal(backup.transactions.length,1);
 assert.equal(backup.totals.expense,55000);
 assert.ok(backup.closed_at);
 db.close();
});
test('Reopen archived month allows editing without altering another month',async()=>{
 const {db,api}=await freshDb();
 const wid='personal-111';
 await api.execute('111',{op_id:'web_reopen_close_001',workspace_id:wid,action:'month_close',month:'2026-10'});
 assert.ok((await api.ledger('111',wid,'2026-10')).closed_at);
 await api.execute('111',{op_id:'web_reopen_action_001',workspace_id:wid,action:'month_reopen',month:'2026-10'});
 assert.equal((await api.ledger('111',wid,'2026-10')).closed_at,null);
 const r=await api.execute('111',{op_id:'web_reopen_insert_001',workspace_id:wid,action:'add',
  entry:{kind:'expense',amount:11000,date:'2026-10-02',note:'yo‘lga'}});
 assert.equal(r.saved,1);
 assert.equal((await api.ledger('111',wid,'2026-11')).transactions.length,0);
 db.close();
});
test('Current month cannot be accidentally closed',async()=>{
 const {db,api}=await freshDb();
 const F=require('../../me-notes-sahifalab/finance-core.js');
 await assert.rejects(()=>api.execute('111',{op_id:'web_close_current_001',workspace_id:'personal-111',action:'month_close',month:F.today().slice(0,7)}),/Faqat tugagan/);
 db.close();
});
test('Archived month cannot be changed through old offline import',async()=>{
 const {db,api}=await freshDb();
 await api.execute('111',{op_id:'web_import_close_001',workspace_id:'personal-111',action:'month_close',month:'2026-10'});
 await assert.rejects(()=>api.execute('111',{op_id:'web_import_closed_002',workspace_id:'personal-111',action:'import',source_workspace:'old_my_personal',source_kind:'personal',
  entries:[{source_id:'old002',kind:'expense',amount:99000,date:'2026-10-10',category:'Transport',note:'taksi'}]}),/arxivlangan/);
 assert.equal((await api.ledger('111','personal-111','2026-10')).transactions.length,0);
 db.close();
});
test('An attacker cannot archive or export another user workspace',async()=>{
 const {db,api}=await freshDb();
 await assert.rejects(()=>api.execute('222',{op_id:'web_cross_user_close_001',workspace_id:'personal-111',action:'month_close',month:'2026-10'}));
 await assert.rejects(()=>api.exportMonth('222','personal-111','2026-10'));
 await assert.rejects(()=>api.monthHistory('222','personal-111'));
 db.close();
});
test('Monthly cloud backup includes budgets and month metadata',async()=>{
 const {db,api}=await freshDb();
 await api.execute('111',{op_id:'web_export_budget_001',workspace_id:'personal-111',action:'budget',month:'2026-10',category:'Transport',limit:140000});
 const exported=await api.exportMonth('111','personal-111','2026-10');
 assert.equal(exported.format,'me-notes-finance-month-v1');
 assert.equal(exported.month,'2026-10');
 assert.equal(exported.budgets.Transport,140000);
 assert.equal(exported.workspace.kind,'personal');
 db.close();
});


test('Tanlangan oy testi bir operatsiyada zaxiralanib tozalanadi, oylik maosh ham',async()=>{
 const {db,api}=await freshDb(),wid='personal-111';
 await api.execute('111',{op_id:'web_reset_add_salary_0001',workspace_id:wid,action:'add',entry:{kind:'income',amount:5600000,category:'Maosh',date:'2026-11-13',note:'test maosh'}});
 await api.execute('111',{op_id:'web_reset_add_taxi_00002',workspace_id:wid,action:'add',entry:{kind:'expense',amount:18000,date:'2026-11-13',note:'yo‘lga'}});
 await api.execute('111',{op_id:'web_reset_add_oct_00003',workspace_id:wid,action:'add',entry:{kind:'expense',amount:12000,date:'2026-10-13',note:'taksi'}});
 await api.execute('111',{op_id:'web_reset_budget_00004',workspace_id:wid,action:'budget',month:'2026-11',category:'Transport',limit:200000});
 const op={op_id:'web_reset_month_00005',workspace_id:wid,action:'month_clear',month:'2026-11',include_budgets:true,confirm:'TOZALA'};
 const cleared=await api.execute('111',op);
 assert.equal(cleared.cleared,2);
 assert.equal(cleared.cleared_budgets,1);
 assert.equal((await api.execute('111',op)).already,true);
 const now=await api.ledger('111',wid,'2026-11');
 assert.equal(now.totals.income,0);
 assert.equal(now.totals.expense,0);
 assert.deepEqual(now.budgets,{});
 assert.equal(now.reset_backup.count,2);
 assert.equal(now.reset_backup.income,5600000);
 assert.equal((await api.ledger('111',wid,'2026-10')).totals.expense,12000);
 assert.equal((await api.ledger('222','personal-222','2026-11')).reset_backup,null);
 db.close();
});
test('Tozalashdan so‘ng asl IDlar, daromad va limitlar qayta tiklanadi',async()=>{
 const {db,api}=await freshDb(),wid='personal-111';
 await api.execute('111',{op_id:'web_clean_salary_00001',workspace_id:wid,action:'add',entry:{kind:'income',amount:5000000,category:'Maosh',date:'2026-11-13',note:'test'}});
 await api.execute('111',{op_id:'web_clean_budget_00001',workspace_id:wid,action:'budget',month:'2026-11',category:'Transport',limit:300000});
 const id=(await api.ledger('111',wid,'2026-11')).transactions[0].id;
 await api.execute('111',{op_id:'web_clean_month_00001',workspace_id:wid,action:'month_clear',month:'2026-11',include_budgets:true,confirm:'TOZALA'});
 const restored=await api.execute('111',{op_id:'web_clean_restore_0001',workspace_id:wid,action:'month_unclear',month:'2026-11',confirm:'TIKLA'});
 assert.equal(restored.restored,1);
 assert.equal(restored.restored_budgets,1);
 const after=await api.ledger('111',wid,'2026-11');
 assert.equal(after.transactions[0].id,id);
 assert.equal(after.totals.income,5000000);
 assert.equal(after.budgets.Transport,300000);
 assert.equal(after.reset_backup,null);
 db.close();
});
test('Tasdiqsiz va begona hisobda oy tozalash rad etiladi',async()=>{
 const {db,api}=await freshDb(),wid='personal-111';
 await assert.rejects(()=>api.execute('111',{op_id:'web_missing_confirm_1',workspace_id:wid,action:'month_clear',month:'2026-11',include_budgets:true}),/tasdiq/);
 await assert.rejects(()=>api.execute('222',{op_id:'web_wrong_user_0001',workspace_id:wid,action:'month_clear',month:'2026-11',include_budgets:true,confirm:'TOZALA'}));
 db.close();
});
test('Tozalashdan so‘ng yangi real yozuv bor oyga zaxirani ko‘r-ko‘rona tiklamaydi',async()=>{
 const {db,api}=await freshDb(),wid='personal-111';
 await api.execute('111',{op_id:'web_reset_existing_0001',workspace_id:wid,action:'add',entry:{kind:'expense',amount:10000,date:'2026-11-13',note:'taksi'}});
 await api.execute('111',{op_id:'web_reset_first_00001',workspace_id:wid,action:'month_clear',month:'2026-11',include_budgets:false,confirm:'TOZALA'});
 await api.execute('111',{op_id:'web_reset_new_real_001',workspace_id:wid,action:'add',entry:{kind:'expense',amount:20000,date:'2026-11-14',note:'non'}});
 await assert.rejects(()=>api.execute('111',{op_id:'web_reset_restore_no_1',workspace_id:wid,action:'month_unclear',month:'2026-11',confirm:'TIKLA'}),/xavfsizligi/);
 assert.equal((await api.ledger('111',wid,'2026-11')).totals.expense,20000);
 await assert.rejects(()=>api.execute('111',{op_id:'web_reset_again_00111',workspace_id:wid,action:'month_clear',month:'2026-11',include_budgets:false,confirm:'TOZALA'}),/oldingi tozalash/);
 db.close();
});
test('Arxivlangan oy tozalanmaydi va tarixga tegilmaydi',async()=>{
 const {db,api}=await freshDb(),wid='personal-111';
 await api.execute('111',{op_id:'web_restrict_oct_close',workspace_id:wid,action:'month_close',month:'2026-10'});
 await assert.rejects(()=>api.execute('111',{op_id:'web_restrict_oct_reset',workspace_id:wid,action:'month_clear',month:'2026-10',include_budgets:false,confirm:'TOZALA'}),/arxivlangan/);
 db.close();
});


test('User opens a named account, sees it once, and cannot create a duplicate',async()=>{
 const {db,api}=await freshDb();
 const id='personal-111';
 const create={op_id:'ws_add_family_111111',workspace_id:id,action:'new_workspace',new_kind:'family',name:'Oilamiz'};
 const first=await api.execute('111',create);
 assert.ok(first.workspace_id);
 assert.equal((await api.execute('111',create)).already,true);
 const listed=await api.workspaces('111');
 assert.equal(listed.workspaces.length,2);
 assert.equal(listed.active,first.workspace_id);
 assert.equal(listed.workspaces[1].name,'Oilamiz');
 await assert.rejects(()=>api.execute('111',{...create,op_id:'ws_add_family_again_111'}),/allaqachon/);
 assert.equal((await api.workspaces('222')).workspaces.length,1);
 db.close();
});
test('Account close keeps the original transactions and budgets and can restore them',async()=>{
 const {db,api}=await freshDb();
 const account=(await api.execute('111',{op_id:'ws_for_archive_11111',workspace_id:'personal-111',action:'new_workspace',new_kind:'family',name:'Oilamiz'})).workspace_id;
 await api.execute('111',{op_id:'ws_archive_tx_111111',workspace_id:account,action:'add',
   entry:{kind:'income',amount:500000,date:'2026-11-14',category:'Boshqa',note:'test'}});
 await api.execute('111',{op_id:'ws_archive_budget_111',workspace_id:account,action:'budget',month:'2026-11',category:'Transport',limit:100000});
 const archived=await api.execute('111',{op_id:'ws_archive_act_11111',workspace_id:account,action:'workspace_archive',confirm:'YOP'});
 assert.equal(archived.archived,account);
 const view=await api.workspaces('111');
 assert.equal(view.active,'personal-111');
 assert.equal(view.workspaces.length,1);
 assert.equal(view.archived[0].id,account);
 assert.equal(view.archived[0].records,1);
 await assert.rejects(()=>api.ledger('111',account,'2026-11'),/ruxsat/);
 await assert.rejects(()=>api.execute('111',{op_id:'ws_archive_add_block',workspace_id:account,action:'add',
   entry:{kind:'expense',amount:1000,date:'2026-11-14',note:'blocked'}}),/ruxsat/);
 const restored=await api.execute('111',{op_id:'ws_restore_act_11111',workspace_id:'personal-111',action:'workspace_restore',
  target_workspace_id:account,confirm:'TIKLA'});
 assert.equal(restored.restored,account);
 const data=await api.ledger('111',account,'2026-11');
 assert.equal(data.totals.income,500000);
 assert.equal(data.budgets.Transport,100000);
 assert.equal((await api.workspaces('111')).workspaces.length,2);
 db.close();
});
test('Last account cannot be archived; wrong confirmation rejected',async()=>{
 const {db,api}=await freshDb();
 await assert.rejects(()=>api.execute('111',{op_id:'ws_last_block_111111',workspace_id:'personal-111',action:'workspace_archive',confirm:'YOP'}),/Oxirgi/);
 await assert.rejects(()=>api.execute('111',{op_id:'ws_archive_no_confirm',workspace_id:'personal-111',action:'workspace_archive',confirm:'bad'}),/YOP/);
 assert.equal((await api.workspaces('111')).workspaces.length,1);
 db.close();
});
test('Renaming accounts keeps identity, changes only target and blocks duplicate names',async()=>{
 const {db,api}=await freshDb();
 const account=(await api.execute('111',{op_id:'ws_rename_create_111',workspace_id:'personal-111',action:'new_workspace',new_kind:'business',name:'Biznes-1'})).workspace_id;
 await api.execute('111',{op_id:'ws_rename_execute_111',workspace_id:account,action:'workspace_rename',name:'Savdo'});
 const ws=await api.workspaces('111');
 assert.equal(ws.workspaces.find(x=>x.id===account).name,'Savdo');
 // These names can differ from the original default; test a literal active name as well.
 await assert.rejects(()=>api.execute('111',{op_id:'ws_rename_existing_111',workspace_id:account,action:'workspace_rename',name:'Shaxsiy'}),/nomli boshqa/);
 db.close();
});
test('Archived account cannot be restored by another user',async()=>{
 const {db,api}=await freshDb();
 const account=(await api.execute('111',{op_id:'ws_xuser_created_111',workspace_id:'personal-111',action:'new_workspace',new_kind:'business',name:'X Biznes'})).workspace_id;
 await api.execute('111',{op_id:'ws_xuser_archive_111',workspace_id:account,action:'workspace_archive',confirm:'YOP'});
 await assert.rejects(()=>api.execute('222',{op_id:'ws_xuser_restore_222',workspace_id:'personal-222',
   action:'workspace_restore',target_workspace_id:account,confirm:'TIKLA'}),/Tiklanadigan/);
 await assert.rejects(()=>api.execute('222',{op_id:'ws_xuser_close_222',workspace_id:account,action:'workspace_archive',confirm:'YOP'}),/ruxsat/);
 assert.equal((await api.workspaces('222')).archived.length,0);
 db.close();
});


test('Workspace opt-in salary allocation is isolated across personal, family and business accounts',async()=>{
 const {db,api}=await freshDb();
 const day='2026-11-17',month='2026-11';
 const family=(await api.execute('111',{op_id:'ws_alloc_family_new_001',workspace_id:'personal-111',action:'new_workspace',new_kind:'family',name:'Sevarga'})).workspace_id;
 const business=(await api.execute('111',{op_id:'ws_alloc_business_new_001',workspace_id:family,action:'new_workspace',new_kind:'business',name:'Savdo'})).workspace_id;
 await api.execute('111',{op_id:'ws_alloc_personal_pay_1',workspace_id:'personal-111',action:'add',entry:{kind:'income',amount:4000000,date:day,category:'Maosh',note:'oylik'}});
 await api.execute('111',{op_id:'ws_alloc_family_pay_01',workspace_id:family,action:'add',entry:{kind:'income',amount:6000000,date:day,category:'Maosh',note:'oylik'}});
 await api.execute('111',{op_id:'ws_alloc_business_sale_1',workspace_id:business,action:'add',entry:{kind:'income',amount:9000000,date:day,category:'Savdo tushumi',note:'savdo'}});
 await api.execute('111',{op_id:'ws_alloc_business_pay_01',workspace_id:business,action:'add',entry:{kind:'income',amount:2500000,date:day,category:'Maosh',note:'oylik'}});
 let personal=await api.ledger('111','personal-111',month),fam=await api.ledger('111',family,month),biz=await api.ledger('111',business,month);
 assert.equal(personal.allocation_enabled,true);
 assert.equal(personal.plan.salary,4000000);
 assert.equal(fam.allocation_enabled,false);assert.equal(fam.plan,null);
 assert.equal(biz.allocation_enabled,false);assert.equal(biz.plan,null);
 await api.execute('111',{op_id:'ws_alloc_family_toggle_1',workspace_id:family,action:'allocation_toggle',enabled:true});
 fam=await api.ledger('111',family,month);
 assert.equal(fam.allocation_enabled,true);assert.equal(fam.plan.salary,6000000);
 biz=await api.ledger('111',business,month);
 assert.equal(biz.allocation_enabled,false);assert.equal(biz.plan,null);
 await api.execute('111',{op_id:'ws_alloc_business_toggle_1',workspace_id:business,action:'allocation_toggle',enabled:true});
 biz=await api.ledger('111',business,month);
 assert.equal(biz.allocation_enabled,true);
 assert.equal(biz.plan.salary,11500000,'Opt-in business allocation includes all income in that workspace');
 assert.equal(biz.totals.income,11500000,'Split must not create or move transactions');
 personal=await api.ledger('111','personal-111',month);
 assert.equal(personal.plan.salary,4000000);
 await api.execute('111',{op_id:'ws_alloc_family_toggle_0',workspace_id:family,action:'allocation_toggle',enabled:false});
 assert.equal((await api.ledger('111',family,month)).plan,null);
 assert.equal((await api.ledger('111',business,month)).plan.salary,11500000);
 db.close();
});
test('Toggling allocation is owned, strictly boolean, idempotent and preserved on archive',async()=>{
 const {db,api}=await freshDb();
 const family=(await api.execute('111',{op_id:'ws_alloc_guard_family_new',workspace_id:'personal-111',action:'new_workspace',new_kind:'family',name:'Oilaviy reja'})).workspace_id;
 await assert.rejects(()=>api.execute('222',{op_id:'ws_alloc_guard_other_user',workspace_id:family,action:'allocation_toggle',enabled:true}),/ruxsat/);
 await assert.rejects(()=>api.execute('111',{op_id:'ws_alloc_guard_invalid',workspace_id:family,action:'allocation_toggle',enabled:'true'}),/noto‘g‘ri/);
 const update={op_id:'ws_alloc_guard_enable_001',workspace_id:family,action:'allocation_toggle',enabled:true};
 assert.equal((await api.execute('111',update)).allocation_enabled,true);
 assert.equal((await api.execute('111',update)).already,true);
 let row=await db.execute({sql:'SELECT enabled,uid FROM mn_workspace_allocation WHERE workspace_id=?',args:[family]});
 assert.equal(row.rows.length,1);assert.equal(Number(row.rows[0].enabled),1);assert.equal(row.rows[0].uid,'111');
 await api.execute('111',{op_id:'ws_alloc_guard_archive_01',workspace_id:family,action:'workspace_archive',confirm:'YOP'});
 await api.execute('111',{op_id:'ws_alloc_guard_restore_01',workspace_id:'personal-111',action:'workspace_restore',target_workspace_id:family,confirm:'TIKLA'});
 assert.equal((await api.ledger('111',family,'2026-11')).allocation_enabled,true);
 assert.equal((await api.ledger('222','personal-222','2026-11')).allocation_enabled,true);
 db.close();
});

test('Investment records are isolated, updateable and not cash-flow',async()=>{
 const {db,api}=await freshDb();
 const w='personal-111',month='2026-11';
 const before=await api.ledger('111',w,month);
 await api.execute('111',{op_id:'investment_test_op_001',workspace_id:w,action:'investment_save',investment:{name:'Oltin',principal:2000000,value:2200000}});
 let after=await api.ledger('111',w,month);
 assert.deepEqual(after.investments,[{name:'Oltin',principal:2000000,value:2200000}]);
 assert.deepEqual(after.totals,before.totals);
 await api.execute('111',{op_id:'investment_test_op_002',workspace_id:w,action:'investment_save',investment:{name:'Oltin',principal:2000000,value:1800000}});
 after=await api.ledger('111',w,'2026-12');
 assert.equal(after.investments[0].value,1800000);
 const other=(await api.execute('111',{op_id:'investment_test_ws_001',workspace_id:w,action:'new_workspace',new_kind:'family',name:'Investment Test'})).workspace_id;
 assert.deepEqual((await api.ledger('111',other,month)).investments,[]);
 await assert.rejects(()=>api.execute('111',{op_id:'investment_test_op_003',workspace_id:w,action:'investment_save',investment:{name:'Bad',principal:100,value:-1}}));
 db.close();
});

test('Opening confirmation is a balance checkpoint, not new income or a duplicate allocation',async()=>{
 const {db,api}=await freshDb();const w='personal-111',month=require('../../me-notes-sahifalab/finance-core.js').today().slice(0,7);
 const [y,m]=month.split('-').map(Number),prev=(m===1?y-1:y)+'-'+String(m===1?12:m-1).padStart(2,'0'),next=(m===12?y+1:y)+'-'+String(m===12?1:m+1).padStart(2,'0');
 await api.execute('111',{op_id:'opening_prior_entry_1',workspace_id:w,action:'add',entry:{kind:'income',amount:750000,date:prev+'-01',category:'Maosh',note:'oylik'}});
 let before=await api.ledger('111',w,month);assert.equal(before.totals.opening_balance,750000);assert.equal(before.opening_confirmation.confirmed,null);
 const op={op_id:'opening_confirm_test_1',workspace_id:w,action:'opening_confirm',month,amount:700000};await api.execute('111',op);await api.execute('111',op);
 await api.execute('111',{op_id:'opening_current_entry_1',workspace_id:w,action:'add',entry:{kind:'income',amount:3560000,date:month+'-01',category:'Maosh',note:'oylik'}});
 const result=await api.ledger('111',w,month);assert.equal(result.totals.opening_balance,700000);assert.equal(result.totals.income,3560000);assert.equal(result.plan.salary,3560000);assert.equal(result.totals.closing_balance,4260000);assert.equal(result.opening_confirmation.confirmed,700000);
 assert.equal((await api.ledger('111',w,next)).totals.opening_balance,4260000);assert.equal((await api.ledger('111',w,prev)).totals.closing_balance,750000);
 await assert.rejects(()=>api.execute('111',{...op,op_id:'opening_invalid_test_1',month:prev}));db.close();
});

test('Wallet history uses confirmed monthly savings and does not change income or duplicate expense',async()=>{
 const {db,api}=await freshDb(),w='personal-111';
 await api.execute('111',{op_id:'wallet_history_income_01',workspace_id:w,action:'add',entry:{kind:'income',amount:4000000,date:'2026-11-01',category:'Maosh',note:'oylik'}});
 await api.execute('111',{op_id:'wallet_history_expense_01',workspace_id:w,action:'add',entry:{kind:'expense',amount:25000,date:'2026-11-02',category:'Transport',note:'taksi'}});
 await db.execute({sql:'INSERT INTO mn_savings_confirmations(uid,workspace_id,month,amount,update_id) VALUES(?,?,?,?,?)',args:['111',w,'2026-11',200000,1]});
 await db.execute({sql:'INSERT INTO mn_savings_confirmations(uid,workspace_id,month,amount,update_id) VALUES(?,?,?,?,?)',args:['111',w,'2026-12',300000,2]});
 const dec=await api.ledger('111',w,'2026-12');
 assert.equal(dec.savings_confirmed,300000);
 assert.equal(dec.wallet_history.find(b=>b.id==='kelajak').totalConfirmed,200000);
 assert.equal(dec.wallet_history.find(b=>b.id==='rozgor').totalExpense,25000);
 assert.equal(dec.totals.income,0);assert.equal(dec.totals.expense,0);
 assert.equal((await api.ledger('111',w,'2026-11')).wallet_history.length,0);
 const other=(await api.execute('111',{op_id:'wallet_history_other_01',workspace_id:w,action:'new_workspace',new_kind:'family',name:'Wallet other'})).workspace_id;
 assert.deepEqual((await api.ledger('111',other,'2026-12')).wallet_history,[]);
 db.close();
});


test('Debt cash, allocation, ownership and duplicate operation integration',async()=>{
 const {db,api}=await freshDb();
 const F=require('../../me-notes-sahifalab/finance-core.js');
 const month=F.today().slice(0,7),workspace_id='personal-111';
 const op={workspace_id,month};
 await api.execute('111',{...op,op_id:'salary_debt_test_1',action:'add',entry:{kind:'income',category:'Maosh',note:'Oylik',amount:5000000,date:F.today()}});
 const before=await api.ledger('111',workspace_id,month);
 const create={...op,op_id:'debt_create_test_1',action:'debt_create',name:'Ali',amount:6000000,months:12};
 const d=await api.execute('111',create);
 assert.equal((await api.execute('111',create)).already,true);
 const after=await api.ledger('111',workspace_id,month);
 assert.equal(after.totals.income,5000000);
 assert.equal(after.totals.closing_balance-before.totals.closing_balance,6000000);
 assert.equal(after.plan.qarz,500000);
 for(const k of ['ehson','kelajak','oyin'])assert.equal(after.plan[k],before.plan[k]);
 const pay={...op,op_id:'debt_payment_test_1',action:'debt_payment',debt_id:d.debt_id,amount:200000};
 await api.execute('111',pay);
 assert.equal((await api.execute('111',pay)).already,true);
 const paid=await api.ledger('111',workspace_id,month);
 assert.equal(paid.totals.expense,0);
 assert.equal(paid.totals.closing_balance,after.totals.closing_balance-200000);
 assert.equal(paid.plan.walletUsage.qarz.spent,200000);
 await assert.rejects(()=>api.execute('222',{...pay,workspace_id:'personal-222',op_id:'debt_payment_other'}));
 await assert.rejects(()=>api.execute('111',{...pay,amount:6000000,op_id:'debt_overpay_test'}));
 const [y,m]=month.split('-').map(Number),next=(m===12?y+1:y)+'-'+String(m===12?1:m+1).padStart(2,'0');
 const future=await api.ledger('111',workspace_id,next);
 assert.equal(future.totals.opening_balance,paid.totals.closing_balance);
 assert.equal(F.debtMonth(future.debts,next).due,800000);
 db.close();
});


test('Quick debt text and corrections share the guarded ledger',async()=>{
 const {db,api}=await freshDb();
 const F=require('../../me-notes-sahifalab/finance-core.js'),month=F.today().slice(0,7);
 let i=0;const run=(action,extra={},uid='111',wid='personal-111')=>api.execute(uid,{op_id:'quick_debt_integration_'+(++i),workspace_id:wid,action,month,...extra});
 const a=await run('debt_quick',{text:'Akamdan 200 ming qarz oldim'});
 const b=await run('debt_quick',{text:'Akamdan 550 ming qarz oldim'});
 const p=await run('debt_quick',{text:'Akamga 300 ming qarzni qaytardim'});
 assert.equal(p.remaining,450000);
 let ledger=await api.ledger('111','personal-111',month);
 assert.equal(ledger.totals.income,0);assert.equal(ledger.totals.expense,0);
 assert.equal(ledger.debt_cash.received,750000);assert.equal(ledger.debt_cash.paid,300000);
 assert.equal(ledger.totals.closing_balance,450000);
 await assert.rejects(()=>run('debt_quick',{text:'Akamga 500 ming qarzni qaytardim'}));
 const paid=ledger.debts.find(d=>d.paid_month>0);
 const payment=paid.payments[0];
 await assert.rejects(()=>run('debt_correct',{target_type:'payment',target_id:payment.id,mode:'edit',amount:payment.amount+750000}));
 await assert.rejects(()=>run('debt_correct',{target_type:'payment',target_id:payment.id,mode:'delete'},'222','personal-222'));
 await assert.rejects(()=>run('debt_correct',{target_type:'loan',target_id:paid.id,mode:'delete'}));
 await assert.rejects(()=>run('debt_correct',{target_type:'loan',target_id:paid.id,mode:'edit',name:'Akam',amount:1}));
 await run('debt_correct',{target_type:'payment',target_id:payment.id,mode:'edit',amount:payment.amount-10000});
 ledger=await api.ledger('111','personal-111',month);
 assert.equal(ledger.debt_cash.paid,290000);
 await run('debt_correct',{target_type:'payment',target_id:payment.id,mode:'delete'});
 ledger=await api.ledger('111','personal-111',month);
 assert.equal(ledger.debt_cash.paid,300000-payment.amount);
 await run('debt_correct',{target_type:'loan',target_id:paid.id,mode:'edit',name:'Akam',amount:paid.principal+10000});
 ledger=await api.ledger('111','personal-111',month);
 assert.equal(ledger.debt_cash.received,760000);
 await run('debt_correct',{target_type:'loan',target_id:paid.id,mode:'delete'});
 ledger=await api.ledger('111','personal-111',month);
 assert.equal(ledger.debts.length,1);
 assert.equal(ledger.totals.closing_balance,ledger.debt_cash.received-ledger.debt_cash.paid);
 await assert.rejects(()=>run('debt_correct',{target_type:'loan',target_id:b.debt_id,mode:'delete',month:'2025-01'}));
 db.close();
});
test('Duplicate quick debt request never double counts',async()=>{
 const {db,api}=await freshDb();
 const F=require('../../me-notes-sahifalab/finance-core.js'),month=F.today().slice(0,7);
 const op={op_id:'quick_debt_idempotent_1',workspace_id:'personal-111',action:'debt_quick',month,text:'Jamshiddan 500 ming qarz ollim'};
 await api.execute('111',op);assert.equal((await api.execute('111',op)).already,true);
 const ledger=await api.ledger('111','personal-111',month);assert.equal(ledger.debt_cash.received,500000);assert.equal(ledger.debts.length,1);
 db.close();
});

test('Legacy repayment conversion changes debt outstanding, not cash twice',async()=>{
 const {db,api}=await freshDb();
 const F=require('../../me-notes-sahifalab/finance-core.js'),month=F.today().slice(0,7);
 const base={workspace_id:'personal-111',month};
 await api.execute('111',{...base,op_id:'legacy_debt_creation',action:'debt_quick',text:'Akamdan 750 ming qarz oldim'});
 await api.execute('111',{...base,op_id:'legacy_expense_creation',action:'add',entry:{kind:'expense',amount:200000,date:F.today(),category:'Qarz va majburiyatlar',note:'akamga qarzni qaytardim'}});
 let ledger=await api.ledger('111','personal-111',month);
 const id=ledger.transactions[0].id;assert.equal(ledger.totals.closing_balance,550000);
 const op={...base,op_id:'legacy_conversion_1',action:'debt_convert_expense',transaction_id:id,confirm:true};
 await api.execute('111',op);
 ledger=await api.ledger('111','personal-111',month);
 assert.equal(ledger.totals.closing_balance,550000);assert.equal(ledger.totals.expense,0);
 assert.equal(ledger.debt_cash.paid,200000);assert.equal(ledger.transactions.length,0);
 assert.equal((await api.execute('111',op)).already,true);
 await assert.rejects(()=>api.execute('111',{...op,op_id:'legacy_conversion_2'}));
 db.close();
});

test('Standard opt-in workspace and 12-month real ledger preserve old records and opening balances',async()=>{
 const {db,api}=await freshDb({standardNew:true});
 try{
 const old='personal-111';const created=await api.execute('111',{op_id:'standard_create_0001',workspace_id:old,action:'new_workspace',new_kind:'personal',name:'Standard test'});
 const wid=created.workspace_id;assert.ok(wid.startsWith('s1-'));
 const initial=await api.ledger('111',wid,'2025-01');assert.equal(initial.category_options.income.length,7);
 assert.equal(initial.category_options.expense.length,16);
 const oldLedger=await api.ledger('111',old,'2025-01');assert.ok(oldLedger.category_options.income.includes('Maosh'));assert.ok(!oldLedger.category_options.income.includes('Asosiy ish'));
 for(let i=1;i<=12;i++){
  const month='2025-'+String(i).padStart(2,'0'),date=month+'-01';
  const op={op_id:'standard_income_'+month,workspace_id:wid,action:'add_many',entries:[{kind:'income',amount:5000000,date,note:'avans'},{kind:'expense',amount:1200000,date,note:'bolaga tufli'}]};
  await api.execute('111',op);await api.execute('111',op);
  const report=await api.ledger('111',wid,month);
  assert.equal(report.transactions.length,2);assert.equal(report.totals.income,5000000);assert.equal(report.totals.expense,1200000);
  assert.equal(report.totals.opening_balance,(i-1)*3800000);assert.equal(report.totals.closing_balance,i*3800000);
  assert.ok(report.transactions.some(x=>x.category==='Asosiy ish'));assert.ok(report.transactions.some(x=>x.category==='Kiyim-kechak'));
  assert.equal(report.plan.salary,5000000);
 }
 const last=await api.ledger('111',wid,'2025-12');assert.equal(last.totals.closing_balance,45600000);
 const previous=await api.ledger('111',old,'2025-12');assert.equal(previous.totals.income,0);
 await assert.rejects(()=>api.ledger('222',wid,'2025-12'));
 }finally{db.close();}
});

test('goal deadline and savings are atomically retained across months, purchase wait supports 24 and 72 hours',async()=>{
 const {db,api}=await freshDb();const w='personal-111',month=require('../../me-notes-sahifalab/finance-core.js').today().slice(0,7);
 try{
 const op={op_id:'goal_deadline_test_01',workspace_id:w,action:'savings_goal',goal:{name:'Maktab',target:2400000,saved:600000,deadline:'2030-09'}};
 await api.execute('111',op);await api.execute('111',op);
 let r=await api.ledger('111',w,month);assert.equal(r.savings_goals[0].saved,600000);assert.equal(r.strategy.deadlines.Maktab,'2030-09');assert.equal(r.totals.income,0);assert.equal(r.totals.expense,0);
 r=await api.ledger('111',w,'2030-09');assert.equal(r.savings_goals[0].saved,600000);assert.equal(r.strategy.deadlines.Maktab,'2030-09');
 await assert.rejects(()=>api.execute('111',{...op,op_id:'goal_invalid_test_02',goal:{...op.goal,deadline:'oops'}}));
 const R=require('../finance-reminders.cjs'),start=Date.now();await R.write(db,'111',w,{action:'purchase',name:'Telefon',amount:100000,hours:72});await R.write(db,'111',w,{action:'purchase',name:'Old client',amount:100000});
 const p=(await R.read(db,'111',w)).purchases;assert.equal(p.length,2);assert.ok(Math.abs(p.find(x=>x.name==='Telefon').due_ms-start-72*3600000)<10000);assert.ok(Math.abs(p.find(x=>x.name==='Old client').due_ms-start-24*3600000)<10000);await assert.rejects(()=>R.write(db,'111',w,{action:'purchase',name:'Invalid',amount:100000,hours:10}));
 }finally{db.close();}
});

test('Bulk bank import is atomic, future-dated, cash-neutral, owned and replay-safe',async()=>{
 const {db,api}=await freshDb();
 try{
  const current=require('../../me-notes-sahifalab/finance-core.js').today().slice(0,7);
  const [y,m]=current.split('-').map(Number),next=(m===12?y+1:y)+'-'+String(m===12?1:m+1).padStart(2,'0');
  const wid='personal-111',op={op_id:'bank_import_test_001',workspace_id:wid,action:'debt_import_bank'};
  const header='/kreditlar '+next+' TASDIQ\n';
  const body={...op,text:header+'Bank A | 120000 | 40000 | 3\nBank B | 50000 | 25000 | 2 | 15'};
  await assert.rejects(()=>api.execute('222',body));
  await assert.rejects(()=>api.execute('111',{...body,text:body.text+'\nInvalid | 1 | 0 | 2'}));
  assert.equal((await db.execute('SELECT COUNT(*) AS n FROM mn_debts')).rows[0].n,0);
  assert.deepEqual(await api.execute('111',body),{count:2,month:next,total:170000,monthly:65000});
  assert.equal((await api.execute('111',{...op,op_id:'bank_import_test_002',text:header+'Bank B|50000|25000|2|15\nbank a|120000|40000|3'})).already,true);
  await assert.rejects(()=>api.execute('111',{...op,text:header+'Bank C | 40000 | 20000 | 2\nBank A | 180000 | 60000 | 3'}));
  assert.equal((await db.execute('SELECT COUNT(*) AS n FROM mn_debts')).rows[0].n,2);
  const before=await api.ledger('111',wid,current),after=await api.ledger('111',wid,next);
  assert.equal(before.debts.length,0);assert.equal(before.upcoming_debts.length,2);assert.equal(before.upcoming_debts.reduce((s,d)=>s+d.principal,0),170000);assert.equal(before.upcoming_debts.reduce((s,d)=>s+d.monthly_due,0),65000);assert.equal(after.debts.length,2);assert.equal(after.upcoming_debts.length,0);assert.equal(before.debt_cash.received,0);assert.equal(before.totals.closing_balance,0);assert.equal((await api.ledger('222','personal-222',current)).upcoming_debts.length,0);
  assert.equal(after.debt_cash.received,0);assert.equal(after.totals.income,0);assert.equal(after.totals.closing_balance,0);
  assert.equal(after.debts.reduce((s,d)=>s+d.monthly_due,0),65000);
 }finally{db.close();}
});

test('confirmed daily gap becomes one real expense; weekly split keeps exact closing balance, owner and date',async()=>{
 const {db,api}=await freshDb({file:true});
 const Daily=require('../daily-balance.cjs'),F=require('../../me-notes-sahifalab/finance-core.js');
 const day=F.today(),month=day.slice(0,7),uid='111',workspace_id='personal-111';
 try{
  await db.execute('CREATE TABLE mn_processed_lists(update_id INTEGER PRIMARY KEY,uid TEXT,workspace_id TEXT,created TEXT)');
  await api.execute(uid,{workspace_id,op_id:'daily-income-1',action:'add',entry:{kind:'income',amount:1000000,date:day,note:'Maosh'}});
  await api.execute(uid,{workspace_id,op_id:'daily-expense-1',action:'add',entry:{kind:'expense',amount:200000,date:day,note:'taksi'}});
  const check=await Daily.save(db,uid,workspace_id,'750000',1101);
  assert.equal(check.expected,800000);assert.equal(check.difference,-50000);
  assert.equal((await api.ledger(uid,workspace_id,month)).totals.closing_balance,800000);
  assert.match(Daily.receipt(check),/\/farq 1101 50000 TASDIQ/);
  assert.equal(Daily.confirmButton(check).reply_markup.inline_keyboard[0][0].callback_data,'mn:gap:1101:50000');
  assert.equal(await Daily.save(db,uid,workspace_id,'1',1101),null);
  await assert.rejects(()=>Daily.confirmExpense(db,'222',workspace_id,{observationId:1101,missing:50000,updateId:1102}));
  await assert.rejects(()=>Daily.confirmExpense(db,uid,workspace_id,{observationId:1101,missing:49999,updateId:1102}));
  const applied=await Daily.confirmExpense(db,uid,workspace_id,{observationId:1101,missing:50000,updateId:1102});
  assert.equal(applied.amount,50000);
  assert.equal((await Daily.confirmExpense(db,uid,workspace_id,{observationId:1101,missing:50000,updateId:1102})).already,true);
  await assert.rejects(()=>Daily.confirmExpense(db,uid,workspace_id,{observationId:1101,missing:50000,updateId:1103}));
  const before=await api.ledger(uid,workspace_id,month);
  assert.deepEqual(before.totals,{income:1000000,expense:250000,net:750000,opening_balance:0,closing_balance:750000});
  assert.equal(before.transactions.find(t=>t.id===applied.id).category,Daily.CATEGORY);
  assert.deepEqual(await Daily.corrections(db,uid,workspace_id),[{day,amount:50000}]);
  const backup=require('../automatic-backup.cjs'),restore=require('../backup-recovery.cjs');
  const key=Buffer.alloc(32,42),snap=await backup.create(db,uid,{key,force:true});
  const payload=await backup.exportBackup(db,uid,snap.day,{key});
  assert.equal(payload.tables.mn_daily_balance_checks[0].adjustment_id,applied.id);
  assert.equal(payload.tables.mn_daily_balance_checks[0].adjustment_amount,50000);
  await db.execute({sql:'DELETE FROM mn_daily_balance_checks WHERE uid=? AND workspace_id=?',args:[uid,workspace_id]});
  await db.execute({sql:'DELETE FROM mn_transactions WHERE id=?',args:[applied.id]});
  await restore.restoreMissing(db,uid,snap.day,{confirm:'TIKLA'},{key});
  assert.deepEqual(await Daily.corrections(db,uid,workspace_id),[{day,amount:50000}]);
  assert.equal((await api.ledger(uid,workspace_id,month)).totals.closing_balance,750000);
  assert.deepEqual(await Daily.corrections(db,'222',workspace_id),[]);
  const parts=Daily.parseParts("Transport: 30000 | Boshqa: 20000",before.category_options.expense);
  assert.equal(parts.length,2);
  await assert.rejects(()=>Daily.reclassify(db,uid,workspace_id,{day,parts:[{category:'Transport',amount:1000}],updateId:1104}));
  const changed=await Daily.reclassify(db,uid,workspace_id,{day,parts,updateId:1104});
  assert.deepEqual(changed,{count:2,amount:50000});
  const after=await api.ledger(uid,workspace_id,month);
  assert.deepEqual(after.totals,before.totals);
  assert.equal(after.transactions.length,before.transactions.length+1);
  assert.equal(after.transactions.find(t=>t.id===applied.id).date,day);
  assert.equal(after.transactions.find(t=>t.id===applied.id).amount,30000);
  assert.equal(after.transactions.find(t=>t.id===applied.id).category,'Transport');
  assert.equal(after.transactions.some(t=>t.category===Daily.CATEGORY),false);
  assert.deepEqual(await Daily.corrections(db,uid,workspace_id),[]);
  assert.deepEqual(await Daily.reclassify(db,uid,workspace_id,{day,parts,updateId:1104}),{already:true});
  await assert.rejects(()=>Daily.reclassify(db,uid,workspace_id,{day,parts,updateId:1105}));
  const current=(await Daily.history(db,uid,workspace_id))[0];
  assert.equal(current.expected,after.totals.closing_balance);assert.equal(current.difference,0);
  assert.equal(F.cashBalance(after.totals.opening_balance,after.totals.income,after.totals.expense,after.debt_cash.received,after.debt_cash.paid),750000);
 }finally{db.close();}
});
test('positive gap remains observation and stale missing-expense confirmation fails after real cash entry',async()=>{
 const {db,api}=await freshDb({file:true});
 const Daily=require('../daily-balance.cjs'),F=require('../../me-notes-sahifalab/finance-core.js');
 const day=F.today(),month=day.slice(0,7),uid='111',workspace_id='personal-111';
 try{
  await db.execute('CREATE TABLE mn_processed_lists(update_id INTEGER PRIMARY KEY,uid TEXT,workspace_id TEXT,created TEXT)');
  await api.execute(uid,{workspace_id,op_id:'stale-income-1',action:'add',entry:{kind:'income',amount:1000000,date:day,note:'Maosh'}});
  const positive=await Daily.save(db,uid,workspace_id,'1100000',2101);
  assert.equal(positive.difference,100000);assert.doesNotMatch(Daily.receipt(positive),/\/farq/);
  await assert.rejects(()=>Daily.confirmExpense(db,uid,workspace_id,{observationId:2101,missing:100000,updateId:2102}));
  await Daily.save(db,uid,workspace_id,'950000',2103);
  await api.execute(uid,{workspace_id,op_id:'stale-expense-1',action:'add',entry:{kind:'expense',amount:50000,date:day,note:'taksi'}});
  await assert.rejects(()=>Daily.confirmExpense(db,uid,workspace_id,{observationId:2103,missing:50000,updateId:2104}),/Hisob o‘zgargan/);
  assert.equal((await api.ledger(uid,workspace_id,month)).totals.closing_balance,950000);
  assert.equal(await Daily.save(db,'222','personal-222','1',2103),null);
 }finally{db.close();}
});
test('bank early settlement separates cash paid and cancelled contractual installments; quote and replay protected',async()=>{
 const {db,api}=await freshDb({file:true,bankSettlementEnabled:true});
 const F=require('../../me-notes-sahifalab/finance-core.js'),Daily=require('../daily-balance.cjs'),Debt=require('../debts.cjs');
 const day=F.today(),month=day.slice(0,7),uid='111',workspace_id='personal-111';
 try{
  await db.execute('CREATE TABLE mn_processed_lists(update_id INTEGER PRIMARY KEY,uid TEXT,workspace_id TEXT,created TEXT)');
  await api.execute(uid,{workspace_id,op_id:'settle-income-1',action:'add',entry:{kind:'income',amount:5000000,date:day,note:'Maosh'}});
  const loan=await api.execute(uid,{workspace_id,month,op_id:'settle-debt-1',action:'debt_create',name:'Bank A',amount:4000000,months:8,monthly_due:500000,due_day:10,debt_kind:'bank'});
  const request={workspace_id,month,op_id:'settle-early-1',action:'debt_settle',debt_id:loan.debt_id,cash:3200000,expected_remaining:4000000,confirm:true};
  assert.equal((await api.ledger(uid,workspace_id,month)).totals.closing_balance,5000000);
  await assert.rejects(()=>api.execute('222',request));
  await assert.rejects(()=>api.execute(uid,{...request,confirm:false}));
  await assert.rejects(()=>api.execute(uid,{...request,expected_remaining:4100000}));
  // SQL trigger prevents stale quote even if validation occurred before another payment.
  const stale=Debt.settlement(uid,workspace_id,request,month);
  await api.execute(uid,{workspace_id,month,op_id:'settle-partial-1',action:'debt_payment',debt_id:loan.debt_id,amount:500000});
  await assert.rejects(()=>db.execute(stale));
  await assert.rejects(()=>api.execute(uid,request),/o‘zgargan/);
  const valid={...request,cash:2800000,expected_remaining:3500000};
  assert.deepEqual(await api.execute(uid,valid),{paid:2800000,waived:700000,remaining:0});
  assert.deepEqual(await api.execute(uid,valid),{already:true});
  await assert.rejects(()=>api.execute(uid,{...valid,op_id:'settle-early-2'}));
  const ledger=await api.ledger(uid,workspace_id,month),debt=ledger.debts[0];
  assert.equal(ledger.totals.income,5000000);assert.equal(ledger.totals.expense,0);
  assert.equal(ledger.debt_cash.paid,3300000);assert.equal(ledger.totals.closing_balance,1700000);
  assert.equal(debt.waived_month,700000);assert.equal(F.debtRemaining(debt),0);
  const readLedger=async(version='')=>{
   const req={method:'GET',url:'/api/v1/ledger?workspace='+workspace_id+'&month='+month+version,headers:{'x-telegram-init-data':makeSigned(111)}};
   const res={code:0,data:'',writeHead(n){this.code=n;},end(x){this.data=x;}};
   await api.handle(req,res);return {code:res.code,json:JSON.parse(res.data)};
  };
  assert.equal((await readLedger()).code,409);
  const modern=await readLedger('&ledger_version=2');
  assert.equal(modern.code,200);assert.equal(modern.json.debts[0].waived_month,700000);
  assert.equal(F.debtMonth(ledger.debts,month).outstanding,0);
  const nextDate=new Date(month+'-01T12:00:00Z');nextDate.setUTCMonth(nextDate.getUTCMonth()+1);
  const nextMonth=nextDate.toISOString().slice(0,7),next=await api.ledger(uid,workspace_id,nextMonth);
  assert.equal(F.debtMonth(next.debts,nextMonth).active.length,0);
  assert.equal(next.totals.opening_balance,1700000);
  const check=await Daily.save(db,uid,workspace_id,'1700000',3101);
  assert.equal(check.difference,0);assert.equal(check.expected,ledger.totals.closing_balance);
  // Existing installment cannot be edited or erased until the settlement is undone.
  const payment=debt.payments.find(p=>!p.settled);
  await assert.rejects(()=>api.execute(uid,{workspace_id,month,op_id:'settle-edit-1',action:'debt_correct',target_type:'payment',target_id:payment.id,mode:'delete'}));
  const closed=debt.payments.find(p=>p.settled);
  const backup=require('../automatic-backup.cjs'),restore=require('../backup-recovery.cjs');
  const key=Buffer.alloc(32,42),snap=await backup.create(db,uid,{key,force:true});
  const payload=await backup.exportBackup(db,uid,snap.day,{key});
  const stored=payload.tables.mn_debt_payments.find(p=>p.settled===1);
  assert.equal(stored.waived,700000);assert.equal(stored.amount,2800000);
  await db.execute({sql:'DELETE FROM mn_debt_payments WHERE id=?',args:[closed.id]});
  await restore.restoreMissing(db,uid,snap.day,{confirm:'TIKLA'},{key});
  assert.equal(F.debtRemaining((await api.ledger(uid,workspace_id,month)).debts[0]),0);
  assert.equal((await api.ledger(uid,workspace_id,month)).totals.closing_balance,1700000);
  await api.execute(uid,{workspace_id,month,op_id:'settle-undo-1',action:'debt_correct',target_type:'payment',target_id:closed.id,mode:'delete'});
  const reopened=await api.ledger(uid,workspace_id,month);
  assert.equal(F.debtRemaining(reopened.debts[0]),3500000);
  assert.equal(reopened.totals.closing_balance,4500000);
 }finally{db.close();}
});

test('bank settlement disabled by default gate leaves cash and existing debt untouched',async()=>{
 const {db,api}=await freshDb({bankSettlementEnabled:false});
 const F=require('../../me-notes-sahifalab/finance-core.js'),month=F.today().slice(0,7),uid='111',workspace_id='personal-111';
 try{
  const loan=await api.execute(uid,{workspace_id,month,op_id:'gate-loan-1',action:'debt_create',name:'Bank',amount:4000000,months:8,monthly_due:500000,due_day:10,debt_kind:'bank'});
  await assert.rejects(()=>api.execute(uid,{workspace_id,month,op_id:'gate-settle-1',action:'debt_settle',debt_id:loan.debt_id,cash:3200000,expected_remaining:4000000,confirm:true}),/sinov rejimida/);
  const l=await api.ledger(uid,workspace_id,month);
  assert.equal(l.bank_settlement_enabled,false);assert.equal(F.debtRemaining(l.debts[0]),4000000);
  assert.equal(l.debt_cash.paid,0);assert.equal(l.totals.closing_balance,0);
 }finally{db.close();}
});
