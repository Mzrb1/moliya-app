(()=>{'use strict';
const root=document.documentElement,key='mn_qa_appearance_v1',defaults={theme:'gold',font:'system',size:'normal',motion:true};
const allowed={theme:['gold','emerald','blue','graphite','violet'],font:['system','clean','classic'],size:['normal','large','small']};
let prefs={...defaults};try{const saved=JSON.parse(localStorage.getItem(key)||'null');if(saved){for(const k of Object.keys(allowed))if(allowed[k].includes(saved[k]))prefs[k]=saved[k];if(typeof saved.motion==='boolean')prefs.motion=saved.motion;}}catch{}
const colors={gold:'#070710',emerald:'#f4f7f5',blue:'#f1f5fd',graphite:'#f4f4f6',violet:'#f7f3fc'};
const primary={gold:'#c8b89a',emerald:'#153e35',blue:'#1d4ed8',graphite:'#303641',violet:'#6542a6'};
function apply(){root.dataset.mnTheme=prefs.theme;root.dataset.mnFont=prefs.font;root.dataset.mnSize=prefs.size;root.dataset.mnMotion=prefs.motion?'on':'off';const meta=document.querySelector('meta[name=theme-color]');if(meta)meta.content=colors[prefs.theme];try{const tg=window.Telegram?.WebApp;tg?.setBackgroundColor?.(colors[prefs.theme]);tg?.setHeaderColor?.(colors[prefs.theme]);}catch{}}
apply();
function init(){const $=id=>document.getElementById(id),status=$('mn-appearance-status');if(!status)return;const choices=[...document.querySelectorAll('[data-mn-choice]')];
function sync(){for(const b of choices)b.setAttribute('aria-pressed',String(b.dataset.mnChoice===prefs.theme));$('mn-font').value=prefs.font;$('mn-size').value=prefs.size;$('mn-motion').checked=prefs.motion;}
function save(){apply();sync();try{localStorage.setItem(key,JSON.stringify(prefs));status.textContent='Ko‘rinish saqlandi. Faqat ushbu qurilmaga tegishli.';}catch{status.textContent='Ko‘rinish o‘zgardi, lekin qurilmada saqlanmadi.';}}
for(const b of choices)b.addEventListener('click',()=>{prefs.theme=b.dataset.mnChoice;save();});
$('mn-font').addEventListener('change',e=>{if(allowed.font.includes(e.target.value)){prefs.font=e.target.value;save();}});
$('mn-size').addEventListener('change',e=>{if(allowed.size.includes(e.target.value)){prefs.size=e.target.value;save();}});
$('mn-motion').addEventListener('change',e=>{prefs.motion=e.target.checked;save();});
$('mn-appearance-reset').addEventListener('click',()=>{prefs={...defaults};save();});
let last=null;const views=[...document.querySelectorAll('#app section[id^="view-"]')];const observer=new MutationObserver(()=>{const v=views.find(el=>!el.classList.contains('hidden'));if(!v||v===last)return;last=v;if(!prefs.motion||window.matchMedia?.('(prefers-reduced-motion: reduce)').matches)return;v.classList.remove('mn-page-enter');void v.offsetWidth;v.classList.add('mn-page-enter');});for(const v of views)observer.observe(v,{attributes:true,attributeFilter:['class']});
sync();apply();
}
if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',init,{once:true});else init();
})();