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
 for(const f of ['finance-ship.css?v=20261229-ship','finance-ship.js?v=20261229-ship','finance-unified.js?v=20261229-ship']){assert.ok(html.includes(f));assert.ok(sw.includes(f));}
 assert.ok(sw.includes('v31-ship'));assert.ok(unified.includes('state.online&&!pending&&snapshot'));assert.ok(!code.includes('BOT_TOKEN'));assert.ok(!code.includes('localStorage'));assert.ok(code.includes('pointercancel'));assert.ok(code.includes('dataset.shipSample'));assert.ok(code.includes('ticket!==seq'));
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
