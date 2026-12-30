// 실행: node tests/booking.test.js
// 모든 이름·번호·금액은 형식만 실제와 같게 만든 가짜 데이터입니다.
const assert = require('assert');
const B = require('../booking/core.js');

let pass = 0;
const t = (name, fn) => { fn(); pass++; console.log('✓', name); };

// ---------- 기본 계산 ----------
t('박수·객실료·커미션 (객실료만, 조식 제외)', () => {
  const b = { checkIn: '2026-12-15', checkOut: '2026-12-21', roomRate: 4700, breakfast: 900 };
  assert.strictEqual(B.nights(b), 6);
  assert.strictEqual(B.roomAmount(b), 28200);
  assert.strictEqual(B.expectedInvoice(b), 33600);
  assert.strictEqual(B.commissionOf(b), 5640);
});

t('날짜·숫자 변환', () => {
  assert.strictEqual(B.toYmd(46297), '2026-10-02'); // 엑셀 일련번호
  assert.strictEqual(B.toYmd('15.12.2026'), '2026-12-15');
  assert.strictEqual(B.toNum('33 600.00'), 33600);
  assert.strictEqual(B.toNum('1 234,50'), 1234.5);
  assert.deepStrictEqual(B.splitNos('1000001/1000002'), ['1000001', '1000002']);
  assert.strictEqual(B.normNo('1000001И'), '1000001');
});

t('단계 판정', () => {
  assert.strictEqual(B.stageOf({}), 'new');
  assert.strictEqual(B.stageOf({ requestedAt: '2026-12-01' }), 'requested');
  assert.strictEqual(B.stageOf({ requestedAt: '2026-12-01', invoiceNo: '1И' }), 'invoiced');
  assert.strictEqual(B.stageOf({ invoiceNo: '1И', payRequestedAt: '2026-12-02' }), 'awaiting_proof');
  assert.strictEqual(B.stageOf({ payRequestedAt: '2026-12-02', paidAt: '2026-12-03' }), 'paid');
  assert.strictEqual(B.waitingDays({ requestedAt: '2026-12-01' }, '2026-12-04'), 3);
});

t('청구서 점검: 금액 차이·계좌 변경 경고', () => {
  const b = { checkIn: '2026-12-15', checkOut: '2026-12-21', roomRate: 4700, breakfast: 900, invoiceTotal: 36000, invoiceAccount: '40702810000000000002' };
  const out = B.checkBooking(b, ['40702810000000000001']);
  assert.ok(out.some((x) => x.level === 'warn' && /예상 금액/.test(x.msg)));
  assert.ok(out.some((x) => x.level === 'error' && /계좌/.test(x.msg)));
  assert.strictEqual(B.checkBooking({ ...b, invoiceTotal: 33600, invoiceAccount: '40702810000000000001' }, ['40702810000000000001']).length, 0);
});

// ---------- 에이전트 보고서 ----------
// 호텔 보고서와 같은 모양의 표 (엑셀 일련번호 날짜 포함)
const D = (s) => (Date.UTC(...s.split('-').map((v, i) => (i === 1 ? v - 1 : +v))) / 86400000) + 25569;
function reportRows(month, lines, totals) {
  const [y, m] = month.split('-');
  const last = new Date(Date.UTC(+y, +m, 0)).getUTCDate();
  return [
    [], [],
    ['', 'Отчет Агента ООО "Тест"'],
    ['', 'Агентский договор №0 от «1» января 2026г.'],
    ['', 'Услуги проживания '],
    ['', `Период c 01.${m}.${y} по ${last}.${m}.${y} (долгосрочные бронирования)`],
    [],
    ['', '№ Брони', 'ФИО /Гость', 'Дата заезда', 'Дата выезда', 'Тариф за 1 сутки (РУБ.)', 'Кол-во суток',
      'Итого сумма проживания за бронь  (РУБ)', 'Итого сумма проживания за бронь в ноябре (РУБ)', 'Комиссия Агента 20% с брони в ноябре (РУБ)'],
    ...lines.map(([no, g, a, z, rate, n, sum, comm]) => ['', no, g, D(a), D(z), rate, n, sum, sum, comm ?? sum * 0.2]),
    ['', 'ИТОГО за проживание:', '', '', '', '', '', ...totals],
  ];
}

