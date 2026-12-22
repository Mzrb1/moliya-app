# ME Notes Telegram chat — bir xabarda xarajat

ME Notes Telegram chatida quyidagi xabarlarni qabul qiladigan sinov backend:
- 25 ming taksi
- tushlik 35000
- +3 mln oylik

## Ishga tushirish (Render)
Yangi Node web service yarating. Mavjud ME Notes static site o‘zgarmaydi.
- Repo: Mzrb1/moliya-app
- Branch: me-notes-sahifalab-diary
- Build: npm --prefix me-notes-bot install --omit=dev
- Start: node me-notes-bot/server.cjs
- Variables: BOT_TOKEN, TELEGRAM_WEBHOOK_SECRET, TURSO_DATABASE_URL,
  TURSO_AUTH_TOKEN, PUBLIC_BASE_URL.
- Telefon orqali ulashni osonlashtirish uchun ixtiyoriy AUTO_SET_WEBHOOK=true.
  Bu qiymat server ishga tushganida yangi webhookni o‘rnatadi (eskisini almashtiradi).
  Faqat eski webhookni almashtirishga tayyor bo‘lganda true qiling.
- PUBLIC_BASE_URL: xizmatning HTTPS Render domeni.
- TELEGRAM_WEBHOOK_SECRET: uzun tasodifiy harf/raqam/underscore/dash kod.
- Bot tokeni va Turso tokenini GitHub yoki chatga joylamang.

Server /health orqali tekshiriladi. AUTO_SET_WEBHOOK=true bo‘lsa, sog‘lom xizmat ishga tushganda webhook avtomatik o‘rnatiladi. Aks holda me-notes-bot ichida npm run webhook ni bir marta bajarish kerak.
ESLATMA: mavjud Telegram Serverless yoki boshqa webhook yangi webhook
o‘rnatilganda almashtiriladi. Ulashdan oldin tekshiring.

## Bir xabarda xarajatlar ro‘yxati

Telegram chatida **har bir xarajatni alohida qatordan** yozing:

```text
Tushlik 98000
18ming yo'lga
- 40 ming doriga
```

Bot ularni ajratadi, mos kategoriyaga yo‘naltiradi va bitta umumiy tasdiq yuboradi.
Sarlavha (`Xarajatlar:`), raqamlangan (`1.`, `2)`) yoki `-`, `•`
bilan belgilangan ro‘yxat ham ishlaydi. **Eng ko‘pi 20 qator**.
Bitta qatorda summa yoki izoh noto‘g‘ri bo‘lsa, **hech biri saqlanmaydi**:
qaysi qator xato ekani ko‘rsatiladi.

Ro‘yxatdagi yozuvlar bitta bazaviy tranzaksiyada saqlanadi va Telegram
bir xabarni qayta yuborsa, qayta hisoblanmaydi. `/bekor` bu safar
**oxirgi butun ro‘yxatni** bekor qiladi. Avvalgi bir qatorli xabarlar
avvalgidek ishlaydi. Mini App ro‘yxat kiritish hali alohida;
Telegram chat bazasi bilan Mini App brauzer xotirasi sinxronlashmagan.

## Buyruqlar
- /start: shaxsiy hisob yaratish va yordam
- /hisob: shaxsiy/oilaviy/biznes hisobni tanlash yoki qo‘shish
- 25 ming taksi, tushlik 35000: xarajat yozish
- +3 mln oylik: daromad yozish
- /limit Transport 100000: joriy oylik limit
- /hisobot: tanlangan hisob natijasi
- /taqsimot: Maosh kategoriyasidagi oylik daromadni 5 bo‘limga ajratib ko‘rsatish
- /bekor: tanlangan hisobdagi oxirgi yozuvni ko‘rsatish va tasdiqlash tugmasini chiqarish (bir bosishda o‘chirmaydi)

## Har bir xabar uchun aniq bekor qilish
- Endi har bir yangi kirim/xarajat tasdiq xabari ostida `↩️ Shu yozuvni bekor qilish` tugmasi bor. Tugma aynan shu yozuvning o‘zgarmas UUIDsiga bog‘langan: yangi yozuvlar yaratilsa ham eski tugma eskisini o‘chiradi.
- Bir xabarda 2–20 ta yozuv saqlansa, `↩️ Shu ro‘yxatni bekor qilish` tugmasi aynan o‘sha Telegram xabaridagi qolgan yozuvlarni o‘chiradi.
- Telegram UID va hisob egasi har safar tekshiriladi; boshqa odamning hisobiga tegib bo‘lmaydi. Oyni arxivlasangiz yoki hisobni yopsangiz, bekor qilish ishlamaydi.
- Bir marta o‘chirilgandan keyin tugma olib tashlanadi; takroriy bosish pulni ikki marta o‘zgartirmaydi. Telegram xabarini qayta yuborsa ham oldin bekor qilingan kirim/xarajat qayta yaratilmaydi.
- **Eski** bot xabarlaridagi `/bekor` oddiy buyruq bo‘lib qoladi — uni o‘sha eski xabarga bog‘lashning imkoni yo‘q. Endi u oxirgi yozuvni **faqat ko‘rsatadi** va tasdiqlash tugmasini so‘raydi; darhol o‘chirmaydi.
- Moliyaviy ma’lumotlar Turso’da qoladi, foydalanuvchining oldingi ma’lumotlari ommaviy migratsiya qilinmaydi.

