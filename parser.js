/* 한국어 자연어 날짜/시간 파서 + 자동 분류
 * 예) "내일 오후 3시 치과", "다음주 금요일 회의", "12월 24일 7시반 저녁약속"
 * 브라우저와 Node(테스트) 양쪽에서 동작합니다.
 */
(function (root) {
  const DAY_NAMES = ['일', '월', '화', '수', '목', '금', '토'];
  const NUM_WORDS = {
    '열한': 11, '열두': 12, '열': 10, '한': 1, '두': 2, '세': 3, '네': 4,
    '다섯': 5, '여섯': 6, '일곱': 7, '여덟': 8, '아홉': 9,
  };

  // "세 시" → "3시" 처럼 한글 수사를 숫자로 바꿔줍니다 (음성 인식 결과 대비)
  function normalize(text) {
    return text.replace(/(열한|열두|열|한|두|세|네|다섯|여섯|일곱|여덟|아홉)\s*시/g,
      (_, w) => NUM_WORDS[w] + '시');
  }

  function parseDate(input, now) {
    now = now ? new Date(now) : new Date();
    const text = normalize(input);
    const removed = [];
    let date = null;
    let m;

    const take = (match) => { removed.push(match); };
    const startOfDay = (d) => { const x = new Date(d); x.setHours(0, 0, 0, 0); return x; };

    // 1) 상대 날짜
    const rel = [['오늘', 0], ['금일', 0], ['내일', 1], ['낼', 1], ['모레', 2], ['글피', 3]];
    for (const [word, add] of rel) {
      const re = new RegExp('(^|\\s)' + word + '(은|에|까지|부터)?(?=\\s|$)');
      if ((m = text.match(re))) {
        date = startOfDay(now); date.setDate(date.getDate() + add);
        take(m[0]); break;
      }
    }

    // 2) N일 후 / N주 후
    if (!date && (m = text.match(/(\d+)\s*(일|주)\s*(후|뒤)(에)?/))) {
      date = startOfDay(now);
      date.setDate(date.getDate() + Number(m[1]) * (m[2] === '주' ? 7 : 1));
      take(m[0]);
    }

    // 3) (이번주|다음주|다다음주) X요일
    if (!date && (m = text.match(/(이번\s*주|다음\s*주|담주|다다음\s*주)?\s*([일월화수목금토])요일(에|까지|부터)?/))) {
      const target = DAY_NAMES.indexOf(m[2]);
      const today = now.getDay();
      date = startOfDay(now);
      const week = (m[1] || '').replace(/\s/g, '');
      if (week === '다음주' || week === '담주' || week === '다다음주') {
        // 다음 주 월요일 기준으로 계산 (한국식: 주는 월요일 시작)
        const toNextMon = ((8 - today) % 7) || 7;
        const monIdx = (target + 6) % 7; // 월=0 ... 일=6
        let add = toNextMon + monIdx;
        if (week === '다다음주') add += 7;
        date.setDate(date.getDate() + add);
      } else {
        let add = (target - today + 7) % 7;
        if (!week && add === 0) add = 0; // "금요일" 이 오늘이면 오늘
        date.setDate(date.getDate() + add);
      }
      take(m[0]);
    }

    // 4) N월 N일 / M/D / YYYY-MM-DD
    if (!date && (m = text.match(/(?:(\d{4})\s*년\s*)?(\d{1,2})\s*월\s*(\d{1,2})\s*일(에|까지|부터)?/))) {
      date = makeDate(now, m[1], m[2], m[3]); take(m[0]);
    }
    if (!date && (m = text.match(/(\d{4})-(\d{1,2})-(\d{1,2})/))) {
      date = makeDate(now, m[1], m[2], m[3]); take(m[0]);
    }
    if (!date && (m = text.match(/(^|\s)(\d{1,2})\/(\d{1,2})(?=\s|$|에)/))) {
      date = makeDate(now, null, m[2], m[3]); take(m[0]);
    }
    // "25일" 처럼 날짜만
    if (!date && (m = text.match(/(^|\s)(\d{1,2})일(에|까지)?(?=\s|$)/))) {
      const d = Number(m[2]);
      if (d >= 1 && d <= 31) {
        date = startOfDay(now); date.setDate(d);
        if (date < startOfDay(now)) date.setMonth(date.getMonth() + 1);
        take(m[0]);
      }
    }

    // 5) 시간
    let hasTime = false;
    let hour = 0, minute = 0;
    if ((m = text.match(/(오전|오후|아침|점심|저녁|밤|낮|새벽)?\s*(\d{1,2})\s*시\s*(반|(\d{1,2})\s*분)?(에|까지|부터)?/))) {
      hour = Number(m[2]);
      minute = m[3] === '반' ? 30 : (m[4] ? Number(m[4]) : 0);
      hour = adjustHour(hour, m[1]);
      hasTime = true; take(m[0]);
    } else if ((m = text.match(/(오전|오후|아침|저녁|밤)?\s*(\d{1,2}):(\d{2})(에|까지|부터)?/))) {
      hour = adjustHour(Number(m[2]), m[1], true);
      minute = Number(m[3]);
      hasTime = true; take(m[0]);
    } else if ((m = text.match(/(^|\s)(정오|자정)(에)?/))) {
      hour = m[2] === '정오' ? 12 : 0; hasTime = true; take(m[0]);
    }

    if (!date && !hasTime) return null;

    if (!date) {
      // 시간만 있으면: 아직 안 지났으면 오늘, 지났으면 내일
      date = startOfDay(now);
      const cand = new Date(date); cand.setHours(hour, minute);
      if (cand <= now) date.setDate(date.getDate() + 1);
    }
    if (hasTime) date.setHours(hour, minute, 0, 0);

    let rest = text;
    for (const r of removed) rest = rest.replace(r, ' ');
    rest = rest.replace(/^\s*(에|에는|까지)\s+/, '').replace(/\s+/g, ' ').trim();

    return { date, allDay: !hasTime, rest };
  }

  function makeDate(now, y, mo, d) {
    const date = new Date(now);
    date.setHours(0, 0, 0, 0);
    date.setDate(1);
    if (y) date.setFullYear(Number(y));
    date.setMonth(Number(mo) - 1);
    date.setDate(Number(d));
    if (!y) {
      const today = new Date(now); today.setHours(0, 0, 0, 0);
      if (date < today) date.setFullYear(date.getFullYear() + 1);
    }
    return date;
  }

  function adjustHour(h, qualifier, is24h) {
    if (qualifier === '오후' || qualifier === '저녁' || qualifier === '밤' || qualifier === '낮' || qualifier === '점심') {
      if (h < 12) h += 12;
      if ((qualifier === '낮' || qualifier === '점심') && h > 15) h -= 12;
    } else if (qualifier === '오전' || qualifier === '아침' || qualifier === '새벽') {
      if (h === 12) h = 0;
    } else if (!is24h && h >= 1 && h <= 6) {
      h += 12; // "3시 회의" → 보통 오후 3시
    }
    return h % 24;
  }

  // 입력 문장을 메모 / 일정 / 아이디어 로 자동 분류
  function classify(input, now) {
    const raw = input.trim();
    let m;
    if ((m = raw.match(/^(아이디어|아이디아|idea|생각)\s*[:：,]?\s*/i))) {
      return { type: 'idea', text: raw.slice(m[0].length) || raw };
    }
    if ((m = raw.match(/^(메모|memo|노트)\s*[:：,]?\s*/i))) {
      return { type: 'memo', text: raw.slice(m[0].length) || raw };
    }
    let forced = false;
    let body = raw;
    if ((m = raw.match(/^(일정|약속|할일|할 일|리마인드|알림)\s*[:：,]?\s*/))) {
      forced = true; body = raw.slice(m[0].length) || raw;
    }
    const parsed = parseDate(body, now);
    if (parsed) {
      return { type: 'schedule', text: parsed.rest || body, due: parsed.date, allDay: parsed.allDay };
    }
    if (forced) return { type: 'schedule', text: body, due: null, allDay: true };
    return { type: 'memo', text: raw };
  }

  function extractTags(text) {
    const tags = [];
    const re = /#([\p{L}\p{N}_]+)/gu;
    let m;
    while ((m = re.exec(text))) if (!tags.includes(m[1])) tags.push(m[1]);
    return tags;
  }

  const api = { parseDate, classify, extractTags, normalize };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.MemoParser = api;
})(typeof window !== 'undefined' ? window : globalThis);
