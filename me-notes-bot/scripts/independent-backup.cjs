'use strict';
// No automatic invocation; run only on an authorized operator machine.
// Keys and tokens come from securely injected environment, never args/output.
const {createClient}=require('@libsql/client');
const {keyFromEnv}=require('../automatic-backup.cjs');
const {exportEnvelope,restoreLocal}=require('../independent-recovery.cjs');
async function main(){
 const [action,uid,value,path,...extra]=process.argv.slice(2);
 if(extra.length||!action||!uid||!value||!path||!['export','restore-local'].includes(action))throw Error('Usage: independent-backup.cjs export UID YYYY-MM-DD NEW_ENCRYPTED_PATH OR restore-local UID ENCRYPTED_PATH NEW_LOCAL_DB_PATH');
 const key=keyFromEnv();
 if(!key)throw Error('Recovery key must be securely injected into environment');
 if(action==='restore-local'){
  const result=await restoreLocal({path:value,target:path,uid,key});
  console.log('Local independent restore passed; rows:',result.rows);
  return;
 }
 const url=process.env.TURSO_DATABASE_URL,authToken=process.env.TURSO_AUTH_TOKEN;
 if(!/^libsql:\/\/|^https:\/\//.test(url||'')||!authToken)throw Error('Authorized Turso read-only credentials required');
 const db=createClient({url,authToken});
 try{
  const result=await exportEnvelope(db,uid,value,{key,path});
  console.log('Independent encrypted package exported; bytes:',result.bytes);
 }finally{db.close();}
}
main().catch(()=>{console.error('Independent recovery failed. Verify inputs, permissions and snapshot integrity without exposing credentials.');process.exitCode=1;});
