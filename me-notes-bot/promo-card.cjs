'use strict';
const {readFileSync}=require('node:fs');
const {join}=require('node:path');
const BOT='https://t.me/ME_notes_bot';
const SHARE='https://t.me/share/url?url='+encodeURIComponent(BOT)+'&text='+encodeURIComponent('ME Notes — Pulingizni boshqarishni o‘rganing. Sodda. Qulay. Bepul.');
const BANNER=Buffer.from(readFileSync(join(__dirname,'promo-image.b64'),'utf8').trim(),'base64');
function buildPromo(chat,photo){
 return {method:'sendPhoto',params:{chat_id:chat,photo:photo||BANNER,reply_markup:{inline_keyboard:[[{text:'Botni ochish',url:BOT}],[{text:'↗ Do‘stlarga ulashish',url:SHARE}]]}}};
}
async function sendPromo(api,chat,message){
 const photos=message?.reply_to_message?.photo;
 const photo=Array.isArray(photos)?photos.at(-1)?.file_id:undefined;
 const result=buildPromo(chat,photo);
 return api(result.method,result.params);
}
module.exports={buildPromo,sendPromo};
