/* ME Notes — mustaqil moliya boshqaruvi. PDF darslaridan alohida. */
(function(root,factory){
  const api=factory();
  if(typeof module==='object'&&module.exports) module.exports=api;
  if(root) root.MEFinanceCore=api;
})(typeof window!=='undefined'?window:null,function(){
'use strict';
const VERSION=1,MAX=1000000000000,MAX_WORKSPACES=12;
const KINDS={personal:"Shaxsiy moliyam",family:"Oilaviy byudjet",business:"Biznes moliyam"};
const BASE={
 personal:{expense:["Oziq-ovqat","Transport","Bolalar","Uy-ro'zg'or","Kommunal","Sog'liq","Kiyim","Ta'lim","Dam olish","Qarz va majburiyatlar","Ehson","Investitsiya","Shaxsiy xarid","Sovg'a","Tug'ilgan kun","Biznes xarajati","Boshqa"],income:["Maosh","Qo'shimcha ish","Sovg'a","Boshqa"]},
 family:{expense:["Bozor","Kommunal","Bolalar","Uy-ro'zg'or","Transport","Sog'liq","Ta'lim","Boshqa"],income:["Maosh","Oilaviy kirim","Boshqa"]},
 business:{expense:["Tovar","Ijara","Ish haqi","Transport","Kommunal","Reklama","Boshqa"],income:["Savdo tushumi","Xizmat daromadi","Boshqa","Maosh"]}
};
const today=()=>new Intl.DateTimeFormat('sv-SE',{year:'numeric',month:'2-digit',day:'2-digit',timeZone:'Asia/Tashkent'}).format(new Date());
const id=()=>Date.now().toString(36)+'_'+Math.random().toString(36).slice(2,12);
const money=n=>Math.round(Number(n)||0).toLocaleString('ru-RU').replace(/\u00a0/g,' ')+' so‘m';
const cleanText=(s,len=160)=>String(s??'').trim().slice(0,len);
function amount(n){const value=Number(n);if(!Number.isSafeInteger(value)||value<1||value>MAX)throw Error("Summa 1 dan 1 trillion so‘mgacha butun son bo‘lsin.");return value;}
function validDay(s){if(typeof s!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(s))return false;const d=new Date(s+'T12:00:00Z');return !Number.isNaN(+d)&&d.toISOString().slice(0,10)===s;}
function validMonth(s){return typeof s==='string'&&/^\d{4}-(0[1-9]|1[0-2])$/.test(s);}
function fresh(){return {version:VERSION,active:null,workspaces:[]};}

// Har bir soha uchun kengaytiriladigan lug‘at. Bir xil parser Mini App va chatda ishlatiladi.
const KEYWORD_RULES={
 expense:[
  {categories:['Ehson'],words:["ehson","sadaqa","xayriya","zakot"]},
  {categories:['Investitsiya'],words:["investitsiya","jamg'arma","jamg'armaga"]},
  {categories:['Biznes xarajati'],words:["hosting","render","turso","reklama","ish quroli","ish uchun","biznes","material"]},
  {categories:["Tug'ilgan kun"],words:["tug'ilgan kun","tugilgan kun"]},
  {categories:["Sovg'a"],words:["sovg'a","sovga","hadya"]},
  {categories:['Shaxsiy xarid'],words:["kola","cola","fanta","shirinlik","shokolad","muzqaymoq"]},
  {categories:['Transport'],words:["taksi","taxi","yo'l","yo'lkira","yolkira","yul","avtobus","marshrutka","metro","benzin","dizel","zapravka","azs","avtoyuvish","parkovka","avtoservis","shina","yandex","indrive","transport","yo'lovchi","yonilg'i","yoqilg'i","chipta"]},
  {categories:['Qarz va majburiyatlar'],words:["qarz","kredit","kredit to'lovi","bank krediti","nasiya","nasiyaga","bo'lib to'lash","foiz to'lovi","qarzni yopish"]},
  {categories:['Bolalar'],words:["farzand","bolalar","bolaga","bog'cha","pampers","taglik","o'yinchoq","chaqaloq","maktab formasi","bolalar kiyimi"]},
  {categories:['Ta\'lim'],words:["o'qish","o'quv","maktab","kurs","kontrakt","kitob","daftar","repetitor","dars","ustoz","universitet","ta'lim","o'qituvchi"]},
  {categories:['Bozor','Oziq-ovqat'],words:["bozor","bozorlik","oziq ovqat","supermarket","market","magazin","do'kon","dukon","non","tuxum","go'sht","guruch","sabzi","kartoshka","meva","sabzavot","sut","shakar","tushlik","nonushta","kechki ovqat","restoran","kafe","osh","palov","kabob","somsa","burger","ichimlik","ovqat"]},
  {categories:['Kommunal'],words:["kommunal","elektr","svet","gaz","suv","internet","wifi","wi fi","telefon","mobil aloqa","tarif","beeline","ucell","uzmobile","mobiuz","chiqindi","axlat","issiq suv"]},
  {categories:['Sog\'liq'],words:["sog'liq","dori","apteka","dorixona","doktor","vrach","shifokor","poliklinika","shifoxona","kasalxona","analiz","tahlil","stomatolog","tish","ukol","davolanish","emlash"]},
  {categories:['Kiyim'],words:["kiyim","ko'ylak","kuylak","shim","futbolka","kurtka","krossovka","tufli","etik","poyabzal","ro'mol","sharf","kostyum","paypoq"]},
  {categories:["Uy-ro'zg'or"],words:["ro'zg'or","uy uchun","mebel","tozalash","sovun","kir yuvish","changyutgich","maishiy","remont","ta'mir","kir sovun","idish","xo'jalik"]},
  {categories:['Dam olish'],words:["dam olish","kino","sayohat","hordiq","teatr","park","o'yin","futbol","piknik","ekskursiya","to'y","sayr","attraksion"]},
  {categories:['Ish haqi'],words:["ish haqi","oylik","maosh","ishchi","xodim","hodim","brigada","usta haqi","ishchi puli"]},
  {categories:['Tovar'],words:["tovar","mahsulot","xomashyo","material","qadoq","quti","paket","ombor","sklad","mol olib","tovar olish","yetkazib beruvchi","zakupka"]},
  {categories:['Ijara'],words:["ijara","arenda","ofis ijarasi","do'kon ijarasi","bino ijarasi"]},
  {categories:['Reklama'],words:["reklama","target","targeting","ads","smm","blogger","banner","baner","promoushn","reklama posti"]}
 ],
 income:[
  {categories:['Maosh'],words:["oylik","maosh","avans","ish haqi","ish xaqi","ishdagi oylik","premiya","premia","premya","bonus","mukofot"]},
  {categories:["Sovg'a"],words:["sovg'a","sovga","hadya","bonus","mukofot","bayram puli"]},
  {categories:["Oilaviy kirim"],words:["oilaviy kirim","oilaviy daromad","erim","turmush o'rtog'im","nafaqa","pensiya","oilaviy yordam"]},
  {categories:["Savdo tushumi"],words:["savdo","sotuv","tushum","kassa","xaridor","terminal","sotildi","realizatsiya","naqd savdo"]},
  {categories:["Xizmat daromadi"],words:["xizmat","mijoz","usta","loyiha","konsultatsiya","shartnoma","buyurtma","zakaz","freelance","frilans"]},
  {categories:["Qo'shimcha ish"],words:["qo'shimcha","usta","freelance","frilans","buyurtma","zakaz","xizmat","yon ish","qurilish"]}
 ]
};
const CYRILLIC={а:'a',б:'b',в:'v',г:'g',д:'d',е:'e',ё:'yo',ж:'j',з:'z',и:'i',й:'y',к:'k',л:'l',м:'m',н:'n',о:'o',п:'p',р:'r',с:'s',т:'t',у:'u',ф:'f',х:'x',ц:'ts',ч:'ch',ш:'sh',щ:'sh',ъ:"'",ы:'i',ь:'',э:'e',ю:'yu',я:'ya',қ:'q',ғ:"g'",ҳ:'h',ў:"o'",і:'i'};
function normalizeKeyword(text){
 return String(text??'').toLowerCase()
  .replace(/[\u2018\u2019\u02bb\u02bc\u0060\u00b4\u201b\u201a\uFF07]/g,"'")
  .replace(/[а-яёқғҳўі]/g,c=>CYRILLIC[c]??c)
  .replace(/[^a-z0-9'\s]+/g,' ')
  .replace(/\s+/g,' ').trim();
}
const SUFFIXES=['ga','ka','qa','da','dan','ni','ning','lar','lari','larda','larga','lardan','larim','larimiz','im','imiz','si','sini','siga','sidan','dan','dagi','ga','gi','imga','imni','ga','da'];
function wordMatches(found,keyword){
 if(found===keyword)return true;
 return SUFFIXES.some(suffix=>found===keyword+suffix);
}
function keywordMatches(text,keyword){
 const words=normalizeKeyword(text).split(' ').filter(Boolean);
 const keys=normalizeKeyword(keyword).split(' ').filter(Boolean);
 if(!keys.length)return false;
 for(let i=0;i<=words.length-keys.length;i++){
  if(keys.every((key,j)=>j===keys.length-1?wordMatches(words[i+j],key):words[i+j]===key))return true;
 }
 return false;
}
function addKeyword(w,kind,category,word){
 if(!['income','expense'].includes(kind)||!w.categories[kind].includes(category))throw Error('Kategoriya noto‘g‘ri');
 const normalized=normalizeKeyword(word);
 if(normalized.length<2||normalized.length>48||!/^[a-z]/.test(normalized))throw Error('Kalit so‘z 2–48 ta harfdan iborat bo‘lsin');
 const dictionary=w.keywords??={income:{},expense:{}};
 dictionary[kind]??={};
 const entries=dictionary[kind][category]??=[];
 if(entries.length>=30)throw Error('Bitta kategoriya uchun ko‘pi bilan 30 ta kalit so‘z');
 for(const [cat,words] of Object.entries(dictionary[kind])){
  if(words.some(w=>normalizeKeyword(w)===normalized))throw Error(cat===category?'Bu kalit so‘z allaqachon bor':'Bu kalit so‘z boshqa kategoriyaga biriktirilgan');
 }
 entries.push(normalized);
 return normalized;
}
function removeKeyword(w,kind,category,word){
 const list=w.keywords?.[kind]?.[category];
 if(!list)throw Error('Kalit so‘z topilmadi');
 const normalized=normalizeKeyword(word);
 const pos=list.findIndex(k=>normalizeKeyword(k)===normalized);
 if(pos<0)throw Error('Kalit so‘z topilmadi');
 list.splice(pos,1);
}

function create(s,kind,name){
 if(!KINDS[kind])throw Error('Hisob turi noto‘g‘ri');
 if(s.workspaces.length>=MAX_WORKSPACES)throw Error('Ko‘pi bilan 12 ta hisob ochish mumkin');
 const w={id:id(),kind,name:cleanText(name,60)||KINDS[kind],allocation_enabled:kind==='personal',categories:JSON.parse(JSON.stringify(BASE[kind])),keywords:{income:{},expense:{}},transactions:[],budgets:{}};
 s.workspaces.push(w);s.active=w.id;return w;
}
function current(s){return s.workspaces.find(w=>w.id===s.active)||null;}
function setActive(s,workspaceId){if(!s.workspaces.some(w=>w.id===workspaceId))throw Error('Hisob topilmadi');s.active=workspaceId;}
// Qoidaga asoslangan (AI xarajatisiz) bir-xabar parser.
// Qiymat xabar boshida yoki oxirida bo‘lishi mumkin; xatoli raqam hech qachon saqlanmaydi.
function isSalaryNote(note){return /^(?:oylik|oyligim|maosh|maoshim|ish haqi|ish xaqi|ish haqim|avans|avansim|premiya|premia|premya|bonus|mukofot|ishdagi oylik|ishdagi mukofot)(?: (?:oldim|oldik|tushdi|keldi|berildi|olindi))?$/.test(normalizeKeyword(note));}
function parseFast(raw,workspaceKind){
 let input=String(raw??'').trim().replace(/\s+/g,' ');
 if(!input||input.length>260)return null;
 // An explicitly positive amount without a description is still income.
 if(/^\+\s*(?:\d{1,3}(?:[ .]\d{3})+|\d+)(?:[.,]\d{1,2})?\s*(?:ming|mln|million|k)?\s*(?:so‘m|soʻm|so'm|som)?$/i.test(input))input+=' Kirim';
 const numeric=String.raw`(?:\d{1,3}(?:[ .]\d{3})+|\d+)(?:[.,]\d{1,2})?`;
 const unit=String.raw`(?:ming|mln|million|millionta|k)`;
 const currency=String.raw`(?:so‘m|soʻm|so'm|som)`;
 const front=new RegExp('^([+-]?)\\s*('+numeric+')\\s*('+unit+')?\\s*(?:'+currency+')?\\s+(.+)$','i');
 const back=new RegExp('^(.+?)\\s+([+-]?)\\s*('+numeric+')\\s*('+unit+')?\\s*(?:'+currency+')?$','i');
 let match=front.exec(input), kind,number,scale,note,sign;
 if(match){
   sign=match[1];kind=sign==='+'?'income':'expense';number=match[2];scale=match[3];note=match[4];
 } else {
   match=back.exec(input);if(!match)return null;
   note=match[1];sign=match[2];kind=sign==='+'?'income':'expense';number=match[3];scale=match[4];
 }
 note=cleanText(note,160);
 if(workspaceKind==='personal'&&!sign&&isSalaryNote(note))kind='income';
 if(!note||/^[\d.,+\s-]+$/.test(note)||/^(ming|mln|million|millionta|k|so‘m|soʻm|so'm|som)$/i.test(note))return null;
 const normalized=number.replace(/(?<=\d)[ .](?=\d{3}(?:\D|$))/g,'');
 let n=Number(normalized.replace(',','.'));
 if(!Number.isFinite(n)||n<=0)return null;
 const factor=scale?/^mln|million/i.test(scale)?1000000:1000:1;
 const total=n*factor;
 // 25.5 so‘m emas, 25.5 ming = 25500 bo‘lishi mumkin.
 if(!Number.isSafeInteger(total)||total<1||total>MAX)return null;
 return {kind,amount:amount(total),note};
}
// Telegram ro‘yxati: har bir qator — bitta alohida operatsiya.
// Bittasi xato bo‘lsa, server birortasini ham bazaga kiritmaydi.
function parseList(raw,workspaceKind){
 const input=String(raw??'');
 if(!/[\r\n]/.test(input))return null;
 const lines=input.split(/\r?\n/).map(t=>t.trim()).filter(Boolean);
 if(lines.length>1&&/^(?:bugungi\s+)?(?:xarajat(?:lar(?:im)?)?|kirim(?:lar)?|ro['‘ʻ]yxat|royxat)(?:\s+(?:ro['‘ʻ]yxati|royxati))?\s*:?$/i.test(lines[0])){
  lines.shift();
 }
 if(!lines.length)return {items:[],errors:[{line:1,reason:'Ro‘yxat bo‘sh'}]};
 if(lines.length>20)return {items:[],errors:[{line:21,reason:'Bir xabarda eng ko‘pi 20 ta yozuv bo‘lsin'}]};
 if(input.length>3500)return {items:[],errors:[{line:1,reason:'Xabar juda uzun (3500 belgidan oshmasin)'}]};
 const items=[],errors=[];
 for(let i=0;i<lines.length;i++){
  const line=lines[i];
  const clean=line.replace(/^(?:[•●▪◦*]|[-–—]|\d{1,2}[.)-])\s+/u,'').trim();
  let parsed=null;
  try{parsed=parseFast(clean,workspaceKind);}catch(e){parsed=null;}
  if(!parsed)errors.push({line:i+1,reason:line.slice(0,100)});
  else items.push({...parsed,line:i+1});
 }
 return {items,errors};
}


/* Standard 1.0: read-only classification of existing ledger entries.
 * It never changes amounts, wallet routing, opening balances or savings. */
const STANDARD=Object.freeze({
 income:[
 ['salary','Asosiy ish',['Maosh'],['oylik','avans','maosh','premiya','premia','premya','bonus','mukofot','ish haqi','ish xaqi']],
 ['side','Qo‘shimcha ish',["Qo'shimcha ish",'Xizmat daromadi'],['kunlik ish','frilans','freelance','buyurtma','xizmat','usta haqi']],
 ['business','Tadbirkorlik',['Savdo tushumi'],['biznes foydasi','savdo foydasi','savdo tushumi']],
 ['passive','Passiv daromad',[],['ijara daromadi','dividend','omonat foizi','passiv daromad']],
 ['social','Ijtimoiy to‘lovlar',[],['pensiya','nafaqa','stipendiya']],
 ['gift','Beg‘araz tushum',["Sovg'a"],['sovg‘a','sovga','hadya','moddiy yordam']],
 ['other','Boshqa daromad',[],[]]
 ],
 expense:[
 ['food','Oziq-ovqat',['Oziq-ovqat','Bozor'],['bozorlik','bozor','oziq ovqat','non','un','yog‘','guruch','tuxum','go‘sht','sut','meva','sabzavot','shakar','shirinlik','kompot','konserva','makaron','qatiq','choy','kofe']],
 ['home','Uy-joy va kommunal',['Kommunal','Ijara'],['uy ijarasi','kommunal','elektr','svet','gaz','suv','isitish','chiqindi','uy ta’miri','ko‘mir','o‘tin']],
 ['household','Uy-ro‘zg‘or buyumlari',["Uy-ro'zg'or"],['kir kukuni','kir yuvish','idish','mebel','muzlatkich','sovutkich','changyutgich','konditsioner','kir mashina','tozalash vositasi']],
 ['clothing','Kiyim-kechak',['Kiyim'],['maktab formasi','kiyim','poyabzal','tufli','kurtka','etik','shim','paypoq','ko‘ylak','krossovka']],
 ['health','Salomatlik',["Sog'liq"],['dori','dorixona','apteka','doktor','shifokor','stomatolog','tahlil','davolanish','emlash']],
 ['transport','Transport',['Transport'],['taksi','taxi','benzin','zapravka','dizel','yoqilg‘i','yonilg‘i','avtobus','yo‘lkira','yolkira','yo‘l','metro','shina','avtoservis','moy almashtirish']],
 ['tech','Aloqa va texnologiya',[],['internet','telefon tarifi','mobil aloqa','wifi','beeline','ucell','uzmobile','mobiuz','telefon','smartfon','kompyuter','noutbuk','planshet','sim karta']],
 ['education','Ta’lim va rivojlanish',["Ta'lim"],['maktab sumkasi','daftar','kitob','bog‘cha','maktab','kontrakt','kurs','repetitor','o‘quv qurollari']],
 ['care','Shaxsiy parvarish',[],['sartarosh','shampun','atir','kosmetika','taglik','pampers','tish pastasi','dezodorant','gigiyena']],
 ['leisure','Dam olish va ko‘ngilochar',['Dam olish'],['kafe','restoran','kino','sayohat','gashtak','o‘yinchoq','o‘yin','piknik','choyxona']],
 ['occasion','Sovg‘a va marosimlar',["Sovg'a","Tug'ilgan kun"],['tug‘ilgan kun','tugilgan kun','sovg‘a','sovga','hadya','to‘y','marosim','bayram sovg‘asi']],
 ['charity','Ehson va yordam',['Ehson'],['ehson','sadaqa','zakot','xayriya']],
 ['financial','Moliyaviy va rasmiy xarajatlar',['Qarz va majburiyatlar'],['bank komissiyasi','kredit foizi','sug‘urta','soliq','jarima','hujjat']],
 ['other','Boshqa xarajatlar',[],[]]
 ]
});
// Versioned account IDs keep the standard independent of calendar dates.
function isStandardWorkspace(w){return !!w&&w.kind!=='business'&&String(w.id||'').startsWith('s1-');}
function newWorkspaceId(kind,uuid,enabled){return enabled&&kind!=='business'?'s1-'+uuid:uuid;}
function baseCategories(w){
 if(!isStandardWorkspace(w))return BASE[w.kind];
 const income=STANDARD.income.map(r=>r[1]),expense=STANDARD.expense.map(r=>r[1]);
 expense.splice(expense.length-1,0,'Investitsiya','Biznes xarajati');
 return {income,expense};
}
function fallbackCategory(categories,kind){return ['Boshqa',kind==='expense'?'Boshqa xarajatlar':'Boshqa daromad'].find(c=>categories[kind].includes(c))||categories[kind].filter(c=>c!=='Tasniflanmagan xarajat').at(-1);}
function standardMatch(kind,note){
 const matches=[];
 for(const [id,label,legacy,words] of STANDARD[kind]||[]){
  for(const word of words)if(keywordMatches(note,word))matches.push({id,label,legacy,score:normalizeKeyword(word).split(' ').length});
 }
 if(!matches.length)return null;
 // Explicit gift/charity intent wins over the item purchased; specific phrases win over single words.
 const priority={charity:4,occasion:3,clothing:2,education:1};
 matches.sort((a,b)=>(Number(['charity','occasion'].includes(b.id))-Number(['charity','occasion'].includes(a.id)))||b.score-a.score||(priority[b.id]||0)-(priority[a.id]||0));
 const best=matches[0],second=matches.find(m=>m.id!==best.id);
 if(second&&best.score===second.score&&!['charity','occasion'].includes(best.id)&&!(priority[best.id]>priority[second.id]))return null;
 return best;
}
function standardCategory(kind,category,note,workspaceKind='personal',canonical=false){
 const rows=STANDARD[kind];if(!rows)throw Error('Operatsiya turi noto‘g‘ri');
 if(workspaceKind==='business')return {id:'business:'+String(category),label:String(category),uncertain:false};
 const named=rows.find(r=>normalizeKeyword(r[1])===normalizeKeyword(category)||r[2].some(x=>normalizeKeyword(x)===normalizeKeyword(category)));
 // Historical ambiguous categories may be refined for reporting only; explicit user category is respected.
 const ambiguous=kind==='expense'?["Bolalar","Shaxsiy xarid","Kommunal","Oziq-ovqat","Bozor","Uy-ro'zg'or","Boshqa"]:["Boshqa","Oilaviy kirim"];
 const isBroad=ambiguous.some(x=>normalizeKeyword(x)===normalizeKeyword(category));
 if(named&&(canonical||!isBroad))return {id:named[0],label:named[1],uncertain:false};
 const match=isBroad?standardMatch(kind,note):null;
 if(match)return {id:match.id,label:match.label,uncertain:false};
 if(named)return {id:named[0],label:named[1],uncertain:isBroad};
 return {id:'other',label:rows.at(-1)[1],uncertain:true};
}
function standardReport(items,workspaceKind,canonical=false){
 const result={income:[],expense:[],uncertain:0,excluded:0};
 const maps={income:new Map(),expense:new Map()};
 for(const t of items||[]){
  if(!maps[t.kind]||!Number.isSafeInteger(t.amount)||t.amount<=0)continue;
  // Investments and explicit debt principal are not consumption; historical mixed debt rows need review.
  if(t.kind==='expense'&&["Investitsiya","Biznes xarajati"].includes(t.category)&&workspaceKind!=='business'){
   const id='separate:'+t.category;const old=maps.expense.get(id)||{id,label:t.category+' (alohida)',amount:0};old.amount+=t.amount;maps.expense.set(id,old);continue;
  }
  const s=standardCategory(t.kind,t.category,t.note,workspaceKind,canonical),old=maps[t.kind].get(s.id)||{id:s.id,label:s.label,amount:0};
  old.amount+=t.amount;maps[t.kind].set(s.id,old);if(s.uncertain)result.uncertain++;
 }
 for(const k of ['income','expense'])result[k]=[...maps[k].values()].sort((a,b)=>b.amount-a.amount);
 return result;
}
// Planning never changes the ledger, and missing months are never assumed to be zero.
function goalSchedule(target,saved,deadline,month){
 if(!Number.isSafeInteger(target)||target<=0||!Number.isSafeInteger(saved)||saved<0||!validMonth(deadline)||!validMonth(month))return null;
 const serial=m=>Number(m.slice(0,4))*12+Number(m.slice(5));
 const remaining=Math.max(0,target-saved),months=Math.max(1,serial(deadline)-serial(month)+1);
 return {remaining,months,monthly:Math.ceil(remaining/months),overdue:deadline<month};
}
// Separate planned earmarks from actual deposits, expenses and wallet balances.
function goalWalletPlan(goals,strategy,wallets,month){
 const eligible=new Map((wallets||[]).filter(b=>b.id!=='qarz').map(b=>[b.id,b]));
 const rows=[],groups=new Map();
 for(const g of goals||[]){
  const schedule=goalSchedule(g.target,g.saved,strategy?.deadlines?.[g.name],month);
  if(!schedule||!schedule.remaining)continue;
  const id=strategy?.goalSources?.[g.name],wallet=eligible.get(id);
  rows.push({name:g.name,...schedule,source:wallet?.id||null,label:wallet?.label||null});
  if(!wallet)continue;
  const group=groups.get(id)||{id,label:wallet.label,planned:Number(wallet.planned)||0,required:0};
  group.required+=schedule.monthly;groups.set(id,group);
 }
 return {rows,groups:[...groups.values()].map(g=>({...g,freePlan:Math.max(0,g.planned-g.required),shortfall:Math.max(0,g.required-g.planned)})),unassigned:rows.filter(r=>!r.source).reduce((n,r)=>n+r.monthly,0)};
}
// Earmarks are subsets of the existing wallet plan, not extra cash.
function reserveEarmarks(goals,strategy,wallets,month){
 const gp=goalWalletPlan(goals,strategy,wallets,month),out=[];
 if(!strategy?.budget80||!validMonth(strategy.month)||strategy.month>month)return out;
 for(const b of wallets||[]){
  if(b.id==='qarz')continue;
  const settings=strategy.smallReserves?.[b.id]||{},goal=gp.groups.find(g=>g.id===b.id)?.required||0;
  const spend=Math.max(Number(b.paid)||0,Number(b.expense)||0,b.id==='rozgor'?Number(strategy.essential)||0:0);
  const available=Math.max(0,Number(b.planned||0)-spend-goal);
  const smallTarget=Math.max(0,Number(settings.monthly)||0),small=Math.min(available,smallTarget);
  const extraTarget=strategy.extraMonth===month?Math.max(0,Number(strategy.extraReserve?.[b.id])||0):0;
  const extra=Math.min(extraTarget,available-small);
  if(smallTarget||settings.saved||extraTarget)out.push({id:b.id,label:b.label,smallTarget,small,smallSaved:Number(settings.saved)||0,extraTarget,extra,freePlan:available-small-extra});
 }
 return out;
}
function mentorCheckpoint(ledger,days){
 if(![7,15,30].includes(days)||!ledger?.plan)return null;
 if(days===30&&!ledger.closed_at)return null;
 const rows=(ledger.transactions||[]).filter(t=>days===30||Number(t.date.slice(8,10))<=days);
 const activity=new Set(rows.filter(t=>t.kind==='expense').map(t=>t.date)).size;
 if(activity<(days===7?4:days===15?8:15))return null;
 const income=rows.filter(t=>t.kind==='income').reduce((n,t)=>n+Number(t.amount),0);
 const expense=rows.filter(t=>t.kind==='expense').reduce((n,t)=>n+Number(t.amount),0);
 if(!income)return null;
 const p=ledger.plan,r=p.reservePlan;
 const lines=[];
 if(days===30){lines.push('Yopilgan oy: kirim '+money(income)+', chiqim '+money(expense)+'.');if(r?.needsReview)lines.push('Keyingi oy zaxira va zaruriy xarajatlar rejasini tekshiring.');}
 else{
  const household=Number(p.rozgor)||0,spent=Number(p.walletUsage?.rozgor?.spent)||0;
  if(household>0&&spent/household>days/30)lines.push('Ro‘zg‘or rejasining '+Math.round(spent/household*100)+'% i sarflangan. Oy oxirigacha yetishini tekshiring.');
  if(r?.needsReview)lines.push('Zaruriy xarajatlar va yostiqcha rejasini qayta ko‘rib chiqing.');
  if(!lines.length)lines.push('Yozilgan xarajatlar bo‘yicha oylik rejani kuzatishda davom eting.');
 }
 return '💡 ME Mentor · '+(days===30?'Oy yakuni':days+' kunlik kuzatuv')+'\n'+lines.join('\n')+'\nFaqat kiritilgan yozuvlar asosida.';
}
function periodTotals(rows,year){
 if(!/^\d{4}$/.test(String(year)))return null;
 const map=new Map((rows||[]).filter(r=>validMonth(r.month)&&r.month.slice(0,4)===String(year)&&(r.closed_at||Number(r.count)>0)&&Number.isSafeInteger(r.income)&&r.income>=0&&Number.isSafeInteger(r.expense)&&r.expense>=0).map(r=>[Number(r.month.slice(5)),r]));
 const groups=[['Qish',[1,2,12]],['Bahor',[3,4,5]],['Yoz',[6,7,8]],['Kuz',[9,10,11]],['Yil',[1,2,3,4,5,6,7,8,9,10,11,12]]];
 return groups.map(([label,months])=>{const known=months.map(m=>map.get(m)).filter(Boolean);return {label,known:known.length,closed:known.filter(r=>r.closed_at).length,total:months.length,income:known.reduce((s,r)=>s+r.income,0),expense:known.reduce((s,r)=>s+r.expense,0)};});
}
function auditCandidates(items){
 const found=[];
 for(const x of items||[]){
  if(x.kind!=='expense'||!Number.isSafeInteger(x.amount)||x.amount<=0)continue;
  const note=normalizeKeyword(x.note);
  if(/\b(?:ortiqcha to'lov|jarima|penya|bank komissiyasi|kredit foizi|qarz foizi|rassrochka ustamasi|nasiya ustamasi)\b/.test(note))found.push({id:x.id,note:x.note,amount:x.amount});
 }
 return found;
}
function protectionCalc(type,v){
 if(!Array.isArray(v)||!v.every(n=>Number.isFinite(n)&&n>=0))return null;
 const [a,b,c,d,e]=v;let value;
 if(type==='installment'&&v.length===5&&a>0&&Number.isInteger(c)&&c>0){const total=b*c+d+e;value={total,extra:total-a,percent:(total-a)/a*100};}
 if(type==='cpw'&&v.length===4&&d>0&&Number.isInteger(d)&&c<=a+b)value={perUse:(a+b-c)/d};
 if(type==='unit'&&v.length===2&&b>0)value={perUnit:a/b};
 if(type==='goal'&&v.length===3&&Number.isInteger(c)&&c>0)value={monthly:Math.ceil(Math.max(0,a-b)/c)};
 if(type==='reserve'&&v.length===3&&b>0&&c>0)value={months:a/b,target:b*c,missing:Math.max(0,b*c-a)};
 if(type==='audit'&&v.length===2&&b>0)value={percent:a/b*100,annualScenario:a*12};
 if(type==='cash3'&&v.length===2&&a>0)value={target:a*3,missing:Math.max(0,a*3-b),passes:b>=a*3};
 return value&&Object.values(value).every(x=>typeof x==='boolean'||Number.isFinite(x))?value:null;
}

function categoryFor(w,kind,note,{legacyOnly=false}={}){
 if(!['income','expense'].includes(kind))throw Error('Operatsiya turi noto‘g‘ri');
 const value=normalizeKeyword(note);
 if(!value)return fallbackCategory(w.categories,kind);
 // Har bir hisobga maxsus qo‘shilgan kalit so‘z birinchi o‘rinda turadi.
 for(const category of w.categories[kind]){
  const custom=w.keywords?.[kind]?.[category]||[];
  if(custom.some(word=>keywordMatches(value,word)))return category;
 }
 if(!legacyOnly&&w.kind!=='business'&&w.categories[kind].includes(STANDARD[kind].at(-1)[1])){
  if(kind==='income'&&isSalaryNote(value))return STANDARD.income[0][1];
  if(kind==='expense'){
   if(['investitsiya','jamg‘armaga'].some(x=>keywordMatches(value,x))&&w.categories.expense.includes('Investitsiya'))return 'Investitsiya';
   if(['ish quroli','ish uchun','biznes xarajati','hosting','render','turso','reklama'].some(x=>keywordMatches(value,x))&&w.categories.expense.includes('Biznes xarajati'))return 'Biznes xarajati';
  }
  const match=standardMatch(kind,value);
  return match&&w.categories[kind].includes(match.label)?match.label:fallbackCategory(w.categories,kind);
 }
 for(const rule of KEYWORD_RULES[kind]){
  if(rule.words.some(word=>keywordMatches(value,word))){
   const category=rule.categories.find(cat=>w.categories[kind].includes(cat));
   if(category)return category;
  }
 }
 const standard=legacyOnly?null:standardMatch(kind,note);
 if(standard){
  const legacyFallback={care:'Shaxsiy xarid',tech:'Kommunal',financial:'Qarz va majburiyatlar',social:'Oilaviy kirim'};
  const candidate=[...standard.legacy,legacyFallback[standard.id]].find(cat=>w.categories[kind].includes(cat));
  if(candidate)return candidate;
 }
 return fallbackCategory(w.categories,kind);
}
// ME Notes oylik taqsimot (foizlar testdan o‘tganicha tasdiqlangan).
// Maosh real daromad sifatida bitta yozuv; bu summalar yangi xarajat EMAS.
const SALARY_RATES=Object.freeze({ehson:250,kelajak:1000,oyin:1000,rozgor:4500,biznes:5500});
const HOUSEHOLD_WEIGHTS=Object.freeze({"Oziq-ovqat":35,"Transport":15,"Uy-ro'zg'or":10,"Kommunal":15,"Sog'liq":10,"Kiyim":5,"Ta'lim":5,"Boshqa":5});
const SALARY_BUCKETS=[['ehson','Ehson'],['kelajak','Kelajak'],['oyin','O‘yin-kulgi'],['rozgor','Ro‘zg‘or'],['biznes','Biznes']];
function splitSalary(value){
 const salary=amount(value);
 const ehson=Math.round(salary*SALARY_RATES.ehson/10000);
 const base=salary-ehson;
 const kelajak=Math.round(base*SALARY_RATES.kelajak/10000);
 const oyin=Math.round(base*SALARY_RATES.oyin/10000);
 const remainder=salary-ehson-kelajak-oyin;
 const rozgor=Math.round(remainder*SALARY_RATES.rozgor/10000);
 const biznes=remainder-rozgor;
 return {salary,ehson,kelajak,oyin,rozgor,biznes};
}
// Har hisobning o‘z yoqish/o‘chirish parametri. Eski hisoblar uchun
// shaxsiy=yoqilgan, oilaviy/biznes=o‘chiq; hech qanday real pul ko‘chirilmaydi.
function allocationEnabled(w){
 return w.allocation_enabled===undefined ? w.kind==='personal' : w.allocation_enabled===true;
}
function salaryIncome(t){return t.kind==='income';}
function defaultAllocationRules(){
 return {buckets:[{id:'ehson',label:'Ehson',bps:250},{id:'kelajak',label:'Kelajak',bps:975},{id:'oyin',label:'O‘yin-kulgi',bps:975},{id:'rozgor',label:'Ro‘zg‘or',bps:3510},{id:'biznes',label:'Biznes',bps:4290}],savings:'kelajak',mapping:{}};
}
function validateAllocationRules(raw){
 if(!raw||!Array.isArray(raw.buckets)||raw.buckets.length<1||raw.buckets.length>12)throw Error('1–12 ta bo‘lim kiriting');
 const ids=new Set(),labels=new Set();
 const buckets=raw.buckets.map(b=>{
  const id=String(b?.id||''),label=String(b?.label||'').trim(),bps=b?.bps;
  if(!/^(ehson|kelajak|oyin|rozgor|biznes|custom_[a-z0-9]{1,24})$/.test(id)||ids.has(id)||!label||label.length>40||labels.has(label.toLowerCase())||!Number.isInteger(bps)||bps<0||bps>10000)throw Error('Bo‘lim nomi yoki foizi noto‘g‘ri');
  ids.add(id);labels.add(label.toLowerCase());return {id,label,bps};
 });
 if(buckets.reduce((s,b)=>s+b.bps,0)!==10000)throw Error('Foizlar jami 100% bo‘lishi kerak');
 const savings=raw.savings===null?null:String(raw.savings||'');
 if(savings!==null&&!ids.has(savings))throw Error('Jamg‘arma bo‘limini tanlang');
 const mapping=Object.create(null);
 if(raw.mapping&&typeof raw.mapping==='object'&&!Array.isArray(raw.mapping)){
  for(const [cat,id] of Object.entries(raw.mapping)){
   if(!cat||cat.length>80||!ids.has(id)||Object.keys(mapping).length>=150)throw Error('Kategoriya taqsimoti noto‘g‘ri');
   mapping[cat]=id;
  }
 }
 return {buckets,savings,mapping};
}
function allocationBucket(w,t,rules){
 const mapped=rules.mapping[t.category];if(mapped)return mapped;
 const legacy=expenseBucket(t,w);
 return rules.buckets.some(b=>b.id===legacy)?legacy:(rules.buckets.find(b=>b.id==='rozgor')||rules.buckets[0]).id;
}
// Debt schedules are fixed at confirmation; income changes only the funded amount.
// Explicit debt sentences are routed outside ordinary income/expense parsing.
function parseDebtQuick(raw){
 const input=String(raw??'').trim().replace(/[‘’ʻʼ]/g,"'");
 if(/[\r\n]/.test(input))return input.split(/\r?\n/).some(line=>parseDebtQuick(line))?{invalid:true}:null;
 const s=input.replace(/\s+/g,' ').replace(/[.!]+$/,'').trim();
 const receive="(?:oldim|ollim|oldm|ol dim|olib turdim|olib oldim)";
 const repay="(?:qaytardim|qaytardm|qaytarib berdim|qaytarib yubordim|to'ladim|toladim|to'lab berdim|tolab berdim|yopdim|uzdim|qopladim|berdim|berdm|berib yubordim|o'tkazdim|otkazdim)";
 const verb="(?:"+receive+"|"+repay+")";
 const debtWord="qarz(?:ni|im(?:ni)?|ini|ga)?";
 const sum="(?:\\d{1,3}(?:[ .]\\d{3})+|\\d+)(?:[.,]\\d{1,2})?\\s*(?:ming|mln|million|k)?";
 const currency="(?:\\s*(?:so'?m|som))?";
 const explicit=new RegExp("\\b"+debtWord+"\\s+"+verb+"$","i").test(s);
 const marker=explicit?debtWord:"(?:pul(?:ni)?)?";
 const pattern="\\s+"+marker+"\\s*("+verb+")$";
 let m=s.match(new RegExp("^(.+?)\\s+("+sum+")"+currency+pattern,"i")),person,amountText,actionWord;
 if(m){person=m[1];amountText=m[2];actionWord=m[3];}
 else{
  m=s.match(new RegExp("^("+sum+")"+currency+"\\s+(.+?)"+pattern,"i"));
  if(m){person=m[2];amountText=m[1];actionWord=m[3];}
 }
 if(!m)return explicit?{invalid:true}:null;
 const borrowing=new RegExp("^"+receive+"$","i").test(actionWord);
 const suffix=borrowing?/dan$/i:/(?:ga|ka|qa)$/i;
 if(!explicit&&!suffix.test(person))return null;
 const name=person.trim().replace(suffix,'').trim();
 if(!name||name.length>80||!/^[\p{L}][\p{L}\p{M} .'-]*$/u.test(name))return explicit?{invalid:true}:null;
 if(!explicit){
  // Without the word 'qarz', only a person-like source/recipient is a debt candidate.
  // A source of wages, goods, services, a bank, or a purpose is not a creditor name.
  const blocked=/^(?:ish|ishxona|ishxona[mn]|korxona|firma|kompaniya|oylik|maosh|avans|bonus|premiya|mukofot|daromad|sovg'a|sovga|ehson|do'kon|dokon|magazin|market|bozor|bank|kassa|karta|kartam|hisob|terminal|bankomat|taksi|avtobus|metro|transport|internet|telefon|kommunal|gaz|svet|elektr|suv|ijara|maktab|bog'cha|bogcha|aptek[a]|dorixona|shifoxona|dori|ovqat|tushlik|non|kiyim|benzin|zapravka|ustaxon[a]|material|xizmat|mijoz|xaridor|savdo|sotuv|hamyon|biznes|ro'zg'or|rozgor|uchun|haq|haqi)$/i;
  const parts=name.split(/\s+/);
  if(parts.length>2||parts.some(x=>blocked.test(x)))return null;
 }
 // "Qarz berdim" is a loan to somebody, not a repayment of my debt.
 // Do not silently put receivables into the liabilities ledger.
 if(explicit&&!borrowing&&/\bqarz(?:ga)?\s+(?:berdim|berdm|berib yubordim)$/i.test(s))return {invalid:true};
 const a=parseFast(amountText.trim()+' qarz');
 if(!a)return {invalid:true};
 return {action:borrowing?'debt_create':'debt_payment',name,amount:a.amount,...(!explicit?{implicit:true}:{})};
}
// Recognize old ordinary expense notes without guessing who received the money.
function debtFromExpense(note,amount){
 if(!Number.isSafeInteger(amount)||amount<1)return null;
 const s=String(note||'').trim().replace(/[‘’ʻʼ]/g,"'");
 const m=s.match(/^(.+?)\s+qarz(?:ni|im(?:ni)?|ini)?\s+(qaytardim|to'ladim|toladim|yopdim)$/i);
 if(!m)return null;
 const parsed=parseDebtQuick(m[1]+' '+amount+' qarz '+m[2]);
 return parsed&&!parsed.invalid&&parsed.action==='debt_payment'?parsed:null;
}
function debtNameMatches(name,stored){
 const key=x=>String(x).trim().toLowerCase().replace(/[‘’ʻʼ]/g,"'").replace(/\s+/g,' ');
 const a=key(name),b=key(stored);
 return !!a&&(a===b||b===a+'dan'||b===a+'ga'||b===a+'ka'||b===a+'qa');
}
// Keep original loan IDs and repayment schedules; allocate oldest outstanding loans first.
function debtPaymentPlan(rows,name,amount){
 if(!Number.isSafeInteger(amount)||amount<1)throw Error('Qarz to‘lovi summasi noto‘g‘ri');
 const matches=(rows||[]).filter(d=>d.debt_kind!=='bank'&&debtNameMatches(name,d.name))
  .map(d=>({...d,remaining:Math.max(0,Number(d.principal)-Number(d.paid_before||0)-Number(d.paid_month||0))}))
  .filter(d=>d.remaining>0).sort((a,b)=>String(a.start_month).localeCompare(String(b.start_month))||String(a.id).localeCompare(String(b.id)));
 const total=matches.reduce((s,d)=>s+d.remaining,0);
 if(!matches.length)throw Error('Faol qarz topilmadi: '+name+'. Byudjet → Qarzdorlik bo‘limini tekshiring.');
 if(amount>total)throw Error('To‘lov qarz qoldig‘idan katta: '+money(total));
 let left=amount;const payments=[];
 for(const d of matches){if(!left)break;const value=Math.min(left,d.remaining);payments.push({debt_id:d.id,amount:value});left-=value;}
 return {payments,remaining:total-amount};
}
function bankImportDraft(raw,current){
 const lines=String(raw||'').trim().split(/\r?\n/).map(s=>s.trim()).filter(Boolean);
 const header=lines[0]||'';
 if(!/^\/?kreditlar?\b/i.test(header)&&!lines.some(l=>(l.match(/\|/g)||[]).length>=2))return null;
 const match=header.match(/^\/?kreditlar?\s*(\d{4}-(?:0[1-9]|1[0-2])|keyingi oy|joriy oy)?\s*(TASDIQ)?$/i);
 if(!match)throw Error('Birinchi qator: Kreditlar keyingi oy yoki Kreditlar 2027-01');
 const [y,m]=current.split('-').map(Number),next=(m===12?y+1:y)+'-'+String(m===12?1:m+1).padStart(2,'0');
 const period=(match[1]||'joriy oy').toLowerCase(),month=period==='keyingi oy'?next:period==='joriy oy'?current:period;
 if(![current,next].includes(month)||lines.length<2||lines.length>21)throw Error('Joriy yoki keyingi oy va 1–20 ta kredit kiriting.');
 const names=new Set();
 const number=s=>/^\d+(?:[ \u00a0\u202f]\d{3})*$/.test(s||'')?Number(s.replace(/\s/g,'')):NaN;
 const rows=lines.slice(1).map((l,i)=>{
  let name,amount,monthly,months,day=null;
  if(l.includes('|')){
   const p=l.split('|').map(s=>s.trim());if(p.length<4||p.length>5)throw Error((i+1)+'-kredit ustunlarini tekshiring.');
   [name]=p;amount=number(p[1]);monthly=number(p[2]);months=number(p[3]);day=p[4]?number(p[4]):null;
  }else{
   const p=l.match(/^(.+?):\s*([\d \u00a0\u202f]+?)\s*(?:x|×|\*)\s*(\d+)\s*(?:oy)?$/i);
   if(!p)throw Error((i+1)+'-kredit: masalan, Bank A: 250000 x 6');
   name=p[1].trim();monthly=number(p[2]);months=number(p[3]);amount=monthly*months;
  }
  if(!name||name.length>80||names.has(name.toLowerCase())||!Number.isSafeInteger(amount)||amount<1||amount>1e12||!Number.isSafeInteger(monthly)||monthly<1||monthly>amount||!Number.isInteger(months)||months<1||months>120||monthly*months<amount||monthly*(months-1)>=amount||(day!==null&&(!Number.isInteger(day)||day<1||day>31)))throw Error((i+1)+'-kredit: nom, summa, muddat yoki kun noto‘g‘ri.');
  names.add(name.toLowerCase());return {name,amount,monthly,months,day};
 });
 return {month,confirmed:!!match[2],rows,total:rows.reduce((s,r)=>s+r.amount,0),monthly:rows.reduce((s,r)=>s+r.monthly,0),text:'/kreditlar '+month+' TASDIQ\n'+rows.map(r=>[r.name,r.amount,r.monthly,r.months,...(r.day===null?[]:[r.day])].join(' | ')).join('\n')};
}
function debtMonths(principal,available){
 if(!Number.isSafeInteger(principal)||principal<1)throw Error('Qarz summasi noto‘g‘ri');
 const capacity=Math.floor(Math.max(0,Number(available)||0)*0.25);
 return {months:capacity?Math.min(24,Math.max(1,Math.ceil(principal/capacity))):24,capacity};
}
// Closing is cash movement only, not principal, contractual waiver or plan.
function cashBalance(opening,income,expense,received=0,paid=0){
 if(!Number.isSafeInteger(opening)||![income,expense,received,paid].every(v=>Number.isSafeInteger(v)&&v>=0))return null;
 const available=opening+income+received,closing=available-expense-paid;
 return Number.isSafeInteger(available)&&Number.isSafeInteger(closing)?closing:null;
}
function debtRemaining(d){return Math.max(0,Number(d.principal)-Number(d.paid_before||0)-Number(d.paid_month||0)-Number(d.waived_before||0)-Number(d.waived_month||0));}
function debtCash(rows,month){return (rows||[]).reduce((s,d)=>({received:s.received+(d.start_month===month&&(!d.debt_kind||d.debt_kind==='new')?Number(d.principal):0),paid:s.paid+Number(d.paid_month||0)}),{received:0,paid:0});}
function debtMonth(rows,month){
 const idx=m=>Number(m.slice(0,4))*12+Number(m.slice(5,7));
 const active=[];
 for(const d of rows||[]){
  if(d.start_month>month)continue;
  const age=idx(month)-idx(d.start_month)+1;
  const prior=Number(d.paid_before||0)+Number(d.waived_before||0),paid=Number(d.paid_month||0),waived=Number(d.waived_month||0);
  if(prior>=d.principal)continue;
  const scheduled=Math.min(d.principal,(Number(d.monthly_due)||Math.ceil(d.principal/d.months))*age);
  const due=Math.max(0,scheduled-prior-waived);
  active.push({...d,due,paid,outstanding:Math.max(0,due-paid),remaining:Math.max(0,d.principal-prior-paid-waived)});
 }
 return {active,due:active.reduce((s,d)=>s+Math.max(d.due,d.paid),0),paid:active.reduce((s,d)=>s+d.paid,0),outstanding:active.reduce((s,d)=>s+d.outstanding,0)};
}
function reserveDebt(parts,w,month){
 const debt=debtMonth(w.debts,month);
 if(!debt.active.length)return null;
 const eligible=parts.filter(b=>!['ehson','kelajak','oyin'].includes(b.id));
 const available=eligible.reduce((s,b)=>s+b.value,0);
 const funded=Math.min(available,Math.max(debt.due,debt.paid));
 const left=available-funded;
 let assigned=0;
 const scaled=eligible.map(b=>({b,exact:available?left*b.value/available:0}));
 for(const x of scaled){x.b.value=Math.floor(x.exact);assigned+=x.b.value;}
 for(const x of scaled.sort((a,b)=>(b.exact-Math.floor(b.exact))-(a.exact-Math.floor(a.exact))))if(assigned<left){x.b.value++;assigned++;}
 return {...debt,funded,shortfall:Math.max(0,debt.outstanding-Math.max(0,funded-debt.paid))};
}
function attachDebt(plan,debt){
 if(!debt)return plan;
 const i=plan.buckets.findIndex(([id])=>!['ehson','kelajak','oyin'].includes(id));
 plan.buckets=[...plan.buckets];
 plan.buckets.splice(i<0?plan.buckets.length:i,0,['qarz','Qarzdorlik']);
 plan.qarz=debt.funded;plan.debt=debt;
 plan.walletUsage.qarz={spent:debt.paid,remaining:debt.funded-debt.paid};
 return plan;
}
function customAllocation(w,month,incomes){
 const rules=validateAllocationRules(w.allocation_rules),salary=incomes.reduce((s,t)=>s+t.amount,0);
 const parts=rules.buckets.map((b,i)=>{const n=salary*b.bps/10000;return {...b,i,value:Math.floor(n),fraction:n-Math.floor(n)};});
 let remainder=salary-parts.reduce((s,b)=>s+b.value,0);
 for(const b of [...parts].sort((a,b)=>b.fraction-a.fraction||a.i-b.i)){if(remainder>0){b.value++;remainder--;}}
 const plan={salary,month,sourceCount:incomes.length,targets:Object.create(null),walletUsage:Object.create(null),buckets:rules.buckets.map(b=>[b.id,b.label]),savingsKey:rules.savings,hardShortfall:0,leisureShortfall:0,unallocatedHousehold:0};
 const debt=reserveDebt(parts,w,month);
 const hard=w.budgets?.[month]||{};
 for(const b of parts){
  plan[b.id]=b.value;
  const spent=w.transactions.filter(t=>t.kind==='expense'&&t.date.slice(0,7)===month&&allocationBucket(w,t,rules)===b.id).reduce((s,t)=>s+t.amount,0);
  plan.walletUsage[b.id]={spent,remaining:b.value-spent};
  const cats=w.categories.expense.filter(category=>allocationBucket(w,{category,note:''},rules)===b.id);
  const fixed=cats.filter(cat=>Number(hard[cat])>0),flex=cats.filter(cat=>!fixed.includes(cat));
  const fixedSum=fixed.reduce((s,cat)=>s+Number(hard[cat]),0),available=Math.max(0,b.value-fixedSum);
  plan.hardShortfall+=Math.max(0,fixedSum-b.value);
  fixed.forEach(cat=>plan.targets[cat]={limit:Number(hard[cat]),mode:'fixed',bucket:b.id});
  flex.forEach((cat,i)=>plan.targets[cat]={limit:Math.floor(available/flex.length)+(i<available%flex.length?1:0),mode:'auto',bucket:b.id});
 }
 return attachDebt(plan,debt);
}
function expenseBucket(t,w){
 const map=cat=>['Ehson','Ehson va yordam'].includes(cat)?'ehson':cat==='Investitsiya'?'kelajak':cat==='Biznes xarajati'?'biznes':["Dam olish","Shaxsiy xarid","Sovg'a","Tug'ilgan kun","Dam olish va ko‘ngilochar","Sovg‘a va marosimlar"].includes(cat)?'oyin':null;
 const direct=map(t.category);if(direct)return direct;
 // Legacy rows are not rewritten. Infer only from older broad categories in personal accounts.
 if(w?.kind==='personal'&&['Boshqa','Oziq-ovqat','Uy-ro\'zg\'or'].includes(t.category)){
  const inferred=categoryFor({kind:'personal',categories:BASE.personal,keywords:{income:{},expense:{}}},'expense',t.note,{legacyOnly:true});
  const bucket=map(inferred);if(bucket)return bucket;
 }
 return w?.kind==='business'?'biznes':'rozgor';
}
// Wallet history uses the allocation rules effective in each recorded month.
// Confirmed savings are a separate series, not an additional expense.
function walletBucket(w,t){
 const rules=w.allocation_rules?validateAllocationRules(w.allocation_rules):null;
 return rules?allocationBucket(w,t,rules):expenseBucket(t,w);
}
function walletMonth(w,month,confirmed=0){
 const plan=salaryAllocation(w,month),rules=w.allocation_rules?validateAllocationRules(w.allocation_rules):defaultAllocationRules();
 const result=rules.buckets.map(b=>({id:b.id,label:b.label,planned:plan?Number(plan[b.id]||0):0,expense:0,confirmed:0,month}));
 const byId=new Map(result.map(b=>[b.id,b]));
 for(const t of w.transactions||[]){
  if(t.kind!=='expense'||t.date.slice(0,7)!==month)continue;
  const b=byId.get(walletBucket(w,t));if(b)b.expense+=Number(t.amount);
 }
 if(rules.savings&&byId.has(rules.savings))byId.get(rules.savings).confirmed=Number(confirmed)||0;
 const debt=debtMonth(w.debts,month);
 if(debt.active.length){const i=result.findIndex(b=>!['ehson','kelajak','oyin'].includes(b.id));result.splice(i<0?result.length:i,0,{id:'qarz',label:'Qarzdorlik',planned:plan?.qarz||0,expense:debt.paid,confirmed:0,month});}
 return result.map(b=>({...b,savings:b.id===rules.savings,paid:b.id===rules.savings?b.confirmed:b.expense,remaining:b.planned-(b.id===rules.savings?b.confirmed:b.expense)}));
}
function walletHistory(w,selected,transactions,ruleRows,confirmationRows){
 const months=new Map(), confirmations=new Map(confirmationRows.map(r=>[String(r.month),Number(r.amount)]));
 for(const t of transactions){const m=t.date.slice(0,7);if(m>selected)continue;if(!months.has(m))months.set(m,[]);months.get(m).push(t);}
 for(const m of confirmations.keys())if(m<=selected&&!months.has(m))months.set(m,[]);
 const rules=[...ruleRows].sort((a,b)=>String(a.month).localeCompare(String(b.month)));
 const out=Object.create(null);
 for(const [month,rows] of [...months.entries()].sort((a,b)=>a[0].localeCompare(b[0]))){
  const rule=rules.filter(r=>r.month<=month).at(-1)?.rules||null;
  const shadow={...w,allocation_rules:rule,transactions:rows,budgets:{}};
  for(const b of walletMonth(shadow,month,confirmations.get(month)||0)){
   if(!b.expense&&!b.confirmed)continue;
   const history=out[b.id]??={id:b.id,label:b.label,totalExpense:0,totalConfirmed:0,months:[]};
   history.label=b.label;history.totalExpense+=b.expense;history.totalConfirmed+=b.confirmed;
   history.months.push({month,expense:b.expense,confirmed:b.confirmed});
  }
 }
 return Object.values(out);
}
// Only an explicitly enabled, effective-month plan changes allocation.
function salaryAllocation(w,month){
 const strategy=w.strategy,raw=salaryAllocationBase(w,month);
 if(!raw||strategy?.budget80!==true||!validMonth(strategy.month)||strategy.month>month)return raw;
 const income=raw.salary,essential=Number(strategy.essential)||0;
 const desired=strategy.mode==='variable'?Math.max(0,income-Math.floor(strategy.total*4/(strategy.months*5))):Math.floor(income/5);
 const debts=debtMonth(w.debts,month),mandatory=Math.max(debts.due,debts.paid);
 const limit=Math.min(desired,Math.max(0,income-essential-mandatory));
 const original=w.transactions.filter(t=>!(salaryIncome(t)&&t.date.slice(0,7)===month));
 const draft=amount=>amount===income?raw:salaryAllocationBase({...w,transactions:[...original,{kind:'income',amount,date:month+'-01',category:'',note:'Reja'}]},month);
 const check=p=>Math.max(0,essential-(Number(p.rozgor)||0))===0&&!(p.debt?.shortfall>0)&&!(p.hardShortfall>0);
 let reserve=0,plan=raw;
 if(essential>0&&check(raw)){
  let lo=0,hi=limit;
  while(lo<hi){const mid=lo+Math.ceil((hi-lo)/2);if(check(draft(income-mid)))lo=mid;else hi=mid-1;}
  reserve=lo;plan=draft(income-reserve);
 }
 const goal=essential*(Number(strategy.emergencyMonths)||3),confirmed=Number(strategy.emergency)||0;
 const destination=goal>0&&confirmed>=goal?plan.buckets.find(([id])=>id!=='qarz'&&id===strategy.reserveDestination):null;
 const redirected=destination?reserve:0,needsReview=essential<=0||reserve<desired||!check(plan);
 if(destination&&redirected){const id=destination[0];plan={...plan,[id]:Number(plan[id]||0)+redirected,walletUsage:{...plan.walletUsage,[id]:{...plan.walletUsage[id],remaining:Number(plan.walletUsage[id]?.remaining||0)+redirected}}};}
 return {...plan,salary:income,budgetSalary:income-reserve+redirected,reservePlan:{target:desired,planned:reserve-redirected,rate:income?(reserve-redirected)/income:0,redirected,destination:destination?.[0]||null,destinationLabel:destination?.[1]||null,essential,mandatory,essentialGap:Math.max(0,essential-(Number(plan.rozgor)||0)),incomeGap:Math.max(0,essential+mandatory-income),confirmed,goal,needsReview,mode:strategy.mode}};
}
function salaryAllocationBase(w,month){
 if(!validMonth(month))throw Error('Oy noto‘g‘ri');
 if(!allocationEnabled(w))return null;
 // All actual income in the selected workspace/month; opening balance is not income.
 const salaries=w.transactions.filter(t=>salaryIncome(t)&&t.date.slice(0,7)===month);
 if(!salaries.length)return null;
 if(w.allocation_rules)return customAllocation(w,month,salaries);
 const buckets={salary:0,ehson:0,kelajak:0,oyin:0,rozgor:0,biznes:0};
 for(const tx of salaries){
  const part=splitSalary(tx.amount);
  for(const key of Object.keys(buckets))buckets[key]+=part[key];
 }
 const parts=SALARY_BUCKETS.map(([id])=>({id,value:buckets[id]}));
 const debt=reserveDebt(parts,w,month);for(const b of parts)buckets[b.id]=b.value;
 const hard=w.budgets[month]||{};
 const targets={};
 // Biznesning savdo/operatsion xarajatlari shaxsiy Ro‘zg‘or limitiga aylanmaydi.
 // Oilaviy «Bozor» esa shaxsiy «Oziq-ovqat» bilan bir xil og‘irlikka ega.
 const canonical=w.categories.expense.includes('Boshqa xarajatlar');
 const weights=canonical?{'Oziq-ovqat':35,'Transport':15,'Uy-joy va kommunal':15,'Uy-ro‘zg‘or buyumlari':10,'Salomatlik':10,'Kiyim-kechak':5,'Ta’lim va rivojlanish':5,'Aloqa va texnologiya':5,'Shaxsiy parvarish':5,'Moliyaviy va rasmiy xarajatlar':5,'Boshqa xarajatlar':5}:w.kind==='family'?{...HOUSEHOLD_WEIGHTS,Bozor:HOUSEHOLD_WEIGHTS['Oziq-ovqat']}:HOUSEHOLD_WEIGHTS;
 const group=w.kind==='business'?[]:Object.keys(weights).filter(cat=>w.categories.expense.includes(cat));
 const fixed=group.filter(cat=>Number(hard[cat])>0);
 const fixedSum=fixed.reduce((sum,cat)=>sum+Number(hard[cat]),0);
 const available=Math.max(0,buckets.rozgor-fixedSum);
 const flexible=group.filter(cat=>!fixed.includes(cat));
 const weightTotal=flexible.reduce((sum,cat)=>sum+weights[cat],0);
 // Largest-remainder usuli: kichik summalarda ham limitlar musbat va jami aniq.
 const shares=flexible.map((cat,i)=>{
  const exact=weightTotal?available*weights[cat]/weightTotal:0;
  return {cat,i,value:Math.floor(exact),fraction:exact-Math.floor(exact)};
 });
 let pieces=available-shares.reduce((sum,x)=>sum+x.value,0);
 for(const x of [...shares].sort((a,b)=>b.fraction-a.fraction||a.i-b.i)){
  if(pieces<=0)break;
  x.value++;pieces--;
 }
 let distributed=0;
 for(const x of shares){
  distributed+=x.value;
  targets[x.cat]={limit:x.value,mode:'auto',bucket:'rozgor'};
 }
 for(const cat of fixed)targets[cat]={limit:Number(hard[cat]),mode:'fixed',bucket:'rozgor'};
 const leisure= (canonical?['Dam olish va ko‘ngilochar','Sovg‘a va marosimlar']:['Dam olish']).filter(cat=>w.categories.expense.includes(cat));
 const leisureFixed=leisure.filter(cat=>Number(hard[cat])>0),leisureFlex=leisure.filter(cat=>!leisureFixed.includes(cat));
 const leisureHard=leisureFixed.reduce((s,cat)=>s+Number(hard[cat]),0),leisureAvailable=Math.max(0,buckets.oyin-leisureHard);
 for(const cat of leisureFixed)targets[cat]={limit:Number(hard[cat]),mode:'fixed',bucket:'oyin'};
 leisureFlex.forEach((cat,i)=>targets[cat]={limit:Math.floor(leisureAvailable/leisureFlex.length)+(i<leisureAvailable%leisureFlex.length?1:0),mode:'auto',bucket:'oyin'});
 for(const cat of w.categories.expense){
  if(!(cat in targets)&&Number(hard[cat])>0)targets[cat]={limit:Number(hard[cat]),mode:'fixed',bucket:'other'};
 }
 return attachDebt({
  ...buckets,month,sourceCount:salaries.length,targets,buckets:SALARY_BUCKETS,savingsKey:'kelajak',
   walletUsage:Object.fromEntries(SALARY_BUCKETS.map(([key])=>{const rows=w.transactions.filter(t=>t.kind==='expense'&&t.date.slice(0,7)===month&&expenseBucket(t,w)===key);const spent=rows.reduce((sum,t)=>sum+t.amount,0);return [key,{spent,remaining:buckets[key]-spent}];})),
  hardTotal:fixedSum,hardShortfall:Math.max(0,fixedSum-buckets.rozgor),
  leisureShortfall:Math.max(0,leisureHard-buckets.oyin),
  unallocatedHousehold:Math.max(0,available-distributed)
 },debt);
}
function effectiveCategoryLimit(w,month,category,plan=salaryAllocation(w,month)){
 const hard=Number(w.budgets[month]?.[category]||0);
 if(hard>0)return {limit:hard,mode:'fixed'};
 const suggestion=plan?.targets[category];
 return suggestion?{limit:suggestion.limit,mode:'auto'}:{limit:0,mode:'none'};
}
function addTransaction(w,{kind,amount:val,date=today(),category,note=''}) {
 if(!['income','expense'].includes(kind))throw Error('Operatsiya turi noto‘g‘ri');
 if(!validDay(date))throw Error('Sana noto‘g‘ri');
 const sum=amount(val),name=cleanText(category||categoryFor(w,kind,note),80);
 if(!w.categories[kind].includes(name))throw Error('Kategoriya topilmadi');
 const tx={id:id(),kind,amount:sum,date,category:name,note:cleanText(note)};
 const previous=spent(w,date.slice(0,7),name);
 w.transactions.push(tx);
 const budgetInfo=kind==='expense'?effectiveCategoryLimit(w,date.slice(0,7),name):{limit:0,mode:'none'};
 const budget=budgetInfo.limit;
 let alert='';
 if(budgetInfo.mode==='auto'&&budget===0)alert='⛔ '+name+' uchun avtomatik reja mablag‘i qolmagan.';
 else if(budget>0){
  const next=previous+sum;
  if(next>budget&&previous>=budget)alert='⛔ '+name+' limiti avvaldan oshgan.';
  else if(previous<budget&&next>=budget)alert='⛔ '+name+' limiti tugadi yoki oshib ketdi.';
  else if(previous<budget*.8&&next>=budget*.8)alert='⚠️ '+name+' limiti 80% ga yetdi.';
 }
 return {tx,alert};
}
function spent(w,month,category){return w.transactions.filter(t=>t.kind==='expense'&&t.date.slice(0,7)===month&&(!category||t.category===category)).reduce((a,t)=>a+t.amount,0);}
function editTransaction(w,transactionId,updates){
 const old=w.transactions.find(t=>t.id===transactionId);if(!old)throw Error('Yozuv topilmadi');
 const kind=updates.kind??old.kind,date=updates.date??old.date,category=updates.category??old.category;
 if(!['income','expense'].includes(kind)||!validDay(date)||!w.categories[kind].includes(category))throw Error('Yozuvni tekshiring');
 Object.assign(old,{kind,date,category,amount:amount(updates.amount??old.amount),note:cleanText(updates.note??old.note)});return old;
}
function removeTransaction(w,transactionId){const i=w.transactions.findIndex(t=>t.id===transactionId);if(i<0)throw Error('Yozuv topilmadi');w.transactions.splice(i,1);}
function setBudget(w,month,category,value){
 if(!validMonth(month)||!w.categories.expense.includes(category))throw Error('Limit oy/kategoriyasi noto‘g‘ri');
 const n=Number(value);if(!Number.isSafeInteger(n)||n<0||n>MAX)throw Error('Limit noto‘g‘ri');
 w.budgets[month]??={};if(n===0)delete w.budgets[month][category];else w.budgets[month][category]=n;
}
function addCategory(w,kind,name){if(!['income','expense'].includes(kind))throw Error('Kategoriya turi noto‘g‘ri');const n=cleanText(name,80);if(n.length<2||w.categories[kind].includes(n)||w.categories[kind].length>=50)throw Error('Kategoriya nomini tekshiring');w.categories[kind].push(n);}
// Compare category limits against actual expenses, without treating salary allocations as expenses.
function reportComparison(summary){
 const rows=(summary.budgets||[]).map(item=>{
  const spent=Number(item.spent)||0;
  const limit=item.mode==='fixed'||item.mode==='auto'?Number(item.limit):null;
  return {category:item.category,spent,limit,mode:item.mode,remaining:limit===null?null:limit-spent,
   share:summary.expense>0?spent/summary.expense*100:0};
 }).filter(item=>item.spent>0||item.limit!==null);
 // Keep unplanned spending separate; do not net overspending against other categories.
 const planned=rows.filter(r=>r.limit!==null);
 return {rows:rows.sort((a,b)=>b.spent-a.spent||a.category.localeCompare(b.category)),
  plannedTotal:planned.reduce((s,r)=>s+r.limit,0),
  plannedSpent:planned.reduce((s,r)=>s+r.spent,0),
  over:planned.reduce((s,r)=>s+Math.max(0,-r.remaining),0),
  unplannedSpent:rows.filter(r=>r.limit===null).reduce((s,r)=>s+r.spent,0),
  hasPlan:planned.length>0};
}
function summary(w,month){
 if(!validMonth(month))throw Error('Oy noto‘g‘ri');
 const items=w.transactions.filter(t=>t.date.startsWith(month));
 const income=items.filter(t=>t.kind==='income').reduce((a,t)=>a+t.amount,0);
 const expense=items.filter(t=>t.kind==='expense').reduce((a,t)=>a+t.amount,0);
 const plan=salaryAllocation(w,month);
 const budgets=w.categories.expense.map(category=>({category,spent:spent(w,month,category),...effectiveCategoryLimit(w,month,category,plan)}));
 return {income,expense,net:income-expense,budgets,transactions:items.slice().sort((a,b)=>b.date.localeCompare(a.date)||b.id.localeCompare(a.id))};
}
function validate(raw){
 if(!raw||raw.version!==VERSION||!Array.isArray(raw.workspaces)||raw.workspaces.length>MAX_WORKSPACES)throw Error('Zaxira formati noto‘g‘ri');
 const result=fresh(), ids=new Set();
 for(const item of raw.workspaces){
  if(!item||typeof item!=='object'||!KINDS[item.kind]||typeof item.id!=='string'||!item.id||ids.has(item.id))throw Error('Hisob ma’lumoti noto‘g‘ri');
  ids.add(item.id);
  const w={id:item.id,kind:item.kind,name:cleanText(item.name,60)||KINDS[item.kind],
   allocation_enabled:item.allocation_enabled===undefined?item.kind==='personal':item.allocation_enabled===true,
   categories:{expense:[],income:[]},keywords:{income:{},expense:{}},transactions:[],budgets:{}};
  for(const kind of ['income','expense']){
   const cats=item.categories?.[kind];
   if(!Array.isArray(cats)||!cats.length||cats.length>50)throw Error('Kategoriya ma’lumoti noto‘g‘ri');
   w.categories[kind]=cats.map(c=>cleanText(c,80));
   if(w.categories[kind].some(c=>!c)||new Set(w.categories[kind]).size!==w.categories[kind].length)throw Error('Kategoriya takrorlangan');
  }
  // Eski zaxiralarda keywords yo‘q: bo‘sh lug‘atni qo‘yib moslikni saqlaymiz.
  if(item.keywords!==undefined){
   if(!item.keywords||typeof item.keywords!=='object'||Array.isArray(item.keywords))throw Error('Kalit so‘zlar ma’lumoti noto‘g‘ri');
   for(const kind of ['income','expense']){
    const group=item.keywords[kind]??{};
    if(!group||typeof group!=='object'||Array.isArray(group))throw Error('Kalit so‘zlar ma’lumoti noto‘g‘ri');
    for(const [cat,words] of Object.entries(group)){
     if(!w.categories[kind].includes(cat)||!Array.isArray(words)||words.length>30)throw Error('Kalit so‘zlar ma’lumoti noto‘g‘ri');
     for(const word of words)addKeyword(w,kind,cat,word);
    }
   }
  }
  if(!Array.isArray(item.transactions)||item.transactions.length>50000)throw Error('Yozuvlar soni oshib ketgan');
  const txIds=new Set();
  for(const t of item.transactions){
   if(!t||typeof t.id!=='string'||!t.id||txIds.has(t.id)||!['income','expense'].includes(t.kind)||!validDay(t.date)||!w.categories[t.kind].includes(t.category))throw Error('Yozuv noto‘g‘ri');
   txIds.add(t.id);
   w.transactions.push({id:t.id,kind:t.kind,date:t.date,amount:amount(t.amount),category:t.category,note:cleanText(t.note)});
  }
  if(!item.budgets||typeof item.budgets!=='object'||Array.isArray(item.budgets))throw Error('Limitlar noto‘g‘ri');
  for(const [month,items] of Object.entries(item.budgets)){
   if(!validMonth(month)||!items||typeof items!=='object'||Array.isArray(items))throw Error('Limitlar noto‘g‘ri');
   w.budgets[month]={};
   for(const [cat,n] of Object.entries(items)){
    if(!w.categories.expense.includes(cat)||!Number.isSafeInteger(n)||n<0||n>MAX)throw Error('Limit miqdori noto‘g‘ri');
    if(n>0)w.budgets[month][cat]=n;
   }
  }
  result.workspaces.push(w);
 }
 result.active=result.workspaces.some(w=>w.id===raw.active)?raw.active:(result.workspaces[0]?.id||null);
 return result;
}
function csv(w){const quote=v=>{let s=String(v??'');if(/^[\s]*[=+\-@\t\r]/.test(s))s="'"+s;return '"'+s.replace(/"/g,'""')+'"';};return '\ufeff'+[['Sana','Hisob','Turi','Kategoriya','Summa','Izoh'],...w.transactions.map(t=>[t.date,w.name,t.kind==='income'?'Daromad':'Xarajat',t.category,t.amount,t.note])].map(r=>r.map(quote).join(';')).join('\r\n');}
return {goalSchedule,goalWalletPlan,reserveEarmarks,mentorCheckpoint,periodTotals,auditCandidates,isStandardWorkspace,newWorkspaceId,baseCategories,fallbackCategory,STANDARD,standardCategory,standardReport,protectionCalc,bankImportDraft,parseDebtQuick,debtFromExpense,debtNameMatches,debtPaymentPlan,debtCash,cashBalance,debtRemaining,debtMonths,debtMonth,KINDS,BASE,SALARY_RATES,HOUSEHOLD_WEIGHTS,SALARY_BUCKETS,splitSalary,defaultAllocationRules,validateAllocationRules,allocationEnabled,salaryAllocation,walletBucket,walletMonth,walletHistory,isSalaryNote,salaryIncome,expenseBucket,effectiveCategoryLimit,KEYWORD_RULES,parseList,normalizeKeyword,keywordMatches,addKeyword,removeKeyword,today,money,amount,validDay,validMonth,fresh,create,current,setActive,parseFast,categoryFor,addTransaction,editTransaction,removeTransaction,setBudget,addCategory,summary,reportComparison,validate,csv,spent};
});
