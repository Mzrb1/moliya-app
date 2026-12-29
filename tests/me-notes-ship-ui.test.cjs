'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const root=path.join(__dirname,'../me-notes-sahifalab'),html=fs.readFileSync(path.join(root,'finance-unified.html'),'utf8'),code=fs.readFileSync(path.join(root,'finance-ship.js'),'utf8'),unified=fs.readFileSync(path.join(root,'finance-unified.js'),'utf8'),sw=fs.readFileSync(path.join(root,'finance-sw.js'),'utf8');
test('ship is in existing home, after rapid entry, with all 4 original navigation items unchanged',()=>{
 const home=html.slice(html.indexOf('<section id="view-home">'),html.indexOf('<section id="view-records"'));
 assert.ok(home.indexOf('id="quick-form"')<home.indexOf('id="ship-card"'));
 assert.ok(home.includes('id="ship-detail"'));assert.ok(home.includes('id="ship-test-send"'));assert.equal((home.match(/data-ship-sample=/g)||[]).length,5);
 const nav=html.match(/<nav[^>]+class="bottom"[^>]*>[\s\S]*?<\/nav>/)?.[0]||html.match(/<div[^>]+class="bottom"[^>]*>[\s\S]*?<\/div>/)?.[0];
 assert.ok(nav);assert.equal((nav.match(/data-view=/g)||[]).length,4);for(const v of ['home','records','budget','report'])assert.ok(nav.includes('data-view="'+v+'"'));
});
test('assets load with versioned app and cached shell, no offline API cache and no token in browser',()=>{
 for(const f of ['finance-ship.css?v=20261229-ship-cartoon','finance-ship.js?v=20261229-ship-cartoon','finance-unified.js?v=20261229-ship-cartoon']){assert.ok(html.includes(f));assert.ok(sw.includes(f));}
 assert.ok(sw.includes('v32-ship-cartoon'));assert.ok(unified.includes('state.online&&!pending&&snapshot'));assert.ok(!code.includes('BOT_TOKEN'));assert.ok(!code.includes('localStorage'));assert.ok(code.includes('pointercancel'));assert.ok(code.includes('dataset.shipSample'));assert.ok(code.includes('ticket!==seq'));
});
// Simulate DOM interfaces used by this isolated module. Inject delayed signed API results
// to prove a reply for a prior account cannot overwrite the current card.
function dom(){
 const nodes=new Map(),samples=[];
 function node(id=''){
  const attrs={},listeners={},classes=new Set();
  return {id,style:{setProperty(){}},dataset:{},hidden:false,disabled:false,open:false,textContent:'',
   classList:{toggle(k,v){if(v)classes.add(k);else classes.delete(k);},add(k){classes.add(k)},remove(k){classes.delete(k)}},
   setAttribute(k,v){attrs[k]=v;},getAttribute(k){return attrs[k];},addEventListener(k,fn){listeners[k]=fn;},fire(k,e={}){return listeners[k]?.(e);},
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
 assert.equal(d.get('ship-stage').textContent,'B only');assert.equal(d.get('ship-notify').textContent,'GIF xabarlar: o‘chiq');
 d.samples[4].fire('click');assert.equal(d.get('ship-mode').textContent,'SINOV HOLATI');assert.equal(queue.length,2);assert.equal(d.get('ship-notify').disabled,true);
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
