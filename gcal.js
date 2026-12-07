/* Google 캘린더 연동
 * - 순수 함수(buildEvent, templateUrl, eventToFields): 브라우저와 Node 테스트 양쪽에서 사용
 * - GCalClient: 브라우저 전용. Google Identity Services(OAuth 토큰)로 로그인 후 Calendar API 호출
 *   서버 없이 브라우저에서 바로 구글 캘린더에 일정을 넣고, 알림은 구글 캘린더 앱이 보내줍니다.
 */
(function (root) {
  const pad = (n) => String(n).padStart(2, '0');

  function localISO(d) {
    const off = -d.getTimezoneOffset();
    const sign = off >= 0 ? '+' : '-';
    const a = Math.abs(off);
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}:00${sign}${pad(Math.floor(a / 60))}:${pad(a % 60)}`;
  }
  const ymd = (d, sep = '-') => `${d.getFullYear()}${sep}${pad(d.getMonth() + 1)}${sep}${pad(d.getDate())}`;
  const compact = (d) => `${ymd(d, '')}T${pad(d.getHours())}${pad(d.getMinutes())}00`;
  const plusDays = (d, n) => { const x = new Date(d); x.setDate(x.getDate() + n); return x; };
  const plusHours = (d, n) => new Date(d.getTime() + n * 3600000);
  const cleanText = (t) => t.replace(/#([\p{L}\p{N}_]+)/gu, '').replace(/\s+/g, ' ').trim() || t;

  // 앱 일정 → Google Calendar 이벤트
  function buildEvent(item, opts = {}) {
    const tz = opts.timeZone || 'Asia/Seoul';
    const due = new Date(item.due);
    const summary = (item.done ? '✓ ' : '') + cleanText(item.text);
    const tags = (item.tags || []).map((t) => '#' + t).join(' ');
    const ev = {
      summary,
      description: [item.text !== summary ? item.text : '', tags, '— 한마디 노트에서 추가'].filter(Boolean).join('\n'),
      extendedProperties: { private: { hanmadiId: item.id } },
    };
    if (item.allDay) {
      ev.start = { date: ymd(due) };
      ev.end = { date: ymd(plusDays(due, 1)) };
      ev.reminders = { useDefault: true };
    } else {
      ev.start = { dateTime: localISO(due), timeZone: tz };
      ev.end = { dateTime: localISO(plusHours(due, 1)), timeZone: tz };
      const m = opts.remindMinutes;
      ev.reminders = m == null || m < 0
        ? { useDefault: true }
        : { useDefault: false, overrides: [{ method: 'popup', minutes: m }] };
    }
    return ev;
  }

  // 로그인 없이 쓰는 "구글 캘린더에 추가" 링크 (내용이 채워진 새 일정 화면이 열림)
  function templateUrl(item, tz = 'Asia/Seoul') {
    const due = new Date(item.due);
    const dates = item.allDay
      ? `${ymd(due, '')}/${ymd(plusDays(due, 1), '')}`
      : `${compact(due)}/${compact(plusHours(due, 1))}`;
    const p = new URLSearchParams({
      action: 'TEMPLATE',
      text: cleanText(item.text),
      dates,
      ctz: tz,
      details: '한마디 노트에서 추가' + ((item.tags || []).length ? '\n' + item.tags.map((t) => '#' + t).join(' ') : ''),
    });
    return 'https://calendar.google.com/calendar/render?' + p.toString();
  }

  // Google Calendar 이벤트 → 앱 일정 필드
  function eventToFields(ev) {
    if (ev.start && ev.start.date) {
      const [y, m, d] = ev.start.date.split('-').map(Number);
      return { text: ev.summary || '(제목 없음)', due: new Date(y, m - 1, d).toISOString(), allDay: true };
    }
    return { text: ev.summary || '(제목 없음)', due: new Date(ev.start.dateTime).toISOString(), allDay: false };
  }

  const pure = { buildEvent, templateUrl, eventToFields, localISO };
  if (typeof module !== 'undefined' && module.exports) { module.exports = pure; return; }

  // ---------------- 브라우저 클라이언트 ----------------
  const SCOPE = 'https://www.googleapis.com/auth/calendar.events';
  const API = 'https://www.googleapis.com/calendar/v3/calendars/primary/events';
  const TOKEN_KEY = 'hanmadi.gtoken.v1';
  let clientId = '';
  let tokenClient = null;
  let token = null, exp = 0;
  let pending = null;
  let gisPromise = null;

  try { const t = JSON.parse(localStorage.getItem(TOKEN_KEY)); if (t) { token = t.token; exp = t.exp; } } catch {}

  function loadGis() {
    if (root.google && root.google.accounts && root.google.accounts.oauth2) return Promise.resolve();
    if (!gisPromise) {
      gisPromise = new Promise((resolve, reject) => {
        const s = document.createElement('script');
        s.src = 'https://accounts.google.com/gsi/client';
        s.async = true;
        s.onload = resolve;
        s.onerror = () => { gisPromise = null; reject(new Error('Google 로그인 스크립트를 불러오지 못했어요.')); };
        document.head.appendChild(s);
      });
    }
    return gisPromise;
  }

  // 클라이언트 ID가 정해지면 미리 스크립트를 불러둡니다 (로그인 팝업이 차단되지 않도록)
  async function setup(id) {
    clientId = (id || '').trim();
    tokenClient = null;
    if (!clientId) return;
    await loadGis();
    tokenClient = root.google.accounts.oauth2.initTokenClient({
      client_id: clientId,
      scope: SCOPE,
      callback: (r) => {
        const p = pending; pending = null;
        if (r.error) { p && p.reject(new Error(r.error_description || r.error)); return; }
        token = r.access_token;
        exp = Date.now() + Number(r.expires_in || 3600) * 1000;
        localStorage.setItem(TOKEN_KEY, JSON.stringify({ token, exp }));
        localStorage.setItem('hanmadi.gconsented', '1');
        p && p.resolve();
      },
      error_callback: (e) => {
        const p = pending; pending = null;
        p && p.reject(new Error(e && e.type === 'popup_closed' ? '로그인 창이 닫혔어요.' : '로그인 창을 열 수 없어요. 팝업 차단을 확인해주세요.'));
      },
    });
  }

  const hasToken = () => !!token && Date.now() < exp - 60000;

  // 반드시 버튼 클릭 같은 사용자 동작 안에서 호출하세요
  function connect() {
    if (!clientId) return Promise.reject(new Error('설정에서 Google OAuth 클라이언트 ID를 먼저 입력해주세요.'));
    if (!tokenClient) return Promise.reject(new Error('Google 로그인 준비 중이에요. 잠시 후 다시 눌러주세요.'));
    return new Promise((resolve, reject) => {
      pending = { resolve, reject };
      tokenClient.requestAccessToken({ prompt: localStorage.getItem('hanmadi.gconsented') ? '' : 'consent' });
    });
  }

  function disconnect() {
    if (token && root.google && root.google.accounts) { try { root.google.accounts.oauth2.revoke(token, () => {}); } catch {} }
    token = null; exp = 0;
    localStorage.removeItem(TOKEN_KEY);
    localStorage.removeItem('hanmadi.gconsented');
  }

  async function api(method, path, body) {
    if (!hasToken()) { const e = new Error('로그인이 필요해요.'); e.status = 401; throw e; }
    const res = await fetch(API + path, {
      method,
      headers: Object.assign({ Authorization: 'Bearer ' + token }, body ? { 'Content-Type': 'application/json' } : {}),
      body: body ? JSON.stringify(body) : undefined,
    });
    if (res.status === 401) { token = null; localStorage.removeItem(TOKEN_KEY); }
    if (!res.ok) {
      const e = new Error('Google 캘린더 오류 (' + res.status + ')');
      e.status = res.status;
      throw e;
    }
    return res.status === 204 ? null : res.json();
  }

  const insert = (ev) => api('POST', '', ev);
  const patch = (id, ev) => api('PATCH', '/' + encodeURIComponent(id), ev);
  const del = (id) => api('DELETE', '/' + encodeURIComponent(id)).catch((e) => { if (e.status === 404 || e.status === 410) return null; throw e; });
  async function list(timeMin, timeMax) {
    const q = new URLSearchParams({
      timeMin: timeMin.toISOString(), timeMax: timeMax.toISOString(),
      singleEvents: 'true', orderBy: 'startTime', maxResults: '250',
    });
    const r = await api('GET', '?' + q.toString());
    return (r && r.items) || [];
  }

  root.GCal = Object.assign({}, pure, {
    setup, connect, disconnect, hasToken, insert, patch, del, list,
    get clientId() { return clientId; },
  });
})(typeof window !== 'undefined' ? window : globalThis);
