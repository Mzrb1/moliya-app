'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const root=path.join(__dirname,'../me-notes-sahifalab'),html=fs.readFileSync(path.join(root,'finance-unified.html'),'utf8'),code=fs.readFileSync(path.join(root,'finance-ship.js'),'utf8'),unified=fs.readFileSync(path.join(root,'finance-unified.js'),'utf8'),sw=fs.readFileSync(path.join(root,'finance-sw.js'),'utf8');
test('ship is in existing home, after rapid entry, with all 4 original navigation items unchanged',()=>{
 const home=html.slice(html.indexOf('<section id="view-home">'),html.indexOf('<section id="view-records"'));
 assert.ok(home.indexOf('id="quick-form"')<home.indexOf('id="ship-card"'));
 assert.ok(home.includes('id="ship-detail"'));assert.ok(home.includes('<dialog id="ship-window"'));assert.ok(home.indexOf('id="ship-window-open"')<home.indexOf('id="ship-window"'));assert.ok(home.includes('id="ship-test-send"'));assert.equal((home.match(/data-ship-sample=/g)||[]).length,5);
 const nav=html.match(/<nav[^>]+class="bottom"[^>]*>[\s\S]*?<\/nav>/)?.[0]||html.match(/<div[^>]+class="bottom"[^>]*>[\s\S]*?<\/div>/)?.[0];
 assert.ok(nav);assert.equal((nav.match(/data-view=/g)||[]).length,4);for(const v of ['home','records','budget','report'])assert.ok(nav.includes('data-view="'+v+'"'));
});
test('assets load with versioned app and cached shell, no offline API cache and no token in browser',()=>{
 for(const f of ['finance-ship.css?v=20261229-ship-window','finance-ship.js?v=20261229-ship-window','finance-unified.js?v=20261230-ledger','finance-core.js?v=20261230-ledger']){assert.ok(html.includes(f));assert.ok(sw.includes(f));}
 assert.ok(sw.includes('v35-ledger'));assert.ok(unified.includes('state.online&&!pending&&snapshot'));assert.ok(!code.includes('BOT_TOKEN'));assert.ok(!code.includes('localStorage'));assert.ok(code.includes('pointercancel'));assert.ok(code.includes('dataset.shipSample'));assert.ok(code.includes('ticket!==seq'));
});
// Simulate DOM interfaces used by this isolated module. Inject delayed signed API results
// to prove a reply for a prior account cannot overwrite the current card.
function dom(){
 const nodes=new Map(),samples=[];
 function node(id=''){
  const attrs={},listeners={},classes=new Set();
  return {id,style:{setProperty(){}},dataset:{},hidden:false,disabled:false,open:false,textContent:'',
   classList:{toggle(k,v){if(v)classes.add(k);else classes.delete(k);},add(k){classes.add(k)},remove(k){classes.delete(k)}},
   setAttribute(k,v){attrs[k]=v;},removeAttribute(k){delete attrs[k];},getAttribute(k){return attrs[k];},showModal(){this.open=true;},close(){this.open=false;},focus(){this.focused=true;},addEventListener(k,fn){listeners[k]=fn;},fire(k,e={}){return listeners[k]?.(e);},
   querySelector(){return node('svg');},querySelectorAll(sel){return sel==='[data-ship-sample]'?samples:[];}
  };
 }
 for(let i=0;i<5;i++){const b=node();b.dataset.shipSample=String(i);samples.push(b);}
 function get(id){if(!nodes.has(id))nodes.set(id,node(id));return nodes.get(id);}
 const svg=node('svg');get('ship-sea').querySelector=()=>svg;
 const sandbox={window:{},document:{getElementById:get},performance:{now:()=>100},setTimeout,console};
 vm.runInNewContext(code,sandbox);
 return {get,samples,attach:sandbox.window.MEShip.attach};
}
test('switching accounts discards stale requests, demo changes neither account data nor server',async()=>{
 const d=dom(),queue=[];
 let c={key:'A|2026-12',wid:'A',month:'2026-12',current:true,available:true,snapshot:{}};
 const req=(path,options)=>new Promise(resolve=>queue.push({path,options,resolve}));
 const ui=d.attach({request:req,context:()=>c});
 const a=ui.refresh();
 c={...c,key:'B|2026-12',wid:'B',snapshot:{}};const b=ui.refresh();
 assert.equal(queue.length,2);queue[1].resolve({workspace:'B',month:'2026-12',assessment:{stage:1,title:'B only'},enabled:false,sample_available:true});await b;
 queue[0].resolve({workspace:'A',month:'2026-12',assessment:{stage:4,title:'A must not appear'},enabled:true,sample_available:true});await a;
 assert.equal(d.get('ship-stage').textContent,'B only');assert.equal(d.get('ship-home-stage').textContent,'B only');assert.equal(d.get('ship-notify').textContent,'GIF xabarlar: o‘chiq');
 d.samples[4].fire('click');assert.equal(d.get('ship-mode').textContent,'SINOV HOLATI');assert.equal(d.get('ship-home-stage').textContent,'B only');assert.equal(queue.length,2);assert.equal(d.get('ship-notify').disabled,true);
 d.get('ship-demo-exit').fire('click');assert.equal(d.get('ship-stage').textContent,'B only');
 c={...c,available:false,reason:'offline'};await ui.refresh();assert.equal(d.get('ship-stage').textContent,'Aniqlashtirish kerak');assert.equal(d.get('ship-notify').disabled,true);
});
test('sample sends only when user clicks, uses selected workspace and stage, explicit opt-in path',async()=>{
 const d=dom(),calls=[];
 const c={key:'A|2026-12',wid:'A',month:'2026-12',current:true,available:true,snapshot:{}};
 const request=async(path,options)=>{calls.push({path,options});if(path.includes('?'))return {workspace:'A',month:c.month,assessment:{stage:null,title:'Waiting'},enabled:false,sample_available:true};return options.body.action==='sample'?{sent:true}:{enabled:true};};
 const ui=d.attach({request,context:()=>c});await ui.refresh();d.samples[2].fire('click');assert.equal(calls.length,1);
 await d.get('ship-test-send').fire('click');assert.equal(calls[1].options.body.action,'sample');assert.equal(calls[1].options.body.workspace,'A');assert.equal(calls[1].options.body.stage,2);
 d.get('ship-demo-exit').fire('click');await d.get('ship-notify').fire('click');assert.equal(calls[2].options.body.action,'enable');
});
test('cartoon scenery uses layered motion and extra interactive objects, game is separate from money',()=>{
 for(const x of ['data-object="birds"','data-object="island"','id="ship-play"','id="ship-motion"','id="ship-game-sea"'])assert.ok(html.includes(x),x);
 assert.equal((html.match(/data-star=/g)||[]).length,6);
 assert.ok(html.includes('Vaqt cheklanmagan'));
 const css=fs.readFileSync(path.join(root,'finance-ship.css'),'utf8');
 for(const x of ['shipGentle','shipRoll','shipCloud','shipBeacon','motion-off','prefers-reduced-motion','ship-game-boat'])assert.ok(css.includes(x),x);
 assert.ok(!code.slice(code.indexOf('function attachPlay'),code.indexOf('function attach({request,context})')).includes('request('));
});
function gameDom(){
 const nodes=new Map(),stars=[];
 function make(id){
  const classes=new Set(),attrs={},handlers={};
  return {id,style:{},dataset:{},hidden:false,disabled:false,textContent:'',
   classList:{add(x){classes.add(x)},remove(x){classes.delete(x)},toggle(x,b){b?classes.add(x):classes.delete(x)},contains(x){return classes.has(x)}},
   setAttribute(k,v){attrs[k]=v},getAttribute(k){return attrs[k]},addEventListener(k,f){handlers[k]=f},fire(k,event={}){handlers[k]?.(event)},setPointerCapture(){},
   getBoundingClientRect(){return {left:0,top:0,right:300,bottom:180,width:300,height:180}},
   querySelectorAll(){return stars}
  };
 }
 function get(id){if(!nodes.has(id))nodes.set(id,make(id));return nodes.get(id);}
 for(let i=0;i<6;i++){
  const b=make('s'+i);b.dataset.star=String(i);b.getBoundingClientRect=()=>({left:20+i*40,right:42+i*40,top:60,bottom:82,width:22,height:22});stars.push(b);
 }
 const sandbox={window:{},console};vm.runInNewContext(code,sandbox);
 return {get,stars,game:sandbox.window.MEShip.attachPlay(get('card'),get)};
}
test('untimed game collects each star once using taps or pointer drag, restarts and exits',()=>{
 const {get,stars,game}=gameDom();get('ship-play-open').fire('click');
 assert.equal(get('ship-play').hidden,false);assert.equal(get('ship-play-score').textContent,'0 / 6 yulduz');
 stars[0].fire('click');stars[0].fire('click');
 assert.equal(get('ship-play-score').textContent,'1 / 6 yulduz');assert.equal(stars[0].disabled,true);
 const sea=get('ship-game-sea');sea.fire('pointerdown',{pointerId:7,clientX:70,clientY:71});
 sea.fire('pointermove',{pointerId:7,clientX:110,clientY:71});
 sea.fire('pointerup',{pointerId:7});sea.fire('pointermove',{pointerId:7,clientX:150,clientY:71});
 assert.equal(get('ship-play-score').textContent,'3 / 6 yulduz');
 stars.slice(3).forEach(b=>b.fire('click'));assert.equal(get('ship-play-score').textContent,'6 / 6 yulduz');
 assert.match(get('ship-play-tip').textContent,/Barcha/);
 get('ship-play-reset').fire('click');assert.equal(get('ship-play-score').textContent,'0 / 6 yulduz');assert.ok(stars.every(b=>!b.disabled));
 game.close();assert.equal(get('ship-play').hidden,true);stars[0].fire('click');assert.equal(get('ship-play-score').textContent,'0 / 6 yulduz');
});
test('calm mode stops decorative animation independently of game and real stage',()=>{
 const {get}=gameDom();get('ship-motion').fire('click');
 assert.equal(get('card').classList.contains('motion-off'),true);assert.equal(get('ship-motion').getAttribute('aria-pressed'),'true');
 get('ship-play-open').fire('click');get('ship-play-close').fire('click');assert.equal(get('card').classList.contains('motion-off'),true);
 get('ship-motion').fire('click');assert.equal(get('card').classList.contains('motion-off'),false);
});
test('season and device time transitions cover all months, independent of finances',()=>{
 const sandbox={window:{}};vm.runInNewContext(code,sandbox);
 const at=(month,hour)=>sandbox.window.MEShip.environmentAt(new Date(2026,month,15,hour));
 const expected=['winter','winter','spring','spring','spring','summer','summer','summer','autumn','autumn','autumn','winter'];
 expected.forEach((season,month)=>{assert.equal(at(month,12).season,season);assert.equal(at(month,12).time,'day');});
 assert.equal(at(11,5).time,'night');assert.equal(at(11,6).time,'day');assert.equal(at(11,18).time,'day');assert.equal(at(11,19).time,'night');
});
test('seasonal decoration and islands stay local and are gated by real assessment, reset on workspace change',()=>{
 const sandbox={window:{}};vm.runInNewContext(code,sandbox);
 const nodes=new Map(),colors=[],islands=[];
 const make=()=>{const attrs={},handlers={};return {dataset:{},textContent:'',setAttribute(k,v){attrs[k]=v},getAttribute(k){return attrs[k]},addEventListener(k,f){handlers[k]=f},fire(k){handlers[k]?.()}}};
 const get=k=>{if(!nodes.has(k))nodes.set(k,make());return nodes.get(k)};
 const card=make();card.querySelectorAll=s=>s==='[data-sail]'?colors:islands;
 for(const sail of ['gold','mint','blue','rose']){const c=make();c.dataset.sail=sail;colors.push(c)}
 for(let i=0;i<5;i++)islands.push(make());
 const d=sandbox.window.MEShip.attachScenery(card,get);
 assert.ok(islands.every(b=>b.getAttribute('data-unlocked')==='false'));
 get('ship-season-preview').value='summer';get('ship-season-preview').fire('change');assert.equal(card.getAttribute('data-season'),'summer');
 get('ship-time-preview').value='night';get('ship-time-preview').fire('change');assert.equal(card.getAttribute('data-time'),'night');
 colors[2].fire('click');assert.equal(card.getAttribute('data-sail'),'blue');
 d.update(2);assert.deepEqual(islands.map(b=>b.getAttribute('data-unlocked')),['true','true','true','false','false']);
 islands[4].fire('click');assert.match(get('ship-island-tip').textContent,/tasdiqlanganda/);
 d.reset();assert.equal(card.getAttribute('data-sail'),'gold');assert.ok(islands.every(b=>b.getAttribute('data-unlocked')==='false'));
 assert.ok(code.includes('scenery.update(actual?.stage)'));assert.ok(!code.includes('scenery.update(demo)'));
});
test('large ship opens on demand, closes with back/cancel, and never requests financial writes',async()=>{
 const d=dom(),calls=[];
 let c={key:'A|2026-12',wid:'A',month:'2026-12',current:true,available:true,snapshot:{}};
 const request=async(path,options)=>{calls.push({path,options});return {workspace:c.wid,month:c.month,assessment:{stage:2,title:'Tinch suv'},enabled:false,sample_available:true};};
 const ui=d.attach({request,context:()=>c});await ui.refresh();
 const launch=d.get('ship-window-open'),win=d.get('ship-window'),back=d.get('ship-window-close');
 assert.equal(win.open,false);launch.fire('click');assert.equal(win.open,true);assert.equal(launch.getAttribute('aria-expanded'),'true');assert.equal(back.focused,true);
 d.samples[4].fire('click');assert.equal(d.get('ship-home-stage').textContent,'Tinch suv');
 back.fire('click');assert.equal(win.open,false);assert.equal(launch.getAttribute('aria-expanded'),'false');assert.equal(launch.focused,true);assert.equal(d.get('ship-mode').textContent,'ME MENTOR');
 launch.fire('click');let prevented=false;win.fire('cancel',{preventDefault(){prevented=true;}});assert.ok(prevented);assert.equal(win.open,false);
 launch.fire('click');ui.close();assert.equal(win.open,false);
 launch.fire('click');c={...c,wid:'B',key:'B|2026-12',snapshot:{}};await ui.refresh();assert.equal(win.open,false);
 assert.equal(calls.length,2);assert.ok(calls.every(x=>!x.options));
});
test('modal Telegram back handler is registered only while open and then removed',()=>{
 const nodes=new Map(),attrs=new Map,events=new Map;
 const get=id=>{if(!nodes.has(id))nodes.set(id,{open:false,showModal(){this.open=true;},close(){this.open=false;},focus(){},setAttribute(k,v){attrs.set(id+k,v);},addEventListener(k,fn){events.set(id+k,fn)}});return nodes.get(id)};
 let handler,shows=0,hides=0,closed=0,removed=0;const classes=new Set(),card={classList:{add:k=>classes.add(k),remove:k=>classes.delete(k)}};
 const sandbox={window:{Telegram:{WebApp:{BackButton:{onClick(fn){handler=fn},offClick(fn){assert.equal(fn,handler);removed++},show(){shows++},hide(){hides++}}}}},document:{body:card}};vm.runInNewContext(code,sandbox);
 const modal=sandbox.window.MEShip.attachWindow(card,get,()=>closed++);
 modal.open();modal.open();assert.equal(shows,1);assert.ok(classes.has('ship-window-open'));handler();assert.equal(hides,1);assert.equal(removed,1);assert.equal(closed,1);assert.ok(!classes.has('ship-window-open'));modal.close();assert.equal(closed,1);
});
