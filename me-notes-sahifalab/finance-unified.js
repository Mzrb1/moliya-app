/* ME Notes — phone-first unified finance dashboard. No bot token in browser. */
(()=>{'use strict';
const F=window.MEFinanceCore,$=id=>document.getElementById(id),money=F.money;
const API='https://me-notes-chat-test.onrender.com/api/v1';
const tg=window.Telegram?.WebApp||null;
const initData=String(tg?.initData||'');
const cacheUid=String(tg?.initDataUnsafe?.user?.id||'');
const CACHE_KEY='me_notes_unified_cache_'+cacheUid,QUEUE_KEY='me_notes_unified_queue_'+cacheUid;
const state={uid:cacheUid,workspaces:[],active:null,month:F.today().slice(0,7),seenToday:F.today().slice(0,7),views:'home',base:{},queue:[],months:[],archived:[],online:false,connecting:false,storageOK:true,busy:false,accountStatus:null,deleted:false};
let legacyBackup=null;
const healthStore={profiles:{},prompt:null,questions:true};
let healthUI=null;
let shipUI=null;
function shipContext(){
 const w=current(),snapshot=cached();if(!w)return null;
 const currentMonth=F.today().slice(0,7),isCurrent=state.month===currentMonth;
 const pending=accountPending(w.id);
 return {key:w.id+'|'+state.month,wid:w.id,month:state.month,current:isCurrent,snapshot,
   available:!!(isCurrent&&state.online&&!pending&&snapshot&&!state.deleted),
   reason:!isCurrent?'Kema faqat joriy oy uchun baholanadi.':pending?'Sinxronlanmagan yozuvlar bor.':'Internet va tasdiqlangan hisob kerak.'};
}
function refreshShip(){try{shipUI?.refresh()?.catch(()=>console.error('Ship widget unavailable'));}catch(e){console.error('Ship widget unavailable');}}

function healthContext(){
 const data=compute(),snap=cached();if(!data||!snap)return null;
 const today=F.today(),month=state.month,currentMonth=today.slice(0,7),now=month===currentMonth;
 const rows=data.items.filter(t=>t.date<=today),history=trendOwner===data.w.id?state.months:[];
 const income=rows.filter(t=>t.kind==='income').reduce((n,t)=>n+t.amount,0),expense=rows.filter(t=>t.kind==='expense').reduce((n,t)=>n+t.amount,0);
 const debt=F.debtMonth(data.debts,month),opening=snap.opening_balance;
 const cash=typeof opening==='number'&&snap.opening_confirmation?.confirmed!==null&&snap.opening_confirmation?.confirmed!==undefined?F.cashBalance(opening,income,expense,data.debtCash.received,data.debtCash.paid):null;
 const investments=data.investments.reduce((a,r)=>({p:a.p+r.principal,v:a.v+r.value}),{p:0,v:0});
 const d=new Date(today+'T12:00:00Z'),last=new Date(Date.UTC(d.getUTCFullYear(),d.getUTCMonth()+1,0)).getUTCDate();
 const strategy=now&&data.strategy?.month===month?{...data.strategy,confirmed:true}:{};
 const ends=[];for(const r of history){if(!r.count||r.month>=currentMonth)continue;const d=new Date(r.month+'-01T12:00:00Z');d.setUTCMonth(d.getUTCMonth()+1);d.setUTCDate(0);ends.push(d.toISOString().slice(0,10));}
 const first=[...ends,...rows.map(t=>t.date)].sort()[0],age=first?Math.max(0,Math.floor((Date.parse(today)-Date.parse(first))/86400000)):0;
 const ready=rows.length>0&&month<=currentMonth;
 return {key:state.active+'|'+month,month,today,current:now,home:state.views==='home',online:state.online,pending:accountPending(data.w.id),age,activeDays:new Set(rows.map(t=>t.date)).size,hasClosed:history.some(r=>r.closed_at&&r.count>0),history,strategy,
 income:ready?income:null,expense:ready?expense:null,cash:now?cash:null,confirmedSavings:ready?data.savingsConfirmed:null,debtDue:ready?debt.due:null,debtOutstanding:now?debt.outstanding:null,daysLeft:now?last-d.getUTCDate()+1:null,invested:now?investments.p:null,investmentValue:now?investments.v:null};
}
function refreshHealth(){try{healthUI?.refresh();}catch(e){console.error('Finance health panel',e);}}
function setupHealth(){if(!window.MEHealth)return;healthUI=window.MEHealth.attach({context:healthContext,store:()=>healthStore,save:()=>{try{save();return true;}catch(e){alertMessage('Moliyaviy sozlama saqlanmadi: '+e.message);return false;}},message:alertMessage,open:()=>{chooseView('settings');$('qa-health-panel').open=true;$('qa-health-panel').scrollIntoView({block:'start'});}});}

let workspaceListVerified=false;
const blockedWorkspaces=new Map();
function accountPending(wid=state.active){return state.queue.some(op=>op.workspace_id===wid);}
function missingOps(){return workspaceListVerified?state.queue.filter(op=>!state.workspaces.some(w=>w.id===op.workspace_id)):[];}
function nextSyncOp(queue,ownedIds,blocked){return queue.find(op=>ownedIds.has(op.workspace_id)&&!blocked.has(op.workspace_id));}
function queuedArchive(){return {format:'me-notes-pending-v1',exported_at:new Date().toISOString(),pending:state.queue,missing_workspaces:[...new Set(missingOps().map(x=>x.workspace_id))],cached_ledgers:Object.fromEntries(Object.entries(state.base).filter(([k])=>state.queue.some(op=>k.startsWith(op.workspace_id+'|'))))};}
function exportPending(){
 const payload=JSON.stringify(queuedArchive(),null,2),field=$('qa-pending-export');
 field.value=payload;field.parentElement.classList.remove('hidden');
 const url=URL.createObjectURL(new Blob([payload],{type:'application/json'})),a=el('a');a.href=url;a.download='me-notes-navbat.json';document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),12000);
}

let simpleKind='income';
let editingId=null;
let reconnectTimer=null,reconnectDelay=2500;
function stopReconnect(){
 if(reconnectTimer!==null){clearTimeout(reconnectTimer);reconnectTimer=null;}
 reconnectDelay=2500;
}
function scheduleReconnect(){
 if(reconnectTimer!==null||state.deleted||!initData||!navigator.onLine)return;
 const delay=reconnectDelay;
 reconnectDelay=Math.min(reconnectDelay*2,30000);
 reconnectTimer=setTimeout(()=>{
  reconnectTimer=null;
  // Hidden Mini Apps should refresh once the user returns, not keep retrying in the background.
  if(document.visibilityState==='visible')pull();
 },delay);
}
function el(tag,cls,text){const x=document.createElement(tag);if(cls)x.className=cls;if(text!==undefined)x.textContent=text;return x;}
function alertMessage(text,ok=false){
 const zone=$('notices');zone.replaceChildren();
 if(!text)return;
 zone.append(el('div','notice'+(ok?' ok':''),text));
}
function restore(){
 try{
  const cache=JSON.parse(localStorage.getItem(CACHE_KEY)||'null');
  if(cache&&typeof cache==='object'&&Array.isArray(cache.workspaces)&&cache.base&&typeof cache.base==='object'){
   state.workspaces=cache.workspaces;state.active=cache.active;state.base=cache.base;state.archived=cache.archived||[];if(cache.health&&typeof cache.health==='object'){healthStore.profiles=cache.health.profiles||{};healthStore.prompt=cache.health.prompt||null;healthStore.questions=cache.health.questions!==false;}
  }
  const pending=JSON.parse(localStorage.getItem(QUEUE_KEY)||'[]');
  if(!Array.isArray(pending)||pending.length>3000)throw Error('Navbat ma’lumoti noto‘g‘ri');
  state.queue=pending;
 }catch(e){state.storageOK=false;alertMessage('Saqlangan ma’lumotlarni o‘qishda xato. Yo‘qotmaslik uchun yangi yozuv kiritish to‘xtatildi.');}
}
function save(){
 if(!state.storageOK)throw Error('Mahalliy xotira ishlamayapti');
 localStorage.setItem(CACHE_KEY,JSON.stringify({workspaces:state.workspaces,active:state.active,base:state.base,archived:state.archived,health:healthStore}));
 localStorage.setItem(QUEUE_KEY,JSON.stringify(state.queue));
}
const key=()=>state.active+'|'+state.month;
function current(){return state.workspaces.find(x=>x.id===state.active)||null;}
function cached(){return state.base[key()]||null;}
function compute(){
 const w=current();if(!w)return null;
 const snapshot=cached()||{transactions:[],budgets:{}};
 const items=(snapshot.transactions||[]).map(t=>({...t}));
 const budgets={...(snapshot.budgets||{})};
 let allocationEnabled=typeof snapshot.allocation_enabled==='boolean'?snapshot.allocation_enabled:w.kind==='personal';
 const prefs={categories:structuredClone(snapshot.category_options||F.baseCategories(w)),
  keywords:structuredClone(snapshot.keywords||{income:{},expense:{}})};
 for(const op of state.queue){
  if(op.workspace_id!==w.id)continue;
  if(op.action==='add'||op.action==='add_many'){
   const rows=op.action==='add'?[op.entry]:op.entries;
   rows.forEach((x,i)=>{if(x.date.slice(0,7)===state.month)items.unshift({...x,id:'pending:'+op.op_id+':'+i});});
  }else if(op.action==='delete'){
   const pos=items.findIndex(t=>t.id===op.transaction_id);
   if(pos>=0)items.splice(pos,1);
  }else if(op.action==='edit'){
   const index=items.findIndex(t=>t.id===op.transaction_id);
   if(index>=0){items[index]={...items[index],...op.entry};
    if(items[index].date.slice(0,7)!==state.month)items.splice(index,1);}
  }else if(op.action==='allocation_toggle'){
   allocationEnabled=op.enabled===true;
  }else if(op.action==='budget'&&op.month===state.month){
   if(Number(op.limit)===0)delete budgets[op.category];else budgets[op.category]=Number(op.limit);
  }else if(op.action==='category_add'){
   if(prefs.categories[op.kind]&&!prefs.categories[op.kind].includes(op.name))prefs.categories[op.kind].push(op.name);
  }else if(op.action==='category_delete'){
   if(prefs.categories[op.kind])prefs.categories[op.kind]=prefs.categories[op.kind].filter(x=>x!==op.name);
  }else if(op.action==='keyword_add'){
   const lst=(prefs.keywords[op.kind]??={})[op.category]??=[];
   if(!lst.includes(op.word))lst.push(op.word);
   prefs.keywords[op.kind][op.category]=lst;
  }else if(op.action==='keyword_delete'){
   const lst=prefs.keywords[op.kind]?.[op.category];
   if(lst)prefs.keywords[op.kind][op.category]=lst.filter(x=>x!==op.word);
  }
 }
 const allocationRules=snapshot.allocation_rules||null;
 const shadow={strategy:snapshot.strategy||null,debts:snapshot.debts||[],kind:w.kind,allocation_rules:allocationRules,allocation_enabled:allocationEnabled,categories:prefs.categories,keywords:prefs.keywords,transactions:items,budgets:{[state.month]:budgets}};
 const summary=F.summary(shadow,state.month),debtCash=F.debtCash(shadow.debts,state.month);
 return {debtCash,bankSettlementEnabled:snapshot.bank_settlement_enabled===true,debts:snapshot.debts||[],upcomingDebts:snapshot.upcoming_debts||[],items,summary,allocationEnabled,allocationRules,savingsConfirmed:Number(snapshot.savings_confirmed||0),walletHistory:snapshot.wallet_history||[],wallets:F.walletMonth(shadow,state.month,Number(snapshot.savings_confirmed||0)),strategy:snapshot.strategy||null,savingsGoals:snapshot.savings_goals||[],investments:snapshot.investments||[],plan:F.salaryAllocation(shadow,state.month),w,prefs,closedAt:snapshot.closed_at||null,resetBackup:snapshot.reset_backup||null};
}
function noteStatus(text){
 $('sync-status').textContent=text||((state.connecting?'⏳ Serverga ulanmoqda…':state.online?'🟢 Telegram bilan ulangan':'🟠 Offline / ulanmagan')+
  (state.queue.length?' · '+state.queue.length+' ta amal navbatda':''));
 $('sync-status').className='status'+(!state.online?' warn':'')+(state.online&&!state.connecting&&!state.queue.length&&current()?' hidden':'');
 $('retry-sync').classList.toggle('hidden',state.online&&!state.queue.length);
 const lost=missingOps().length,warning=$('qa-pending-warning');
 warning.classList.toggle('hidden',!lost&&!blockedWorkspaces.size);
 $('qa-pending-message').textContent=lost?lost+' ta eski amal serverda topilmagan hisobga tegishli. Ular telefonda saqlanmoqda. Boshqa hisoblar ishlashi mumkin.':blockedWorkspaces.size?'Ayrim amallar saqlanmadi. Ular telefonda saqlanmoqda. Boshqa hisoblar ishlashi mumkin.':'';
 $('retry-sync').disabled=state.connecting||state.busy;
 $('queue-info').textContent=state.queue.length?
  state.queue.length+' ta yozuv yuborilishini kutmoqda.':
  'Barcha yozuvlar yuborilgan.';
}
async function request(path,options={}){
 if(!initData)throw Error('Telegram orqali ilovani oching');
 const headers={'X-Telegram-Init-Data':initData};
 if(options.body!==undefined)headers['Content-Type']='application/json';
 const res=await fetch(API+path,{method:options.method||'GET',headers,body:options.body===undefined?undefined:JSON.stringify(options.body),signal:options.signal||AbortSignal.timeout((options.method||'GET')==='GET'?30000:45000),cache:'no-store'});
 const obj=await res.json().catch(()=>({error:'Serverdan noto‘g‘ri javob'}));
 if(!res.ok||!obj.ok){
  const err=new Error(obj.error||('HTTP '+res.status));err.status=res.status;throw err;
 }
 return obj;
}
async function fetchWorkspaces(){
 const data=await request('/workspaces');
 state.workspaces=data.workspaces;state.archived=data.archived||[];state.active=data.active||data.workspaces[0]?.id||null;workspaceListVerified=true;
 save();
}
async function fetchAccountStatus(){
 const data=await request('/account-status');
 state.accountStatus=data;
 renderAccountAccess();
}
function renderAccountAccess(){
 const info=state.accountStatus;
 if(!info)return;
 const items=info.backups||[];
 $('daily-backup-status').textContent=!info.backup_enabled?
  '⚠️ Serverda avtomatik zaxira hali yoqilmagan. Hozir oylik JSON eksportidan foydalaning.':
  items.length?'Oxirgi nusxa: '+items[0].created.slice(0,16).replace('T',' ')+' UTC · '+items.length+' ta nusxa mavjud.':
  'Shifrlangan zaxira tizimi yoqilgan. Birinchi avtomatik nusxa hali tayyor emas.';
 const picker=$('daily-backup-day'),selected=picker.value;
 picker.replaceChildren(...items.map(x=>{
  const option=el('option');option.value=x.day;option.textContent=x.day;return option;
 }));
 if(items.some(x=>x.day===selected))picker.value=selected;
 $('daily-backup-download').disabled=!items.length||!info.backup_enabled;
 $('daily-backup-restore').disabled=!items.length||!info.backup_enabled;
}
async function downloadDailyBackup(){
 try{
  if(state.queue.length)throw Error('Avval navbatdagi yozuvlar sinxronlansin');
  const day=$('daily-backup-day').value;
  if(!/^\d{4}-\d{2}-\d{2}$/.test(day))throw Error('Zaxira sanasi tanlanmagan');
  const result=await request('/backup-export?day='+encodeURIComponent(day));
  const payload=JSON.stringify(result.backup,null,2);
  const blob=new Blob([payload],{type:'application/json;charset=utf-8'});
  const a=document.createElement('a'),url=URL.createObjectURL(blob);
  a.href=url;a.download='me_notes_zaxira_'+day+'.json';document.body.append(a);a.click();a.remove();
  setTimeout(()=>URL.revokeObjectURL(url),12000);
  alertMessage('JSON zaxira yuklab olish boshlandi. Faylni xavfsiz saqlang.',true);
 }catch(e){alertMessage('Zaxirani yuklab bo‘lmadi: '+e.message);}
}
async function restoreDailyBackup(){
 try{
  if(!state.online||!navigator.onLine||state.busy||state.queue.length)
   throw Error('Avval internetni ulang va barcha yozuvlarni sinxronlang');
  const day=$('daily-backup-day').value;
  if(!/^\d{4}-\d{2}-\d{2}$/.test(day))throw Error('Zaxira sanasini tanlang');
  if(!confirm(day+' sanasidagi zaxirada bor, ammo hozir yetishmayotgan kirim-chiqimlar, kategoriyalar va limitlarni qayta qo‘shasizmi? Mavjud yozuvlar o‘zgarmaydi.'))return;
  const word=prompt('Tiklash uchun TIKLA deb yozing:');
  if(word!=='TIKLA')return;
  const result=await request('/backup-restore',{method:'POST',body:{day,confirm:'TIKLA'}});
  state.base={};state.months=[];
  await fetchWorkspaces();await fetchLedger();await fetchMonthHistory();await fetchAccountStatus();render();
  alertMessage(result.restored+' ta yetishmagan yozuv yoki sozlama tiklandi. Hozirgi qiymatlar o‘zgarmadi.',true);
 }catch(e){alertMessage('Zaxiradan tiklash amalga oshmadi: '+e.message);}
}
async function deleteMyAccount(){
 try{
  if(!state.online||!navigator.onLine||state.queue.length||state.busy)
   throw Error('Avval internetni ulang va barcha yozuvlarni sinxronlang');
  if($('erase-my-account-confirm').value.trim()!=='HAMMASINI OCHIR')
   throw Error('Tasdiq uchun HAMMASINI OCHIR deb yozing');
  if(!confirm('BARCHA SHAXSIY, OILAVIY, BIZNES HISOBLARI VA ULARNING YOZUVLARI BUTUNLAY O‘CHIRILADI. DAVOM ETASIZMI?'))return;
  if(!confirm('Oxirgi tasdiq: doimiy bepul huquqingiz ham yo‘qoladi, shu Turso bazasidagi zaxiralar ham o‘chadi. Bu amalni bekor qilib bo‘lmaydi. O‘CHIRILSINMI?'))return;
  $('erase-my-account-button').disabled=true;
  const count=state.workspaces.length+state.archived.length;
  const result=await request('/delete-account',{method:'POST',body:{
   confirm:'HAMMASINI OCHIR',telegram_id:cacheUid,workspace_count:count
  }});
  if(!result.deleted)throw Error('Server o‘chirishni tasdiqlamadi');
  localStorage.removeItem(CACHE_KEY);localStorage.removeItem(QUEUE_KEY);
  state.deleted=true;state.workspaces=[];state.active=null;state.base={};state.queue=[];state.archived=[];
  state.accountStatus=null;state.online=false;
  $('app').classList.add('hidden');$('welcome').classList.remove('hidden');
  $('welcome').querySelector('h2').textContent='Ma’lumotlaringiz o‘chirildi';
  $('welcome').querySelector('p').textContent='ME Notes’dagi moliyaviy hisoblar, yozuvlar va ichki zaxiralar o‘chirildi. Qayta foydalanish uchun botda /start yuboring.';
  $('sync-status').textContent='Hisob o‘chirildi';
  $('erase-my-account-confirm').value='';
  alertMessage('Barcha moliyaviy yozuvlaringiz bazadan o‘chirildi. Endi qayta ro‘yxatdan o‘tish yangi hisob yaratadi.',true);
 }catch(e){alertMessage('Hisob o‘chirilmadi: '+e.message);}
 finally{$('erase-my-account-button').disabled=false;}
}

