# Standard 1.0 — xavfsiz birinchi bosqich
- 7 kirim / 14 iste'mol kategoriyasi: mavjud yozuvlarga read-only hisobot proyeksiyasi. Asl kategoriyalar, foydalanuvchi kalit so'zlari va hamyonlar saqlanadi. Biznes hisoblari alohida.
- Eski lug'at va mijoz aliaslari ustuvor; qo'shimcha so'zlar faqat fallback. Noaniq yozuvlar qo'lda tekshiriladi.
- Hisobot ichida muddatli to'lov (jami ustama, APR emas), CPW, birlik narxi, rejali yig'im, IQ qalqoni, tasdiqlangan audit, 3x qoida. 72 soat hozircha matnli tavsiya.
- Mavjud jamg'arma, oy qoldig'i, qarz, taqsimot va maqsadlar jadvallari o'zgartirilmagan. Rejalashtirish natijasi tranzaksiya emas.
- Keyingi bosqich: yangi workspace uchun versiyalangan standart kategoriya tanlovi, tarixiy yozuvlar uchun rozilik bilan mapping, davr/mavsum va takrorlanish metama'lumotlari, audit dalillari va 72 soat eslatmasi, Telegram/Mini App real QA. Qarz asosiy summasini foizdan ajratish uchun haqiqiy shartnoma ma'lumoti kerak.
- PR sinovdan o'tmaguncha production deploy yo'q. 12 oylik sun'iy ledger bilan keyingi integratsion sinov talab etiladi.

## Bosqich 2
Yangi shaxsiy/oilaviy hisoblar uchun ME_NOTES_STANDARD_NEW=1 opt-in rejimi. Yaratilishda s1- ID prefiksi saqlanadi (o‘tgan hisoblar o‘zgarmaydi, yangi jadval yo‘q). Flagni o‘chirish faqat kelgusida ochiladigan hisoblarga ta’sir qiladi. 14 iste'mol + 2 alohida hisob-kitob kategoriyasi. 12 oylik haqiqiy in-memory libSQL integratsiya testi. Production flag yoqilmagan.

## Qarzdorlik oynasi
Tezkor yozuvda qarz kalit so‘zi yoki mavjud qarz parseri tanigan jumla ichki yordamchini ochadi. Yozuv tozalanganda yoki navbatga xavfsiz saqlanganda yopiladi; server tasdiqlashi alohida ko‘rsatiladi. Qo‘lda qarz oynasi odatda yopiq, joriy hisob/oyda qo‘lda ochilgan holat saqlanadi, muvaffaqiyatli qo‘lda amal tugagach yopiladi. Pul hisoblash qoidalari o‘zgarmagan.
