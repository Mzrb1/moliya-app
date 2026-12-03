# Qarzdorlik — sinov bosqichi
- 3–24 oy, foizsiz qarz, muddatni tanlash va qisman to‘lov; mavjud Ehson/Kelajak/O‘yin-kulgi bazasi saqlanadi.
- Tavsiya mezoni: boshqa qarzlar uchun ajratmalardan keyingi erkin taqsimotning 25%; bu mahsulot taxmini, shartnoma emas.
- Qarzlar va to‘lovlar alohida jadvallarda, hisob egasi bilan chegaralangan. Joriy oy uchun amallar.
- Hali productionga chiqarilmasin: naqd balansga qarz kirimi va asosiy qarz qaytarilishi integratsiyasi, kredit foizlari, qarz berish, zaxira/eksport/oylik tozalash, chat tasdiqlash va kengroq menyu, to‘liq SQL va real qurilma QA qolgan.
- node --test me-notes-bot/debt-planning.test.cjs

Ikkinchi bosqichda qarz pul oqimi, boshlang‘ich qoldiq, zaxira/eksport, oylik tozalash himoyasi va menyu qisqartirish kiritildi. Bank kreditlari, berilgan qarzlar, chatdagi tasdiqlash va telefon sinovi qolgan. API integratsiya testi qo‘shildi.

Yangilanish: muddat 1–24 oy; eski 3–24 CHECK cheklovi mavjud qarzlar va to‘lovlar saqlangan holda atomik migratsiya qilinadi.
