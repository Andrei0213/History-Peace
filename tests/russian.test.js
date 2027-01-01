// 실행: node tests/russian.test.js
const assert = require('assert');
const C = require('../russian/core.js');
const t = (name, f) => { f(); console.log('✓ ' + name); };

t('강세 제거 후에도 й, ё 유지', () => assert.strictEqual(C.strip('минима́льный райо́н ещё'), 'минимальный район ещё'));
t('날짜 계산: 연말·윤년', () => { assert.strictEqual(C.addDays('2026-12-31', 1), '2027-01-01'); assert.strictEqual(C.addDays('2028-02-28', 1), '2028-02-29'); });
t('복습 간격: 맞으면 늘고 틀리면 1일', () => {
  let w = C.grade({}, true, '2027-01-01'); assert.deepStrictEqual([w.box, w.due], [0, '2027-01-02']);
  w = C.grade(w, true, '2027-01-02'); assert.deepStrictEqual([w.box, w.due], [1, '2027-01-05']);
  w = C.grade(w, false, '2027-01-05'); assert.deepStrictEqual([w.box, w.due], [0, '2027-01-06']);
  assert.strictEqual(C.grade({ box: 5 }, true, '2027-01-01').box, 5);
});
t('복습할 단어: 오늘까지, 오래된 것부터, 개수 제한', () => {
  const ws = [{ id: 1, due: '2027-01-03', box: 0 }, { id: 2, due: '2027-01-01', box: 1 }, { id: 3, due: '2027-01-02', box: 0 }];
  assert.deepStrictEqual(C.dueWords(ws, '2027-01-02').map((w) => w.id), [2, 3]);
  assert.strictEqual(C.dueWords(ws, '2027-01-09', 1).length, 1);
});
t('연속 일수', () => {
  assert.strictEqual(C.streak(['2026-12-31', '2027-01-01'], '2027-01-01'), 2);
  assert.strictEqual(C.streak(['2026-12-30', '2026-12-31'], '2027-01-01'), 2);
  assert.strictEqual(C.streak(['2026-12-30'], '2027-01-01'), 0);
});
t('단어 나누기: 강세·하이픈 유지, 합치면 원문', () => {
  const s = 'По-пре́жнему, 28 935 рубле́й.'; const k = C.tokens(s);
  assert.strictEqual(k.join(''), s); assert.ok(k.includes('По-пре́жнему') && k.includes('рубле́й'));
});
t('단어 ID: 강세·대소문자와 무관, 경로에 안전', () => { assert.strictEqual(C.wordId('Вы́рос'), C.wordId('вырос')); assert.match(C.wordId('на 6 %/a'), /^[a-z0-9]+$/); });
const news = { title_ru: 'Т', title_ko: '제', sentences: [1, 2, 3].map(() => ({ ru: 'а', ko: 'ㄱ' })), confidence: '높음' };
t('검색에 없는 출처는 버리고, 출처가 없으면 거절', () => {
  const found = [{ url: 'https://www.iz.ru/1/', title: 'A' }];
  const r = C.checkNews({ ...news, sources: [{ url: 'https://iz.ru/1' }, { url: 'https://fake.ru/2' }] }, found);
  assert.deepStrictEqual(r.sources, [{ url: 'https://www.iz.ru/1/', title: 'A' }]);
  assert.strictEqual(r.confidence, '중간', '매체 하나면 높음 불가');
  assert.throws(() => C.checkNews({ ...news, sources: [{ url: 'https://fake.ru/2' }] }, found), /no_source/);
  assert.throws(() => C.checkNews({ ...news, sources: [{ url: 'javascript:alert(1)' }] }, [{ url: 'javascript:alert(1)' }]), /no_source/);
});
t('문제 보기를 섞어도 정답 번호가 맞음', () => {
  const raw = { vocab: [1, 2, 3].map(() => ({ ru: 'а', ko: 'ㄱ' })), grammar: { explain: 'x' }, write: { ko: 'x' }, quiz: [1, 2].map(() => ({ q: 'q', right: 'R', wrong: ['a', 'b', 'R', 'c'] })) };
  for (let i = 0; i < 50; i++) for (const q of C.checkStudy(raw).quiz) { assert.strictEqual(q.options[q.answer], 'R'); assert.strictEqual(q.options.length, 4); }
  assert.throws(() => C.checkStudy({ ...raw, quiz: [] }), /bad_study/);
});
t('앞뒤 설명이 붙은 JSON 읽기', () => assert.deepStrictEqual(C.readJson('네:\n```json\n{"a":1}\n```'), { a: 1 }));
