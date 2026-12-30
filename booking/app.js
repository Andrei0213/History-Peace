/* 호텔 예약 장부 — 의뢰 → 신청서 → 청구서 → 지불 지시 → 지불 증빙 → 월 커미션 검증
 * 데이터는 이 브라우저(localStorage)에만 저장됩니다. 서버로 보내지 않습니다.
 */
{
  const B = window.Booking;
  const K = window.Krw;
  const KEY = 'booking.items.v1';
  const SETTLE_KEY = 'booking.settle.v1';
  const SET_KEY = 'booking.settings.v1';
  const $ = (s) => document.querySelector(s);
  const $$ = (s) => Array.from(document.querySelectorAll(s));
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  // 외부 라이브러리 (필요할 때만 불러옴)
  const PDFJS = { src: 'https://cdn.jsdelivr.net/npm/pdfjs-dist@3.11.174/build/pdf.min.js', integrity: 'sha384-/1qUCSGwTur9vjf/z9lmu/eCUYbpOTgSjmpbMQZ1/CtX2v/WcAIKqRv+U1DUCG6e', worker: 'https://cdn.jsdelivr.net/npm/pdfjs-dist@3.11.174/build/pdf.worker.min.js' };
  const SHEETJS = { src: 'https://cdn.sheetjs.com/xlsx-0.20.3/package/dist/xlsx.full.min.js' };

  // ---------- 저장 ----------
  const load = (k, f) => { try { return JSON.parse(localStorage.getItem(k)) ?? f; } catch { return f; } };
  let items = load(KEY, []);
  let settle = load(SETTLE_KEY, {});
  let clients = load('booking.clients.v1', []);
  let kinvs = load('booking.krw.v1', []);
  const settings = Object.assign({
    hotelName: '', hotelContact: '', hotelEmail: '', accountantName: '', accountantEmail: '', signature: '',
    rate: 20, breakfast: 900, lunch: 1050, dinner: 1050, accounts: [],
    tariff: JSON.parse(JSON.stringify({ long: B.DEFAULT_TARIFF.long, mid: B.DEFAULT_TARIFF.mid, std: B.DEFAULT_TARIFF.std })),
    supName: '', supBizNo: '', supCeo: '', supEmail: '', supAddress: '', supPhone: '', supBank: '', supAccount: '', supHolder: '', senderName: '',
  }, load(SET_KEY, {}));
  const saveItems = () => { try { localStorage.setItem(KEY, JSON.stringify(items)); } catch { toast('저장 공간이 부족해요. 백업 후 정리해 주세요.'); } };
  const saveSettle = () => { try { localStorage.setItem(SETTLE_KEY, JSON.stringify(settle)); } catch { toast('저장 공간이 부족해요.'); } };
  const saveSettings = () => { try { localStorage.setItem(SET_KEY, JSON.stringify(settings)); } catch {} };
  const saveClients = () => { try { localStorage.setItem('booking.clients.v1', JSON.stringify(clients)); } catch { toast('저장 공간이 부족해요.'); } };
  const saveKinvs = () => { try { localStorage.setItem('booking.krw.v1', JSON.stringify(kinvs)); } catch { toast('저장 공간이 부족해요.'); } };
  const clientOf = (id) => clients.find((c) => c.id === id);
  const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  const rate = () => (Number(settings.rate) || 20) / 100;
  // 요금표 + 식사 단가 (설정값)
  const tariff = () => ({ ...settings.tariff, meals: { b: Number(settings.breakfast) || 0, l: Number(settings.lunch) || 0, d: Number(settings.dinner) || 0 } });

  // ---------- 날짜·숫자 ----------
  const pad = (n) => String(n).padStart(2, '0');
  const ymd = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const today = () => ymd(new Date());
  const rub = (v) => `${new Intl.NumberFormat('ko-KR', { maximumFractionDigits: 2 }).format(Number(v) || 0)}₽`;
  const md = (s) => (s ? `${Number(s.slice(5, 7))}/${Number(s.slice(8, 10))}` : '');
  const monthLabel = (m) => `${m.slice(0, 4)}년 ${Number(m.slice(5))}월`;
  const shiftMonth = (m, n) => { const d = new Date(Number(m.slice(0, 4)), Number(m.slice(5)) - 1 + n, 1); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}`; };

  // ---------- 상태 ----------
  let view = 'bookings';
  let settleMonth = shiftMonth(today().slice(0, 7), -1); // 보통 지난달 보고서를 이번 달 초에 받음
  let showDone = false;
  const selected = new Set(); // 지불 지시 한 번에 묶을 예약

  // ---------- 공통 ----------
  let toastTimer;
  function toast(msg) {
    const t = $('#toast'); t.textContent = msg; t.hidden = false;
    clearTimeout(toastTimer); toastTimer = setTimeout(() => { t.hidden = true; }, 3200);
  }
  function loadScript({ src, integrity }) {
    return new Promise((ok, fail) => {
      if (document.querySelector(`script[src="${src}"]`)) return ok();
      const s = document.createElement('script');
      s.src = src; s.async = true;
      if (integrity) { s.integrity = integrity; s.crossOrigin = 'anonymous'; }
      s.onload = ok; s.onerror = () => fail(new Error('라이브러리를 불러오지 못했어요. 인터넷 연결을 확인하세요.'));
      document.head.appendChild(s);
    });
  }
  const alertsHtml = (list) => (list.length ? `<div class="alerts">${list.map((a) => `<div class="alert ${a.level}">${esc(a.msg)}</div>`).join('')}</div>` : '');

  // ---------- 예약 목록 ----------
  const STAGE = Object.fromEntries(B.STAGES.map((s) => [s.id, s]));
  const ORDER = ['new', 'invoiced', 'requested', 'awaiting_proof', 'paid', 'cancelled'];
  const WAIT_WARN = { requested: 2, awaiting_proof: 3 };

  function renderBookings() {
    const main = $('#main');
    if (!items.length) {
      main.innerHTML = `<div class="empty"><span class="big">🏨</span>아직 예약이 없어요.<br>고객 의뢰가 오면 <b>＋ 새 예약</b>을 눌러 적어두세요.</div>`;
      return;
    }
    const groups = {};
    for (const b of items) (groups[B.stageOf(b)] ||= []).push(b);
    let html = '';
    for (const st of ORDER) {
      const list = (groups[st] || []).sort((a, b) => (a.checkIn || '').localeCompare(b.checkIn || ''));
      if (!list.length) continue;
      if ((st === 'paid' || st === 'cancelled') && !showDone) continue;
      const shown = st === 'paid' ? list.slice(-30).reverse() : list;
      const bulk = st === 'invoiced' && list.length > 1
        ? `<button class="bulk" data-act="payBulk">선택한 ${selected.size || ''}건 한 메일로 지시</button>` : '';
      html += `<section class="group"><div class="group-head"><span>${esc(STAGE[st].label)} · ${list.length}건</span>${bulk}</div>`;
      html += shown.map(cardHtml).join('') + '</section>';
    }
    const doneCount = (groups.paid || []).length + (groups.cancelled || []).length;
    if (doneCount) html += `<button class="more-link" data-act="toggleDone">${showDone ? '완료된 예약 숨기기' : `완료·취소된 예약 ${doneCount}건 보기`}</button>`;
    if (!html) html = `<div class="empty"><span class="big">✅</span>진행 중인 예약이 없어요.</div>`;
    main.innerHTML = html;
  }

  function cardHtml(b) {
    const st = B.stageOf(b);
    const wait = B.waitingDays(b, today());
    const late = WAIT_WARN[st] && wait >= WAIT_WARN[st];
    const badgeCls = st === 'paid' ? 'done' : st === 'cancelled' ? '' : late ? 'err' : (st === 'requested' || st === 'awaiting_proof') ? 'wait' : '';
    const stLabel = st === 'invoiced' && B.isCash(b) ? '현금 지불 필요' : STAGE[st].label;
    const badge = `${stLabel}${wait && (st === 'requested' || st === 'awaiting_proof') ? ` · ${wait}일째` : ''}`;
    const n = B.nights(b);
    const meta = [
      `<span>📅 <b>${md(b.checkIn)} → ${md(b.checkOut)}</b> (${n}박)</span>`,
      b.company ? `<span>👷 <b>${esc(b.company)}</b></span>` : '',
      b.roomType || b.roomRate ? `<span>${b.roomType && B.ROOM_TYPES[b.roomType] ? esc(B.ROOM_TYPES[b.roomType].label) + ' · ' : ''}객실 <b>${rub(b.roomRate || 0)}</b>${b.breakfast ? ` + ${B.mealsOf(b).length ? B.mealsOf(b).map((k) => B.MEALS[k].label).join('·') : '식사'} ${rub(b.breakfast)}` : ''}</span>` : '',
      b.payIn || b.payOut ? `<span>${b.payIn ? `고객 ${esc(B.PAY_IN[b.payIn] || '')}` : ''}${b.payIn && b.payOut ? ' → ' : ''}${b.payOut ? `<span class="tag ${B.isCash(b) ? 'cash' : ''}">호텔 ${esc(B.PAY_OUT[b.payOut] || '')}</span>` : ''}</span>` : '',
      b.bookingNo ? `<span>예약 № <b>${esc(b.bookingNo)}</b></span>` : '',
      b.invoiceTotal ? `<span>청구 <b>${rub(b.invoiceTotal)}</b></span>` : '',
      b.paidAt ? `<span>지불 ${md(b.paidAt)}${b.payDoc ? ` · ПП ${esc(b.payDoc)}` : ''}</span>` : '',
      b.roomRate && !b.cancelled ? `<span>커미션 ${rub(B.commissionOf(b, rate()))} (${Number(b.checkOut.slice(5, 7))}월 정산)</span>` : '',
      b.clientId ? `<span>🏢 <b>${esc((clientOf(b.clientId) || {}).name || '?')}</b>${b.saleRate ? ` · 판매 ${rub(b.saleRate)}×${b.persons || 1}인` : ''}</span>` : '',
      (() => { const p = K.bookingProfit(b, B, rate()); return p && !b.cancelled ? `<span>이익 <b>${rub(Math.round(p.profit))}</b></span>` : ''; })(),
      (() => { const inv = b.krwInvoiceId && kinvs.find((i) => i.id === b.krwInvoiceId); return inv ? `<span>원화 청구 <b>${esc(inv.no)}</b> · ${esc(K.STATUS[K.statusOf(inv, today())])}</span>` : ''; })(),
    ].filter(Boolean).join('');
    const acts = {
      new: `<button class="go" data-act="request" data-id="${b.id}">📨 호텔에 신청서 메일</button>`,
      requested: `<button class="go" data-act="invoice" data-id="${b.id}">🧾 청구서 넣기</button>${B.isCash(b) ? `<button data-act="paid" data-id="${b.id}">💵 현금 지불 기록</button>` : ''}<button data-act="request" data-id="${b.id}">신청서 다시 보기</button>`,
      invoiced: B.isCash(b)
        ? `<button class="go" data-act="paid" data-id="${b.id}">💵 현금 지불 기록</button>`
        : `<button class="go" data-act="pay" data-id="${b.id}">💸 부갈테르에게 지불 지시</button><label><input type="checkbox" data-act="select" data-id="${b.id}" ${selected.has(b.id) ? 'checked' : ''}> 묶기</label>`,
      awaiting_proof: `<button class="go" data-act="paid" data-id="${b.id}">✅ 지불 완료 기록</button><button data-act="pay" data-id="${b.id}">지시 메일 다시 보기</button>`,
    }[st] || '';
    const checks = st === 'cancelled' ? [] : B.checkBooking(b, settings.accounts, tariff());
    if (late) checks.unshift({ level: 'warn', msg: st === 'requested' ? `청구서가 ${wait}일째 오지 않았어요. 호텔에 확인해 보세요.` : `지불 증빙이 ${wait}일째 오지 않았어요. 부갈테르에게 확인해 보세요.` });
    return `<article class="bk">
      <div class="bk-top"><div class="who">${esc(b.guest || '(이름 없음)')}${b.memo ? `<small>${esc(b.memo)}</small>` : ''}</div><span class="badge ${badgeCls}">${esc(badge)}</span></div>
      <div class="bk-meta">${meta}</div>
      ${alertsHtml(checks)}
      <div class="bk-act">${acts}<span class="spacer"></span><button data-act="edit" data-id="${b.id}">수정</button></div>
    </article>`;
  }

  // ---------- 예약 입력 ----------
  let editing = null;
  const F = { guest: '#bGuest', checkIn: '#bIn', checkOut: '#bOut', roomRate: '#bRate', breakfast: '#bBreakfast', bookingNo: '#bNo', invoiceNo: '#bInvNo',
    invoiceTotal: '#bInvTotal', invoiceAt: '#bInvAt', invoiceAccount: '#bAcc', requestedAt: '#bReqAt', payRequestedAt: '#bPayReqAt', paidAt: '#bPaidAt', payDoc: '#bPayDoc', memo: '#bMemo' };
  F.saleRate = '#bSale'; F.persons = '#bPersons';
  F.company = '#bCompany'; F.roomType = '#bType'; F.payIn = '#bPayIn'; F.payOut = '#bPayOut';
  const MEAL_BOX = { b: '#bMealB', l: '#bMealL', d: '#bMealD' };
  const NUMS = ['roomRate', 'breakfast', 'invoiceTotal', 'saleRate', 'persons'];
  function fillClientSelect(sel, value, emptyLabel = '— 없음 —') {
    $(sel).innerHTML = `<option value="">${emptyLabel}</option>` + clients.map((c) => `<option value="${c.id}" ${c.id === value ? 'selected' : ''}>${esc(c.name)} (${esc(c.code)})</option>`).join('');
  }

  function openBooking(b) {
    editing = b ? b.id : null;
    const d = b || { roomType: 'ADL', persons: 1, meals: { b: true }, payIn: '', payOut: 'corporate' };
    $('#bTitle').textContent = b ? '예약 수정' : '새 예약';
    for (const [k, sel] of Object.entries(F)) $(sel).value = d[k] ?? '';
    $('#bType').value = d.roomType || '';          // 예전 예약: 직접 입력
    $('#bPayOut').value = d.payOut || 'corporate';
    for (const [k, sel] of Object.entries(MEAL_BOX)) $(sel).checked = !!(d.meals && d.meals[k]);
    $('#companyList').innerHTML = [...new Set(items.map((x) => x.company).filter(Boolean))].sort().map((c) => `<option value="${esc(c)}">`).join('');
    fillClientSelect('#bClient', d.clientId || '');
    if (!b) { $('#bPersons').value = 1; applyTariff(); }
    $('#bCancelled').checked = !!d.cancelled;
    $('#bDelete').hidden = !b;
    $('#bMore').open = !!b && B.stageOf(b) !== 'new';
    updateCalc();
    $('#bookingDialog').showModal();
  }
  function formBooking() {
    const o = {};
    for (const [k, sel] of Object.entries(F)) {
      const v = $(sel).value.trim();
      o[k] = NUMS.includes(k) ? (v === '' ? '' : Number(v)) : v;
    }
    o.guest = o.guest.toUpperCase();
    o.bookingNo = B.normNo(o.bookingNo);
    o.cancelled = $('#bCancelled').checked;
    o.clientId = $('#bClient').value;
    o.meals = Object.fromEntries(Object.entries(MEAL_BOX).filter(([, sel]) => $(sel).checked).map(([k]) => [k, true]));
    o.company = o.company.replace(/\s+/g, ' ');
    return o;
  }
  // 요금표 적용: 객실 종류·박수로 객실료, 인원·식사로 1박 식사 합계
  function applyTariff({ rate: doRate = true, meals: doMeals = true } = {}) {
    const o = formBooking();
    const t = tariff();
    if (doRate && o.roomType) {
      const r = B.rateFor(o.roomType, B.nights(o), t);
      if (B.nights(o) > 0 && r.rate) $('#bRate').value = r.rate;
    }
    if (doMeals && (o.roomType || B.mealsOf(o).length)) $('#bBreakfast').value = B.mealsPerNight(o, t) || '';
    updateCalc();
  }
  function tariffHint(o) {
    if (!o.roomType) return '요금표를 쓰지 않고 객실료를 직접 적는 예약이에요.';
    const n = B.nights(o);
    if (!n) return '체크인·체크아웃을 넣으면 요금표 금액이 채워져요.';
    const r = B.rateFor(o.roomType, n, tariff());
    const m = B.mealsOf(o);
    const t = tariff();
    const mealTxt = m.length ? ` · 식사 ${m.map((k) => `${B.MEALS[k].label} ${rub(t.meals[k])}`).join(' + ')} × ${o.persons || 1}명` : ' · 식사 없음';
    if (!r.rate) return `⚠️ ${r.label}: ${B.ROOM_TYPES[o.roomType].label} 정상요금이 설정에 없어요. 객실료를 직접 적거나 ⚙️ 설정의 요금표에 넣어주세요.${mealTxt}`;
    return `요금표 ${r.label} · ${B.ROOM_TYPES[o.roomType].label} ${rub(r.rate)}${mealTxt}`;
  }
  function updateCalc() {
    const o = formBooking();
    const n = B.nights(o);
    $('#bCalc').textContent = n
      ? `${n}박 · 객실료 ${rub(B.roomAmount(o))}${o.breakfast ? ` · 예상 청구 ${rub(B.expectedInvoice(o))}` : ''} · 커미션 ${rub(B.commissionOf(o, rate()))} (${Number(o.checkOut.slice(5, 7))}월 정산)`
      : '';
    const cur = editing ? items.find((x) => x.id === editing) : {};
    $('#bTariff').textContent = tariffHint(o);
    $('#bChecks').innerHTML = alertsHtml(B.checkBooking({ ...cur, ...o }, settings.accounts, tariff()));
  }
  $('#bookingForm').addEventListener('input', updateCalc);
  $('#bType').addEventListener('change', () => {
    const rt = B.ROOM_TYPES[$('#bType').value];
    if (rt) $('#bPersons').value = rt.persons;
    applyTariff();
  });
  for (const sel of ['#bIn', '#bOut']) $(sel).addEventListener('change', () => applyTariff({ meals: false }));
  for (const sel of [...Object.values(MEAL_BOX), '#bPersons']) $(sel).addEventListener('change', () => applyTariff({ rate: false }));
  $('#bClient').addEventListener('change', () => {
    const c = clientOf($('#bClient').value);
    if (c && c.hotelRate && !$('#bSale').value) { $('#bSale').value = c.hotelRate; updateCalc(); }
  });
  $('#bookingForm').addEventListener('submit', (e) => {
    e.preventDefault();
    const o = formBooking();
    if (!o.checkIn || !o.checkOut || B.nights(o) <= 0) { toast('체크인·체크아웃 날짜를 확인하세요.'); return; }
    if (editing) Object.assign(items.find((x) => x.id === editing), o);
    else items.push({ id: uid(), createdAt: Date.now(), ...o });
    saveItems(); $('#bookingDialog').close(); render();
    toast(editing ? '수정했어요' : '예약을 추가했어요');
  });
  $('#bCancel').onclick = () => $('#bookingDialog').close();
  $('#bDelete').onclick = () => {
    if (!editing || !confirm('이 예약을 삭제할까요?')) return;
    const removed = items.find((x) => x.id === editing);
    items = items.filter((x) => x.id !== editing); saveItems(); $('#bookingDialog').close(); render();
    toast('삭제했어요. 다시 넣으려면 새 예약으로 입력하세요.');
    console.info('삭제한 예약', removed);
  };

  // ---------- 메일 문안 ----------
  let mailDone = null;
  function openMail(title, draft, hint, onDone) {
    $('#mTitle').textContent = title;
    $('#mTo').value = draft.to || '';
    $('#mSubject').value = draft.subject;
    $('#mBody').value = draft.body;
    $('#mHint').textContent = hint || '';
    mailDone = onDone;
    $('#mDone').hidden = !onDone;
    $('#mailDialog').showModal();
  }
  const mailParts = () => ({ to: $('#mTo').value.trim(), su: $('#mSubject').value, body: $('#mBody').value });
  $('#mGmail').onclick = () => {
    const p = mailParts();
    const u = `https://mail.google.com/mail/?view=cm&fs=1&to=${encodeURIComponent(p.to)}&su=${encodeURIComponent(p.su)}&body=${encodeURIComponent(p.body)}`;
    window.open(u, '_blank', 'noopener');
  };
  $('#mMailto').onclick = () => {
    const p = mailParts();
    location.href = `mailto:${encodeURIComponent(p.to)}?subject=${encodeURIComponent(p.su)}&body=${encodeURIComponent(p.body)}`;
  };
  $('#mCopy').onclick = async () => {
    const p = mailParts();
    try { await navigator.clipboard.writeText(`${p.su}\n\n${p.body}`); toast('제목과 내용을 복사했어요'); } catch { toast('복사하지 못했어요. 길게 눌러 직접 복사하세요.'); }
  };
  $('#mClose').onclick = () => $('#mailDialog').close();
  $('#mDone').onclick = () => { if (mailDone) mailDone(); $('#mailDialog').close(); render(); };

  function mailRequest(b) {
    openMail('호텔 신청서 메일', B.drafts.hotelRequest([b], settings), '신청서 파일(docx)이 있으면 메일에 직접 첨부하세요. 보낸 뒤 "보냈어요"를 누르면 "청구서 대기"로 넘어갑니다.',
      () => { b.requestedAt = b.requestedAt || today(); saveItems(); });
  }
  function mailPay(list) {
    const cash = list.filter(B.isCash);
    if (cash.length) {
      list = list.filter((b) => !B.isCash(b));
      toast(`호텔에 현금으로 내는 예약 ${cash.length}건은 지불 지시에서 뺐어요.`);
      if (!list.length) return;
    }
    const missing = list.filter((b) => !b.invoiceNo || !b.invoiceTotal);
    if (missing.length) { toast('청구서 번호와 금액을 먼저 넣어주세요.'); return; }
    const danger = list.flatMap((b) => B.checkBooking(b, settings.accounts)).filter((x) => x.level === 'error');
    if (danger.length && !confirm(`주의:\n${danger.map((x) => x.msg).join('\n')}\n\n그래도 지시 메일을 쓸까요?`)) return;
    openMail('부갈테르 지불 지시 메일', B.drafts.payInstruction(list, settings),
      '⚠️ 돈이 나가는 메일입니다. 받는 사람·금액·청구서 번호를 꼭 확인하고, 호텔 청구서 PDF를 직접 첨부하세요.',
      () => { for (const b of list) b.payRequestedAt = b.payRequestedAt || today(); selected.clear(); saveItems(); });
  }

  // ---------- 청구서 ----------
  let invTarget = null, invParsed = [];
  function openInvoice(b) {
    invTarget = b; invParsed = [];
    $('#invText').value = ''; $('#invFile').value = ''; $('#invPreview').innerHTML = ''; $('#invApply').disabled = true;
    $('#invoiceDialog').showModal();
  }
  async function pdfToText(file) {
    await loadScript(PDFJS);
    const lib = window.pdfjsLib;
    lib.GlobalWorkerOptions.workerSrc = PDFJS.worker;
    const doc = await lib.getDocument({ data: new Uint8Array(await file.arrayBuffer()) }).promise;
    const parts = [];
    for (let p = 1; p <= doc.numPages; p++) {
      const c = await (await doc.getPage(p)).getTextContent();
      parts.push(B.pdfItemsToText(c.items.map((i) => ({ str: i.str, x: i.transform[4], y: i.transform[5] }))));
    }
    return parts.join('\n');
  }
  $('#invFile').addEventListener('change', async (e) => {
    const files = Array.from(e.target.files || []);
    if (!files.length) return;
    $('#invPreview').innerHTML = '<p class="hint">읽는 중…</p>';
    try {
      const texts = [];
      for (const f of files) texts.push(await pdfToText(f));
      $('#invText').value = texts.join('\n\n=====\n\n');
      previewInvoice();
    } catch (err) { $('#invPreview').innerHTML = `<div class="alert error">${esc(err.message)}</div>`; }
  });
  $('#invText').addEventListener('input', previewInvoice);

  function previewInvoice() {
    const chunks = $('#invText').value.split(/\n=====\n/).map((t) => B.parseInvoiceText(t)).filter((r) => r.invoiceNo || r.invoiceTotal);
    invParsed = chunks.map((r) => ({ r, target: matchBooking(r) }));
    if (!invParsed.length) { $('#invPreview').innerHTML = $('#invText').value.trim() ? '<div class="alert warn">청구서 번호나 금액을 찾지 못했어요.</div>' : ''; $('#invApply').disabled = true; return; }
    const open = items.filter((b) => !b.cancelled && !b.paidAt);
    $('#invPreview').innerHTML = invParsed.map((p, i) => {
      const r = p.r;
      const opts = open.map((b) => `<option value="${b.id}" ${p.target && p.target.id === b.id ? 'selected' : ''}>${esc(b.guest || '?')} ${md(b.checkIn)}→${md(b.checkOut)}</option>`).join('');
      const merged = p.target ? { ...p.target, ...pick(r) } : pick(r);
      return `<div class="prev"><dl>
        <dt>청구서</dt><dd>№ ${esc(r.invoiceNo || '?')} ${r.invoiceAt ? '(' + md(r.invoiceAt) + ')' : ''}</dd>
        <dt>예약번호</dt><dd>${esc(r.bookingNo || '?')}</dd>
        <dt>투숙객</dt><dd>${esc(r.guest || '?')} ${r.checkIn ? md(r.checkIn) + '→' + md(r.checkOut) : ''}</dd>
        <dt>금액</dt><dd>${r.invoiceTotal ? rub(r.invoiceTotal) : '?'}${r.nights ? ` (${r.nights}박 × ${rub(r.pricePerNight)})` : ''}</dd>
        <dt>계좌</dt><dd>${esc(r.invoiceAccount || '못 찾음')}</dd></dl>
        <label>어느 예약에 넣을까요?<select data-inv="${i}"><option value="">— 새 예약으로 추가 —</option>${opts}</select></label>
        ${alertsHtml(B.checkBooking(merged, settings.accounts))}</div>`;
    }).join('');
    $('#invApply').disabled = false;
  }
  $('#invPreview').addEventListener('change', (e) => {
    const i = e.target.dataset.inv; if (i == null) return;
    invParsed[i].target = items.find((b) => b.id === e.target.value) || null;
  });
  const pick = (r) => Object.fromEntries(['bookingNo', 'invoiceNo', 'invoiceAt', 'invoiceTotal', 'invoiceAccount', 'guest', 'checkIn', 'checkOut'].filter((k) => r[k]).map((k) => [k, r[k]]));
  function matchBooking(r) {
    const open = items.filter((b) => !b.cancelled && !b.paidAt);
    const no = B.normNo(r.bookingNo);
    if (no) { const f = open.find((b) => B.normNo(b.bookingNo) === no); if (f) return f; }
    const first = (s) => String(s || '').toUpperCase().replace(/[^A-Z ]/g, ' ').split(/\s+/).filter(Boolean);
    const cand = open.filter((b) => (!r.checkIn || b.checkIn === r.checkIn) && (!r.checkOut || b.checkOut === r.checkOut));
    const byName = cand.filter((b) => first(r.guest).some((w) => w.length > 2 && first(b.guest).includes(w)));
    if (byName.length === 1) return byName[0];
    if (invTarget && cand.includes(invTarget)) return invTarget;
    return cand.length === 1 ? cand[0] : invTarget;
  }
  $('#invApply').onclick = () => {
    let n = 0;
    for (const { r, target } of invParsed) {
      const data = pick(r);
      if (target) {
        // 이미 적어 둔 이름·날짜는 그대로 두고, 청구서 정보만 채움
        for (const k of ['bookingNo', 'invoiceNo', 'invoiceAt', 'invoiceTotal', 'invoiceAccount']) if (data[k]) target[k] = k === 'bookingNo' ? B.normNo(data[k]) : data[k];
        if (!target.guest && data.guest) target.guest = data.guest;
        if (!target.roomRate && r.pricePerNight) target.roomRate = Math.max(0, r.pricePerNight - (Number(target.breakfast) || 0));
      } else {
        const bf = Number(settings.breakfast) || 0;
        items.push({ id: uid(), createdAt: Date.now(), ...data, bookingNo: B.normNo(data.bookingNo), breakfast: '', roomRate: r.pricePerNight || '', memo: '청구서에서 추가 — 조식 포함이면 객실료·조식을 나눠 적으세요' + (bf ? ` (기본 조식 ${bf}₽)` : '') });
      }
      n++;
    }
    saveItems(); $('#invoiceDialog').close(); render();
    toast(`청구서 ${n}건을 반영했어요`);
  };
  $('#invClose').onclick = () => $('#invoiceDialog').close();

  // ---------- 지불 완료 ----------
  let paidTarget = null;
  function openPaid(b) {
    paidTarget = b;
    $('#pWho').textContent = `${b.guest || ''} · 청구서 № ${b.invoiceNo || '?'} · ${rub(b.invoiceTotal)}`;
    $('#pDate').value = b.paidAt || today(); $('#pDoc').value = b.payDoc || '';
    $('#paidDialog').showModal();
  }
  $('#pSave').onclick = () => {
    paidTarget.paidAt = $('#pDate').value || today(); paidTarget.payDoc = $('#pDoc').value.trim();
    if (paidTarget.invoiceAccount && !settings.accounts.includes(paidTarget.invoiceAccount) && !settings.accounts.length) {
      settings.accounts.push(paidTarget.invoiceAccount); saveSettings(); // 처음 지불한 계좌를 기준으로 기억
    }
    saveItems(); $('#paidDialog').close(); render(); toast('지불 완료로 기록했어요');
  };
  $('#pClose').onclick = () => $('#paidDialog').close();

  // ---------- 월 커미션 정산 ----------
  function otherReports() {
    return Object.fromEntries(Object.entries(settle).filter(([, v]) => v.report).map(([m, v]) => [m, v.report]));
  }
  function renderSettle() {
    const m = settleMonth;
    const s = settle[m] || {};
    const exp = B.expectedForMonth(items, m, rate());
    const res = s.report ? B.reconcile(s.report, items, { month: m, rate: rate(), otherReports: otherReports() }) : null;
    const reported = res ? res.reported : null;
    const recv = s.received;
    const target = res ? res.shouldBe : exp.commission;
    const recvState = recv ? (Math.abs(recv.amount - (reported ?? target)) < 1 ? 'ok' : 'warn') : '';

    let html = `<div class="month-nav"><button class="nav" data-act="prevMonth" aria-label="이전 달">‹</button><h2>${monthLabel(m)} 체크아웃분</h2><button class="nav" data-act="nextMonth" aria-label="다음 달">›</button></div>`;
    html += `<div class="kpis">
      <div class="kpi"><span class="lbl">장부 기준 예상</span><b>${rub(exp.commission)}</b><small>${exp.list.length}건 · 객실료 ${rub(exp.room)}</small></div>
      <div class="kpi ${res ? (res.errors ? 'err' : res.warns ? 'warn' : 'ok') : ''}"><span class="lbl">호텔 보고서</span><b>${res ? rub(reported) : '—'}</b><small>${res ? (res.ok ? '검증 통과' : `오류 ${res.errors} · 주의 ${res.warns}`) : '아직 안 받음'}</small></div>
      <div class="kpi ${recvState}"><span class="lbl">입금</span><b>${recv ? rub(recv.amount) : '—'}</b><small>${recv ? md(recv.date) + ' 입금' : '확인 전'}</small></div>
    </div>`;

    // 진행 단계
    const steps = [
      { done: !!s.report, title: '호텔 에이전트 보고서 받기', sub: s.report ? `${s.fileName || '붙여넣기'} · ${md(s.importedAt)} 넣음` : '매월 초 호텔이 엑셀로 보냄', btn: s.report ? '다시 넣기' : '보고서 넣기', act: 'report' },
      { done: !!s.confirmedAt, title: res && !res.ok ? '호텔에 정정 요청' : '호텔에 확인 회신', sub: s.confirmedAt ? `${md(s.confirmedAt)} 회신함` : res ? (res.ok ? '검증 통과 — 확인 메일 보내기' : '아래 문제를 호텔에 알리기') : '보고서를 먼저 넣으세요', btn: '메일 쓰기', act: res && !res.ok ? 'dispute' : 'confirm', need: !!res },
      { done: !!s.noticeAt, title: '부갈테르에게 커미션 안내', sub: s.noticeAt ? `${md(s.noticeAt)} 보냄` : '보고서를 첨부해 금액을 알리고 입금되면 알려달라고 요청', btn: '메일 쓰기', act: 'notice', need: !!res },
      { done: !!recv, title: '커미션 입금 확인', sub: recv ? (recvState === 'ok' ? '보고서 금액과 일치' : `보고서 금액과 ${rub(recv.amount - (reported ?? target))} 차이`) : '부갈테르의 은행 거래내역서로 확인', btn: recv ? '수정' : '입금 기록', act: 'received', need: !!res },
    ];
    const nowIdx = steps.findIndex((x) => !x.done);
    html += `<div class="card"><h3>정산 진행</h3><p class="cap">커미션 = 객실료(조식 제외) × ${settings.rate}%, 단기 포함, 체크아웃한 달에 정산</p><ol class="steps">${steps.map((x, i) => `
      <li class="${x.done ? 'done' : i === nowIdx ? 'now' : ''}"><span class="dot">${x.done ? '✓' : i + 1}</span>
      <span class="txt">${esc(x.title)}<small>${esc(x.sub)}</small></span>
      ${x.need === false ? '' : `<button data-act="${x.act}">${esc(x.btn)}</button>`}${x.act === 'dispute' && !x.done ? '<button data-act="confirm">그대로 확인</button>' : ''}</li>`).join('')}</ol></div>`;

    // 검증 결과
    if (res) {
      const order = { error: 0, warn: 1, info: 2 };
      const iss = [...res.issues].sort((a, b) => order[a.level] - order[b.level]);
      html += `<div class="card"><h3>보고서 검증</h3><p class="cap">${res.rows}줄 · 숙박료 ${rub(res.sumTotal)} · 다시 계산한 커미션 ${rub(res.recomputed)}${res.missingAmount ? ` · 빠진 예약 ${rub(res.missingAmount)} → 받아야 할 금액 ${rub(res.shouldBe)}` : ''}</p>`;
      const notIn = iss.filter((x) => x.code === 'not_in_ledger');
      const shownIss = iss.filter((x) => x.code !== 'not_in_ledger');
      if (notIn.length) shownIss.push({ level: 'info', msg: `장부에 없는 예약 ${notIn.length}건 — 장부를 쓰기 전 예약이면 정상이에요.` });
      html += shownIss.length ? alertsHtml(shownIss) : '';
      if (!res.errors && !res.warns) html += alertsHtml([{ level: 'ok', msg: '20% 계산, 합계, 체크아웃 달, 중복, 장부 대조 모두 이상 없어요.' }]);
      if (notIn.length) html += `<div class="bk-act"><button data-act="importReport">장부에 없는 ${notIn.length}건을 지난 기록으로 장부에 추가</button></div>`;
      const bad = new Set(), flag = new Set();
      for (const x of res.issues) for (const it of s.report.items) if (x.msg.startsWith(`${it.noText} `)) (x.level === 'error' ? bad : x.level === 'warn' ? flag : new Set()).add(it.row);
      html += `<details style="margin-top:10px"><summary class="hint">보고서 줄 보기</summary><div class="scroll-x"><table class="rows"><tr><th>№</th><th>투숙객</th><th>기간</th><th class="amt">금액</th><th class="amt">커미션</th></tr>${s.report.items.map((it) => `
        <tr class="${bad.has(it.row) ? 'bad' : flag.has(it.row) ? 'flag' : ''}"><td>${esc(it.noText)}</td><td>${esc(it.guest)}</td><td class="num">${md(it.checkIn)}→${md(it.checkOut)}</td><td class="amt">${rub(it.total)}</td><td class="amt">${rub(it.commission)}</td></tr>`).join('')}</table></div></details></div>`;
    }

    // 장부 기준 목록
    html += `<div class="card"><h3>장부: ${monthLabel(m)} 체크아웃 예약</h3>`;
    html += exp.list.length ? `<div class="scroll-x"><table class="rows"><tr><th>№</th><th>투숙객</th><th>기간</th><th class="amt">객실료</th><th class="amt">커미션</th></tr>${exp.list.map((b) => `
      <tr><td>${esc(b.bookingNo || '—')}</td><td>${esc(b.guest)}</td><td class="num">${md(b.checkIn)}→${md(b.checkOut)}</td><td class="amt">${rub(B.roomAmount(b))}</td><td class="amt">${rub(B.commissionOf(b, rate()))}</td></tr>`).join('')}</table></div>`
      : '<p class="hint">이 달에 체크아웃한 예약이 장부에 없어요.</p>';
    html += '</div>';
    $('#main').innerHTML = html;
  }

  // 보고서 넣기
  let repParsed = null, repFileName = '';
  function openReport() {
    repParsed = null; repFileName = '';
    $('#repText').value = ''; $('#repFile').value = ''; $('#repPreview').innerHTML = ''; $('#repSave').disabled = true;
    $('#reportDialog').showModal();
  }
  function showRepPreview(rows) {
    try {
      repParsed = B.parseAgentReport(rows);
      const m = repParsed.month;
      const t = repParsed.totals;
      $('#repPreview').innerHTML = `<div class="prev"><dl>
        <dt>정산 달</dt><dd>${m && !m.startsWith('?') ? monthLabel(m) : '못 찾음 — 지금 보고 있는 ' + monthLabel(settleMonth) + '로 저장'}</dd>
        <dt>예약 줄</dt><dd>${repParsed.items.length}줄</dd>
        <dt>커미션 합계</dt><dd>${t ? rub(t.commission) : '합계 줄 없음'}</dd></dl></div>`;
      $('#repSave').disabled = false;
    } catch (err) {
      repParsed = null; $('#repSave').disabled = true;
      $('#repPreview').innerHTML = `<div class="alert error">${esc(err.message)}</div>`;
    }
  }
  $('#repFile').addEventListener('change', async (e) => {
    const f = e.target.files && e.target.files[0]; if (!f) return;
    repFileName = f.name;
    $('#repPreview').innerHTML = '<p class="hint">읽는 중…</p>';
    try {
      await loadScript(SHEETJS);
      const wb = window.XLSX.read(new Uint8Array(await f.arrayBuffer()), { type: 'array' });
      const ws = wb.Sheets[wb.SheetNames[0]];
      showRepPreview(window.XLSX.utils.sheet_to_json(ws, { header: 1, raw: true, defval: '' }));
    } catch (err) { $('#repPreview').innerHTML = `<div class="alert error">${esc(err.message)} 엑셀에서 표를 복사해 붙여넣어 보세요.</div>`; }
  });
  $('#repText').addEventListener('input', () => { repFileName = ''; if ($('#repText').value.trim()) showRepPreview(B.parseTsv($('#repText').value)); });
  $('#repSave').onclick = () => {
    if (!repParsed) return;
    const m = repParsed.month && !repParsed.month.startsWith('?') ? repParsed.month : settleMonth;
    if (settle[m] && settle[m].report && !confirm(`${monthLabel(m)} 보고서가 이미 있어요. 새 보고서로 바꿀까요?`)) return;
    settle[m] = { ...(settle[m] || {}), report: repParsed, fileName: repFileName, importedAt: today(), confirmedAt: '', noticeAt: '' };
    saveSettle(); settleMonth = m; $('#reportDialog').close(); render();
    toast('보고서를 저장하고 검증했어요');
  };
  $('#repClose').onclick = () => $('#reportDialog').close();

  // 보고서에만 있는 예약을 장부에 지난 기록(지불 완료)으로 추가 — 다음 달 이중 계산·누락 검사에 쓰임
  function importReportToLedger() {
    const s = settle[settleMonth]; if (!s || !s.report) return;
    const known = new Set(items.map((b) => B.normNo(b.bookingNo)).filter(Boolean));
    const add = s.report.items.filter((it) => !it.nos.some((n) => known.has(n)));
    if (!add.length || !confirm(`${add.length}건을 장부에 지불 완료된 지난 예약으로 추가할까요?`)) return;
    for (const it of add) {
      items.push({ id: uid(), createdAt: Date.now(), bookingNo: it.nos[0], guest: it.guest, checkIn: it.checkIn, checkOut: it.checkOut,
        roomRate: it.rate || (it.nights ? it.total / it.nights : ''), breakfast: '', paidAt: it.checkIn,
        memo: `${monthLabel(settleMonth)} 보고서에서 가져온 지난 예약${it.nos.length > 1 ? ' · № ' + it.noText : ''}` });
    }
    saveItems(); render(); toast(`${add.length}건을 장부에 추가했어요`);
  }

  function mailSettle(kind) {
    const m = settleMonth, s = settle[m] || {};
    if (!s.report) { toast('보고서를 먼저 넣어주세요.'); return; }
    const res = B.reconcile(s.report, items, { month: m, rate: rate(), otherReports: otherReports() });
    if (kind === 'confirm') openMail('호텔 확인 회신', B.drafts.reportConfirm(m, settings), '호텔 메일에 "답장"으로 보내면 같은 대화로 묶입니다.', () => { s.confirmedAt = today(); settle[m] = s; saveSettle(); });
    if (kind === 'dispute') openMail('호텔 정정 요청', B.drafts.reportDispute(m, res, settings), '문제 목록을 한 번 읽어보고, 필요 없는 줄은 지우고 보내세요.', () => { s.confirmedAt = today(); settle[m] = s; saveSettle(); });
    if (kind === 'notice') {
      if (!res.ok && !confirm('보고서 검증에서 문제가 있어요. 그래도 부갈테르에게 안내할까요?')) return;
      openMail('부갈테르 커미션 안내', B.drafts.commissionNotice(m, res.reported, settings), '호텔 보고서 엑셀 파일을 직접 첨부하세요.', () => { s.noticeAt = today(); settle[m] = s; saveSettle(); });
    }
  }
  function openReceived() {
    const s = settle[settleMonth] || {};
    $('#rDate').value = s.received ? s.received.date : today();
    $('#rAmount').value = s.received ? s.received.amount : (s.report && s.report.totals ? s.report.totals.commission : '');
    $('#receivedDialog').showModal();
  }
  $('#rSave').onclick = () => {
    const amount = Number($('#rAmount').value);
    if (!amount) { toast('입금액을 적어주세요.'); return; }
    settle[settleMonth] = { ...(settle[settleMonth] || {}), received: { date: $('#rDate').value || today(), amount } };
    saveSettle(); $('#receivedDialog').close(); render(); toast('입금을 기록했어요');
  };
  $('#rClear').onclick = () => { if (settle[settleMonth]) delete settle[settleMonth].received; saveSettle(); $('#receivedDialog').close(); render(); };
  $('#rClose').onclick = () => $('#receivedDialog').close();

  // ======================================================================
  // 원화 청구 (고객사 → 한국 공급자 계좌, 세금계산서는 공급자가 홈택스로 발급)
  // ======================================================================
  const won = K.won;
  const KORDER = ['overdue', 'taxLate', 'draft', 'sent', 'paid', 'done'];
  let showKDone = false;

  function renderKrw() {
    const m = today().slice(0, 7);
    const sum = K.monthSummary(kinvs, m);
    const unpaid = kinvs.filter((i) => i.sentAt && !(i.paid && i.paid.amount)).reduce((s, i) => s + K.totals(i).total, 0);
    let html = `<div class="kpis">
      <div class="kpi"><span class="lbl">${Number(m.slice(5))}월 발행</span><b>${won(sum.issuedTotal)}</b><small>${sum.issuedCount}건</small></div>
      <div class="kpi ${unpaid ? 'warn' : ''}"><span class="lbl">미수금</span><b>${won(unpaid)}</b><small>입금 안 된 인보이스</small></div>
      <div class="kpi ${sum.taxPending ? 'warn' : ''}"><span class="lbl">${Number(m.slice(5))}월 입금</span><b>${won(sum.received)}</b><small>부가세 ${won(sum.vat)} · 계산서 대기 ${sum.taxPending}</small></div>
    </div>
    <div class="bk-act"><button data-k="clients">🏢 고객사 ${clients.length}곳</button></div>`;
    if (!clients.length) html += `<div class="alert info" style="margin-top:10px">먼저 🏢 고객사를 등록하세요. 사업자번호·업태·종목·세금계산서 메일과 고객사별 숙박 판매가를 넣어두면 인보이스와 세금계산서에 자동으로 들어갑니다.</div>`;
    if (!kinvs.length) {
      html += `<div class="empty"><span class="big">🧾</span>아직 원화 인보이스가 없어요.<br><b>＋ 원화 인보이스</b>를 눌러 만드세요.</div>`;
      $('#main').innerHTML = html; return;
    }
    const groups = {};
    for (const inv of kinvs) (groups[K.statusOf(inv, today())] ||= []).push(inv);
    for (const st of KORDER) {
      const list = (groups[st] || []).sort((a, b) => (b.issueDate || '').localeCompare(a.issueDate || ''));
      if (!list.length || (st === 'done' && !showKDone)) continue;
      html += `<section class="group"><div class="group-head"><span>${esc(K.STATUS[st])} · ${list.length}건</span></div>${list.slice(0, st === 'done' ? 40 : 999).map(kCardHtml).join('')}</section>`;
    }
    if ((groups.done || []).length) html += `<button class="more-link" data-k="toggleDone">${showKDone ? '완료된 인보이스 숨기기' : `완료된 인보이스 ${groups.done.length}건 보기`}</button>`;
    $('#main').innerHTML = html;
  }

  function kCardHtml(inv) {
    const st = K.statusOf(inv, today());
    const c = clientOf(inv.clientId) || {};
    const t = K.totals(inv);
    const badge = { draft: '', sent: 'wait', overdue: 'err', paid: 'wait', taxLate: 'err', done: 'done' }[st];
    const meta = [
      `<span>№ <b>${esc(inv.no)}</b></span>`,
      `<span>청구 <b>${won(t.total)}</b>${inv.taxType === 'zero' ? ' (영세율)' : ''}</span>`,
      `<span>발행 ${md(inv.issueDate)} · 기한 ${md(inv.dueDate)}</span>`,
      inv.rate ? `<span>환율 ${inv.rate}</span>` : '',
      inv.paid && inv.paid.amount ? `<span>입금 ${md(inv.paid.date)} <b>${won(inv.paid.amount)}</b></span>` : '',
      inv.tax && inv.tax.approvalNo ? `<span>세금계산서 ${md(inv.tax.issuedAt)} 발급</span>` : '',
      inv.paid && !(inv.tax && inv.tax.approvalNo) ? `<span>계산서 기한 ${md(K.taxDeadline((inv.tax && inv.tax.writeDate) || inv.paid.date))}</span>` : '',
    ].filter(Boolean).join('');
    const checks = K.checkInvoice(inv, c);
    if (st === 'overdue') checks.unshift({ level: 'warn', msg: `지불 기한(${md(inv.dueDate)})이 지났어요. 고객사에 확인해 보세요.` });
    if (st === 'taxLate') checks.unshift({ level: 'error', msg: `세금계산서 발급 기한(${md(K.taxDeadline((inv.tax && inv.tax.writeDate) || inv.paid.date))})이 다가왔거나 지났어요. 늦으면 가산세가 붙을 수 있어요.` });
    const acts = {
      draft: `<button class="go" data-k="print" data-id="${inv.id}">🖨 인보이스 PDF</button><button class="go" data-k="mail" data-id="${inv.id}">📧 고객사 메일</button>`,
      sent: `<button class="go" data-k="pay" data-id="${inv.id}">💰 입금 기록</button><button data-k="print" data-id="${inv.id}">PDF</button>`,
      overdue: `<button class="go" data-k="pay" data-id="${inv.id}">💰 입금 기록</button><button data-k="mail" data-id="${inv.id}">다시 메일</button>`,
      paid: `<button class="go" data-k="tax" data-id="${inv.id}">🧾 세금계산서 요청</button><button data-k="pay" data-id="${inv.id}">입금 수정</button>`,
      taxLate: `<button class="go" data-k="tax" data-id="${inv.id}">🧾 세금계산서 요청</button>`,
      done: `<button data-k="tax" data-id="${inv.id}">계산서 보기</button><button data-k="print" data-id="${inv.id}">PDF</button>`,
    }[st];
    return `<article class="bk">
      <div class="bk-top"><div class="who">${esc(c.name || '(고객사 없음)')}<small>${esc(inv.title || t.lines.map((l) => l.desc).join(', '))}</small></div><span class="badge ${badge}">${esc(K.STATUS[st])}</span></div>
      <div class="bk-meta">${meta}</div>
      ${alertsHtml(checks)}
      <div class="bk-act">${acts}<span class="spacer"></span><button data-k="printNoVat" data-id="${inv.id}" title="부가세 제외본">VAT 제외본</button><button data-k="edit" data-id="${inv.id}">수정</button></div>
    </article>`;
  }

  // ---------- 고객사 ----------
  let cEditing = null;
  const CF = { name: '#cName', code: '#cCode', bizNo: '#cBizNo', ceo: '#cCeo', address: '#cAddress', bizType: '#cBizType', bizItem: '#cBizItem', phone: '#cPhone',
    contactName: '#cContact', email: '#cEmail', taxEmail: '#cTaxEmail', hotelRate: '#cHotelRate', dueDays: '#cDueDays', taxType: '#cTaxType' };
  function openClients() { fillClientForm(null); renderClientList(); $('#clientsDialog').showModal(); }
  function renderClientList() {
    $('#clientList').innerHTML = clients.length ? clients.map((c) => `<button type="button" class="prev" data-cid="${c.id}" style="text-align:left;width:100%;margin-top:6px;background:none">
      <b>${esc(c.name)}</b> <span class="hint">${esc(c.code)} · ${esc(c.bizNo || '사업자번호 없음')}${c.hotelRate ? ` · 숙박 ${rub(c.hotelRate)}` : ''}</span></button>`).join('') : '<p class="hint">등록된 고객사가 없어요.</p>';
  }
  function fillClientForm(c) {
    cEditing = c ? c.id : null;
    $('#cfTitle').textContent = c ? `${c.name} 수정` : '새 고객사';
    for (const [k, sel] of Object.entries(CF)) $(sel).value = c ? (c[k] ?? '') : (k === 'taxType' ? 'taxed' : '');
    $('#cDelete').hidden = !c;
  }
  $('#clientList').addEventListener('click', (e) => { const el = e.target.closest('[data-cid]'); if (el) fillClientForm(clientOf(el.dataset.cid)); });
  $('#clientForm').addEventListener('submit', (e) => {
    e.preventDefault();
    const o = {};
    for (const [k, sel] of Object.entries(CF)) o[k] = $(sel).value.trim();
    o.code = o.code.toUpperCase().replace(/[^A-Z0-9]/g, '');
    o.hotelRate = o.hotelRate === '' ? '' : Number(o.hotelRate);
    o.dueDays = o.dueDays === '' ? 14 : Number(o.dueDays);
    if (!o.code) { toast('코드는 영문·숫자로 적어주세요.'); return; }
    if (clients.some((c) => c.code === o.code && c.id !== cEditing)) { toast('같은 코드의 고객사가 이미 있어요.'); return; }
    if (cEditing) Object.assign(clientOf(cEditing), o); else clients.push({ id: uid(), ...o });
    saveClients(); renderClientList(); fillClientForm(null); render(); toast('고객사를 저장했어요');
  });
  $('#cNew').onclick = () => fillClientForm(null);
  $('#cDelete').onclick = () => {
    if (!cEditing) return;
    if (kinvs.some((i) => i.clientId === cEditing)) { toast('이 고객사의 인보이스가 있어 삭제할 수 없어요.'); return; }
    if (!confirm('이 고객사를 삭제할까요?')) return;
    clients = clients.filter((c) => c.id !== cEditing); saveClients(); renderClientList(); fillClientForm(null); render();
  };
  $('#clientsClose').onclick = () => $('#clientsDialog').close();

  // ---------- 인보이스 작성 ----------
  let kEdit = null; // 편집 중인 인보이스 사본
  function openKInv(inv) {
    if (!clients.length) { toast('먼저 고객사를 등록하세요.'); openClients(); return; }
    kEdit = inv ? JSON.parse(JSON.stringify(inv)) : { id: null, clientId: '', issueDate: today(), rateDate: today(), taxType: 'taxed', lines: [] };
    $('#kiTitle').textContent = inv ? `원화 인보이스 ${inv.no}` : '새 원화 인보이스';
    fillClientSelect('#kiClient', kEdit.clientId, '— 고객사 선택 —');
    $('#kiNo').value = kEdit.no || ''; $('#kiTitleText').value = kEdit.title || '';
    $('#kiIssue').value = kEdit.issueDate || ''; $('#kiDue').value = kEdit.dueDate || '';
    $('#kiRate').value = kEdit.rate || ''; $('#kiRateDate').value = kEdit.rateDate || ''; $('#kiTax').value = kEdit.taxType || 'taxed';
    $('#kiPreset').innerHTML = K.PRESETS.map((p, i) => `<option value="${i}">${esc(p.desc)}</option>`).join('');
    $('#kiDelete').hidden = !inv; $('#kiBookPick').innerHTML = '';
    renderKLines(); $('#kInvDialog').showModal();
  }
  function readKHead() {
    kEdit.clientId = $('#kiClient').value; kEdit.no = $('#kiNo').value.trim(); kEdit.title = $('#kiTitleText').value.trim();
    kEdit.issueDate = $('#kiIssue').value; kEdit.dueDate = $('#kiDue').value;
    kEdit.rate = Number($('#kiRate').value) || ''; kEdit.rateDate = $('#kiRateDate').value; kEdit.taxType = $('#kiTax').value;
  }
  function renderKLines() {
    const rateV = Number($('#kiRate').value) || 0;
    $('#kiLines').innerHTML = kEdit.lines.length ? kEdit.lines.map((l, i) => {
      const p = K.PRESETS.find((x) => x.kind === l.kind) || K.PRESETS[K.PRESETS.length - 1];
      return `<div class="prev" data-li="${i}">
        <label>품목<input data-f="desc" value="${esc(l.desc)}"></label>
        <div class="row">
          <label class="grow" style="max-width:96px">통화<select data-f="currency"><option value="RUB" ${l.currency !== 'KRW' ? 'selected' : ''}>₽ 루블</option><option value="KRW" ${l.currency === 'KRW' ? 'selected' : ''}>원</option></select></label>
          <label class="grow">단가<input data-f="price" type="number" inputmode="decimal" step="0.01" value="${l.price ?? ''}"></label>
          <label class="grow" style="max-width:84px">수량${p.unitLabel ? `(${p.unitLabel})` : ''}<input data-f="qty" type="number" inputmode="decimal" step="1" value="${l.qty ?? 1}"></label>
          <label class="grow" style="max-width:84px">일수${p.dayLabel ? `(${p.dayLabel})` : ''}<input data-f="days" type="number" inputmode="decimal" step="1" value="${l.days ?? 1}"></label>
        </div>
        <div class="row"><span class="hint grow">단가(원) ${won(K.unitKrw(l, rateV))} × ${l.days || 1} = <b>${won(K.lineAmount(l, rateV))}</b>${l.bookingIds && l.bookingIds.length ? ` · 예약 ${l.bookingIds.length}건 연결` : ''}</span><button type="button" class="soft" data-del="${i}">줄 삭제</button></div>
      </div>`;
    }).join('') : '<p class="hint">아래에서 품목을 고르고 "줄 추가"를 누르거나, 예약에서 숙박을 가져오세요.</p>';
    readKHead();
    const t = K.totals(kEdit);
    $('#kiTotals').innerHTML = `<dl><dt>공급가</dt><dd>${won(t.supply)}</dd><dt>부가세</dt><dd>${won(t.vat)}${kEdit.taxType === 'zero' ? ' (영세율)' : ''}</dd><dt>청구 총액</dt><dd>${won(t.total)}</dd>${t.rub ? `<dt>루블 환산 전</dt><dd>${rub(t.rub)}</dd>` : ''}</dl>`;
    $('#kiChecks').innerHTML = alertsHtml(K.checkInvoice(kEdit, clientOf(kEdit.clientId)));
  }
  $('#kiLines').addEventListener('input', (e) => {
    const box = e.target.closest('[data-li]'); const f = e.target.dataset.f; if (!box || !f) return;
    const l = kEdit.lines[box.dataset.li];
    l[f] = ['price', 'qty', 'days'].includes(f) ? (e.target.value === '' ? '' : Number(e.target.value)) : e.target.value;
    if (f !== 'desc') { const sp = box.querySelector('.hint'); const r = Number($('#kiRate').value) || 0; sp.innerHTML = `단가(원) ${won(K.unitKrw(l, r))} × ${l.days || 1} = <b>${won(K.lineAmount(l, r))}</b>`; }
    readKHead(); const t = K.totals(kEdit);
    $('#kiTotals').innerHTML = `<dl><dt>공급가</dt><dd>${won(t.supply)}</dd><dt>부가세</dt><dd>${won(t.vat)}</dd><dt>청구 총액</dt><dd>${won(t.total)}</dd></dl>`;
  });
  $('#kiLines').addEventListener('change', (e) => { if (e.target.dataset.f === 'currency') renderKLines(); });
  $('#kiLines').addEventListener('click', (e) => { const d = e.target.dataset.del; if (d != null) { kEdit.lines.splice(Number(d), 1); renderKLines(); } });
  ['#kiRate', '#kiTax'].forEach((sel) => $(sel).addEventListener('input', renderKLines));
  $('#kiClient').addEventListener('change', () => {
    const c = clientOf($('#kiClient').value); if (!c) return;
    if (!kEdit.id) $('#kiNo').value = K.nextInvoiceNo(kinvs, c.code, Number(($('#kiIssue').value || today()).slice(0, 4)));
    $('#kiDue').value = K.dueDate($('#kiIssue').value, c.dueDays ?? 14);
    $('#kiTax').value = c.taxType || 'taxed';
    renderKLines();
  });
  $('#kiIssue').addEventListener('change', () => {
    const c = clientOf($('#kiClient').value);
    $('#kiDue').value = K.dueDate($('#kiIssue').value, c ? c.dueDays ?? 14 : 14);
    $('#kiRateDate').value = $('#kiIssue').value; // 환율은 보통 발행일 기준
    if (c && !kEdit.id) $('#kiNo').value = K.nextInvoiceNo(kinvs, c.code, Number(($('#kiIssue').value || today()).slice(0, 4)));
  });
  $('#kiAddLine').onclick = () => {
    const p = K.PRESETS[Number($('#kiPreset').value) || 0];
    const c = clientOf($('#kiClient').value) || {};
    kEdit.lines.push({ kind: p.kind, desc: p.desc, currency: 'RUB', price: p.kind === 'hotel' && c.hotelRate ? c.hotelRate : '', qty: 1, days: 1 });
    renderKLines();
  };
  $('#kiFromBookings').onclick = () => {
    const cid = $('#kiClient').value;
    if (!cid) { toast('고객사를 먼저 고르세요.'); return; }
    const used = new Set(kEdit.lines.flatMap((l) => l.bookingIds || []));
    const list = items.filter((b) => b.clientId === cid && !b.cancelled && !used.has(b.id) && (!b.krwInvoiceId || b.krwInvoiceId === kEdit.id))
      .sort((a, b) => (a.checkIn || '').localeCompare(b.checkIn || ''));
    $('#kiBookPick').innerHTML = list.length ? `<div class="prev"><b>청구할 예약을 고르세요</b>${list.map((b) => `
      <label class="check"><input type="checkbox" value="${b.id}" ${b.payIn && b.payIn !== 'krw_transfer' ? '' : 'checked'}> ${esc(b.guest || '?')}${b.company ? ` (${esc(b.company)})` : ''} ${md(b.checkIn)}→${md(b.checkOut)} (${B.nights(b)}박, ${b.persons || 1}인)${b.saleRate ? ` · ${rub(b.saleRate)}` : ' · <b style="color:var(--err)">판매가 없음</b>'}${b.payIn && b.payIn !== 'krw_transfer' ? ` <span class="tag cash">고객 ${esc(B.PAY_IN[b.payIn])}</span>` : ''}</label>`).join('')}
      <div class="actions"><span class="spacer"></span><button type="button" class="primary" id="kiPickApply">선택한 예약 넣기</button></div></div>`
      : '<div class="alert info">이 고객사로 지정된, 아직 청구하지 않은 예약이 없어요. 예약 카드의 "수정"에서 고객사를 지정하세요.</div>';
    const btn = $('#kiPickApply');
    if (btn) btn.onclick = () => {
      const ids = $$('#kiBookPick input:checked').map((x) => x.value);
      const chosen = items.filter((b) => ids.includes(b.id));
      if (chosen.some((b) => !b.saleRate)) toast('판매가가 없는 예약은 단가 0으로 들어가요. 줄에서 단가를 적어주세요.');
      kEdit.lines.push(...K.linesFromBookings(chosen));
      $('#kiBookPick').innerHTML = ''; renderKLines();
    };
  };
  $('#kInvForm').addEventListener('submit', (e) => {
    e.preventDefault(); readKHead();
    if (!kEdit.clientId) { toast('고객사를 고르세요.'); return; }
    if (kinvs.some((i) => i.no === kEdit.no && i.id !== kEdit.id)) { toast('같은 번호의 인보이스가 이미 있어요.'); return; }
    if (!kEdit.id) { kEdit.id = uid(); kEdit.createdAt = Date.now(); kinvs.push(kEdit); }
    else kinvs[kinvs.findIndex((i) => i.id === kEdit.id)] = kEdit;
    linkBookings(kEdit);
    saveKinvs(); saveItems(); $('#kInvDialog').close(); render(); toast('원화 인보이스를 저장했어요');
  });
  function linkBookings(inv, remove = false) {
    const ids = new Set(remove ? [] : inv.lines.flatMap((l) => l.bookingIds || []));
    for (const b of items) {
      if (ids.has(b.id)) b.krwInvoiceId = inv.id;
      else if (b.krwInvoiceId === inv.id) delete b.krwInvoiceId;
    }
  }
  $('#kiDelete').onclick = () => {
    if (!kEdit.id || !confirm(`인보이스 ${kEdit.no}를 삭제할까요?`)) return;
    linkBookings(kEdit, true); kinvs = kinvs.filter((i) => i.id !== kEdit.id);
    saveKinvs(); saveItems(); $('#kInvDialog').close(); render(); toast('삭제했어요');
  };
  $('#kiCancel').onclick = () => $('#kInvDialog').close();

  // ---------- 인쇄 (PDF로 저장) ----------
  function printInvoice(inv, withVat = true) {
    const c = clientOf(inv.clientId) || {};
    const t = K.totals({ ...inv, taxType: withVat ? inv.taxType : 'zero' });
    const s = settings;
    $('#printArea').innerHTML = `
      <header class="pa-head"><div><b>${esc(s.supName || '(설정에서 공급자 상호 입력)')}</b><br>${esc(s.supAddress)}<br>${s.supPhone ? 'Tel: ' + esc(s.supPhone) : ''}</div>
        <div class="pa-right">사업자번호 ${esc(s.supBizNo)}<br>대표자 ${esc(s.supCeo)}</div></header>
      <h1>인보이스</h1>
      <div class="pa-meta"><div>인보이스 번호 : ${esc(inv.no)}<br>인보이스 발행일 : ${K.dotDate(inv.issueDate)}</div><div>지불기한 : ${K.dotDate(inv.dueDate)}</div></div>
      <table class="pa-client"><tr><th>고객사</th><td>${esc(c.name)}</td></tr><tr><th>주소</th><td>${esc(c.address)}</td></tr><tr><th>전화번호</th><td>${esc(c.phone)}</td></tr></table>
      <p class="pa-total">청구 총액 : ${won(t.total)}</p>
      <table class="pa-lines"><tr><th>상세 내용</th><th>단가(원)</th><th>일수</th><th>소계(원)</th></tr>
        ${t.lines.map((l) => `<tr><td>${esc(l.desc)}</td><td class="n">${l.unitKrw.toLocaleString('en-US')}</td><td class="n">${l.days || 1}</td><td class="n">${l.amount.toLocaleString('en-US')}</td></tr>`).join('')}
        ${withVat && inv.taxType !== 'zero' ? `<tr><td>부가세(10%)</td><td></td><td></td><td class="n">${t.vat.toLocaleString('en-US')}</td></tr>` : ''}
        ${withVat && inv.taxType === 'zero' ? `<tr><td>부가세 (영세율 0%)</td><td></td><td></td><td class="n">0</td></tr>` : ''}
        <tr class="sum"><td colspan="3">합계</td><td class="n">${t.total.toLocaleString('en-US')}</td></tr></table>
      <p>위 금액을 아래 기재된 당사 은행 계좌로 송금하여 주시기 바랍니다.</p>
      <ol class="pa-info">
        <li>회사 정보: ${esc(s.supName)} · 사업자 번호 ${esc(s.supBizNo)} · 대표자 ${esc(s.supCeo)}<br>주소: ${esc(s.supAddress)}</li>
        <li>은행 정보: ${esc(s.supBank)} · 계좌 번호 ${esc(s.supAccount)} · 예금주 ${esc(s.supHolder)}</li>
        ${inv.lines.some((l) => l.currency !== 'KRW') ? `<li>적용 환율: 네이버 환율 ‘현찰 살 때’ 1루블=${inv.rate}원 (${K.dotDate(inv.rateDate || inv.issueDate)}. 현재)</li>` : ''}
      </ol>
      ${withVat ? '' : '<p class="pa-note">※ 부가세 제외 금액입니다. 세금계산서 발행 시 부가세 10%가 별도로 청구됩니다.</p>'}
      <p class="pa-sign">${esc(s.supName)} 대표 ${esc(s.supCeo)}</p>`;
    const old = document.title;
    document.title = `인보이스 ${inv.no}${withVat ? '' : ' (부가세 제외)'}`;
    window.print();
    setTimeout(() => { document.title = old; }, 1000);
  }

  // ---------- 고객사 메일 ----------
  function mailClient(inv) {
    const c = clientOf(inv.clientId) || {};
    openMail('고객사 인보이스 메일', K.drafts.clientInvoice(inv, c, settings),
      '🖨 인보이스 PDF를 먼저 저장해서 첨부하세요. 보낸 뒤 "보냈어요"를 누르면 입금 대기로 넘어갑니다.',
      () => { inv.sentAt = inv.sentAt || today(); saveKinvs(); });
  }

  // ---------- 입금 ----------
  let kPayTarget = null;
  function openKPay(inv) {
    kPayTarget = inv;
    const t = K.totals(inv);
    $('#kpWho').textContent = `${(clientOf(inv.clientId) || {}).name || ''} · ${inv.no} · 청구 총액 ${won(t.total)}`;
    $('#kpDate').value = inv.paid ? inv.paid.date : today();
    $('#kpAmount').value = inv.paid ? inv.paid.amount : t.total;
    $('#kpPayer').value = inv.paid ? inv.paid.payer || '' : '';
    updKPay(); $('#kPayDialog').showModal();
  }
  function updKPay() {
    const tmp = { ...kPayTarget, paid: { amount: Number($('#kpAmount').value) } };
    $('#kpChecks').innerHTML = alertsHtml(K.checkInvoice(tmp, clientOf(kPayTarget.clientId)).filter((x) => /입금/.test(x.msg)));
  }
  $('#kpAmount').addEventListener('input', updKPay);
  $('#kpSave').onclick = () => {
    const amount = Number($('#kpAmount').value);
    if (!amount) { toast('입금액을 적어주세요.'); return; }
    kPayTarget.paid = { date: $('#kpDate').value || today(), amount, payer: $('#kpPayer').value.trim() };
    if (!kPayTarget.sentAt) kPayTarget.sentAt = kPayTarget.issueDate || today();
    saveKinvs(); $('#kPayDialog').close(); render(); toast('입금을 기록했어요. 이제 세금계산서를 요청하세요.');
  };
  $('#kpClear').onclick = () => { delete kPayTarget.paid; saveKinvs(); $('#kPayDialog').close(); render(); };
  $('#kpClose').onclick = () => $('#kPayDialog').close();

  // ---------- 세금계산서 ----------
  let kTaxTarget = null;
  function openKTax(inv) {
    kTaxTarget = inv;
    inv.tax = inv.tax || {};
    $('#ktWrite').value = inv.tax.writeDate || (inv.paid && inv.paid.date) || inv.issueDate || today();
    $('#ktApproval').value = inv.tax.approvalNo || ''; $('#ktIssued').value = inv.tax.issuedAt || '';
    renderKTax(); $('#kTaxDialog').showModal();
  }
  function renderKTax() {
    const sh = K.taxInvoiceSheet({ ...kTaxTarget, tax: { ...kTaxTarget.tax, writeDate: $('#ktWrite').value } }, clientOf(kTaxTarget.clientId) || {});
    const cell = (label, v) => `<dt>${esc(label)}</dt><dd><button type="button" class="copy" data-copy="${esc(v)}">${esc(v === '' ? '—' : v)}</button></dd>`;
    const b = sh.buyer;
    const miss = ['bizNo', 'name', 'ceo', 'address', 'email'].filter((k) => !b[k]);
    $('#ktSheet').innerHTML = `<div class="prev"><b>${esc(sh.kind)} · ${esc(sh.receipt)}</b>
      <p class="hint">발급 기한: ${K.dotDate(sh.deadline)} (작성일자가 속한 달의 다음 달 10일)</p>
      ${miss.length ? alertsHtml([{ level: 'warn', msg: `고객사 정보가 비어 있어요: ${miss.map((k) => ({ bizNo: '사업자번호', name: '상호', ceo: '대표자', address: '주소', email: '이메일' }[k])).join(', ')}. 🏢 고객사에서 채워주세요.` }]) : ''}
      <dl>${cell('사업자번호', b.bizNo)}${cell('상호', b.name)}${cell('대표자', b.ceo)}${cell('주소', b.address)}${cell('업태', b.bizType)}${cell('종목', b.bizItem)}${cell('이메일', b.email)}${cell('작성일자', K.dotDate(sh.writeDate))}</dl>
      ${sh.items.map((x, i) => `<b>품목 ${i + 1}</b><dl>${cell('품목', x.name)}${cell('수량', String(x.qty))}${cell('단가', x.unit === '' ? '' : String(x.unit))}${cell('공급가액', String(x.supply))}${cell('세액', String(x.vat))}</dl>`).join('')}
      <dl>${cell('합계', String(sh.total))}${cell('비고', sh.memo)}</dl></div>`;
  }
  $('#ktWrite').addEventListener('change', renderKTax);
  $('#ktSheet').addEventListener('click', async (e) => {
    const v = e.target.dataset.copy; if (v == null) return;
    try { await navigator.clipboard.writeText(v); toast(`복사: ${v}`); } catch { toast('복사하지 못했어요'); }
  });
  $('#ktMail').onclick = () => {
    kTaxTarget.tax.writeDate = $('#ktWrite').value; saveKinvs();
    const inv = kTaxTarget;
    $('#kTaxDialog').close();
    openMail('세금계산서 발급 요청', K.drafts.taxRequest(inv, clientOf(inv.clientId) || {}, settings),
      `${settings.supCeo ? settings.supCeo + ' 대표님' : '공급자 대표님'}이 이 내용대로 홈택스에서 발급하면 됩니다. 승인번호를 받으면 🧾 화면에 적어주세요.`,
      () => { inv.tax.requestedAt = today(); saveKinvs(); });
  };
  $('#ktSave').onclick = () => {
    Object.assign(kTaxTarget.tax, { writeDate: $('#ktWrite').value, approvalNo: $('#ktApproval').value.trim(), issuedAt: $('#ktIssued').value || ($('#ktApproval').value.trim() ? today() : '') });
    saveKinvs(); $('#kTaxDialog').close(); render(); toast(kTaxTarget.tax.approvalNo ? '세금계산서 발급을 기록했어요' : '저장했어요');
  };
  $('#ktClose').onclick = () => $('#kTaxDialog').close();

  $('#main').addEventListener('click', (e) => {
    const el = e.target.closest('[data-k]'); if (!el) return;
    const inv = kinvs.find((i) => i.id === el.dataset.id);
    switch (el.dataset.k) {
      case 'clients': openClients(); break;
      case 'toggleDone': showKDone = !showKDone; render(); break;
      case 'edit': openKInv(inv); break;
      case 'print': printInvoice(inv, true); break;
      case 'printNoVat': printInvoice(inv, false); break;
      case 'mail': mailClient(inv); break;
      case 'pay': openKPay(inv); break;
      case 'tax': openKTax(inv); break;
    }
  });

  // ---------- 클릭 처리 ----------
  $('#main').addEventListener('click', (e) => {
    const el = e.target.closest('[data-act]'); if (!el) return;
    const b = items.find((x) => x.id === el.dataset.id);
    switch (el.dataset.act) {
      case 'edit': openBooking(b); break;
      case 'request': mailRequest(b); break;
      case 'invoice': openInvoice(b); break;
      case 'pay': mailPay(selected.has(b.id) && selected.size > 1 ? items.filter((x) => selected.has(x.id)) : [b]); break;
      case 'payBulk': {
        const list = items.filter((x) => selected.has(x.id) && B.stageOf(x) === 'invoiced');
        if (!list.length) { toast('함께 보낼 예약의 "묶기"를 체크하세요.'); break; }
        mailPay(list); break;
      }
      case 'select': if (el.checked) selected.add(b.id); else selected.delete(b.id); render(); break;
      case 'paid': openPaid(b); break;
      case 'toggleDone': showDone = !showDone; render(); break;
      case 'prevMonth': settleMonth = shiftMonth(settleMonth, -1); render(); break;
      case 'nextMonth': settleMonth = shiftMonth(settleMonth, 1); render(); break;
      case 'report': openReport(); break;
      case 'confirm': case 'dispute': case 'notice': mailSettle(el.dataset.act); break;
      case 'received': openReceived(); break;
      case 'importReport': importReportToLedger(); break;
    }
  });

  // ---------- 설정 ----------
  const S = { hotelName: '#sHotel', hotelContact: '#sHotelContact', hotelEmail: '#sHotelEmail', accountantName: '#sAccName', accountantEmail: '#sAccEmail',
    signature: '#sSign', rate: '#sRate', breakfast: '#sBreakfast', lunch: '#sLunch', dinner: '#sDinner',
    supName: '#sSupName', supBizNo: '#sSupBizNo', supCeo: '#sSupCeo', supEmail: '#sSupEmail', supAddress: '#sSupAddress', supPhone: '#sSupPhone',
    supBank: '#sSupBank', supAccount: '#sSupAccount', supHolder: '#sSupHolder', senderName: '#sSender' };
  $('#settingsBtn').onclick = () => {
    for (const [k, sel] of Object.entries(S)) $(sel).value = settings[k] ?? '';
    $('#sAccounts').value = (settings.accounts || []).join(', ');
    for (const tier of ['long', 'mid', 'std']) for (const rt of ['ADL', 'ATWN']) $(`#t${tier[0].toUpperCase() + tier.slice(1)}${rt}`).value = (settings.tariff[tier] || {})[rt] ?? '';
    $('#settingsDialog').showModal();
  };
  $('#settingsForm').addEventListener('submit', (e) => {
    e.preventDefault();
    for (const [k, sel] of Object.entries(S)) settings[k] = $(sel).value.trim();
    settings.rate = Number(settings.rate) || 20;
    for (const tier of ['long', 'mid', 'std']) {
      settings.tariff[tier] = {};
      for (const rt of ['ADL', 'ATWN']) { const v = $(`#t${tier[0].toUpperCase() + tier.slice(1)}${rt}`).value.trim(); settings.tariff[tier][rt] = v === '' ? '' : Number(v); }
    }
    settings.accounts = $('#sAccounts').value.split(/[,\s]+/).map((x) => x.replace(/\D/g, '')).filter((x) => x.length === 20);
    saveSettings(); $('#settingsDialog').close(); render(); toast('설정을 저장했어요');
  });
  $('#sClose').onclick = () => $('#settingsDialog').close();
  $('#backupBtn').onclick = () => {
    const blob = new Blob([JSON.stringify({ app: 'booking', version: 2, items, settle, settings, clients, kinvs }, null, 1)], { type: 'application/json' });
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = `예약장부-백업-${today()}.json`; a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  };
  $('#restoreBtn').onclick = () => $('#restoreFile').click();
  $('#restoreFile').addEventListener('change', async (e) => {
    const f = e.target.files && e.target.files[0]; if (!f) return;
    try {
      const d = JSON.parse(await f.text());
      if (d.app !== 'booking' || !Array.isArray(d.items)) throw new Error('예약 장부 백업 파일이 아니에요.');
      if (!confirm(`예약 ${d.items.length}건으로 지금 데이터를 바꿀까요?`)) return;
      items = d.items; settle = d.settle || {}; Object.assign(settings, d.settings || {});
      clients = d.clients || []; kinvs = d.kinvs || [];
      saveItems(); saveSettle(); saveSettings(); saveClients(); saveKinvs(); $('#settingsDialog').close(); render(); toast('백업을 불러왔어요');
    } catch (err) { toast(err.message || '불러오지 못했어요'); }
    e.target.value = '';
  });

  // ---------- 화면 ----------
  $$('.tab').forEach((t) => t.addEventListener('click', () => {
    view = t.dataset.view;
    $$('.tab').forEach((x) => x.classList.toggle('active', x === t));
    render();
  }));
  $('#addBtn').onclick = () => (view === 'krw' ? openKInv(null) : openBooking(null));

  function render() {
    $('#setupBanner').hidden = !!(settings.hotelEmail && settings.accountantEmail && settings.supName);
    $('#addBtn').hidden = view === 'settle';
    $('#addBtn').textContent = view === 'krw' ? '＋ 원화 인보이스' : '＋ 새 예약';
    if (view === 'bookings') renderBookings(); else if (view === 'krw') renderKrw(); else renderSettle();
  }
  render();

  if ('serviceWorker' in navigator && location.protocol !== 'file:') navigator.serviceWorker.register('sw.js').catch(() => {});
}
