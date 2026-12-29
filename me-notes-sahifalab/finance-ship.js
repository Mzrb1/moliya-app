/* ME Notes ship: separate visual, no financial writes or demo data storage. */
(()=>{'use strict';
const POS=[[46,199],[133,173],[220,145],[307,117],[394,90]],NAMES=['Bo‘ron','To‘lqinlar','Tinch suv','Barqaror suzish','Yangi ufq'],COLORS=['#bc4150','#ad6518','#99751b','#178764','#286cb9'];
const SAMPLE=['Majburiy to‘lovlarni tekshirish va ustuvor qilish.','Kichik zaxira yaratish.','Jamg‘arma va zaxirani davom ettirish.','Rejani muntazam tekshirish.','Uzoq muddatli maqsad sari davom etish.'];
const ownStage=x=>Number.isInteger(x)&&x>=0&&x<5;
function attach({request,context}){
 const $=id=>document.getElementById(id),card=$('ship-card');if(!card)return null;
 const sea=$('ship-sea'),svg=sea.querySelector('svg'),boat=$('ship-boatMove'),effects=$('ship-effects'),detail=$('ship-detail');
 let scope=null,snapRef=null,seq=0,actual=null,enabled=false,canSend=false,demo=null,actionBusy=false,loading=false,actionSeq=0;
 function paint(){
  const sample=ownStage(demo),a=sample?{stage:demo,title:NAMES[demo],reason:'Namunaviy bosqich. Haqiqiy hisobga taalluqli emas.',advice:SAMPLE[demo]}:actual;
  const stage=ownStage(a?.stage)?a.stage:null,xy=stage===null?[46,199]:POS[stage];
  card.style.setProperty('--ship-tone',stage===null?'#627b92':COLORS[stage]);
  boat.style.transform='translate('+xy[0]+'px,'+xy[1]+'px)';boat.style.opacity=stage===null?.45:1;
  sea.classList.toggle('storm',stage===0);sea.classList.toggle('calm',stage!==null&&stage>=2);
  for(let i=0;i<5;i++)$('ship-node'+i).classList.toggle('active',i===stage);
  $('ship-mode').textContent=sample?'SINOV HOLATI':'ME MENTOR';
  $('ship-stage').textContent=a?.title||'Aniqlashtirish kerak';
  $('ship-period').textContent=scope?.month||'';
  $('ship-reason').textContent=a?.reason||'Hisoblar yuklanmoqda…';
  $('ship-advice').textContent=a?.advice||'';
  $('ship-notify').textContent=!canSend?'GIF xabarlar: holat noma’lum':enabled?'GIF xabarlar: yoqilgan':'GIF xabarlar: o‘chiq';
  $('ship-notify').disabled=!canSend||actionBusy||loading||sample;
  $('ship-refresh').disabled=loading||actionBusy||!scope?.available;
  $('ship-test-send').disabled=!canSend||actionBusy||loading||!sample;
 }
 function neutral(reason){actual={stage:null,title:'Aniqlashtirish kerak',reason,advice:'Tasdiqlanmagan raqamlar holatni o‘zgartirmaydi.'};}
 async function refresh(force=false){
  const c=context();const oldKey=scope?.key;
  scope=c||null;card.classList.toggle('hidden',!c);
  if(!c){seq++;snapRef=null;actual=null;enabled=false;canSend=false;demo=null;return;}
  if(c.key!==oldKey){seq++;snapRef=null;actual=null;enabled=false;canSend=false;demo=null;loading=false;actionBusy=false;actionSeq++;detail.open=false;$('ship-demo').open=false;$('ship-demo-result').hidden=true;$('ship-action').textContent='';card.querySelectorAll('[data-ship-sample]').forEach(x=>x.setAttribute('aria-pressed','false'));}
  if(!c.available){seq++;snapRef=null;enabled=false;canSend=false;loading=false;neutral(c.reason||'Internet va hisob tasdig‘i kerak.');paint();return;}
  if(!force&&snapRef===c.snapshot){paint();return;}
  snapRef=c.snapshot;loading=true;enabled=false;canSend=false;neutral('Serverdagi tasdiqlangan hisob tekshirilmoqda.');paint();
  const ticket=++seq;
  try{
   const r=await request('/ship?workspace='+encodeURIComponent(c.wid)+'&month='+encodeURIComponent(c.month));
   const live=context();
   if(ticket!==seq||live?.key!==c.key||!live.available||live.snapshot!==c.snapshot)return;
   if(r.workspace!==c.wid||r.month!==c.month)throw Error('Hisob mos emas');
   actual=r.assessment;enabled=r.enabled===true;canSend=r.sample_available===true&&c.current;
  }catch{if(ticket===seq){neutral('Kema tahlili vaqtincha olinmadi. Asosiy hisoblar o‘zgarishsiz.');snapRef=null;}}
  finally{if(ticket===seq){loading=false;paint();}}
 }
 async function action(kind){
  const c=context(),isSample=kind==='sample';
  if(actionBusy||!canSend||!c?.available||!c.current||scope?.key!==c.key)return;
  if(isSample&&!ownStage(demo))return;
  const stage=demo,ticket=seq,actionId=++actionSeq;actionBusy=true;paint();$('ship-action').textContent='So‘rov yuborilmoqda…';
  try{
   const r=await request('/ship',{method:'POST',body:{workspace:c.wid,month:c.month,action:isSample?'sample':enabled?'disable':'enable',...(isSample?{stage}:{})}});
   if(ticket!==seq||context()?.key!==c.key)return;
   if(isSample)$('ship-action').textContent=r.sent?'Sinov GIF’i botga yuborildi. Telegram chatini tekshiring.':r.already?'Bu bosqich GIF’i bugun so‘ralgan. Takror yuborilmaydi.':r.error||'Yetkazish tasdiqlanmadi.';
   else{enabled=r.enabled===true;$('ship-action').textContent=enabled?'GIF xabarlari yoqildi. Yangi tasdiqlangan bosqichda xabar keladi.':'GIF xabarlari o‘chirildi.';}
  }catch(e){if(ticket===seq)$('ship-action').textContent='Amal tasdiqlanmadi. Holatni qayta tekshiring.';}
  finally{if(actionId===actionSeq){actionBusy=false;if(ticket===seq)paint();else if(context()?.key===c.key)refresh(true);}}
 }
 function exitDemo(){demo=null;$('ship-demo-result').hidden=true;card.querySelectorAll('[data-ship-sample]').forEach(x=>x.setAttribute('aria-pressed','false'));paint();}
 card.querySelectorAll('[data-ship-sample]').forEach(b=>b.addEventListener('click',()=>{
  const n=Number(b.dataset.shipSample);if(!ownStage(n))return;demo=n;
  card.querySelectorAll('[data-ship-sample]').forEach(x=>x.setAttribute('aria-pressed',String(x===b)));
  $('ship-demo-gif').src='ship-gif/'+n+'.gif';$('ship-demo-gif').alt=NAMES[n]+' GIF namunasi';$('ship-demo-text').textContent=SAMPLE[n];$('ship-demo-result').hidden=false;$('ship-action').textContent='';paint();
 }));
 $('ship-demo-exit').addEventListener('click',exitDemo);$('ship-demo').addEventListener('toggle',()=>{if(!$('ship-demo').open)exitDemo();});
 $('ship-notify').addEventListener('click',()=>action('prefs'));$('ship-test-send').addEventListener('click',()=>action('sample'));$('ship-refresh').addEventListener('click',()=>refresh(true));
 const ns='http://www.w3.org/2000/svg';let pointer=null,lastRipple=0;
 function ripple(e){const now=performance.now();if(now-lastRipple<70)return;lastRipple=now;
  const p=svg.createSVGPoint();p.x=e.clientX;p.y=e.clientY;const m=svg.getScreenCTM();if(!m)return;
  const {x,y}=p.matrixTransform(m.inverse()),r=document.createElementNS(ns,'circle');r.setAttribute('cx',x);r.setAttribute('cy',y);r.setAttribute('r','5');r.classList.add('ship-ripple');effects.append(r);setTimeout(()=>r.remove(),900);
  $('ship-tip').textContent='To‘lqinlar barmog‘ingizga ergashadi. Hisob o‘zgarmaydi.';
 }
 svg.addEventListener('pointerdown',e=>{if(pointer!==null||e.target.closest('.touchable,#ship-boatMove'))return;pointer=e.pointerId;svg.setPointerCapture(e.pointerId);ripple(e);});
 svg.addEventListener('pointermove',e=>{if(pointer===e.pointerId)ripple(e);});
 for(const evt of ['pointerup','pointercancel','lostpointercapture'])svg.addEventListener(evt,e=>{if(e.pointerId===pointer)pointer=null;});
 function open(){detail.open=!detail.open;boat.setAttribute('aria-expanded',String(detail.open));$('ship-tip').textContent='Kema: holat sababini va maslahatni ko‘ring.';}
 boat.addEventListener('click',open);boat.addEventListener('keydown',e=>{if(e.target===boat&&(e.key==='Enter'||e.key===' ')){e.preventDefault();open();}});
 detail.addEventListener('toggle',()=>boat.setAttribute('aria-expanded',String(detail.open)));
 const tip={sun:'Quyosh — moliyaviy maqsadlar.',cloud:'Bulutlar — vaqtinchalik qiyinchiliklar.',fish:'Baliqlar — yangi imkoniyatlar.',crew:'Yo‘lovchilar moliyaviy sayohatingizni ifodalaydi.'};
 svg.querySelectorAll('[data-object]').forEach(x=>{const hit=e=>{e.stopPropagation();x.classList.remove('hit');void x.getBoundingClientRect();x.classList.add('hit');$('ship-tip').textContent=tip[x.dataset.object];setTimeout(()=>x.classList.remove('hit'),800);};x.addEventListener('click',hit);x.addEventListener('keydown',e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();hit(e);}});});
 return {refresh};
}
window.MEShip={attach};
})();