const NOV = reportRows('2026-11', [
  [1000001, 'GUEST ONE', '2026-10-02', '2026-11-01', 4500, 30, 135000],
  [1000002, 'GUEST TWO', '2026-10-02', '2026-11-01', 4500, 30, 156200],           // 단가×박수와 다름
  ['1000003/1000004', 'GUEST A/GUEST B', '2026-10-03', '2026-10-10', 5000, 7, 35000], // 체크아웃이 10월
  [1000005, 'GUEST FIVE', '2026-11-18', '2026-11-30', 4500, 12, 54000],
], [380200, 380200, 76040]);

t('보고서 해석', () => {
  const r = B.parseAgentReport(NOV);
  assert.strictEqual(r.month, '2026-11');
  assert.strictEqual(r.items.length, 4);
  assert.deepStrictEqual(r.items[2].nos, ['1000003', '1000004']);
  assert.strictEqual(r.items[0].checkIn, '2026-10-02');
  assert.strictEqual(r.totals.commission, 76040);
});

t('붙여넣은 표(탭 구분)도 해석', () => {
  const tsv = NOV.map((r) => r.map((c) => (typeof c === 'number' && c > 40000 && c < 50000 ? B.ruDate(B.toYmd(c)) : c)).join('\t')).join('\n');
  const r = B.parseAgentReport(B.parseTsv(tsv));
  assert.strictEqual(r.items.length, 4);
  assert.strictEqual(r.items[3].checkOut, '2026-11-30');
});

t('검증: 단가 차이·체크아웃 달 경고, 장부 누락 오류', () => {
  const ledger = [
    { bookingNo: '1000001', guest: 'GUEST ONE', checkIn: '2026-10-02', checkOut: '2026-11-01', roomRate: 4500 },
    { bookingNo: '1000005', guest: 'GUEST FIVE', checkIn: '2026-11-18', checkOut: '2026-11-30', roomRate: 4500, breakfast: 900 },
    { bookingNo: '1000009', guest: 'GUEST NINE', checkIn: '2026-11-25', checkOut: '2026-11-28', roomRate: 4700, breakfast: 900 }, // 단기, 보고서에 없음
  ];
  const res = B.reconcile(B.parseAgentReport(NOV), ledger);
  const codes = res.issues.map((x) => x.code);
  assert.ok(codes.includes('sum_vs_rate'));
  assert.ok(codes.includes('checkout_month'));
  const miss = res.issues.find((x) => x.code === 'missing');
  assert.strictEqual(miss.bookingNo, '1000009');
  assert.strictEqual(miss.amount, 2820); // 4700 × 3박 × 20%, 조식 제외
  assert.strictEqual(res.reported, 76040);
  assert.strictEqual(res.shouldBe, 76040 + 2820);
  assert.ok(res.issues.every((x) => typeof x.ru === 'string'));
});

t('검증: 합계 칸이 줄 합계와 다르면 오류 (마지막 줄 빠짐)', () => {
  const rows = reportRows('2026-10', [
    [2000001, 'GUEST X', '2026-10-01', '2026-10-31', 4500, 30, 135000],
    [2000002, 'GUEST Y', '2026-10-30', '2026-10-31', 4500, 1, 4500],
  ], [135000, 135000, 27000]);
  const res = B.reconcile(B.parseAgentReport(rows), []);
  assert.strictEqual(res.issues.filter((x) => x.code === 'total').length, 2);
  assert.strictEqual(res.recomputed, 27900);
});

t('검증: 이전 달 보고서와 이중 계산', () => {
  const oct = B.parseAgentReport(reportRows('2026-10', [[1000005, 'GUEST FIVE', '2026-10-01', '2026-10-13', 4500, 12, 54000]], [54000, 54000, 10800]));
  const res = B.reconcile(B.parseAgentReport(NOV), [], { otherReports: { '2026-10': oct } });
  assert.ok(res.issues.some((x) => x.code === 'duplicate' && /1000005/.test(x.msg)));
});