async function fetchLedger(){
 const wid=state.active,month=state.month;
 const workspace=state.workspaces.find(w=>w.id===wid);
 if(!workspace)return;
 const data=await request('/ledger?workspace='+encodeURIComponent(wid)+'&month='+encodeURIComponent(month)+'&ledger_version=2');
 // Pin an asynchronous response to the requested account and month, not the
 // account/month currently selected when it eventually arrives.
 if(data.workspace?.id!==wid||data.month!==month)throw Error('Serverdan boshqa oy yoki hisob kelgan');
 state.base[wid+'|'+month]={transactions:data.transactions,bank_settlement_enabled:data.bank_settlement_enabled===true,debts:data.debts||[],upcoming_debts:data.upcoming_debts||[],budgets:data.budgets,allocation_enabled:data.allocation_enabled,allocation_rules:data.allocation_rules||null,savings_confirmed:data.savings_confirmed||0,wallet_history:data.wallet_history||[],strategy:data.strategy||null,savings_goals:data.savings_goals||[],investments:data.investments||[],closed_at:data.closed_at||null,reset_backup:data.reset_backup||null,opening_balance:data.totals?.opening_balance??null,opening_confirmation:data.opening_confirmation||null,
  category_options:data.category_options||F.baseCategories(workspace),
  keywords:data.keywords||{income:{},expense:{}}};
 save();
}
async function fetchMonthHistory(){
 const wid=state.active;
 if(!state.workspaces.some(w=>w.id===wid))return;
 const data=await request('/months?workspace='+encodeURIComponent(wid));
 if(wid!==state.active)return;
 state.months=data.months;trendOwner=wid;
 renderMonthHistory();refreshTrend();refreshHealth();
}
async function pull(){
 if(state.deleted||!initData||state.connecting||state.busy)return;
 state.connecting=true;
 noteStatus();
 $('connection-help').classList.add('hidden');
 try{
  await fetchWorkspaces();state.online=true;blockedWorkspaces.clear();await flush({refresh:false});await fetchLedger();
  // A successful read does not mean a pending write reached Turso.
  // Preserve its op_id and keep retrying after a temporary POST failure.
  if(state.queue.length&&!state.online){
   render();noteStatus();return;
  }
  state.online=true;stopReconnect();render();if(!blockedWorkspaces.size&&!missingOps().length)alertMessage('');
  $('connection-help').classList.add('hidden');
  // The main ledger is already visible. Optional panels must not block it or mark it offline.
  await Promise.allSettled([
   fetchMonthHistory(),
   fetchAccountStatus().catch(()=>{$('daily-backup-status').textContent='Zaxira holati vaqtincha olinmadi.';})
  ]);
 }catch(e){
  state.online=false;
  const recoverable=!e.status||e.status>=500;
  const message=e.status===401?'Telegram sessiyasi tugagan. Botga /start yuborib, Mini App tugmasidan qayta kiring.':
   e.status===403?'Server ruxsat bermadi: '+e.message:
   e.status===404?'Mini App serveriga ulanish yo‘li topilmadi. Ilova yangilanganini tekshiring.':
   recoverable&&navigator.onLine?'Server vaqtincha javob bermayapti. Qayta ulanish avtomatik bajariladi.':
   'Server bilan aloqa uzildi. Internetni tekshiring va qayta urinib ko‘ring.';
  alertMessage(message);
  $('connection-explain').textContent=message;
  $('connection-help').classList.toggle('hidden',!!current());
  render();
  if(recoverable)scheduleReconnect();
 }finally{
  state.connecting=false;
  noteStatus();
 }
}
function newOp(data){
 return {op_id:'web_'+crypto.randomUUID(),workspace_id:state.active,...data};
}
function enqueue(data){
 if(!state.storageOK)throw Error('Xotirada saqlash imkoni yo‘q');
 if(state.queue.length>250)throw Error('Navbatda 250 tadan ko‘p amal. Avval internetni ulang');
 const op=newOp(data);
 if(op.action==='delete'&&state.queue.some(x=>x.action==='delete'&&x.workspace_id===op.workspace_id&&x.transaction_id===op.transaction_id))return;
 state.queue.push(op);
 try{save();}catch(e){state.queue.pop();throw e;}
 render();noteStatus();flush();
}
async function flush({refresh=true}={}){
 if(state.deleted||state.busy||!initData||!navigator.onLine||!state.queue.length||!workspaceListVerified)return;
 state.busy=true;
 const ownedIds=new Set(state.workspaces.map(w=>w.id));
 let sent=0;
 try{
  for(let op; (op=nextSyncOp(state.queue,ownedIds,blockedWorkspaces)); ){
   try{
    await request('/op',{method:'POST',body:op});
    if(op.action==='delete'){
     for(const [key,snapshot] of Object.entries(state.base))if(key.startsWith(op.workspace_id+'|')&&Array.isArray(snapshot.transactions))snapshot.transactions=snapshot.transactions.filter(t=>t.id!==op.transaction_id);
    }
    const index=state.queue.indexOf(op);
    if(index>=0){state.queue.splice(index,1);try{save();}catch(e){state.queue.splice(index,0,op);throw e;}}
    sent++;state.online=true;
   }catch(e){
    const recoverable=!e.status||e.status>=500||e.status===429;
    if(recoverable||e.status===401){
     state.online=false;
     alertMessage(e.status===401?'Telegram sessiyasi tugagan, Mini App’ni qayta oching.':'Ulanish uzildi. Yozuvlar navbatda saqlangan.');
     if(recoverable)scheduleReconnect();break;
    }
    blockedWorkspaces.set(op.workspace_id,e.message);
    alertMessage('Saqlanmagan amal: '+e.message+'. Yozuv o‘chirilmagan; boshqa hisoblar ishlashi mumkin.');
   }
  }
 }finally{state.busy=false;noteStatus();render();}
 if(refresh&&sent&&state.online){
  try{await fetchWorkspaces();await fetchLedger();await fetchMonthHistory();render();noteStatus();}catch(e){state.online=false;noteStatus();scheduleReconnect();}
 }
}


const reminderFlags=['payments','savings','investment','debt','daily','weekly','monthly','mentor'];
let reminderBusy=false,reminderGen=0;
async function loadReminders(){
 const w=current();if(!w||!state.online)return;const generation=++reminderGen;
 const status=$('mn-reminder-status'),form=$('mn-reminder-form'),host=$('mn-purchase-list');
 try{
  const x=await request('/reminders?workspace='+encodeURIComponent(w.id));
  if(generation!==reminderGen||current()?.id!==w.id)return;
  for(const k of reminderFlags)form.elements.namedItem(k).checked=!!x.prefs[k];
  for(const k of ['time','day','debtDay'])form.elements.namedItem(k).value=x.prefs[k];
  status.textContent='Eslatmalar serverda saqlangan. Faqat yoqilganlari yuboriladi.';
  host.replaceChildren();
  for(const p of x.purchases){const row=el('div','line');row.append(el('div','strong',p.name+' · '+money(p.amount)),el('p','tiny',p.status==='sent'?'Eslatma yuborildi':p.status==='failed'?'Eslatma yuborilmadi':new Date(p.due_ms).toLocaleString('uz-UZ',{timeZone:'Asia/Tashkent'})));
   const b=el('button','btn alt',p.status!=='pending'?'Yopish':'Bekor qilish');b.type='button';b.onclick=async()=>{if(reminderBusy)return;reminderBusy=true;try{await request('/reminders',{method:'POST',body:{workspace:w.id,action:'cancel',id:p.id}});await loadReminders();}catch(e){alertMessage(e.message);}finally{reminderBusy=false;}};row.append(b);host.append(row);}
 }catch(e){status.textContent='Eslatmalar: '+e.message;}
}
function bindReminders(){
 const form=$('mn-reminder-form'),purchase=$('mn-purchase-form');
 const hours=el('select');hours.name='hours';hours.setAttribute('aria-label','Xaridni o‘ylash muddati');
 for(const n of [72,24]){const o=el('option','',n+' soat');o.value=String(n);hours.append(o);}
 const label=el('label','tiny','Kutish muddati');label.append(hours);purchase.insertBefore(label,purchase.querySelector('button[type=submit]')||null);
 for(const id of ['mn-reminder-panel','mn-purchase-panel'])$(id).addEventListener('toggle',()=>{if($(id).open)loadReminders();});
 form.onsubmit=async e=>{e.preventDefault();const w=current();if(!w||reminderBusy)return;const f=new FormData(form),prefs={};for(const k of reminderFlags)prefs[k]=f.has(k);for(const k of ['day','debtDay'])prefs[k]=Number(f.get(k));prefs.time=String(f.get('time'));reminderBusy=true;try{await request('/reminders',{method:'POST',body:{workspace:w.id,action:'prefs',prefs}});await loadReminders();alertMessage('Eslatmalar saqlandi.',true);}catch(e){alertMessage(e.message);}finally{reminderBusy=false;}};
 purchase.onsubmit=async e=>{e.preventDefault();const w=current();if(!w||reminderBusy)return;const f=new FormData(purchase);reminderBusy=true;try{await request('/reminders',{method:'POST',body:{workspace:w.id,action:'purchase',name:f.get('name'),amount:Number(f.get('amount')),hours:Number(f.get('hours'))}});purchase.reset();await loadReminders();alertMessage('Xarid eslatmasi saqlandi.',true);}catch(e){alertMessage(e.message);}finally{reminderBusy=false;}};
}

let calendarGeneration=0,calendarBusy=false;
async function loadCalendar(){
 const w=current();if(!w||!state.online)return;
 const gen=++calendarGeneration,month=state.month;
 try{
  const x=await request('/calendar?workspace='+encodeURIComponent(w.id)+'&month='+encodeURIComponent(month));
  if(gen!==calendarGeneration||current()?.id!==w.id||state.month!==month)return;
  const host=$('qa-calendar-list');host.replaceChildren();
  const next=month===F.today().slice(0,7)?x.rules.filter(r=>!r.paid).sort((a,b)=>a.day-b.day)[0]:null,alert=$('qa-home-alert');
  alert.replaceChildren();alert.classList.toggle('hidden',!next);
  if(next){const b=el('button','btn alt','🔔 '+next.day+'-kun · '+next.name+' · '+money(next.amount));b.onclick=()=>chooseBudget('calendar');alert.append(b);}
  if(!x.rules.length)host.append(el('p','tiny','Hozircha doimiy to‘lov yo‘q.'));
  for(const r of x.rules){
   const row=el('div','qa-calendar-row');row.append(el('div','strong',r.day+'-kun · '+r.name),el('div','tiny',money(r.amount)+' · '+(r.paid?'To‘landi':'To‘lanmagan')));
   if(!r.paid&&month===F.today().slice(0,7)){const b=el('button','btn alt','✓ To‘ladim');b.onclick=async()=>{if(calendarBusy||!confirm('Haqiqatan '+money(r.amount)+' to‘landingizmi?'))return;calendarBusy=true;b.disabled=true;try{await request('/calendar',{method:'POST',body:{workspace:w.id,action:'pay',id:r.id,month}});await fetchLedger();render();await loadCalendar();alertMessage('To‘lov yozildi',true);}catch(e){alertMessage(e.message);}finally{calendarBusy=false;b.disabled=false;}};row.append(b);}
   const remove=el('button','btn alt','Rejani o‘chirish');remove.onclick=async()=>{if(calendarBusy||!confirm('Faqat keyingi to‘lov rejasi o‘chadi. Yozuvlar saqlanadi.'))return;calendarBusy=true;try{await request('/calendar',{method:'POST',body:{workspace:w.id,action:'remove',id:r.id}});await loadCalendar();}catch(e){alertMessage(e.message);}finally{calendarBusy=false;}};row.append(remove);host.append(row);
  }
 }catch(e){if(gen===calendarGeneration)$('qa-calendar-list').textContent='Kalendar: '+e.message;}
}
function bindCalendar(){
 $('qa-calendar-form').onsubmit=async ev=>{ev.preventDefault();const w=current();if(!w||calendarBusy)return;const f=new FormData(ev.target);calendarBusy=true;try{await request('/calendar',{method:'POST',body:{workspace:w.id,action:'add',name:f.get('name'),day:Number(f.get('day')),amount:Number(f.get('amount')),category:f.get('category')}});ev.target.reset();await loadCalendar();alertMessage('Doimiy to‘lov saqlandi',true);}catch(e){alertMessage(e.message);}finally{calendarBusy=false;}};
}

