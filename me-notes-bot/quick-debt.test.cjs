'use strict';
const assert=require('node:assert/strict');
const {test}=require('node:test');
const F=require('../me-notes-sahifalab/finance-core.js');
const rows=[
 {id:'a',name:'Akam',principal:200000,start_month:'2026-11'},
 {id:'b',name:'Akamdan',principal:550000,start_month:'2026-12'},
 {id:'n',name:'Nodir',principal:50000,start_month:'2026-12'},
 {id:'bank',name:'Akam',debt_kind:'bank',principal:900000,start_month:'2026-12'}
];
test('borrowing, suffix and spelling',()=>assert.deepEqual(F.parseDebtQuick('Jamshiddan 500 ming qarz ollim'),{action:'debt_create',name:'Jamshid',amount:500000}));
test('repayment with currency and suffix',()=>assert.deepEqual(F.parseDebtQuick('Akamga 200 000 soʻm qarzni qaytardim'),{action:'debt_payment',name:'Akam',amount:200000}));
test('ordinary income and expense remain unchanged',()=>{assert.equal(F.parseDebtQuick('1000000 avans oldim'),null);assert.equal(F.parseFast('1000000 avans oldim','personal').kind,'income');assert.equal(F.parseDebtQuick('25 ming taksi'),null);assert.equal(F.parseFast('25 ming taksi','personal').kind,'expense');});
test('partial repayment across matching loans, older months first',()=>assert.deepEqual(F.debtPaymentPlan(rows,'Akam',300000),{payments:[{debt_id:'a',amount:200000},{debt_id:'b',amount:100000}],remaining:450000}));
test('full repayment and bank/other creditor isolation',()=>{const p=F.debtPaymentPlan(rows,'Akam',750000);assert.equal(p.remaining,0);assert.deepEqual(p.payments.map(x=>x.debt_id),['a','b']);});
test('overpayment and missing creditor cannot modify balance',()=>{assert.throws(()=>F.debtPaymentPlan(rows,'Akam',750001));assert.throws(()=>F.debtPaymentPlan(rows,'Jamshid',1));});
test('prior payments reduce available principal',()=>{const p=F.debtPaymentPlan([{...rows[0],paid_before:100000},rows[1]],'Akam',150000);assert.equal(p.remaining,500000);assert.deepEqual(p.payments,[{debt_id:'a',amount:100000},{debt_id:'b',amount:50000}]);});
test('invalid and mixed batch debt input blocked',()=>{assert.equal(F.parseDebtQuick('Akamga 0 ming qarzni qaytardim').invalid,true);assert.equal(F.parseDebtQuick('Akamdan 200 ming qarz oldim\n25 ming taksi').invalid,true);});
test('debt cash stays outside income and ordinary expense',()=>assert.deepEqual(F.debtCash([{...rows[0],paid_month:200000},rows[1]],'2026-12'),{received:550000,paid:200000}));

test('natural Uzbek possessive debt text, joined amount and legacy notes',()=>{
 assert.deepEqual(F.parseDebtQuick('Akamga 200ming qarzimni qaytardim'),{action:'debt_payment',name:'Akam',amount:200000});
 assert.deepEqual(F.parseDebtQuick('Akamga 200 ming qarzimni to‘ladim'),{action:'debt_payment',name:'Akam',amount:200000});
 assert.deepEqual(F.parseDebtQuick('Nodirga 50ming qarzimni yopdim'),{action:'debt_payment',name:'Nodir',amount:50000});
 assert.deepEqual(F.parseDebtQuick('Jamshiddan 300ming qarz oldim'),{action:'debt_create',name:'Jamshid',amount:300000});
 assert.deepEqual(F.debtFromExpense('Akamga qarzimni qaytardim',200000),{action:'debt_payment',name:'Akam',amount:200000});
 assert.equal(F.parseDebtQuick('Akamga 0ming qarzimni qaytardim').invalid,true);
 assert.equal(F.parseDebtQuick('Akamga 200ming qarzimni qaytardim\n25 ming taksi').invalid,true);
 assert.equal(F.debtPaymentPlan([{id:'a',name:'Akam',principal:750000,start_month:'2026-12'}],'Akam',200000).remaining,550000);
});

