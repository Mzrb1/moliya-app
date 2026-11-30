'use strict';
const BOT='https://t.me/ME_notes_bot';
const SHARE='https://t.me/share/url?url='+encodeURIComponent(BOT)+'&text='+encodeURIComponent('ME Notes — Pulingizni boshqarishni o‘rganing. Sodda. Qulay. Bepul.');
const CAPTION='<b>ME Notes</b>\n\nPulingizni boshqarishni o‘rganing.\n\n<b>Sodda. Qulay. Bepul.</b>\n\nManAmaN mahsuloti';
function buildPromo(chat,photo){
 const base={chat_id:chat,parse_mode:'HTML',reply_markup:{inline_keyboard:[[{text:'Botni ochish',url:BOT}],[{text:'↗ Do‘stlarga ulashish',url:SHARE}]]}};
 return photo?{method:'sendPhoto',params:{...base,photo,caption:CAPTION}}:{method:'sendMessage',params:{...base,text:CAPTION,link_preview_options:{is_disabled:true}}};
}
async function sendPromo(api,chat,message){
 const photos=message?.reply_to_message?.photo;
 const photo=Array.isArray(photos)?photos.at(-1)?.file_id:undefined;
 const result=buildPromo(chat,photo);
 return api(result.method,result.params);
}
module.exports={buildPromo,sendPromo};