function chooseView(name,{scroll=true}={}){
 if(name!=='home')shipUI?.close?.();
 state.views=name;
 for(const view of ['home','records','budget','report','settings'])$('view-'+view).classList.toggle('hidden',view!==name);
 document.querySelectorAll('.bottom [data-view]').forEach(x=>x.classList.toggle('active',x.dataset.view===name));
 if(name==='report')refreshTrend();refreshHealth();
 if(name==='records'){
  const data=compute();
  if(data){displayRows('records',data.items,150,data.closedAt);appendDebtHistory(data);}
 }
 if(scroll)window.scrollTo?.({top:0,behavior:'auto'});
}
function chooseBudget(name){
 if(!['wallets','debt','future','rules','calendar'].includes(name))return;
 chooseView('budget');
 for(const key of ['wallets','debt','future','rules','calendar'])$('budget-'+key).classList.toggle('hidden',key!==name);
 document.querySelectorAll('.budget-switch [data-budget]').forEach(btn=>btn.setAttribute('aria-pressed',String(btn.dataset.budget===name)));if(name==='calendar')loadCalendar();
}
function line(name,value,detail){
 const row=el('div','line row between'),left=el('div');
 left.append(el('div','strong',name));
 if(detail)left.append(el('div','tiny',detail));
 row.append(left,el('span','strong',value));return row;
}
function displayRows(target,items,limit=100,closedAt=false){
 const dest=$(target);dest.replaceChildren();
 if(!items.length){dest.append(el('div','empty','Hozircha yozuvlar yo‘q.'));return;}
 for(const t of items.slice(0,limit)){
  const row=el('div','line row between');
  const info=el('div','grow');
  const sign=t.kind==='income'?'+':'−';
  info.append(el('div','strong',t.category));
  info.append(el('div','tiny',t.date+' · '+(t.note||'')+(t.id.startsWith('pending:')?' · Yuborilmoqda':'')));
  const end=el('div');end.style.textAlign='right';
  end.append(el('div','strong '+(t.kind==='income'?'green':'red'),sign+money(t.amount)));
  if(target==='records'&&!t.id.startsWith('pending:')&&!closedAt){
   const edit=el('button','btn alt','Tahrirlash');
   edit.type='button';edit.style.cssText='font-size:11px;padding:5px 8px;min-height:30px;margin-top:5px';
   edit.onclick=()=>openEdit(t);
   const button=el('button','btn warning','O‘chirish');
   button.style.cssText='font-size:11px;padding:5px 8px;min-height:30px;margin:5px 0 0 4px';
   button.type='button';
   button.onclick=()=>{
    if(confirm('Shu yozuvni o‘chirasizmi?')){try{enqueue({action:'delete',transaction_id:t.id});}catch(e){alertMessage(e.message);}}
   };
   end.append(edit,button);
   const legacy=t.kind==='expense'&&state.month===F.today().slice(0,7)&&F.debtFromExpense(t.note,Number(t.amount));
   if(legacy){
    const convert=el('button','btn alt','Qarz to‘loviga o‘tkazish');convert.type='button';
    convert.style.cssText='display:block;font-size:11px;padding:5px 8px;min-height:30px;margin:5px 0 0 auto';
    convert.disabled=!state.online;
    convert.onclick=async()=>{
     if(!confirm(legacy.name+' · '+money(legacy.amount)+'\nBu eski chiqim haqiqiy qarz to‘lovi bo‘lsa va qarzlar bo‘limida avval qayd qilinmagan bo‘lsa, qarz to‘loviga o‘tkazing. Pul qoldig‘i o‘zgarmaydi. Tasdiqlaysizmi?'))return;
     convert.disabled=true;
     try{await directAccountOp('debt_convert_expense',state.active,{month:state.month,transaction_id:t.id,confirm:true});alertMessage('Chiqim qarz to‘loviga o‘tkazildi. Pul qoldig‘i o‘zgarmadi.',true);}
     catch(e){alertMessage(e.message);convert.disabled=!state.online;}
    };end.append(convert);
   }
  }
  row.append(info,end);dest.append(row);
 }
 if(items.length>limit)dest.append(el('p','tiny','Faqat so‘nggi '+limit+' ta yozuv ko‘rsatildi.'));
}
function debtCorrectionRow(data,type,id,name,amount,detail,settled=false){
 const row=el('div','line');row.append(line(name,money(amount),detail));
 const buttons=el('div','row');const edit=el('button','btn alt','Tahrirlash'),del=el('button','btn alt','Bekor qilish');
 const writable=state.online&&!data.closedAt&&state.month===F.today().slice(0,7);
 edit.type=del.type='button';edit.disabled=!writable||settled;del.disabled=!writable;
 const run=async(mode)=>{
  const wid=data.w.id,month=state.month;
  let extra={month,target_id:id,target_type:type,mode};
  if(mode==='edit'){
   if(type==='loan'){const n=prompt('Qarz bergan odam',name);if(n===null)return;extra.name=n.trim();if(!extra.name){alertMessage('Ismni kiriting');return;}}
   const raw=prompt('To‘g‘ri summa (so‘m)',String(amount));if(raw===null)return;
   extra.amount=Number(raw);if(!Number.isSafeInteger(extra.amount)||extra.amount<1){alertMessage('Summa noto‘g‘ri');return;}
  }
  if(!confirm(mode==='delete'?'Faqat shu qarz amalini bekor qilasizmi? Balans va qarz qoldig‘i qayta hisoblanadi.':'Qarz amali va balansni yangilaysizmi?'))return;
  edit.disabled=del.disabled=true;
  try{await directAccountOp('debt_correct',wid,extra);alertMessage(mode==='delete'?'Qarz amali bekor qilindi.':'Qarz amali yangilandi.',true);}
  catch(e){alertMessage(e.message);edit.disabled=!writable||settled;del.disabled=!writable;}
 };
 edit.onclick=()=>run('edit');del.onclick=()=>run('delete');buttons.append(edit,del);row.append(buttons);return row;
}
function appendDebtHistory(data, isOpen=false){
 const dest=$('records'),month=state.month,all=(data.debts||[]).filter(x=>!x.start_month||x.start_month<=month);
 const groups=new Map();
 for(const d of all){
  const name=d.debt_kind==='bank'?d.name:all.filter(x=>x.debt_kind!=='bank'&&F.debtNameMatches(x.name,d.name)).map(x=>x.name).sort((a,b)=>a.length-b.length)[0]||d.name;
  const key=d.debt_kind==='bank'?'bank:'+d.id:'person:'+name.trim().toLowerCase().replace(/[‘’ʻʼ]/g,"'");
  if(!groups.has(key))groups.set(key,{name,rows:[]});
  groups.get(key).rows.push(d);
 }
 const active=[],paid=[];
 let total=0;
 for(const g of groups.values()){
  const remaining=g.rows.reduce((s,x)=>s+F.debtRemaining(x),0);
  const rows=g.rows.filter(x=>x.start_month===month||x.paid_month>0);
  if(!remaining&&!rows.length)continue;
  const row=el('div','debt-person line'),header=el('div','debt-person-head');
  const name=el('span','strong debt-person-name',g.name);
  const amount=el('span','strong debt-person-amount',remaining?money(remaining):'✓ To‘landi');
  const more=el('button','debt-person-more','⋮');more.type='button';
  more.setAttribute('aria-label',g.name+' — qo‘shimcha amallar');more.setAttribute('aria-expanded','false');
  header.append(name,amount,more);row.append(header);
  const menu=el('div','debt-extra debt-person-menu'),history=el('div','debt-extra'),editor=el('div','debt-extra');
  menu.hidden=history.hidden=editor.hidden=true;
  const historyBtn=el('button','btn alt','Qarz tarixi'),editBtn=el('button','btn alt','Tahrirlash');
  historyBtn.type=editBtn.type='button';menu.append(historyBtn,editBtn);
  const historyTitle=el('div','tiny','Bu oy amallari · '+month);history.append(historyTitle);
  const editTitle=el('div','tiny','Tahrirlash uchun amalni tanlang');editor.append(editTitle);
  let count=0,shown=0;
  const historyItem=(label,value,sign)=>{
   const item=el('div','debt-history-item');item.append(el('span','',label),el('span','strong '+(sign==='+'?'green':sign==='−'?'red':''),sign+money(value)));history.append(item);shown++;
  };
  for(const x of rows){
   if(x.start_month===month){
    const kind=x.debt_kind||'new',label=kind==='bank'?'Bank majburiyati':kind==='existing'?'Mavjud qarz':'Qarz olindi';
    historyItem(label,Number(x.principal),kind==='new'?'+':'');
    if(kind!=='bank'){editor.append(debtCorrectionRow(data,'loan',x.id,x.name,Number(x.principal),label));count++;}
   }
   const payments=x.payments||[];
   for(const p of payments){const title=p.settled?'Bank tasdiqlagan yopish to‘lovi':'Qarz qaytarildi';historyItem(title,Number(p.amount),'−');if(p.settled&&p.waived>0)historyItem('Jadvaldan bekor bo‘lgan majburiyat (pul harakati emas)',Number(p.waived),'');editor.append(debtCorrectionRow(data,'payment',p.id,x.name,Number(p.amount),title,!!p.settled));count++;}
   if(!payments.length&&Number(x.paid_month||0)>0)historyItem('Qarz qaytarildi',Number(x.paid_month),'−');
  }
  if(!shown)history.append(el('p','tiny','Bu oy qarz amali yo‘q.'));
  if(!count)editor.append(el('p','tiny','Bu oy tahrirlanadigan amal yo‘q. Qarzdorlikni Byudjet bo‘limidan boshqarishingiz mumkin.'));
  const show=which=>{
   menu.hidden=!which;history.hidden=which!=='history';editor.hidden=which!=='edit';
   more.setAttribute('aria-expanded',which?'true':'false');
   historyBtn.setAttribute('aria-pressed',which==='history'?'true':'false');
   editBtn.setAttribute('aria-pressed',which==='edit'?'true':'false');
  };
  more.onclick=()=>show(menu.hidden?'menu':'');
  historyBtn.onclick=()=>show(history.hidden?'history':'menu');
  editBtn.onclick=()=>show(editor.hidden?'edit':'menu');
  row.append(menu,history,editor);
  if(remaining){active.push(row);total+=remaining;}else paid.push(row);
 }
 if(!active.length&&!paid.length)return;
 const box=el('details','card');box.dataset.recordsDebtKey=key();box.open=isOpen;box.append(el('summary','strong','Qarzlar'));
 for(const row of active)box.append(row);
 box.append(line('Jami qarzdorlik',money(total)));
 if(paid.length){const history=el('details','line');history.append(el('summary','strong','✓ To‘langan qarzlar ('+paid.length+')'));for(const row of paid)history.append(row);box.append(history);}
 dest.prepend(box);
}
function walletCard(data,b,compact=false){
 const past=data.walletHistory.find(x=>x.id===b.id),prior=b.savings?(past?.totalConfirmed||0):(past?.totalExpense||0);
 const box=el('details','line');box.append(el('summary','strong',b.label+' · '+money(b.remaining)+' qoldiq'));
 box.append(line('Oylik reja',money(b.planned)),line(b.savings?'Haqiqatan ajratildi':'To‘landi',money(b.paid)),line('Oylik qoldiq',money(b.remaining)));
 if(b.savings&&b.expense)box.append(line('Alohida xarajat yozuvlari',money(b.expense)));
 const earmark=F.reserveEarmarks(data.savingsGoals,data.strategy,data.wallets,state.month).find(x=>x.id===b.id);
 if(earmark){if(earmark.smallTarget||earmark.smallSaved)box.append(line('Kutilmagan xarajatlar · reja',money(earmark.small),'Haqiqiy zaxira: '+money(earmark.smallSaved)));if(earmark.extraTarget)box.append(line('Yostiqchaga qo‘shimcha reja',money(earmark.extra)));box.append(line('Band qilinmagan reja',money(earmark.freePlan)));if(earmark.small<earmark.smallTarget||earmark.extra<earmark.extraTarget)box.append(el('p','notice','Hamyon imkoniyatiga qarab ajratma kamaytirildi.'));}
 if(!compact&&data.strategy?.budget80&&b.id!=='qarz'&&!data.closedAt&&state.month===F.today().slice(0,7)){const edit=el('details','line');edit.append(el('summary','tiny','Zaxira sozlamalari'));const field=(title,value)=>{const l=el('label','',title),i=el('input');i.type='number';i.min='0';i.step='1';i.value=String(value||0);l.append(i);edit.append(l);return i;};const small=field('Kutilmagan xarajatlar uchun oyiga',data.strategy.smallReserves?.[b.id]?.monthly),saved=field('Kichik zaxirada haqiqatan bor pul',data.strategy.smallReserves?.[b.id]?.saved),extra=field('Bu oy yostiqchaga qo‘shimcha reja',data.strategy.extraMonth===state.month?data.strategy.extraReserve?.[b.id]:0);const save=el('button','btn alt','Saqlash');save.type='button';save.onclick=async()=>{save.disabled=true;try{const values=[small,saved,extra].map(x=>Number(x.value));if([small,saved,extra].some(x=>x.value==='')||!values.every(x=>Number.isSafeInteger(x)&&x>=0))throw Error('Summalarni tekshiring');const s=data.strategy;await directAccountOp('strategy_save',data.w.id,{month:state.month,settings:{...s,smallReserves:{...s.smallReserves,[b.id]:{monthly:values[0],saved:values[1]}},extraMonth:state.month,extraReserve:{...(s.extraMonth===state.month?s.extraReserve:{}),[b.id]:values[2]}}});alertMessage('Zaxira rejasi saqlandi.',true);}catch(e){alertMessage(e.message);save.disabled=false;}};edit.append(el('p','tiny','Reja bankdagi pul emas. Haqiqatan yig‘ilgan mablag‘ni alohida tasdiqlang.'),save);box.append(edit);}
 const bar=el('div','bar'),fill=el('div','bar-fill'+(b.remaining<0?' over':''));fill.style.width=(b.planned>0?Math.max(0,Math.min(100,b.paid/b.planned*100)):0)+'%';bar.append(fill);box.append(bar);
 box.append(line('Oldingi oylar jami',money(prior)),line(b.savings?'Jami tasdiqlangan jamg‘arma':'Jami sarflangan',money(prior+b.paid)));
 if(!compact){
  const hist=el('details');hist.append(el('summary','strong','📊 Oylik tarix'));
  for(const r of past?.months||[])hist.append(line(r.month,money(b.savings?r.confirmed:r.expense)));
  hist.append(line(b.month,money(b.paid)),el('p','tiny','Tarixiy jami, joriy bank balansi emas.'));
  box.append(hist);
 }
 return box;
}
function closeDebtPanel(wid){
 if(state.active!==wid)return;
 const panel=$('debt-panel').querySelector('details');if(panel)panel.open=false;
}
function renderDebtPanel(data,isOpen=false){
 const d=F.debtMonth(data.debts,state.month),panel=el('details','card');
 const upcoming=data.upcomingDebts||[],futureTotal=upcoming.reduce((s,x)=>s+x.principal,0);
 const active=d.active.filter(x=>x.remaining>0),paid=(data.debts||[]).filter(x=>x.start_month<=state.month&&F.debtRemaining(x)===0);
 panel.dataset.debtPanelKey=key();panel.open=isOpen;
 panel.append(el('summary','strong',active.length||paid.length||upcoming.length?'💳 Qarzdorlik · '+money(active.reduce((s,x)=>s+x.remaining,0)+futureTotal)+' qoldi':'＋ Qarz oldim'));
 panel.append(el('p','tiny','Qarz daromad emas. Mavjud qarz balansga qo‘shilmaydi. Bank krediti uchun qolgan jami to‘lovni bank jadvalidan kiriting.'));
 const writable=state.online&&!data.closedAt&&state.month===F.today().slice(0,7);
 const addDebt=kind=>{
 const add=el('button','btn alt',kind==='new'?'＋ Yangi qarz oldim':kind==='existing'?'＋ Mavjud qarz':'🏦 Bank krediti');add.type='button';add.disabled=!writable;
 add.onclick=async()=>{
  const name=prompt(kind==='bank'?'Bank nomi':'Kimdan qarz?');if(!name)return;
  const raw=prompt(kind==='bank'?'Bank jadvali bo‘yicha qolgan JAMI to‘lov (foizlar bilan, so‘m)':'Qarz qoldig‘i (so‘m)');if(raw===null)return;
  const n=Number(raw);if(!Number.isSafeInteger(n)||n<1){alertMessage('Summa noto‘g‘ri');return;}
  const p=data.plan,available=p?(p.buckets||[]).filter(([id])=>!['ehson','kelajak','oyin','qarz'].includes(id)).reduce((s,[id])=>s+Number(p[id]||0),0):0;
  let monthly=null;
  if(kind==='bank'){const v=prompt('Jadvaldagi majburiy oylik to‘lov (so‘m)');if(v===null)return;monthly=Number(v);if(!Number.isSafeInteger(monthly)||monthly<1||monthly>n){alertMessage('Oylik to‘lov noto‘g‘ri');return;}}
  const rec=F.debtMonths(n,available),m=prompt(kind==='bank'?'Qolgan muddat (1–120 oy)':'Muddat (1–24 oy)',String(kind==='bank'?Math.ceil(n/monthly):rec.months));if(m===null)return;
  const term=Number(m);if(!Number.isInteger(term)||term<1||term>(kind==='bank'?120:24)){alertMessage('Muddat noto‘g‘ri');return;}
  if(kind==='bank'&&monthly*term<n){alertMessage('Qolgan jami to‘lovni va muddatni bank jadvalidan tekshiring');return;}
  const v=prompt('Har oy to‘lov kuni (1–31; ixtiyoriy qarzlarda bo‘sh qoldirish mumkin)',kind==='bank'?'10':'');if(v===null)return;
  const day=v.trim()===''?null:Number(v);if((kind==='bank'&&day===null)||(day!==null&&(!Number.isInteger(day)||day<1||day>31))){alertMessage('To‘lov kuni noto‘g‘ri');return;}
  if(!confirm(kind==='new'?'Yangi qarz: balansga '+money(n)+' qo‘shiladi. Saqlaysizmi?':'Mavjud majburiyat: balansga pul qo‘shilmaydi. Joriy oydan reja boshlanadi. Saqlaysizmi?'))return;
  add.disabled=true;try{await directAccountOp('debt_create',data.w.id,{month:state.month,name,amount:n,months:term,debt_kind:kind,monthly_due:monthly,due_day:day});closeDebtPanel(data.w.id);alertMessage('Qarz rejasi saqlandi.',true);}catch(e){alertMessage(e.message);}finally{add.disabled=!writable;}
 };panel.append(add);
 };
 for(const kind of ['new','existing','bank'])addDebt(kind);
 const batch=el('button','btn alt','＋ Bir nechta kredit');batch.type='button';batch.disabled=!writable;batch.onclick=()=>{chooseView('home');const input=$('quick-text');if(!input.value.trim())input.value='Kreditlar keyingi oy\n';input.focus();showPreview();};panel.append(batch);
 for(const x of active){
  panel.append(line(x.name,money(x.remaining),'Reja: '+money(x.due)+' · to‘landi: '+money(x.paid)+' · qolgan oylik: '+money(x.outstanding)+(x.due_day?' · '+x.due_day+'-kun':'')+' · '+x.months+' oy'));
  if(x.remaining>0){const pay=el('button','btn alt','To‘lovni qayd etish');pay.type='button';pay.disabled=!writable;pay.onclick=async()=>{const raw=prompt('Haqiqiy to‘lov (so‘m)');if(raw===null)return;const n=Number(raw);if(!Number.isSafeInteger(n)||n<1||n>x.remaining){alertMessage('To‘lov summasi noto‘g‘ri');return;}if(!confirm('To‘lovni qayd etasizmi?'))return;pay.disabled=true;try{await directAccountOp('debt_payment',data.w.id,{month:state.month,debt_id:x.id,amount:n});closeDebtPanel(data.w.id);alertMessage('Qarz to‘lovi qayd etildi.',true);}catch(e){alertMessage(e.message);pay.disabled=false;}};panel.append(pay);}
  if(data.bankSettlementEnabled&&x.debt_kind==='bank'&&x.remaining>0){
   const settle=el('button','btn alt','🏦 Muddatidan oldin yopish');settle.type='button';settle.disabled=!writable;
   const month=state.month,wid=data.w.id;
   settle.onclick=async()=>{
    const raw=prompt('Bank ilovasida tasdiqlangan to‘liq yopish summasi (so‘m). Bu faqat qayd; bot bankka pul o‘tkazmaydi.');
    if(raw===null)return;const cash=Number(raw);
    if(!Number.isSafeInteger(cash)||cash<1||cash>x.remaining){alertMessage('Yopish summasini va bank jadvalidagi qoldiqni tekshiring.');return;}
    if(!confirm('Jadvaldagi qolgan majburiyat: '+money(x.remaining)+'\nHaqiqiy to‘langan: '+money(cash)+'\nJadvaldan bekor bo‘ladigan majburiyat: '+money(x.remaining-cash)+' (pul kirimi emas).\nBank kreditni to‘liq yopganini TASDIQLAYSIZMI?'))return;
    if(state.active!==wid||state.month!==month){alertMessage('Hisob yoki oy o‘zgargan. Qayta oching.');return;}
    settle.disabled=true;
    try{await directAccountOp('debt_settle',wid,{month,debt_id:x.id,cash,expected_remaining:x.remaining,confirm:true});closeDebtPanel(wid);alertMessage('✅ Bank yopish amali qayd etildi. Faqat haqiqiy to‘lov pul qoldig‘idan ayirildi.',true);}
    catch(e){alertMessage(e.message);settle.disabled=false;}
   };panel.append(settle);
  }
 }
 panel.append(line('Bu oy qolgan to‘lov',money(d.outstanding)));const gap=Math.max(0,d.outstanding-Math.max(0,(data.plan?.qarz||0)-d.paid));if(gap)panel.append(el('p','notice','⚠️ Oylik rejasidan qoplanmagan: '+money(gap)));
 if(upcoming.length){
  panel.append(line('Kelgusi kreditlar qoldig‘i',money(futureTotal)));
  const periods=[...new Set(upcoming.map(x=>x.start_month))].sort();
  for(const month of periods){
   const group=upcoming.filter(x=>x.start_month===month);
   panel.append(line(month+' dan boshlanadigan to‘lov',money(group.reduce((s,x)=>s+x.monthly_due,0))));
   for(const x of group)panel.append(line(x.name,money(x.principal),'To‘lov hali boshlanmagan · '+money(x.monthly_due)+'/oy · '+x.months+' oy'));
  }
 }
 if(paid.length){
  const history=el('details','line');history.append(el('summary','strong','🕘 Tarix · To‘langan qarzlar ('+paid.length+')'));
  for(const x of paid)history.append(line(x.name,'✓ Yopilgan','Jami to‘landi: '+money(Number(x.paid_before||0)+Number(x.paid_month||0))+' · Bu oy: '+money(Number(x.paid_month||0))+((x.waived_before||x.waived_month)?' · Jadvaldan bekor: '+money(Number(x.waived_before||0)+Number(x.waived_month||0)):'')));
  panel.append(history);
 }
 return panel;
}
function renderPlan(data){
 const container=$('allocation');container.replaceChildren();
 const debtHost=$('debt-panel'),previousDebt=debtHost.querySelector('details[data-debt-panel-key]');
 debtHost.replaceChildren(renderDebtPanel(data,Boolean(previousDebt?.dataset.debtPanelKey===key()&&previousDebt.open)));
 $('allocation-controls').replaceChildren();$('future-content').replaceChildren();
 renderAllocationControls($('allocation-controls'),data,$('future-content'));
 const enabled=data.allocationEnabled,btn=$('allocation-toggle');
 const pending=state.queue.some(op=>op.workspace_id===data.w.id&&op.action==='allocation_toggle');
 btn.textContent=pending?'Saqlanmoqda…':enabled?'O‘chirish':'Yoqish';
 btn.disabled=pending||!state.storageOK;
 btn.onclick=()=>{
  if(pending)return;
  try{
   enqueue({action:'allocation_toggle',enabled:!enabled});
   alertMessage('Faqat «'+data.w.name+'» hisobining taqsimot sozlamasi o‘zgartirildi.',true);
  }catch(err){alertMessage(err.message);}
 };
 $('allocation-scope').textContent='Shu hisobdagi barcha haqiqiy kirimlar (oylik, avans, xizmat va boshqa daromad) taqsimlanadi. Bu pul o‘tkazmasi emas.';
 const p=data.plan;
 const incomeRows=data.items.filter(x=>x.kind==='income');
 const unmatched=incomeRows.filter(x=>!F.salaryIncome(x));
 const maybeSalary=enabled?data.items.filter(x=>isSalaryNote(x.note)&&x.kind==='expense'):[];
 const editableSalary=maybeSalary.length===1&&maybeSalary[0].id&&!String(maybeSalary[0].id).startsWith('pending:')&&!data.closedAt?maybeSalary[0]:null;
 $('allocation-intro').textContent=p?'Rejadagi mablag‘lar (xarajat emas).':
  !enabled?'Bu hisobda avtomatik taqsimot o‘chiq. Xohlasangiz «Yoqish» tugmasini bosing.':
  maybeSalary.some(x=>x.kind==='expense')?'Ehtimol, oyligingiz xarajat deb yozilgan. Yozuvni tekshirib, «Maosh» kirimiga to‘g‘rilang.':
  unmatched.length?'Kirim saqlangan, lekin «Maosh» kategoriyasida emas. «Yozuvlar» bo‘limida ushbu kirimni «Maosh» kategoriyasiga tahrirlang.':
  'Oylik kiritish uchun Asosiy sahifada «+4 mln oylik» deb yozing.';
 if(!p){
  if(!enabled)return;
  for(const b of data.wallets)container.append(walletCard(data,b));
  if(editableSalary){
   const fix=el('button','btn alt','💰 Oylik deb to‘g‘rilash');
   fix.type='button';
   fix.onclick=()=>{
    if(!confirm('«'+editableSalary.note+'» '+money(editableSalary.amount)+' yozuvini «Maosh» kirimiga o‘zgartirasizmi? Eski yozuv tahrirlanadi, yangi pul qo‘shilmaydi.'))return;
    try{
     enqueue({action:'edit',transaction_id:editableSalary.id,
      entry:{kind:'income',category:data.prefs.categories.income.includes('Maosh')?'Maosh':'Asosiy ish',amount:editableSalary.amount,note:editableSalary.note,date:editableSalary.date}});
     alertMessage('Yozuv «Maosh» kirimiga tahrirlandi. Byudjet taqsimoti yangilanadi.',true);
    }catch(e){alertMessage(e.message);}
   };
   container.append(fix);
  }else if(unmatched.length||maybeSalary.length){
   const fix=el('button','btn alt','🧾 Kirimni tekshirish');fix.type='button';fix.onclick=()=>chooseView('records');container.append(fix);
  }else {
   const start=el('button','btn alt','⚡ Oylik kiritish');start.type='button';
   start.onclick=()=>{chooseView('home');$('quick-text').focus();};container.append(start);
  }
  return;
 }
 container.append(el('div','value',money(p.salary)));
 if(p.reservePlan){const r=p.reservePlan;container.append(line('Moliyaviy yostiqcha · bu oy reja',money(r.planned),'Taqsimlanadigan pul: '+money(p.budgetSalary)),line('Haqiqatan yig‘ilgan zaxira',money(r.confirmed),'Maqsad: '+money(r.goal)));if(r.needsReview)container.append(el('p','notice','20% reja imkoniyatingizga moslashtirildi. Hamyonlarni tekshiring.'));if(r.essentialGap)container.append(el('p','notice','Ro‘zg‘orga '+money(r.essentialGap)+' yetishmaydi. Hamyon foizlarini o‘zingiz moslang.'));if(r.incomeGap)container.append(el('p','notice','Zaruriy xarajat va qarzlarga '+money(r.incomeGap)+' yetishmaydi.'));if(r.redirected)container.append(line('Yangi yo‘nalish · '+r.destinationLabel,money(r.redirected)));if(r.goal>0&&r.confirmed>=r.goal)container.append(el('p','notice','🎉 Yostiqcha maqsadingizga yetdingiz! Keyingi ajratmalar yo‘nalishini moliyaviy rejada tanlang.'));}
 for(const b of data.wallets)container.append(walletCard(data,b));
 if(maybeSalary.length){const fix=el('button','btn alt',editableSalary?'⚠️ Avans/maoshni kirimga to‘g‘rilash':'⚠️ Avans yoki maosh yozuvini tekshirish');fix.type='button';fix.onclick=()=>{if(!editableSalary){chooseView('records');return;}if(!confirm('«'+editableSalary.note+'» '+money(editableSalary.amount)+' yozuvini daromadga o‘zgartirasizmi? Yangi yozuv qo‘shilmaydi.'))return;try{enqueue({action:'edit',transaction_id:editableSalary.id,entry:{kind:'income',category:data.prefs.categories.income.includes('Maosh')?'Maosh':'Asosiy ish',amount:editableSalary.amount,note:editableSalary.note,date:editableSalary.date}});alertMessage('Kirim to‘g‘rilandi. Taqsimot yangilandi.',true);}catch(e){alertMessage(e.message);}};container.append(fix);}
 if(p.hardShortfall>0)container.append(el('div','notice','⚠️ Qat’iy limitlar uchun '+money(p.hardShortfall)+' yetishmaydi. Qat’iy limitlar avtomatik kamaytirilmaydi.'));
 if(p.leisureShortfall>0)container.append(el('div','notice','⚠️ Dam olish limitiga '+money(p.leisureShortfall)+' yetishmaydi.'));
}
function foundationEstimate(total,months,stable,emergency,essential,emergencyMonths,goals,month,mode,fixedIncome){
 if(!Number.isSafeInteger(total)||total<0||total>12000000000000||!Number.isInteger(months)||months<1||months>12||![stable,emergency,essential].every(n=>Number.isSafeInteger(n)&&n>=0&&n<=1000000000000)||![3,6].includes(emergencyMonths))throw Error('Raqamlarni tekshiring');
 const average=mode==='variable'?total/months:fixedIncome;
 const salary=mode==='variable'?Math.floor(total*4/(months*5)):fixedIncome;
 const stableTarget=mode==='variable'?salary*3:0;
 const emergencyTarget=essential*emergencyMonths;
 let required=0,urgent=0,missing=0;
 const serial=m=>Number(m.slice(0,4))*12+Number(m.slice(5));
 for(const g of goals){
  const remaining=Math.max(0,g.target-g.saved);
  if(!remaining)continue;
  if(!F.validMonth(g.end)){missing++;continue;}
  const left=Math.max(1,serial(g.end)-serial(month)+1),part=Math.ceil(remaining/left);
  required+=part;if(left===1)urgent+=part;
 }
 return {salary,average,reserve:Math.max(0,average-salary),stableTarget,stableMissing:Math.max(0,stableTarget-stable),emergencyTarget,emergencyMissing:Math.max(0,emergencyTarget-emergency),required,urgent,missing};
}
let futureTab='foundation';
function chooseFutureTab(key){
 const host=$('future-content');if(!host||!['foundation','savings','goals','investments'].includes(key))return;
 futureTab=key;
 for(const section of host.querySelectorAll('[data-future-section]'))section.hidden=section.dataset.futureSection!==key;
 for(const button of host.querySelectorAll('[data-future-tab]'))button.setAttribute('aria-pressed',String(button.dataset.futureTab===key));
}
function futureNavigation(host){
 const nav=el('div','shortcut-grid budget-switch');
 nav.setAttribute('role','group');nav.setAttribute('aria-label','Kelajak navigatsiyasi');
 const panels={};
 for(const [key,title] of [['foundation','🌱 Poydevor'],['savings','👛 Jamg‘arma'],['goals','🎯 Maqsadlar'],['investments','📈 Investitsiya']]){
  const btn=el('button','btn alt',title);btn.type='button';btn.dataset.futureTab=key;btn.onclick=()=>chooseFutureTab(key);nav.append(btn);
  const panel=el('div');panel.dataset.futureSection=key;panels[key]=panel;
 }
 host.append(el('h2','','Kelajak'),nav,...Object.values(panels));chooseFutureTab(futureTab);return panels;
}
function renderStrategyPreview(data){
 const saved=data.strategy||{},month=state.month;
 const panel=el('details','line');panel.open=true;panel.append(el('summary','strong','🌱 Moliyaviy rejam'));
 const result=el('div'),edit=el('details');edit.append(el('summary','strong','Sozlash / tahrirlash'));
 const input=(type,value,placeholder)=>{const x=el('input');x.type=type;x.value=value??'';x.placeholder=placeholder||'';x.setAttribute('aria-label',placeholder||'Qiymat');return x;};
 const select=(options,value)=>{const x=el('select');for(const [v,l] of options){const o=el('option','',l);o.value=v;x.append(o);}x.value=value;return x;};
 const label=(name,x)=>{const box=el('label');box.append(el('div','tiny',name),x);return box;};
 const mode=select([['fixed','Har oy bir xil oylik olaman'],['variable','Daromadim har oy har xil']],saved.mode||'fixed');
 const budget80=select([['off','Hozirgi taqsimot'],['on','80/20 — imkoniyatga qarab zaxira']],saved.budget80===false?'off':'on');
 const months=input('number',saved.months||12,'Oylar soni');months.min='1';months.max='12';months.step='1';
 const total=input('number',saved.total??'','Davrdagi jami sof daromad');total.min='0';total.step='1';
 const annualBox=el('div');annualBox.append(label('Necha oy hisoblaymiz? (1–12)',months),label('Shu davrdagi sof daromad (ish xarajati ayirilgan)',total));
 const historyButton=el('button','btn alt','Tarixdan hisoblash');historyButton.type='button';
 const hist=el('p','tiny');annualBox.append(historyButton,hist);
 const currentMonth=F.today().slice(0,7),closedRows=[];
 if(trendOwner===data.w.id){
  for(let i=1;i<=12;i++){
   const d=new Date(currentMonth+'-01T00:00:00Z');d.setUTCMonth(d.getUTCMonth()-i);
   const key=d.toISOString().slice(0,7),r=state.months.find(x=>x.month===key&&x.closed_at);
   if(!r)break;closedRows.push(r);
  }
 }
 historyButton.disabled=!closedRows.length||month!==currentMonth;
 hist.textContent=closedRows.length?closedRows.length+' ta ketma-ket yopilgan oy mavjud. Kirim yig‘indisi sof foyda bo‘lmasligi mumkin; ish xarajatlarini ayirib tasdiqlang.':'Yopilgan oylar tarixi yetarli emas. Eski sof daromad va oy sonini bir marta kiriting.';
 historyButton.onclick=()=>{
  const n=Number(months.value);
  if(!Number.isInteger(n)||n<1||n>12){alertMessage('1–12 oy kiriting');return;}
  if(n>closedRows.length){alertMessage('Faqat '+closedRows.length+' ta yopilgan oy mavjud. Oy sonini kamaytiring yoki sof daromadni qo‘lda kiriting.');return;}
  if(!confirm('Tanlangan '+n+' oy kirimlari yig‘indisi olinadi. Ish xarajatlari ayirilmagan bo‘lsa, natijani sof daromadga to‘g‘rilang. Davom etasizmi?'))return;
  total.value=String(closedRows.slice(0,n).reduce((a,r)=>a+Number(r.income),0));refresh();
 };
 const stable=input('number',saved.stable??0,'Barqarorlik zaxirasida haqiqatan bor pul');stable.min='0';stable.step='1';
 const essential=input('number',saved.essential??0,'Bir oy yashash uchun kerakli pul');essential.min='0';essential.step='1';
 const emergency=input('number',saved.emergency??0,'Zaxirada hozir qancha pul bor?');emergency.min='0';emergency.step='1';
 const emergencyMonths=select([['3','3 oy'],['6','6 oy']],String(saved.emergencyMonths||6));
 const destination=select([['','Yostiqchani davom ettirish'],...data.wallets.filter(b=>b.id!=='qarz').map(b=>[b.id,b.label])],saved.reserveDestination||'');
 const destinationRow=label('Yostiqcha to‘lgach ajratma qayerga borsin?',destination);
 const goalInputs=[];
 const goalBox=el('details');goalBox.append(el('summary','strong','Maqsadli jamg‘arma muddatlari'));
 for(const g of data.savingsGoals){
  if(g.saved>=g.target)continue;
  const end=input('month',Object.hasOwn(saved.deadlines||{},g.name)?saved.deadlines[g.name]:'','Maqsad muddati');goalInputs.push({g,end});
  goalBox.append(line(g.name,money(Math.max(0,g.target-g.saved)),'Qolgan summa'),end);end.oninput=()=>refresh();
 }
 if(!goalInputs.length)goalBox.append(el('p','tiny','Quyidagi Moliyaviy maqsadlar bo‘limidan maqsad qo‘shing.'));
 function settings(){
  return {reserveDestination:destination.value,budget80:budget80.value==='on',mode:mode.value,months:Number(months.value),total:Number(total.value),stable:Number(stable.value),emergency:Number(emergency.value),essential:Number(essential.value),emergencyMonths:Number(emergencyMonths.value),goalSources:saved.goalSources||{},deadlines:Object.fromEntries(goalInputs.filter(x=>x.end.value).map(x=>[x.g.name,x.end.value]))};
 }
 function refresh(){
  destinationRow.hidden=!(Number(essential.value)>0&&Number(emergency.value)>=Number(essential.value)*Number(emergencyMonths.value));
  annualBox.hidden=mode.value!=='variable';stable.parentElement&&(stable.parentElement.hidden=mode.value!=='variable');
  result.replaceChildren();
  try{
   const v=settings(),variable=v.mode==='variable';
   if(variable&&(!total.value||!v.total)){result.append(el('p','tiny','Sof daromad va oy sonini kiriting.'));return;}
   const calc=foundationEstimate(v.total,v.months,v.stable,v.emergency,v.essential,v.emergencyMonths,goalInputs.map(({g,end})=>({...g,end:end.value})),month,v.mode,Number(data.plan?.salary??data.summary.income));
   if(variable){
    result.append(line('Barqaror oylik',money(calc.salary),v.months+' oylik daromad asosida'),line('O‘rtacha oylik zaxira',money(calc.reserve)),line('3 oylik barqarorlik zaxirasi',money(v.stable)+' / '+money(calc.stableTarget)),line('Yana kerak',money(calc.stableMissing)));
   }else result.append(line('Oylik daromad',money(calc.salary)));
   result.append(line('Maqsadli jamg‘armalar',money(calc.required),'Oyiga kerak'),line('Favqulodda zaxira',money(v.emergency)+' / '+(v.essential?money(calc.emergencyTarget):'Me’yor belgilanmagan')));
   if(calc.missing)result.append(el('p','tiny',calc.missing+' ta maqsad muddati belgilanmagan.'));
   const phase=!calc.salary?'Daromadni aniqlash':!v.essential?'Zaruriy xarajat me’yorini belgilash':v.emergency<v.essential?'Kichik favqulodda zaxira va barqarorlikni shakllantirish':calc.stableMissing?'Barqarorlik zaxirasini to‘ldirish':calc.required||calc.missing?'Maqsadli xarajatlarni rejalashtirish':calc.emergencyMissing?'Favqulodda zaxirani to‘ldirish':'Investitsiya imkoniyatini ko‘rib chiqish';
   result.append(el('div','notice','Keyingi qadam: '+phase));
   const steps=el('details','line');steps.append(el('summary','strong','7 qadam · yo‘l xaritasi'));
   const step=(name,done,action,skip=false)=>{
    const row=el('div','line row between');
    row.append(el('span','tiny',(skip?'— ':done?'✓ ':'○ ')+name));
    if(action){const btn=el('button','btn alt','Ochish');btn.type='button';btn.onclick=action;row.append(btn);}steps.append(row);
   };
   const focusField=x=>()=>{edit.open=true;x.scrollIntoView({block:'center'});x.focus();};
   step('1. Daromad turi',!!calc.salary,focusField(mode));
   step('2. Barqaror oylik',!!calc.salary,focusField(variable?total:mode),!variable);
   step('3. Kichik zaxira (1 oy)',v.essential>0&&v.emergency>=v.essential,focusField(essential));
   step('4. Barqarorlik zaxirasi (3 oy)',calc.stableTarget>0&&!calc.stableMissing,focusField(stable),!variable);
   step('5. Maqsadli jamg‘armalar',!calc.missing&&!calc.required,()=>chooseFutureTab('goals'));
   step('6. Favqulodda zaxira (3–6 oy)',v.essential>0&&!calc.emergencyMissing,focusField(emergency));
   step('7. Investitsiyani ko‘rib chiqish',false,()=>chooseFutureTab('investments'));
   result.append(steps);
   if(v.essential>0)result.append(line('Kichik zaxira uchun yana',money(Math.max(0,v.essential-v.emergency))));
   if(calc.urgent)result.append(el('p','tiny','Shu oy muddati keladigan maqsadlar: '+money(calc.urgent)+'. Ularni kutib qoldirmang.'));
   if(!data.allocationEnabled||!calc.salary)return;
   const shadow={kind:data.w.kind,allocation_enabled:true,allocation_rules:data.allocationRules,categories:data.prefs.categories,keywords:data.prefs.keywords,debts:data.debts,budgets:{[month]:cached()?.budgets||{}},transactions:[...data.items.filter(x=>x.kind!=='income'),{kind:'income',amount:calc.salary,date:month+'-01',category:data.prefs.categories.income[0],note:'Faqat reja'}]};
   const plan=F.salaryAllocation(shadow,month);
   const detail=el('details');detail.append(el('summary','strong','Barqaror oylik taqsimoti · reja'));
   for(const [key,name] of plan.buckets)detail.append(line(name,money(plan[key]||0)));
   if(plan.debt?.shortfall>0)detail.append(el('p','notice','Qarz to‘loviga '+money(plan.debt.shortfall)+' yetishmaydi.'));
   if(plan.hardShortfall>0)detail.append(el('p','notice','Qat’iy limitlarga '+money(plan.hardShortfall)+' yetishmaydi.'));
   const future=Number(plan[plan.savingsKey]||0);
   detail.append(line('Kelajak ajratmasi (reja)',money(future)),line('Maqsadlar uchun oyiga kerak',money(calc.required)));
   if(calc.required>future)detail.append(el('p','notice','⚠️ Maqsadli jamg‘armalarga oyiga '+money(calc.required-future)+' yetishmaydi. Boshqa bo‘limlardan avtomatik olinmaydi.'));
   detail.append(el('p','tiny','20% barqarorlik zaxirasi va Kelajak ajratmasi alohida rejalardir. Bir pulni ikki marta zaxira sifatida tasdiqlamang. Kichik zaxira to‘liq favqulodda zaxiraning bir qismi. Bu bank o‘tkazmasi emas.'));
   result.append(detail);
  }catch(e){result.append(el('p','notice',e.message));}
 }
 const saveBtn=el('button','btn alt','✓ Rejani saqlash');saveBtn.type='button';saveBtn.disabled=month!==currentMonth||!!data.closedAt;
 saveBtn.onclick=async()=>{saveBtn.disabled=true;try{const v=settings();if(v.mode==='variable'&&(!total.value||!v.total))throw Error('Sof daromadni kiriting');if(v.budget80&&!v.essential)throw Error('Bir oy yashash uchun kerakli pulni kiriting');if(v.budget80!==!!saved.budget80&&!confirm('Yangi taqsimot joriy oy va keyingi oylar rejasiga qo‘llanadi. Eski yozuvlar o‘zgarmaydi. Tasdiqlaysizmi?')){saveBtn.disabled=false;return;}await directAccountOp('strategy_save',data.w.id,{month,settings:v});alertMessage('Moliyaviy reja saqlandi.',true);}catch(e){alertMessage(e.message);saveBtn.disabled=false;}};
 edit.append(label('Daromadingizni qanday olasiz?',mode),label('Pulni qanday taqsimlaymiz?',budget80),annualBox,label('Barqaror oylik uchun zaxira',stable),label('Bir oy yashash uchun kerakli pul',essential),label('Necha oylik zaxira yig‘amiz?',emergencyMonths),label('Zaxirada hozir qancha pul bor?',emergency),destinationRow,goalBox,saveBtn);
 for(const x of [months,total,stable,essential,emergency,emergencyMonths]){x.oninput=refresh;x.onchange=refresh;}
 mode.onchange=refresh;
 mode.oninput=mode.onchange;
 panel.append(el('p','tiny','80/20 ni yoqsangiz, hamyonlar rejasi moslashadi. Kirim-chiqim yozuvlari o‘zgarmaydi; zaxirada bor pulni o‘zingiz tasdiqlaysiz.'),result,edit);
 edit.open=!data.strategy;
 if(data.strategy&&data.strategy.month!==month&&month===currentMonth)panel.append(el('p','tiny','Oldingi oy rejasi. Yangi oy uchun tarixdan yangilab saqlang.'));
 refresh();return panel;
}

