/* ME Notes QA financial health, no AI or payment operations. */
(function(root,factory){const api=factory();if(typeof module==='object'&&module.exports)module.exports=api;else root.MEHealth=api;})(typeof globalThis!=='undefined'?globalThis:this,function(){
'use strict';
const known=n=>typeof n==='number'&&Number.isFinite(n)&&n>=0;
const pct=(a,b)=>known(a)&&known(b)&&b>0?a/b*100:null;
const diff=(a,b)=>known(a)&&known(b)?a-b:null;
const fields=[
 ['largestSource','Eng katta daromad manbai','Bitta manbadan shu oy qancha daromad oldingiz?',7],
 ['passive','Shu oydagi sof passiv daromad','Shu oy passiv daromadingiz qancha? Yo‘q bo‘lsa 0 kiriting.',15],
 ['liquidReserve','Haqiqiy likvid zaxira','Zaruratda ishlata oladigan zaxirangiz qancha?',30],
 ['essential','Zaruriy oylik xarajat','Bir oy yashash uchun zarur xarajatingiz qancha?',30],
 ['assets','Barcha aktivlar qiymati','Barcha pul, mol-mulk va sarmoyalarning jami qiymati qancha? Ikki marta sanamang.',60],
 ['liabilities','Barcha qarzlarning qoldig‘i','Botdagi va boshqa barcha qarzlaringizning qoldig‘i qancha?',60],
 ['freeCash','Oy oxirigacha erkin ishlatiladigan pul','Majburiy to‘lovlar va zaxira ayirilgach qancha erkin pul qoldi?',30],
 ['futureIncome','Oy oxirigacha kutiladigan kirim','Hali olinmagan, oy oxirigacha kutilayotgan kirim qancha?',30],
 ['futureExpense','Oy oxirigacha kutiladigan chiqim','Hali to‘lanmagan chiqim qancha? Botdagi qarz to‘lovini bu yerga qo‘shmang.',30]
];
function calculate(x){
 const p=x.profile||{},s=x.strategy||{},income=x.income,expense=x.expense;
 const reserve=known(p.liquidReserve)?p.liquidReserve:known(s.emergency)&&s.confirmed?s.emergency:null;
 const essential=known(p.essential)?p.essential:known(s.essential)&&s.essential>0?s.essential:null;
 return {netWorth:diff(p.assets,p.liabilities),resilience:reserve!==null&&essential>0?reserve/essential:null,
 debtLoad:pct(x.debtDue,income),savingRate:pct(x.confirmedSavings,income),
 sourceShare:known(p.largestSource)&&known(income)&&p.largestSource<=income?pct(p.largestSource,income):null,
 passiveCover:known(p.passive)&&known(income)&&p.passive<=income?pct(p.passive,essential):null,
 daily:known(p.freeCash)&&known(x.daysLeft)&&x.daysLeft>0?Math.floor(p.freeCash/x.daysLeft):null,
 forecast:Number.isFinite(x.cash)&&known(p.futureIncome)&&known(p.futureExpense)&&known(x.debtOutstanding)?x.cash+p.futureIncome-p.futureExpense-x.debtOutstanding:null,
 roi:known(x.invested)&&known(x.investmentValue)&&x.invested>0?(x.investmentValue-x.invested)/x.invested*100:null,profit:diff(income,expense)};
}
function annual(rows,month){
 const map=new Map((rows||[]).map(r=>[r.month,r]));let income=0,expense=0;
 for(let i=1;i<=12;i++){const d=new Date(month+'-01T12:00:00Z');d.setUTCMonth(d.getUTCMonth()-i);const r=map.get(d.toISOString().slice(0,7));if(!r?.closed_at||!known(r.income)||!known(r.expense))return null;income+=r.income;expense+=r.expense;}
 return {income,expense,net:income-expense};
}
const specs=[
 ['compound','Murakkab foiz',['Boshlang‘ich pul','Yillik foiz %','Yil'],'so‘m'],
 ['rule72','72 qoidasi',['Yillik foiz %'],'yil'],
 ['inflation','Inflyatsiyadan keyingi xarid qobiliyati',['Pul','Yillik inflyatsiya %','Yil'],'so‘m'],
 ['realReturn','Haqiqiy daromadlilik',['Nominal daromad %','Inflyatsiya %'],'%'],
 ['roi','ROI',['Sarmoya','Joriy qiymat'],'%'],
 ['unitCost','Tannarx',['Jami xarajat','Mahsulot soni'],'so‘m'],
 ['markup','Ustama',['Tannarx','Sotuv narxi'],'%'],
 ['margin','Sof foyda marjasi',['Tushum','Jami xarajat'],'%'],
 ['breakEven','Zararsizlik nuqtasi',['Doimiy xarajat','Birlik sotuv narxi','Birlik o‘zgaruvchan xarajat'],'dona'],
 ['payback','Sarmoyani qoplash',['Sarmoya','Oylik sof pul oqimi'],'oy'],
 ['hourly','Soatlik daromad',['Sof daromad','Ish soati'],'so‘m']
];
function calculator(k,a,b=0,c=0){if(![a,b,c].every(Number.isFinite))return null;let r=null;
 switch(k){case 'compound':if(a>=0&&b>=-100&&c>=0&&c<=100)r=a*(1+b/100)**c;break;case 'rule72':if(a>0)r=72/a;break;case 'inflation':if(a>=0&&b>-100&&c>=0&&c<=100)r=a/(1+b/100)**c;break;case 'realReturn':if(a>=-100&&b>-100)r=((1+a/100)/(1+b/100)-1)*100;break;case 'roi':if(a>0&&b>=0)r=(b-a)/a*100;break;case 'unitCost':if(a>=0&&b>0)r=a/b;break;case 'markup':if(a>0&&b>=0)r=(b-a)/a*100;break;case 'margin':if(a>0&&b>=0)r=(a-b)/a*100;break;case 'breakEven':if(a>=0&&b>c&&c>=0)r=Math.ceil(a/(b-c));break;case 'payback':if(a>=0&&b>0)r=a/b;break;case 'hourly':if(b>0)r=a/b;break;}return Number.isFinite(r)?r:null;}
function nextQuestion({age,profile={},today,strategy={},enabled=true,activeDays=0,hasClosed=false}){
 if(!enabled||activeDays<2&&!hasClosed)return null;
 return fields.find(([id,,,day])=>age>=day&&profile[id]===undefined&&!(profile.skips?.[id]>today)&&!(id==='essential'&&strategy.essential>0)&&!(id==='liquidReserve'&&strategy.confirmed))||null;
}
function attach(bridge){
 const $=id=>document.getElementById(id),el=(tag,cls,t)=>{const x=document.createElement(tag);if(cls)x.className=cls;if(t!==undefined)x.textContent=t;return x;};
 const row=(name,value)=>{const r=el('div','line row between');r.append(el('span','tiny',name),el('strong','',value));return r;};
 const btn=(name,fn)=>{const b=el('button','btn alt',name);b.type='button';b.onclick=fn;return b;};
 const input=(label,value)=>{const x=el('input');x.type='number';x.min='0';x.step='1';x.placeholder='Belgilanmagan';x.value=value??'';x.setAttribute('aria-label',label);return x;};
 const number=x=>x.value.trim()===''?null:Number(x.value);
 const valid=n=>Number.isSafeInteger(n)&&n>=0&&n<=1e14;
 const fmt=(n,u)=>n===null?'Ma’lumot yetarli emas':n.toLocaleString('ru-RU',{maximumFractionDigits:u==='so‘m'?0:1})+' '+u;
 let formSig='',last=null;
 const host=$('qa-health-calculators'),select=el('select'),inputs=el('div'),answer=el('p','strong','—');
 select.setAttribute('aria-label','Moliyaviy formula');for(const [id,name] of specs){const o=el('option','',name);o.value=id;select.append(o);}
 function draw(){inputs.replaceChildren();answer.textContent='—';const s=specs.find(v=>v[0]===select.value);const arr=s[2].map(name=>{const l=el('label','tiny',name),x=input(name,'');x.removeAttribute('min');x.step='any';l.append(x);inputs.append(l);return x;});
 const run=()=>{const v=arr.map(x=>x.value.trim()===''?NaN:Number(x.value));answer.textContent=fmt(calculator(s[0],...v),s[3]);};for(const x of arr)x.oninput=run;}
 select.onchange=draw;host.append(select,inputs,answer,el('p','tiny','Matematik ssenariy; pul o‘tkazmaydi. Soliq va komissiyalar alohida.'));draw();
 $('qa-health-questions').onchange=e=>{const s=bridge.store(),old=s.questions;s.questions=e.target.checked;if(!bridge.save())s.questions=old;refresh();};
 function refresh(){
 const x=bridge.context();if(!x)return;last=x;const store=bridge.store(),p=store.profiles[x.key]||{},h=calculate({...x,profile:x.current?p:{}}),s=$('qa-health-results'),report=$('qa-health-report'),risk=$('qa-health-risk'),qhost=$('qa-health-question');
 const labels=[['Sof boylik','netWorth','so‘m'],['Moliyaviy chidamlilik','resilience','oy'],['Qarz yuklamasi (yozilgan kirimga nisbatan)','debtLoad','%'],['Tasdiqlangan jamg‘arma ulushi','savingRate','%'],['Daromadga qaramlik','sourceShare','%'],['Passiv daromad qoplamasi','passiveCover','%'],['Kunlik erkin pul (kiritilgan reja)','daily','so‘m'],['Oy oxiri prognozi (kiritilgan reja)','forecast','so‘m'],['Investitsiya rentabelligi','roi','%'],['Kirim-chiqim farqi','profit','so‘m']];
 s.replaceChildren(el('p','tiny',x.month+' · Yozilgan ma’lumotlar asosida. Bo‘sh qiymat nol emas.'));for(const [label,k,u] of labels)s.append(row(label,fmt(h[k],u)));
 const y=x.current?annual(x.history,x.month):null;if(y)s.append(el('h3','','12 ta yopilgan oy'),row('Jami kirim',fmt(y.income,'so‘m')),row('Jami chiqim',fmt(y.expense,'so‘m')),row('Kirim-chiqim farqi',fmt(y.net,'so‘m')));
 report.replaceChildren(el('p','tiny','Batafsil hisoblar Sozlamalarda.'));for(const [label,k,u] of labels.slice(1,4))if(h[k]!==null)report.append(row(label,fmt(h[k],u)));report.append(btn('Batafsil',bridge.open));
 risk.replaceChildren();risk.classList.add('hidden');if(x.current&&x.online&&!x.pending&&h.forecast!==null&&h.forecast<0){risk.classList.remove('hidden');risk.append(el('p','notice','⚠️ Kiritilgan reja bo‘yicha oy oxirida '+fmt(-h.forecast,'so‘m')+' yetishmasligi mumkin. Rejadagi summalarni yangilang.'));}
 $('qa-health-questions').checked=store.questions!==false;
 const form=$('qa-health-form'),sig=x.key+'|'+JSON.stringify(p)+'|'+x.current;
 if(formSig!==sig){formSig=sig;form.replaceChildren();if(!x.current)form.append(el('p','tiny','Qo‘shimcha raqamlarni joriy oyda kiriting.'));else{
 const arr=fields.map(([id,label])=>{const l=el('label','tiny',label),i=input(label,p[id]);l.append(i);form.append(l);return [id,i];});
 form.append(el('p','tiny','Bo‘sh maydon noma’lum, 0 haqiqiy nol. Testda bu qiymatlar shu telefonda saqlanadi, yangi oyda yangilanadi.'));
 form.append(btn('Saqlash',()=>{if(bridge.context()?.key!==x.key)return;const n={skips:p.skips||{}};for(const [id,i] of arr){const v=number(i);if(v===null)continue;if(!valid(v)){bridge.message('Summani tekshiring');return;}n[id]=v;}const old=store.profiles[x.key];store.profiles[x.key]=n;if(!bridge.save()){if(old)store.profiles[x.key]=old;else delete store.profiles[x.key];return;}refresh();bridge.message('Ma’lumot saqlandi.',true);}));
 }}
 qhost.replaceChildren();qhost.classList.add('hidden');if(!x.current||!x.online||!x.home||store.questions===false)return;
 let q=store.prompt;if(q?.day===x.today){if(q.done||q.key!==x.key)return;}else{
 const spec=nextQuestion({age:x.age,profile:p,today:x.today,strategy:x.strategy,activeDays:x.activeDays,hasClosed:x.hasClosed});if(!spec)return;
 q={day:x.today,key:x.key,field:spec[0],done:false};const old=store.prompt;store.prompt=q;if(!bridge.save()){store.prompt=old;return;}}
 const spec=fields.find(f=>f[0]===q.field);if(!spec)return;
 const i=input(spec[1],'');qhost.classList.remove('hidden');qhost.append(el('h3','','💡 Me Notes savoli'),el('p','tiny',spec[2]),i);
 const finish=mode=>{if(bridge.context()?.key!==x.key)return;const v=number(i);if(mode==='answer'&&!valid(v)){bridge.message('Summani kiriting. Nol bo‘lsa 0 yozing.');return;}
 const old=store.profiles[x.key],oldQ=store.questions,n={...p};if(mode==='answer')n[q.field]=v;else if(mode==='skip'){const d=new Date(x.today+'T12:00:00Z');d.setUTCDate(d.getUTCDate()+7);n.skips={...p.skips,[q.field]:d.toISOString().slice(0,10)};}else store.questions=false;
 store.profiles[x.key]=n;q.done=true;if(!bridge.save()){if(old)store.profiles[x.key]=old;else delete store.profiles[x.key];q.done=false;store.questions=oldQ;return;}refresh();};
 qhost.append(btn('Saqlash',()=>finish('answer')),btn('Keyinroq',()=>finish('skip')),btn('Savollarni o‘chirish',()=>finish('off')));
 }
 return {refresh};
}
return {calculate,annual,calculator,nextQuestion,attach};
});