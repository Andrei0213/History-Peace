/* 아침 러시아어 — 화면과 저장. 수업은 Claude가 그날 뉴스를 검색해 만든다. */
{
  const C = window.Core, $ = (s) => document.querySelector(s), main = $('#main');
  const SVG = 'http://www.w3.org/2000/svg';
  // 글은 모두 textContent로 넣는다 (뉴스·AI 답변은 마크업으로 취급하지 않음)
  const h = (tag, props = {}, ...kids) => {
    const e = document.createElement(tag);
    for (const [k, v] of Object.entries(props || {})) {
      if (v == null || v === false) continue;
      if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
      else if (k === 'class') e.className = v; else e.setAttribute(k, v === true ? '' : v);
    }
    e.append(...kids.flat().filter((x) => x != null && x !== false)); return e;
  };
  const TEA = `<svg viewBox="0 0 420 340" role="img" aria-label="받침 홀더에 담긴 홍차와 신문">
  <circle cx="300" cy="120" r="92" fill="#ffffff" opacity=".13"/>
  <path d="M-2000 300h4400v60H-2000z" fill="#0f2a78"/>
  <g transform="rotate(-5 110 270)"><path d="M8 232h196v62H8z" fill="#fff"/><path d="M8 282h196v12H8z" fill="#c3d0f3"/><path d="M8 232h196v9H8z" fill="#dfe7fb"/>
  <text x="20" y="268" font-family="Noto Sans,sans-serif" font-weight="800" font-size="26" fill="#16389a">НОВОСТИ</text><path d="M162 250h30M162 258h30M162 266h22" stroke="#8fa5df" stroke-width="3"/></g>
  <ellipse cx="290" cy="304" rx="96" ry="12" fill="#091c55"/>
  <path d="M232 104h116l-9 190h-98z" fill="#dfeaff" opacity=".45"/><path d="M234 138h112l-7 150h-98z" fill="#b5401d"/><path d="M234 138h112l-1 26c-40 12-70-8-110 2z" fill="#d9652c"/>
  <ellipse cx="290" cy="138" rx="56" ry="8" fill="#ee9148"/>
  <circle cx="330" cy="116" r="27" fill="#ffd84a"/><circle cx="330" cy="116" r="21" fill="#fff3b8"/><path d="M330 97v38M311 116h38M317 103l26 26M343 103l-26 26" stroke="#ffd84a" stroke-width="3"/>
  <path d="M234 200h112l-5 92c-1 10-101 10-102 0z" fill="#e9eefb"/><path d="M308 200h38l-5 92c0 5-12 7-33 7z" fill="#b3c1e6"/><path d="M232 196h116v10H232z" fill="#fff"/>
  <path d="M344 214c50-8 52 62-3 56" fill="none" stroke="#e9eefb" stroke-width="12"/>
  <g fill="none" stroke="#16389a" stroke-width="4" stroke-linecap="round"><circle cx="280" cy="246" r="11"/><path d="M280 235c-10-18 10-18 0 0M280 257c-10 18 10 18 0 0M269 246c-18-10-18 10 0 0M291 246c18-10 18 10 0 0"/><path d="M247 218c8 10 8 46 2 62M313 218c-8 10-8 46-2 62"/></g>
  <path d="M244 112l5 82" stroke="#fff" stroke-width="5" stroke-linecap="round" opacity=".8"/>
  <g class="steam" fill="none" stroke="#fff" stroke-width="7" stroke-linecap="round" opacity=".55"><path d="M266 84c-16-20 14-30 0-54"/><path d="M296 76c-14-18 14-28 0-50"/></g></svg>`;
  const art = () => { const d = document.createElement('div'); d.innerHTML = TEA; return d.firstElementChild; };   // 고정 그림
  const icon = () => { const s = document.createElementNS(SVG, 'svg'), p = document.createElementNS(SVG, 'path'); s.setAttribute('viewBox', '0 0 18 18'); p.setAttribute('d', 'M4 2l12 7-12 7z'); s.append(p); return s; };

  const STEPS = [
    ['복습', 2, '저장한 단어 다시 보기', '잊을 때쯤 다시 나와요'],
    ['단어', 1, '오늘 뉴스의 핵심 단어', '아는지 헷갈리는지 고르면 단어장에 저장돼요'],
    ['읽기', 2, '뉴스 읽고 듣기', '낱말을 누르면 뜻이, 문장 옆 버튼을 누르면 소리가 나와요'],
    ['쉐도잉', 2, '따라 말하기 (쉐도잉)', '한 문장씩 듣고 바로 따라 말해요. 속도와 횟수를 고를 수 있어요'],
    ['문법', 1, '문법 한 가지', '오늘 글에 나온 표현 하나만 봐요'],
    ['문제', 1, '확인 문제', '내용·단어·문법을 짧게 확인해요'],
    ['쓰기', 1, '한 문장 쓰기', 'Claude가 바로 고쳐 줘요'],
  ];
  const today = () => C.ymd(new Date());
  const niceDate = (s) => new Intl.DateTimeFormat('ko-KR', { month: 'long', day: 'numeric', weekday: 'long' }).format(C.parse(s));
  const S = { ready: false, failed: '', set: { level: 'B1', topic: 'auto', rate: 0.85, stress: true, shRate: 0.85, shMode: 'after', shTimes: 2 }, words: new Map(), days: new Map(), lessons: new Map(), making: '', err: '', run: null, search: '' };
  let db = null, sample = null, tts = null, noStore = false;

  const ru = (s) => S.set.stress ? s : C.strip(s);
  const toast = (t, label, fn) => {
    const e = $('#toast'); e.replaceChildren(t); if (fn) { const b = h('button', { style: 'margin-left:12px;background:none;color:inherit', onclick: () => { e.hidden = true; fn(); } }, label); e.append(b); }
    e.hidden = false; clearTimeout(toast.t); toast.t = setTimeout(() => e.hidden = true, fn ? 7000 : 3500);
  };

  // ---------- 저장: 문서마다 한 번에 하나씩, 마지막 값만 ----------
  const queue = new Map();
  const save = (path, data) => {
    if (!db) { if (!noStore) { noStore = true; toast('지금은 저장소에 연결되지 않아 기록이 남지 않아요.'); } return; }
    const q = queue.get(path) || {}; q.next = { data }; queue.set(path, q);
    if (q.busy) return;
    q.busy = (async () => {
      while (q.next) {
        const { data: d } = q.next; q.next = null;
        const go = () => d ? db.doc(path).set(d) : db.doc(path).delete();
        try { await go(); } catch (e) {
          try { if (e?.code !== 'unavailable') throw e; await new Promise((r) => setTimeout(r, 800 + Math.random() * 800)); await go(); }
          catch { toast('저장하지 못했어요. 인터넷 연결을 확인해 주세요.'); }
        }
      }
      q.busy = null;
    })();
  };
  const clean = ({ id, ...w }) => w;
  const putWord = (w) => { S.words.set(w.id, w); save('words/' + w.id, clean(w)); };
  const makeWord = (v) => ({ id: C.wordId(v.ru), ru: v.ru, ko: v.ko, info: v.info || '', ex_ru: v.ex_ru || '', ex_ko: v.ex_ko || '', added: today() });
  const putDay = () => { const r = S.run; if (!r || r.again) return; const d = { date: r.date, title: r.lesson.title_ko, v: 2, step: r.step, done: !!r.done, seconds: Math.round(r.sec), score: r.score ?? null, total: r.lesson.quiz.length }; S.days.set(r.date, d); save('days/' + r.date, d); };

  // ---------- 소리 ----------
  const canSpeak = () => tts || ('speechSynthesis' in window && speechSynthesis.getVoices().some((v) => v.lang.startsWith('ru')));
  const say = async (lines, onLine, rate = S.set.rate) => {   // 끝까지 읽었으면 true
    lines = [].concat(lines).map(C.strip);
    if (tts) {
      say.on = onLine; let ok = false;
      try { await tts.speak(lines.map((text, i) => ({ text, id: String(i), language: 'ru', rate: +rate }))); ok = true; }
      catch (e) { if (e?.code === 'rate_limited') toast('잠시 후에 다시 들어 주세요.'); else if (e?.code === 'not_granted') toast('소리 사용이 꺼져 있어요.'); }
      if (say.on === onLine) { say.on = null; onLine?.(-1); }
      return ok;
    }
    const v = 'speechSynthesis' in window && speechSynthesis.getVoices().find((x) => x.lang.startsWith('ru'));
    if (!v) { toast('이 기기에서는 러시아어 음성을 쓸 수 없어요.'); return false; }
    speechSynthesis.cancel();
    return new Promise((done) => lines.forEach((text, i) => {
      const u = new SpeechSynthesisUtterance(text); u.voice = v; u.lang = 'ru-RU'; u.rate = +rate; u.onstart = () => onLine?.(i); u.onerror = () => done(false);
      if (i === lines.length - 1) u.onend = () => { onLine?.(-1); done(true); }; speechSynthesis.speak(u);
    }));
  };
  let shadowRun = 0;   // 값이 바뀌면 진행 중이던 쉐도잉이 멈춘다
  const hush = () => { shadowRun++; try { tts ? tts.stop() : window.speechSynthesis?.cancel(); } catch { /* 이미 멈춤 */ } };
  const player = (text, label = '듣기') => h('button', { class: 'play', type: 'button', 'aria-label': label, onclick: () => say(text) }, icon());

  // ---------- 수업 만들기 ----------
  const WHY = {
    not_granted: 'Claude 사용을 허용해야 수업을 만들 수 있어요. 버튼을 다시 누르고 허용해 주세요.',
    rate_limited: '지금은 사용 한도에 걸렸어요. 잠시 뒤에 다시 눌러 주세요.',
    no_source: '출처를 확인할 수 있는 뉴스를 찾지 못했어요. 한 번 더 눌러 주세요.',
    no_search: '지금은 뉴스 검색을 쓸 수 없어서 수업을 만들지 않았어요. 지어낸 뉴스로 공부하지 않도록 멈췄어요.',
  };
  const make = async () => {
    if (S.making) return;
    S.err = ''; S.making = '러시아 뉴스를 찾아 쉬운 글로 바꾸고 있어요'; home();
    const date = today(), { level, topic } = S.set;
    try {
      if (!(await sample.limits())?.webSearch) throw new Error('no_search');
      const avoid = [...S.lessons.values()].sort((a, b) => b.date.localeCompare(a.date)).slice(0, 7).map((l) => l.title_ko);
      const a = await sample(C.newsPrompt({ date, level, topic, avoid }), { webSearch: true });
      const news = C.checkNews(C.readJson(a.text), a.sources);
      S.making = '찾았어요. 단어와 문제를 만들고 있어요'; home();
      const b = await sample(C.studyPrompt({ level, news }));
      const lesson = { date, level, ...news, ...C.checkStudy(C.readJson(b.text)) };
      S.lessons.set(date, lesson); save('lessons/' + date, lesson);
      if (S.days.has(date) && !S.days.get(date).done) { S.days.delete(date); save('days/' + date, null); }
    } catch (e) { S.err = WHY[e?.code] || WHY[e?.message] || '수업을 만들다가 문제가 생겼어요. 다시 눌러 주세요.'; }
    S.making = ''; if (!S.run) route();
  };

  // ---------- 첫 화면 ----------
  const home = () => {
    if (S.run || (location.hash || '#today') !== '#today') return;
    const t = today(), L = S.lessons.get(t), day = S.days.get(t), n = C.streak([...S.days.values()].filter((d) => d.done).map((d) => d.date), t);
    const due = C.dueWords([...S.words.values()], t).length;
    let body;
    if (!S.ready) body = [h('h1', {}, '아침 러시아어'), h('p', {}, S.failed || '불러오는 중이에요.')];
    else if (S.making) body = [h('h1', {}, niceDate(t)), h('div', { class: 'row', role: 'status' }, h('div', { class: 'spin' }), S.making), h('p', {}, due ? `기다리는 동안 단어장에서 복습할 단어 ${due}개를 볼 수 있어요.` : '이 화면을 열어 둔 채 기다려 주세요.')];
    else if (L) body = [h('h1', { lang: 'ru' }, ru(L.title_ru)), h('p', {}, L.title_ko), day?.done && h('p', {}, `오늘 공부를 마쳤어요. ${n}일째 이어가는 중이에요.`), S.err && h('p', { role: 'alert' }, S.err),
      h('div', { class: 'row' }, h('button', { class: 'main', onclick: () => start(L, day?.done) }, day?.done ? '다시 보기' : day ? '이어서 하기' : '10분 시작하기'), !day?.done && sample && h('button', { onclick: make }, '다른 뉴스로 바꾸기'))];
    else body = [h('h1', {}, niceDate(t)), h('p', {}, sample ? '오늘 러시아 뉴스로 10분 수업을 만들어 드릴게요.' : '새 수업은 Claude에 로그인한 화면에서 만들 수 있어요.'), S.err && h('p', { role: 'alert' }, S.err),
      sample && h('button', { class: 'main', onclick: make }, '오늘 뉴스로 수업 만들기')];
    main.replaceChildren(h('section', { class: 'hero' }, h('div', { class: 'in' }, h('div', {}, body), art())),
      h('section', { class: 'plan' }, h('h2', {}, n && !day?.done ? `${n}일 연속, 오늘도 이어가 볼까요` : '10분은 이렇게 써요'),
        h('ol', {}, STEPS.map(([, m, a, b], i) => h('li', {}, h('b', {}, m + '분'), h('div', {}, L && !S.making && (i || due) ? h('button', { class: 'jump', onclick: () => start(L, day?.done, i) }, i ? a : `${a} (${due}개)`) : h('b', {}, i === 0 && S.ready ? a + ' (오늘은 없음)' : a), h('span', {}, b)))))));
  };

  // ---------- 수업 진행 ----------
  const start = (lesson, again, at) => {
    const day = !again && S.days.get(lesson.date);
    const review = again && at !== 0 ? [] : C.dueWords([...S.words.values()], today());
    S.run = { lesson, date: lesson.date, again: !!again, step: at ?? (day ? day.step + (!day.v && day.step > 2 ? 1 : 0) : again ? 1 : 0),   // 쉐도잉이 생기기 전 기록은 한 칸 밀어 준다
      sec: day?.seconds || 0, review, ri: 0, vi: 0, open: false, picks: {}, score: day?.score ?? null, ko: false, fix: null, done: false };
    if (S.run.step === 0 && !review.length) S.run.step = 1;
    putDay(); step();
  };
  const go = (n) => { hush(); $('#gloss').hidden = true; const r = S.run; r.step = n; r.open = false; if (n === 1) r.vi = 0; if (n >= STEPS.length) r.done = true; putDay(); step(); scrollTo(0, 0); };
  const leave = () => { hush(); putDay(); S.run = null; $('#gloss').hidden = true; location.hash = '#today'; route(); scrollTo(0, 0); };
  const clock = (s) => { const left = Math.max(0, 600 - Math.floor(s)); return left ? `${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}` : '10분 완료'; };
  let tick = Date.now();
  setInterval(() => { const now = Date.now(), d = Math.min((now - tick) / 1000, 2); tick = now; if (S.run && !S.run.done && !document.hidden) { S.run.sec += d; const e = $('.bar time'); if (e) e.textContent = clock(S.run.sec); } }, 1000);

  const sources = (L) => h('div', { class: 'src' }, h('b', {}, `출처와 신뢰도: ${L.confidence}`), L.confidence_why && h('span', { class: 'soft' }, L.confidence_why),
    L.sources.filter((s) => /^https?:\/\//.test(s.url)).map((s) => h('a', { href: s.url, target: '_blank', rel: 'noopener' }, s.title || s.url)),
    h('span', { class: 'soft' }, `${L.news_date ? L.news_date + ' 보도를 바탕으로 ' : ''}학습용으로 쉽게 다시 쓴 글이에요. 기사 원문이 아니며, 강세 부호는 틀릴 수 있어요.`));

  const flash = (w, on) => {
    const r = S.run;
    return [h('div', { class: 'card' }, h('div', { class: 'ru', lang: 'ru' }, ru(w.ru)), player(w.ru),
      r.open && h('div', { class: 'ko' }, w.ko), r.open && w.info && h('div', { class: 'soft' }, w.info), r.open && w.ex_ru && h('div', {}, h('div', { lang: 'ru' }, ru(w.ex_ru)), h('div', { class: 'soft' }, w.ex_ko))),
      r.open ? h('div', { class: 'two' }, h('button', { onclick: () => on(false) }, '헷갈려요'), h('button', { class: 'main', onclick: () => on(true) }, '알아요')) : h('button', { class: 'main', onclick: () => { r.open = true; step(); } }, '뜻 보기')];
  };
  const showGloss = (g) => {
    const e = $('#gloss'), base = g.base || g.w, id = C.wordId(base);
    const b = h('button', { onclick: () => { putWord(C.grade(makeWord({ ru: base, ko: g.ko }), false, today())); e.hidden = true; toast('단어장에 넣었어요. 내일 복습에 나와요.'); } }, '단어장에 넣기');
    e.replaceChildren(h('div', {}, h('b', { lang: 'ru' }, ru(base)), h('div', {}, g.ko)), S.words.has(id) ? '저장됨' : b); e.hidden = false;
  };
  const sentence = (text, map) => C.tokens(text).map((k) => { const g = map.get(C.strip(k).toLowerCase()); return g ? h('button', { class: 'w', type: 'button', onclick: (e) => { e.stopPropagation(); showGloss(g); } }, ru(k)) : ru(k); });

  const VIEWS = [
    (r) => {
      const w = r.review[r.ri]; if (!w) return [h('p', {}, '복습할 단어가 없어요.')];
      return [h('p', {}, `${r.ri + 1} / ${r.review.length}`), ...flash(w, (ok) => { putWord(C.grade(w, ok, today())); r.ri++; r.open = false; r.ri >= r.review.length ? go(1) : step(); })];
    },
    (r) => {
      const V = r.lesson.vocab, v = V[r.vi]; if (!v) return [h('p', {}, '오늘 단어를 모두 봤어요.')];
      return [h('p', {}, `${r.vi + 1} / ${V.length}`), ...flash(v, (ok) => {
        const w = makeWord(v), old = S.words.get(w.id);
        // 이미 외우는 단어는 진도를 유지하고, 처음 보는 단어만 새로 넣는다
        if (!old) putWord(C.grade({ ...w, box: ok ? 0 : undefined }, ok, today())); else if (!ok) putWord(C.grade(old, false, today()));
        r.vi++; r.open = false; r.vi >= V.length ? go(2) : step();
      })];
    },
    (r) => {
      const L = r.lesson, map = new Map(L.gloss.map((g) => [g.w, g]));
      const rows = L.sentences.map((s) => h('div', { class: 'sent' }, player(s.ru, '이 문장 듣기'), h('div', {}, h('div', { class: 'ru', lang: 'ru' }, sentence(s.ru, map)), h('div', { class: 'ko', hidden: !r.ko }, s.ko))));
      const mark = (i) => rows.forEach((e, j) => e.classList.toggle('now', i === j));
      return [h('h3', { lang: 'ru' }, sentence(L.title_ru, map)), h('div', { class: 'row' }, h('button', { onclick: () => say(L.sentences.map((s) => s.ru), mark) }, '전체 듣기'), h('button', { onclick: () => { hush(); mark(-1); } }, '멈추기'),
        h('button', { onclick: (e) => { r.ko = !r.ko; rows.forEach((x) => x.querySelector('.ko').hidden = !r.ko); e.target.textContent = r.ko ? '해석 숨기기' : '해석 보기'; } }, r.ko ? '해석 숨기기' : '해석 보기')),
      h('div', { class: 'text' }, rows), sources(L)];
    },
    (r) => {
      const L = r.lesson.sentences, n = () => L[r.si];
      r.si ??= 0;
      const big = h('div', { class: 'ru', lang: 'ru' }), ko = h('div', { class: 'soft' }), count = h('div', { class: 'soft' }), state = h('b', { role: 'status' }), fill = h('span');
      const go1 = h('button', { class: 'main', type: 'button' });
      const draw = (phase = '', time = 0, rep = 0) => {
        big.textContent = ru(n().ru); ko.textContent = n().ko; count.textContent = `문장 ${r.si + 1} / ${L.length}${rep ? ` · ${rep} / ${S.set.shTimes}번째` : ''}`;
        state.textContent = { listen: S.set.shMode === 'after' ? '잘 들으세요' : '소리에 겹쳐 바로 따라 말하세요', speak: '지금 따라 말하세요', end: '모두 마쳤어요. 한 번 더 해도 좋아요.' }[phase] || '시작을 누르고 소리 내어 따라 말해 보세요';
        state.className = phase; go1.textContent = phase && phase !== 'end' ? '멈추기' : phase === 'end' ? '처음부터 다시' : '시작';
        fill.getAnimations().forEach((a) => a.cancel()); if (phase === 'speak') fill.animate([{ width: '0%' }, { width: '100%' }], { duration: time });
      };
      const stop = () => { hush(); draw(); };
      const play = async () => {
        hush(); const me = shadowRun, live = () => me === shadowRun, rest = (ms) => new Promise((f) => setTimeout(f, ms));
        for (; r.si < L.length; r.si++) {
          for (let k = 1; k <= S.set.shTimes; k++) {
            draw('listen', 0, k); const t0 = Date.now(), len = C.strip(n().ru).length;
            const ok = await say(n().ru, null, S.set.shRate);
            if (!live()) return; if (!ok) return draw();
            // 따라 말할 시간: 들은 길이만큼 + 1초 (연결 지연은 글자 수로 상한을 둔다)
            const gap = S.set.shMode === 'after' ? Math.min(Math.max(Date.now() - t0, len * 60), len * 130) + 1000 : 700;
            if (S.set.shMode === 'after') draw('speak', gap, k);
            await rest(gap); if (!live()) return;
          }
          if (r.si === L.length - 1) { draw('end'); r.si = 0; return; }
        }
      };
      const move = (d) => { const on = go1.textContent === '멈추기'; r.si = Math.min(Math.max(r.si + d, 0), L.length - 1); on ? play() : stop(); };
      go1.addEventListener('click', () => go1.textContent === '멈추기' ? stop() : play());
      const pick = (name, key, opts) => h('fieldset', {}, h('legend', {}, name), opts.map(([v, t]) => {
        const i = h('input', { type: 'radio', name: key, id: `${key}-${v}`, onchange: () => { S.set = { ...S.set, [key]: v }; save('settings/main', S.set); stop(); } }); i.checked = S.set[key] === v; return h('label', {}, i, h('span', {}, t));
      }));
      draw();
      return [h('div', { class: 'card shadow' }, count, big, ko, state, h('div', { class: 'gap' }, fill), h('div', { class: 'row' }, h('button', { type: 'button', onclick: () => move(-1) }, '앞 문장'), go1, h('button', { type: 'button', onclick: () => move(1) }, '뒤 문장'))),
        pick('속도', 'shRate', [[0.7, '느리게'], [0.85, '중간'], [1, '보통']]), pick('방식', 'shMode', [['after', '듣고 따라 말하기'], ['with', '겹쳐 말하기']]), pick('문장마다', 'shTimes', [[1, '1번'], [2, '2번'], [3, '3번']])];
    },
    (r) => { const g = r.lesson.grammar; return [h('h3', {}, g.title), h('div', {}, g.explain), ...g.examples.map((e) => h('div', { class: 'row' }, player(e.ru), h('div', { class: 'ex', style: 'flex:1' }, h('b', { lang: 'ru' }, ru(e.ru)), e.ko)))]; },
    (r) => r.lesson.quiz.map((q, i) => {
      const box = h('div', { class: 'q' });
      const draw = () => {
        const p = r.picks[i];
        box.replaceChildren(h('b', {}, `${i + 1}. ${ru(q.q)}`), ...q.options.map((o, j) => h('button', { type: 'button', disabled: p != null, class: p == null ? null : j === q.answer ? 'ok' : j === p ? 'no' : null, onclick: () => {
          r.picks[i] = j; if (Object.keys(r.picks).length === r.lesson.quiz.length) { r.score = r.lesson.quiz.filter((x, k) => r.picks[k] === x.answer).length; putDay(); } draw();
        } }, ru(o))), p != null && h('div', { role: 'status' }, (p === q.answer ? '맞았어요. ' : '아쉬워요. ') + ru(q.why)) || '');
      };
      draw(); return box;
    }),
    (r) => {
      const w = r.lesson.write, key = 'draft-' + r.date, out = h('div', { role: 'status', class: 'step', style: 'padding:0;width:100%' });
      const area = h('textarea', { id: 'answer', rows: 3, lang: 'ru', placeholder: '러시아어로 써 보세요', 'aria-label': '러시아어 문장' });
      try { area.value = localStorage.getItem(key) || ''; } catch { /* 저장 불가 */ }
      area.addEventListener('input', () => { try { localStorage.setItem(key, area.value); } catch { /* 저장 불가 */ } });
      const show = (f) => out.replaceChildren(h('div', { class: 'row' }, player(f.fixed), h('div', { class: 'ex', style: 'flex:1' }, h('b', { lang: 'ru' }, ru(f.fixed)), f.ok ? '자연스러운 문장이에요.' : '이렇게 고치면 좋아요.')), ...f.notes.map((n) => h('div', {}, n)));
      const btn = h('button', { class: 'main', onclick: async () => {
        const answer = area.value.trim(); if (!answer) return area.focus();
        btn.disabled = true; btn.textContent = '고치는 중이에요';
        try { const f = C.readJson((await sample(C.fixPrompt({ level: r.lesson.level, ko: w.ko, answer }))).text); r.fix = { ok: f.ok === true, fixed: String(f.fixed || answer), notes: (Array.isArray(f.notes) ? f.notes : []).map(String).slice(0, 3) }; show(r.fix); }
        catch (e) { out.replaceChildren(WHY[e?.code] || '첨삭을 받지 못했어요. 다시 눌러 주세요.'); }
        btn.disabled = false; btn.textContent = '다시 첨삭 받기';
      } }, '첨삭 받기');
      if (r.fix) show(r.fix);
      return [h('div', { class: 'ex' }, h('b', {}, w.ko), w.hint && h('span', { class: 'soft' }, '쓸 수 있는 말: ', ru(w.hint))), area, sample && btn, out];
    },
  ];
  const step = () => {
    const r = S.run;
    if (r.step >= STEPS.length) {
      const n = C.streak([...S.days.values()].filter((d) => d.done).map((d) => d.date), today());
      return main.replaceChildren(h('section', { class: 'hero' }, h('div', { class: 'in' }, h('div', {}, h('h1', { lang: 'ru' }, 'Молоде́ц!'), h('p', {}, r.again ? '지난 수업을 다시 봤어요.' : `오늘 공부 끝. ${n}일째 이어가고 있어요.`), r.score != null && h('p', {}, `확인 문제 ${r.lesson.quiz.length}개 중 ${r.score}개를 맞혔어요.`), h('button', { class: 'main', onclick: leave }, '마치기')), art())));
    }
    const [, , title] = STEPS[r.step], back = r.step > (r.review.length ? 0 : 1);
    main.replaceChildren(h('div', { class: 'bar' }, h('div', {}, h('b', {}, `${r.step + 1} / ${STEPS.length}`), h('time', {}, clock(r.sec)), h('button', { onclick: leave }, '나가기')),
      h('div', { class: 'tabs' }, STEPS.map(([name], i) => h('button', { type: 'button', class: i < r.step ? 'past' : null, 'aria-current': i === r.step ? 'step' : null, disabled: i === 0 && !r.review.length, onclick: () => i !== r.step && go(i) }, name)))),
      h('section', { class: 'step' }, h('h2', {}, title), ...VIEWS[r.step](r), h('div', { class: 'end' }, back ? h('button', { onclick: () => go(r.step - 1) }, '이전') : h('span'), h('button', { class: r.step > 1 ? 'main' : null, onclick: () => go(r.step + 1) }, r.step === STEPS.length - 1 ? '공부 마치기' : `${r.step < 2 ? '건너뛰기' : '다음'}: ${STEPS[r.step + 1][0]}`))));
  };

  // ---------- 단어장·기록 ----------
  const wordsView = () => {
    const list = h('div', { class: 'list' }), t = today();
    const draw = () => {
      const q = C.strip(S.search).toLowerCase(), all = [...S.words.values()].filter((w) => !q || C.strip(w.ru).toLowerCase().includes(q) || w.ko.includes(S.search.trim())).sort((a, b) => b.added.localeCompare(a.added) || a.ru.localeCompare(b.ru));
      list.replaceChildren(...(all.length ? all.map((w) => h('div', { class: 'item' }, player(w.ru), h('div', {}, h('b', { lang: 'ru' }, ru(w.ru)), h('span', {}, `${w.ko} · ${w.due <= t ? '오늘 복습' : w.due.slice(5).replace('-', '/') + ' 복습'}`)),
        h('button', { onclick: () => { S.words.delete(w.id); save('words/' + w.id, null); draw(); toast('지웠어요.', '되돌리기', () => { putWord(w); draw(); }); } }, '지우기'))) : [h('p', { class: 'soft' }, q ? '찾는 단어가 없어요.' : '아직 단어가 없어요. 수업에서 본 단어가 여기에 모여요.')]));
    };
    const input = h('input', { type: 'search', id: 'find', placeholder: '러시아어나 한국어로 찾기', 'aria-label': '단어 찾기', oninput: (e) => { S.search = e.target.value; draw(); } }); input.value = S.search;
    draw(); main.replaceChildren(h('section', { class: 'step' }, h('h2', {}, `단어장 ${S.words.size}개`), input, list));
  };
  const logView = () => {
    const t = today(), done = new Set([...S.days.values()].filter((d) => d.done).map((d) => d.date));
    const days = Array.from({ length: 14 }, (_, i) => C.addDays(t, i - 13));
    const L = [...S.lessons.values()].sort((a, b) => b.date.localeCompare(a.date));
    main.replaceChildren(h('section', { class: 'step' }, h('h2', {}, '기록'), h('div', {}, h('div', { class: 'big' }, C.streak(done, t) + '일'), '연속으로 공부한 날'),
      h('div', { class: 'week', role: 'img', 'aria-label': `최근 14일 중 ${days.filter((d) => done.has(d)).length}일 공부` }, days.map((d) => h('span', { class: done.has(d) ? 'on' : null }, String(+d.slice(8))))),
      h('h3', {}, '지난 수업'), h('div', { class: 'list' }, L.length ? L.map((l) => { const d = S.days.get(l.date); return h('div', { class: 'item log' }, h('div', {}, h('b', {}, l.title_ko), h('span', {}, `${niceDate(l.date)} · ${d?.done ? (d.score != null ? `문제 ${d.score}/${d.total}` : '완료') : '아직 안 끝냄'}`)), h('button', { onclick: () => start(l, l.date !== t || d?.done) }, '보기')); }) : h('p', { class: 'soft' }, '첫 수업을 마치면 여기에 쌓여요.'))));
  };
  const route = () => {
    const v = location.hash || '#today';
    document.querySelectorAll('nav a').forEach((a) => a.getAttribute('href') === v ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current'));
    if (S.run) { putDay(); S.run = null; hush(); } $('#gloss').hidden = true;
    if (S.ready && v === '#words') wordsView(); else if (S.ready && v === '#log') logView(); else if (S.ready && v !== '#today') { location.hash = '#today'; } else if (v === '#today') home();
  };
  addEventListener('hashchange', () => { route(); scrollTo(0, 0); });
  document.querySelectorAll('nav a').forEach((a) => a.addEventListener('click', () => { if (S.run && a.getAttribute('href') === (location.hash || '#today')) leave(); }));
  document.addEventListener('click', (e) => { if (!e.target.closest('#gloss')) $('#gloss').hidden = true; });
  document.addEventListener('visibilitychange', () => { if (document.hidden && S.run) putDay(); });

  // ---------- 설정 ----------
  for (const [k, v] of Object.entries(C.LEVELS)) $('#level').append(new Option(`${v.name} (${v.ko})`, k));
  for (const [k, v] of Object.entries(C.TOPICS)) $('#topic').append(new Option(v, k));
  const fill = () => { for (const k of ['level', 'topic', 'rate']) $('#' + k).value = String(S.set[k]); $('#stress').checked = S.set.stress; };
  $('#open-set').addEventListener('click', () => { fill(); $('#set').showModal(); });
  $('#set').addEventListener('change', () => { hush(); S.set = { ...S.set, level: $('#level').value, topic: $('#topic').value, rate: +$('#rate').value, stress: $('#stress').checked }; if (S.ready) save('settings/main', S.set); S.run ? step() : route(); });

  // ---------- 시작 ----------
  const boot = async () => {
    route();
    if (!window.claude?.use) { S.failed = '이 앱은 Claude에서 열어야 움직여요. Claude에 로그인한 뒤 앱 링크로 들어가 주세요.'; return home(); }
    const slow = setTimeout(() => { S.failed = '저장된 기록을 아직 불러오지 못했어요. 연결되면 바로 열려요.'; home(); }, 10000);
    claude.use('tts').then((t) => { tts = t; t?.onLine?.(({ id }) => say.on?.(+id)); }).catch(() => {});
    const askable = claude.use('sample').then((s) => { sample = s; if (S.ready) home(); }).catch(() => {});
    try {
      db = await claude.use('db');
      if (db) {
        const read = (q) => q.get().catch(async (e) => { if (e?.code !== 'unavailable') throw e; await new Promise((r) => setTimeout(r, 1200)); return q.get(); });
        const [set, w, d, l] = await Promise.all([read(db.doc('settings/main')), read(db.collection('words').limit(1000)), read(db.collection('days').orderBy('date', 'desc').limit(400)), read(db.collection('lessons').orderBy('date', 'desc').limit(60))]);
        if (set.exists) Object.assign(S.set, set.data());
        w.docs.forEach((x) => S.words.set(x.id, { ...x.data(), id: x.id })); d.docs.forEach((x) => S.days.set(x.id, x.data())); l.docs.forEach((x) => S.lessons.set(x.id, x.data()));
      } else noStore = false;
      await Promise.race([askable, new Promise((r) => setTimeout(r, 3000))]);
      S.ready = true; S.failed = '';
    } catch { db = null; S.failed = '저장된 기록을 불러오지 못했어요. 페이지를 새로 열어 주세요.'; }
    clearTimeout(slow); route();
  };
  boot();
}