function renderAllocationControls(container,data,future){
 const writable=!data.closedAt&&state.month===F.today().slice(0,7);
 const button=(label,fn,disabled=false)=>{const b=el('button','btn alt',label);b.type='button';b.disabled=disabled;b.onclick=fn;return b;};
 const input=(type,value,placeholder)=>{const x=el('input');x.type=type;x.value=value??'';x.placeholder=placeholder||'';return x;};
 const doSave=async(b,action,extra)=>{
  b.disabled=true;
  try{await directAccountOp(action,data.w.id,extra);alertMessage('Serverda saqlandi.',true);}
  catch(e){alertMessage(e.message);b.disabled=false;}
 };
 const settings=el('details','line'),head=el('summary','strong','⚙️ Bo‘lim va foizlarni tahrirlash');settings.append(head);
 settings.append(el('p','tiny','Foizlar jami 100%. Standart ketma-ket formulaga mos umumiy foizlar ko‘rsatiladi. O‘zgarish joriy va keyingi oylarga amal qiladi.'));
 const initial=structuredClone(data.allocationRules||F.defaultAllocationRules()),rows=el('div'),maps=el('div');
 const savings=el('select');savings.setAttribute('aria-label','Jamg‘arma bo‘limi');
 const records=[],mapSelects=[];
 function refreshOptions(){
  const opts=records.map(r=>({id:r.id,label:r.name.value.trim()||'Yangi bo‘lim'}));
  const setOpts=(select,optional,fallback)=>{
   const value=select.options.length?select.value:(fallback||'');
   select.replaceChildren();
   if(optional){const o=el('option','','Tanlanmagan');o.value='';select.append(o);}
   for(const x of opts){const o=el('option','',x.label);o.value=x.id;select.append(o);}
   if(opts.some(x=>x.id===value)||optional&&value==='')select.value=value;
   else select.value=opts[0]?.id||'';
  };
  setOpts(savings,true,initial.savings);
  for(const m of mapSelects)setOpts(m.select,false,m.fallback);
 }
 function addRow(b){
  const wrapper=el('div','line'),name=input('text',b.label,'Bo‘lim nomi'),pct=input('number',b.bps/100,'Foiz');
  name.maxLength=40;pct.min='0';pct.max='100';pct.step='0.01';name.setAttribute('aria-label','Bo‘lim nomi');pct.setAttribute('aria-label','Foiz');
  name.disabled=pct.disabled=!writable;
  const record={id:b.id,name,pct,wrapper};records.push(record);
  name.oninput=refreshOptions;
  wrapper.append(name,pct,button('− Olib tashlash',()=>{if(records.length<=1){alertMessage('Kamida bitta bo‘lim qolsin');return;}records.splice(records.indexOf(record),1);wrapper.remove();refreshOptions();},!writable));
  rows.append(wrapper);refreshOptions();
 }
 for(const b of initial.buckets)addRow(b);
 for(const cat of data.prefs.categories.expense){
  const select=el('select'),fallback=Object.prototype.hasOwnProperty.call(initial.mapping,cat)?initial.mapping[cat]:F.expenseBucket({category:cat,note:''},data.w);
  select.setAttribute('aria-label',cat+' bo‘limi');select.disabled=!writable;
  mapSelects.push({cat,select,fallback});const row=el('div','line');row.append(el('div','tiny',cat),select);maps.append(row);
 }
 refreshOptions();savings.value=initial.savings||'';savings.disabled=!writable;
 const add=button('+ Bo‘lim qo‘shish',()=>{if(records.length>=12){alertMessage('12 ta bo‘lim chegarasi');return;}addRow({id:'custom_'+crypto.randomUUID().replace(/-/g,'').slice(0,20),label:'',bps:0});},!writable);
 const mapping=el('details');mapping.append(el('summary','strong','Xarajat kategoriyalarini bo‘limlarga bog‘lash'),maps);
 const saveBtn=button('✓ Taqsimotni saqlash',()=>{
  try{
   const buckets=records.map(r=>{if(r.pct.value.trim()==='')throw Error('Foizni kiriting');return {id:r.id,label:r.name.value,bps:Math.round(Number(r.pct.value)*100)};});
   const rules=F.validateAllocationRules({buckets,savings:savings.value||null,mapping:Object.fromEntries(mapSelects.map(m=>[m.cat,m.select.value]))});
   doSave(saveBtn,'allocation_rules',{month:state.month,rules});
  }catch(e){alertMessage(e.message);}
 },!writable);
 settings.append(rows,add,el('div','tiny','Jamg‘arma uchun asosiy bo‘lim'),savings,mapping,saveBtn);
 container.append(settings);
 const p=data.plan,planned=p?.savingsKey?Number(p[p.savingsKey]):null,actual=data.savingsConfirmed;
 const history=data.walletHistory.reduce((n,r)=>n+r.totalConfirmed,0);
 const panel=el('div','line');panel.append(el('h3','','🌱 Jamg‘arma'),line('Reja',planned===null?'Belgilanmagan':money(planned)),line('Tasdiqlangan',money(actual)));
 if(planned!==null){
  panel.append(line('Qolgan reja',money(Math.max(0,planned-actual))));
  const bar=el('div','bar'),fill=el('div','bar-fill');fill.style.width=(planned>0?Math.min(100,actual/planned*100):0)+'%';bar.append(fill);panel.append(bar);
  if(actual<planned)panel.append(el('p','tiny','Eslatma: rejani bajarish uchun yana '+money(planned-actual)+' qoldi.'));
 }
 const actualInput=input('number',actual,'Shu oy ajratgan jami');actualInput.min='0';actualInput.step='1';actualInput.disabled=!writable;
 const confirmBtn=button('✓ Jamg‘armani tasdiqlash',()=>{
  const n=Number(actualInput.value);
  if(actualInput.value===''||!Number.isSafeInteger(n)||n<0||n>99999999999999){alertMessage('To‘g‘ri jami summani kiriting');return;}
  doSave(confirmBtn,'savings_confirm',{month:state.month,amount:n});
 },!writable);
 panel.append(line('Oldingi oylar tasdiqlangan',money(history)),line('Jami tasdiqlangan',money(history+actual)));
 panel.append(el('p','tiny','Shu oy haqiqatda ajratgan jami pul. Bankka o‘tkazma yoki qo‘shimcha xarajat emas.'),actualInput,confirmBtn);
 const futurePanels=futureNavigation(future);
 try{futurePanels.foundation.append(renderStrategyPreview(data));}catch(e){console.error('Strategy preview failed',e);futurePanels.foundation.append(el('p','tiny','Moliyaviy reja vaqtincha ochilmadi. Asosiy hisoblar ishlashda davom etadi.'));}
 futurePanels.savings.append(panel);

 const goalPanel=el('div','line');goalPanel.append(el('h3','','🎯 Rejali xarajatlar va maqsadlar'));
 const goalPlan=state.month===F.today().slice(0,7)?F.goalWalletPlan(data.savingsGoals,data.strategy,data.wallets,state.month):null;
 if(goalPlan?.groups.length){const box=el('details','line');box.append(el('summary','strong','Oyiga hamyonlardan ajratish'));for(const g of goalPlan.groups){box.append(line(g.label,money(g.required),'Oylik rejadan band: '+money(g.required)+' · Erkin reja: '+money(g.freePlan)));if(g.shortfall)box.append(el('p','notice','Rejaga '+money(g.shortfall)+' yetishmaydi.'));}box.append(el('p','tiny','Faqat reja. Haqiqiy ajratmalar va xarajatlar alohida hisoblanadi.'));goalPanel.append(box);}if(goalPlan?.unassigned)goalPanel.append(el('p','tiny','Hamyon tanlanmagan maqsadlar: oyiga '+money(goalPlan.unassigned)));
 const form=el('details');form.append(el('summary','strong','+ Yangi maqsad / tahrirlash'));
 const name=input('text','','Maqsad nomi'),target=input('number','','Maqsad summasi'),saved=input('number','0','Yig‘ilgan jami'),deadline=input('month','','Xarid muddati');
 deadline.setAttribute('aria-label','Xarid muddati');
 const source=el('select');source.setAttribute('aria-label','Qaysi hamyondan yig‘amiz?');const blank=el('option','','Keyin tanlayman');blank.value='';source.append(blank);for(const b of data.wallets.filter(b=>b.id!=='qarz')){const o=el('option','',b.label);o.value=b.id;source.append(o);}
 name.maxLength=60;target.min='1';saved.min='0';
 for(const g of data.savingsGoals){
  const pct=Math.min(100,Math.floor(g.saved/g.target*100));
  goalPanel.append(line(g.name,money(g.saved)+' / '+money(g.target),pct+'% · Qoldi '+money(Math.max(0,g.target-g.saved))));
  const bar=el('div','bar'),fill=el('div','bar-fill');fill.style.width=pct+'%';bar.append(fill);goalPanel.append(bar);
  const end=data.strategy?.deadlines?.[g.name],schedule=F.goalSchedule(g.target,g.saved,end,state.month);
  if(schedule)goalPanel.append(line('Muddat: '+end,money(schedule.monthly)+' / oy',schedule.overdue?'Muddati o‘tgan':schedule.months+' oy qoldi'));const planned=goalPlan?.rows.find(r=>r.name===g.name);if(planned)goalPanel.append(line('Pul manbasi',planned.label||'Tanlanmagan','Reja, hali sarflanmagan'));
  const annual=el('details');annual.append(el('summary','tiny','Oylik jamg‘arma hisoblagichi'));const months=input('number','12','Qolgan oylar');months.min='1';months.max='120';months.step='1';const need=el('div','strong');const refresh=()=>{const n=Number(months.value);need.textContent=Number.isInteger(n)&&n>=1&&n<=120?'Oyiga '+money(Math.ceil(Math.max(0,g.target-g.saved)/n)):'1–120 oy kiriting';};months.oninput=refresh;refresh();annual.append(el('p','tiny','Maqsadga yetish uchun qolgan oylar'),months,need);goalPanel.append(annual);
  goalPanel.append(button('Tahrirlash',()=>{name.value=g.name;target.value=g.target;saved.value=g.saved;deadline.value=data.strategy?.deadlines?.[g.name]||'';source.value=data.strategy?.goalSources?.[g.name]||'';form.open=true;name.focus();}));
 }
 const saveGoal=button('✓ Maqsadni saqlash',()=>{
  const g={name:name.value.trim(),target:Number(target.value),saved:Number(saved.value),deadline:deadline.value,source:source.value};
  if(saved.value===''||!g.name||g.name.includes('|')||!Number.isSafeInteger(g.target)||g.target<=0||!Number.isSafeInteger(g.saved)||g.saved<0||g.target>99999999999999||g.saved>99999999999999){alertMessage('Maqsad nomi va summalarni tekshiring');return;}
  doSave(saveGoal,'savings_goal',{goal:g});
 });
 const preset=el('select');preset.setAttribute('aria-label','Rejali xarajat namunasi');
 for(const title of ['Maqsadni o‘zingiz kiriting','Maktabga tayyorgarlik','Qishki tayyorgarlik','Tug‘ilgan kun','Yillik sug‘urta','Salomatlik','Telefon almashtirish','Uy texnikasi','Uy ta’miri']){const o=el('option','',title);o.value=title==='Maqsadni o‘zingiz kiriting'?'':title;preset.append(o);}
 preset.onchange=()=>{if(!preset.value)return;const g=data.savingsGoals.find(x=>x.name===preset.value);name.value=preset.value;target.value=g?.target??'';saved.value=g?.saved??'0';deadline.value=data.strategy?.deadlines?.[preset.value]||'';source.value=data.strategy?.goalSources?.[preset.value]||'';};
 form.append(el('p','tiny','Mavsumiy, yillik yoki bir necha yillik xarid uchun nom, haqiqiy yig‘im va aniq muddatni kiriting.'),preset,name,target,saved,el('div','tiny','Xarid oyi (ixtiyoriy)'),deadline,el('div','tiny','Qaysi hamyondan yig‘amiz?'),source,saveGoal);
 goalPanel.append(form,el('p','tiny','Bir xil nom mavjud maqsadni yangilaydi. Yig‘ilgan jami oy almashganda saqlanadi. Maqsadlar balansga qo‘shilmaydi. Yangi davr uchun muddat va haqiqiy yig‘imni o‘zingiz tasdiqlang.'));
 futurePanels.goals.append(goalPanel);
 const inv=el('div','line');inv.append(el('h3','','📈 Investitsiyalar'));
 const sums=data.investments.reduce((a,r)=>({principal:a.principal+r.principal,value:a.value+r.value}),{principal:0,value:0});
 const gain=sums.value-sums.principal;
 inv.append(line('Kiritilgan sarmoya',money(sums.principal)),line('Joriy qiymat',money(sums.value)),line('Foyda / zarar',(gain<0?'−':'+')+money(Math.abs(gain))));
 const invForm=el('details');invForm.append(el('summary','strong','+ Investitsiya / tahrirlash'));
 const invName=input('text','','Nomi: masalan, oltin'),principal=input('number','','Kiritilgan jami'),value=input('number','','Joriy qiymat');
 invName.maxLength=60;principal.min='1';value.min='0';
 for(const r of data.investments){
  const g=r.value-r.principal;
  inv.append(line(r.name,money(r.value),(g<0?'−':'+')+money(Math.abs(g))));
  inv.append(button('Tahrirlash',()=>{invName.value=r.name;principal.value=r.principal;value.value=r.value;invForm.open=true;invName.focus();}));
 }
 const saveInv=button('✓ Investitsiyani saqlash',()=>{
  const g={name:invName.value.trim(),principal:Number(principal.value),value:Number(value.value)};
  if(!g.name||g.name.includes('|')||principal.value===''||value.value===''||!Number.isSafeInteger(g.principal)||g.principal<=0||!Number.isSafeInteger(g.value)||g.value<0||g.principal>99999999999999||g.value>99999999999999){alertMessage('Nom va summalarni tekshiring');return;}
  doSave(saveInv,'investment_save',{investment:g});
 });
 invForm.append(invName,principal,value,saveInv);inv.append(invForm,el('p','tiny','Joriy qiymat qo‘lda yangilanadi. Bir xil nom avvalgi yozuvni yangilaydi. Bu summa balansga qo‘shilmaydi; bank yoki birja bilan bog‘lanmagan.'));
 futurePanels.investments.append(inv);
}
function renderBudgets(data){
 const dest=$('limits');dest.replaceChildren();
 const cats=data.summary.budgets;
 for(const item of cats){
  const block=el('div','line'),title=el('div','row between');
  title.append(el('span','strong',item.category),el('span','tiny',(item.mode==='fixed'?'Qat’iy':item.mode==='auto'?'Taxminiy':'Limit yo‘q')+' · '+money(item.spent)+' / '+money(item.limit)));
  block.append(title);
  const bar=el('div','bar'),fill=el('div','bar-fill'+(item.limit&&item.spent>=item.limit?' over':''));
  fill.style.width=(item.limit?Math.min(100,item.spent/item.limit*100):0)+'%';bar.append(fill);block.append(bar);
  const actions=el('div','flex gap-top'),inp=el('input');inp.type='number';inp.min='0';inp.step='1';inp.placeholder=String(item.limit||0);inp.style.maxWidth='155px';
  if(item.mode==='fixed')inp.value=String(item.limit);
  const set=el('button','btn alt','Qat’iy saqlash');set.type='button';set.disabled=!!data.closedAt;
  set.onclick=()=>{const n=Number(inp.value);if(!inp.value||!Number.isSafeInteger(n)||n<=0){alertMessage('Qat’iy limit uchun musbat butun summa kiriting.');return;}try{enqueue({action:'budget',month:state.month,category:item.category,limit:n});alertMessage('Limit saqlash uchun navbatga qo‘shildi.',true);}catch(e){alertMessage(e.message);}};
  actions.append(inp,set);
  if(item.mode==='fixed'){
   const reset=el('button','btn alt','Avtomatik');reset.type='button';reset.disabled=!!data.closedAt;
   reset.onclick=()=>{try{enqueue({action:'budget',month:state.month,category:item.category,limit:0});}catch(e){alertMessage(e.message);}};
   actions.append(reset);
  }
  block.append(actions);dest.append(block);
 }
}
function fillCategory(id,kind,selected,d=compute()){ 
 const list=d?.prefs?.categories?.[kind]||F.baseCategories(current()||{kind:'personal'})[kind]||[];
 const select=$(id),value=selected??select.value;
 select.replaceChildren(...list.map(cat=>{const opt=el('option');opt.value=cat;opt.textContent=cat;return opt;}));
 select.value=list.includes(value)?value:(list.includes('Boshqa')?'Boshqa':list[0]||'');
}
function openEdit(tx){
 editingId=tx.id;
 $('edit-kind').value=tx.kind;
 $('edit-date').value=tx.date;
 $('edit-amount').value=String(tx.amount);
 $('edit-note').value=tx.note;
 fillCategory('edit-category',tx.kind,tx.category);
 $('edit-card').classList.remove('hidden');
 chooseView('records');
 $('edit-card').scrollIntoView?.({behavior:'smooth'});
}
function closeEdit(){
 editingId=null;
 $('edit-card').classList.add('hidden');
}
function compactReportRow(label,value){
 const row=el('div','report-mini-row');row.append(el('span','tiny',label),el('strong','',value));return row;
}
function reportBar(value,scale,color,label){
 const bar=el('div','bar'),fill=el('div','bar-fill');bar.setAttribute('role','img');bar.setAttribute('aria-label',label+' '+money(value));
 fill.style.width=(value/Math.max(1,scale)*100)+'%';fill.style.background=color;bar.append(fill);return bar;
}
function renderComparison(data){
 const host=$('report-comparison'),hint=$('report-plan-hint');if(!host)return;host.replaceChildren();
 if(!cached()){hint.textContent='';host.append(el('p','tiny','Hisobot ma’lumotlari yuklanmagan.'));return;}
 const c=F.reportComparison(data.summary);
 hint.textContent=c.hasPlan?(c.over?'Limitdan oshgan: '+money(c.over):'Reja doirasida'):'Limit belgilanmagan';
 if(c.hasPlan){
  host.append(compactReportRow('Jami reja',money(c.plannedTotal)),compactReportRow('Limitli xarajat',money(c.plannedSpent)),compactReportRow('Limitdan oshgan',money(c.over)));
 }
 if(c.unplannedSpent>0)host.append(compactReportRow('Rejasiz xarajat',money(c.unplannedSpent)));
 host.append(el('p','tiny','Ko‘k — reja · yashil — xarajat · qizil — limitdan oshgan'));
 for(const item of c.rows){
  const block=el('div','report-compact-row'),top=el('div','row between');
  top.append(el('strong','',item.category),el('span','tiny',item.mode==='fixed'?'Qat’iy':item.mode==='auto'?'Avtomatik':'Rejasiz'));block.append(top);
  const values=el('div','report-compare-grid');
  for(const [label,value] of [['Reja',item.limit===null?'—':money(item.limit)],['Haqiqiy',money(item.spent)]]){
   const v=el('div');v.append(el('span','tiny',label),el('strong','',value));values.append(v);
  }
  block.append(values);
  const scale=Math.max(item.spent,item.limit||0,1);
  if(item.limit!==null)block.append(reportBar(item.limit,scale,'#3976dc','Reja'));
  block.append(reportBar(item.spent,scale,item.remaining!==null&&item.remaining<0?'#dc3545':'#16865c','Haqiqiy'));
  if(item.remaining!==null)block.append(el('div','tiny '+(item.remaining<0?'red':'green'),(item.remaining<0?'Oshgan: ':'Qolgan: ')+money(Math.abs(item.remaining))));
  host.append(block);
 }
 host.append(el('p','tiny','Reja haqiqiy xarajat yoki pul o‘tkazmasi emas.'));
}
// Local, dependency-free chart; negative and unknown balances are never plotted as money.
function balanceChartData(entries,closing){
 const known=typeof closing==='number'&&Number.isFinite(closing);
 const palette=['#2563eb','#d97706','#9333ea','#db2777','#0891b2','#64748b','#805b43','#be3455'];
 const expenses=entries.filter(([,value])=>Number.isFinite(value)&&value>0);
 const groups=(expenses.length>8?expenses.slice(0,7).concat([['Boshqa '+(expenses.length-7)+' ta kategoriya',expenses.slice(7).reduce((sum,[,value])=>sum+value,0)]]):expenses).map(([name,value],i)=>[name,value,palette[i]]);
 if(known&&closing>0)groups.push(['Qolgan pul',closing,'#16865c']);
 return {groups,total:groups.reduce((sum,[,value])=>sum+value,0),known,closing};
}
function renderExpenseDonut(host,entries,closing=null){
 const {groups,total,known}=balanceChartData(entries,closing);
 if(!Number.isFinite(total)||total<=0){
  host.append(el('p','empty',known?'Qolgan pul: '+money(closing):'Bu oyda hali xarajat yo‘q. Qoldiq aniqlanmagan.'));
  return;
 }
 const panel=el('div');panel.style.cssText='margin:4px 0 0;display:grid;gap:8px;justify-items:center';
 const ns='http://www.w3.org/2000/svg',svg=document.createElementNS(ns,'svg');
 svg.setAttribute('viewBox','0 0 220 220');svg.setAttribute('role','img');svg.setAttribute('aria-label','Xarajatlar va qolgan pul; '+(known?'hisobiy qoldiq '+money(closing):'qoldiq aniqlanmagan'));
 svg.style.cssText='width:100%;max-width:172px;height:auto;display:block;overflow:visible';
 const circle=(color)=>{const c=document.createElementNS(ns,'circle');c.setAttribute('cx','110');c.setAttribute('cy','110');c.setAttribute('r','86');c.setAttribute('fill','none');c.setAttribute('stroke',color);c.setAttribute('stroke-width','30');return c;};
 const circumference=2*Math.PI*86;
 let offset=0;
 groups.forEach(([category,value,color])=>{
  const length=value/total*circumference,c=circle(color);
  c.setAttribute('stroke-dasharray',length+' '+Math.max(0,circumference-length));
  c.setAttribute('stroke-dashoffset',String(-offset));c.setAttribute('transform','rotate(-90 110 110)');
  const title=document.createElementNS(ns,'title');title.textContent=category+': '+money(value)+' ('+(value/total*100).toFixed(1)+'%)';c.append(title);svg.append(c);offset+=length;
 });
 const center=document.createElementNS(ns,'text');center.setAttribute('x','110');center.setAttribute('y','102');center.setAttribute('text-anchor','middle');center.setAttribute('fill','currentColor');center.setAttribute('font-size','12');center.textContent=known?(closing<0?'Yetishmaydi':'Qolgan pul'):'Jami xarajat';svg.append(center);
 const amount=document.createElementNS(ns,'text');amount.setAttribute('x','110');amount.setAttribute('y','124');amount.setAttribute('text-anchor','middle');amount.setAttribute('fill','currentColor');amount.setAttribute('font-size','14');amount.setAttribute('font-weight','700');amount.textContent=money(known?Math.abs(closing):total);if(amount.textContent.length>18){amount.setAttribute('textLength','142');amount.setAttribute('lengthAdjust','spacingAndGlyphs');}svg.append(amount);
 panel.append(svg);
 const legend=el('div');legend.style.cssText='width:100%;display:grid;gap:7px';
 groups.forEach(([category,value,color])=>{
  const row=el('div');row.style.cssText='display:flex;align-items:center;gap:8px;min-width:0';
  const dot=el('span');dot.style.cssText='width:10px;height:10px;flex:0 0 10px;border-radius:50%;background:'+color;dot.setAttribute('aria-hidden','true');
  const name=el('span','tiny',category);name.style.cssText='flex:1;min-width:0;overflow-wrap:anywhere';
  const valueLabel=el('span','tiny',money(value)+' · '+(value/total*100).toFixed(1)+'%');valueLabel.style.cssText='text-align:right;flex-shrink:0';
  row.append(dot,name,valueLabel);legend.append(row);
 });
 panel.append(legend);
 if(known&&closing<0)panel.append(el('p','tiny red','Yetishmaydi: '+money(Math.abs(closing))+'. Diagramma faqat xarajatlarni ko‘rsatadi.'));
 else if(!known)panel.append(el('p','tiny','Qoldiq serverdan olinmagan; diagramma faqat xarajatlarni ko‘rsatadi.'));
 else panel.append(el('p','tiny','Qolgan pul = oldingi qoldiq + kirim − chiqim. Foizlar diagrammadagi jami summaga nisbatan.'));
 host.append(panel);
}
// Compare only two authenticated ledgers for the same workspace, without changing the active month.
let compareWorkspace=null,compareTicket=0;
function previousReportMonth(month){
 const [y,m]=month.split('-').map(Number);
 return (m===1?y-1:y)+'-'+String(m===1?12:m-1).padStart(2,'0');
}
function initMonthCompare(){
 const a=$('compare-a'),b=$('compare-b');if(!a||!b)return;
 const now=F.today().slice(0,7);a.max=now;b.max=now;
 if(compareWorkspace===state.active&&a.value&&b.value)return;
 compareWorkspace=state.active;compareTicket++;
 const second=state.month<=now?state.month:now;
 a.value=previousReportMonth(second);b.value=second;
 $('compare-result').replaceChildren();$('compare-run').disabled=false;
}
function compareExpenses(a,b){
 const aggregate=ledger=>{
  const sums=new Map();
  for(const t of ledger.transactions||[])if(t.kind==='expense')sums.set(t.category,(sums.get(t.category)||0)+Number(t.amount));
  return sums;
 };
 const x=aggregate(a),y=aggregate(b);
 const rows=[...new Set([...x.keys(),...y.keys()])].map(category=>{
  const first=x.get(category)||0,second=y.get(category)||0;
  return {category,first,second,delta:second-first};
 }).sort((p,q)=>Math.max(q.first,q.second)-Math.max(p.first,p.second)||p.category.localeCompare(q.category));
 const first=Number(a.totals.expense),second=Number(b.totals.expense),delta=second-first;
 if(!Number.isFinite(first)||!Number.isFinite(second))throw Error('Hisobot summasi noto‘g‘ri');
 return {first,second,delta,percent:first>0?delta/first*100:null,rows};
}
function comparisonDelta(value,percent=null){
 return (value>0?'+':value<0?'−':'')+money(Math.abs(value))+(percent===null?'':' ('+(percent>0?'+':'')+percent.toFixed(1)+'%)');
}
async function runMonthCompare(){
 const host=$('compare-result'),a=$('compare-a').value,b=$('compare-b').value,wid=state.active,now=F.today().slice(0,7);
 const ticket=++compareTicket;host.replaceChildren();
 if(!wid||!F.validMonth(a)||!F.validMonth(b)||a===b||a>now||b>now){host.append(el('p','tiny','Ikki xil, kelajakda bo‘lmagan oyni tanlang.'));return;}
 $('compare-run').disabled=true;host.append(el('p','tiny','Hisobotlar yuklanmoqda…'));
 try{
  const get=month=>request('/ledger?workspace='+encodeURIComponent(wid)+'&month='+encodeURIComponent(month));
  const [x,y]=await Promise.all([get(a),get(b)]);
  if(ticket!==compareTicket||wid!==state.active)return;
  if(x.workspace?.id!==wid||y.workspace?.id!==wid||x.month!==a||y.month!==b)throw Error('Boshqa hisob yoki oy qaytdi');
  const c=compareExpenses(x,y);host.replaceChildren();
  const totals=el('div','report-compare-grid');
  for(const [label,value] of [[a,c.first],[b,c.second]]){
   const block=el('div','metric');block.append(el('span','tiny',label),el('strong','',money(value)));totals.append(block);
  }
  host.append(totals);
  const delta=compactReportRow('Xarajat farqi',comparisonDelta(c.delta,c.percent));delta.lastElementChild.className=c.delta>0?'red':c.delta<0?'green':'';host.append(delta);
  if(c.first===0&&c.second>0)host.append(el('p','tiny','Birinchi oyda xarajat yo‘q, foiz hisoblanmaydi.'));
  host.append(el('p','tiny','Ko‘k — '+a+' · binafsha — '+b));
  if(!c.rows.length)host.append(el('p','tiny','Bu ikki oyda xarajat yozilmagan.'));
  for(const r of c.rows){
   const block=el('div','report-compact-row');block.append(el('strong','',r.category));
   const grid=el('div','report-compare-grid');
   for(const value of [r.first,r.second]){const n=el('div');n.append(el('strong','',money(value)));grid.append(n);}block.append(grid);
   const scale=Math.max(r.first,r.second,1);
   block.append(reportBar(r.first,scale,'#3976dc',a),reportBar(r.second,scale,'#9333ea',b),el('div','tiny '+(r.delta>0?'red':r.delta<0?'green':''),'Farq: '+comparisonDelta(r.delta)));host.append(block);
  }
  host.append(el('p','tiny','Yangilangan vaqt: '+new Date().toLocaleTimeString('uz-UZ')+'. Yangi yozuvlardan keyin qayta solishtiring.'));
 }catch(e){if(ticket===compareTicket&&wid===state.active){host.replaceChildren(el('p','tiny','Hisobot olinmadi: '+e.message));}}
 finally{if(ticket===compareTicket&&wid===state.active)$('compare-run').disabled=false;}
}

