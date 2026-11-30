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
   state.workspaces=cache.workspaces;state.active=cache.active;state.base=cache.base;state.archived=cache.archived||[];
  }
  const pending=JSON.parse(localStorage.getItem(QUEUE_KEY)||'[]');
  if(!Array.isArray(pending)||pending.length>3000)throw Error('Navbat ma’lumoti noto‘g‘ri');
  state.queue=pending;
 }catch(e){state.storageOK=false;alertMessage('Saqlangan ma’lumotlarni o‘qishda xato. Yo‘qotmaslik uchun yangi yozuv kiritish to‘xtatildi.');}
}
function save(){
 if(!state.storageOK)throw Error('Mahalliy xotira ishlamayapti');
 localStorage.setItem(CACHE_KEY,JSON.stringify({workspaces:state.workspaces,active:state.active,base:state.base,archived:state.archived}));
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
 const prefs={categories:structuredClone(snapshot.category_options||F.BASE[w.kind]),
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
 const shadow={kind:w.kind,allocation_enabled:allocationEnabled,categories:prefs.categories,keywords:prefs.keywords,transactions:items,budgets:{[state.month]:budgets}};
 const summary=F.summary(shadow,state.month);
 return {items,summary,allocationEnabled,plan:F.salaryAllocation(shadow,state.month),w,prefs,closedAt:snapshot.closed_at||null,resetBackup:snapshot.reset_backup||null};
}
function noteStatus(text){
 $('sync-status').textContent=text||((state.connecting?'⏳ Serverga ulanmoqda…':state.online?'🟢 Telegram bilan ulangan':'🟠 Offline / ulanmagan')+
  (state.queue.length?' · '+state.queue.length+' ta amal navbatda':''));
 $('sync-status').className='status'+(!state.online?' warn':'')+(state.online&&!state.connecting&&!state.queue.length&&current()?' hidden':'');
 $('retry-sync').classList.toggle('hidden',!state.queue.length);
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
 state.workspaces=data.workspaces;state.archived=data.archived||[];state.active=data.active||data.workspaces[0]?.id||null;
 save();
}
async function fetchAccountStatus(){
 const data=await request('/account-status');
 state.accountStatus=data;
 renderAccountAccess();
}
function renderAccountAccess(){
 const info=state.accountStatus;
 if(!info){$('early-access-status').textContent='Bepul foydalanish holati hozircha yuklanmadi.';return;}
 const grant=info.early_access;
 $('early-access-status').textContent=grant?.free_forever?
  '✅ Doimiy bepul foydalanish huquqi saqlangan ('+(grant.reason==='legacy'?'oldingi foydalanuvchi':'erta qo‘shilgan foydalanuvchi')+').':
  'Hozirgi rejim: bepul sinov. Doimiy bepul huquq ushbu akkauntga belgilanmagan.';
 const plan=info.plan,planStatus=$('pro-plan-status');
 const adminPanel=$('trial-admin');if(adminPanel)adminPanel.classList.toggle('hidden',!info.is_admin);
 if(info.is_admin&&$('trial-target')&&!$('trial-target').value)$('trial-target').value=state.uid;
 if(planStatus)planStatus.textContent=plan?plan.name+(plan.ai_enabled?' · '+plan.left+'/'+plan.limit+' ovozli so‘rov qoldi':'')+(plan.expires?' · Pro muddati: '+new Date(plan.expires).toLocaleDateString('uz-UZ',{timeZone:'Asia/Tashkent'}):'')+(plan.ai_enabled?'':' · AI hozircha ochilmagan'):'Tarif holati yuklanmadi.';
 if(planStatus&&plan?.trial?.active)planStatus.textContent+=' · '+(plan.trial.plan==='pro'?'Pro sovg‘a':'Free sinov')+': '+new Date(plan.trial.expires).toLocaleDateString('uz-UZ',{timeZone:'Asia/Tashkent'})+' gacha · to‘lovsiz';
 const sale=info.sales;if($('sale-description'))$('sale-description').textContent=sale?.open?'Stars savdosi ochiq.':sale?'Savdo reja sanasi: '+sale.start+'. Hozir to‘lov olinmaydi.':'Savdo holati vaqtincha noma’lum.';
 if(plan){$('open-subscriptions').textContent='⭐ Obunalar · '+plan.name;$('voice-start').textContent=plan.ai_enabled?'🎙 Ovozli yozuv':info.is_admin?'🎙 Ovozli AI sinovi':'🎙 Ovozli kiritish haqida';}
 $('sale-admin-chat')?.classList.toggle('hidden',!info.is_admin);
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
 const data=await request('/ledger?workspace='+encodeURIComponent(wid)+'&month='+encodeURIComponent(month));
 // Pin an asynchronous response to the requested account and month, not the
 // account/month currently selected when it eventually arrives.
 if(data.workspace?.id!==wid||data.month!==month)throw Error('Serverdan boshqa oy yoki hisob kelgan');
 state.base[wid+'|'+month]={transactions:data.transactions,budgets:data.budgets,allocation_enabled:data.allocation_enabled,closed_at:data.closed_at||null,reset_backup:data.reset_backup||null,opening_balance:data.totals?.opening_balance??null,
  category_options:data.category_options||F.BASE[workspace.kind],
  keywords:data.keywords||{income:{},expense:{}}};
 save();
}
async function fetchMonthHistory(){
 const wid=state.active;
 if(!state.workspaces.some(w=>w.id===wid))return;
 const data=await request('/months?workspace='+encodeURIComponent(wid));
 if(wid!==state.active)return;
 state.months=data.months;
 renderMonthHistory();
}
async function pull(){
 if(state.deleted||!initData||state.connecting)return;
 state.connecting=true;
 noteStatus();
 $('connection-help').classList.add('hidden');
 try{
  await fetchWorkspaces();state.online=true;await flush({refresh:false});await fetchLedger();
  // A successful read does not mean a pending write reached Turso.
  // Preserve its op_id and keep retrying after a temporary POST failure.
  if(state.queue.length&&!state.online){
   render();noteStatus();return;
  }
  state.online=true;stopReconnect();render();alertMessage('');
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
   e.status===403?'Mini App’ni ME Notes botining tugmasi orqali oching.':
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
 if(state.deleted||state.busy||!initData||!navigator.onLine||!state.queue.length)return;
 state.busy=true;
 try{
  while(state.queue.length){
   const op=state.queue[0];
   try{
    await request('/op',{method:'POST',body:op});
    if(op.action==='delete'){
     for(const [key,snapshot] of Object.entries(state.base))if(key.startsWith(op.workspace_id+'|')&&Array.isArray(snapshot.transactions))snapshot.transactions=snapshot.transactions.filter(t=>t.id!==op.transaction_id);
    }
    state.queue.shift();save();
    state.online=true;
   }catch(e){
    state.online=false;
    const recoverable=!e.status||e.status>=500||e.status===429;
    alertMessage(e.status===401?'Telegram sessiyasi tugagan, Mini App’ni qayta oching.':(
     e.status&&e.status<500?'Saqlanmagan amalda xato: '+e.message+'. Ma’lumot o‘chirilmagan.':
     'Ulanish uzildi. Yozuvlar navbatda xavfsiz saqlangan. Avtomatik qayta yuborish rejalashtirildi.'));
    // Never remove a failed op or mint a new op_id: the server is idempotent.
    if(recoverable)scheduleReconnect();
    break;
   }
  }
 }finally{state.busy=false;noteStatus();render();}
 if(refresh&&!state.queue.length&&state.online){
  try{await fetchWorkspaces();await fetchLedger();await fetchMonthHistory();render();noteStatus();}catch(e){state.online=false;noteStatus();}
 }
}
function chooseView(name,{scroll=true}={}){
 if(name!=='home'&&typeof voiceJob!=='undefined'&&(voiceJob||voicePending))cancelVoice('Sahifa o‘zgardi. Ovozli yozuv to‘xtatildi.');
 state.views=name;
 for(const view of ['home','records','budget','report','settings'])$('view-'+view).classList.toggle('hidden',view!==name);
 document.querySelectorAll('.bottom [data-view]').forEach(x=>x.classList.toggle('active',x.dataset.view===name));
 if(name==='records'){
  const data=compute();
  if(data)displayRows('records',data.items,150,data.closedAt);
 }
 if(scroll)window.scrollTo?.({top:0,behavior:'auto'});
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
  }
  row.append(info,end);dest.append(row);
 }
 if(items.length>limit)dest.append(el('p','tiny','Faqat so‘nggi '+limit+' ta yozuv ko‘rsatildi.'));
}
function renderPlan(data){
 const container=$('allocation');container.replaceChildren();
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
 $('allocation-scope').textContent=data.w.kind==='business'
  ?'Faqat «Maosh» deb belgilangan kirim bo‘linadi. Savdo va xizmat tushumi bo‘linmaydi; bu haqiqiy pul o‘tkazmasi emas.'
  :'Shu hisobdagi maosh, avans va ish mukofotlari taqsimlanadi. Boshqa hisoblardagi pullar o‘zgarmaydi.';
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
  if(editableSalary){
   const fix=el('button','btn alt','💰 Oylik deb to‘g‘rilash');
   fix.type='button';
   fix.onclick=()=>{
    if(!confirm('«'+editableSalary.note+'» '+money(editableSalary.amount)+' yozuvini «Maosh» kirimiga o‘zgartirasizmi? Eski yozuv tahrirlanadi, yangi pul qo‘shilmaydi.'))return;
    try{
     enqueue({action:'edit',transaction_id:editableSalary.id,
      entry:{kind:'income',category:'Maosh',amount:editableSalary.amount,note:editableSalary.note,date:editableSalary.date}});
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
 for(const [field,label] of F.SALARY_BUCKETS){container.append(line(label,money(p[field])));const usage=p.walletUsage?.[field];if(usage)container.append(el('div','tiny','Sarflandi: '+money(usage.spent)+' · Qoldiq: '+money(usage.remaining)));}
 if(maybeSalary.length){const fix=el('button','btn alt',editableSalary?'⚠️ Avans/maoshni kirimga to‘g‘rilash':'⚠️ Avans yoki maosh yozuvini tekshirish');fix.type='button';fix.onclick=()=>{if(!editableSalary){chooseView('records');return;}if(!confirm('«'+editableSalary.note+'» '+money(editableSalary.amount)+' yozuvini daromadga o‘zgartirasizmi? Yangi yozuv qo‘shilmaydi.'))return;try{enqueue({action:'edit',transaction_id:editableSalary.id,entry:{kind:'income',category:'Maosh',amount:editableSalary.amount,note:editableSalary.note,date:editableSalary.date}});alertMessage('Kirim to‘g‘rilandi. Taqsimot yangilandi.',true);}catch(e){alertMessage(e.message);}};container.append(fix);}
 if(p.hardShortfall>0)container.append(el('div','notice','⚠️ Qat’iy Ro‘zg‘or limitlari uchun '+money(p.hardShortfall)+' yetishmaydi. Qat’iy limitlar avtomatik kamaytirilmaydi.'));
 if(p.leisureShortfall>0)container.append(el('div','notice','⚠️ Dam olish limitiga '+money(p.leisureShortfall)+' yetishmaydi.'));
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
 const list=d?.prefs?.categories?.[kind]||F.BASE[current()?.kind||'personal'][kind]||[];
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
function renderReport(data){
 const coachHost=$('coach-result'),coachKey=key();if(coachHost&&coachHost.dataset.coachKey!==coachKey){coachRequest++;coachHost.dataset.coachKey=coachKey;coachHost.replaceChildren();if($('coach-panel')?.open)openCoach();}
 renderComparison(data);
 const opening=cached()?.opening_balance;
 const known=typeof opening==='number'&&Number.isFinite(opening);
 const pending=state.queue.some(op=>op.workspace_id===state.active);
 $('report-opening').textContent=known?money(opening):'—';
 $('report-closing').textContent=known?money(opening+data.summary.net):'—';
 $('report-balance-note').textContent=(!state.online||pending?'Sinxronlashdan keyin qoldiq aniqlashtiriladi. ':'')+'Faqat yozilgan kirim va chiqimlar bo‘yicha hisobiy qoldiq, bank balansi emas. O‘tgan oy qoldig‘i yangi daromadga qo‘shilmaydi.';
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
 else renderExpenseDonut(host,entries,known?opening+data.summary.net:null);
 if(cached()&&entries.length>8){
  const more=el('details','report-more');more.append(el('summary','','Barcha kategoriyalar'));
  for(const [category,value] of entries)more.append(compactReportRow(category,money(value)+' · '+(value/data.summary.expense*100).toFixed(1)+'%'));
  host.append(more);
 }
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
 const customs=opts[kind].filter(x=>!F.BASE[data.w.kind][kind].includes(x));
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
 if(state.busy||state.queue.length)throw Error('Avval barcha yozuvlarni sinxronlang');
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

function render(){
 if((voiceJob&&(voiceJob.wid!==state.active||voiceJob.month!==state.month))||(voiceOpening&&(voiceOpening.wid!==state.active||voiceOpening.month!==state.month)))cancelVoice('Hisob o‘zgardi. Ovoz bekor qilindi.');
 const w=current(),data=compute();
 $('app').classList.toggle('hidden',!w);
 if(!w){noteStatus();return;}
 const selector=$('workspace');selector.replaceChildren(...state.workspaces.map(x=>{
  const o=el('option');o.value=x.id;o.textContent=x.name+' · '+F.KINDS[x.kind];return o;
 }));selector.value=state.active;
 $('account-kind').textContent=F.KINDS[w.kind];
 renderAccounts();
 $('month').value=state.month;
 if(!data)return;
 // Never show a misleading zero balance before this account/month has loaded from Turso.
 const knownLedger=Boolean(cached());
 $('net').textContent=knownLedger?money(data.summary.net):'—';
 $('income').textContent=knownLedger?money(data.summary.income):'—';
 $('expense').textContent=knownLedger?money(data.summary.expense):'—';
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
 if(state.views==='records')displayRows('records',data.items,150,data.closedAt);
 renderPlan(data);renderBudgets(data);
 renderReport(data);renderSettings(data);renderMonthHistory(data);renderMonthReset(data);
 fillCategory('manual-category',$('manual-kind').value,undefined,data);
 if(editingId)fillCategory('edit-category',$('edit-kind').value,undefined,data);
 noteStatus();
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
 const prefs=compute()?.prefs||{categories:F.BASE[w.kind],keywords:{income:{},expense:{}}};
 const lines=String(raw).split(/\r?\n/).map(x=>x.trim()).filter(Boolean);
 if(lines.length>1&&/^(?:bugungi\s+)?(?:xarajat(?:lar(?:im)?)?|kirim(?:lar)?|ro['‘ʻ]yxat|royxat)(?:\s+(?:ro['‘ʻ]yxati|royxati))?\s*:?$/i.test(lines[0]))lines.shift();
 return items.map((x,i)=>{
  const row=x;
  const category=row.kind==='income'&&w.kind==='personal'&&isSalaryNote(row.note)&&prefs.categories.income.includes('Maosh')
   ?'Maosh':F.categoryFor({kind:w.kind,categories:prefs.categories,keywords:prefs.keywords},row.kind,row.note);
  return {kind:row.kind,amount:row.amount,date:F.today(),note:row.note,category};
 });
}
function showPreview(){
 const raw=$('quick-text').value;
 const target=$('quick-preview');
 if(!raw.trim()){target.textContent='';return;}
 try{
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
  const prefs=compute()?.prefs||{categories:F.BASE[w.kind],keywords:{income:{},expense:{}}};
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
   .filter(([cat,limit])=>F.BASE[dest.kind].expense.includes(cat)&&Number.isSafeInteger(limit)&&limit>0)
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
  if(result.free_ai_available){
   const freeButton=el('button','btn gap-top','✨ Gemini Free — maslahat'),freeOut=el('div','gap-top');
   freeButton.type='button';host.append(freeButton,el('p','tiny','Yopiq sinov · kuniga bir marta · haqiqiy yozuvlar Google’ga yuborilmaydi.'),freeOut);
   freeButton.onclick=async()=>{
    if(stale()||!confirm('18 yoshga to‘lganingizni va Gemini Free umumiy maslahat sinovini tasdiqlaysizmi?'))return;
    freeButton.disabled=true;freeOut.replaceChildren(el('p','tiny','Gemini javobi yuklanmoqda…'));
    try{const ans=await request('/coach-free',{method:'POST',body:{workspace:wid,month,consent:true,adult:true}});if(stale())return;
     freeOut.replaceChildren(el('p','tiny',ans.advice.notice));for(const [i,t] of ans.advice.tips.entries())freeOut.append(el('p','tiny',(i+1)+'. '+t));
    }catch(e){if(!stale())freeOut.replaceChildren(el('p','notice',e.message||'Gemini javob bermadi.'));}
    finally{freeButton.disabled=false;}
   };
  }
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
  if(projected)return;
  const aiButton=el('button','btn gap-top','✨ AI bilan chuqur tahlil'),aiOut=el('div','gap-top');aiButton.type='button';aiButton.disabled=!result.ai_available;
  details.append(el('h3','gap-top','AI Pro murabbiy'),el('p','tiny',result.ai_available?''+(result.provider_name||'AI')+' xizmatiga umumlashtirilgan summalar yuboriladi. Ism, Telegram ID, izohlar va maxsus bo‘lim nomlari yuborilmaydi.':'AI Pro imkoniyati hozircha faol emas. Oddiy maslahatlar ishlaydi.'),aiButton,aiOut);
  aiButton.addEventListener('click',async()=>{
   if(stale())return;
   if(!confirm('18 yoshga to‘lganingizni va '+(result.provider_name||'AI')+' xizmatiga umumlashtirilgan moliyaviy raqamlarni yuborishga roziligingizni tasdiqlaysizmi?'))return;
   aiButton.disabled=true;aiOut.replaceChildren(el('p','tiny','AI tahlil qilmoqda…'));
   try{const ans=await request('/coach-ai',{method:'POST',body:{workspace:wid,month,consent:true,adult:true,provider:result.provider}});if(stale())return;
    aiOut.replaceChildren(el('p','tiny',ans.advice.explanation));for(const a of ans.advice.recommended){aiOut.append(el('p','tiny',a.text));if(a.kind==='saving')aiOut.append(line('Oyiga',money(a.monthly)),line('Yiliga',money(a.annual)));}
    aiOut.append(el('p','tiny',ans.advice.notice));
   }catch(e){if(!stale())aiOut.replaceChildren(el('p','notice',e.message||'AI javob bermadi.'));}
   finally{aiButton.disabled=false;}
  });
 }catch(e){if(!stale())host.replaceChildren(el('p','notice','Tahlil ochilmadi. Internetni tekshirib, qayta urinib ko‘ring.'));}
}
// Record locally as PCM WAV. No raw audio is saved to browser storage.
let voiceJob=null,voicePending=false,voiceEpoch=0,voiceOpening=null,voiceUpload=null;
function voiceNote(s){const node=$('voice-status');if(node)node.textContent=s;}
function wav16(samples,rate){
 const n=Math.min(480000,Math.floor(samples.length*16000/rate));
 if(n<1600)throw Error('Ovoz juda qisqa.');
 const data=new ArrayBuffer(44+n*2),v=new DataView(data);
 const str=(at,s)=>{for(let i=0;i<s.length;i++)v.setUint8(at+i,s.charCodeAt(i));};
 str(0,'RIFF');v.setUint32(4,36+n*2,true);str(8,'WAVEfmt ');v.setUint32(16,16,true);v.setUint16(20,1,true);v.setUint16(22,1,true);v.setUint32(24,16000,true);v.setUint32(28,32000,true);v.setUint16(32,2,true);v.setUint16(34,16,true);str(36,'data');v.setUint32(40,n*2,true);
 for(let i=0;i<n;i++){const x=i*rate/16000,j=Math.floor(x),f=x-j,s=Math.max(-1,Math.min(1,(samples[j]||0)*(1-f)+(samples[j+1]||0)*f));v.setInt16(44+2*i,Math.round(s*(s<0?32768:32767)),true);}
 return new Blob([data],{type:'audio/wav'});
}
function voiceCleanup(job){
 if(!job)return;clearTimeout(job.timer);clearInterval(job.clock);
 try{job.processor?.disconnect();job.source?.disconnect();job.mute?.disconnect();}catch(_){}
 job.stream?.getTracks().forEach(t=>t.stop());job.ctx?.close().catch(()=>{});
}
function voiceReset(){
 $('voice-start').textContent='🎙 Ovozli yozuv';$('voice-start').disabled=false;
 $('voice-cancel').classList.add('hidden');
}
function cancelVoice(message='Ovozli yozuv bekor qilindi.'){
 voiceEpoch++;const job=voiceJob;voiceJob=null;voicePending=false;voiceCleanup(job);if(job)job.chunks=[];voiceCleanup(voiceOpening);voiceOpening=null;voiceUpload?.abort();voiceUpload=null;voiceReset();voiceNote(message);
}
function toBase64(blob){return new Promise((resolve,reject)=>{const r=new FileReader();r.onload=()=>resolve(String(r.result).split(',')[1]);r.onerror=()=>reject(Error('Ovozni o‘qib bo‘lmadi'));r.readAsDataURL(blob);});}
async function finishVoice(){
 const job=voiceJob;if(!job)return;voiceJob=null;voicePending=true;voiceCleanup(job);let uploadTimer=null;
 $('voice-start').disabled=true;voiceNote('🔒 Mikrofon o‘chiq. AI ovozni tahlil qilmoqda…');
 try{
  if(job.wid!==state.active||job.month!==state.month||job.epoch!==voiceEpoch)throw Error('Hisob o‘zgardi. Qayta yozing.');
  const all=new Float32Array(job.count);let at=0;for(const chunk of job.chunks){all.set(chunk,at);at+=chunk.length;}
  const blob=wav16(all,job.rate);job.chunks=[];const audio=await toBase64(blob);
  if(job.epoch!==voiceEpoch||state.active!==job.wid||state.month!==job.month||document.visibilityState==='hidden'||state.views!=='home')return;
  const controller=new AbortController();voiceUpload=controller;uploadTimer=setTimeout(()=>controller.abort(),45000);
  const result=await request('/voice-preview',{method:'POST',signal:controller.signal,body:{workspace:job.wid,request_id:job.id,audio,consent:true,adult:!job.pilot,synthetic:job.pilot,provider:job.provider}});
  if(job.epoch!==voiceEpoch||state.active!==job.wid||state.month!==job.month)return;
  if(result.pilot){voiceNote('✅ Sinov: '+result.transcript.replace(/\n/g,' · ')+' — hisobga saqlanmadi.');}
  else{
   const input=$('quick-text');if(input.value.trim())throw Error('Oldingi yozuvni avval saqlang. AI natijasi kiritilmadi.');
   input.value=result.transcript;showPreview();voiceNote('✅ Ovoz tushunildi. Tekshiring, kerak bo‘lsa tahrirlang va Saqlash tugmasini bosing.');
   input.scrollIntoView({block:'nearest'});
  }
  }catch(e){if(job.epoch===voiceEpoch){
  const msg=String(e.message||'');
  const friendly=/AUDIO_UNCLEAR/.test(msg)?'Ovoz aniq tushunilmadi. Tinch joyda summa va sababni qayta ayting.':/GEMINI_FORMAT/.test(msg)?'Ovozdan aniq moliyaviy yozuv ajratilmadi. Masalan: 25 ming taksi.':/(?:GEMINI|GROQ)_HTTP_429/.test(msg)?'AI limiti vaqtincha band. Matnli yozuvdan foydalaning.':/(?:GEMINI|GROQ)_TIMEOUT/.test(msg)?'AI vaqtida javob bermadi. Keyinroq qayta urinib ko‘ring.':msg||'Ovoz tahlilida xato.';
  voiceNote(friendly);
 }} 
 finally{clearTimeout(uploadTimer);if(job.epoch===voiceEpoch){voiceUpload=null;voicePending=false;voiceReset();}}
}
async function startVoice(){
 if(voiceJob){await finishVoice();return;}
 if(voicePending||!state.active||document.visibilityState==='hidden'||state.views!=='home')return;
 if(state.month!==F.today().slice(0,7)||compute()?.closedAt){voiceNote('Ochiq joriy oyni tanlang.');return;}
 if($('quick-text').value.trim()){voiceNote('Avval mavjud matnli yozuvni saqlang yoki tozalang.');return;}
 const AC=window.AudioContext||window.webkitAudioContext;
 if(!AC||!navigator.mediaDevices?.getUserMedia){voiceNote('Bu qurilmada Mini App mikrofoni ishlamaydi. Telegram chatidan foydalaning.');$('voice-chat').classList.remove('hidden');return;}
 const epoch=++voiceEpoch,wid=state.active,month=state.month;
 let ctx=null,stream=null;const opening={wid,month};voiceOpening=opening;voicePending=true;$('voice-start').disabled=true;$('voice-cancel').classList.remove('hidden');voiceNote('AI holati tekshirilmoqda…');
 try{
  // Create audio context inside a user gesture for mobile WebViews.
  ctx=new AC();opening.ctx=ctx;ctx.resume().catch(()=>{});
  const info=await request('/voice-status');
  if(epoch!==voiceEpoch||wid!==state.active||month!==state.month||document.visibilityState==='hidden'||state.views!=='home')throw Error('Ovozli yozuv bekor qilindi.');
  const pilot=!info.enabled&&info.pilot;
  if(!info.enabled&&!pilot){$('quick-text').focus();throw Error('Ovozli AI hali yoqilmagan. Klaviaturangizda mikrofon bo‘lsa, ovozdan matn yozish orqali kiritishingiz mumkin.');}
  if(!pilot&&info.left<=0)throw Error('Oylik ovozli limit tugagan. Matnli yozuv ishlaydi.');
  const notice='ME Notes mikrofonni faqat hozirgi ovozli yozuv uchun (30 soniyagacha) ishlatadi. Yozuv tugasa yoki bekor qilinsa, mikrofon to‘xtaydi. Ovoz tahlil uchun server orqali '+(info.provider_name||'AI')+' xizmatiga yuboriladi. Telegram keyingi oynada mikrofon ruxsatini so‘rashi mumkin; ruxsat avtomatik yozuv degani emas. ';
  const consent=notice+(pilot?'Faqat uydirma misolni ayting. Sinov hisobga yozilmaydi.':'18 yoshga to‘lganingizni tasdiqlang. Maxfiy ma’lumotlarni aytmang. Qolgan limit: '+info.left+'/'+info.limit+'.')+'\n\nOvoz yozishni boshlaysizmi?';
  if(!window.confirm(consent))throw Error('Ovozli yozuv bekor qilindi.');
  if(epoch!==voiceEpoch||document.visibilityState==='hidden'||state.views!=='home')throw Error('Ovozli yozuv bekor qilindi.');
  voiceNote('Telegram ruxsatini bering. Ruxsatsiz mikrofon ochilmaydi.');
  stream=await navigator.mediaDevices.getUserMedia({audio:{channelCount:1,echoCancellation:true},video:false});opening.stream=stream;
  opening.timer=setTimeout(()=>{if(voiceOpening===opening)cancelVoice('Mikrofon avtomatik to‘xtatildi. Qayta urinib ko‘ring.');},5000);
  if(epoch!==voiceEpoch||wid!==state.active||month!==state.month||document.visibilityState==='hidden'||state.views!=='home')throw Error('Ovozli yozuv bekor qilindi.');
  await ctx.resume();
  if(epoch!==voiceEpoch||document.visibilityState==='hidden'||state.views!=='home')throw Error('Ovozli yozuv bekor qilindi.');
  const source=ctx.createMediaStreamSource(stream),processor=ctx.createScriptProcessor(4096,1,1),mute=ctx.createGain();mute.gain.value=0;
  const id=globalThis.crypto?.randomUUID?.()||Array.from(globalThis.crypto.getRandomValues(new Uint8Array(16)),x=>x.toString(16).padStart(2,'0')).join('');
  const job={ctx,stream,source,processor,mute,rate:ctx.sampleRate,wid,month,epoch,id,pilot,provider:info.provider,chunks:[],count:0,start:Date.now(),timer:null,clock:null};
  clearTimeout(opening.timer);voiceJob=job;voiceOpening=null;voicePending=false;
  processor.onaudioprocess=e=>{if(voiceJob!==job)return;const samples=e.inputBuffer.getChannelData(0),left=Math.max(0,Math.floor(job.rate*30)-job.count),n=Math.min(samples.length,left);if(n){job.chunks.push(new Float32Array(samples.subarray(0,n)));job.count+=n;}};
  source.connect(processor);processor.connect(mute);mute.connect(ctx.destination);
  $('voice-start').disabled=false;$('voice-start').textContent='⏹ Tugatish va tahlil qilish';$('voice-cancel').classList.remove('hidden');
  voiceNote('🔴 Yozilmoqda · 0/30 soniya');job.clock=setInterval(()=>voiceNote('🔴 Yozilmoqda · '+Math.min(30,Math.floor((Date.now()-job.start)/1000))+'/30 soniya'),500);job.timer=setTimeout(finishVoice,30000);
 }catch(e){clearTimeout(opening.timer);stream?.getTracks().forEach(t=>t.stop());ctx?.close().catch(()=>{});if(voiceOpening===opening)voiceOpening=null;if(epoch===voiceEpoch){voicePending=false;voiceReset();voiceNote(e.message||'Mikrofon ishlamadi.');$('voice-chat').classList.remove('hidden');}}
}
function setup(){
 $('daily-backup-download').onclick=downloadDailyBackup;
 $('daily-backup-restore').onclick=restoreDailyBackup;
 $('erase-my-account-button').onclick=deleteMyAccount;
 if(tg){try{tg.ready();tg.expand();}catch(e){}}
 $('month').value=state.month;
 $('voice-start')?.addEventListener('click',startVoice);
 $('voice-cancel')?.addEventListener('click',()=>cancelVoice());
 window.addEventListener('pagehide',()=>{if(voiceJob||voicePending)cancelVoice();});
 document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='hidden'&&(voiceJob||voicePending))cancelVoice();});
 $('coach-refresh')?.addEventListener('click',openCoach);
 $('coach-panel')?.addEventListener('toggle',()=>{if($('coach-panel').open)openCoach();});
 document.querySelectorAll('[data-view]').forEach(btn=>btn.addEventListener('click',()=>chooseView(btn.dataset.view)));
 $('open-settings').onclick=()=>{chooseView('settings');fetchAccountStatus().catch(()=>{});};
 $('open-subscriptions').onclick=()=>{chooseView('settings',{scroll:false});$('subscription-panel').scrollIntoView({block:'start',behavior:'auto'});fetchAccountStatus().catch(()=>{});};
 const goPro=(start)=>{const url='https://t.me/ME_notes_bot?start='+start;if(tg?.openTelegramLink){tg.openTelegramLink(url);tg.close?.();}else location.href=url;};
 $('pro-chat-buy').onclick=()=>goPro('pro_buy');
 $('promo-request').onclick=()=>goPro('promo_request');
 $('sale-admin-chat').onclick=()=>goPro('pro_admin');
 $('promo-grant').onclick=async()=>{
  const btn=$('promo-grant'),status=$('trial-issue-status'),uid=$('trial-target').value.trim(),days=Number($('trial-days').value);
  if(!/^[1-9][0-9]{0,15}$/.test(uid)||!Number.isSafeInteger(Number(uid))||!Number.isInteger(days)||days<1||days>365){status.textContent='ID va muddatni tekshiring.';return;}
  if(!window.confirm(uid+' ID uchun '+days+' kun bepul Pro berilsinmi?'))return;
  btn.disabled=true;try{await request('/promo-grant',{method:'POST',body:{uid,days,confirm:true}});status.textContent='✅ '+days+' kun Pro sovg‘a berildi.';await fetchAccountStatus();}catch(err){status.textContent=err.message||'Pro berilmadi.';}finally{btn.disabled=false;}
 };
 $('trial-refresh').onclick=async()=>{try{await fetchAccountStatus();$('trial-status').textContent='Tarif yangilandi.';}catch(e){$('trial-status').textContent=e.message;}};
 $('trial-redeem-form').onsubmit=async e=>{
  e.preventDefault();const btn=$('trial-redeem'),status=$('trial-status');if(btn.disabled)return;
  const code=$('trial-code').value.trim().toUpperCase();if(!/^MN-[0-9A-F]{32}$/.test(code)){status.textContent='MN- bilan boshlanuvchi to‘liq kodni kiriting.';return;}
  btn.disabled=true;status.textContent='Tekshirilmoqda…';
  try{const ans=await request('/trial-redeem',{method:'POST',body:{code}});$('trial-code').value='';status.textContent='✅ '+ans.trial.plan.toUpperCase()+' sinovi faollashdi. To‘lov olinmadi.';try{await fetchAccountStatus();}catch(_){} }
  catch(err){status.textContent=err.message||'Kod faollashmadi.';}finally{btn.disabled=false;}
 };
 $('trial-issue-form').onsubmit=async e=>{
  e.preventDefault();const btn=$('trial-issue'),status=$('trial-issue-status');if(btn.disabled)return;
  const uid=$('trial-target').value.trim(),plan=$('trial-plan').value,days=Number($('trial-days').value);
  if(!/^[1-9][0-9]{0,15}$/.test(uid)||!Number.isSafeInteger(Number(uid))||!Number.isInteger(days)||days<1||days>365){status.textContent='Telegram ID va muddatni tekshiring.';return;}
  btn.disabled=true;$('trial-issued-code').value='';status.textContent='Kod yaratilmoqda…';
  try{const ans=await request('/trial-issue',{method:'POST',body:{uid,plan,days}});$('trial-issued-code').value=ans.issued.code;status.textContent='✅ Kod tayyor. Faqat tanlangan ID uchun, 7 kun ichida ishlating.';}
  catch(err){status.textContent=err.message||'Kod yaratilmadi.';}finally{btn.disabled=false;}
 };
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
 $('simple-form').onsubmit=saveSimpleEntry;
 $('quick-text').addEventListener('input',showPreview);
 $('quick-form').onsubmit=e=>{
  e.preventDefault();
  try{
   if(state.month!==F.today().slice(0,7))throw Error('Hozir boshqa oy ko‘rinmoqda. Yozuv kiritish uchun joriy oyni tanlang.');
   const parts=parseInput($('quick-text').value);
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
 window.addEventListener('offline',()=>{state.online=false;noteStatus();});
 if('serviceWorker' in navigator)navigator.serviceWorker.register('./finance-sw.js').catch(()=>{});
 restore();
 if(!initData||!cacheUid){$('welcome').classList.remove('hidden');$('sync-status').textContent='Telegram tasdiqlangan sessiyasi kerak';return;}
 render();pull();
}
setup();
})();
