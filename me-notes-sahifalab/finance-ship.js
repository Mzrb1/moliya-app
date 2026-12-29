/* ME Notes ship: separate visual, no financial writes or demo data storage. */
(()=>{'use strict';
const POS=[[46,199],[124,181],[202,162],[280,144],[358,126]],NAMES=['Bo‘ron','To‘lqinlar','Tinch suv','Barqaror suzish','Yangi ufq'],COLORS=['#bc4150','#ad6518','#99751b','#178764','#286cb9'];
const SAMPLE=['Majburiy to‘lovlarni tekshirish va ustuvor qilish.','Kichik zaxira yaratish.','Jamg‘arma va zaxirani davom ettirish.','Rejani muntazam tekshirish.','Uzoq muddatli maqsad sari davom etish.'];
const ownStage=x=>Number.isInteger(x)&&x>=0&&x<5;
// A local, untimed relaxation game. It receives no ledger or request object.
function attachPlay(card,$){
 const area=$('ship-game-sea'),panel=$('ship-play'),open=$('ship-play-open'),motion=$('ship-motion');
 const stars=area?.querySelectorAll('[data-star]')||[];
 if(!stars.length||!panel||!open||!motion)return {close(){}};
 const boat=$('ship-game-boat'),score=$('ship-play-score'),tip=$('ship-play-tip'),found=new Set();
 let active=false,paused=false,pointer=null;
 function move(x,y){boat.style.left=Math.max(6,Math.min(94,x))+'%';boat.style.top=Math.max(18,Math.min(88,y))+'%';}
 function render(){
  score.textContent=found.size+' / '+stars.length+' yulduz';
  tip.textContent=found.size===stars.length?'Ajoyib! Barcha yulduzlar yig‘ildi. Bir oz dam olib, haqiqiy holatga qayting.':'Yulduzni bosing yoki ustidan barmog‘ingizni yurgizing. Vaqt cheklanmagan.';
 }
 function reset(){found.clear();pointer=null;stars.forEach(b=>{b.disabled=false;b.classList.remove('collected');});move(7,62);render();}
 function close(){active=false;pointer=null;panel.hidden=true;card.classList.remove('playing');open.textContent='✦ Dengiz sayri';open.setAttribute('aria-expanded','false');}
 function toggle(){if(active){close();return;}active=true;reset();panel.hidden=false;card.classList.add('playing');open.textContent='↩ Haqiqiy kemaga qaytish';open.setAttribute('aria-expanded','true');}
 function collect(b){
  if(!active||found.has(b.dataset.star))return;
  found.add(b.dataset.star);b.disabled=true;b.classList.add('collected');
  const bounds=area.getBoundingClientRect(),star=b.getBoundingClientRect();
  if(bounds.width&&bounds.height)move((star.left+star.width/2-bounds.left)/bounds.width*100,(star.top+star.height/2-bounds.top)/bounds.height*100);
  render();
 }
 function trace(e){
  if(!active||pointer!==e.pointerId)return;
  const r=area.getBoundingClientRect();if(!r.width||!r.height)return;
  move((e.clientX-r.left)/r.width*100,(e.clientY-r.top)/r.height*100);
  stars.forEach(b=>{if(found.has(b.dataset.star))return;const a=b.getBoundingClientRect();
   if(e.clientX>=a.left-4&&e.clientX<=a.right+4&&e.clientY>=a.top-4&&e.clientY<=a.bottom+4)collect(b);
  });
 }
 stars.forEach(b=>b.addEventListener('click',()=>collect(b)));
 area.addEventListener('pointerdown',e=>{if(!active||pointer!==null)return;pointer=e.pointerId;area.setPointerCapture?.(e.pointerId);trace(e);});
 area.addEventListener('pointermove',trace);
 for(const k of ['pointerup','pointercancel','lostpointercapture'])area.addEventListener(k,e=>{if(e.pointerId===pointer)pointer=null;});
 open.addEventListener('click',toggle);$('ship-play-close').addEventListener('click',close);$('ship-play-reset').addEventListener('click',reset);
 motion.addEventListener('click',()=>{paused=!paused;card.classList.toggle('motion-off',paused);motion.setAttribute('aria-pressed',String(paused));motion.textContent=paused?'▶ Animatsiyani yoqish':'Ⅱ Sokin rejim';});
 return {close};
}
// Device-local time and visual choices never read or write a financial account.
function environmentAt(date=new Date()){
 const month=date.getMonth(),hour=date.getHours();
 const season=month===11||month<2?'winter':month<5?'spring':month<8?'summer':'autumn';
 return {season,time:hour>=6&&hour<19?'day':'night'};
}
const ISLANDS=['Bandargoh','Umid','Osoyishtalik','Barqarorlik','Yangi ufq'];
function attachScenery(card,$){
 const seasonNames={winter:'Qish ❄️',spring:'Bahor 🌸',summer:'Yoz ☀️',autumn:'Kuz 🍂'};
 const colors=card.querySelectorAll('[data-sail]'),islands=card.querySelectorAll('[data-island]');
 const label=$('ship-environment-label'),tip=$('ship-island-tip');
 let realStage=null;
 const seasonPreview=$('ship-season-preview'),timePreview=$('ship-time-preview');
 function clock(){
  const env=environmentAt();
  const season=Object.hasOwn(seasonNames,seasonPreview.value)?seasonPreview.value:env.season;
  const time=['day','night'].includes(timePreview.value)?timePreview.value:env.time;
  const preview=season!==env.season||time!==env.time;
  card.setAttribute('data-season',season);card.setAttribute('data-time',time);
  label.textContent=seasonNames[season]+' · '+(time==='day'?'Kunduz':'Tun 🌙')+(preview?' · Namuna':'');
 }
 function sail(color){
  if(!['gold','mint','blue','rose'].includes(color))return;
  card.setAttribute('data-sail',color);
  colors.forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.sail===color)));
 }
 function update(stage){
  // Unknown/loading stays locked, and demo never passes its sample stage here.
  const next=ownStage(stage)?stage:null;
  const changed=next!==realStage;realStage=next;
  islands.forEach((b,i)=>{
   const unlocked=realStage!==null&&i<=realStage;
   b.setAttribute('data-unlocked',String(unlocked));b.setAttribute('data-current',String(i===realStage));
   b.setAttribute('aria-label',ISLANDS[i]+(unlocked?' — ochiq':' — yopiq'));
  });
  if(changed||!tip.textContent)tip.textContent=realStage===null?'Tasdiqlangan bosqich hali yo‘q.':ISLANDS[realStage]+' oroli: joriy tasdiqlangan holat.';
 }
 colors.forEach(b=>b.addEventListener('click',()=>sail(b.dataset.sail)));
 islands.forEach((b,i)=>b.addEventListener('click',()=>{
  tip.textContent=realStage!==null&&i<=realStage?ISLANDS[i]+' — haqiqiy joriy holat bu orolga yetgan.':ISLANDS[i]+' — shu bosqich tasdiqlanganda ochiladi.';
 }));
 seasonPreview.addEventListener('change',clock);timePreview.addEventListener('change',clock);
 clock();sail('gold');update(null);
 if(typeof window.setInterval==='function')window.setInterval(clock,60_000);
 return {clock,update,reset(){seasonPreview.value='auto';timePreview.value='auto';clock();sail('gold');update(null);if($('ship-decor'))$('ship-decor').open=false;}};
}
// The large scene is an isolated modal, with no history or financial side effects.
function attachWindow(card,$,onClose){
 const dialog=$('ship-window'),launch=$('ship-window-open'),back=$('ship-window-close');
 const body=document.body,telegram=window.Telegram?.WebApp?.BackButton;
 let active=false;
 function tgBack(){close();}
 function open(){
  if(active)return;
  active=true;card.classList.add('window-open');body?.classList.add('ship-window-open');
  launch.setAttribute('aria-expanded','true');
  if(typeof dialog.showModal==='function'){try{dialog.showModal();}catch{dialog.setAttribute('open','');}}
  else dialog.setAttribute('open','');
  dialog.scrollTop=0;back.focus?.({preventScroll:true});
  try{telegram?.onClick?.(tgBack);telegram?.show?.();}catch{}
 }
 function close(restoreFocus=true){
  if(!active)return;
  active=false;
  if(dialog.open&&typeof dialog.close==='function')dialog.close();else dialog.removeAttribute?.('open');
  card.classList.remove('window-open');body?.classList.remove('ship-window-open');
  launch.setAttribute('aria-expanded','false');
  try{telegram?.offClick?.(tgBack);telegram?.hide?.();}catch{}
  onClose();
  if(restoreFocus)launch.focus?.({preventScroll:true});
 }
 launch.addEventListener('click',open);back.addEventListener('click',()=>close());
 dialog.addEventListener('cancel',e=>{e.preventDefault();close();});
 dialog.addEventListener('close',()=>{if(!dialog.open&&active)close();});
 return {open,close};
}
function attach({request,context}){
 const $=id=>document.getElementById(id),card=$('ship-card');if(!card)return null;
 const play=attachPlay(card,$),scenery=attachScenery(card,$);
 const sea=$('ship-sea'),svg=sea.querySelector('svg'),boat=$('ship-boatMove'),effects=$('ship-effects'),detail=$('ship-detail');
 let scope=null,snapRef=null,seq=0,actual=null,enabled=false,canSend=false,demo=null,actionBusy=false,loading=false,actionSeq=0;
 const modal=attachWindow(card,$,()=>{play.close();$('ship-demo').open=false;exitDemo();});
 function paint(){
  scenery.clock();scenery.update(actual?.stage);
  const actualStage=ownStage(actual?.stage)?actual.stage:null;
  card.style.setProperty('--ship-home-tone',actualStage===null?'#627b92':COLORS[actualStage]);
  $('ship-home-stage').textContent=actual?.title||'Aniqlashtirish kerak';
  $('ship-home-period').textContent=scope?.month||'';
  const sample=ownStage(demo),a=sample?{stage:demo,title:NAMES[demo],reason:'Namunaviy bosqich. Haqiqiy hisobga taalluqli emas.',advice:SAMPLE[demo]}:actual;
  const stage=ownStage(a?.stage)?a.stage:null,xy=stage===null?[46,199]:POS[stage];
  card.style.setProperty('--ship-tone',stage===null?'#627b92':COLORS[stage]);
  boat.style.transform='translate('+xy[0]+'px,'+xy[1]+'px)';boat.style.opacity=stage===null?.45:1;
  sea.setAttribute('data-stage',stage===null?'unknown':String(stage));sea.classList.toggle('storm',stage===0);sea.classList.toggle('calm',stage!==null&&stage>=2);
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
  if(!c){modal.close(false);play.close();scenery.reset();seq++;snapRef=null;actual=null;enabled=false;canSend=false;demo=null;return;}
  if(c.key!==oldKey){modal.close(false);play.close();scenery.reset();seq++;snapRef=null;actual=null;enabled=false;canSend=false;demo=null;loading=false;actionBusy=false;actionSeq++;detail.open=false;$('ship-demo').open=false;$('ship-demo-result').hidden=true;$('ship-action').textContent='';card.querySelectorAll('[data-ship-sample]').forEach(x=>x.setAttribute('aria-pressed','false'));}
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
 const ns='http://www.w3.org/2000/svg';let pointer=null,lastRipple=0;const fish=$('ship-fish-follow');
 function ripple(e){const now=performance.now();if(now-lastRipple<70)return;lastRipple=now;
  const p=svg.createSVGPoint();p.x=e.clientX;p.y=e.clientY;const m=svg.getScreenCTM();if(!m)return;
  const {x,y}=p.matrixTransform(m.inverse());if(y>115){fish.style.transform='translate('+Math.max(-280,Math.min(45,x-339))+'px,'+Math.max(-65,Math.min(10,y-213))+'px)';}const r=document.createElementNS(ns,'circle');r.setAttribute('cx',x);r.setAttribute('cy',y);r.setAttribute('r','5');r.classList.add('ship-ripple');effects.append(r);setTimeout(()=>r.remove(),1100);
  const bubble=document.createElementNS(ns,'circle');bubble.setAttribute('cx',x+5);bubble.setAttribute('cy',y-5);bubble.setAttribute('r','3');bubble.classList.add('bubble');effects.append(bubble);setTimeout(()=>bubble.remove(),1100);
  $('ship-tip').textContent='Baliqlar va to‘lqinlar barmog‘ingizga ergashadi. Hisob o‘zgarmaydi.';
 }
 svg.addEventListener('pointerdown',e=>{if(pointer!==null||e.target.closest('.touchable,#ship-boatMove'))return;pointer=e.pointerId;svg.setPointerCapture(e.pointerId);ripple(e);});
 svg.addEventListener('pointermove',e=>{if(pointer===e.pointerId)ripple(e);});
 for(const evt of ['pointerup','pointercancel','lostpointercapture'])svg.addEventListener(evt,e=>{if(e.pointerId===pointer){pointer=null;fish.style.transform='';}});
 function open(){detail.open=!detail.open;boat.setAttribute('aria-expanded',String(detail.open));$('ship-tip').textContent='Kema: holat sababini va maslahatni ko‘ring.';}
 boat.addEventListener('click',open);boat.addEventListener('keydown',e=>{if(e.target===boat&&(e.key==='Enter'||e.key===' ')){e.preventDefault();open();}});
 detail.addEventListener('toggle',()=>boat.setAttribute('aria-expanded',String(detail.open)));
 const tip={island:'Mayoq — xavfsiz yo‘l va moliyaviy reja.',birds:'Qushlar — yangi ufqlarga sayohat.',sun:'Quyosh — moliyaviy maqsadlar.',cloud:'Bulutlar — vaqtinchalik qiyinchiliklar.',fish:'Baliqlar — yangi imkoniyatlar.',crew:'Yo‘lovchilar moliyaviy sayohatingizni ifodalaydi.'};
 svg.querySelectorAll('[data-object]').forEach(x=>{const hit=e=>{e.stopPropagation();x.classList.remove('hit');void x.getBoundingClientRect();x.classList.add('hit');$('ship-tip').textContent=tip[x.dataset.object];setTimeout(()=>x.classList.remove('hit'),800);};x.addEventListener('click',hit);x.addEventListener('keydown',e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();hit(e);}});});
 return {refresh,close:()=>modal.close(false)};
}
window.MEShip={attach,attachPlay,environmentAt,attachScenery,attachWindow};
})();