/* QA: historical charts are read-only, use the existing authenticated API. */
let trendOwner=null,trendSignature='',balanceTicket=0,balanceLoading=false,balanceSignature='',balanceRows=null;
function trendMonths(){const count=Number($('qa-trend-period')?.value)||6;const now=F.today().slice(0,7);let m=state.month<=now?state.month:now;const months=[];for(let i=0;i<count;i++){months.unshift(m);m=previousReportMonth(m);}return months;}
function trendCaption(month){return month.slice(5)+'.'+month.slice(2,4);}
function chartShort(n){const a=Math.abs(n),sign=n<0?'−':'';return sign+(a>=1e9?(a/1e9).toFixed(1).replace(/\.0$/,'')+' mlrd':a>=1e6?(a/1e6).toFixed(1).replace(/\.0$/,'')+' mln':a>=1000?(a/1000).toFixed(1).replace(/\.0$/,'')+' ming':String(a));}
function chartSvg(tag,attrs={},label){const node=document.createElementNS('http://www.w3.org/2000/svg',tag);for(const [k,v] of Object.entries(attrs))node.setAttribute(k,String(v));if(label!==undefined)node.textContent=label;return node;}
function chartCanvas(label){return chartSvg('svg',{viewBox:'0 0 340 175',role:'img','aria-label':label,class:'qa-chart-svg'});}
function chartLegend(items){const node=el('div','qa-chart-legend');for(const [label,color] of items){const entry=el('span','qa-chart-key'),dot=el('i');dot.style.background=color;entry.append(dot,document.createTextNode(label));node.append(entry);}return node;}
function trendTable(rows,closing=false){const details=el('details','report-more');details.append(el('summary','','Aniq summalar'));const table=el('table','qa-chart-table');const header=el('tr');for(const n of (closing?['Oy','Qoldiq']:['Oy','Kirim','Chiqim']))header.append(el('th','',n));const head=el('thead');head.append(header);table.append(head);const body=el('tbody');for(const r of rows){const tr=el('tr');tr.append(el('td','',r.month));if(closing)tr.append(el('td','',r.closing===null?'—':money(r.closing)));else tr.append(el('td','green',r.income===null?'—':money(r.income)),el('td','red',r.expense===null?'—':money(r.expense)));body.append(tr);}table.append(body);details.append(table);return details;}
function drawTrend(rows){const host=$('qa-trend-bars');host.replaceChildren();
 if(!rows.some(r=>r.income!==null)){host.append(el('p','tiny','Oylar ma’lumoti mavjud emas.'));return;}
 const svg=chartCanvas('Oyma-oy kirim va chiqim'),x0=46,x1=330,y0=142,top=18,w=(x1-x0)/rows.length;
 const max=Math.max(1,...rows.flatMap(r=>[r.income||0,r.expense||0]));
 for(let i=0;i<=3;i++){const y=y0-(y0-top)*i/3;svg.append(chartSvg('line',{x1:x0,y1:y,x2:x1,y2:y,stroke:'var(--stroke)'}),chartSvg('text',{x:x0-5,y:y+3,'text-anchor':'end',fill:'var(--muted)','font-size':9},chartShort(max*i/3)));}
 rows.forEach((r,i)=>{const cx=x0+w*(i+.5),bw=Math.min(17,w*.30);svg.append(chartSvg('text',{x:cx,y:160,'text-anchor':'middle',fill:'var(--muted)','font-size':10},trendCaption(r.month)));
 for(const [j,k,color] of [[-1,'income','#16865c'],[1,'expense','#dc5b64']]){const value=r[k];if(value===null||value===0)continue;const h=(y0-top)*value/max,b=chartSvg('rect',{x:cx+(j<0?-bw-1:1),y:y0-h,width:bw,height:h,rx:2,fill:color,class:'qa-chart-bar'});b.append(chartSvg('title',{},r.month+' · '+(k==='income'?'Kirim':'Chiqim')+': '+money(value)));svg.append(b);}
 });
 host.append(chartLegend([['Kirim','#16865c'],['Chiqim','#dc5b64']]),svg,trendTable(rows));
 host.append(el('p','tiny','Serverga saqlangan yozuvlar. Joriy oy hali yakunlanmagan; qarz olishi va qaytarishi alohida hisoblanadi.'));
}
function drawBalance(rows){const host=$('qa-balance-chart');host.replaceChildren();const known=rows.filter(r=>r.closing!==null);
 if(!known.length){host.append(el('p','tiny','Qoldiq ma’lumotlari mavjud emas.'));return;}
 const svg=chartCanvas('Oy oxiridagi hisobiy qoldiq'),x0=46,x1=330,y0=142,top=18;
 const lo=Math.min(0,...known.map(r=>r.closing)),hi=Math.max(0,...known.map(r=>r.closing)),span=hi-lo||1;
 const x=i=>x0+(x1-x0)*(i+.5)/rows.length,y=n=>y0-(n-lo)/span*(y0-top);
 for(let i=0;i<=3;i++){const v=lo+span*i/3,yy=y(v);svg.append(chartSvg('line',{x1:x0,y1:yy,x2:x1,y2:yy,stroke:'var(--stroke)'}),chartSvg('text',{x:x0-5,y:yy+3,'text-anchor':'end',fill:'var(--muted)','font-size':9},chartShort(v)));}
 svg.append(chartSvg('line',{x1:x0,y1:y(0),x2:x1,y2:y(0),stroke:'var(--muted)','stroke-dasharray':'3 3',opacity:.65}));
 let segment=[];const flush=()=>{if(segment.length>1)svg.append(chartSvg('polyline',{points:segment.join(' '),fill:'none',stroke:'var(--mn-primary)','stroke-width':2.5,'stroke-linecap':'round','stroke-linejoin':'round',class:'qa-chart-line'}));segment=[];};
 rows.forEach((r,i)=>{if(r.closing===null){flush();return;}segment.push(x(i)+','+y(r.closing));});flush();
 rows.forEach((r,i)=>{svg.append(chartSvg('text',{x:x(i),y:160,'text-anchor':'middle',fill:'var(--muted)','font-size':10},trendCaption(r.month)));if(r.closing!==null){const point=chartSvg('circle',{cx:x(i),cy:y(r.closing),r:4,fill:r.closing<0?'#dc5b64':'var(--mn-primary)',stroke:'var(--card)','stroke-width':1.5});point.append(chartSvg('title',{},r.month+': '+money(r.closing)));svg.append(point);}});
 host.append(svg,trendTable(rows,true),el('p','tiny','Hisobiy qoldiq: boshlang‘ich qoldiq + kirim − chiqim + olingan qarz − qaytarilgan qarz. Bank balansi emas. — ma’lumot olinmagan.'));
}
function refreshTrend(force=false){const host=$('qa-trend-bars');if(!host||state.views!=='report')return;const months=trendMonths(),wid=state.active;
 if(trendOwner!==wid){host.replaceChildren(el('p','tiny','Oylar ma’lumoti yuklanmoqda…'));return;}
 const map=new Map(state.months.map(m=>[m.month,m]));const oldest=[...map.keys()].sort()[0];
 const rows=months.map(month=>{const m=map.get(month);return {month,income:m?Number(m.income):oldest&&month>=oldest?0:null,expense:m?Number(m.expense):oldest&&month>=oldest?0:null};});
 const signature=JSON.stringify([wid,rows]);if(force||signature!==trendSignature){trendSignature=signature;drawTrend(rows);}
 const bs=JSON.stringify([wid,months,state.months]);if(bs!==balanceSignature){balanceTicket++;balanceLoading=false;balanceRows=null;balanceSignature=bs;$('qa-balance-chart').replaceChildren(el('p','tiny','Grafikni yuklash uchun tugmani bosing.'));$('qa-balance-run').disabled=false;}
}
async function loadBalanceTrend(){const host=$('qa-balance-chart'),btn=$('qa-balance-run'),wid=state.active,months=trendMonths();if(!host||!wid||balanceLoading)return;if(!state.online){host.textContent='Internetga ulang, so‘ng qayta urinib ko‘ring.';return;}
 const ticket=++balanceTicket;balanceLoading=true;btn.disabled=true;host.replaceChildren(el('p','tiny','Qoldiq ma’lumotlari yuklanmoqda…'));
 try{const rows=[];for(let i=0;i<months.length;i+=2){const batch=months.slice(i,i+2);const result=await Promise.allSettled(batch.map(month=>request('/ledger?workspace='+encodeURIComponent(wid)+'&month='+encodeURIComponent(month)+'&ledger_version=2')));if(ticket!==balanceTicket||wid!==state.active||JSON.stringify(months)!==JSON.stringify(trendMonths()))return;for(let j=0;j<batch.length;j++){const v=result[j],m=batch[j],l=v.status==='fulfilled'?v.value:null;const n=l?.workspace?.id===wid&&l?.month===m&&typeof l?.totals?.closing_balance==='number'&&Number.isFinite(l.totals.closing_balance)?l.totals.closing_balance:null;rows.push({month:m,closing:n});}}
 balanceRows=rows;drawBalance(rows);
 }catch(e){if(ticket===balanceTicket)host.textContent='Qoldiq grafigi olinmadi: '+e.message;}
 finally{if(ticket===balanceTicket){balanceLoading=false;btn.disabled=false;}}
}
function bindTrend(){const select=$('qa-trend-period'),btn=$('qa-balance-run');if(!select||!btn)return;select.onchange=()=>refreshTrend(true);btn.onclick=loadBalanceTrend;$('qa-trend-refresh').onclick=async()=>{try{await fetchMonthHistory();refreshTrend(true);}catch(e){alertMessage('Grafik yangilanmadi: '+e.message);}};}