t('검증: 문제 없으면 ok', () => {
  const rows = reportRows('2026-12', [[3000001, 'GUEST Z', '2026-12-15', '2026-12-21', 4700, 6, 28200]], [28200, 28200, 5640]);
  const ledger = [{ bookingNo: '3000001', guest: 'GUEST Z', checkIn: '2026-12-15', checkOut: '2026-12-21', roomRate: 4700, breakfast: 900 }];
  const res = B.reconcile(B.parseAgentReport(rows), ledger);
  assert.strictEqual(res.ok, true, JSON.stringify(res.issues));
  assert.strictEqual(B.expectedForMonth(ledger, '2026-12').commission, 5640);
});

// ---------- 청구서 ----------
t('청구서 글자 해석', () => {
  const text = [
    'Банковские реквизиты:', 'Получатель: ООО "Тестовая гостиница"', 'Р/С: 40702810000000000001',
    'СЧЁТ № 3000001И от 11.12.2026',
    'Покупатель: ТЕСТ ООО',
    'Проживание  Сут.  6  5 600.00  33 600.00',
    'Итого:  33 600.00', 'Всего к оплате:  33 600.00',
    'ПОДТВЕРЖДЕНИЕ № 3000001 от 11.12.2026',
    'Имя гостя  Заезд  Выезд  Тип номера',
    'TEST, GUEST NAME  15.12.2026  21.12.2026  Апарт двухместный',
  ].join('\n');
  const r = B.parseInvoiceText(text);
  assert.strictEqual(r.invoiceNo, '3000001И');
  assert.strictEqual(r.bookingNo, '3000001');
  assert.strictEqual(r.invoiceAt, '2026-12-11');
  assert.strictEqual(r.invoiceTotal, 33600);
  assert.strictEqual(r.nights, 6);
  assert.strictEqual(r.pricePerNight, 5600);
  assert.strictEqual(r.invoiceAccount, '40702810000000000001');
  assert.strictEqual(r.guest, 'TEST GUEST NAME');
  assert.strictEqual(r.checkIn, '2026-12-15');
  assert.strictEqual(r.checkOut, '2026-12-21');
});

t('PDF 글자 조각 → 줄', () => {
  const txt = B.pdfItemsToText([
    { str: '33 600.00', x: 400, y: 500 }, { str: 'Проживание', x: 10, y: 501 }, { str: 'Сут.', x: 200, y: 500 },
    { str: 'СЧЁТ № 1И от 01.01.2026', x: 100, y: 700 },
  ]);
  assert.strictEqual(txt, 'СЧЁТ № 1И от 01.01.2026\nПроживание  Сут.  33 600.00');
});

// ---------- 메일 문안 ----------
t('메일 문안', () => {
  const s = { hotelName: 'Тест', accountantName: 'Анна', signature: 'Иван', accountantEmail: 'a@example.com' };
  const list = [
    { guest: 'GUEST A', checkIn: '2026-12-21', checkOut: '2026-12-25', invoiceNo: '1И', invoiceTotal: 22400 },
    { guest: 'GUEST B', checkIn: '2026-12-21', checkOut: '2026-12-25', invoiceNo: '2И', invoiceTotal: 22400 },
  ];
  const p = B.drafts.payInstruction(list, s);
  assert.strictEqual(p.to, 'a@example.com');
  assert.ok(p.subject.includes('гостиницы «Тест»') && p.subject.includes('21.12~25.12'));
  assert.ok(p.body.includes('Итого: 44 800 руб.') && p.body.includes('Иван'));
  const r = B.drafts.hotelRequest([{ guest: 'GUEST A', checkIn: '2026-12-21', checkOut: '2026-12-25', breakfast: 900 }], s);
  assert.ok(r.body.includes('с завтраком') && r.body.includes('4 сут.'));
  assert.ok(B.drafts.commissionNotice('2026-11', 358640, s).body.includes('ноябрь 2026 года'));
  assert.ok(B.drafts.reportConfirm('2026-11', s).body.includes('подтверждаю'));
});

