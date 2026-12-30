// Optional stand-alone mobile browser QA. No server credentials or live API requests.
import { fileURLToPath } from 'node:url';
const { chromium: playwright }=await import(process.env.PLAYWRIGHT_MODULE || 'playwright');
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
const src=fileURLToPath(new URL('../me-notes-sahifalab', import.meta.url));
const custom=process.env.QA_CHROMIUM_MODULE ? (await import(process.env.QA_CHROMIUM_MODULE)).default : null;
const executablePath=custom ? await custom.executablePath() : process.env.CHROMIUM_EXECUTABLE;
const b=await playwright.launch({...(executablePath?{executablePath}:{}),...(custom?{args:custom.args}:{}),headless:true});
try{
 const ctx=await b.newContext({viewport:{width:393,height:852},screen:{width:393,height:852},deviceScaleFactor:1,isMobile:true,hasTouch:true,serviceWorkers:'block',userAgent:'ME Notes QA (synthetic Android mobile viewport)'});
 const errors=[],bad=[],api=[];
 const w={id:'synthetic-only',name:'Sinov hisobi',kind:'personal'};
 const today=new Date().toISOString().slice(0,10),m=today.slice(0,7);
 const response={workspace:w,month:m,transactions:[{id:'qa1',date:today,kind:'income',amount:1000000,category:'Boshqa',note:'Sinov'},{id:'qa2',date:today,kind:'expense',amount:200000,category:'Boshqa',note:'Sinov'}],debts:[],budgets:{},allocation_enabled:false,totals:{opening_balance:0,closing_balance:800000},opening_confirmation:{confirmed:true,has_history:false}};
 await ctx.route('**/*',async route=>{
  const req=route.request(), u=new URL(req.url());
  if(u.hostname==='telegram.org')return route.fulfill({contentType:'application/javascript',body:`window.Telegram={WebApp:{initData:'synthetic-test-only',initDataUnsafe:{user:{id:999999}},ready(){},expand(){},BackButton:{onClick(fn){window.qaBack=fn;window.qaBackShown=true},offClick(fn){if(window.qaBack===fn)window.qaBack=null;window.qaBackShown=false},show(){},hide(){}}}}`});
  if(u.hostname==='me-notes.qa'){
   const fp=path.join(src,u.pathname);if(!fp.startsWith(src+'/'))return route.abort();
   const ext=path.extname(fp),types={'.html':'text/html','.js':'application/javascript','.css':'text/css','.gif':'image/gif'};
   try{return route.fulfill({contentType:types[ext]||'application/octet-stream',body:await fs.readFile(fp)})}catch{return route.fulfill({status:404,body:'not found'})}
  }
  if(u.hostname==='me-notes-chat-test.onrender.com'){
   if(req.method()==='OPTIONS')return route.fulfill({status:204,headers:{'Access-Control-Allow-Origin':'*','Access-Control-Allow-Headers':'*','Access-Control-Allow-Methods':'GET,POST,OPTIONS'}});
   const name=u.pathname.replace('/api/v1','');api.push({name,method:req.method()}); if(req.method()!=='GET'){bad.push('unexpected write '+name);return route.fulfill({status:400,body:'write denied'});}
   const map={'/workspaces':{workspaces:[w],active:w.id,archived:[]},'/ledger':{...response,month:u.searchParams.get('month')},'/months':{months:[]},'/account-status':{backup_enabled:false,backups:[]},'/calendar':{rules:[]},'/ship':{workspace:w.id,month:m,assessment:{stage:2,title:'Tinch suv',reason:'Synthetic QA',advice:'Synthetic QA'},enabled:false,sample_available:true},'/reminders':{prefs:{},purchases:[]}};
   if(!map[name])bad.push('unmocked '+name);
   return route.fulfill({contentType:'application/json',headers:{'Access-Control-Allow-Origin':'*'},body:JSON.stringify({ok:true,...(map[name]||{})})});
  }
  bad.push('external denied: '+u.hostname);return route.abort();
 });
 const p=await ctx.newPage();p.on('pageerror',e=>errors.push(e.message));p.on('console',msg=>{if(msg.type()==='error')console.log('console:',msg.text().slice(0,240));});
 await p.goto('https://me-notes.qa/finance-unified.html');
 await p.locator('#ship-home-stage').getByText('Tinch suv',{exact:true}).waitFor({timeout:10000}).catch(async()=>{console.log('home state',await p.locator('body').innerText());throw Error('Ship stage unavailable')});
 console.log('opened synthetic app',await p.locator('#net').innerText(), await p.locator('#ship-home-stage').innerText());
 const baseline={net:await p.locator('#net').textContent(),income:await p.locator('#income').textContent(),expense:await p.locator('#expense').textContent()};
 assert.match(baseline.net,/800\s*000/);assert.equal(await p.locator('nav.bottom [data-view]').count(),4);
 await p.locator('#ship-window-open').tap();assert.equal(await p.locator('#ship-window').evaluate(x=>x.open),true);
 const dialog=await p.locator('#ship-window').boundingBox();console.log('modal size',dialog);assert.equal(Math.round(dialog.width),393);assert.equal(Math.round(dialog.height),852);
 assert.equal(await p.evaluate(()=>window.qaBackShown),true);assert.equal(await p.locator('#ship-window-close').evaluate(x=>document.activeElement===x),true);
 console.log('full-screen modal passed');
 const box=await p.locator('#ship-sea svg').boundingBox();
 await p.touchscreen.tap(box.x+box.width*.2,box.y+box.height*.75);
 assert.match(await p.locator('#ship-tip').textContent(),/ergashadi/);
 assert.equal(await p.locator('#ship-sea').getAttribute('data-stage'),'2');
 assert.equal(await p.locator('#ship-window').evaluate(x=>x.scrollWidth<=x.clientWidth),true);
 console.log('touch ripple and horizontal layout passed');
 await p.locator('#ship-motion').tap();assert.equal(await p.locator('#ship-motion').getAttribute('aria-pressed'),'true');
 await p.locator('#ship-decor summary').tap();console.log('decor toggle');
 for(const s of ['winter','spring','summer','autumn']){
  await p.locator('#ship-season-preview').selectOption(s);assert.equal(await p.locator('#ship-card').getAttribute('data-season'),s);
  assert.equal(await p.locator('.'+s+'-scene').first().evaluate(x=>getComputedStyle(x).display),'inline');
 }
 await p.locator('#ship-time-preview').selectOption('night');assert.equal(await p.locator('#ship-card').getAttribute('data-time'),'night');
 await p.locator('[data-sail=blue]').tap();assert.equal(await p.locator('#ship-card').getAttribute('data-sail'),'blue');
 const unlocked=await p.locator('[data-island]').evaluateAll(xs=>xs.map(x=>x.dataset.unlocked));assert.deepEqual(unlocked,['true','true','true','false','false']);
 await p.locator('#ship-decor summary').tap();console.log('decor toggle');
 console.log('seasonal cases passed');await p.locator('#ship-detail > summary').tap();await p.locator('#ship-demo summary').tap();
 for(let n=0;n<5;n++){
   await p.locator(`[data-ship-sample="${n}"]`).tap();await p.locator('#ship-demo-gif').evaluate(x=>x.decode());
   assert.equal(await p.locator('#ship-sea').getAttribute('data-stage'),String(n));
   assert.equal(await p.locator('#ship-home-stage').textContent(),'Tinch suv');
   assert.equal(await p.locator('#ship-notify').isDisabled(),true);
   assert.deepEqual(await p.locator('[data-island]').evaluateAll(xs=>xs.map(x=>x.dataset.unlocked)),unlocked);
 }
 console.log('samples passed');await p.locator('#ship-demo-exit').tap();assert.equal(await p.locator('#ship-stage').textContent(),'Tinch suv');
 await p.locator('#ship-detail > summary').tap();
 await p.locator('#ship-play-open').tap();assert.equal(await p.locator('#ship-play-score').textContent(),'0 / 6 yulduz');
  // Tap with touch, then real touch drag via CDP (synthetic browser input, no production network).
 await p.locator('[data-star="0"]').tap();assert.equal(await p.locator('#ship-play-score').textContent(),'1 / 6 yulduz');
 const a=await p.locator('[data-star="1"]').boundingBox(),z=await p.locator('[data-star="2"]').boundingBox();
 const cx=q=>q.x+q.width/2,cy=q=>q.y+q.height/2;const cdp=await ctx.newCDPSession(p);
 await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x:cx(a),y:cy(a)}]});
 await cdp.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x:cx(z),y:cy(z)}]});await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
 console.log('after touch drag:',await p.locator('#ship-play-score').textContent());
 assert.equal(await p.locator('[data-star="1"]').isDisabled(),true);assert.equal(await p.locator('[data-star="2"]').isDisabled(),true);
 for(let n=3;n<6;n++)if(!await p.locator(`[data-star="${n}"]`).isDisabled())await p.locator(`[data-star="${n}"]`).tap();
 assert.equal(await p.locator('#ship-play-score').textContent(),'6 / 6 yulduz');console.log('six stars collected');
 await p.locator('#ship-play-reset').tap();assert.equal(await p.locator('#ship-play-score').textContent(),'0 / 6 yulduz');await p.locator('#ship-play-close').tap();
 await p.locator('#ship-window-close').tap();assert.equal(await p.locator('#ship-window').evaluate(x=>x.open),false);
 assert.equal(await p.locator('#ship-window-open').evaluate(x=>document.activeElement===x),true);
 await p.locator('#ship-window-open').tap();await p.evaluate(()=>window.qaBack());assert.equal(await p.locator('#ship-window').evaluate(x=>x.open),false);assert.equal(await p.evaluate(()=>window.qaBackShown),false);
 await p.locator('#ship-window-open').tap();await p.keyboard.press('Escape');assert.equal(await p.locator('#ship-window').evaluate(x=>x.open),false);
 assert.equal(await p.locator('#ship-home-stage').textContent(),'Tinch suv');assert.equal(await p.locator('#ship-sea').getAttribute('data-stage'),'2');
 assert.deepEqual({net:await p.locator('#net').textContent(),income:await p.locator('#income').textContent(),expense:await p.locator('#expense').textContent()},baseline);
 assert.equal(api.filter(x=>x.method!=='GET').length,0);assert.equal(errors.length,0,JSON.stringify(errors));assert.equal(bad.length,0,JSON.stringify(bad));
 console.log(JSON.stringify({result:'PASS',dialog,baseline,unlocked,serverRequests:api,bad,errors},null,2));
}finally{await b.close()}