function renderStandardProtection(host,data){
 const panel=el('details','report-more');panel.append(el('summary','strong','Moliyaviy himoya · Standard 1.0'));
 const report=F.standardReport(data.items,data.w.kind,F.isStandardWorkspace(data.w));
 panel.append(el('p','tiny','Yagona tasnif — faqat hisobot. Asl kategoriya, hamyon, qoldiq va jamg‘arma o‘zgarmaydi.'));
 for(const k of ['income','expense']){
  const group=el('details','report-more');group.append(el('summary','',k==='income'?'Standart kirim':'Standart chiqim'));
  for(const row of report[k])group.append(compactReportRow(row.label,money(row.amount)));
  if(!report[k].length)group.append(el('p','tiny','Yozuv yo‘q.'));
  panel.append(group);
 }
 if(trendOwner===data.w.id){
  const periods=F.periodTotals(state.months,state.month.slice(0,4))||[];
  const periodPanel=el('details','report-more');periodPanel.append(el('summary','','Mavsumiy va yillik hisobot'));
  periodPanel.append(el('p','tiny','Tanlangan kalendar yilidagi yozilgan summalar. Qish: yanvar, fevral, dekabr. Yetishmagan oylar nol emas.'));
  for(const r of periods){periodPanel.append(el('div','strong',r.label+' · '+r.known+'/'+r.total+' oy ma’lum · '+r.closed+' yopilgan'));if(r.known)periodPanel.append(compactReportRow('Kirim',money(r.income)),compactReportRow('Chiqim',money(r.expense)));}
  panel.append(periodPanel);
 }
 const audit=el('details','report-more');audit.append(el('summary','','Ortiqcha to‘lovlarni tekshirish'));
 const candidates=F.auditCandidates(data.items);
 audit.append(el('p','tiny','Kalit so‘zlardan aniqlangan tekshirishga nomzodlar. Jarima yoki komissiyaning hammasi ortiqcha deb hisoblanmaydi. Tasdiqlangan summani quyidagi audit kalkulyatoriga kiriting.'));
 for(const r of candidates.slice(0,30))audit.append(compactReportRow(r.note,money(r.amount)));
 if(!candidates.length)audit.append(el('p','tiny','Aniq kalit so‘zli yozuv topilmadi. Bu ortiqcha to‘lov yo‘q degani emas.'));
 if(candidates.length>30)audit.append(el('p','tiny','Birinchi 30 nomzod ko‘rsatilgan; qolganlarini yozuvlardan tekshiring.'));
 panel.append(audit);
 if(report.uncertain)panel.append(el('p','tiny',report.uncertain+' ta keng yoki noaniq kategoriya. Asl yozuvni tekshiring.'));
 const defs=[
 ['installment','Muddatli to‘lov',['Naqd narx','Oylik to‘lov','Oylar','Boshlang‘ich to‘lov (yo‘q bo‘lsa 0)','Qo‘shimcha komissiya (yo‘q bo‘lsa 0)'],[['total','Jami to‘lov'],['extra','Narx farqi'],['percent','Jami ustama %']]],
 ['cpw','Bir foydalanish qiymati (CPW)',['Xarid narxi','Parvarish xarajati','Qoldiq sotuv qiymati','Foydalanish soni'],[['perUse','Bir foydalanish']]],
 ['unit','Qadoq narxini solishtirish',['Narx','Miqdor (ikkala qadoq uchun bir xil kg yoki litr)'],[['perUnit','Birlik narxi']]],
 ['goal','Rejali xarajat fondi',['Maqsad narxi','Yig‘ilgan pul','Qolgan oylar'],[['monthly','Oyiga yig‘ish']]],
 ['reserve','IQ qalqoni',['Mavjud likvid zaxira','Zarur oylik xarajat','Maqsad (oy)'],[['months','Zaxira yetadigan oy'],['target','Maqsad'],['missing','Yetishmaydi']]],
 ['audit','Ortiqcha to‘lov auditi',['Tasdiqlangan ortiqcha to‘lovlar','Shu davr haqiqiy daromadi'],[['percent','Daromadga nisbatan %'],['annualScenario','12 oy takrorlansa (ssenariy)']]],
 ['cash3','3× xarid qoidasi',['Xarid narxi','Erkin zaxira'],[['target','Shartli zaxira maqsadi'],['missing','Yetishmaydi']]]
 ];
 for(const [id,title,labels,outputs] of defs){
  const detail=el('details','report-more');detail.append(el('summary','',title));
  const inputs=labels.map(label=>{const wrap=el('label','tiny',label),input=el('input');input.type='number';input.min='0';input.step='any';input.setAttribute('aria-label',label);wrap.append(input);detail.append(wrap);return input;});
  const result=el('div','line');result.textContent='Qiymatlarni kiriting.';
  function refresh(){result.replaceChildren();if(inputs.some(i=>i.value.trim()==='')){result.textContent='Barcha qiymatlarni kiriting; noma’lum qiymat 0 emas.';return;}
   const out=F.protectionCalc(id,inputs.map(i=>Number(i.value)));if(!out){result.textContent='Qiymatlarni tekshiring.';return;}
   for(const [key,label] of outputs)result.append(compactReportRow(label,['percent','months'].includes(key)?out[key].toFixed(2):money(out[key])));
  }
  inputs.forEach(i=>i.oninput=refresh);detail.append(result);panel.append(detail);
 }
 panel.append(el('p','tiny','72 soat qoidasi: shoshilinch bo‘lmagan xaridni 3 kun o‘ylab ko‘ring. Xarid eslatmasida 72 soatni tanlash mumkin. Kalkulyator natijalari reja, real pul o‘tkazmasi emas. Auditga faqat tasdiqlangan ustama va jarimalarni kiriting.'));
 host.append(panel);
}

function renderReport(data){
 refreshTrend();
 const coachHost=$('coach-result'),coachKey=key();if(coachHost&&coachHost.dataset.coachKey!==coachKey){coachRequest++;coachHost.dataset.coachKey=coachKey;coachHost.replaceChildren();if($('coach-panel')?.open)openCoach();}
 renderComparison(data);
 const opening=cached()?.opening_balance;
 const closing=F.cashBalance(opening,data.summary.income,data.summary.expense,data.debtCash.received,data.debtCash.paid);
 const known=closing!==null;
 const pending=state.queue.some(op=>op.workspace_id===state.active);
 $('report-opening').textContent=known?money(opening):'—';
 $('report-closing').textContent=known?money(closing):'—';
 $('report-balance-note').textContent=(!state.online||pending?'Sinxronlashdan keyin qoldiq aniqlashtiriladi. ':'')+'Yozilgan kirim-chiqim va tasdiqlangan boshlang‘ich qoldiq bo‘yicha hisob, bank balansi emas. O‘tgan oy qoldig‘i yangi daromadga qo‘shilmaydi.';
 $('report-period').textContent=state.month+(data.closedAt?' · Yopilgan arxiv':state.month<F.today().slice(0,7)?' · O‘tgan oy arxivi':'');
 $('report-income').textContent=cached()?money(data.summary.income):'—';
 $('report-expense').textContent=cached()?money(data.summary.expense):'—';
 $('report-net').textContent=cached()?money(data.summary.net):'—';
 const host=$('report-categories');host.replaceChildren();
 const sums=new Map();
 for(const tx of data.items){
  if(tx.kind==='expense')sums.set(tx.category,(sums.get(tx.category)||0)+tx.amount);
 }
 const entries=[...sums].sort((a,b)=>b[1]-a[1]);
 if(!cached()){host.append(el('p','tiny','Hisobot ma’lumotlari yuklanmagan.'));}
 else renderExpenseDonut(host,entries,closing);
 if(cached()&&entries.length>8){
  const more=el('details','report-more');more.append(el('summary','','Barcha kategoriyalar'));
  for(const [category,value] of entries)more.append(compactReportRow(category,money(value)+' · '+(value/data.summary.expense*100).toFixed(1)+'%'));
  host.append(more);
 }
 if(cached())renderStandardProtection(host,data);
 initMonthCompare();
 $('report-sync').textContent=state.queue.length?
  state.queue.length+' ta operatsiya hali telefon navbatida. Sinxronlangandan keyin chat hisobotiga ham tushadi.':
  state.online?'Yozuvlar chat bilan bitta Turso bazasida saqlanadi.':'Hozir eski saqlangan natija; internet bilan sinxronlashni tekshiring.';
}
function renderSettings(data){
 const opts=data.prefs.categories,selector=$('settings-kind'),kind=selector.value||'expense',sel=$('settings-category'),wanted=sel.value;
 sel.replaceChildren(...opts[kind].map(x=>{const o=el('option');o.value=x;o.textContent=x;return o;}));
 if(opts[kind].includes(wanted))sel.value=wanted;
 const selected=sel.value,aliases=data.prefs.keywords[kind]?.[selected]||[];
 const list=$('category-list');list.replaceChildren();
 const customs=opts[kind].filter(x=>!F.baseCategories(data.w)[kind].includes(x));
 if(!customs.length)list.append(el('p','tiny','Qo‘shimcha kategoriya hali yaratilmagan.'));
 for(const c of customs){
  const container=line(c,'','Qo‘shimcha kategoriya');
  const button=el('button','btn warning','O‘chirish');button.type='button';
  button.style.cssText='min-height:30px;padding:5px 8px;font-size:11px';
  button.onclick=()=>{
   if(!confirm('"'+c+'" kategoriyasini o‘chirasizmi? Unda yozuv yoki limit bo‘lsa server rad etadi.'))return;
   try{enqueue({action:'category_delete',kind,name:c});}catch(e){alertMessage(e.message);}
  };
  container.append(button);list.append(container);
 }
 const host=$('keyword-list');host.replaceChildren();
 if(!aliases.length)host.append(el('p','tiny','Maxsus kalit so‘zlar qo‘shilmagan.'));
 for(const word of aliases){
  const row=el('div','row between line'),name=el('span','strong',word);
  const remove=el('button','btn alt','Olib tashlash');remove.type='button';
  remove.style.cssText='font-size:11px;padding:5px 8px;min-height:30px';
  remove.onclick=()=>{
   if(!confirm('“'+word+'” kalit so‘zini olib tashlaysizmi?'))return;
   try{enqueue({action:'keyword_delete',kind,category:selected,word});}catch(e){alertMessage(e.message);}
  };
  row.append(name,remove);host.append(row);
 }
}

function renderMonthHistory(data=compute()){
 const host=$('month-history');if(!host)return;
 host.replaceChildren();
 const known=state.months||[];
 if(!known.length)host.append(el('p','tiny','Oldingi oylar ro‘yxati serverga ulanganda ko‘rinadi.'));
 for(const item of known){
  const block=el('div','line row between'),details=el('div','grow');
  details.append(el('div','strong',item.month+' · '+(item.closed_at?'🗃 Yopilgan':item.month<F.today().slice(0,7)?'🗃 O‘tgan oy':item.month===F.today().slice(0,7)?'Joriy oy':'Kelajak oy')));
  details.append(el('div','tiny',item.count+' ta yozuv · kirim '+money(item.income)+' · chiqim '+money(item.expense)));
  const show=el('button','btn alt','Ko‘rish');show.type='button';
  show.style.cssText='min-height:32px;padding:6px 10px;font-size:12px';
  show.disabled=state.month===item.month;
  show.onclick=()=>changeMonth(item.month);
  block.append(details,show);host.append(block);
 }
 const closed=!!data?.closedAt,current=F.today().slice(0,7);
 $('month-archive-status').textContent=state.month+' — '+(closed?'arxivlangan (faqat o‘qish)':
  state.month>=current?'joriy yoki kelajak oy (yakunlab bo‘lmaydi)':'o‘tgan oy arxivi · tahrirga ochiq');
 $('archive-close').disabled=!data||closed||state.month>=current||!state.online||!!state.queue.length;
 $('archive-reopen').disabled=!data||!closed||!state.online||!!state.queue.length;
 $('archive-export').disabled=!data||!state.online||!!state.queue.length;
}
async function changeMonth(month){
 if(!F.validMonth(month))return;
 state.month=month;
 closeEdit();
 render();
 try{await fetchLedger();render();alertMessage('');}
 catch(e){alertMessage('Bu oy ma’lumotlarini yuklash xatosi: '+e.message);}
}
async function archiveAction(action){
 if(!current())return;
 if(state.queue.length){alertMessage('Avval sinxronlash navbatini bo‘shating. Arxivlashda hech bir yozuvni yo‘qotmasligimiz kerak.');return;}
 const month=state.month,closed=!!compute()?.closedAt;
 if(action==='month_close'){
  if(closed||month>=F.today().slice(0,7)){alertMessage('Faqat tugagan, hali arxivlanmagan oyni yakunlash mumkin.');return;}
  if(!confirm(month+' oyining yozuvlari o‘chirilmaydi, lekin tahrirlash bloklanadi. Avval oylik JSON faylini yuklab olganmisiz?'))return;
  if(!confirm('Oyni arxiv sifatida yakunlashni tasdiqlaysizmi? Keyin Qayta ochish mumkin.'))return;
 }else{
  if(!closed){alertMessage('Bu oy arxivlangan emas.');return;}
  if(!confirm(month+' oyini tahrirlash uchun qayta ochasizmi?'))return;
 }
 try{
  const op=newOp({action,month});
  await request('/op',{method:'POST',body:op});
  await fetchLedger();await fetchMonthHistory();
  render();alertMessage(month+(action==='month_close'?' arxivlandi. Eski yozuvlar Turso’da saqlangan.':' qayta ochildi.'),true);
 }catch(e){alertMessage('Oy holatini o‘zgartirib bo‘lmadi: '+e.message);}
}

function renderMonthReset(data){
 const wid=current();
 const preview=$('month-reset-preview');
 if(!data||!wid){preview.textContent='Hisob hali yuklanmagan';return;}
 const rows=data.items,backup=data.resetBackup,budgets=Object.keys(state.base[key()]?.budgets||{}).length;
 preview.textContent=wid.name+' · '+state.month+': '+rows.length+' ta yozuv · daromad '+money(data.summary.income)+
  ' · xarajat '+money(data.summary.expense)+'. Qat’iy limit: '+budgets+' ta.'+
  (backup?' Oldingi tozalash nusxasi mavjud ('+backup.count+' ta yozuv).':'');
 $('month-reset-apply').disabled=!state.online||!!data.closedAt||!!state.queue.length||!!backup||!rows.length&&!budgets;
 $('month-reset-restore').disabled=!state.online||!!data.closedAt||!!state.queue.length||!backup;
}
async function applyMonthReset(){
 try{
  const data=compute(),w=current();
  if(!data||!w)throw Error('Hisob yuklanmagan');
  if(!state.online||state.queue.length)throw Error('Avval internetni ulang va navbatni sinxronlang');
  if(data.closedAt)throw Error('Bu oy arxivlangan. Avval qayta oching');
  if(data.resetBackup)throw Error('Bu oy uchun avvalgi tozalash nusxasi bor. Qayta tiklamasdan takror tozalash mumkin emas');
  if($('month-reset-confirm').value.trim()!=='TOZALA')throw Error('Tasdiq uchun TOZALA deb yozing');
  const month=state.month,kind=$('reset-include-budgets').checked;
  if(!confirm(w.name+' hisobining '+month+' oyidagi BARCHA '+data.items.length+' ta kirim-chiqimni, shu jumladan OYLIK MAOSHNI'+
   (kind?' va qat’iy limitlarni':'')+' tozalaysizmi?\nFaqat bu oy tozalanadi. Ilova haqiqiy yozuvlarni sinovdan ajrata olmaydi.'))return;
  if(!confirm('Bu amal haqiqiy yozuvlaringizni ham tozalashi mumkin. Serverda tiklash nusxasi saqlanadi. Davom etasizmi?'))return;
  const result=await request('/op',{method:'POST',body:newOp({action:'month_clear',month,include_budgets:kind,confirm:'TOZALA'})});
  $('month-reset-confirm').value='';
  await fetchLedger();await fetchMonthHistory();render();
  alertMessage(month+' oyidan '+result.cleared+' ta yozuv tozalandi. Kerak bo‘lsa shu yerdan qayta tiklang.',true);
 }catch(e){
  alertMessage('Tozalash amalga oshmadi yoki tasdiqlanmadi: '+e.message);
  if(state.online){try{await fetchLedger();render();}catch(_){}}
 }
}
async function restoreMonthReset(){
 try{
  const data=compute(),w=current(),month=state.month;
  if(!data||!w||!data.resetBackup)throw Error('Tiklanadigan nusxa yo‘q');
  if(!state.online||state.queue.length)throw Error('Internet va bo‘sh sinxronlash navbati kerak');
  if(!confirm(month+' oyidan tozalangan '+data.resetBackup.count+' ta yozuvni qayta tiklaysizmi? Yangi yozuvlar bo‘lsa server tiklashga ruxsat bermaydi.'))return;
  const result=await request('/op',{method:'POST',body:newOp({action:'month_unclear',month,confirm:'TIKLA'})});
  await fetchLedger();await fetchMonthHistory();render();
  alertMessage(result.restored+' ta yozuv qayta tiklandi.',true);
 }catch(e){
  alertMessage('Tiklash amalga oshmadi: '+e.message);
  if(state.online){try{await fetchLedger();render();}catch(_){}}
 }
}