test('Natural debt verbs without the word qarz, names and non-debt exclusions',()=>{
 const examples=[
  [
    "Akamga 200ming berdim",
    {
      "action": "debt_payment",
      "name": "Akam",
      "amount": 200000,
      "implicit": true
    }
  ],
  [
    "Akamga 200 ming qaytardim",
    {
      "action": "debt_payment",
      "name": "Akam",
      "amount": 200000,
      "implicit": true
    }
  ],
  [
    "Akamga 200 ming pulni qaytarib berdim",
    {
      "action": "debt_payment",
      "name": "Akam",
      "amount": 200000,
      "implicit": true
    }
  ],
  [
    "Akamga 200 ming to‘lab berdim",
    {
      "action": "debt_payment",
      "name": "Akam",
      "amount": 200000,
      "implicit": true
    }
  ],
  [
    "Akamga 200 ming uzdim",
    {
      "action": "debt_payment",
      "name": "Akam",
      "amount": 200000,
      "implicit": true
    }
  ],
  [
    "Nodirga 50 ming yopdim",
    {
      "action": "debt_payment",
      "name": "Nodir",
      "amount": 50000,
      "implicit": true
    }
  ],
  [
    "Nodirga 50 ming o‘tkazdim",
    {
      "action": "debt_payment",
      "name": "Nodir",
      "amount": 50000,
      "implicit": true
    }
  ],
  [
    "Akamga 200 ming berib yubordim",
    {
      "action": "debt_payment",
      "name": "Akam",
      "amount": 200000,
      "implicit": true
    }
  ],
  [
    "Jamshiddan 300ming oldim",
    {
      "action": "debt_create",
      "name": "Jamshid",
      "amount": 300000,
      "implicit": true
    }
  ],
  [
    "Jamshiddan 300 ming olib turdim",
    {
      "action": "debt_create",
      "name": "Jamshid",
      "amount": 300000,
      "implicit": true
    }
  ],
  [
    "Jamshiddan 300 ming pul oldim",
    {
      "action": "debt_create",
      "name": "Jamshid",
      "amount": 300000,
      "implicit": true
    }
  ],
  [
    "200 ming Akamga berdim",
    {
      "action": "debt_payment",
      "name": "Akam",
      "amount": 200000,
      "implicit": true
    }
  ],
  [
    "Akamga 200 000 so‘m berdim",
    {
      "action": "debt_payment",
      "name": "Akam",
      "amount": 200000,
      "implicit": true
    }
  ],
  [
    "Akamdan 2,5 mln oldim",
    {
      "action": "debt_create",
      "name": "Akam",
      "amount": 2500000,
      "implicit": true
    }
  ],
  [
    "Akamga 200ming qarzimni qaytardim",
    {
      "action": "debt_payment",
      "name": "Akam",
      "amount": 200000
    }
  ],
  [
    "Jamshiddan 300 ming qarzga oldim",
    {
      "action": "debt_create",
      "name": "Jamshid",
      "amount": 300000
    }
  ],
  [
    "Akamga 200 ming qarz berdim",
    {
      "invalid": true
    }
  ],
  [
    "Akamga 0 ming berdim",
    {
      "invalid": true
    }
  ],
  [
    "Akamga 200 ming berdim\n25 ming taksi",
    {
      "invalid": true
    }
  ],
  [
    "1000000 avans oldim",
    null
  ],
  [
    "100 ming oylik oldim",
    null
  ],
  [
    "25 ming taksi",
    null
  ],
  [
    "Taksiga 25 ming berdim",
    null
  ],
  [
    "Do‘kondan 25 ming oldim",
    null
  ],
  [
    "Bankdan 200 ming oldim",
    null
  ],
  [
    "Ishxonadan 300 ming oldim",
    null
  ],
  [
    "Akasi uchun 200 ming berdim",
    null
  ],
  [
    "Akamdan 200 ming sovg‘a oldim",
    null
  ],
  [
    "Akamga 200 ming ovqat uchun berdim",
    null
  ],
  [
    "Akamdan 100 ming ish haqi oldim",
    null
  ]
];
 for(const [input,expected] of examples)assert.deepEqual(F.parseDebtQuick(input),expected,input);
});
