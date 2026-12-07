/* 한마디 노트 — 메모 · 일정 · 아이디어 + 음성 입력 + 소리내어 읽기 */
(function () {
  const { classify, extractTags } = window.MemoParser;
  const STORE_KEY = 'hanmadi.items.v1';
  const SETTINGS_KEY = 'hanmadi.settings.v1';
  const TYPE_LABEL = { memo: '메모', schedule: '일정', idea: '아이디어' };
  const TYPE_ICON = { memo: '📝', schedule: '📅', idea: '💡' };
  const TYPE_RO = { memo: '메모로', schedule: '일정으로', idea: '아이디어로' };

  const $ = (s) => document.querySelector(s);
  const $$ = (s) => Array.from(document.querySelectorAll(s));

  // ---------- 저장소 ----------
  let items = load(STORE_KEY, []);
  const settings = Object.assign(
    {
      rate: 1, voice: '', remindBefore: 10, speakReminder: true,
      gcalClientId: (window.HANMADI_CONFIG && window.HANMADI_CONFIG.googleClientId) || '',
      gcalAuto: true, gcalPull: true, gcalDeleteQueue: [],
    },
    load(SETTINGS_KEY, {})
  );
  function load(key, fallback) {
    try { return JSON.parse(localStorage.getItem(key)) ?? fallback; } catch { return fallback; }
  }
  function save() { localStorage.setItem(STORE_KEY, JSON.stringify(items)); }
  function saveSettings() { localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings)); }
  const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);

  // ---------- 상태 ----------
  let view = 'home';
  let pickType = 'auto';
  let query = '';
  let editingId = null;

  // ---------- 날짜 표시 ----------
  const DAY = ['일', '월', '화', '수', '목', '금', '토'];
  function dayStart(d) { const x = new Date(d); x.setHours(0, 0, 0, 0); return x; }
  function dayDiff(d) { return Math.round((dayStart(d) - dayStart(new Date())) / 86400000); }
  function fmtDay(d) {
    const diff = dayDiff(d);
    const names = { '-1': '어제', 0: '오늘', 1: '내일', 2: '모레' };
    const base = `${d.getMonth() + 1}월 ${d.getDate()}일 (${DAY[d.getDay()]})`;
    return names[diff] ? `${names[diff]} · ${base}` : base;
  }
  function fmtTime(d) {
    const h = d.getHours(), m = d.getMinutes();
    const ampm = h < 12 ? '오전' : '오후';
    const hh = h % 12 === 0 ? 12 : h % 12;
    return `${ampm} ${hh}시${m ? ' ' + m + '분' : ''}`;
  }
  function fmtWhen(item) {
    if (!item.due) return '날짜 미정';
    const d = new Date(item.due);
    return item.allDay ? fmtDay(d) : `${fmtDay(d)} ${fmtTime(d)}`;
  }
  function fmtAgo(ts) {
    const s = (Date.now() - ts) / 1000;
    if (s < 60) return '방금';
    if (s < 3600) return `${Math.floor(s / 60)}분 전`;
    if (s < 86400) return `${Math.floor(s / 3600)}시간 전`;
    const d = new Date(ts);
    return `${d.getMonth() + 1}/${d.getDate()}`;
  }
  // 읽어줄 때 쓰는 자연스러운 문장
  function spokenWhen(item) {
    if (!item.due) return '';
    const d = new Date(item.due);
    const diff = dayDiff(d);
    const names = { 0: '오늘', 1: '내일', 2: '모레' };
    const dayText = names[diff] ?? `${d.getMonth() + 1}월 ${d.getDate()}일 ${DAY[d.getDay()]}요일`;
    return item.allDay ? dayText : `${dayText} ${fmtTime(d)}`;
  }

  // ---------- 추가 / 수정 ----------
  function addFromText(raw) {
    const text = raw.trim();
    if (!text) return;
    const now = new Date();
    let r = classify(text, now);
    if (pickType !== 'auto' && pickType !== r.type) {
      if (pickType === 'schedule') {
        const forced = classify('일정 ' + text, now);
        r = forced;
      } else {
        r = { type: pickType, text };
      }
    }
    const item = {
      id: uid(),
      type: r.type,
      text: r.text,
      due: r.due ? r.due.toISOString() : null,
      allDay: r.allDay ?? true,
      done: false,
      pinned: false,
      tags: extractTags(r.text),
      createdAt: Date.now(),
      updatedAt: Date.now(),
      notified: false,
    };
    items.unshift(item);
    save();
    const msg = item.type === 'schedule'
      ? `📅 일정 저장 · ${fmtWhen(item)}`
      : `${TYPE_ICON[item.type]} ${TYPE_LABEL[item.type]} 저장됨`;
    toast(msg);
    if (view !== 'home' && view !== item.type) setView(item.type); else render();
    if (item.type === 'schedule') syncItem(item);
  }

  function update(id, patch) {
    const it = items.find((x) => x.id === id);
    if (!it) return;
    Object.assign(it, patch, { updatedAt: Date.now() });
    if ('text' in patch) it.tags = extractTags(it.text);
    save(); render();
    if (['type', 'text', 'due', 'allDay', 'done'].some((k) => k in patch)) syncItem(it);
  }
  function remove(id) {
    const idx = items.findIndex((x) => x.id === id);
    if (idx < 0) return;
    const [removed] = items.splice(idx, 1);
    save(); render();
    if (removed.gcalId) queueDelete(removed.gcalId);
    toast('삭제했어요 · 되돌리기', () => {
      if (removed.gcalId) { removed.gcalId = null; removed.source = undefined; }
      items.splice(idx, 0, removed); save(); render();
      if (removed.type === 'schedule') syncItem(removed);
    });
  }

  // ---------- 렌더링 ----------
  function matches(it) {
    if (!query) return true;
    const q = query.toLowerCase();
    return it.text.toLowerCase().includes(q) || it.tags.some((t) => ('#' + t).toLowerCase().includes(q));
  }
  const byDue = (a, b) => (a.due ? new Date(a.due) : Infinity) - (b.due ? new Date(b.due) : Infinity);
  const byNew = (a, b) => (b.pinned - a.pinned) || (b.createdAt - a.createdAt);

  function render() {
    const list = $('#list');
    list.innerHTML = '';
    const visible = items.filter(matches);
    const sections = [];

    if (view === 'home') {
      const today = visible.filter((i) => i.type === 'schedule' && i.due && dayDiff(new Date(i.due)) === 0).sort(byDue);
      const overdue = visible.filter((i) => i.type === 'schedule' && !i.done && i.due && new Date(i.due) < dayStart(new Date())).sort(byDue);
      const upcoming = visible.filter((i) => i.type === 'schedule' && !i.done && i.due && dayDiff(new Date(i.due)) > 0 && dayDiff(new Date(i.due)) <= 7).sort(byDue);
      const pinned = visible.filter((i) => i.pinned && i.type !== 'schedule').sort(byNew);
      const recent = visible.filter((i) => i.type !== 'schedule' && !i.pinned).sort(byNew).slice(0, 5);
      if (overdue.length) sections.push(['⚠️ 지난 일정 (미완료)', overdue]);
      sections.push(['오늘 일정', today, today.length ? readAll(today, '오늘 일정') : null]);
      if (upcoming.length) sections.push(['다가오는 7일', upcoming]);
      if (pinned.length) sections.push(['📌 고정', pinned]);
      if (recent.length) sections.push(['최근 메모 · 아이디어', recent]);
      if (!items.length) return showEmpty(list, '👋', '아래 입력창에 적거나 🎤를 눌러 말해보세요.<br>"내일 오후 3시 치과"처럼 말하면 일정으로 저장돼요.');
    } else if (view === 'schedule') {
      const sched = visible.filter((i) => i.type === 'schedule');
      const groups = new Map();
      const todo = sched.filter((i) => !i.done).sort(byDue);
      for (const it of todo) {
        const key = it.due ? fmtDay(new Date(it.due)) : '날짜 미정';
        if (!groups.has(key)) groups.set(key, []);
        groups.get(key).push(it);
      }
      for (const [k, v] of groups) sections.push([k, v]);
      const done = sched.filter((i) => i.done).sort(byDue).reverse();
      if (done.length) sections.push(['✅ 완료', done]);
      if (!sched.length) return showEmpty(list, '📅', query ? '검색 결과가 없어요.' : '일정이 없어요.<br>"다음주 금요일 저녁 7시 동창회"처럼 입력해보세요.');
    } else {
      const arr = visible.filter((i) => i.type === view).sort(byNew);
      if (!arr.length) {
        return showEmpty(list, TYPE_ICON[view], query ? '검색 결과가 없어요.'
          : view === 'idea' ? '떠오른 생각을 "아이디어 ..."로 시작해서 말해보세요.' : '메모가 없어요.');
      }
      const extra = view === 'idea'
        ? [['🎲 랜덤으로 하나 듣기', () => { const it = arr[Math.floor(Math.random() * arr.length)]; speakItem(it); }],
           ['🔊 전부 듣기', readAll(arr, '아이디어')]]
        : [['🔊 전부 듣기', readAll(arr, '메모')]];
      sections.push([`${TYPE_LABEL[view]} ${arr.length}개`, arr, extra]);
    }

    for (const [title, arr, action] of sections) {
      const h = document.createElement('div');
      h.className = 'section-title';
      h.innerHTML = `<span>${esc(title)}</span>`;
      const acts = Array.isArray(action) ? action : action ? [['🔊 듣기', action]] : [];
      if (acts.length) {
        const box = document.createElement('span');
        for (const [label, fn] of acts) {
          const b = document.createElement('button');
          b.textContent = label; b.onclick = fn; box.appendChild(b);
        }
        h.appendChild(box);
      }
      list.appendChild(h);
      if (!arr.length) {
        const e = document.createElement('div');
        e.className = 'empty'; e.style.padding = '12px'; e.textContent = '오늘은 일정이 없어요.';
        list.appendChild(e);
      }
      for (const it of arr) list.appendChild(card(it));
    }
  }

  function showEmpty(list, icon, html) {
    list.innerHTML = `<div class="empty"><span class="big">${icon}</span>${html}</div>`;
  }

  function card(it) {
    const el = document.createElement('article');
    const overdue = it.type === 'schedule' && !it.done && it.due && new Date(it.due) < new Date() && !(it.allDay && dayDiff(new Date(it.due)) === 0);
    el.className = `card ${it.type}${it.done ? ' done' : ''}${overdue ? ' overdue' : ''}`;
    const textHtml = esc(it.text).replace(/#([\p{L}\p{N}_]+)/gu, '<span class="tag">#$1</span>');
    const meta = [];
    if (it.type === 'schedule') meta.push(`<span class="when">${esc(fmtWhen(it))}</span>`);
    if (view === 'home' && it.type !== 'schedule') meta.push(`${TYPE_ICON[it.type]} ${TYPE_LABEL[it.type]}`);
    if (it.source === 'gcal') meta.push('<span class="badge-g">구글 캘린더</span>');
    else if (it.gcalId) meta.push('<span class="badge-g" title="구글 캘린더에 저장됨">☁️ 동기화됨</span>');
    else if (it.gcalPending) meta.push('☁️ 대기');
    if (it.pinned) meta.push('📌');
    meta.push(fmtAgo(it.createdAt));
    el.innerHTML = `
      ${it.type === 'schedule' ? `<button class="check-btn" aria-label="완료">${it.done ? '✓' : ''}</button>` : ''}
      <div class="body"><div class="text">${textHtml}</div><div class="meta">${meta.join(' · ')}</div></div>
      <div class="actions">
        <button data-act="speak" title="읽어주기" aria-label="읽어주기">🔊</button>
        <button data-act="pin" title="고정" aria-label="고정">${it.pinned ? '📍' : '📌'}</button>
        ${it.type === 'schedule' && it.due && !it.gcalId ? '<button data-act="gcal" title="구글 캘린더에 추가" aria-label="구글 캘린더에 추가">📆</button>' : ''}
      </div>`;
    const chk = el.querySelector('.check-btn');
    if (chk) chk.onclick = () => update(it.id, { done: !it.done });
    el.querySelector('.body').onclick = () => openEdit(it.id);
    el.querySelector('[data-act=speak]').onclick = () => speakItem(it);
    el.querySelector('[data-act=pin]').onclick = () => update(it.id, { pinned: !it.pinned });
    const g = el.querySelector('[data-act=gcal]');
    if (g) g.onclick = () => {
      if (isLinked()) { it.gcalPending = true; save(); ensureTokenThenSync(); }
      else window.open(GCal.templateUrl(it, TZ), '_blank', 'noopener');
    };
    return el;
  }

  function esc(s) {
    return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }

  function setView(v) {
    view = v;
    $$('.tab').forEach((t) => t.classList.toggle('active', t.dataset.view === v));
    render();
  }

  // ---------- 소리 내어 읽기 (TTS) ----------
  const synth = window.speechSynthesis;
  let voices = [];
  function loadVoices() {
    if (!synth) return;
    voices = synth.getVoices().filter((v) => v.lang && v.lang.toLowerCase().startsWith('ko'));
    const sel = $('#voice');
    sel.innerHTML = '<option value="">기본 한국어 목소리</option>' +
      voices.map((v) => `<option value="${esc(v.name)}">${esc(v.name)}</option>`).join('');
    sel.value = settings.voice;
  }
  function speak(texts, onEnd) {
    if (!synth) { toast('이 브라우저는 읽어주기를 지원하지 않아요.'); return; }
    synth.cancel();
    const arr = Array.isArray(texts) ? texts : [texts];
    const btn = $('#briefBtn');
    arr.forEach((t, i) => {
      const u = new SpeechSynthesisUtterance(t);
      u.lang = 'ko-KR';
      u.rate = settings.rate;
      const v = voices.find((x) => x.name === settings.voice) || voices[0];
      if (v) u.voice = v;
      if (i === 0) u.onstart = () => btn.classList.add('speaking');
      if (i === arr.length - 1) u.onend = u.onerror = () => { btn.classList.remove('speaking'); onEnd && onEnd(); };
      synth.speak(u);
    });
  }
  function stripTags(t) { return t.replace(/#([\p{L}\p{N}_]+)/gu, '$1'); }
  function itemSentence(it) {
    const body = stripTags(it.text);
    if (it.type === 'schedule') return `${spokenWhen(it) || '날짜 미정'}, ${body}${it.done ? ', 완료됨' : ''}.`;
    return body + '.';
  }
  function speakItem(it) { speak(itemSentence(it)); }
  function readAll(arr, label) {
    return () => speak([`${label} ${arr.length}개를 읽어드릴게요.`, ...arr.map((it, i) => `${i + 1}번. ${itemSentence(it)}`)]);
  }
  function briefing() {
    if (synth && synth.speaking) { synth.cancel(); $('#briefBtn').classList.remove('speaking'); return; }
    const now = new Date();
    const h = now.getHours();
    const hello = h < 11 ? '좋은 아침이에요.' : h < 18 ? '안녕하세요.' : '오늘 하루 수고 많으셨어요.';
    const lines = [`${hello} ${now.getMonth() + 1}월 ${now.getDate()}일 ${DAY[now.getDay()]}요일입니다.`];
    const today = items.filter((i) => i.type === 'schedule' && !i.done && i.due && dayDiff(new Date(i.due)) === 0).sort(byDue);
    const tomorrow = items.filter((i) => i.type === 'schedule' && !i.done && i.due && dayDiff(new Date(i.due)) === 1).sort(byDue);
    const overdue = items.filter((i) => i.type === 'schedule' && !i.done && i.due && new Date(i.due) < dayStart(now));
    if (today.length) {
      lines.push(`오늘 남은 일정은 ${today.length}개예요.`);
      today.forEach((it) => lines.push(`${it.allDay ? '' : fmtTime(new Date(it.due)) + ', '}${stripTags(it.text)}.`));
    } else lines.push('오늘은 남은 일정이 없어요.');
    if (overdue.length) lines.push(`아직 완료하지 않은 지난 일정이 ${overdue.length}개 있어요.`);
    if (tomorrow.length) lines.push(`내일은 ${tomorrow.map((i) => stripTags(i.text)).join(', ')} 일정이 있어요.`);
    const ideas = items.filter((i) => i.type === 'idea').sort(byNew);
    if (ideas.length) {
      const pick = ideas[Math.floor(Math.random() * Math.min(ideas.length, 10))];
      lines.push(`그리고 예전에 적어둔 아이디어 하나 다시 볼까요? ${stripTags(pick.text)}.`);
    }
    speak(lines);
  }

  // ---------- 음성 입력 (STT) ----------
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  let rec = null, listening = false, baseText = '';
  function toggleMic() {
    if (!SR) {
      toast('이 브라우저는 음성 입력을 지원하지 않아요. 크롬/사파리를 써보세요. (키보드의 🎤 받아쓰기도 가능해요)');
      return;
    }
    if (listening) { rec.stop(); return; }
    rec = new SR();
    rec.lang = 'ko-KR';
    rec.interimResults = true;
    rec.continuous = false;
    const input = $('#input');
    baseText = input.value ? input.value.trimEnd() + ' ' : '';
    rec.onstart = () => { listening = true; $('#micBtn').classList.add('listening'); input.placeholder = '듣고 있어요… 말씀하세요'; };
    rec.onresult = (e) => {
      let text = '';
      for (let i = 0; i < e.results.length; i++) text += e.results[i][0].transcript;
      input.value = baseText + text;
      autoGrow(); updatePreview();
    };
    rec.onerror = (e) => {
      if (e.error === 'not-allowed' || e.error === 'service-not-allowed') toast('마이크 권한을 허용해주세요. (https 주소에서만 동작해요)');
      else if (e.error === 'no-speech') toast('소리가 들리지 않았어요. 다시 눌러 말해보세요.');
    };
    rec.onend = () => {
      listening = false; $('#micBtn').classList.remove('listening');
      input.placeholder = '말하거나 적어보세요. 예) 내일 오후 3시 치과';
    };
    rec.start();
  }

  // ---------- 입력창 ----------
  function autoGrow() {
    const t = $('#input');
    t.style.height = 'auto';
    t.style.height = Math.min(t.scrollHeight, 140) + 'px';
  }
  function updatePreview() {
    const p = $('#preview');
    const v = $('#input').value.trim();
    if (!v) { p.hidden = true; return; }
    let r = classify(v, new Date());
    if (pickType !== 'auto') r = pickType === 'schedule' ? classify('일정 ' + v, new Date()) : { type: pickType, text: v };
    let html = `${TYPE_ICON[r.type]} <b>${TYPE_RO[r.type]}</b> 저장`;
    if (r.type === 'schedule') {
      const fake = { due: r.due && r.due.toISOString(), allDay: r.allDay };
      html += ` · <b>${esc(fmtWhen(fake))}</b> · ${esc(r.text)}`;
    }
    p.innerHTML = html; p.hidden = false;
  }

  // ---------- 편집 ----------
  function pad(n) { return String(n).padStart(2, '0'); }
  function openEdit(id) {
    const it = items.find((x) => x.id === id);
    if (!it) return;
    editingId = id;
    $('#editType').value = it.type;
    $('#editText').value = it.text;
    if (it.due) {
      const d = new Date(it.due);
      $('#editDate').value = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
      $('#editTime').value = it.allDay ? '' : `${pad(d.getHours())}:${pad(d.getMinutes())}`;
    } else { $('#editDate').value = ''; $('#editTime').value = ''; }
    toggleDueFields();
    $('#editDialog').showModal();
  }
  function toggleDueFields() { $('#editDueWrap').style.display = $('#editType').value === 'schedule' ? 'flex' : 'none'; }
  $('#editType').onchange = toggleDueFields;
  $('#editDialog').addEventListener('close', () => {
    if ($('#editDialog').returnValue !== 'save' || !editingId) return;
    const type = $('#editType').value;
    const text = $('#editText').value.trim();
    if (!text) return;
    const patch = { type, text };
    if (type === 'schedule') {
      const date = $('#editDate').value, time = $('#editTime').value;
      if (date) {
        const [y, m, d] = date.split('-').map(Number);
        const dt = new Date(y, m - 1, d);
        if (time) { const [hh, mm] = time.split(':').map(Number); dt.setHours(hh, mm); }
        patch.due = dt.toISOString(); patch.allDay = !time; patch.notified = false;
      } else { patch.due = null; patch.allDay = true; }
    }
    update(editingId, patch);
    editingId = null;
    if (isLinked() && !GCal.hasToken() && pendingCount()) ensureTokenThenSync();
  });
  $('#editDelete').onclick = () => { const id = editingId; editingId = null; $('#editDialog').close(); remove(id); };

  // ---------- 알림 ----------
  function checkReminders() {
    if (settings.remindBefore < 0) return;
    const now = Date.now();
    for (const it of items) {
      if (it.type !== 'schedule' || it.done || it.notified || !it.due || it.allDay) continue;
      if (it.gcalId) continue; // 구글 캘린더가 알림을 보냄 (중복 방지)
      const due = new Date(it.due).getTime();
      const at = due - settings.remindBefore * 60000;
      if (now >= at && now < due + 30 * 60000) {
        it.notified = true; save();
        const mins = Math.round((due - now) / 60000);
        const when = mins > 0 ? `${mins}분 후` : '지금';
        const msg = `${when}: ${stripTags(it.text)}`;
        toast('⏰ ' + msg);
        if ('Notification' in window && Notification.permission === 'granted') {
          try { new Notification('한마디 노트 일정 알림', { body: msg, icon: 'icon.svg', tag: it.id }); } catch {}
        }
        if (settings.speakReminder) speak(`일정 알림입니다. ${when}, ${stripTags(it.text)}.`);
      }
    }
  }
  function askNotifyPermission() {
    if ('Notification' in window && Notification.permission === 'default') Notification.requestPermission();
  }


  // ---------- Google 캘린더 동기화 ----------
  const TZ = Intl.DateTimeFormat().resolvedOptions().timeZone || 'Asia/Seoul';
  const isLinked = () => !!settings.gcalClientId && !!localStorage.getItem('hanmadi.gconsented');
  const pendingCount = () => items.filter((i) => i.gcalPending).length + settings.gcalDeleteQueue.length;
  let syncing = false;

  function eventFor(it) {
    const ev = GCal.buildEvent(it, { timeZone: TZ, remindMinutes: settings.remindBefore });
    // 구글에서 가져온 일정은 원래 설명·알림을 건드리지 않고 제목/시간만 고침
    return it.source === 'gcal' ? { summary: ev.summary, start: ev.start, end: ev.end } : ev;
  }

  async function syncItem(it) {
    if (!isLinked()) return;
    if (!settings.gcalAuto && !it.gcalId && !it.gcalPending) return;
    const wants = it.type === 'schedule' && !!it.due;
    if (!wants && !it.gcalId) { it.gcalPending = false; save(); return; }
    if (!GCal.hasToken()) { it.gcalPending = true; save(); refreshSyncUi(); render(); return; }
    try {
      if (wants) {
        if (it.gcalId) {
          try { await GCal.patch(it.gcalId, eventFor(it)); }
          catch (e) { if (e.status === 404 || e.status === 410) it.gcalId = null; else throw e; }
        }
        if (!it.gcalId) { const r = await GCal.insert(eventFor(it)); it.gcalId = r.id; it.source = undefined; }
      } else {
        await GCal.del(it.gcalId); it.gcalId = null; it.source = undefined;
      }
      it.gcalPending = false;
    } catch (e) {
      it.gcalPending = true;
      if (e.status !== 401) toast('구글 캘린더 동기화 실패: ' + e.message);
    }
    save(); refreshSyncUi(); render();
  }

  function queueDelete(eventId) {
    settings.gcalDeleteQueue.push(eventId); saveSettings();
    if (GCal.hasToken()) flush(); else refreshSyncUi();
  }

  async function flush() {
    if (!GCal.hasToken() || syncing) return;
    syncing = true;
    try {
      for (const id of [...settings.gcalDeleteQueue]) {
        try { await GCal.del(id); settings.gcalDeleteQueue = settings.gcalDeleteQueue.filter((x) => x !== id); saveSettings(); }
        catch (e) { if (e.status === 401) break; }
      }
      for (const it of items.filter((i) => i.gcalPending)) await syncItem(it);
    } finally { syncing = false; refreshSyncUi(); }
  }

  // 구글 캘린더 → 앱 (어제부터 30일)
  async function pull() {
    if (!settings.gcalPull || !GCal.hasToken()) return 0;
    const from = dayStart(new Date()); from.setDate(from.getDate() - 1);
    const to = new Date(from); to.setDate(to.getDate() + 31);
    let evs;
    try { evs = await GCal.list(from, to); }
    catch (e) { if (e.status !== 401) toast('구글 캘린더를 읽지 못했어요: ' + e.message); refreshSyncUi(); return 0; }
    const seen = new Set();
    let added = 0;
    for (const ev of evs) {
      if (ev.status === 'cancelled' || !ev.start) continue;
      seen.add(ev.id);
      const ownId = ev.extendedProperties && ev.extendedProperties.private && ev.extendedProperties.private.hanmadiId;
      const it = items.find((i) => i.gcalId === ev.id) || (ownId && items.find((i) => i.id === ownId));
      const f = GCal.eventToFields(ev);
      if (it) {
        if (!it.gcalId) it.gcalId = ev.id;
        // 구글 캘린더에서 시간을 옮기거나 제목을 바꿨으면 앱에도 반영
        if (!it.gcalPending && Date.parse(ev.updated || 0) > it.updatedAt + 5000) {
          const built = eventFor(it);
          if (f.due !== it.due || f.allDay !== it.allDay) { it.due = f.due; it.allDay = f.allDay; it.notified = false; }
          if (ev.summary && ev.summary !== built.summary) {
            it.done = ev.summary.startsWith('✓ ');
            it.text = ev.summary.replace(/^✓ /, ''); it.tags = extractTags(it.text);
          }
          it.updatedAt = Date.parse(ev.updated);
        }
        continue;
      }
      if (ownId) continue; // 앱에서 지운 일정
      items.push({
        id: uid(), type: 'schedule', text: f.text.replace(/^✓ /, ''), due: f.due, allDay: f.allDay,
        done: f.text.startsWith('✓ '), pinned: false, tags: extractTags(f.text),
        createdAt: Date.now(), updatedAt: Date.parse(ev.updated || 0) || Date.now(),
        notified: false, source: 'gcal', gcalId: ev.id,
      });
      added++;
    }
    // 구글 캘린더에서 지워진 일정은 앱에서도 정리
    items = items.filter((i) => !(i.gcalId && !i.gcalPending && !seen.has(i.gcalId) && i.due &&
      new Date(i.due) >= from && new Date(i.due) < to));
    save(); render(); refreshSyncUi();
    return added;
  }

  // 버튼 클릭 등 사용자 동작 안에서 호출 (로그인 팝업이 막히지 않도록)
  function ensureTokenThenSync(showResult) {
    const go = () => flush().then(pull).then((n) => {
      if (showResult) toast(n ? `구글 캘린더에서 ${n}개 일정을 가져왔어요.` : '구글 캘린더와 동기화했어요.');
    });
    if (GCal.hasToken()) return go();
    return GCal.connect().then(() => { refreshSyncUi(); return go(); })
      .catch((e) => { toast(e.message); refreshSyncUi(); });
  }

  function refreshSyncUi() {
    const btn = $('#syncBtn');
    const linked = isLinked();
    const n = pendingCount();
    btn.hidden = !linked;
    btn.classList.toggle('pending', linked && (n > 0 || !GCal.hasToken()));
    btn.textContent = !GCal.hasToken() ? (n ? `☁️ 다시 연결 · ${n}` : '☁️ 다시 연결') : n ? `☁️ 대기 ${n}` : '☁️';
    const st = $('#gcalStatus');
    if (!st) return;
    if (!settings.gcalClientId) { st.textContent = '클라이언트 ID를 입력하면 연결할 수 있어요.'; st.className = 'status'; }
    else if (!linked) { st.textContent = '아직 연결되지 않았어요.'; st.className = 'status warn'; }
    else if (!GCal.hasToken()) { st.textContent = '연결됨 · 로그인 만료 (다시 연결을 눌러주세요)'; st.className = 'status warn'; }
    else { st.textContent = n ? `연결됨 · 보낼 항목 ${n}개 대기 중` : '✓ 연결됨 · 동기화 완료'; st.className = 'status ok'; }
    $('#gcalSyncNow').disabled = $('#gcalPushAll').disabled = $('#gcalDisconnect').disabled = !linked;
  }

  $('#gcalClientId').onchange = (e) => {
    settings.gcalClientId = e.target.value.trim(); saveSettings();
    GCal.setup(settings.gcalClientId).catch((err) => toast(err.message)).finally(refreshSyncUi);
  };
  $('#gcalAuto').onchange = (e) => { settings.gcalAuto = e.target.checked; saveSettings(); };
  $('#gcalPull').onchange = (e) => {
    settings.gcalPull = e.target.checked; saveSettings();
    if (!settings.gcalPull) { items = items.filter((i) => i.source !== 'gcal'); save(); render(); }
  };
  $('#gcalConnect').onclick = () => {
    GCal.connect().then(() => { toast('구글 캘린더에 연결됐어요.'); refreshSyncUi(); return flush().then(pull); })
      .catch((e) => toast(e.message));
  };
  $('#gcalSyncNow').onclick = () => ensureTokenThenSync(true);
  $('#gcalPushAll').onclick = () => {
    const targets = items.filter((i) => i.type === 'schedule' && i.due && !i.gcalId && !i.done);
    targets.forEach((i) => (i.gcalPending = true)); save();
    toast(`${targets.length}개 일정을 구글 캘린더로 보낼게요.`);
    ensureTokenThenSync();
  };
  $('#gcalDisconnect').onclick = () => {
    GCal.disconnect();
    items = items.filter((i) => i.source !== 'gcal');
    items.forEach((i) => { i.gcalPending = false; });
    settings.gcalDeleteQueue = []; saveSettings(); save(); render(); refreshSyncUi();
    toast('구글 캘린더 연결을 해제했어요. (이미 들어간 일정은 구글 캘린더에 남아 있어요)');
  };
  $('#syncBtn').onclick = () => ensureTokenThenSync(true);

  // ---------- 토스트 ----------
  let toastTimer;
  function toast(msg, onClick) {
    const t = $('#toast');
    t.textContent = msg; t.hidden = false;
    t.style.cursor = onClick ? 'pointer' : 'default';
    t.onclick = onClick ? () => { onClick(); t.hidden = true; } : null;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { t.hidden = true; }, onClick ? 5000 : 2600);
  }

  // ---------- 설정 / 백업 ----------
  function openSettings() {
    $('#rate').value = settings.rate; $('#rateOut').textContent = settings.rate + 'x';
    $('#remindBefore').value = String(settings.remindBefore);
    $('#speakReminder').checked = settings.speakReminder;
    $('#gcalClientId').value = settings.gcalClientId;
    $('#gcalAuto').checked = settings.gcalAuto;
    $('#gcalPull').checked = settings.gcalPull;
    refreshSyncUi();
    loadVoices();
    $('#settingsDialog').showModal();
  }
  $('#rate').oninput = (e) => { settings.rate = Number(e.target.value); $('#rateOut').textContent = settings.rate + 'x'; saveSettings(); };
  $('#voice').onchange = (e) => { settings.voice = e.target.value; saveSettings(); speak('이 목소리로 읽어드릴게요.'); };
  $('#remindBefore').onchange = (e) => { settings.remindBefore = Number(e.target.value); saveSettings(); if (settings.remindBefore >= 0) askNotifyPermission(); };
  $('#speakReminder').onchange = (e) => { settings.speakReminder = e.target.checked; saveSettings(); };
  $('#exportBtn').onclick = () => {
    const blob = new Blob([JSON.stringify({ app: 'hanmadi-note', version: 1, items }, null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    const d = new Date();
    a.href = URL.createObjectURL(blob);
    a.download = `hanmadi-backup-${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}.json`;
    a.click(); URL.revokeObjectURL(a.href);
  };
  $('#importBtn').onclick = () => $('#importFile').click();
  $('#importFile').onchange = async (e) => {
    const f = e.target.files[0]; if (!f) return;
    try {
      const data = JSON.parse(await f.text());
      const incoming = Array.isArray(data) ? data : data.items;
      if (!Array.isArray(incoming)) throw new Error();
      const known = new Set(items.map((i) => i.id));
      const added = incoming.filter((i) => i && i.id && i.text && !known.has(i.id));
      items = [...added, ...items]; save(); render();
      toast(`${added.length}개 항목을 불러왔어요.`);
    } catch { toast('백업 파일을 읽을 수 없어요.'); }
    e.target.value = '';
  };

  // ---------- 이벤트 연결 ----------
  $$('.tab').forEach((t) => (t.onclick = () => setView(t.dataset.view)));
  $$('.type').forEach((b) => (b.onclick = () => {
    pickType = b.dataset.type;
    $$('.type').forEach((x) => x.classList.toggle('active', x === b));
    updatePreview();
  }));
  $('#search').oninput = (e) => { query = e.target.value.trim(); render(); };
  $('#composeForm').onsubmit = (e) => {
    e.preventDefault();
    if (listening) rec.stop();
    addFromText($('#input').value);
    $('#input').value = ''; autoGrow(); updatePreview();
    if (isLinked() && !GCal.hasToken() && pendingCount()) ensureTokenThenSync();
  };
  $('#input').addEventListener('input', () => { autoGrow(); updatePreview(); });
  $('#input').addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); $('#composeForm').requestSubmit(); }
  });
  $('#micBtn').onclick = toggleMic;
  $('#briefBtn').onclick = briefing;
  $('#settingsBtn').onclick = openSettings;
  if (synth) { loadVoices(); synth.onvoiceschanged = loadVoices; }

  // 홈 화면 바로가기(?action=voice)로 열면 바로 음성 입력
  const params = new URLSearchParams(location.search);
  if (params.get('action') === 'voice') setTimeout(toggleMic, 400);
  if (params.get('view')) setView(params.get('view'));

  render();
  refreshSyncUi();
  if (settings.gcalClientId) {
    GCal.setup(settings.gcalClientId)
      .then(() => { if (GCal.hasToken()) return flush().then(pull); })
      .catch(() => {})
      .finally(refreshSyncUi);
  }
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && GCal.hasToken()) flush().then(pull);
  });
  checkReminders();
  setInterval(checkReminders, 20000);
  setInterval(render, 60000); // "방금/분 전" 갱신
  document.addEventListener('click', askNotifyPermission, { once: true });

  if ('serviceWorker' in navigator && location.protocol !== 'file:') {
    navigator.serviceWorker.register('sw.js').catch(() => {});
  }
})();