t('정정 요청 메일: 금액 차이 있을 때만 수정 보고서 요청', () => {
  const rows = (tot) => reportRows('2026-10', [
    [2000001, 'GUEST X', '2026-10-01', '2026-10-31', 4500, 30, 135000],
    [2000002, 'GUEST Y', '2026-10-30', '2026-10-31', 4500, 1, 4500],
  ], tot);
  const bad = B.reconcile(B.parseAgentReport(rows([135000, 135000, 27000])), []);
  const d1 = B.drafts.reportDispute('2026-10', bad, {});
  assert.ok(d1.body.includes('27 900 руб.') && d1.body.includes('исправленный отчёт') && !/[가-힣]/.test(d1.body));
  const okRows = reportRows('2026-11', [[1000002, 'GUEST TWO', '2026-11-01', '2026-11-30', 4500, 29, 156200]], [156200, 156200, 31240]);
  const warnOnly = B.reconcile(B.parseAgentReport(okRows), []);
  const d2 = B.drafts.reportDispute('2026-11', warnOnly, {});
  assert.ok(d2.body.includes('пояснить') && !d2.body.includes('исправленный'));
});

// ---------- 2027 요금표 · 식사 · 지불 방법 ----------
t('요금표: 박수 구간 × 객실 종류 (7박 미만은 정상요금 설정값)', () => {
  const T = { ...B.DEFAULT_TARIFF, std: { ADL: 6000, ATWN: 7000 } };
  assert.deepStrictEqual([13, 14, 30].map((n) => B.rateFor('ADL', n).rate), [4700, 4500, 4500]);
  assert.deepStrictEqual([7, 13, 14].map((n) => B.rateFor('ATWN', n).rate), [5300, 5300, 5000]);
  assert.strictEqual(B.rateFor('ADL', 6).rate, 0);            // 정상요금 미입력
  assert.strictEqual(B.rateFor('ADL', 6).tier, 'std');
  assert.strictEqual(B.rateFor('ATWN', 1, T).rate, 7000);
});

t('식사: 1인 1회 단가 × 인원, 커미션은 객실료만', () => {
  const b = { checkIn: '2027-02-01', checkOut: '2027-02-11', roomType: 'ATWN', persons: 2, meals: { b: true, d: true }, roomRate: 5300 };
  b.breakfast = B.mealsPerNight(b);
  assert.strictEqual(b.breakfast, (900 + 1050) * 2);
  assert.strictEqual(B.expectedInvoice(b), (5300 + 3900) * 10);
  assert.strictEqual(B.commissionOf(b), 5300 * 10 * 0.2);
  assert.strictEqual(B.mealsPerNight({ persons: 1, meals: {} }), 0);
  assert.strictEqual(B.mealsPerNight({ persons: 1, meals: { l: true } }, { meals: { b: 0, l: 1100, d: 0 } }), 1100);
});

t('요금표와 다른 객실료 경고, 현금 지불은 계좌 경고 안 함', () => {
  const b = { checkIn: '2027-03-01', checkOut: '2027-03-15', roomType: 'ADL', roomRate: 4700, invoiceAccount: '40702810000000000009' };
  const w = B.checkBooking(b, ['40702810000000000001'], B.DEFAULT_TARIFF);
  assert.ok(w.some((x) => x.msg.includes('요금표')));
  assert.ok(w.some((x) => x.level === 'error'));
  const cash = B.checkBooking({ ...b, roomRate: 4500, payOut: 'rub_cash' }, ['40702810000000000001'], B.DEFAULT_TARIFF);
  assert.strictEqual(cash.length, 0);
});

t('호텔 신청서: 객실 종류·식사·소속회사·지불 방법 (러시아어만)', () => {
  const d = B.drafts.hotelRequest([{ guest: 'KIM TEST', company: 'Test Co', checkIn: '2027-04-01', checkOut: '2027-04-08', roomType: 'ATWN', persons: 2, meals: { b: true, l: true }, payOut: 'rub_cash' }], {});
  assert.ok(d.body.includes('двухместное') && d.body.includes('завтрак, обед') && d.body.includes('(Test Co)') && d.body.includes('наличными'));
  assert.ok(d.body.includes('стоимость питания'));
  assert.ok(!/[가-힣]/.test(d.body));
  const old = B.drafts.hotelRequest([{ guest: 'A', checkIn: '2026-12-01', checkOut: '2026-12-03', breakfast: 900 }], {});
  assert.ok(old.body.includes('с завтраком'));             // 예전 예약도 그대로
  assert.ok(B.isCash({ payOut: 'rub_cash' }) && !B.isCash({ payOut: 'corporate' }) && !B.isCash({}));
});

console.log(`\n${pass}개 통과`);