function accountNodeButton(label,cls,handler,disabled=false){
 const button=el('button','btn '+cls,label);
 button.type='button';button.disabled=disabled;button.onclick=handler;
 return button;
}
async function directAccountOp(action,wid,extra={}){
 if(!state.online||!navigator.onLine)throw Error('Hisobni boshqarish uchun internetga ulaning');
 if(state.busy||(action!=='switch'&&state.queue.length))throw Error('Avval barcha yozuvlarni sinxronlang');
 const op={op_id:'web_'+crypto.randomUUID(),workspace_id:wid||state.active,action,...extra};
 await request('/op',{method:'POST',body:op});
 // Server is the only source of truth. Never remove cached ledger records.
 await fetchWorkspaces();
 state.months=[];
 await Promise.all([fetchLedger(),fetchMonthHistory()]);
 closeEdit();render();
 return true;
}
function renderAccounts(){
 const active=$('active-accounts'),archived=$('archived-accounts');
 active.replaceChildren();archived.replaceChildren();
 const managerOpen=!$('account-manager').classList.contains('hidden');
 if(!managerOpen)return;
 const list=state.workspaces||[];
 for(const w of list){
  const row=el('div','account-row'),main=el('div','account-detail'),actions=el('div','account-actions');
  main.append(el('div','strong',w.name+(w.id===state.active?' · Faol':'')));
  main.append(el('div','tiny',F.KINDS[w.kind]+' · '+Number(w.records||0)+' ta yozuv · ID '+w.id.slice(-6)));
  actions.append(
   accountNodeButton('Nomini o‘zgartirish','alt',async()=>{
    const name=prompt('Hisobning yangi nomi (2–60 belgi):',w.name);
    if(name===null)return;
    const clean=name.trim().replace(/\s+/g,' ');
    if(clean===w.name)return;
    if(clean.length<2||clean.length>60){alertMessage('Hisob nomi 2–60 belgi bo‘lsin');return;}
    try{await directAccountOp('workspace_rename',w.id,{name:clean});alertMessage('Hisob nomi yangilandi.',true);}
    catch(e){alertMessage('Nomini o‘zgartirib bo‘lmadi: '+e.message);}
   }),
   accountNodeButton('Yopish','warning',async()=>{
    if(list.length===1){alertMessage('Oxirgi hisobni yopib bo‘lmaydi');return;}
    const typed=prompt('“'+w.name+'” hisobini yopish uchun uning nomini aynan kiriting. Yozuvlar saqlanadi.');
    if(typed===null)return;
    if(typed.trim()!==w.name){alertMessage('Hisob nomi mos kelmadi. Hech narsa o‘zgarmadi.');return;}
    if(!confirm('“'+w.name+'” hisobini yopsangiz, u ro‘yxatdan yashiriladi. Barcha yozuvlar va limitlar saqlanadi. Davom etasizmi?'))return;
    try{await directAccountOp('workspace_archive',w.id,{confirm:'YOP'});alertMessage('Hisob yopildi. “Yopilgan hisoblar”dan tiklash mumkin.',true);}
    catch(e){alertMessage('Hisob yopilmadi: '+e.message);}
   },list.length===1)
  );
  row.append(main,actions);active.append(row);
 }
 if(!state.archived.length)archived.append(el('p','tiny','Hozircha yopilgan hisob yo‘q.'));
 for(const w of state.archived){
  const row=el('div','account-row'),main=el('div','account-detail'),actions=el('div','account-actions');
  main.append(el('div','strong',w.name));
  main.append(el('div','tiny',F.KINDS[w.kind]+' · '+Number(w.records||0)+' ta yozuv saqlangan · ID '+w.id.slice(-6)));
  actions.append(accountNodeButton('Qayta ochish','alt',async()=>{
   if(!confirm('“'+w.name+'” hisobini barcha yozuvlari bilan qayta ochasizmi?'))return;
   try{await directAccountOp('workspace_restore',state.active,{target_workspace_id:w.id,confirm:'TIKLA'});alertMessage('Hisob tiklandi.',true);}
   catch(e){alertMessage('Tiklab bo‘lmadi: '+e.message);}
  }));
  row.append(main,actions);archived.append(row);
 }
}

function balanceSources(snapshot,data){
 if(!snapshot||!Number.isSafeInteger(snapshot.opening_balance))return null;
 const opening=snapshot.opening_balance,income=data.summary.income,expense=data.summary.expense,received=data.debtCash.received,paid=data.debtCash.paid;
 if(![income,expense,received,paid].every(v=>Number.isSafeInteger(v)&&v>=0))return null;
 const available=opening+income+received,closing=F.cashBalance(opening,income,expense,received,paid);
 if(!Number.isSafeInteger(available)||!Number.isSafeInteger(closing))return null;
 return {opening,income,expense,received,paid,available,closing,share:opening>=0&&available>0?received/available*100:null};
}
function openingBalanceEditor(data,snap,expanded=false){
 const details=el('details','balance-opening-editor');
 details.append(el('summary','strong',expanded?'Qoldiqni tasdiqlash yoki o‘zgartirish':'Qoldiqni tahrirlash'));
 details.open=expanded;
 const inp=el('input');inp.type='number';inp.step='1';inp.value=String(snap.opening_balance);inp.setAttribute('aria-label','Oy boshidagi haqiqiy qoldiq');
 const btn=el('button','btn alt','✓ Qoldiqni tasdiqlash');btn.type='button';btn.disabled=!!data.closedAt||!state.online;
 const wid=data.w.id,month=state.month;
 btn.onclick=async()=>{
  if(state.active!==wid||state.month!==month||month!==F.today().slice(0,7)){alertMessage('Avval joriy hisob va oyni oching');return;}
  const n=Number(inp.value);if(!/^-?\d{1,14}$/.test(inp.value)||!Number.isSafeInteger(n)){alertMessage('Qoldiqni butun so‘mda kiriting');return;}
  btn.disabled=true;
  try{await directAccountOp('opening_confirm',wid,{month,amount:n});alertMessage('Qoldiq tasdiqlandi. Daromadga qo‘shilmadi.',true);}
  catch(e){alertMessage(e.message);btn.disabled=false;}
 };
 details.append(el('p','tiny','Oy boshidagi haqiqiy qoldiqni kiriting, bugungi qoldiqni emas. Yangi daromad sifatida taqsimlanmaydi.'),inp,btn);
 return details;
}
function renderBalanceDetails(data,snap){
 const host=$('balance-details'),toggle=$('balance-more'),scope=key();
 if(host.dataset.balanceKey!==scope){host.dataset.balanceKey=scope;host.hidden=true;}
 const setOpen=open=>{host.hidden=!open;toggle.setAttribute('aria-expanded',String(open));};
 setOpen(!host.hidden);toggle.onclick=()=>setOpen(host.hidden);
 host.replaceChildren();
 const b=balanceSources(snap,data);
 if(!b){host.append(el('p','tiny','Qoldiq tafsilotlari yuklanmagan.'));return;}
 const row=(label,value,cls='')=>{const r=el('div','balance-source-row');r.append(el('span','tiny',label),el('strong',cls,value));return r;};
 const sign=(n,minus=false)=>n?(minus?'−':n>0?'+':'')+money(minus?Math.abs(n):n):money(0);
 const status=snap.opening_confirmation?.confirmed;
 host.append(el('h3','','Qoldiq qanday shakllandi?'),
 row('Oy boshidagi qoldiq',sign(b.opening)),
 el('p','tiny',typeof status==='number'?'Boshlang‘ich qoldiq tasdiqlangan.':snap.opening_confirmation?.has_history?'Boshlang‘ich qoldiq hali tasdiqlanmagan.':'Hisobiy boshlang‘ich qoldiq.'),
 row('Bu oy haqiqiy kirim',sign(b.income),'balance-positive'),row('Olingan qarz',sign(b.received),'balance-borrowed'),
 row('Jami hisobiy mablag‘',money(b.available)),row('Bu oy chiqim',sign(b.expense,true),'balance-negative'),
 row('Qaytarilgan qarz',sign(b.paid,true),'balance-negative'),row('Hisobiy qoldiq',money(b.closing)));
 if(b.share!==null)host.append(el('p','tiny','Yangi qarzning jami hisobiy pul manbalaridagi ulushi: '+b.share.toFixed(1)+'%. Bu jami qarzdorlik ulushi emas.'));
 if(!state.online||state.queue.some(op=>op.workspace_id===data.w.id))host.append(el('p','tiny','Sinxronlash tugagach hisob aniqlashtiriladi.'));
 host.append(el('p','tiny','Qarz va o‘tgan oy qoldig‘i kirimga yoki daromad taqsimotiga qo‘shilmaydi.'));
 if(state.month===F.today().slice(0,7)&&!data.closedAt&&typeof status==='number')host.append(openingBalanceEditor(data,snap));
}

function render(){
 const w=current(),data=compute();
 $('app').classList.toggle('hidden',!w);
 if(!w){refreshShip();noteStatus();return;}
 const selector=$('workspace');selector.replaceChildren(...state.workspaces.map(x=>{
  const o=el('option');o.value=x.id;o.textContent=x.name+' · '+F.KINDS[x.kind];return o;
 }));selector.value=state.active;
 $('account-kind').textContent=F.KINDS[w.kind];
 document.querySelector('.account-card')?.classList.toggle('mn-multi-account',state.workspaces.length>1);
 renderAccounts();
 $('month').value=state.month;
 if(!data)return;
 // Never show a misleading zero balance before this account/month has loaded from Turso.
 const knownLedger=Boolean(cached());
 const openingCash=cached()?.opening_balance;
 $('net').textContent=knownLedger&&F.cashBalance(openingCash,data.summary.income,data.summary.expense,data.debtCash.received,data.debtCash.paid)!==null?money(F.cashBalance(openingCash,data.summary.income,data.summary.expense,data.debtCash.received,data.debtCash.paid)):'—';
 $('income').textContent=knownLedger?money(data.summary.income):'—';
 $('expense').textContent=knownLedger?money(data.summary.expense):'—';
 renderBalanceDetails(data,cached());
 const thisMonth=F.today().slice(0,7);
 const quickIsCurrent=state.month===thisMonth;
 $('quick-save').disabled=!quickIsCurrent||!!data.closedAt;
 $('quick-text').disabled=!quickIsCurrent||!!data.closedAt;
 $('simple-save').disabled=!quickIsCurrent||!!data.closedAt;
 $('simple-amount').disabled=!quickIsCurrent||!!data.closedAt;
 $('simple-note').disabled=!quickIsCurrent||!!data.closedAt;
 $('first-entry-hint').classList.toggle('hidden',!knownLedger||data.items.length!==0);
 $('simple-month-hint').textContent=data.closedAt?'🗃 Bu oy arxivlangan. Yangi yozuv uchun avval qayta oching.':(quickIsCurrent?'':'Yangi yozuv uchun joriy oyni tanlang.');
 $('simple-month-hint').classList.toggle('hidden',quickIsCurrent&&!data.closedAt);
 $('quick-month-hint').textContent=quickIsCurrent?'':'Boshqa oy tanlangan. Tezkor yozish uchun joriy oyni tanlang.';
 $('quick-month-hint').classList.toggle('hidden',quickIsCurrent&&!data.closedAt);
 $('manual-form').querySelector('button[type=submit]').disabled=!!data.closedAt;
 if(data.closedAt){$('quick-month-hint').textContent='🗃 Bu oy arxivlangan. Qayta ochish uchun ⚙️ → Oylik arxiv.';$('quick-month-hint').classList.remove('hidden');}
 displayRows('recent',data.items,3);
 if(state.views==='records'){
  const previous=$('records').querySelector('details[data-records-debt-key]');
  const isOpen=Boolean(previous?.dataset.recordsDebtKey===key()&&previous.open);
  displayRows('records',data.items,150,data.closedAt);appendDebtHistory(data,isOpen);
 }
 renderPlan(data);renderBudgets(data);
 const homeDebt=$('home-debt');homeDebt.textContent=(F.debtMonth(data.debts,state.month).active.some(x=>x.remaining>0)||data.upcomingDebts?.length)?'💳 Qarzdorlik':'＋ Qarz oldim';
 const homePlan=$('home-allocation');homePlan.replaceChildren();
 if(!knownLedger)homePlan.textContent='Hisob yuklanmoqda…';
 if(knownLedger&&quickIsCurrent&&!data.closedAt&&data.w.kind==='personal'&&data.allocationEnabled&&typeof data.strategy?.budget80!=='boolean'){const intro=el('div','line');intro.append(el('h3','','Daromadingizni qanday olasiz?'),el('p','tiny','Oylik rejangizni bir marta sozlang. 80/20 qoidasini imkoniyatingizga moslaymiz.'));const open=el('button','btn alt','Oylik rejamni sozlash');open.type='button';open.onclick=()=>{chooseBudget('future');chooseFutureTab('foundation');};intro.append(open);homePlan.append(intro);}


 const snap=cached(),opening=snap?.opening_confirmation;
 if(quickIsCurrent&&opening?.has_history&&opening.confirmed===null&&Number.isFinite(snap.opening_balance)){
  const panel=el('div','line');
  panel.append(el('h3','','📅 Oy boshidagi qoldiq'),line('O‘tgan oydan hisobiy qoldiq',money(snap.opening_balance)),openingBalanceEditor(data,snap,true));
  homePlan.prepend(panel);
 }
 renderReport(data);renderSettings(data);renderMonthHistory(data);renderMonthReset(data);refreshHealth();refreshShip();
 fillCategory('qa-calendar-category','expense',undefined,data);fillCategory('manual-category',$('manual-kind').value,undefined,data);
 if(editingId)fillCategory('edit-category',$('edit-kind').value,undefined,data);
 noteStatus();if(state.online)loadCalendar();
}
// Faqat shaxsiy hisobdagi aniq maosh iborasi «+»siz bo‘lsa ham daromad bo‘lsin.
function isSalaryNote(note){
 return F.isSalaryNote(note);
}
function normaliseQuickKind(parsed,workspaceKind,rawLine){
 if(workspaceKind!=='personal'||parsed.kind!=='expense'||!F.isSalaryNote(parsed.note))return parsed;
 if(/[-+]/.test(String(rawLine)))return parsed; // aniq manfiy xarajat o‘zgarib ketmasin
 return {...parsed,kind:'income'};
}
function parseInput(raw){
 if(/^\/?kreditlar?\b/i.test(raw.trim())||String(raw).split(/\r?\n/).some(l=>(l.match(/\|/g)||[]).length>=2))throw Error('Kreditni kreditlar ro‘yxati sifatida kiriting.');
 if(F.parseDebtQuick(raw))throw Error('Qarz amalini alohida yozing.');
 const w=current();
 const list=F.parseList(raw,w.kind);
 let items;
 if(list){
  if(list.errors.length){throw Error('Quyidagi qatorlarni tuzating: '+list.errors.slice(0,4).map(e=>e.line+'-qator ('+e.reason+')').join(', '));}
  items=list.items;
 }else{
  let one;try{one=F.parseFast(raw,w.kind);}catch(e){one=null;}
  if(!one)throw Error('Misol: 25 ming taksi yoki Tushlik 35000');
  items=[one];
 }
 const prefs=compute()?.prefs||{categories:F.baseCategories(w),keywords:{income:{},expense:{}}};
 const lines=String(raw).split(/\r?\n/).map(x=>x.trim()).filter(Boolean);
 if(lines.length>1&&/^(?:bugungi\s+)?(?:xarajat(?:lar(?:im)?)?|kirim(?:lar)?|ro['‘ʻ]yxat|royxat)(?:\s+(?:ro['‘ʻ]yxati|royxati))?\s*:?$/i.test(lines[0]))lines.shift();
 return items.map((x,i)=>{
  const row=x;
  const category=row.kind==='income'&&w.kind==='personal'&&isSalaryNote(row.note)&&prefs.categories.income.includes('Maosh')
   ?'Maosh':F.categoryFor({kind:w.kind,categories:prefs.categories,keywords:prefs.keywords},row.kind,row.note);
  return {kind:row.kind,amount:row.amount,date:F.today(),note:row.note,category};
 });
}
function debtQuickIntent(raw){
 const parsed=F.parseDebtQuick(raw);
 if(parsed)return parsed;
 // A standalone debt keyword opens the helper while the sentence is still being typed.
 // Interest and commission are ordinary expenses, not principal repayments.
 const note=F.normalizeKeyword(raw);
 if(/\bqarz(?:ni|im|imni|ini|ga|dan|lar|lari)?\b/.test(note)&&!(/\b(?:foiz(?:i|ini|iga|idan|lar|lari|larini)?|ustama(?:si|sini|siga|sidan|lar|lari)?|komissiya(?:si|sini|siga|sidan|lar|lari)?)\b/.test(note)))return {invalid:true};
 return null;
}
function showPreview(){
 const raw=$('quick-text').value;
 const target=$('quick-preview'),panel=$('quick-debt-panel'),message=$('quick-debt-message');
 const debt=debtQuickIntent(raw);
 panel.hidden=!debt;panel.open=!!debt;message.textContent='';
 if(!raw.trim()){target.textContent='';return;}
 try{
  if(/^\/?kreditlar?\b/i.test(raw.trim())||String(raw).split(/\r?\n/).some(l=>(l.match(/\|/g)||[]).length>=2)){
   panel.hidden=false;panel.open=true;target.textContent='';
   try{const b=F.bankImportDraft(raw,F.today().slice(0,7));message.textContent=b.rows.length+' ta eski bank krediti · '+money(b.total)+' qoldiq · '+b.month+' dan '+money(b.monthly)+'/oy. Balansga qo‘shilmaydi.';}catch(e){message.textContent=e.message;}
   return;
  }
  if(debt){
   target.textContent='';
   message.textContent=debt.invalid?'Misol: Akamdan 200 ming qarz oldim yoki Akamga 100 ming qarzni qaytardim.': 'Qarzlar → '+debt.name+' · '+(debt.action==='debt_create'?'+':'−')+money(debt.amount)+' · '+(debt.action==='debt_create'?'Qarz olish':'Qarz qaytarish');
   return;
  }
  const parts=parseInput(raw);
  target.textContent=parts.map(x=>x.category+' '+money(x.amount)).join(' · ');
 }catch(e){target.textContent='Tekshiring: '+e.message;}
}
// Soddalashtirilgan forma eski chat/parser imkoniyatlarini o‘zgartirmaydi.
function setSimpleKind(kind){
 if(kind!=='income'&&kind!=='expense')return;
 const previous=simpleKind;
 simpleKind=kind;
 for(const name of ['income','expense'])$('simple-'+name).setAttribute('aria-pressed',name===kind?'true':'false');
 $('simple-amount').placeholder=kind==='income'?'Masalan: 4000000':'Masalan: 25000';
 $('simple-note').placeholder=kind==='income'?'Masalan: Oylik':'Masalan: Taksi';
 const note=$('simple-note');
 if(previous!==kind&&(note.value.trim()==='Oylik'||!note.value.trim()))note.value=kind==='income'?'Oylik':'';
 previewSimple();
}
function previewSimple(){
 const w=current(),note=$('simple-note').value.trim(),value=Number($('simple-amount').value);
 const target=$('simple-preview');
 if(!w||!note||!Number.isSafeInteger(value)||value<1||value>1000000000000){target.textContent='';return;}
 try{
  const prefs=compute()?.prefs||{categories:F.baseCategories(w),keywords:{income:{},expense:{}}};
  const category=simpleKind==='income'&&w.kind==='personal'&&isSalaryNote(note)&&prefs.categories.income.includes('Maosh')
   ?'Maosh':F.categoryFor({kind:w.kind,categories:prefs.categories,keywords:prefs.keywords},simpleKind,note);
  target.textContent='Kategoriya: '+category+' · '+money(value);
 }catch(e){target.textContent='';}
}
function saveSimpleEntry(e){
 e.preventDefault();
 try{
  const w=current(),data=compute();
  if(!w||!data)throw Error('Avval hisobni oching');
  if(state.month!==F.today().slice(0,7))throw Error('Joriy oyni tanlang');
  if(data.closedAt)throw Error('Bu oy arxivlangan. Avval qayta oching');
  const kind=simpleKind,amount=F.amount(Number($('simple-amount').value)),note=$('simple-note').value.trim();
  if(!note||note.length>160)throw Error('Izoh kiriting');
  const category=kind==='income'&&w.kind==='personal'&&isSalaryNote(note)&&data.prefs.categories.income.includes('Maosh')
   ?'Maosh':F.categoryFor({kind:w.kind,categories:data.prefs.categories,keywords:data.prefs.keywords},kind,note);
  enqueue({action:'add',entry:{kind,amount,date:F.today(),category,note}});
  $('simple-amount').value='';
  $('simple-note').value=kind==='income'?'':'';
  if(kind==='income')setSimpleKind('expense');
  previewSimple();
  alertMessage((kind==='income'?'Kirim':'Xarajat')+' saqlandi: '+money(amount)+'. Serverga sinxronlanadi.',true);
 }catch(err){alertMessage(err.message||'Yozuv saqlanmadi');}
}
async function exportData(){
 if(!current())return;
 try{
  if(state.queue.length)throw Error('Sinxronlanmagan yozuvlar mavjud. Avval ularni serverga yuboring; to‘liq JSON ularni hozircha qamrab olmaydi.');
  const snapshot=await request('/month-export?workspace='+encodeURIComponent(state.active)+'&month='+encodeURIComponent(state.month));
  const blob=new Blob([JSON.stringify(snapshot,null,2)],{type:'application/json'});
  const a=document.createElement('a'),url=URL.createObjectURL(blob);
  a.href=url;a.download='me_notes_moliya_'+state.month+'.json';document.body.append(a);a.click();a.remove();
  setTimeout(()=>URL.revokeObjectURL(url),10000);
  alertMessage('Oylik JSON yuklab olish boshlandi. Telegram yuklamalarni saqlaganini tekshiring.',true);
 }catch(e){alertMessage('Zaxira olinmadi: '+e.message);}
}
function previewLegacy(raw){
 legacyBackup=F.validate(raw);
 const accounts=legacyBackup.workspaces;
 if(!accounts.length)throw Error('Eski JSON zaxirada hisoblar yo‘q');
 const selector=$('legacy-workspace');selector.replaceChildren();
 for(const w of accounts){
  const opt=el('option');opt.value=w.id;opt.textContent=w.name+' · '+F.KINDS[w.kind]+' · '+w.transactions.length+' yozuv';
  selector.append(opt);
 }
 $('import-panel').classList.remove('hidden');
 $('legacy-preview').textContent=accounts.length+' ta eski hisob topildi. Ko‘chirishdan oldin hisobni tanlang va yozuvlarni tekshiring.';
}
function importLegacy(){
 try{
  if(!legacyBackup)throw Error('Avval eski JSON zaxirani tanlang');
  const original=legacyBackup.workspaces.find(w=>w.id===$('legacy-workspace').value);
  const dest=current();
  if(!original||!dest)throw Error('Hisob tanlanmagan');
  if(original.kind!==dest.kind)throw Error('Ikkala hisob turi bir xil bo‘lishi kerak. Avval mos hisobga o‘ting');
  const transactions=original.transactions;
  if(!transactions.length)throw Error('Eski hisobda yozuvlar yo‘q');
  if(transactions.length>4000)throw Error('Bir importda eng ko‘pi 4000 yozuv. Bunday kattaroq bazani alohida xavfsiz ko‘chirish kerak');
  const amounts=transactions.reduce((a,x)=>{
   a[x.kind]+=x.amount;return a;
  },{income:0,expense:0});
  const confirmText=dest.name+' hisobiga '+transactions.length+' ta eski yozuvni qo‘shasiz.\n'+
   'Eski kirim: '+money(amounts.income)+', eski chiqim: '+money(amounts.expense)+'.\n'+
   'DIQQAT: chatga oldin yozgan bir xil xarajatlaringiz bo‘lsa, JAMI IKKI MARTA HISOBLANADI. Davom etasizmi?';
  if(!confirm(confirmText)||!confirm('Original ma’lumotlar o‘chirilmaydi. Zaxira faylingiz saqlanganmi? Ko‘chirishni boshlaysizmi?'))return;
  const pieces=[];
  for(let i=0;i<transactions.length;i+=20){
   const chunk=transactions.slice(i,i+20).map(t=>({source_id:t.id,kind:t.kind,category:t.category,amount:t.amount,note:t.note,date:t.date}));
   pieces.push(newOp({action:'import',source_workspace:original.id,source_kind:original.kind,entries:chunk}));
  }
  const oldBudgets=Object.entries(original.budgets||{}).flatMap(([month,items])=>Object.entries(items||{})
   .filter(([cat,limit])=>F.baseCategories(dest).expense.includes(cat)&&Number.isSafeInteger(limit)&&limit>0)
   .map(([cat,limit])=>({action:'budget',month,category:cat,limit})));
  if(oldBudgets.length&&confirm('Eski hisobdagi '+oldBudgets.length+' ta QAT’IY limit ham ko‘chirilsinmi? Bu yangi hisobdagi shu oy/kategoriya limitini almashtirishi mumkin.')){
   for(const budget of oldBudgets)pieces.push(newOp(budget));
  }
  if(state.queue.length+pieces.length>250)throw Error('Sinxronlash navbati to‘lgan, avval mavjud amallarni yuboring');
  if(!state.storageOK)throw Error('Mahalliy xotirada saqlash imkoni yo‘q');
  state.queue.push(...pieces);
  try{save();}catch(e){state.queue.splice(-pieces.length,pieces.length);throw e;}
  alertMessage(transactions.length+' ta eski yozuv xavfsiz navbatga qo‘shildi. Internet tiklansa Turso’ga yuboriladi.',true);
  noteStatus();flush();
 }catch(e){alertMessage(e.message||'Import xatosi');}
}

