// 실행: node tests/krw.test.js
// 모든 고객·번호·금액은 가짜입니다.
const assert = require('assert');
const K = require('../booking/krw.js');
const B = require('../booking/core.js');

let pass = 0;
const t = (name, fn) => { fn(); pass++; console.log('✓', name); };

t('루블 → 원화 환산, 부가세 원 미만 버림', () => {
  const inv = { rate: 17.33, taxType: 'taxed', lines: [{ kind: 'hotel', currency: 'RUB', price: 5100, qty: 2, days: 30 }] };
  const r = K.totals(inv);
  assert.strictEqual(r.lines[0].unitKrw, Math.round(5100 * 2 * 17.33)); // 176,766
  assert.strictEqual(r.supply, 176766 * 30);                          // 5,302,980
  assert.strictEqual(r.vat, Math.floor(5302980 * 0.1));               // 530,298
  assert.strictEqual(r.total, 5302980 + 530298);
  assert.strictEqual(r.rub, 306000);
});

t('여러 품목(숙박·버스·원화 도시락), 영세율', () => {
  const inv = { rate: 18, taxType: 'zero', lines: [
    { kind: 'hotel', currency: 'RUB', price: 5000, qty: 1, days: 10 },
    { kind: 'bus', currency: 'RUB', price: 20000, qty: 1, days: 22 },
    { kind: 'lunch', currency: 'KRW', price: 9000, qty: 5, days: 20 },
  ] };
  const r = K.totals(inv);
  assert.deepStrictEqual(r.lines.map((l) => l.amount), [900000, 7920000, 900000]);
  assert.strictEqual(r.vat, 0);
  assert.strictEqual(r.total, 9720000);
});

t('예약 → 숙박 줄 (같은 날짜·판매가는 한 줄로 묶음)', () => {
  const lines = K.linesFromBookings([
    { id: 'a', checkIn: '2026-10-01', checkOut: '2026-11-01', saleRate: 5100, persons: 1 },
    { id: 'b', checkIn: '2026-10-01', checkOut: '2026-11-01', saleRate: 5100, persons: 1 },
    { id: 'c', checkIn: '2026-10-05', checkOut: '2026-10-10', saleRate: 5600 },
  ]);
  assert.strictEqual(lines.length, 2);
  assert.strictEqual(lines[0].desc, '호텔 숙박비 2인 (10.1~11.1)');
  assert.strictEqual(lines[0].qty, 2);
  assert.strictEqual(lines[0].days, 31);
  assert.deepStrictEqual(lines[0].bookingIds, ['a', 'b']);
  assert.strictEqual(lines[1].days, 5);
});

t('인보이스 번호·지불 기한·세금계산서 기한', () => {
  assert.strictEqual(K.nextInvoiceNo([{ no: '2026-AB-004' }, { no: '2026-AB-002' }, { no: '2025-AB-009' }, { no: '2026-CD-010' }], 'ab', 2026), '2026-AB-005');
  assert.strictEqual(K.nextInvoiceNo([], 'AB', 2027), '2027-AB-001');
  assert.strictEqual(K.dueDate('2026-10-01', 14), '2026-10-15');
  assert.strictEqual(K.taxDeadline('2026-10-20'), '2026-11-10');
  assert.strictEqual(K.taxDeadline('2026-12-03'), '2027-01-10');
});

t('상태: 작성 → 입금 대기 → 기한 지남 → 세금계산서 대기 → 완료', () => {
  const inv = { issueDate: '2026-10-01', dueDate: '2026-10-15', lines: [] };
  assert.strictEqual(K.statusOf(inv, '2026-10-02'), 'draft');
  inv.sentAt = '2026-10-01';
  assert.strictEqual(K.statusOf(inv, '2026-10-10'), 'sent');
  assert.strictEqual(K.statusOf(inv, '2026-10-16'), 'overdue');
  inv.paid = { date: '2026-10-14', amount: 1000 };
  assert.strictEqual(K.statusOf(inv, '2026-10-20'), 'paid');
  assert.strictEqual(K.statusOf(inv, '2026-11-08'), 'taxLate');
  inv.tax = { approvalNo: '20261014-00000000-00000000' };
  assert.strictEqual(K.statusOf(inv, '2026-11-20'), 'done');
});

