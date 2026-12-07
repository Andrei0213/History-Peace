/* 루블 가계부 — 스베르방크 문자를 붙여넣거나 공유하면 자동으로 일자별·항목별 정리 */
{
  const S = window.Sber;
  const KEY = 'gagyebu.tx.v1';
  const SET_KEY = 'gagyebu.settings.v1';
  const $ = (s) => document.querySelector(s);
  const $$ = (s) => Array.from(document.querySelectorAll(s));
  const CAT = Object.fromEntries(S.CATEGORIES.map((c) => [c.id, c]));
  const EXPENSE_CATS = S.CATEGORIES.filter((c) => !['income', 'salary', 'refund'].includes(c.id));
  const INCOME_CATS = S.CATEGORIES.filter((c) => ['income', 'salary', 'refund'].includes(c.id));
  const DAY = ['일', '월', '화', '수', '목', '금', '토'];

  // ---------- 저장 ----------
  const load = (k, f) => { try { return JSON.parse(localStorage.getItem(k)) ?? f; } catch { return f; } };
  let txs = load(KEY, []);
  const settings = Object.assign({ budgets: {}, learned: {}, rate: 1 }, load(SET_KEY, {}));
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify(txs)); } catch { toast('저장 공간이 부족해요. 백업 후 오래된 내역을 지워주세요.'); } };
  const saveSettings = () => { try { localStorage.setItem(SET_KEY, JSON.stringify(settings)); } catch {} };
  const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);

  // ---------- 날짜·숫자 ----------
  const pad = (n) => String(n).padStart(2, '0');
  const ymd = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const today = () => ymd(new Date());
  const parseYmd = (s) => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
  const fmtNum = (v) => new Intl.NumberFormat('ko-KR', { maximumFractionDigits: 2 }).format(v);
  const SYMBOL = { RUB: '₽', USD: '$', EUR: '€', KRW: '원', CNY: '¥' };
  const money = (v, cur = 'RUB') => cur === 'RUB' ? `${fmtNum(v)}₽` : cur === 'KRW' ? `${fmtNum(v)}원` : `${SYMBOL[cur] || cur}${fmtNum(v)}`;
  const isIn = (t) => S.isIncome(t.type);
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  // ---------- 상태 ----------
  let view = 'list';
  let month = (() => { const d = new Date(); return { y: d.getFullYear(), m: d.getMonth() }; })();
  let dayFilter = null;     // 'YYYY-MM-DD'
  let catFilter = null;     // category id
  const monthKey = (y, m) => `${y}-${pad(m + 1)}`;
  const inMonth = (t, y = month.y, m = month.m) => t.date.startsWith(monthKey(y, m));
  const sortTx = (a, b) => (b.date + (b.time || '')).localeCompare(a.date + (a.time || '')) || b.createdAt - a.createdAt;

  // 같은 문자를 두 번 넣지 않도록
  const dupKey = (t) => [t.date, t.account || '', t.time || '', t.amount, t.balance ?? ''].join('|');
  const isDup = (t) => t.source === 'sms' && txs.some((x) => x.source === 'sms' && dupKey(x) === dupKey(t));

  // ---------- 요약 ----------
  function totals(y, m) {
    let exp = 0, inc = 0, nIn = 0;
    for (const t of txs) {
      if (!inMonth(t, y, m) || t.currency !== 'RUB') continue;
      if (isIn(t)) { inc += t.amount; nIn++; } else exp += t.amount;
    }
    return { exp, inc, nIn };
  }
  function renderSummary() {
    $('#monthTitle').textContent = `${month.y}년 ${month.m + 1}월`;
    const cur = totals(month.y, month.m);
    const pm = month.m === 0 ? { y: month.y - 1, m: 11 } : { y: month.y, m: month.m - 1 };
    const prev = totals(pm.y, pm.m);
    $('#sumExpense').textContent = money(Math.round(cur.exp));
    $('#sumIncome').textContent = money(Math.round(cur.inc));
    $('#sumIncomeCount').textContent = cur.nIn ? `${cur.nIn}건` : '';
    const diffEl = $('#sumExpenseDiff');
    if (prev.exp > 0) {
      const d = cur.exp - prev.exp;
      diffEl.textContent = `지난달보다 ${d >= 0 ? '+' : '−'}${fmtNum(Math.abs(Math.round(d)))}₽`;
    } else diffEl.textContent = '';
    // 가장 최근 문자에 찍힌 잔액
    const withBal = txs.filter((t) => t.balance != null).sort(sortTx)[0];
    $('#sumBalance').textContent = withBal ? money(Math.round(withBal.balance)) : '–';
    $('#sumBalanceAt').textContent = withBal ? `${withBal.date.slice(5).replace('-', '/')} ${withBal.time || ''} 기준` : '문자를 넣으면 표시';
  }

  // ---------- 일자별 내역 ----------
  function renderList() {
    const main = $('#main');
    let list = txs.filter((t) => inMonth(t));
    if (dayFilter) list = list.filter((t) => t.date === dayFilter);
    if (catFilter) list = list.filter((t) => t.category === catFilter);
    list.sort(sortTx);
    let html = '';
    if (dayFilter || catFilter) {
      const label = [dayFilter && fmtDay(dayFilter), catFilter && CAT[catFilter].name].filter(Boolean).join(' · ');
      html += `<div class="filter-note"><span>🔎 ${esc(label)}만 보는 중</span><button id="clearFilter">전체 보기</button></div>`;
    }
    if (!list.length) {
      html += txs.length
        ? `<div class="empty"><span class="big">🗓️</span>이 기간에는 내역이 없어요.</div>`
        : `<div class="empty"><span class="big">📩</span>아래 <b>＋ 추가</b>를 눌러 스베르방크 900번 문자를 붙여넣어 보세요.<br>날짜별·항목별로 자동 정리됩니다.</div>`;
    }
    const byDay = new Map();
    for (const t of list) { if (!byDay.has(t.date)) byDay.set(t.date, []); byDay.get(t.date).push(t); }
    for (const [date, arr] of byDay) {
      const exp = arr.filter((t) => !isIn(t) && t.currency === 'RUB').reduce((s, t) => s + t.amount, 0);
      const inc = arr.filter((t) => isIn(t) && t.currency === 'RUB').reduce((s, t) => s + t.amount, 0);
      const tot = [exp ? `−${money(Math.round(exp))}` : '', inc ? `+${money(Math.round(inc))}` : ''].filter(Boolean).join('  ');
      html += `<section class="day"><div class="day-head"><span>${esc(fmtDay(date))}</span><span class="amt">${tot}</span></div><div class="day-box">`;
      for (const t of arr) html += txRow(t);
      html += `</div></section>`;
    }
    main.innerHTML = html;
    const cf = $('#clearFilter');
    if (cf) cf.onclick = () => { dayFilter = null; catFilter = null; render(); };
    $$('.tx').forEach((el) => (el.onclick = () => openEdit(el.dataset.id)));
  }
  function fmtDay(s) {
    const d = parseYmd(s);
    const diff = Math.round((parseYmd(s) - parseYmd(today())) / 86400000);
    const rel = diff === 0 ? '오늘 · ' : diff === -1 ? '어제 · ' : '';
    return `${rel}${d.getMonth() + 1}월 ${d.getDate()}일 (${DAY[d.getDay()]})`;
  }
  function txRow(t) {
    const c = CAT[t.category] || CAT.other;
    const sub = [c.name, t.time, t.account, t.memo].filter(Boolean).join(' · ');
    const sign = isIn(t) ? '+' : '−';
    return `<button class="tx" data-id="${esc(t.id)}">
      <span class="ic" aria-hidden="true">${c.icon}</span>
      <span class="info"><span class="name">${esc(t.merchant || c.name)}</span><span class="sub">${esc(sub)}</span></span>
      <span class="amt ${isIn(t) ? 'in' : ''}">${sign}${esc(money(t.amount, t.currency))}${t.balance != null ? `<small>잔액 ${esc(fmtNum(Math.round(t.balance)))}</small>` : ''}</span>
    </button>`;
  }

  // ---------- 항목별 분석 ----------
  function renderStats() {
    const main = $('#main');
    const list = txs.filter((t) => inMonth(t) && t.currency === 'RUB');
    const exp = list.filter((t) => !isIn(t));
    if (!list.length) { main.innerHTML = `<div class="empty"><span class="big">📊</span>이번 달 내역이 생기면 분석이 표시돼요.</div>`; return; }
    const total = exp.reduce((s, t) => s + t.amount, 0);

    // 일별 지출
    const days = new Date(month.y, month.m + 1, 0).getDate();
    const perDay = Array(days).fill(0);
    for (const t of exp) perDay[parseYmd(t.date).getDate() - 1] += t.amount;
    const max = Math.max(...perDay, 1);
    const todayStr = today();
    const avgBase = monthKey(month.y, month.m) === todayStr.slice(0, 7) ? new Date().getDate() : days;
    let html = `<div class="card"><h2>하루하루 쓴 돈</h2>
      <p class="cap">하루 평균 ${money(Math.round(total / Math.max(avgBase, 1)))} · 가장 많이 쓴 날 ${money(Math.round(max === 1 && !total ? 0 : max))} · 막대를 누르면 그날 내역</p>
      <div class="daily" id="daily">`;
    perDay.forEach((v, i) => {
      const ds = `${monthKey(month.y, month.m)}-${pad(i + 1)}`;
      const h = v ? Math.max(3, (v / max) * 100) : 0;
      html += `<button class="col ${v ? '' : 'zero'} ${ds > todayStr ? 'future' : ''}" data-day="${ds}" data-v="${Math.round(v)}" aria-label="${i + 1}일 ${Math.round(v)}루블"><span style="height:${h}%"></span></button>`;
    });
    html += `</div><div class="daily-axis"><span>1일</span><span>${Math.ceil(days / 2)}일</span><span>${days}일</span></div></div>`;

    // 항목별
    const byCat = {};
    for (const t of exp) byCat[t.category] = (byCat[t.category] || 0) + t.amount;
    const pm = month.m === 0 ? { y: month.y - 1, m: 11 } : { y: month.y, m: month.m - 1 };
    const prevCat = {};
    for (const t of txs) if (inMonth(t, pm.y, pm.m) && t.currency === 'RUB' && !isIn(t)) prevCat[t.category] = (prevCat[t.category] || 0) + t.amount;
    const rows = Object.entries(byCat).sort((a, b) => b[1] - a[1]);
    html += `<div class="card"><h2>어디에 썼나</h2><p class="cap">이번 달 지출 ${money(Math.round(total))} · 누르면 해당 내역</p>`;
    const top = rows[0] ? rows[0][1] : 1;
    for (const [id, v] of rows) {
      const c = CAT[id] || CAT.other;
      const pct = total ? Math.round((v / total) * 100) : 0;
      const p = prevCat[id] || 0;
      const diff = p ? `지난달 ${v >= p ? '+' : '−'}${fmtNum(Math.abs(Math.round(v - p)))}` : '';
      html += `<div class="cat-row" data-cat="${id}" role="button" tabindex="0">
        <span class="ic">${c.icon}</span><span class="nm">${esc(c.name)}<small>${pct}%</small></span>
        <span class="amt">${money(Math.round(v))}<small>${esc(diff)}</small></span>
        <span class="bar"><span style="width:${(v / top) * 100}%"></span></span></div>`;
    }
    html += `</div>`;

    // 예산
    const budgets = Object.entries(settings.budgets).filter(([, b]) => b > 0);
    if (budgets.length) {
      html += `<div class="card bud"><h2>예산</h2><p class="cap">한 달 예산 대비 사용</p>`;
      for (const [id, b] of budgets) {
        const c = CAT[id]; if (!c) continue;
        const used = byCat[id] || 0;
        const pct = Math.round((used / b) * 100);
        const cls = pct >= 100 ? 'over' : pct >= 80 ? 'warn' : '';
        const state = pct >= 100 ? '⛔ 초과' : pct >= 80 ? '⚠️ 주의' : `남은 돈 ${money(Math.round(b - used))}`;
        html += `<div class="cat-row" data-cat="${id}">
          <span class="ic">${c.icon}</span><span class="nm">${esc(c.name)}<small>${pct}%</small></span>
          <span class="amt">${money(Math.round(used))} / ${money(b)}<small class="state ${cls}">${state}</small></span>
          <span class="bar"><span class="${cls}" style="width:${Math.min(pct, 100)}%"></span></span></div>`;
      }
      html += `</div>`;
    } else {
      html += `<p class="hint" style="margin:12px 4px">⚙️ 설정에서 항목별 한 달 예산을 정하면 여기에 진행률이 나와요.</p>`;
    }

    // 수입
    const inc = list.filter(isIn).sort(sortTx);
    if (inc.length) {
      html += `<div class="card"><h2>들어온 돈</h2><p class="cap">${inc.length}건 · ${money(Math.round(inc.reduce((s, t) => s + t.amount, 0)))}</p><div class="day-box">${inc.map(txRow).join('')}</div></div>`;
    }
    main.innerHTML = html;

    // 일별 막대: 누르기/올리기 → 금액 표시, 두 번째 누르면 그날 내역
    const daily = $('#daily');
    let tip = null;
    const showTip = (col) => {
      if (!tip) { tip = document.createElement('div'); tip.className = 'tip'; daily.appendChild(tip); }
      const d = parseYmd(col.dataset.day);
      tip.textContent = `${d.getMonth() + 1}/${d.getDate()} ${money(+col.dataset.v)}`;
      const r = col.getBoundingClientRect(), pr = daily.getBoundingClientRect();
      const x = Math.min(Math.max(r.left - pr.left + r.width / 2, 40), pr.width - 40);
      tip.style.left = x + 'px';
    };
    $$('.daily .col').forEach((col) => {
      col.onmouseenter = () => showTip(col);
      col.onclick = () => {
        if (col.classList.contains('sel')) { dayFilter = col.dataset.day; catFilter = null; setView('list'); return; }
        $$('.daily .col.sel').forEach((x) => x.classList.remove('sel'));
        col.classList.add('sel'); showTip(col);
      };
    });
    daily.onmouseleave = () => { if (tip && !$('.daily .col.sel')) { tip.remove(); tip = null; } };
    $$('.cat-row[data-cat]').forEach((r) => (r.onclick = () => { catFilter = r.dataset.cat; dayFilter = null; setView('list'); }));
  }

  function render() { renderSummary(); view === 'list' ? renderList() : renderStats(); }
  function setView(v) { view = v; $$('.tab').forEach((t) => t.classList.toggle('active', t.dataset.view === v)); render(); window.scrollTo(0, 0); }

  // ---------- 추가 ----------
  let addMode = 'sms';
  let manualKind = 'expense';
  let pendingParsed = [];

  function catOptions(sel, cats, value) {
    sel.innerHTML = cats.map((c) => `<option value="${c.id}">${c.icon} ${esc(c.name)}</option>`).join('');
    sel.value = value;
  }

  function openAdd(prefill) {
    $('#smsDate').value = today();
    $('#mDate').value = today();
    $('#mTime').value = '';
    $('#mAmount').value = ''; $('#mMerchant').value = '';
    setManualKind('expense');
    $('#smsText').value = prefill || '';
    setAddMode('sms');
    updateSmsPreview();
    $('#addDialog').showModal();
  }
  function setAddMode(m) {
    addMode = m;
    $$('#addDialog .seg:not(.small) .seg-btn').forEach((b) => b.classList.toggle('active', b.dataset.mode === m));
    $('#smsPane').hidden = m !== 'sms';
    $('#manualPane').hidden = m !== 'manual';
    updateSaveState();
  }
  function setManualKind(k) {
    manualKind = k;
    $$('#manualPane .seg-btn').forEach((b) => b.classList.toggle('active', b.dataset.kind === k));
    catOptions($('#mCategory'), k === 'income' ? INCOME_CATS : EXPENSE_CATS, k === 'income' ? 'income' : 'other');
  }
  function updateSaveState() {
    $('#addSave').disabled = addMode === 'sms'
      ? !pendingParsed.some((p) => !p.dup)
      : !(parseFloat($('#mAmount').value) > 0);
  }

  function updateSmsPreview() {
    const text = $('#smsText').value;
    const box = $('#smsPreview');
    pendingParsed = [];
    if (!text.trim()) { box.innerHTML = ''; updateSaveState(); return; }
    const { ok, failed } = S.parseMany(text);
    const date = $('#smsDate').value || today();
    pendingParsed = ok.map((r) => {
      const t = toTx(r, date);
      return { tx: t, dup: isDup(t) };
    });
    let html = '';
    if (pendingParsed.length) html += `<p class="hint">${pendingParsed.length}건을 찾았어요. 항목이 틀리면 바로 고르세요.</p>`;
    pendingParsed.forEach((p, i) => {
      const t = p.tx;
      html += `<div class="prev-item ${p.dup ? 'dup' : ''}">
        <span><b>${esc(t.merchant || CAT[t.category].name)}</b><br><span class="sub">${esc([t.time, t.account, p.dup ? '이미 저장된 문자' : ''].filter(Boolean).join(' · '))}</span></span>
        <span class="amt ${isIn(t) ? 'in' : ''}">${isIn(t) ? '+' : '−'}${esc(money(t.amount, t.currency))}</span>
        ${p.dup ? '' : `<select data-i="${i}">${(isIn(t) ? INCOME_CATS : EXPENSE_CATS).map((c) => `<option value="${c.id}" ${c.id === t.category ? 'selected' : ''}>${c.icon} ${esc(c.name)}</option>`).join('')}</select>`}
      </div>`;
    });
    for (const f of failed) html += `<p class="prev-fail">⚠️ 읽지 못함 (${esc(f.reason)}): ${esc(f.raw.slice(0, 80))}</p>`;
    box.innerHTML = html;
    box.querySelectorAll('select').forEach((s) => (s.onchange = () => { pendingParsed[+s.dataset.i].tx.category = s.value; pendingParsed[+s.dataset.i].changed = true; }));
    updateSaveState();
  }

  function toTx(r, date) {
    let d = date;
    if (r.date) {
      const y = r.date.y || parseYmd(date).getFullYear();
      d = `${y}-${pad(r.date.m)}-${pad(r.date.d)}`;
    }
    return {
      id: uid(), date: d, time: r.time, amount: r.amount, currency: r.currency, type: r.type,
      category: S.guessCategory(r.merchant, r.type, settings.learned),
      merchant: r.merchant, account: r.account, balance: r.balance, memo: '', raw: r.raw,
      source: 'sms', createdAt: Date.now(),
    };
  }

  function saveAdd() {
    if (addMode === 'sms') {
      const fresh = pendingParsed.filter((p) => !p.dup);
      for (const p of fresh) {
        if (p.changed && p.tx.merchant) settings.learned[S.merchantKey(p.tx.merchant)] = p.tx.category;
        txs.push(p.tx);
      }
      saveSettings(); save();
      toast(`${fresh.length}건 저장했어요.`);
      jumpTo(fresh[0] && fresh[0].tx.date);
    } else {
      const amount = parseFloat($('#mAmount').value);
      if (!(amount > 0)) return;
      const t = {
        id: uid(), date: $('#mDate').value || today(), time: $('#mTime').value || null,
        amount, currency: 'RUB', type: manualKind === 'income' ? ($('#mCategory').value) : 'expense',
        category: $('#mCategory').value, merchant: $('#mMerchant').value.trim() || null,
        account: '현금/직접', balance: null, memo: '', raw: '', source: 'manual', createdAt: Date.now(),
      };
      if (t.type === 'expense' && ['transfer_out', 'cash'].includes(t.category)) t.type = t.category;
      txs.push(t); save();
      toast('저장했어요.');
      jumpTo(t.date);
    }
    $('#addDialog').close();
  }
  function jumpTo(date) {
    if (date) { const d = parseYmd(date); month = { y: d.getFullYear(), m: d.getMonth() }; }
    dayFilter = null; catFilter = null; setView('list');
  }

  // 직접 입력: 내용으로 항목 추측 (한국어)
  const KO_RULES = [
    ['dining', ['점심', '저녁', '아침', '식당', '커피', '카페', '밥', '외식', '배달', '치킨', '피자', '술']],
    ['grocery', ['마트', '장보기', '시장', '과일', '야채', '고기', '식료품', '빵']],
    ['transport', ['택시', '버스', '지하철', '기차', '주유', '기름', '주차', '비행기']],
    ['health', ['약', '병원', '치과', '약국', '진료']],
    ['telecom', ['통신', '핸드폰', '휴대폰', '인터넷', '구독']],
    ['housing', ['월세', '관리비', '전기', '가스', '수도', '집세']],
    ['shopping', ['옷', '신발', '쇼핑', '생활용품', '선물']],
    ['leisure', ['영화', '공연', '여행', '운동', '헬스', '책']],
  ];
  function guessKo(text) {
    for (const [cat, words] of KO_RULES) if (words.some((w) => text.includes(w))) return cat;
    return S.guessCategory(text, 'expense', settings.learned);
  }
  $('#mMerchant').addEventListener('input', () => {
    if (manualKind === 'expense') $('#mCategory').value = guessKo($('#mMerchant').value);
  });

  // 🎤 "점심 350루블" → 금액 350, 내용 "점심"
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  $('#mMic').onclick = () => {
    if (!SR) { toast('이 브라우저는 음성 입력을 지원하지 않아요. 키보드의 🎤를 써보세요.'); return; }
    const rec = new SR();
    rec.lang = 'ko-KR'; rec.interimResults = false;
    rec.onstart = () => $('#mMic').classList.add('listening');
    rec.onend = () => $('#mMic').classList.remove('listening');
    rec.onerror = (e) => { if (e.error === 'not-allowed') toast('마이크 권한을 허용해주세요.'); };
    rec.onresult = (e) => {
      const said = e.results[0][0].transcript;
      const m = said.replace(/,/g, '').match(/(\d+(?:[.,]\d+)?)\s*(루블|원|₽)?/);
      if (m) $('#mAmount').value = m[1].replace(',', '.');
      if (/수입|받았|월급|급여/.test(said)) setManualKind('income');
      const memo = said.replace(m ? m[0] : '', '').replace(/(썼어|썼음|사용|지출|수입|받았어)/g, '').trim();
      $('#mMerchant').value = memo;
      if (manualKind === 'expense') $('#mCategory').value = guessKo(memo);
      updateSaveState();
    };
    rec.start();
  };

  // ---------- 편집 ----------
  let editing = null;
  function openEdit(id) {
    const t = txs.find((x) => x.id === id);
    if (!t) return;
    editing = t;
    $('#editRaw').textContent = t.raw || '';
    $('#eAmount').value = t.amount;
    $('#eType').value = t.type;
    $('#eMerchant').value = t.merchant || '';
    $('#eMemo').value = t.memo || '';
    $('#eDate').value = t.date;
    $('#eTime').value = t.time || '';
    fillEditCats(t.category);
    $('#eLearn').checked = !!t.merchant;
    $('#eLearn').parentElement.hidden = !t.merchant;
    $('#eLearnText').textContent = t.merchant ? `"${t.merchant}"은(는) 앞으로도 이 항목으로 분류 (기존 내역 포함)` : '';
    $('#editDialog').showModal();
  }
  function fillEditCats(value) {
    const income = S.isIncome($('#eType').value);
    catOptions($('#eCategory'), income ? INCOME_CATS : EXPENSE_CATS, value);
    if (!$('#eCategory').value) $('#eCategory').value = income ? $('#eType').value : 'other';
  }
  $('#eType').onchange = () => {
    const ty = $('#eType').value;
    fillEditCats(['income', 'salary', 'refund', 'transfer_out', 'cash'].includes(ty) ? ty : 'other');
  };
  $('#eSave').onclick = () => {
    const t = editing; if (!t) return;
    const prevMerchant = t.merchant;
    t.amount = parseFloat($('#eAmount').value) || t.amount;
    t.type = $('#eType').value;
    t.category = $('#eCategory').value;
    t.merchant = $('#eMerchant').value.trim() || null;
    t.memo = $('#eMemo').value.trim();
    t.date = $('#eDate').value || t.date;
    t.time = $('#eTime').value || null;
    if ($('#eLearn').checked && (t.merchant || prevMerchant) && !S.isIncome(t.type)) {
      const key = S.merchantKey(t.merchant || prevMerchant);
      settings.learned[key] = t.category; saveSettings();
      let n = 0;
      for (const x of txs) if (x !== t && !S.isIncome(x.type) && S.merchantKey(x.merchant) === key && x.category !== t.category) { x.category = t.category; n++; }
      if (n) toast(`같은 가게 ${n}건도 함께 바꿨어요.`);
    }
    save(); $('#editDialog').close(); render();
  };
  $('#eCancel').onclick = () => $('#editDialog').close();
  $('#eDelete').onclick = () => {
    const t = editing; if (!t) return;
    const idx = txs.indexOf(t);
    txs.splice(idx, 1); save(); $('#editDialog').close(); render();
    toast('삭제했어요 · 누르면 되돌리기', () => { txs.splice(idx, 0, t); save(); render(); });
  };

  // ---------- 설정 ----------
  function openSettings() {
    $('#budgetList').innerHTML = EXPENSE_CATS.map((c) =>
      `<span>${c.icon} ${esc(c.name)}</span><input type="number" inputmode="numeric" min="0" step="100" data-cat="${c.id}" value="${settings.budgets[c.id] || ''}" placeholder="없음">`).join('');
    $$('#budgetList input').forEach((inp) => (inp.onchange = () => {
      const v = parseFloat(inp.value);
      if (v > 0) settings.budgets[inp.dataset.cat] = v; else delete settings.budgets[inp.dataset.cat];
      saveSettings(); render();
    }));
    $('#settingsDialog').showModal();
  }
  $('#settingsClose').onclick = () => $('#settingsDialog').close();
  function download(name, text, type) {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([text], { type }));
    a.download = name; a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }
  $('#csvBtn').onclick = () => {
    const head = ['날짜', '시간', '구분', '항목', '내용/가게', '금액', '통화', '잔액', '계좌/카드', '메모', '원문'];
    const rows = [...txs].sort(sortTx).reverse().map((t) => [t.date, t.time || '', isIn(t) ? '수입' : '지출', (CAT[t.category] || CAT.other).name,
      t.merchant || '', (isIn(t) ? '' : '-') + t.amount, t.currency, t.balance ?? '', t.account || '', t.memo || '', t.raw || '']);
    const csv = [head, ...rows].map((r) => r.map((v) => `"${String(v).replace(/"/g, '""')}"`).join(',')).join('\r\n');
    download(`가계부-${today()}.csv`, '﻿' + csv, 'text/csv;charset=utf-8');
  };
  $('#backupBtn').onclick = () => download(`가계부-백업-${today()}.json`, JSON.stringify({ app: 'gagyebu', version: 1, txs, settings }, null, 1), 'application/json');
  $('#restoreBtn').onclick = () => $('#restoreFile').click();
  $('#restoreFile').onchange = async (e) => {
    const f = e.target.files[0]; if (!f) return;
    try {
      const data = JSON.parse(await f.text());
      if (!Array.isArray(data.txs)) throw new Error();
      const ids = new Set(txs.map((t) => t.id));
      const add = data.txs.filter((t) => t && t.id && !ids.has(t.id) && t.date && t.amount > 0);
      txs.push(...add);
      if (data.settings) {
        Object.assign(settings.learned, data.settings.learned || {});
        Object.assign(settings.budgets, data.settings.budgets || {});
      }
      save(); saveSettings(); render();
      toast(`${add.length}건을 불러왔어요.`);
    } catch { toast('백업 파일을 읽을 수 없어요.'); }
    e.target.value = '';
  };
  $('#resetBtn').onclick = () => {
    const btn = $('#resetBtn');
    if (btn.dataset.confirm !== '1') { btn.dataset.confirm = '1'; btn.textContent = '정말 지울까요? 한 번 더 누르기'; setTimeout(() => { btn.dataset.confirm = ''; btn.textContent = '전체 삭제'; }, 4000); return; }
    txs = []; save(); btn.dataset.confirm = ''; btn.textContent = '전체 삭제';
    $('#settingsDialog').close(); render(); toast('모든 내역을 지웠어요.');
  };

  // ---------- 읽어주기 ----------
  function speakSummary() {
    const synth = window.speechSynthesis;
    if (!synth) { toast('이 브라우저는 읽어주기를 지원하지 않아요.'); return; }
    if (synth.speaking) { synth.cancel(); return; }
    const t = totals(month.y, month.m);
    const exp = txs.filter((x) => inMonth(x) && !isIn(x) && x.currency === 'RUB');
    const byCat = {};
    for (const x of exp) byCat[x.category] = (byCat[x.category] || 0) + x.amount;
    const top = Object.entries(byCat).sort((a, b) => b[1] - a[1]).slice(0, 3);
    const r = (v) => `${fmtNum(Math.round(v))}루블`;
    const lines = [`${month.m + 1}월 가계부입니다. 지출은 ${r(t.exp)}, 수입은 ${r(t.inc)}입니다.`];
    if (top.length) lines.push('많이 쓴 항목은 ' + top.map(([id, v]) => `${CAT[id].name} ${r(v)}`).join(', ') + '입니다.');
    for (const [id, b] of Object.entries(settings.budgets)) {
      const used = byCat[id] || 0;
      if (b > 0 && used / b >= 0.8) lines.push(`${CAT[id].name} 예산을 ${Math.round((used / b) * 100)}퍼센트 썼어요.`);
    }
    const todaySpend = exp.filter((x) => x.date === today()).reduce((s, x) => s + x.amount, 0);
    if (monthKey(month.y, month.m) === today().slice(0, 7)) lines.push(`오늘은 ${r(todaySpend)} 썼어요.`);
    const voices = synth.getVoices().filter((v) => v.lang && v.lang.startsWith('ko'));
    for (const line of lines) {
      const u = new SpeechSynthesisUtterance(line);
      u.lang = 'ko-KR'; u.rate = settings.rate;
      if (voices[0]) u.voice = voices[0];
      synth.speak(u);
    }
  }

  // ---------- 토스트 ----------
  let toastTimer;
  function toast(msg, onClick) {
    const el = $('#toast');
    el.textContent = msg; el.hidden = false;
    el.onclick = onClick ? () => { onClick(); el.hidden = true; } : null;
    el.style.cursor = onClick ? 'pointer' : 'default';
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => (el.hidden = true), onClick ? 5000 : 2500);
  }

  // ---------- 이벤트 ----------
  $$('.tab').forEach((t) => (t.onclick = () => { dayFilter = null; catFilter = null; setView(t.dataset.view); }));
  $('#prevMonth').onclick = () => { month = month.m === 0 ? { y: month.y - 1, m: 11 } : { y: month.y, m: month.m - 1 }; dayFilter = null; render(); };
  $('#nextMonth').onclick = () => { month = month.m === 11 ? { y: month.y + 1, m: 0 } : { y: month.y, m: month.m + 1 }; dayFilter = null; render(); };
  $('#addBtn').onclick = () => openAdd();
  $$('#addDialog .seg:not(.small) .seg-btn').forEach((b) => (b.onclick = () => setAddMode(b.dataset.mode)));
  $$('#manualPane .seg-btn').forEach((b) => (b.onclick = () => setManualKind(b.dataset.kind)));
  $('#smsText').addEventListener('input', updateSmsPreview);
  $('#smsDate').addEventListener('change', updateSmsPreview);
  $('#mAmount').addEventListener('input', updateSaveState);
  $('#manualPane').onsubmit = (e) => { e.preventDefault(); saveAdd(); };
  $('#addSave').onclick = saveAdd;
  $('#addCancel').onclick = () => $('#addDialog').close();
  $('#pasteBtn').onclick = async () => {
    try {
      const t = await navigator.clipboard.readText();
      if (!t) { toast('복사된 내용이 없어요.'); return; }
      $('#smsText').value = ($('#smsText').value ? $('#smsText').value + '\n' : '') + t;
      updateSmsPreview();
    } catch { toast('붙여넣기 권한이 없어요. 입력칸을 길게 눌러 붙여넣어 주세요.'); $('#smsText').focus(); }
  };
  $('#settingsBtn').onclick = openSettings;
  $('#speakBtn').onclick = speakSummary;

  // 문자 앱에서 "공유" → 이 앱을 고르면 바로 붙여넣기 화면이 열림 (홈 화면에 설치한 경우)
  const params = new URLSearchParams(location.search);
  const shared = [params.get('text'), params.get('title')].filter(Boolean).join('\n');
  render();
  if (shared) { history.replaceState(null, '', location.pathname); openAdd(shared); }
  else if (params.get('action') === 'add') openAdd();

  if ('serviceWorker' in navigator && location.protocol !== 'file:') navigator.serviceWorker.register('sw.js').catch(() => {});
}
