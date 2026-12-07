// 실행: node tests/sber.test.js
const assert = require('assert');
const S = require('../gagyebu/sber.js');

// 사용자가 보내준 실제 문자 형식 (카드번호 끝자리만 포함)
const real = [
  ['СЧЁТ0996 11:07 Перевод по СБП из Т-Банк +4000р от ЕКАТЕРИНА Р. Баланс: 101944.44р',
    { account: '계좌 0996', time: '11:07', amount: 4000, type: 'income', merchant: 'ЕКАТЕРИНА Р.', bank: 'Т-Банк', balance: 101944.44 }, 'income'],
  ['СЧЁТ0996 14:33 Перевод 3000р от Татьяна К. Баланс: 104 944.44р',
    { time: '14:33', amount: 3000, type: 'income', merchant: 'Татьяна К.', balance: 104944.44 }, 'income'],
  ['Счёт карты MIR-5832 11:39 Покупка 761р Rest Krzhizhanovsk Баланс: 101 985.44р',
    { account: 'MIR 5832', time: '11:39', amount: 761, type: 'expense', merchant: 'Rest Krzhizhanovsk', balance: 101985.44 }, 'dining'],
  ['Счёт карты MIR-5832 12:40 Покупка 545р ЯндексGo Баланс: 101 440.44р',
    { amount: 545, type: 'expense', merchant: 'ЯндексGo', balance: 101440.44 }, 'transport'],
  ['Счёт карты MIR-5832 18:20 Покупка 923.48р MAGNOLIY Баланс: 100 516.96р',
    { amount: 923.48, type: 'expense', merchant: 'MAGNOLIY', balance: 100516.96 }, 'grocery'],
];
// 스베르방크에서 흔한 다른 형식 (실제 문구와 다를 수 있음)
const other = [
  ['MIR-5832 09:15 Оплата 650р Билайн Баланс: 12 000р', { type: 'expense', amount: 650, merchant: 'Билайн' }, 'telecom'],
  ['Счёт карты MIR-5832 10:00 Выдача 5000р ATM 60001234 Баланс: 7000р', { type: 'cash', amount: 5000 }, 'cash'],
  ['СЧЁТ0996 10:30 Зачисление зарплаты 85 000р Баланс: 92 000р', { type: 'salary', amount: 85000 }, 'salary'],
  ['Счёт карты MIR-5832 13:10 Возврат покупки 761р Rest Krzhizhanovsk Баланс: 8 000р', { type: 'refund', amount: 761 }, 'refund'],
  ['СЧЁТ0996 16:45 Перевод для Иван И. 2000р Баланс: 6 000р', { type: 'transfer_out', amount: 2000, merchant: 'Иван И.' }, 'transfer_out'],
  ['Счёт карты MIR-5832 19:05 Покупка 12.99$ STEAM Баланс: 6 000р', { currency: 'USD', amount: 12.99 }, 'leisure'],
  ['Счёт карты MIR-5832 20:00 Покупка 1 234,50р Пятёрочка Баланс: 4 765,50р', { amount: 1234.5, balance: 4765.5 }, 'grocery'],
];

let pass = 0, total = 0;
for (const [txt, exp, cat] of [...real, ...other]) {
  total++;
  const r = S.parseOne(txt);
  try {
    assert.ok(r, 'parse failed');
    for (const k of Object.keys(exp)) assert.strictEqual(r[k], exp[k], k);
    assert.strictEqual(S.guessCategory(r.merchant, r.type), cat, 'category');
    pass++;
  } catch (e) { console.error(`✗ ${txt}\n   → ${JSON.stringify(r)} (${e.message})`); }
}

// 여러 통 한꺼번에 붙여넣기 + 인증번호 문자 걸러내기
total++;
const many = real.map((x) => x[0]).join('\n') + '\nПароль для входа: 12345. Никому не сообщайте';
const res = S.parseMany(many);
try { assert.strictEqual(res.ok.length, 5); assert.strictEqual(res.failed.length, 1); pass++; }
catch (e) { console.error('✗ parseMany', res.ok.length, res.failed); }

// 배운 분류가 우선
total++;
try { assert.strictEqual(S.guessCategory('MAGNOLIY', 'expense', { magnoliy: 'shopping' }), 'shopping'); pass++; }
catch (e) { console.error('✗ learned'); }
// 짧은 단어 경계: "Forest Park"는 rest(외식)가 아닌 park(여가)
total++;
try { assert.strictEqual(S.guessCategory('Forest Park', 'expense'), 'leisure'); pass++; } catch (e) { console.error('✗ boundary'); }

console.log(`${pass}/${total} 통과`);
if (pass !== total) process.exit(1);