t('입금액 점검: 부가세 빠진 입금 알아보기', () => {
  const inv = { rate: 10, taxType: 'taxed', lines: [{ currency: 'RUB', price: 1000, qty: 1, days: 10 }], paid: { amount: 100000 } };
  const w = K.checkInvoice(inv, { bizNo: '000-00-00000' });
  assert.ok(w.some((x) => /부가세 10,000원가 덜/.test(x.msg)), JSON.stringify(w));
  inv.paid.amount = 110000;
  assert.strictEqual(K.checkInvoice(inv, { bizNo: '000-00-00000' }).length, 0);
  assert.ok(K.checkInvoice({ lines: [{ currency: 'RUB', price: 1 }] }, {}).some((x) => x.level === 'error'));
});

t('세금계산서 정리표: 줄별 세액 합 = 전체 세액, 4줄 넘으면 합침', () => {
  const lines = [1, 2, 3].map((i) => ({ desc: `품목${i}`, currency: 'KRW', price: 33333, qty: 1, days: 1 }));
  const inv = { no: '2026-AB-001', taxType: 'taxed', lines, issueDate: '2026-10-01', paid: { date: '2026-10-05', amount: 109998 } };
  const s = K.taxInvoiceSheet(inv, { bizNo: '000-00-00000', name: '(주)테스트', taxEmail: 'tax@example.com' });
  assert.strictEqual(s.writeDate, '2026-10-05');
  assert.strictEqual(s.receipt, '영수');
  assert.strictEqual(s.deadline, '2026-11-10');
  assert.strictEqual(s.items.reduce((x, i) => x + i.vat, 0), s.vat);
  assert.strictEqual(s.vat, Math.floor(99999 * 0.1));
  const many = K.taxInvoiceSheet({ ...inv, lines: [...lines, ...lines] }, {});
  assert.strictEqual(many.items.length, 1);
  assert.ok(many.items[0].name.includes('외 5건'));
});

t('메일 문안', () => {
  const s = { supName: '테스트상사', supCeo: '홍길동', supEmail: 'sup@example.com', supBank: '테스트은행', supAccount: '000-0000', supHolder: '홍길동', senderName: '김철수' };
  const c = { name: '(주)테스트', email: 'buyer@example.com', contactName: '박 부장', bizNo: '000-00-00000' };
  const inv = { no: '2026-AB-001', rate: 10, taxType: 'taxed', dueDate: '2026-10-15', lines: [{ kind: 'hotel', currency: 'RUB', price: 1000, qty: 1, days: 10 }], paid: { date: '2026-10-05', amount: 110000 } };
  const m = K.drafts.clientInvoice(inv, c, s);
  assert.strictEqual(m.to, 'buyer@example.com');
  assert.ok(m.body.includes('110,000원') && m.body.includes('2026.10.15') && m.body.includes('테스트상사 명의'));
  const r = K.drafts.taxRequest(inv, c, s);
  assert.strictEqual(r.to, 'sup@example.com');
  assert.ok(r.body.startsWith('홍길동 대표님') && r.body.includes('사업자번호: 000-00-00000') && r.body.includes('영수'));
});

t('월 요약과 예약 이익', () => {
  const invs = [
    { issueDate: '2026-10-01', rate: 10, taxType: 'taxed', lines: [{ currency: 'RUB', price: 1000, qty: 1, days: 10 }], paid: { date: '2026-10-05', amount: 110000 } },
    { issueDate: '2026-10-20', rate: 10, taxType: 'taxed', lines: [{ currency: 'RUB', price: 1000, qty: 1, days: 1 }] },
  ];
  const s = K.monthSummary(invs, '2026-10');
  assert.strictEqual(s.issuedCount, 2);
  assert.strictEqual(s.received, 110000);
  assert.strictEqual(s.vat, 10000);
  assert.strictEqual(s.taxPending, 1);
  const p = K.bookingProfit({ checkIn: '2026-12-15', checkOut: '2026-12-21', roomRate: 4000, breakfast: 500, saleRate: 5000, persons: 1, invoiceTotal: 27000 }, B);
  assert.deepStrictEqual(p, { sale: 30000, cost: 27000, commission: 4800, profit: 7800 });
});

console.log(`\n${pass}개 통과`);
