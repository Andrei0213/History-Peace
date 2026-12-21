/* 원화 청구 — 고객사 인보이스(한국 공급자 명의), 환율 환산, 부가세, 입금 확인, 세금계산서(홈택스) 준비
 * 브라우저와 Node 테스트 양쪽에서 사용. 사업자번호·계좌·고객 정보는 이 파일에 넣지 않습니다.
 *
 * 계산 규칙 (기존 인보이스와 동일):
 *  - 줄 단가(원) = 단가(₽) × 수량(인원·대수) × 환율, 원 단위 반올림
 *  - 줄 소계 = 줄 단가(원) × 일수
 *  - 부가세 = 공급가 합계 × 10%, 원 미만 버림 (영세율이면 0)
 */
(function (root) {
  const VAT_RATE = 0.1;
  const pad = (n) => String(n).padStart(2, '0');
  const num = (v, d = 0) => { const n = Number(v); return isFinite(n) && v !== '' && v != null ? n : d; };

  const ymdToUTC = (s) => { const [y, m, d] = s.split('-').map(Number); return Date.UTC(y, m - 1, d); };
  const fromUTC = (t) => { const d = new Date(t); return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`; };
  const addDays = (ymd, n) => fromUTC(ymdToUTC(ymd) + n * 86400000);
  const nights = (a, b) => (a && b ? Math.max(0, Math.round((ymdToUTC(b) - ymdToUTC(a)) / 86400000)) : 0);
  const md = (ymd) => (ymd ? `${Number(ymd.slice(5, 7))}.${Number(ymd.slice(8, 10))}` : '');
  const dotDate = (ymd) => (ymd ? `${ymd.slice(0, 4)}.${Number(ymd.slice(5, 7))}.${Number(ymd.slice(8, 10))}` : '');
  const won = (v) => `${Math.round(num(v)).toLocaleString('en-US')}원`;

  // 자주 쓰는 품목 (단가는 고객마다 다르므로 비워 둠)
  const PRESETS = [
    { kind: 'hotel', desc: '호텔 숙박비', unitLabel: '인', dayLabel: '박' },
    { kind: 'car', desc: '렌트카', unitLabel: '대', dayLabel: '일' },
    { kind: 'bus', desc: '통근버스 임차', unitLabel: '대', dayLabel: '일' },
    { kind: 'transfer', desc: '공항 픽업/센딩', unitLabel: '대', dayLabel: '회' },
    { kind: 'lunch', desc: '도시락', unitLabel: '개', dayLabel: '일' },
    { kind: 'other', desc: '기타', unitLabel: '', dayLabel: '' },
  ];

  // ---------- 금액 ----------
  // line = { kind, desc, currency: 'RUB'|'KRW', price, qty, days, bookingIds }
  function unitKrw(line, rate) {
    const base = num(line.price) * num(line.qty, 1);
    return Math.round(line.currency === 'KRW' ? base : base * num(rate));
  }
  function lineAmount(line, rate) { return unitKrw(line, rate) * num(line.days, 1); }
  function lineRub(line) { return line.currency === 'KRW' ? 0 : num(line.price) * num(line.qty, 1) * num(line.days, 1); }

  function totals(inv) {
    const rate = num(inv.rate);
    const lines = (inv.lines || []).map((l) => ({ ...l, unitKrw: unitKrw(l, rate), amount: lineAmount(l, rate) }));
    const supply = lines.reduce((s, l) => s + l.amount, 0);
    const vat = inv.taxType === 'zero' ? 0 : Math.floor(supply * VAT_RATE);
    return { lines, supply, vat, total: supply + vat, rub: (inv.lines || []).reduce((s, l) => s + lineRub(l), 0) };
  }

  // ---------- 예약 → 숙박 줄 ----------
  // 같은 고객사·같은 날짜·같은 판매가의 예약은 한 줄로 묶음 ("호텔 숙박비 2인 (10.1~11.1)")
  function linesFromBookings(bookings) {
    const groups = new Map();
    for (const b of bookings) {
      const key = [b.checkIn, b.checkOut, num(b.saleRate)].join('|');
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(b);
    }
    return [...groups.values()]
      .sort((a, b) => (a[0].checkIn || '').localeCompare(b[0].checkIn || ''))
      .map((list) => {
        const b = list[0];
        const persons = list.reduce((s, x) => s + num(x.persons, 1), 0);
        return {
          kind: 'hotel', currency: 'RUB',
          desc: `호텔 숙박비 ${persons}인 (${md(b.checkIn)}~${md(b.checkOut)})`,
          price: num(b.saleRate), qty: persons, days: nights(b.checkIn, b.checkOut),
          bookingIds: list.map((x) => x.id),
        };
      });
  }

  // ---------- 번호·날짜 ----------
  // "2026-HW-005": 연도-고객코드-순번 (고객사별·연도별)
  function nextInvoiceNo(invoices, code, year) {
    const c = String(code || 'XX').toUpperCase();
    const re = new RegExp(`^${year}-${c.replace(/[^A-Z0-9]/g, '')}-(\\d+)$`);
    const max = invoices.reduce((m, i) => { const r = String(i.no || '').match(re); return r ? Math.max(m, Number(r[1])) : m; }, 0);
    return `${year}-${c}-${String(max + 1).padStart(3, '0')}`;
  }
  const dueDate = (issue, days = 14) => (issue ? addDays(issue, num(days, 14)) : '');
  // 세금계산서: 작성일자가 속한 달의 다음 달 10일까지
  function taxDeadline(writeDate) {
    if (!writeDate) return '';
    const y = Number(writeDate.slice(0, 4)), m = Number(writeDate.slice(5, 7));
    return m === 12 ? `${y + 1}-01-10` : `${y}-${pad(m + 1)}-10`;
  }

  // ---------- 상태 ----------
  const STATUS = {
    draft: '작성 중', sent: '입금 대기', overdue: '입금 기한 지남', paid: '세금계산서 대기', taxLate: '세금계산서 기한 임박·지남', done: '완료',
  };
  function statusOf(inv, today) {
    if (inv.tax && inv.tax.approvalNo) return 'done';
    if (inv.paid && inv.paid.amount) {
      const dl = taxDeadline(inv.tax && inv.tax.writeDate ? inv.tax.writeDate : inv.paid.date);
      return today && dl && ymdToUTC(today) >= ymdToUTC(dl) - 3 * 86400000 ? 'taxLate' : 'paid';
    }
    if (inv.sentAt) return today && inv.dueDate && today > inv.dueDate ? 'overdue' : 'sent';
    return 'draft';
  }
  function checkInvoice(inv, client) {
    const out = [];
    const t = totals(inv);
    if (!inv.lines || !inv.lines.length) out.push({ level: 'warn', msg: '품목 줄이 없어요.' });
    if (inv.lines && inv.lines.some((l) => l.currency !== 'KRW') && !num(inv.rate)) out.push({ level: 'error', msg: '루블 품목이 있는데 환율이 비어 있어요.' });
    if (inv.lines && inv.lines.some((l) => !num(l.price))) out.push({ level: 'warn', msg: '단가가 0인 줄이 있어요.' });
    if (client && !client.bizNo) out.push({ level: 'warn', msg: '고객사 사업자번호가 없어 세금계산서를 발급할 수 없어요.' });
    if (inv.paid && inv.paid.amount && Math.round(inv.paid.amount) !== t.total) {
      const d = Math.round(inv.paid.amount) - t.total;
      const asSupply = Math.round(inv.paid.amount) === t.supply;
      out.push({ level: 'warn', msg: asSupply ? `입금액이 부가세를 뺀 공급가(${won(t.supply)})와 같아요. 부가세 ${won(t.vat)}가 덜 들어왔어요.` : `입금액이 청구 총액 ${won(t.total)}과 ${won(Math.abs(d))} ${d > 0 ? '많아요' : '적어요'}.` });
    }
    return out;
  }

  // ---------- 세금계산서 (홈택스 입력용) ----------
  // 홈택스 화면은 품목을 4줄까지 받음. 넘치면 한 줄로 합침.
  function taxInvoiceSheet(inv, client = {}) {
    const t = totals(inv);
    const writeDate = (inv.tax && inv.tax.writeDate) || (inv.paid && inv.paid.date) || inv.issueDate || '';
    let items = t.lines.map((l) => ({ date: writeDate, name: l.desc, spec: '', qty: num(l.days, 1), unit: l.unitKrw, supply: l.amount, vat: inv.taxType === 'zero' ? 0 : Math.floor(l.amount * VAT_RATE) }));
    // 줄별 세액 합과 전체 세액(버림) 차이는 첫 줄에서 맞춤
    const diff = t.vat - items.reduce((s, x) => s + x.vat, 0);
    if (items.length) items[0].vat += diff;
    if (items.length > 4) {
      items = [{ date: writeDate, name: `${items[0].name} 외 ${items.length - 1}건`, spec: '', qty: '', unit: '', supply: t.supply, vat: t.vat }];
    }
    return {
      kind: inv.taxType === 'zero' ? '영세율 전자세금계산서' : '전자세금계산서 (일반)',
      receipt: inv.paid && inv.paid.amount ? '영수' : '청구',
      writeDate, deadline: taxDeadline(writeDate),
      buyer: { bizNo: client.bizNo || '', name: client.name || '', ceo: client.ceo || '', address: client.address || '', bizType: client.bizType || '', bizItem: client.bizItem || '', email: client.taxEmail || client.email || '' },
      items, supply: t.supply, vat: t.vat, total: t.total, memo: `인보이스 ${inv.no || ''}`.trim(),
    };
  }

  // ---------- 메일 문안 (한국어) ----------
  const sign = (s) => `\n\n감사합니다.${s.senderName ? `\n${s.senderName}` : ''}`;
  const drafts = {
    clientInvoice(inv, client = {}, s = {}) {
      const t = totals(inv);
      const what = [...new Set((inv.lines || []).map((l) => (PRESETS.find((p) => p.kind === l.kind) || {}).desc || l.desc))].join(', ');
      return {
        to: client.email || '',
        subject: `${inv.title || what} 인보이스 (${inv.no})`,
        body: `안녕하세요? ${client.contactName ? client.contactName + '님' : ''}\n\n${inv.title || what} 인보이스를 보내드립니다.\n` +
          `- 인보이스 번호: ${inv.no}\n- 청구 총액: ${won(t.total)}${inv.taxType === 'zero' ? ' (영세율)' : ` (공급가 ${won(t.supply)} + 부가세 ${won(t.vat)})`}\n- 지불 기한: ${dotDate(inv.dueDate)}\n` +
          `${s.supBank ? `- 입금 계좌: ${s.supBank} ${s.supAccount || ''} (${s.supHolder || ''})\n` : ''}` +
          `\n입금해 주시면 ${s.supName ? s.supName + ' 명의로 ' : ''}세금계산서를 발행해 드리겠습니다.` + sign(s),
      };
    },
    taxRequest(inv, client = {}, s = {}) {
      const sh = taxInvoiceSheet(inv, client);
      const b = sh.buyer;
      const items = sh.items.map((x, i) => `  ${i + 1}) ${x.name} | 수량 ${x.qty} | 단가 ${x.unit === '' ? '' : won(x.unit)} | 공급가액 ${won(x.supply)} | 세액 ${won(x.vat)}`).join('\n');
      return {
        to: s.supEmail || '',
        subject: `세금계산서 발급 요청 — ${b.name} ${won(sh.total)} (${inv.no})`,
        body: `${s.supCeo ? s.supCeo + ' 대표님,' : '대표님,'}\n\n아래 내용으로 홈택스에서 ${sh.kind} 발급 부탁드립니다.\n\n` +
          `■ 작성일자: ${dotDate(sh.writeDate)} (발급 기한 ${dotDate(sh.deadline)})\n■ 영수/청구: ${sh.receipt}\n\n` +
          `■ 공급받는자\n  - 사업자번호: ${b.bizNo}\n  - 상호: ${b.name}\n  - 대표자: ${b.ceo}\n  - 주소: ${b.address}\n  - 업태/종목: ${b.bizType} / ${b.bizItem}\n  - 이메일: ${b.email}\n\n` +
          `■ 품목\n${items}\n\n■ 합계: 공급가액 ${won(sh.supply)} + 세액 ${won(sh.vat)} = ${won(sh.total)}\n` +
          `■ 입금 확인: ${inv.paid ? `${dotDate(inv.paid.date)} ${won(inv.paid.amount)}${inv.paid.payer ? ' (' + inv.paid.payer + ')' : ''}` : '아직'}\n` +
          `■ 비고: ${sh.memo}\n\n발급 후 승인번호를 알려주세요.` + sign(s),
      };
    },
  };

  // ---------- 월 요약 (공급자 계좌 입금 기준) ----------
  function monthSummary(invoices, month) {
    const paid = invoices.filter((i) => i.paid && i.paid.date && i.paid.date.startsWith(month));
    const issued = invoices.filter((i) => i.issueDate && i.issueDate.startsWith(month));
    const sum = (list, k) => list.reduce((s, i) => s + totals(i)[k], 0);
    return {
      issuedCount: issued.length, issuedTotal: sum(issued, 'total'),
      paidCount: paid.length, received: paid.reduce((s, i) => s + num(i.paid.amount), 0),
      supply: sum(paid, 'supply'), vat: sum(paid, 'vat'),
      taxPending: paid.filter((i) => !(i.tax && i.tax.approvalNo)).length,
    };
  }

  // ---------- 예약 이익 ----------
  // 판매가(₽) − 호텔에 낸 돈(청구액, 없으면 예상액) + 커미션
  function bookingProfit(b, Booking, rate = 0.2) {
    const n = nights(b.checkIn, b.checkOut);
    const sale = num(b.saleRate) * num(b.persons, 1) * n;
    if (!sale) return null;
    const cost = num(b.invoiceTotal) || (Booking ? Booking.expectedInvoice(b) : 0);
    const commission = Booking ? Booking.commissionOf(b, rate) : 0;
    return { sale, cost, commission, profit: sale - cost + commission };
  }

  const api = { VAT_RATE, PRESETS, STATUS, unitKrw, lineAmount, totals, linesFromBookings, nextInvoiceNo, dueDate, taxDeadline, statusOf, checkInvoice, taxInvoiceSheet, drafts, monthSummary, bookingProfit, won, dotDate, addDays };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.Krw = api;
})(typeof window !== 'undefined' ? window : globalThis);
