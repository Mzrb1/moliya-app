'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs');
const read=p=>fs.readFileSync(p,'utf8');
const finance=read('me-notes-sahifalab/finance-unified.html');
const controller=read('me-notes-sahifalab/finance-unified.js');
const diary=read('me-notes-sahifalab/sahifalab-archive.html');
const chat=read('me-notes-bot/server.cjs');
test('Production home has no beta badge and retains four finance tabs',()=>{
 assert.doesNotMatch(finance,/Yagona moliya · Sinov/);
 assert.match(finance,/Bepul moliyaviy kundalik/);
 for(const view of ['home','records','budget','report','settings'])assert.ok(finance.includes('id="view-'+view+'"'));
 assert.doesNotMatch(finance,/id="export-data"/);
 assert.match(finance,/id="archive-export"/);
});
test('Existing finance actions and migration remain accessible',()=>{
 for(const id of ['quick-form','manual-form','edit-form','category-form','keyword-form','legacy-file','confirm-import','archive-close','archive-reopen','sync-now']){
  assert.ok(finance.includes('id="'+id+'"'),id);
 }
 assert.match(finance,/<details class="card" id="legacy-migration">/);
 assert.match(finance,/<\/details>/);
});
test('All finance controller DOM references exist (no missing button crash)',()=>{
 const ids=new Set([...finance.matchAll(/id="([^"]+)"/g)].map(x=>x[1]));
 for(const [_,id] of controller.matchAll(/\$\('([^']+)'\)/g))assert.ok(ids.has(id),'Missing #'+id);
 assert.equal(ids.size,[...finance.matchAll(/id="([^"]+)"/g)].length,'duplicate IDs');
});
test('Safety guidance remains while repeated home instructions are removed',()=>{
 assert.match(finance,/Bu bankdagi haqiqiy qoldiq emas/);
 assert.match(finance,/Yozuvlaringiz saqlangan. Ilova xotirasini tozalamang/);
 assert.match(finance,/JSON nusxa oling/);
 assert.doesNotMatch(finance,/Tezkor yozuv faqat joriy oyga kiritiladi/);
 assert.match(controller,/quick-month-hint'\)\.classList\.toggle/);
});
test('Sahifalab lesson content preserved and daily landing concise',()=>{
 assert.match(diary,/>Kundaligim<\/h1>/);
 assert.match(diary,/id="l2-salary"/);
 assert.match(diary,/60 kunlik bitta aniq maqsad/);
 assert.match(diary,/7 kunlik kuzatuv/);
 assert.match(diary,/data-tab="lessons"/);
 assert.match(diary,/data-tab="backup"/);
 assert.match(diary,/const STORE='moliyaviy_kundalik_sahifalab_v1'/);
 assert.doesNotMatch(diary,/Har kuni 1 daqiqa/);
 assert.match(diary,/Telefon xotirasi tozalansa yo‘qolishi mumkin/);
});
test('Telegram /start is concise while detailed reference stays in /yordam',()=>{
 assert.doesNotMatch(chat,/Mini App \(sinov\)/);
 assert.match(chat,/if\(command==='\/start'\)\{/);
 assert.match(chat,/📒 ME Notes[^'\n]*\\n📂 Faol hisob:/);
 assert.match(chat,/if\(command==='\/yordam'/);
 assert.match(chat,/25 ming taksi\\ntushlik 35000/);
 assert.doesNotMatch(chat,/Eski offline moliya sahifasi alohida/);
});
test('Offline JS shell cache version advanced; API never cached',()=>{
 const sw=read('me-notes-sahifalab/finance-sw.js');
 assert.ok(Number(sw.match(/finance-shell-v(\d+)/)?.[1])>=4,'shell cache version must not regress');
 assert.match(sw,/req.method!=='GET'/);
 assert.match(sw,/url.origin!==self.location.origin/);
});

test('Record rendering reuses the ledger snapshot and does not compute for every row',()=>{
 const vm=require('node:vm');
 const src=controller.slice(controller.indexOf('function displayRows('),controller.indexOf('function renderPlan('));
 const node=()=>({style:{},children:[],append(...items){this.children.push(...items);},replaceChildren(){this.children=[];}});
 const dest=node(),rows=Array.from({length:150},(_,i)=>({id:'row'+i,kind:'expense',category:'Test',note:'Test',date:'2026-11-27',amount:1000}));
 const F=require('../me-notes-sahifalab/finance-core.js');
 const draw=vm.runInNewContext(src+'\n displayRows',{el:node,$:()=>dest,money:String,F,state:{month:F.today().slice(0,7),online:true},compute:()=>{throw Error('Unexpected per-row ledger calculation');}});
 draw('records',rows,150,false);
 assert.equal(dest.children.length,150);
 assert.equal(dest.children[0].children[1].children.length,3);
 draw('records',rows,150,true);
 assert.equal(dest.children.length,150);
 assert.equal(dest.children[0].children[1].children.length,1);
});
test('Hidden records list is rendered only when the records view is active',()=>{
 const vm=require('node:vm');
 const src=controller.slice(controller.indexOf('function chooseView('),controller.indexOf('function line('));
 const state={views:'home'},calls=[];let shipCloses=0;
 const element={classList:{toggle(){}}};
 const data={items:[{id:'a'}],closedAt:null};
 const choose=vm.runInNewContext(src+'\n chooseView',{state,shipUI:{close(){shipCloses++}},$:()=>element,document:{querySelectorAll:()=>[]},window:{scrollTo(){}},compute:()=>data,refreshHealth:()=>{},refreshTrend:()=>{},appendDebtHistory:d=>assert.equal(d,data),displayRows:(...args)=>calls.push(args)});
 choose('home');
 assert.equal(calls.length,0);
 choose('records');
 assert.equal(shipCloses,1);
 assert.equal(calls.length,1);
 assert.equal(calls[0][0],'records');
 assert.equal(calls[0][1],data.items);
 const render=controller.slice(controller.indexOf('function render(){'),controller.indexOf('function render(){')+25000);
 assert.match(render,/if\(state\.views==='records'\)\{\s*const previous=\$\('records'\)\.querySelector\('details\[data-records-debt-key\]'\);\s*const isOpen=Boolean\(previous\?\.dataset\.recordsDebtKey===key\(\)&&previous\.open\);\s*displayRows\('records',data\.items,150,data\.closedAt\);appendDebtHistory\(data,isOpen\);\s*\}/);
});

test('Balance chart includes positive closing balance and never fabricates negative or missing slices',()=>{
 const vm=require('node:vm');
 const src=controller.slice(controller.indexOf('function balanceChartData('),controller.indexOf('function renderExpenseDonut('));
 const chart=vm.runInNewContext(src+'\n balanceChartData',{});
 const cases=[
  [[['Bozor',200000]],800000,1000000,true],
  [[['Bozor',200000]],-50000,200000,false],
  [[],100000,100000,true],
  [[],0,0,false],
  [[['Bozor',200000]],null,200000,false]
 ];
 for(const [entries,balance,total,hasRemaining] of cases){
  const result=chart(entries,balance);
  assert.equal(result.total,total);
  assert.equal(result.known,balance!==null);
  assert.equal(result.groups.some(x=>x[0]==='Qolgan pul'),hasRemaining);
  assert.ok(result.groups.every(x=>x[1]>0));
 }
 const many=chart(Array.from({length:12},(_,i)=>['Category '+i,100]),300);
 assert.equal(many.total,1500);
 assert.equal(many.groups.length,9);
 assert.equal(many.groups.at(-1)[1],300);
 assert.match(controller,/renderExpenseDonut\(host,entries,closing\)/);
});

test('Bottom navigation stays on one row with four original sections',()=>{const nav=finance.match(/<nav class="bottom"[^>]*>(.*?)<\/nav>/s)[1];assert.deepEqual([...nav.matchAll(/data-view="([^"]+)"/g)].map(x=>x[1]),['home','records','budget','report']);assert.equal((nav.match(/<button\b/g)||[]).length,4);assert.doesNotMatch(controller,/home-add/);assert.match(finance,/id="quick-form"/);});

test('Compact home shortcuts and four budget sections preserve core actions',()=>{for(const id of ['budget-wallets','budget-debt','budget-future','budget-rules','allocation-controls','future-content','home-allocation','home-debt','home-coach','share-app'])assert.ok(finance.includes('id="'+id+'"'));const home=finance.slice(finance.indexOf('<section id="view-home">'),finance.indexOf('<section id="view-records"'));assert.doesNotMatch(home,/id="share-app"/);assert.doesNotMatch(controller,/homePlan\.append\(walletCard/);assert.match(controller,/futurePanels\.goals\.append\(goalPanel\)/);assert.match(controller,/futurePanels\.investments\.append\(inv\)/);});

test('Debt records show only one balance per creditor, with separate history and edit panels',()=>{
 const vm=require('node:vm');
 const src=controller.slice(controller.indexOf('function appendDebtHistory('),controller.indexOf('function walletCard('));
 const node=(tag,cls,text)=>({tag,cls,text,style:{},attrs:{},dataset:{},children:[],setAttribute(k,v){this.attrs[k]=v;},append(...items){this.children.push(...items);},prepend(...items){this.children.unshift(...items);}});
 const dest=node('records'),transaction=node('transaction');dest.append(transaction);
 const F=require('../me-notes-sahifalab/finance-core.js');
 const draw=vm.runInNewContext(src+'\n appendDebtHistory',{el:node,$:()=>dest,money:String,F,key:()=> 'workspace:2026-12',state:{month:'2026-12'},line:(name,value)=>node('line',name,value),debtCorrectionRow:()=>node('correction')});
 draw({debts:[
  {id:'1',name:'Akam',start_month:'2026-12',principal:750000,paid_month:200000,payments:[{id:'p',amount:200000}]},
  {id:'2',name:'Akamdan',start_month:'2026-12',principal:100000},
  {id:'3',name:'Nodir',start_month:'2026-11',principal:50000},
  {id:'4',name:'Jamshid',start_month:'2026-12',principal:30000,paid_month:30000}
 ]});
 const box=dest.children[0];assert.equal(dest.children[1],transaction);assert.equal(box.open,false);assert.equal(box.dataset.recordsDebtKey,'workspace:2026-12');
 assert.equal(box.children[0].text,'Qarzlar');
 const akam=box.children[1],nodir=box.children[2],total=box.children[3],paid=box.children[4];
 const [header,menu,history,editor]=akam.children;
 const [name,amount,more]=header.children;
 assert.equal(name.text,'Akam');assert.equal(amount.text,'650000');assert.equal(more.text,'⋮');
 assert.ok(menu.hidden&&history.hidden&&editor.hidden);
 more.onclick();assert.ok(!menu.hidden&&history.hidden&&editor.hidden);
 menu.children[0].onclick();assert.ok(!history.hidden&&editor.hidden);
 assert.equal(history.children[1].children[1].text,'+750000');assert.equal(history.children[2].children[1].text,'−200000');
 menu.children[1].onclick();assert.ok(history.hidden&&!editor.hidden);assert.equal(editor.children.filter(x=>x.tag==='correction').length,3);
 more.onclick();assert.ok(menu.hidden&&history.hidden&&editor.hidden);
 assert.equal(nodir.children[0].children[0].text,'Nodir');assert.equal(nodir.children[0].children[1].text,'50000');
 assert.equal(total.text,'700000');assert.ok(!paid.open);assert.equal(paid.children[1].children[0].children[0].text,'Jamshid');
 draw({debts:[{id:'1',name:'Akam',start_month:'2026-12',principal:750000}]},true);assert.equal(dest.children[0].open,true);
});

test('quick debt helper opens for complete and partial debt input, closes on clear and ordinary expense',()=>{
 const vm=require('node:vm'),F=require('../me-notes-sahifalab/finance-core.js');
 const source=controller.slice(controller.indexOf('function debtQuickIntent('),controller.indexOf('// Soddalashtirilgan forma'));
 const nodes={'quick-text':{value:''},'quick-preview':{},'quick-debt-panel':{},'quick-debt-message':{}};
 const show=vm.runInNewContext(source+'\nshowPreview',{F,$:id=>nodes[id],money:String,parseInput:()=>[{category:'Transport',amount:25000}]});
 const check=(value,open)=>{nodes['quick-text'].value=value;show();assert.equal(nodes['quick-debt-panel'].open,open);assert.equal(nodes['quick-debt-panel'].hidden,!open);};
 check('',false);check('qarz',true);assert.match(nodes['quick-debt-message'].textContent,/Misol/);
 check('Akamdan 200 ming qarz oldim',true);assert.match(nodes['quick-debt-message'].textContent,/Akam/);
 check('Akamga 100 ming qaytardim',true);assert.match(nodes['quick-debt-message'].textContent,/Qarz qaytarish/);
 check('',false);check('25 ming taksi',false);assert.match(nodes['quick-preview'].textContent,/Transport/);
 for(const note of ['qarz foiz 100 ming','qarz foizi 100 ming','qarz foizini 100 ming','qarz ustamasi 100 ming','qarz komissiyasi 100 ming'])check(note,false);
 check('Akamga 100 ming qarzni qaytardim',true);check('',false);
 assert.match(controller,/function renderDebtPanel\(data,isOpen=false\)/);
 assert.match(controller,/panel\.dataset\.debtPanelKey=key\(\);panel\.open=isOpen/);
 assert.match(controller,/enqueue\(\{action:'debt_quick',month:state\.month,text:raw\}\);\s*\$\('quick-text'\)\.value='';showPreview\(\)/);
});

test('balance source breakdown reconciles carry, income and debts without changing ledger',()=>{
 const vm=require('node:vm');
 const source=controller.slice(controller.indexOf('function balanceSources('),controller.indexOf('function openingBalanceEditor('));
 const calc=vm.runInNewContext(source+'\n balanceSources',{F:require('../me-notes-sahifalab/finance-core.js')});
 const data={summary:{income:1000000,expense:2349000},debtCash:{received:600000,paid:0}};
 const original=JSON.stringify(data);
 const b=calc({opening_balance:750000},data);
 assert.equal(b.closing,1000);assert.equal(b.available,2350000);assert.equal(b.share.toFixed(1),'25.5');assert.equal(JSON.stringify(data),original);
 assert.equal(calc(null,data),null);assert.equal(calc({opening_balance:null},data),null);
 assert.equal(calc({opening_balance:0},{summary:{income:0,expense:0},debtCash:{received:0,paid:0}}).share,null);
 assert.equal(calc({opening_balance:-200},{summary:{income:1000,expense:100},debtCash:{received:200,paid:50}}).share,null);
 assert.equal(calc({opening_balance:750000},{...data,debtCash:{received:600000,paid:250000}}).closing,-249000);
});
test('confirmed opening editor moves to collapsed balance details, unconfirmed remains on home',()=>{
 const vm=require('node:vm');
 const source=controller.slice(controller.indexOf('function balanceSources('),controller.indexOf('function render(){'));
 const node=(tag,cls,text)=>({tag,cls,text,hidden:false,dataset:{},children:[],setAttribute(k,v){this[k]=v;},append(...x){this.children.push(...x);},replaceChildren(){this.children=[];}});
 const host=node('host'),toggle=node('button');host.hidden=true;
 const F=require('../me-notes-sahifalab/finance-core.js'),state={month:F.today().slice(0,7),online:true,queue:[],active:'w'};
 const draw=vm.runInNewContext(source+'\n renderBalanceDetails',{F,state,key:()=>state.active+'|'+state.month,$:id=>id==='balance-details'?host:toggle,el:node,money:String});
 const d={w:{id:'w'},summary:{income:1000000,expense:2349000},debtCash:{received:600000,paid:0}};
 draw(d,{opening_balance:750000,opening_confirmation:{confirmed:750000,has_history:true}});
 assert.equal(host.hidden,true);assert.equal(toggle['aria-expanded'],'false');toggle.onclick();assert.equal(host.hidden,false);
 assert.ok(host.children.some(x=>x.cls==='balance-opening-editor'));draw(d,{opening_balance:750000,opening_confirmation:{confirmed:750000,has_history:true}});assert.equal(host.hidden,false);
 state.active='another';draw(d,{opening_balance:0,opening_confirmation:{confirmed:0,has_history:true}});assert.equal(host.hidden,true);assert.ok(host.children.some(x=>x.cls==='balance-opening-editor'));
 draw(d,{opening_balance:750000,opening_confirmation:{confirmed:null,has_history:true}});assert.ok(!host.children.some(x=>x.cls==='balance-opening-editor'));
 assert.match(controller,/if\(quickIsCurrent&&opening\?\.has_history&&opening\.confirmed===null&&Number\.isFinite\(snap\.opening_balance\)\)/);
 assert.match(finance,/id="balance-more"[^>]*aria-expanded="false"/);assert.match(finance,/id="balance-details"[^>]*hidden/);
});

test('Budget debt panel hides fully paid debts in collapsed history, preserves monthly figures',()=>{
 const src=controller.slice(controller.indexOf('function renderDebtPanel('),controller.indexOf('function renderPlan('));
 const vm=require('node:vm'), F=require('../me-notes-sahifalab/finance-core.js');
 const node=(tag,cls='',text='')=>({tag,cls,text,children:[],dataset:{},open:false,append(...nodes){this.children.push(...nodes)}});
 const draw=vm.runInNewContext(src+'\nrenderDebtPanel',{F,el:node,money:String,key:()=> 'w:2026-12',state:{month:'2026-12',online:false},line:(name,value,description)=>({...node('line','',name),value,description})});
 const rows=[
 {id:'a',name:'Active',principal:100,months:2,start_month:'2026-12',paid_before:0,paid_month:20},
 {id:'b',name:'Paid now',principal:50,months:1,start_month:'2026-12',paid_before:0,paid_month:50},
 {id:'c',name:'Paid earlier',principal:70,months:1,start_month:'2026-11',paid_before:70,paid_month:0}
 ];
 const panel=draw({debts:rows,w:{id:'w'},plan:{qarz:100}});
 assert.equal(panel.children.filter(x=>x.tag==='line'&&x.text==='Active').length,1);
 assert.equal(panel.children.filter(x=>x.tag==='line'&&x.text.startsWith('Paid')).length,0);
 const history=panel.children.find(x=>x.tag==='details');
 assert.equal(history.open,false);
 assert.equal(history.children.filter(x=>x.tag==='line').length,2);
 assert.equal(panel.children.find(x=>x.text==='Bu oy qolgan to‘lov').value,'30');
 assert.equal(rows[1].paid_month,50);
});

test('Future bank debt appears immediately without increasing current monthly payment',()=>{
 const src=controller.slice(controller.indexOf('function renderDebtPanel('),controller.indexOf('function renderPlan('));
 const vm=require('node:vm'),F=require('../me-notes-sahifalab/finance-core.js');
 const node=(tag,cls='',text='')=>({tag,cls,text,children:[],dataset:{},open:false,append(...nodes){this.children.push(...nodes)}});
 const draw=vm.runInNewContext(src+'\nrenderDebtPanel',{F,el:node,money:String,key:()=> 'w:2026-12',state:{month:'2026-12',online:false},line:(name,value,description)=>({...node('line','',name),value,description})});
 const panel=draw({debts:[{name:'This month',principal:100,months:1,start_month:'2026-12',paid_before:0,paid_month:0}],upcomingDebts:[{name:'Next month',principal:300,monthly_due:100,months:3,start_month:'2027-01'}],w:{id:'w'},plan:{qarz:100}});
 assert.match(panel.children[0].text,/400/);
 assert.equal(panel.children.find(x=>x.text==='Bu oy qolgan to‘lov').value,'100');
 assert.equal(panel.children.find(x=>x.text==='2027-01 dan boshlanadigan to‘lov').value,'100');
 assert.match(panel.children.find(x=>x.text==='Next month').description,/To‘lov hali boshlanmagan/);
});

test('ManAmaN project link stays above ME Notes title and keeps existing contact',()=>{
 const header=finance.match(/<header class="top">[\s\S]*?<\/header>/)[0];
 assert.match(header,/<a[^>]*id="manaman-header"[^>]*href="https:\/\/t\.me\/manaman_service_bot"[^>]*>ManAmaN loyihasi[\s\S]*?<h1 class="title">ME Notes<\/h1>/);
 assert.match(finance,/id="business-contact"/);
 assert.match(controller,/\$\('manaman-header'\)\.onclick=e=>\{e\.preventDefault\(\);openManaman\(\);\}/);
});