## Ma'lumotlar chegarasi
Telegram chatdagi yozuvlar Turso bazasida saqlanadi.
Mini App ma'lumotlari hozircha brauzerning localStorage xotirasida.
Shuning uchun chat va Mini App yozuvlari avtomatik sinxronlanmaydi.
Sahifalab 1–2-darslari va kundalik ma'lumotlari o‘zgarmaydi.

## Sinovdan keyingi xavfsizlik vazifalari
- Mini App bilan Telegram orqali autentifikatsiyali sinxronlash.
- Xabar yuborish xatosida idempotent qayta jo‘natish.
- Hisoblangan ogohlantirishlarni parallel so‘rovlarda sinash.
- Backup/restore, audit, foydalanish shartlari.
- O‘zbekistondagi shaxsiy ma’lumotlar bo‘yicha talablarga moslikni tekshirish.

## Oylik avtomatik taqsimoti (faqat shaxsiy hisob)

`+5 mln oylik` yozilganda daromad **bir marta** bazaga yoziladi. Daromadning 2,5% Ehson, ehsondan keyingi summadan 10% Kelajak va 10% O‘yin-kulgi, oxirgi qoldiqdan 45% Ro‘zg‘or va 55% Biznes uchun reja ko‘rsatiladi. Bu ajratmalar xarajat ham, bank o‘tkazmasi ham emas.

Ro‘zg‘or kategoriyalariga vaqtinchalik limitlar proporsional hisoblanadi. `/limit Transport 100000` bu kategoriya uchun qat’iy limitni belgilaydi, qolgan yumshoq limitlar moslashadi. Agar qat’iy limitlar Ro‘zg‘or mablag‘idan ko‘p bo‘lsa, farq ogohlantiriladi — qattiq limit yoki qarz avtomatik o‘chirilmaydi.

Mini App'da Taqsimot va Limitlar bo‘limlari bor; ular **brauzer localStorage'ida** ishlaydi. Chatda shu funksiya **Turso** bazasidagi alohida yozuvlar bilan ishlaydi. Ikkisini qo‘shib jamlamang.


## Chat: kunlik qoldiq, haftalik tuzatish va kreditni yopish

- `/kun 850000` — joriy hisobdagi naqd va barcha kartalarning jami haqiqiy
  qoldig‘ini kun uchun saqlaydi. Hisobiy qoldiq bilan solishtiriladi, yangi
  kirim yoki chiqim avtomatik yozilmaydi. Oldingi `/qoldiq` oy boshiga tegishli.
- `/farq 50000 TASDIQ` — joriy kunda aniqlangan farq aynan shu summa bo‘lsa
  va foydalanuvchi uning yozilmagan xarajat ekanini tasdiqlasa, bitta
  Boshqa (standart hisobda Boshqa xarajatlar) yozuvi yaratadi.
  Bank o‘tkazmalari yoki unutilgan qarzni avval tegishli usulda yozing.
- `/hafta` — oxirgi 7 kunning qoldiq tekshiruvlari va tasdiqlangan yozuvlari.
  Har kuni ko‘ringan farq yig‘ilmaydi: bir xil farq takrorlanishi mumkin.
  Tarixiy farq o‘sha tekshiruv vaqtidagi qiymat, joriy balans emas.
- `/tuzat YYYY-MM-DD | 30000 | Transport` — o‘sha kundagi tasdiqlangan farq
  miqdori va kategoriyasini almashtiradi. 0 qiymat ushbu xarajatni olib
  tashlaydi. Ma’lum xarajat keyin kiritilsa, farq yozuvini kamaytiring.
- `/qarzlar` — faol bank krediti IDsi; `/kredit_hisob ID 1800000`
  ilovada bank ko‘rsatgan muddatidan oldin yopish summasini jadval
  qoldig‘i bilan solishtiradi. Foiz stavkasi taxmin qilinmaydi.
- `/kredit_yopish ID 1800000 2500000 TASDIQ` — faqat bank amalda yopilgach
  qayd etiladi. Bot pul o'tkazmaydi. Haqiqiy to‘lov pul balansidan ham,
  kredit jadvalidan ham ayriladi; kechilgan summa faqat jadval qoldig‘idan
  ayriladi. Tasdiq joriy jadval qoldig‘iga mos bo‘lishi shart.

Kunlik qoldiq qarz to‘lovlarining oylik saqlanishi sababli faqat bugungi
holat uchun jonli hisoblanadi. Haftalik ko‘rsatkichlar tekshiruv vaqtida
saqlangan; eski kunning bank to‘lovlarini taxmin qilmaydi. Yangi
ma’lumotlar egaga bog‘langan zaxira va hisobni to‘liq o‘chirish tizimida
ham saqlanadi. Mini App interfeysi va oddiy tezkor yozuv o‘zgarmagan.
