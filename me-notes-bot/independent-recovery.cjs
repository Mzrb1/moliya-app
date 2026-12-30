'use strict';
// Operator-only, offline recovery rehearsal. Never exposed as a web API.
// An encrypted package is copied OUT of the primary database before a disaster.
// restoreLocal always initializes a NEW local file and cannot target a remote DB.
const {createHash}=require('node:crypto');
const {open,readFile,stat,unlink,chmod}=require('node:fs/promises');
const {resolve}=require('node:path');
const {pathToFileURL}=require('node:url');
const {createClient}=require('@libsql/client');
const backup=require('./automatic-backup.cjs');
const {makeFinanceApi}=require('./miniapp-api.cjs');
const PACKAGE_FORMAT='me-notes-independent-v1';
const MAX_PACKAGE_BYTES=3*1024*1024;
const CORE_SCHEMA=[
 'CREATE TABLE IF NOT EXISTS mn_users(uid TEXT PRIMARY KEY, active TEXT)',
 'CREATE TABLE IF NOT EXISTS mn_workspaces(id TEXT PRIMARY KEY, uid TEXT NOT NULL, kind TEXT NOT NULL, name TEXT NOT NULL, created TEXT NOT NULL)',
 'CREATE INDEX IF NOT EXISTS mn_idx_ws_uid ON mn_workspaces(uid)',
 'CREATE TABLE IF NOT EXISTS mn_transactions(id TEXT PRIMARY KEY, uid TEXT NOT NULL, workspace_id TEXT NOT NULL, update_id INTEGER NOT NULL UNIQUE, kind TEXT NOT NULL, category TEXT NOT NULL, amount INTEGER NOT NULL CHECK(amount>0), note TEXT, day TEXT NOT NULL, created TEXT NOT NULL)',
 'CREATE INDEX IF NOT EXISTS mn_idx_tx_day ON mn_transactions(workspace_id, day)',
 'CREATE TABLE IF NOT EXISTS mn_budgets(workspace_id TEXT NOT NULL, month TEXT NOT NULL, category TEXT NOT NULL, limit_amount INTEGER NOT NULL CHECK(limit_amount>=0), PRIMARY KEY(workspace_id,month,category))',
 'CREATE TABLE IF NOT EXISTS mn_processed_lists(update_id INTEGER PRIMARY KEY, uid TEXT NOT NULL, workspace_id TEXT NOT NULL, created TEXT NOT NULL)'
];
// Insert order matters for loan payment guards and other references.
const TABLES=[...backup.TABLES.map(x=>x[0]),'mn_daily_balance_checks','mn_calendar_rules','mn_reminder_prefs','mn_reminder_sent','mn_purchase_wait'];
const uniqueTables=[...new Set(TABLES)];
function validUid(uid){if(typeof uid!=='string'||!/^\d{1,20}$/.test(uid))throw Error('Expected a specific Telegram owner ID');}
function validDay(day){if(typeof day!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(day)||!Number.isFinite(Date.parse(day))||new Date(day).toISOString().slice(0,10)!==day)throw Error('Expected an ISO backup date');}
function ownerPackage(raw,uid,key){
 validUid(uid);
 if(!Buffer.isBuffer(key)||key.length!==32)throw Error('Recovery key unavailable');
 if(typeof raw!=='string'||Buffer.byteLength(raw)>MAX_PACKAGE_BYTES)throw Error('Invalid package size');
 const item=JSON.parse(raw);
 if(item?.format!==PACKAGE_FORMAT||typeof item.payload!=='string'||!/^[a-f0-9]{64}$/.test(item.sha256||''))throw Error('Invalid independent backup format');
 const decoded=backup.unpack(item.payload,key);
 if(Buffer.byteLength(decoded)>backup.MAX_BYTES||createHash('sha256').update(decoded).digest('hex')!==item.sha256)throw Error('Independent backup integrity mismatch');
 const data=JSON.parse(decoded);
 if(data?.format!=='me-notes-recovery-v1'||data.uid!==uid||!data.tables||Array.isArray(data.tables)||typeof data.tables!=='object')throw Error('Independent backup owner/format mismatch');
 validDay(item.day);
 if(typeof data.created!=='string'||data.created.slice(0,10)!==item.day||!Number.isFinite(Date.parse(data.created)))throw Error('Independent backup date mismatch');
 const tables=data.tables;
 for(const table of backup.TABLES.map(x=>x[0]))if(!Array.isArray(tables[table]))throw Error('Missing required snapshot table: '+table);
 if(tables.mn_users.length!==1||tables.mn_early_access.length!==1)throw Error('Invalid owner membership snapshot');
 const ws=new Set(tables.mn_workspaces.map(w=>String(w.id)));
 if(!ws.size||ws.size!==tables.mn_workspaces.length)throw Error('Invalid workspace snapshot');
 if(tables.mn_users[0].active!=null&&!ws.has(String(tables.mn_users[0].active)))throw Error('Active workspace does not belong to owner');
 const resets=new Map(tables.mn_month_reset_meta.map(r=>[String(r.id),String(r.workspace_id)]));
 const debts=new Map(tables.mn_debts.map(r=>[String(r.id),String(r.workspace_id)]));
 for(const [table,rows] of Object.entries(tables)){
  if(!uniqueTables.includes(table)||!Array.isArray(rows))throw Error('Unsupported snapshot table: '+table);
  for(const row of rows){
   if(!row||typeof row!=='object'||Array.isArray(row))throw Error('Invalid row in '+table);
   if(('uid' in row)&&row.uid!==uid)throw Error('Foreign owner in '+table);
   if(('workspace_id' in row)&&!ws.has(String(row.workspace_id)))throw Error('Foreign workspace in '+table);
   if(('reset_id' in row)&&resets.get(String(row.reset_id))!==String(row.workspace_id))throw Error('Invalid reset reference');
   if(table==='mn_debt_payments'&&debts.get(String(row.debt_id))!==String(row.workspace_id))throw Error('Invalid debt reference');
  }
 }
 return {item,data};
}
async function exportEnvelope(db,uid,day,{key,path}){
 validUid(uid);validDay(day);
 // Read only; join on current membership to prevent exporting an erased account's stale snapshot.
 const result=await db.execute({sql:'SELECT b.payload,b.sha256 FROM mn_user_backups b JOIN mn_early_access e ON e.uid=b.uid AND e.first_seen=b.source_first_seen WHERE b.uid=? AND b.day=?',args:[uid,day]});
 if(result.rows.length!==1)throw Error('Owner snapshot not found');
 const row=result.rows[0],raw=JSON.stringify({format:PACKAGE_FORMAT,day,payload:row.payload,sha256:row.sha256});
 ownerPackage(raw,uid,key); // Verify before persisting: a corrupt snapshot is never marked successful.
 const f=await open(path,'wx',0o600);
 try{await f.writeFile(raw,'utf8');await f.sync();}finally{await f.close();}
 return {bytes:Buffer.byteLength(raw),day};
}
async function initLocalFinance(db){
 await db.batch(CORE_SCHEMA,'write');
 const api=makeFinanceApi({db,botToken:'OFFLINE_RESTORE_ONLY_NO_TELEGRAM',ensure:async()=>{}});
 await api.init();
 return api;
}
async function importIntoEmpty(db,data){
 const statements=[],counts={};
 // All package data remains SQL parameters; identifiers are from the allowlisted actual schema.
 for(const table of uniqueTables){
  const rows=data.tables[table]||[];if(!rows.length){counts[table]=0;continue;}
  const schema=await db.execute('PRAGMA table_info('+table+')');
  const columns=schema.rows.map(r=>String(r.name));
  if(!columns.length)throw Error('Missing target schema: '+table);
  for(const row of rows){
   if(Object.keys(row).some(key=>!columns.includes(key)))throw Error('Unknown snapshot field in '+table);
   const used=columns.filter(key=>Object.hasOwn(row,key));
   // New columns with defaults may be absent in old snapshots, but missing keys cannot silently vanish.
   for(const col of schema.rows){
    const name=String(col.name);
    if(!used.includes(name)&&(Number(col.pk)||Number(col.notnull)&&col.dflt_value==null))throw Error('Missing required snapshot field in '+table);
   }
   if(used.some(key=>row[key]!==null&&typeof row[key]!=='string'&&!Number.isSafeInteger(row[key])))throw Error('Invalid snapshot value in '+table);
   statements.push({sql:'INSERT INTO '+table+'('+used.join(',')+') VALUES('+used.map(()=>'?').join(',')+')',args:used.map(key=>row[key])});
  }
  counts[table]=rows.length;
 }
 if(!statements.length)throw Error('Empty recovery package');
 await db.batch(statements,'write');
 for(const [table,count] of Object.entries(counts)){
  const actual=await db.execute('SELECT COUNT(*) AS n FROM '+table);
  if(Number(actual.rows[0].n)!==count)throw Error('Recovered row count mismatch for '+table);
 }
 const integrity=await db.execute('PRAGMA integrity_check');
 if(integrity.rows.length!==1||String(integrity.rows[0][0])!=='ok')throw Error('Recovered database integrity check failed');
 return counts;
}
async function restoreLocal({path,target,uid,key}){
 // Accept a filesystem path, not any libSQL/network URL. Existing targets including symlinks are forbidden.
 if(typeof target!=='string'||!target||target.includes('\0')||/^[a-z][a-z0-9+.-]*:/i.test(target))throw Error('Recovery target must be a new local file path');
 const source=await stat(path);if(!source.isFile()||source.size>MAX_PACKAGE_BYTES)throw Error('Invalid package file');
 const {data}=ownerPackage(await readFile(path,'utf8'),uid,key);
 target=resolve(target);
 const f=await open(target,'wx',0o600);
 await f.close();
 let db,ok=false;
 try{
  db=createClient({url:pathToFileURL(target).href});
  await initLocalFinance(db);
  const counts=await importIntoEmpty(db,data);
  // Explicit permission even if a SQLite side operation changed the mode.
  await chmod(target,0o600);
  ok=true;
  return {counts,rows:Object.values(counts).reduce((total,n)=>total+n,0)};
 }finally{
  if(db)db.close();
  if(!ok){
   // Only remove the new target file created above, never a caller's existing database.
   for(const suffix of ['','-wal','-shm','-journal'])await unlink(target+suffix).catch(e=>{if(e.code!=='ENOENT')throw e;});
  }
 }
}
module.exports={PACKAGE_FORMAT,CORE_SCHEMA,exportEnvelope,restoreLocal,initLocalFinance};
