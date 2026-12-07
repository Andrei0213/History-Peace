/* 스베르방크 900번 문자 해석기 + 자동 분류
 * 예) "Счёт карты MIR-5832 12:40 Покупка 545р ЯндексGo Баланс: 101 440.44р"
 *     "СЧЁТ0996 11:07 Перевод по СБП из Т-Банк +4000р от ЕКАТЕРИНА Р. Баланс: 101944.44р"
 * 브라우저와 Node(테스트) 양쪽에서 동작합니다.
 */
(function (root) {
  // ---------- 분류 항목 ----------
  const CATEGORIES = [
    { id: 'grocery', name: '마트·식료품', icon: '🛒' },
    { id: 'dining', name: '외식·카페', icon: '🍽️' },
    { id: 'transport', name: '교통·택시', icon: '🚕' },
    { id: 'shopping', name: '쇼핑·생활', icon: '🛍️' },
    { id: 'telecom', name: '통신·구독', icon: '📱' },
    { id: 'health', name: '의료·약국', icon: '💊' },
    { id: 'leisure', name: '문화·여가', icon: '🎬' },
    { id: 'housing', name: '주거·공과금', icon: '🏠' },
    { id: 'transfer_out', name: '보낸 이체', icon: '📤' },
    { id: 'cash', name: '현금 인출', icon: '🏧' },
    { id: 'other', name: '기타 지출', icon: '📦' },
    { id: 'income', name: '받은 돈', icon: '📥' },
    { id: 'salary', name: '급여', icon: '💼' },
    { id: 'refund', name: '환불', icon: '↩️' },
  ];

  // 가맹점 이름에 들어 있는 단어로 분류 (대소문자 무시)
  const RULES = [
    ['grocery', ['magnit', 'магнит', 'pyaterochka', 'пятерочка', 'пятёрочка', 'perekrestok', 'перекресток', 'перекрёсток',
      'vkusvill', 'вкусвилл', 'lenta', 'лента', 'auchan', 'ашан', 'dixy', 'дикси', 'metro c&c', 'samokat', 'самокат',
      'okey', "o'key", 'spar', 'magnoliy', 'магнолия', 'azbuka', 'азбука вкуса', 'globus', 'глобус', 'krasnoe&beloe',
      'красное&белое', 'bristol', 'бристоль', 'chizhik', 'чижик', 'svetofor', 'светофор', 'producty', 'продукты', 'myaso', 'мясо']],
    ['dining', ['rest', 'ресторан', 'cafe', 'кафе', 'coffee', 'кофе', 'kofe', 'shokoladnitsa', 'шоколадница', 'kfc',
      'rostics', 'вкусно и точка', 'vkusno', 'burger', 'бургер', 'dodo', 'додо', 'pizza', 'пицца', 'yandex eda', 'яндекс еда',
      'eda', 'delivery club', 'starbucks', 'cofix', 'surf', 'stolovaya', 'столовая', 'bar ', 'бар ', 'sushi', 'суши',
      'teremok', 'теремок', 'pekarnya', 'пекарня', 'khleb', 'хлеб', 'bakery']],
    ['transport', ['yandexgo', 'яндексgo', 'yandex go', 'yandex*taxi', 'yandex.taxi', 'taxi', 'такси', 'uber', 'citymobil',
      'mosmetro', 'метрополитен', 'metropoliten', 'mosgortrans', 'мосгортранс', 'troika', 'тройка', 'citydrive', 'delimobil',
      'делимобиль', 'belka', 'rzd', 'ржд', 'aeroflot', 'аэрофлот', 'pobeda', 'победа', 'azs', 'азс', 'lukoil', 'лукойл',
      'gazpromneft', 'газпромнефть', 'rosneft', 'роснефть', 'tatneft', 'shell', 'parking', 'парковка', 'whoosh', 'urent']],
    ['shopping', ['wildberries', 'wb ', 'ozon', 'озон', 'yandex market', 'яндекс маркет', 'market', 'fix price', 'фикс прайс',
      'leroy', 'леруа', 'ikea', 'dns', 'mvideo', 'м.видео', 'eldorado', 'эльдорадо', 'sportmaster', 'спортмастер',
      'zolotoe yabloko', 'золотое яблоко', 'letual', 'летуаль', 'detsky mir', 'детский мир', 'hoff', 'lamoda', 'avito', 'авито']],
    ['telecom', ['mts', 'мтс', 'beeline', 'билайн', 'megafon', 'мегафон', 'tele2', 'теле2', 'rostelecom', 'ростелеком',
      'yandex plus', 'яндекс плюс', 'plus', 'kinopoisk', 'кинопоиск', 'ivi', 'okko', 'vk ', 'вконтакте', 'apple.com',
      'google', 'sberprime', 'сберпрайм', 'telegram', 'internet', 'интернет']],
    ['health', ['apteka', 'аптека', 'zdravcity', 'здравсити', 'rigla', 'ригла', 'gorzdrav', 'горздрав', 'klinika', 'клиника',
      'medsi', 'медси', 'invitro', 'инвитро', 'stomatolog', 'стоматолог', 'doctor', 'доктор', 'hospital', 'больница']],
    ['leisure', ['kino', 'кино', 'cinema', 'teatr', 'театр', 'muzey', 'музей', 'park', 'парк', 'fitnes', 'фитнес',
      'fitness', 'steam', 'playstation', 'concert', 'концерт', 'afisha', 'афиша', 'bilet', 'билет']],
    ['housing', ['zhkh', 'жкх', 'kvartplata', 'квартплата', 'mosenergo', 'мосэнерго', 'energosbyt', 'энергосбыт',
      'vodokanal', 'водоканал', 'arenda', 'аренда', 'uk ', 'ук ']],
  ];

  function guessCategory(merchant, type, learned) {
    const key = merchantKey(merchant);
    if (learned && key && learned[key]) return learned[key];
    if (type === 'income') return 'income';
    if (type === 'salary') return 'salary';
    if (type === 'refund') return 'refund';
    if (type === 'transfer_out') return 'transfer_out';
    if (type === 'cash') return 'cash';
    const m = ' ' + (merchant || '').toLowerCase() + ' ';
    for (const [cat, words] of RULES) {
      for (const w of words) {
        // 짧은 단어(4자 이하)는 단어 경계로만 비교해 오분류를 줄임 (예: "rest" ≠ "forest")
        if (w.trim().length <= 4) {
          const re = new RegExp('(^|[^\\p{L}])' + escapeRe(w.trim()) + '([^\\p{L}]|$)', 'iu');
          if (re.test(m)) return cat;
        } else if (m.includes(w)) return cat;
      }
    }
    return 'other';
  }
  const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const merchantKey = (m) => (m || '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

  // ---------- 숫자 ----------
  // "101 440.44" / "4000" / "1 234,56" → 숫자
  function num(s) {
    if (s == null) return null;
    const t = String(s).replace(/[\s  ]/g, '').replace(',', '.');
    const v = parseFloat(t);
    return Number.isFinite(v) ? v : null;
  }
  const AMOUNT = '([+\\-−]?)\\s?(\\d[\\d\\s\\u00a0\\u202f]*(?:[.,]\\d{1,2})?)\\s?(р|₽|руб\\.?|rub|\\$|usd|€|eur|₩|krw|¥|cny|юан(?:ей|я|ь)?)(?![\\p{L}])';
  const CURRENCY = (c) => {
    c = c.toLowerCase();
    if (/^(р|₽|руб|rub)/.test(c)) return 'RUB';
    if (c === '$' || c === 'usd') return 'USD';
    if (c === '€' || c === 'eur') return 'EUR';
    if (c === '₩' || c === 'krw') return 'KRW';
    return 'CNY';
  };

  // ---------- 문자 한 통 해석 ----------
  const START_RE = /(СЧ[ЁЕ]Т\s?\d{4}|Сч[ёе]т карты\s+[A-ZА-Я]+[-\s]?\d{4}|(?:ECMC|MIR|VISA|MAES|МИР)[-\s]?\d{4})/giu;

  function parseOne(raw) {
    const text = raw.replace(/\s+/g, ' ').trim();
    const acc = text.match(/(?:СЧ[ЁЕ]Т\s?(\d{4}))|(?:Сч[ёе]т карты\s+([A-ZА-Я]+)[-\s]?(\d{4}))|(?:(ECMC|MIR|VISA|MAES|МИР)[-\s]?(\d{4}))/iu);
    if (!acc) return null;
    const account = acc[1] ? '계좌 ' + acc[1] : `${(acc[2] || acc[4]).toUpperCase()} ${acc[3] || acc[5]}`;
    let rest = text.slice(acc.index + acc[0].length).trim();

    // 시간 (문자에는 날짜가 없고 시간만 있음; "07.12.26 11:39" 같은 날짜가 있으면 함께 읽음)
    let time = null, date = null;
    const tm = rest.match(/^(?:(\d{2})\.(\d{2})(?:\.(\d{2,4}))?\s)?(\d{1,2}):(\d{2})\s*/);
    if (tm) {
      if (tm[1]) date = { d: +tm[1], m: +tm[2], y: tm[3] ? (+tm[3] < 100 ? 2000 + +tm[3] : +tm[3]) : null };
      time = `${String(tm[4]).padStart(2, '0')}:${tm[5]}`;
      rest = rest.slice(tm[0].length);
    }

    // 잔액
    let balance = null;
    const bal = rest.match(/Баланс:?\s*(\d[\d\s  ]*(?:[.,]\d{1,2})?)\s?(р|₽|руб)?/iu);
    let body = rest;
    if (bal) { balance = num(bal[1]); body = rest.slice(0, bal.index).trim(); }

    // 금액
    const am = body.match(new RegExp(AMOUNT, 'iu'));
    if (!am) return null;
    const amount = num(am[2]);
    const sign = am[1];
    const currency = CURRENCY(am[3]);
    const before = body.slice(0, am.index).trim();
    const after = body.slice(am.index + am[0].length).trim();
    const op = before.toLowerCase();

    // 종류 판단
    let type = 'expense';
    let counterparty = after;
    let bank = null;
    if (/^(покупка|оплата|списание|платёж|платеж|автоплат[её]ж|мобильный банк|комиссия)/.test(op)) {
      type = 'expense';
    } else if (/^(возврат|отмена)/.test(op)) {
      type = 'refund';
    } else if (/^(выдача|снятие)/.test(op)) {
      type = 'cash';
    } else if (/^(зарплата|аванс|зачисление зарплаты)/.test(op)) {
      type = 'salary';
    } else if (/^(зачисление|пополнение|взнос|поступление|кешб[еэ]к|cashback|бонус)/.test(op)) {
      type = 'income';
    } else if (/^перевод/.test(op)) {
      // 받은 이체: "+금액", "от 이름", "из 은행"   /   보낸 이체: "для 이름", "на 번호", "-금액"
      const both = ' ' + before + ' ' + after + ' ';
      const outgoing = sign === '-' || sign === '−' || /\s(для|на|клиенту|получателю)\s/i.test(both);
      const incoming = sign === '+' || /\s(от|из)\s/i.test(both);
      type = incoming && !outgoing ? 'income' : outgoing ? 'transfer_out' : 'income';
      const from = after.match(/^(?:от|для|на)\s+(.+)$/i) || before.match(/\s(?:для|клиенту|получателю)\s+(.+)$/i);
      if (from) counterparty = from[1];
      const bk = before.match(/(?:из|в)\s+(.+)$/i);
      if (bk) bank = bk[1].trim();
    } else if (sign === '+') {
      type = 'income';
    } else if (!op) {
      type = 'expense';
    }
    counterparty = counterparty.replace(/^(от|для|в|на)\s+/i, '').trim();
    if (!counterparty && bank) counterparty = bank;

    return {
      account, time, date, amount, currency, type,
      operation: before || null,
      merchant: counterparty || null,
      bank,
      balance,
      raw: raw.trim(),
    };
  }

  // ---------- 여러 통을 한 번에 붙여넣은 경우 ----------
  function splitMessages(text) {
    const starts = [];
    let m;
    START_RE.lastIndex = 0;
    while ((m = START_RE.exec(text))) starts.push(m.index);
    if (!starts.length) return text.trim() ? [text.trim()] : [];
    const parts = [];
    if (starts[0] > 0) parts.push(text.slice(0, starts[0]));
    for (let i = 0; i < starts.length; i++) {
      // "Баланс: …р" 뒤에 붙은 다른 문자(인증번호 등)는 따로 떼어냄
      const chunk = text.slice(starts[i], starts[i + 1]);
      const b = chunk.match(/Баланс:?\s*\d[\d\s  ]*(?:[.,]\d{1,2})?\s?(р|₽|руб\.?)?/iu);
      if (b) {
        const end = b.index + b[0].length;
        parts.push(chunk.slice(0, end), chunk.slice(end));
      } else parts.push(chunk);
    }
    return parts.map((p) => p.trim()).filter((p) => p.length > 3);
  }

  function parseMany(text) {
    const ok = [], failed = [];
    for (const part of splitMessages(text)) {
      // 인증번호·광고 문자 등은 건너뜀
      if (/(пароль|код[: ]|никому не сообщайте)/i.test(part)) { failed.push({ raw: part, reason: '인증번호/안내 문자' }); continue; }
      const r = parseOne(part);
      if (r) ok.push(r); else failed.push({ raw: part, reason: '형식을 알 수 없음' });
    }
    return { ok, failed };
  }

  // 지출이면 음수, 수입이면 양수로 계산할 때 사용
  const isIncome = (type) => type === 'income' || type === 'salary' || type === 'refund';

  const api = { CATEGORIES, RULES, parseOne, parseMany, splitMessages, guessCategory, merchantKey, isIncome, num };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.Sber = api;
})(typeof window !== 'undefined' ? window : globalThis);
