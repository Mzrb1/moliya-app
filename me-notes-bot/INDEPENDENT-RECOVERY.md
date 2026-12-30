# ME Notes — mustaqil shifrlangan tiklash sinovi

Bu operator uchun qo‘shimcha **qo‘lda** ishlatiladigan yordamchi. Botning amaldagi avtomatik har kunlik zaxirasi Turso ichida qoladi. Mazkur vosita tayyor kundalik shifrlangan snapshotni boshqa joyga eksport qilish va manba yo‘qolganda **yangi, alohida mahalliy libSQL fayliga** tiklash imkonini beradi. Bu avtomatik off-site storage, to‘liq Turso xizmatini tiklash, yoki ishlab turgan bazaga recovery emas.

## Xavfsizlik talablari

- Ishlab turgan baza ma’lumotlarini sinov uchun o‘chirmang, o‘zgartirmang yoki yangi joyga ko‘chirmang. Dastlab sintetik QA bazasi va alohida Telegram hisoblaridan foydalaning.
- Snapshot AES-256-GCM va SHA-256 bilan tekshiriladi. Eksport faqat aniq Telegram egasi, sana va hali mavjud membershipga mos snapshot uchun; chiqariladigan fayl shifrlangan.
- Operator ruxsati va o‘qish uchun ajratilgan Turso credential talab etiladi. Kalitni faqat xavfsiz env orqali kiriting, args, GitHub, chat, log yoki zaxira fayliga kiritmang. Kalit yo‘qolsa nusxani tiklab bo‘lmaydi.
- Nusxani alohida nazoratli, shifrlangan joyda saqlang (kalitdan va manbadan mustaqil). Faqat zarur operatorlar kirishi mumkin. 30 kunlik retention va foydalanuvchining butunlay o‘chirish talablari tashqi nusxalarga ham joriy etilmaguncha real ma’lumotlarni avtomatik eksport qilmang.
- Tiklash **faqat mavjud bo‘lmagan yangi mahalliy faylni** yaratadi. Turso URL, oldingi DB, begona egaga mos nusxa, noto‘g‘ri/shikastlangan kalit, boshqa egaga/hisobga oid qator va schema mos kelmasligi rad etiladi. Paketdagi SQL bajarilmaydi, faqat parametrli INSERT, ma'lum jadvallar. Yozuvlar atomik; natija qator soni va SQLite integrity_check bilan tekshiriladi.
- Tiklangan lokal DB oddiy SQLite fayli (shifrlangan emas); ruxsatlari 0600. Uni faqat disk shifrlangan sinov muhitida oching, ish tugagach xavfsiz yo‘qoting. Hech qachon keyingi production deploy manbasi sifatida o‘zboshimcha ishlatmang.
- Qamrov: kundalik logical snapshotga kiritilgan moliya, workspace, limit, qarz, kalendar, eslatma sozlamalari, oy arxivlari va retry markerlari. Admin/AI/Telegram tokenlari, to‘lov provayderlari, xabar tarixi, shifrlash kaliti va snapshotga kiritilmagan operatsion jadvallar to‘liq servis zaxirasi sifatida tiklanmaydi. Live servisga ko‘chirish yoki eslatmalarni yoqish alohida rozilik va recovery runbook talab qiladi.

## Qo‘lda tiklash (faqat operator)

Repo ichida Node kutubxonalari o‘rnatilgan bo‘lishi kerak. Turso read-only URL/token va recovery keyni xavfsiz env orqali kiriting. Quyidagi UID va sanalar namunaviy; aniq egani avval tekshiring.

```sh
cd me-notes-bot
node scripts/independent-backup.cjs export UID YYYY-MM-DD /secure/new-envelope.json
# Alohida kompyuterda faqat recovery key va encrypted envelope kerak; Turso tokeni kerak emas.
node scripts/independent-backup.cjs restore-local UID /secure/new-envelope.json /secure/new-restored.db
```

## Dalil va qolgan mezonlar

`node --test me-notes-bot/tests/isolation-recovery.test.cjs` real file-backed libSQL klienti va real signed Mini App HTTP handlerini ishlatadi, ikkita sintetik egani ajratadi; boshqa egaga tegishli ledger/eksport/kalendar/eslatma/coach/kema, kirim, limit, qarz va tahrirni rad etadi. Chet yozuv o‘chirish amali hech qatorga ta’sir qilmaydi. Shifrlangan nusxani chiqarib, manba DBni yopadi va o‘chiradi, so‘ng yangi fayl va alohida Node processga tiklaydi. Snapshotdagi tiplashtirilgan qatorlar, balans, qarz, limit, retry va egalar chegarasi solishtiriladi. Xato kalit, noto‘g‘ri egasi, buzilgan paket va mavjud/remote target rad etiladi.

Bu dalil **mahalliy libSQL** uchun; hali mustaqil remote Turso QA credentiallari tasdiqlanmagan. Real remote sinovdan avval test DB URLi, alohida bot tokeni va synthetic ma’lumotlardan foydalanish tasdiqlansin. Doimiy tashqi backup storage, uning monitoringi, key custody/retention, butun Turso service recovery va real Android ikki akkaunt sinovi hali tashqi tekshiruv mezonlari bo‘lib qoladi.
