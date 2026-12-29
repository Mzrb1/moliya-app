'use strict';
// Keep JSON sends and existing photo upload behavior unchanged; support GIF bytes.
function telegramBody(method,params){
 const photo=method==='sendPhoto'&&Buffer.isBuffer(params.photo);
 const animation=method==='sendAnimation'&&Buffer.isBuffer(params.animation);
 if(!photo&&!animation)return {body:JSON.stringify(params),headers:{'content-type':'application/json'}};
 const body=new FormData();
 for(const [key,value] of Object.entries(params)){
  if(key==='photo'&&photo)body.append(key,new Blob([value],{type:'image/png'}),'me-notes.png');
  else if(key==='animation'&&animation)body.append(key,new Blob([value],{type:'image/gif'}),'me-notes-kema.gif');
  else body.append(key,typeof value==='object'?JSON.stringify(value):String(value));
 }
 return {body,headers:undefined};
}
module.exports={telegramBody};
