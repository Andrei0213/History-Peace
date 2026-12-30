/* 호텔 예약 장부 — 계산·검증·메일 문안 (브라우저와 Node 테스트 양쪽에서 사용)
 *
 * 커미션 규칙 (사용자 확인):
 *  - 기준 금액: 객실료만 (조식 등 부가 서비스 제외)
 *  - 단기(7박 미만) 예약도 포함
 *  - 예약 전체를 "체크아웃한 달" 정산에 넣음
 *
 * 개인정보(고객 이름, 이메일, 계좌, 금액)는 이 파일에 넣지 않습니다. 모두 사용자의 브라우저에만 저장됩니다.
 */
(function (root) {
  const DEFAULT_RATE = 0.2;
  const pad = (n) => String(n).padStart(2, '0');
  const round2 = (v) => Math.round((Number(v) || 0) * 100) / 100;
  const near = (a, b, tol = 0.5) => Math.abs((Number(a) || 0) - (Number(b) || 0)) <= tol;

  // ---------- 날짜 ----------
  // 'YYYY-MM-DD' | 'DD.MM.YYYY' | Excel 일련번호 | Date → 'YYYY-MM-DD'
  function toYmd(v) {
    if (v == null || v === '') return '';
    if (v instanceof Date && !isNaN(v)) return `${v.getFullYear()}-${pad(v.getMonth() + 1)}-${pad(v.getDate())}`;
    if (typeof v === 'number' && v > 20000 && v < 80000) {
      // Excel(1900 체계) 일련번호: 25569 = 1970-01-01
      const d = new Date(Math.round((v - 25569) * 86400000));
      return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
    }
    const s = String(v).trim();
    let m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
    if (m) return `${m[1]}-${pad(m[2])}-${pad(m[3])}`;
    m = s.match(/^(\d{1,2})[./](\d{1,2})[./](\d{2,4})/);
    if (m) return `${m[3].length === 2 ? '20' + m[3] : m[3]}-${pad(m[2])}-${pad(m[1])}`;
    if (/^\d+(\.\d+)?$/.test(s)) return toYmd(Number(s));
    return '';
  }
  const ymdToUTC = (s) => { const [y, m, d] = s.split('-').map(Number); return Date.UTC(y, m - 1, d); };
  function nightsBetween(checkIn, checkOut) {
    const a = toYmd(checkIn), b = toYmd(checkOut);
    if (!a || !b) return 0;
    return Math.max(0, Math.round((ymdToUTC(b) - ymdToUTC(a)) / 86400000));
  }
  const monthOf = (ymd) => (toYmd(ymd) || '').slice(0, 7);
  const ddmm = (ymd) => { const s = toYmd(ymd); return s ? `${s.slice(8, 10)}.${s.slice(5, 7)}` : ''; };
  const ruDate = (ymd) => { const s = toYmd(ymd); return s ? `${s.slice(8, 10)}.${s.slice(5, 7)}.${s.slice(0, 4)}` : ''; };

  // ---------- 숫자 ----------
  // "33 600.00", "1 234,50", 33600 → 33600
  function toNum(v) {
    if (typeof v === 'number') return v;
    if (v == null) return NaN;
    const s = String(v).replace(/[\s\u00a0\u202f]/g, '').replace(/[₽р]|руб\.?/gi, '');
    if (!s) return NaN;
    const t = /,\d{1,2}$/.test(s) ? s.replace(/\./g, '').replace(',', '.') : s.replace(/,/g, '');
    const n = Number(t);
    return isNaN(n) ? NaN : n;
  }

  // 예약번호: 숫자만 (청구서 "1234567И" → "1234567"), "1234567/1234568" → 두 개
  const normNo = (v) => String(v ?? '').replace(/\.0+$/, '').replace(/\D/g, '');
  const splitNos = (v) => String(v ?? '').replace(/\.0+$/, '').split(/[\/,;\s]+/).map(normNo).filter(Boolean);

  // ---------- 예약 ----------
  // booking = { id, bookingNo, guest, checkIn, checkOut, roomRate, breakfast, invoiceNo, invoiceTotal, invoiceAccount,
  //             requestedAt, invoiceAt, payRequestedAt, paidAt, payDoc, cancelled, memo,
  //             roomType, meals, persons, company, payIn, payOut }
  function nights(b) { return nightsBetween(b.checkIn, b.checkOut); }
  function roomAmount(b) { return round2((Number(b.roomRate) || 0) * nights(b)); }
  function expectedInvoice(b) { return round2(((Number(b.roomRate) || 0) + (Number(b.breakfast) || 0)) * nights(b)); }
  function commissionOf(b, rate = DEFAULT_RATE) { return round2(roomAmount(b) * rate); }

  // ---------- 요금표 (1실 1박, 식사 불포함) ----------
  // booking.roomType: 'ADL'(1인) | 'ATWN'(2인 1실), booking.meals: { b, l, d } (조식·중식·석식, 1인 1회)
  // booking.breakfast 에는 "1박 식사 합계"(인원 × 고른 식사)를 넣어 예상 청구액 계산에 그대로 씁니다.
  const ROOM_TYPES = {
    ADL: { label: '1인 (ADL)', persons: 1, ru: 'одноместное размещение (ADL)' },
    ATWN: { label: '2인 (ATWN)', persons: 2, ru: 'двухместное размещение (ATWN)' },
  };
  const MEALS = { b: { label: '조식', ru: 'завтрак' }, l: { label: '중식', ru: 'обед' }, d: { label: '석식', ru: 'ужин' } };
  // 2027년 요금 (std = 7박 미만 정상요금: 사용자가 설정에서 입력)
  const DEFAULT_TARIFF = {
    long: { ADL: 4500, ATWN: 5000 },
    mid: { ADL: 4700, ATWN: 5300 },
    std: { ADL: '', ATWN: '' },
    meals: { b: 900, l: 1050, d: 1050 },
  };
  const TIERS = { long: '14박 이상', mid: '7~13박', std: '7박 미만 (정상요금)' };
  const tierOf = (n) => (n >= 14 ? 'long' : n >= 7 ? 'mid' : 'std');
  function rateFor(roomType, n, tariff = DEFAULT_TARIFF) {
    const tier = tierOf(Number(n) || 0);
    return { tier, label: TIERS[tier], rate: Number(((tariff || {})[tier] || {})[roomType]) || 0 };
  }
  const mealsOf = (b) => Object.keys(MEALS).filter((k) => b && b.meals && b.meals[k]);
  function mealsPerNight(b, tariff = DEFAULT_TARIFF) {
    const prices = (tariff && tariff.meals) || DEFAULT_TARIFF.meals;
    return round2(mealsOf(b).reduce((s, k) => s + (Number(prices[k]) || 0), 0) * (Number(b.persons) || 1));
  }
  // 지불 방법
  const PAY_IN = { rub_cash: '루블 현금', krw_transfer: '원화 이체', rub_transfer: '루블 송금' };   // 고객 → 가르모니야
  const PAY_OUT = { rub_cash: '루블 현금', corporate: '법인 지불' };                             // 가르모니야 → 호텔
  const PAY_OUT_RU = { rub_cash: 'наличными', corporate: 'безналичный расчёт от организации' };
  const isCash = (b) => b && b.payOut === 'rub_cash';

  const STAGES = [
    { id: 'new', label: '의뢰 접수', next: '호텔에 신청서 보내기' },
    { id: 'requested', label: '청구서 대기', next: '호텔 청구서 기다리는 중' },
    { id: 'invoiced', label: '지불 지시 필요', next: '부갈테르에게 지불 지시 보내기' },
    { id: 'awaiting_proof', label: '지불 증빙 대기', next: '지불 증빙 기다리는 중' },
    { id: 'paid', label: '지불 완료', next: '' },
    { id: 'cancelled', label: '취소', next: '' },
  ];
  function stageOf(b) {
    if (b.cancelled) return 'cancelled';
    if (b.paidAt) return 'paid';
    if (b.payRequestedAt) return 'awaiting_proof';
    if (b.invoiceNo || b.invoiceTotal) return 'invoiced';
    if (b.requestedAt) return 'requested';
    return 'new';
  }
  // 단계가 바뀐 뒤 며칠째 기다리는지
  function waitingDays(b, today) {
    const st = stageOf(b);
    const since = { requested: b.requestedAt, awaiting_proof: b.payRequestedAt, invoiced: b.invoiceAt }[st];
    if (!since || !today) return 0;
    return Math.max(0, Math.round((ymdToUTC(toYmd(today)) - ymdToUTC(toYmd(since))) / 86400000));
  }

  // 예약 정보 점검 (청구서 금액·계좌)
  function checkBooking(b, knownAccounts = [], tariff = null) {
    const out = [];
    if (b.checkIn && b.checkOut && nights(b) <= 0) out.push({ level: 'error', msg: '체크아웃이 체크인보다 빠르거나 같아요.' });
    if (b.invoiceTotal && b.roomRate) {
      const exp = expectedInvoice(b);
      if (!near(exp, b.invoiceTotal)) {
        out.push({ level: 'warn', msg: `청구 금액 ${fmt(b.invoiceTotal)}이 예상 금액 ${fmt(exp)}(박수 ${nights(b)} × (객실 ${fmt(b.roomRate)} + 식사 ${fmt(b.breakfast || 0)}))과 달라요.` });
      }
    }
    if (tariff && b.roomType && b.roomRate && nights(b) > 0) {
      const t = rateFor(b.roomType, nights(b), tariff);
      if (t.rate && !near(t.rate, b.roomRate)) {
        out.push({ level: 'warn', msg: `객실료 ${fmt(b.roomRate)}이 요금표(${t.label}, ${ROOM_TYPES[b.roomType].label}) ${fmt(t.rate)}와 달라요.` });
      }
    }
    if (!isCash(b) && b.invoiceAccount && knownAccounts.length && !knownAccounts.includes(b.invoiceAccount)) {
      out.push({ level: 'error', msg: `⚠️ 청구서의 입금 계좌(${b.invoiceAccount})가 지금까지와 달라요. 송금 전에 호텔에 전화로 꼭 확인하세요.` });
    }
    return out;
  }

  // ---------- 월 정산 (장부 기준 예상 커미션) ----------
  function bookingsForMonth(bookings, month) {
    return bookings.filter((b) => !b.cancelled && b.checkOut && monthOf(b.checkOut) === month);
  }
  function expectedForMonth(bookings, month, rate = DEFAULT_RATE) {
    const list = bookingsForMonth(bookings, month);
    const room = round2(list.reduce((s, b) => s + roomAmount(b), 0));
    return { list, room, commission: round2(room * rate) };
  }

  // ---------- 호텔 에이전트 보고서(엑셀) 해석 ----------
  // rows: 2차원 배열 (SheetJS sheet_to_json(ws, {header:1}) 또는 붙여넣은 표)
  const RU_MONTH_GEN = ['январе', 'феврале', 'марте', 'апреле', 'мае', 'июне', 'июле', 'августе', 'сентябре', 'октябре', 'ноябре', 'декабре'];
  function parseAgentReport(rows) {
    rows = (rows || []).map((r) => (Array.isArray(r) ? r : []));
    const cell = (v) => String(v ?? '').replace(/\s+/g, ' ').trim();
    let month = '', period = null;
    for (const r of rows) {
      const line = r.map(cell).join(' ');
      const m = line.match(/Период\s*[cс]\s*(\d{1,2}\.\d{1,2}\.\d{4})\s*по\s*(\d{1,2}\.\d{1,2}\.\d{4})/i);
      if (m) { period = { from: toYmd(m[1]), to: toYmd(m[2]) }; month = period.to.slice(0, 7); break; }
    }
    const hi = rows.findIndex((r) => r.some((c) => /брон/i.test(cell(c))) && r.some((c) => /комисс/i.test(cell(c))));
    if (hi < 0) throw new Error('보고서에서 "№ Брони … Комиссия" 머리글 줄을 찾지 못했어요.');
    const H = rows[hi].map((c) => cell(c).toLowerCase());
    const find = (re, not) => H.findIndex((h) => re.test(h) && !(not && not.test(h)));
    const col = {
      no: find(/брон/, /сумма|комисс/),
      guest: find(/фио|гост/),
      checkIn: find(/заезд/),
      checkOut: find(/выезд/),
      rate: find(/тариф/),
      nights: find(/суток|ноч/, /тариф/),
      total: find(/итого.*за бронь/, /\bв\s+[а-я]+е\b/),
      monthSum: find(/за бронь\s+в\s+[а-я]+/),
      commission: find(/комисс/),
    };
    if (!month) {
      const m = (H[col.monthSum] || H[col.commission] || '').match(new RegExp(RU_MONTH_GEN.join('|')));
      if (m) month = `?-${pad(RU_MONTH_GEN.indexOf(m[0]) + 1)}`;
    }
    const items = [];
    let totals = null;
    for (let i = hi + 1; i < rows.length; i++) {
      const r = rows[i];
      const text = r.map(cell).join(' ');
      if (/итого/i.test(text)) {
        const nums = r.map(toNum).filter((n) => !isNaN(n));
        totals = { total: nums[0], monthSum: nums.length >= 3 ? nums[nums.length - 2] : nums[0], commission: nums[nums.length - 1] };
        break;
      }
      const nos = splitNos(r[col.no]);
      if (!nos.length || !toYmd(r[col.checkOut])) continue;
      const total = toNum(r[col.total]);
      items.push({
        row: i + 1,
        nos,
        noText: cell(r[col.no]).replace(/\.0+$/, ''),
        guest: cell(r[col.guest]),
        checkIn: toYmd(r[col.checkIn]),
        checkOut: toYmd(r[col.checkOut]),
        rate: toNum(r[col.rate]),
        nights: toNum(r[col.nights]),
        total,
        monthSum: col.monthSum >= 0 ? toNum(r[col.monthSum]) : total,
        commission: toNum(r[col.commission]),
      });
    }
    if (!items.length) throw new Error('보고서에서 예약 줄을 찾지 못했어요.');
    return { month, period, items, totals };
  }

  // 엑셀에서 복사해 붙여넣은 표(탭 구분) → 2차원 배열
  function parseTsv(text) {
    return String(text || '').split(/\r?\n/).map((l) => l.split('\t'));
  }

  // ---------- 보고서 검증 ----------
  // report: parseAgentReport 결과 / bookings: 장부 / otherReports: { 'YYYY-MM': report } (이전 달 보고서들)
  function reconcile(report, bookings, opts = {}) {
    const rate = opts.rate ?? DEFAULT_RATE;
    const month = opts.month || report.month;
    const issues = [];
    const add = (level, code, msg, ru, extra = {}) => issues.push({ level, code, msg, ru, ...extra });

    // 다른 달 보고서에 있는 예약번호
    const elsewhere = new Map();
    for (const [m, rep] of Object.entries(opts.otherReports || {})) {
      if (m === month || !rep || !rep.items) continue;
      for (const it of rep.items) for (const no of it.nos) elsewhere.set(no, m);
    }
    const byNo = new Map();
    for (const b of bookings) { const n = normNo(b.bookingNo); if (n) byNo.set(n, b); }

    let sumTotal = 0, sumMonth = 0, sumComm = 0;
    const seen = new Set();
    for (const it of report.items) {
      const label = `${it.noText} ${it.guest}`.trim();
      sumTotal += it.total || 0; sumMonth += it.monthSum || 0; sumComm += it.commission || 0;

      // 1) 계산 검산
      const want = round2((it.monthSum || 0) * rate);
      if (!near(want, it.commission)) add('error', 'commission_calc', `${label}: 커미션 ${fmt(it.commission)}이 ${Math.round(rate * 100)}% 계산값 ${fmt(want)}과 달라요.`,
          `${label}: комиссия ${fmt(it.commission)}, а ${Math.round(rate * 100)}% составляет ${fmt(want)}`, { diff: round2(want - it.commission) });
      const calcNights = nightsBetween(it.checkIn, it.checkOut);
      if (it.nights && calcNights && it.nights !== calcNights) add('warn', 'nights', `${label}: 박수 ${it.nights}박이 날짜로 계산한 ${calcNights}박과 달라요.`,
        `${label}: указано ${it.nights} сут., по датам — ${calcNights} сут.`);
      if (it.rate && it.nights && !near(it.rate * it.nights, it.total)) {
        add('warn', 'sum_vs_rate', `${label}: 금액 ${fmt(it.total)}이 단가 × 박수(${fmt(it.rate)} × ${it.nights} = ${fmt(it.rate * it.nights)})와 ${fmt(Math.abs(it.total - it.rate * it.nights))} 달라요. 객실료 외 금액이 들어갔는지 확인하세요.`,
          `${label}: сумма ${fmt(it.total)} не равна тариф × сутки (${fmt(it.rate)} × ${it.nights} = ${fmt(it.rate * it.nights)}). Просьба пояснить разницу ${fmt(Math.abs(it.total - it.rate * it.nights))}`, { diff: round2(it.total - it.rate * it.nights) });
      }
      // 2) 체크아웃 달 규칙
      if (month && !month.startsWith('?') && monthOf(it.checkOut) !== month) {
        add('warn', 'checkout_month', `${label}: 체크아웃(${ruDate(it.checkOut)})이 ${month}이 아니에요. 이전 달에 빠졌던 것을 넣은 것인지 확인하세요.`,
          `${label}: дата выезда ${ruDate(it.checkOut)} не относится к отчётному месяцу`);
      }
      // 3) 중복 (이 보고서 안 / 다른 달 보고서)
      for (const no of it.nos) {
        if (seen.has(no)) add('error', 'duplicate', `${label}: 예약번호 ${no}가 이 보고서에 두 번 있어요.`, `бронирование № ${no} указано в отчёте дважды`);
        seen.add(no);
        if (elsewhere.has(no)) add('error', 'duplicate', `${label}: 예약번호 ${no}가 ${elsewhere.get(no)} 보고서에도 있어요 (이중 계산).`, `бронирование № ${no} уже было в отчёте за ${ruMonth(elsewhere.get(no))}`);
      }
      // 4) 장부와 대조
      const mine = it.nos.map((n) => byNo.get(n)).filter(Boolean);
      if (!mine.length) {
        add('info', 'not_in_ledger', `${label}: 장부에 없는 예약이에요.`, '');
      } else {
        const room = round2(mine.reduce((s, b) => s + roomAmount(b), 0));
        if (mine.every((b) => b.roomRate) && !near(room, it.total)) {
          add('warn', 'amount_vs_ledger', `${label}: 보고서 금액 ${fmt(it.total)} ≠ 장부 객실료 ${fmt(room)}.`,
            `${label}: в отчёте ${fmt(it.total)}, по нашим данным стоимость проживания ${fmt(room)}`, { diff: round2(it.total - room) });
        }
        for (const b of mine) {
          if (toYmd(b.checkOut) !== it.checkOut) add('warn', 'dates_vs_ledger', `${label}: 체크아웃 날짜가 장부(${ruDate(b.checkOut)})와 달라요.`,
            `${label}: по нашим данным дата выезда ${ruDate(b.checkOut)}`);
        }
      }
    }
    // 5) 장부에는 있는데 보고서에 없는 예약 (받을 돈이 빠짐)
    for (const b of bookingsForMonth(bookings, month)) {
      const n = normNo(b.bookingNo);
      if (!n) { add('warn', 'ledger_no_number', `${b.guest || '이름 없음'} (${ddmm(b.checkIn)}~${ddmm(b.checkOut)}): 장부에 예약번호가 없어 대조할 수 없어요.`, ''); continue; }
      if (seen.has(n)) continue;
      if (elsewhere.has(n)) { add('info', 'in_other_report', `${n} ${b.guest || ''}: ${elsewhere.get(n)} 보고서에 들어가 있어요.`, ''); continue; }
      add('error', 'missing', `${n} ${b.guest || ''} (${ruDate(b.checkIn)}~${ruDate(b.checkOut)}): 보고서에 빠졌어요. 받을 커미션 ${fmt(commissionOf(b, rate))}.`,
        `бронирование № ${n} ${b.guest || ''} (${ruDate(b.checkIn)}–${ruDate(b.checkOut)}, выезд в отчётном месяце) отсутствует в отчёте; комиссия ${fmt(commissionOf(b, rate))}`, { amount: commissionOf(b, rate), bookingNo: n });
    }
    // 6) 합계
    if (report.totals) {
      if (!near(report.totals.total, sumTotal)) add('error', 'total', `숙박료 합계 ${fmt(report.totals.total)}이 줄 합계 ${fmt(sumTotal)}와 달라요.`, `итоговая сумма ${fmt(report.totals.total)} не совпадает с суммой строк ${fmt(sumTotal)}`);
      if (!near(report.totals.commission, sumComm)) add('error', 'total', `커미션 합계 ${fmt(report.totals.commission)}이 줄 합계 ${fmt(sumComm)}와 달라요.`, `итоговая комиссия ${fmt(report.totals.commission)} не совпадает с суммой строк ${fmt(sumComm)}`);
    }
    const reported = report.totals ? report.totals.commission : round2(sumComm);
    const recomputed = round2(sumMonth * rate);
    const missingAmount = round2(issues.filter((x) => x.code === 'missing').reduce((s, x) => s + x.amount, 0));
    const expected = expectedForMonth(bookings, month, rate);
    const errors = issues.filter((x) => x.level === 'error').length;
    const warns = issues.filter((x) => x.level === 'warn').length;
    return {
      month, rate, issues, errors, warns,
      ok: errors === 0 && warns === 0,
      reported, recomputed, missingAmount,
      shouldBe: round2(recomputed + missingAmount),
      ledgerExpected: expected.commission,
      rows: report.items.length,
      sumTotal: round2(sumTotal),
    };
  }

  // ---------- 호텔 청구서(PDF 글자) 해석 ----------
  function parseInvoiceText(text) {
    const t = String(text || '').replace(/\u00a0/g, ' ');
    const out = {};
    let m = t.match(/СЧ[ЁЕ]Т\s*№\s*([0-9]+\s*[A-Za-zА-Яа-яЁё]?)\s*от\s*(\d{2}\.\d{2}\.\d{4})/i);
    if (m) { out.invoiceNo = m[1].replace(/\s/g, ''); out.invoiceAt = toYmd(m[2]); }
    m = t.match(/ПОДТВЕРЖДЕНИЕ\s*№\s*(\d+)/i);
    out.bookingNo = m ? m[1] : normNo(out.invoiceNo || '');
    m = t.match(/Всего к оплате:?\s*([\d\s]+[.,]\d{2})/i);
    if (m) out.invoiceTotal = toNum(m[1]);
    m = t.match(/Проживание\s+Сут\.?\s+(\d+)\s+([\d\s]+[.,]\d{2})\s+([\d\s]+[.,]\d{2})/i);
    if (m) { out.nights = Number(m[1]); out.pricePerNight = toNum(m[2]); }
    m = t.match(/Завтрак\S*\s+\S+\s+(\d+)\s+([\d\s]+[.,]\d{2})\s+([\d\s]+[.,]\d{2})/i);
    if (m) out.breakfastLine = { qty: Number(m[1]), price: toNum(m[2]), sum: toNum(m[3]) };
    m = t.match(/Р\/?С:?\s*(\d{20})/i);
    if (m) out.invoiceAccount = m[1];
    m = t.match(/([A-Z][A-Z'\-]+(?:,?\s+[A-Z][A-Z'\-]+)+)\s+(\d{2}\.\d{2}\.\d{4})\s+(\d{2}\.\d{2}\.\d{4})/);
    if (m) { out.guest = m[1].replace(/\s*,\s*/, ' ').replace(/\s+/g, ' ').trim(); out.checkIn = toYmd(m[2]); out.checkOut = toYmd(m[3]); }
    return out;
  }

  // PDF.js 글자 조각({str, x, y}) → 줄 단위 텍스트 (같은 높이의 조각을 왼쪽부터 이어 붙임)
  function pdfItemsToText(items) {
    const rows = [];
    for (const it of items) {
      if (!it.str || !it.str.trim()) continue;
      let row = rows.find((r) => Math.abs(r.y - it.y) <= 3);
      if (!row) { row = { y: it.y, parts: [] }; rows.push(row); }
      row.parts.push(it);
    }
    rows.sort((a, b) => b.y - a.y);
    return rows.map((r) => r.parts.sort((a, b) => a.x - b.x).map((p) => p.str.trim()).join('  ')).join('\n');
  }

  // ---------- 메일 문안 (러시아어) ----------
  const RU_MONTH = ['январь', 'февраль', 'март', 'апрель', 'май', 'июнь', 'июль', 'август', 'сентябрь', 'октябрь', 'ноябрь', 'декабрь'];
  const ruMonth = (month) => { const [y, m] = month.split('-').map(Number); return `${RU_MONTH[m - 1]} ${y} года`; };
  function fmt(v) {
    const n = round2(v);
    const [i, d] = Math.abs(n).toFixed(2).split('.');
    return (n < 0 ? '-' : '') + i.replace(/\B(?=(\d{3})+(?!\d))/g, ' ') + (d === '00' ? '' : ',' + d) + ' руб.';
  }
  const hotel = (s) => (s.hotelName ? `гостиницы «${s.hotelName}»` : 'гостиницы');
  const sign = (s) => (s.signature ? `\n\nС уважением,\n${s.signature}` : '\n\nС уважением.');
  const guestsOf = (list) => [...new Set(list.map((b) => b.guest).filter(Boolean))].join(', ');
  const rangeOf = (list) => { const a = list.map((b) => toYmd(b.checkIn)).sort()[0]; const z = list.map((b) => toYmd(b.checkOut)).sort().pop(); return `${ddmm(a)}~${ddmm(z)}`; };

  const drafts = {
    hotelRequest(list, s = {}) {
      list = [].concat(list);
      const mealRu = (b) => { const m = mealsOf(b); return m.length ? ', питание: ' + m.map((k) => MEALS[k].ru).join(', ') : (b.breakfast && !b.roomType ? ', с завтраком' : ''); };
      const lines = list.map((b) => `— ${b.guest || '___'}${b.company ? ` (${b.company})` : ''}: заезд ${ruDate(b.checkIn)}, выезд ${ruDate(b.checkOut)} (${nights(b)} сут.)` +
        `${b.roomType && ROOM_TYPES[b.roomType] ? ', ' + ROOM_TYPES[b.roomType].ru : ''}${mealRu(b)}${b.payOut && PAY_OUT_RU[b.payOut] ? ', оплата ' + PAY_OUT_RU[b.payOut] : ''}`);
      const anyMeal = list.some((b) => mealsOf(b).length || (b.breakfast && !b.roomType));
      return {
        to: s.hotelEmail || '',
        subject: `Заявка на бронирование проживания (${rangeOf(list)}) ${guestsOf(list)}`,
        body: `Добрый день${s.hotelContact ? ', ' + s.hotelContact : ''}!\n\nНаправляю заявку на бронирование проживания:\n${lines.join('\n')}\n` +
          (anyMeal ? '\nПожалуйста, включите стоимость питания в счёт.\n' : '') +
          `\nПрошу выставить счёт на оплату.` + sign(s),
      };
    },
    payInstruction(list, s = {}) {
      list = [].concat(list);
      const total = list.reduce((x, b) => x + (Number(b.invoiceTotal) || 0), 0);
      const lines = list.map((b) => `— счёт № ${b.invoiceNo || '___'}${b.invoiceAt ? ' от ' + ruDate(b.invoiceAt) : ''}: ${b.guest || ''} (${ddmm(b.checkIn)}~${ddmm(b.checkOut)}) — ${fmt(b.invoiceTotal || 0)}`);
      return {
        to: s.accountantEmail || '',
        subject: `Оплата ${list.length > 1 ? list.length + ' счетов' : 'счёта'} ${hotel(s)} — ${guestsOf(list)} (${rangeOf(list)})`,
        body: `Здравствуйте${s.accountantName ? ', ' + s.accountantName : ''}!\n\nНаправляю ${list.length > 1 ? 'счета' : 'счёт'} ${hotel(s)} (во вложении):\n${lines.join('\n')}\n` +
          (list.length > 1 ? `Итого: ${fmt(total)}\n` : '') +
          `\nПожалуйста, проверьте и произведите оплату с расчётного счёта компании, а после оплаты пришлите платёжное поручение.` + sign(s),
      };
    },
    reportConfirm(month, s = {}) {
      return {
        to: s.hotelEmail || '',
        subject: `Re: Отчет агента _ ${ruMonth(month)}`,
        body: `Добрый день${s.hotelContact ? ', ' + s.hotelContact : ''}!\n\nСпасибо, отчёт агента за ${ruMonth(month)} получил.\nПроверил — всё верно, подтверждаю.` + sign(s),
      };
    },
    reportDispute(month, result, s = {}) {
      const lines = result.issues.filter((x) => x.level !== 'info').map((x) => '— ' + (x.ru || x.msg));
      return {
        to: s.hotelEmail || '',
        subject: `Re: Отчет агента _ ${ruMonth(month)} — уточнения`,
        body: `Добрый день${s.hotelContact ? ', ' + s.hotelContact : ''}!\n\nСпасибо за отчёт агента за ${ruMonth(month)}. При проверке возникли вопросы:\n${lines.join('\n')}\n\n` +
          (near(result.shouldBe, result.reported)
            ? 'Прошу пояснить указанные моменты.'
            : `По нашим данным комиссия должна составить ${fmt(result.shouldBe)} (в отчёте — ${fmt(result.reported)}).\nПрошу проверить и прислать исправленный отчёт.`) + sign(s),
      };
    },
    commissionNotice(month, amount, s = {}) {
      return {
        to: s.accountantEmail || '',
        subject: `Расчёт комиссионного вознаграждения от ${hotel(s)} за ${RU_MONTH[Number(month.slice(5)) - 1]}`,
        body: `Здравствуйте${s.accountantName ? ', ' + s.accountantName : ''}!\n\nНаправляю Вам отчёт агента (расчёт комиссионного вознаграждения) от ${hotel(s)} за ${ruMonth(month)}. ` +
          `Сумма комиссии по отчёту составляет ${fmt(amount)}\n\nПосле проверки, пожалуйста, отправьте отчёт в гостиницу и сообщите мне, когда комиссия поступит на счёт.` + sign(s),
      };
    },
  };


  const api = {
    DEFAULT_RATE, STAGES, toYmd, toNum, nightsBetween, monthOf, ruDate, ddmm, normNo, splitNos, fmt, ruMonth,
    nights, roomAmount, expectedInvoice, commissionOf, stageOf,
    ROOM_TYPES, MEALS, DEFAULT_TARIFF, TIERS, tierOf, rateFor, mealsOf, mealsPerNight, PAY_IN, PAY_OUT, isCash, waitingDays, checkBooking,
    bookingsForMonth, expectedForMonth, parseAgentReport, parseTsv, reconcile, parseInvoiceText, pdfItemsToText, drafts,
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.Booking = api;
})(typeof window !== 'undefined' ? window : globalThis);
