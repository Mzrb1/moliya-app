'use strict';
function parseBankImport(text,current){
 const lines=String(text||'').trim().split(/\r?\n/).map(s=>s.trim()).filter(Boolean);
 const head=lines.shift()?.match(/^\/kreditlar(?:@\w+)?\s+(\d{4}-(?:0[1-9]|1[0-2]))\s+TASDIQ$/i);
 const [year,m]=current.split('-').map(Number);
 const next=(m===12?year+1:year)+'-'+String(m===12?1:m+1).padStart(2,'0');
 if(!head||![current,next].includes(head[1])||lines.length<1||lines.length>20)throw Error(' /kreditlar YYYY-MM TASDIQ; har qatorda: nom | qoldiq | oylik | oy | kun (ixtiyoriy). Joriy yoki keyingi oyni tanlang.');
 const names=new Set(),rows=lines.map((line,i)=>{
  const fields=line.split('|').map(s=>s.trim());
  const [name,rawAmount,rawMonthly,rawMonths,rawDay]=fields;
  if(fields.length<4||fields.length>5||!name||name.length>80)throw Error((i+1)+'-kredit: nom va 4–5 ustunni tekshiring.');
  const key=name.toLowerCase();
  if(names.has(key))throw Error('Kredit nomlari takrorlanmasin.');
  names.add(key);
  const number=s=>/^\d+$/.test(s||'')?Number(s):NaN;
  const amount=number(rawAmount),monthly_due=number(rawMonthly),months=number(rawMonths),due_day=rawDay?number(rawDay):null;
  if(!Number.isSafeInteger(amount)||amount<1||amount>1e12||!Number.isSafeInteger(monthly_due)||monthly_due<1||monthly_due>amount||!Number.isInteger(months)||months<1||months>120||monthly_due*months<amount||monthly_due*(months-1)>=amount||(due_day!==null&&(!Number.isInteger(due_day)||due_day<1||due_day>31)))throw Error((i+1)+'-kredit: qoldiq, oylik, muddat yoki kun noto‘g‘ri.');
  return {name,amount,monthly_due,months,due_day,debt_kind:'bank'};
 });
 return {month:head[1],rows};
}
function canonicalBankImport(batch){
 return JSON.stringify([batch.month,batch.rows.map(r=>[r.name.toLowerCase(),r.amount,r.monthly_due,r.months,r.due_day]).sort((a,b)=>a[0]<b[0]?-1:a[0]>b[0]?1:0)]);
}
module.exports={parseBankImport,canonicalBankImport};