let coachRequest=0;
async function openCoach(){
 const host=$('coach-result'),wid=state.active,month=state.month,seq=++coachRequest;if(!host||!wid)return;
 const stale=()=>seq!==coachRequest||state.active!==wid||state.month!==month;
 host.replaceChildren(el('p','tiny','Tahlil yuklanmoqda…'));
 try{
  const result=await request('/coach?workspace='+encodeURIComponent(wid)+'&month='+encodeURIComponent(month));
  if(stale())return;
  const r=result.report;
  const m=r.current||r.fortnight||r.weekly;
  const projected=!r.current,n=r.current?30:r.fortnight?15:7;
  host.replaceChildren(el('p','tiny','Mahalliy tahlil · AI ishlatilmagan'));
  const cal=r.calendar;
  if(cal?.month!==month)throw Error('Hisobot oyi mos emas.');
  host.append(el('h3','gap-top',month+' · Oylik hisob'),line('Kirim',money(cal.income)),line('Chiqim',money(cal.expense)),line('Hisobiy qoldiq',money(cal.net)));
  if(state.queue.some(op=>op.workspace_id===wid))host.append(el('p','tiny','Bu serverdagi tasdiqlangan hisob. Sinxronlanmagan yozuvlar bosh sahifada vaqtincha farq qilishi mumkin.'));
  if(m){
   host.append(el('h3','gap-top',n+' kunlik maslahatlar'),el('p','tiny',m.from+' — '+m.to+' · Faqat shu davr yozuvlari'));
   if(r.shortAdvice?.length){
    host.append(el('h3','gap-top','Asosiy maslahatlar'));
    for(const [i,s] of r.shortAdvice.entries())host.append(el('p','tiny',(i+1)+'. '+s));
   }
  }else host.append(el('p','notice',r.future?'Kelajak oy uchun maslahat hali mavjud emas.':'Maslahat uchun 7 kun va kamida 2 faol kun kerak.'));
  const details=el('details','report-more');details.append(el('summary','','Batafsil tahlil va bosqichlar'));host.append(details);
  const levels=el('details','report-more');levels.append(el('summary','','Bosqichlar · '+r.age+' kun'));
  levels.append(el('p','tiny',r.criteria));
  for(const l of r.levels)levels.append(line(l.day+'-kun · '+l.name,l.open?'Ochiq':'Hali yopiq'));
  details.append(levels);
  if(r.weekly&&n!==7){
   details.append(el('h3','gap-top','Haftalik tahlil'),line('Daromad',money(r.weekly.income)),line('Xarajat',money(r.weekly.expense)),line('Hisobiy farq',money(r.weekly.net)));
   for(const a of r.weeklyAdvice||[])details.append(el('p','tiny',a.text));
  }
  if(!m)return;
  details.append(el('h3','gap-top',n+' kunlik tahlil'),el('p','tiny',m.from+' — '+m.to),line('Kirim',money(m.income)),line('Chiqim',money(m.expense)),line('Hisobiy farq',money(m.net)),line('Tejash ulushi',m.savingRate===null?'—':m.savingRate+'%'));
  for(const x of m.categories){const b=el('div','report-compact-row');b.append(line(x.name,money(x.amount)+' · '+x.share+'%'),reportBar(x.amount,m.expense||1,'#16865c','Xarajat'));details.append(b);}
  details.append(el('h3','gap-top','Barcha tavsiyalar'));
  for(const a of r.advice){const b=el('div','line');b.append(el('p','tiny',a.text));if(a.kind==='saving')b.append(line('Oyiga tejash',money(a.monthly)),line('Yiliga tejash ssenariysi',money(a.annual)));details.append(b);}
  if(n===7)return;
  if(r.previous){
   details.append(el('h3','gap-top','Oldingi 30 kun bilan solishtirish'),line('Oldingi xarajat',money(r.previous.expense)),line('Xarajat farqi',money(m.expense-r.previous.expense)));
   const names=[...new Set([...m.categories,...r.previous.categories].map(x=>x.name))];
   for(const name of names){const n=m.categories.find(x=>x.name===name)?.amount||0,p=r.previous.categories.find(x=>x.name===name)?.amount||0;const row=el('div','line');row.append(line(name,money(n-p)),el('p','tiny',money(p)+' → '+money(n)+(p?' · '+((n-p)/p*100).toFixed(1)+'%':'')));details.append(row);}
  }
  if(r.habits){details.append(el('h3','gap-top','90 kunlik odatlar'));for(const x of r.habits)details.append(line(x.category,money(x.average)+' / oy'));}
  if(r.longTerm)details.append(el('h3','gap-top','180 kunlik rejalashtirish'),line('O‘rtacha oylik hisobiy farq',money(r.longTerm.averageNet)));
  const calc=el('details','report-more');calc.append(el('summary','','Tejash kalkulyatori'));host.append(calc);
  calc.append(el('p','tiny',projected?'15 kunlik xarajatni ikki baravar qilib 30 kunlik ssenariy hisoblanadi. Bu haqiqiy oylik xarajat emas.':'Oxirgi 30 kunlik xarajat asosida hisoblanadi.'));
  const select=el('select'),range=el('input'),out=el('div','gap-top');
  select.setAttribute('aria-label','Xarajat bo‘limi');range.type='range';range.min='5';range.max='60';range.step='5';range.value='25';range.setAttribute('aria-label','Kamaytirish foizi');
  for(const [i,x] of m.categories.entries()){const o=el('option','',x.name+' · '+money(x.amount));o.value=String(i);select.append(o);}
  const draw=()=>{const x=m.categories[Number(select.value)];if(!x)return;const p=Number(range.value),s=Math.floor(x.amount*(projected?2:1)*p/100);out.replaceChildren(line('Kamaytirish',p+'%'),line('Oyiga',money(s)),line('Yiliga',money(s*12)),el('p','tiny','Bu kafolat emas, bir xil xarajat va tejash davom etishi sharti bilan. Zarur xarajatlarni qisqartirmang.'));
   const chart=el('div');chart.setAttribute('role','img');chart.setAttribute('aria-label','12 oylik jamg‘arma ssenariysi: '+money(s*12));chart.style.cssText='display:flex;align-items:end;gap:4px;height:100px;padding-top:8px';
   for(let i=1;i<=12;i++){const col=el('div');col.style.cssText='flex:1;min-width:0;display:flex;flex-direction:column;justify-content:end;height:100%;align-items:stretch';const bar=el('div');bar.style.cssText='background:#16865c;border-radius:4px 4px 0 0;height:'+(s?i/12*80:0)+'%';bar.title=money(s*i);const lab=el('span','tiny',String(i));lab.style.textAlign='center';col.append(bar,lab);chart.append(col);}out.append(chart);};
  select.addEventListener('change',draw);range.addEventListener('input',draw);calc.append(select,range,out);draw();
 }catch(e){if(!stale())host.replaceChildren(el('p','notice','Tahlil ochilmadi. Internetni tekshirib, qayta urinib ko‘ring.'));}
}
function setup(){
 setupHealth();try{shipUI=window.MEShip?.attach({request,context:shipContext})||null;}catch(e){console.error('Ship setup unavailable');}$('daily-backup-download').onclick=downloadDailyBackup;
 $('daily-backup-restore').onclick=restoreDailyBackup;
 $('erase-my-account-button').onclick=deleteMyAccount;
 if(tg){try{tg.ready();tg.expand();}catch(e){}}
 $('month').value=state.month;
 $('coach-refresh')?.addEventListener('click',openCoach);
 $('coach-panel')?.addEventListener('toggle',()=>{if($('coach-panel').open)openCoach();});
 document.querySelectorAll('[data-view]').forEach(btn=>btn.addEventListener('click',()=>btn.dataset.view==='budget'?chooseBudget('wallets'):chooseView(btn.dataset.view)));
 document.querySelectorAll('[data-budget]').forEach(btn=>btn.addEventListener('click',()=>chooseBudget(btn.dataset.budget)));
 $('open-settings').onclick=()=>{chooseView('settings');fetchAccountStatus().catch(()=>{});};
 $('share-app').onclick=()=>{
  const url='https://t.me/share/url?url='+encodeURIComponent('https://t.me/ME_notes_bot')+'&text='+encodeURIComponent('ME Notes — bepul moliyaviy kundalik. Pulingizni boshqarishni o‘rganing.');
  if(tg?.openTelegramLink)tg.openTelegramLink(url);else location.href=url;
 };
 const openManaman=()=>{const url='https://t.me/manaman_service_bot';if(tg?.openTelegramLink)tg.openTelegramLink(url);else location.href=url;};
 $('business-contact').onclick=openManaman;
 $('manaman-header').onclick=e=>{e.preventDefault();openManaman();};
 $('home-foundation').onclick=()=>{chooseBudget('future');chooseFutureTab('foundation');};
 $('home-debt').onclick=()=>{chooseBudget('debt');const panel=$('debt-panel');if(panel){const details=panel.querySelector('details');if(details)details.open=true;panel.scrollIntoView({block:'start'});}};
 $('home-coach').onclick=()=>{chooseView('report',{scroll:false});const panel=$('coach-panel');if(panel.open)openCoach();else panel.open=true;panel.scrollIntoView({block:'start',behavior:'auto'});};
 $('month').onchange=()=>changeMonth($('month').value);
 $('compare-run').onclick=runMonthCompare;
 for(const id of ['compare-a','compare-b'])$(id).onchange=()=>{compareTicket++;$('compare-result').replaceChildren();$('compare-run').disabled=false;};
 $('workspace').onchange=async()=>{
  const to=$('workspace').value,old=state.active;
  if(to===old)return;
  try{
   await directAccountOp('switch',to);
   alertMessage('Hisob almashtirildi.',true);
  }catch(e){state.active=old;render();alertMessage('Hisobni almashtirib bo‘lmadi: '+e.message);}
 };
 $('simple-income').onclick=()=>setSimpleKind('income');
 $('simple-expense').onclick=()=>setSimpleKind('expense');
 $('simple-amount').addEventListener('input',previewSimple);
 $('simple-note').addEventListener('input',previewSimple);
 bindCalendar();bindReminders();bindTrend();$('simple-form').onsubmit=saveSimpleEntry;
 $('quick-text').addEventListener('input',showPreview);
 let bankImportSaving=false;
 $('quick-form').onsubmit=async e=>{
  e.preventDefault();if(bankImportSaving)return;
  try{
   if(state.month!==F.today().slice(0,7))throw Error('Hozir boshqa oy ko‘rinmoqda. Yozuv kiritish uchun joriy oyni tanlang.');
   const raw=$('quick-text').value;
   const bank=F.bankImportDraft(raw,F.today().slice(0,7));
   if(bank){
    const wid=state.active;
    if(!confirm(bank.rows.length+' ta eski kredit · '+money(bank.total)+' qoldiq · '+bank.month+' dan '+money(bank.monthly)+'/oy. Balans o‘zgarmaydi. Saqlaysizmi?'))return;
    bankImportSaving=true;$('quick-save').disabled=true;
    try{await directAccountOp('debt_import_bank',wid,{text:bank.text});if(state.active===wid){$('quick-text').value='';showPreview();chooseView('budget');const panel=$('debt-panel').querySelector('details');if(panel)panel.open=true;}alertMessage('Kreditlar saqlandi yoki avval mavjud edi. Qarzdorlik bo‘limini tekshiring.',true);}finally{bankImportSaving=false;$('quick-save').disabled=state.month!==F.today().slice(0,7)||!!compute()?.closedAt;}
    return;
   }
   const debt=debtQuickIntent(raw);
   if(debt){
    if(debt.invalid)throw Error('Qarz amalini alohida yozing. Misol: Akamga 100 ming qarzni qaytardim');
    if(debt.action==='debt_payment'&&state.online&&!state.queue.length&&cached())F.debtPaymentPlan(cached().debts||[],debt.name,debt.amount);
    enqueue({action:'debt_quick',month:state.month,text:raw});
    $('quick-text').value='';showPreview();alertMessage('Qarz amali navbatga saqlandi. Server tasdiqlagach qarzlar bo‘limida ko‘rinadi.',true);return;
   }
   const parts=parseInput(raw);
   enqueue(parts.length===1?{action:'add',entry:parts[0]}:{action:'add_many',entries:parts});
   $('quick-text').value='';showPreview();
   const plan=compute()?.plan;
   alertMessage(parts.length+' ta yozuv telefonda saqlandi, serverga yuboriladi.'+
    (plan&&parts.some(x=>x.kind==='income'&&x.category==='Maosh')?' ✅ Oylik taqsimoti Byudjet bo‘limida hisoblandi.':''),true);
  }catch(err){alertMessage(err.message);}
 };
 $('manual-date').value=F.today();
 $('manual-toggle').onclick=()=>{
  const opened=$('manual-form').classList.toggle('hidden')===false;
  $('manual-toggle').textContent=opened?'Yopish':'Ochish';
  $('manual-toggle').setAttribute('aria-expanded',opened?'true':'false');
 };
 $('manual-kind').onchange=()=>fillCategory('manual-category',$('manual-kind').value);
 $('manual-form').onsubmit=e=>{
  e.preventDefault();
  try{
   const kind=$('manual-kind').value,amount=F.amount(Number($('manual-amount').value)),
    date=$('manual-date').value,category=$('manual-category').value,note=$('manual-note').value.trim();
   if(!F.validDay(date)||!note)throw Error('Sana va izohni tekshiring');
   if(state.base[state.active+'|'+date.slice(0,7)]?.closed_at)throw Error('Bu oy arxivlangan. Avval uni qayta oching.');
   enqueue({action:'add',entry:{kind,amount,date,category,note}});
   $('manual-form').reset();$('manual-date').value=F.today();
   fillCategory('manual-category','expense');
   alertMessage('Yozuv navbatga qo‘shildi. Telegram bilan sinxronlanadi.',true);
  }catch(err){alertMessage(err.message);}
 };
 $('edit-kind').onchange=()=>fillCategory('edit-category',$('edit-kind').value);
 $('edit-cancel').onclick=closeEdit;
 $('edit-form').onsubmit=e=>{
  e.preventDefault();
  try{
   if(!editingId)throw Error('Tahrir uchun yozuv tanlanmagan');
   const entry={kind:$('edit-kind').value,date:$('edit-date').value,
    category:$('edit-category').value,amount:F.amount(Number($('edit-amount').value)),
    note:$('edit-note').value.trim()};
   if(!F.validDay(entry.date)||!entry.note)throw Error('Sana yoki izoh noto‘g‘ri');
   if(compute()?.closedAt)throw Error('Bu oy arxivlangan, avval oyni qayta oching');
   enqueue({action:'edit',transaction_id:editingId,entry});
   closeEdit();alertMessage('O‘zgarish saqlash navbatiga qo‘shildi.',true);
  }catch(err){alertMessage(err.message);}
 };
 $('settings-kind').onchange=()=>{const d=compute();if(d)renderSettings(d);};
 $('settings-category').onchange=()=>{const d=compute();if(d)renderSettings(d);};
 $('category-form').onsubmit=e=>{
  e.preventDefault();
  try{
   const d=compute(),kind=$('settings-kind').value,name=$('category-name').value.trim();
   if(!d)throw Error('Hisob yuklanmagan');
   const temp={categories:structuredClone(d.prefs.categories)};
   F.addCategory(temp,kind,name);
   enqueue({action:'category_add',kind,name});
   $('category-name').value='';
   alertMessage('Yangi kategoriya qo‘shish navbatida.',true);
  }catch(err){alertMessage(err.message);}
 };
 $('keyword-form').onsubmit=e=>{
  e.preventDefault();
  try{
   const d=compute(),kind=$('settings-kind').value,category=$('settings-category').value,
    word=$('keyword-word').value.trim();
   if(!d)throw Error('Hisob yuklanmagan');
   const temp={categories:structuredClone(d.prefs.categories),keywords:structuredClone(d.prefs.keywords)};
   const normalized=F.addKeyword(temp,kind,category,word);
   enqueue({action:'keyword_add',kind,category,word:normalized});
   $('keyword-word').value='';
   alertMessage('Kalit so‘z qo‘shish navbatida.',true);
  }catch(err){alertMessage(err.message);}
 };
 $('manage-accounts').onclick=()=>{
  const show=$('account-manager').classList.toggle('hidden')===false;
  $('manage-accounts').setAttribute('aria-expanded',show?'true':'false');
  renderAccounts();
 };
 $('new-account').onclick=()=>{
  const show=$('account-form').classList.toggle('hidden')===false;
  $('new-account').textContent=show?'Bekor':'+ Hisob ochish';
 };
 $('account-form').onsubmit=async e=>{
  e.preventDefault();
  const kind=$('account-type').value,name=$('account-name').value.trim().replace(/\s+/g,' ');
  const button=$('create-account-submit');
  button.disabled=true;
  try{
   await directAccountOp('new_workspace',state.active,{new_kind:kind,name});
   $('account-form').classList.add('hidden');$('account-name').value='';$('new-account').textContent='+ Hisob ochish';
   alertMessage('Yangi hisob ochildi.',true);
  }catch(err){alertMessage('Hisob ochilmadi: '+err.message);}
  finally{button.disabled=false;}
 };
 $('detect-legacy').onclick=()=>{
  try{
   const raw=localStorage.getItem('me_notes_finance_v1');
   if(!raw)throw Error('Shu brauzerda eski moliya xotirasi topilmadi. Eski sahifadan JSON zaxira olib import qiling');
   previewLegacy(JSON.parse(raw));
  }catch(e){alertMessage(e.message);}
 };
 $('legacy-file').onchange=async(e)=>{
  try{
   const file=e.target.files?.[0];if(!file)return;
   if(file.size>8000000)throw Error('Zaxira fayli 8 MB dan oshmasin');
   previewLegacy(JSON.parse(await file.text()));
  }catch(err){alertMessage('Zaxira o‘qilmadi: '+err.message);}
 };
 $('confirm-import').onclick=importLegacy;
 $('qa-export-pending').onclick=exportPending;
 $('retry-connect').onclick=pull;
 $('retry-sync').onclick=()=>{if(navigator.onLine)pull();else alertMessage('Internetni ulang: navbatdagi amal xavfsiz saqlanmoqda.');};
 $('archive-export').onclick=exportData;
 $('archive-close').onclick=()=>archiveAction('month_close');
 $('archive-reopen').onclick=()=>archiveAction('month_reopen');
 $('month-reset-apply').onclick=applyMonthReset;
 $('month-reset-restore').onclick=restoreMonthReset;
 $('sync-now').onclick=pull;

 document.addEventListener('visibilitychange',()=>{
  if(document.visibilityState!=='visible')return;
  const now=F.today().slice(0,7);
  if(now!==state.seenToday){
   if(state.month===state.seenToday)state.month=now;
   state.seenToday=now;
   render();
  }
  // Chat entries may have changed while this WebView was hidden.
  if(navigator.onLine)pull();
 });
 window.addEventListener('online',()=>{pull();});
 window.addEventListener('offline',()=>{state.online=false;refreshShip();noteStatus();});
 if('serviceWorker' in navigator)navigator.serviceWorker.register('./finance-sw.js').catch(()=>{});
 restore();
 if(!initData||!cacheUid){$('welcome').classList.remove('hidden');$('sync-status').textContent='Telegram tasdiqlangan sessiyasi kerak';return;}
 render();if(new URLSearchParams(location.search).get('view')==='budget')chooseView('budget');pull();
}
setup();
})();
