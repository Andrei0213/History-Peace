// 실행: node tests/parser.test.js
const assert = require('assert');
const { classify, parseDate, extractTags } = require('../parser.js');

// 기준 시각: 2026-12-07(월) 10:00
const NOW = new Date(2026, 11, 7, 10, 0);
const fmt = (d) => `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()} ${d.getHours()}:${String(d.getMinutes()).padStart(2, '0')}`;

const cases = [
  ['내일 오후 3시 치과', 'schedule', '2026-12-8 15:00', '치과', false],
  ['오늘 저녁 7시반 운동', 'schedule', '2026-12-7 19:30', '운동', false],
  ['모레 오전 9시 30분 회의', 'schedule', '2026-12-9 9:30', '회의', false],
  ['다음주 금요일 팀 회식', 'schedule', '2026-12-18 0:00', '팀 회식', true],
  ['금요일 보고서 제출', 'schedule', '2026-12-11 0:00', '보고서 제출', true],
  ['12월 24일 저녁 6시 크리스마스 파티', 'schedule', '2026-12-24 18:00', '크리스마스 파티', false],
  ['3월 1일 여행', 'schedule', '2027-3-1 0:00', '여행', true],
  ['3시 회의', 'schedule', '2026-12-7 15:00', '회의', false],
  ['세 시에 전화하기', 'schedule', '2026-12-7 15:00', '전화하기', false],
  ['3일 후 택배 확인', 'schedule', '2026-12-10 0:00', '택배 확인', true],
  ['14:30 병원', 'schedule', '2026-12-7 14:30', '병원', false],
  ['일정 엄마 생신 선물 사기', 'schedule', null, '엄마 생신 선물 사기', true],
  ['아이디어 음성으로 쓰는 일기장 앱', 'idea', null, '음성으로 쓰는 일기장 앱'],
  ['생각: 출퇴근길 팟캐스트 요약', 'idea', null, '출퇴근길 팟캐스트 요약'],
  ['우유 계란 사과 사기', 'memo', null, '우유 계란 사과 사기'],
  ['메모 와이파이 비번 1234', 'memo', null, '와이파이 비번 1234'],
];

let pass = 0;
for (const [input, type, due, text, allDay] of cases) {
  const r = classify(input, NOW);
  try {
    assert.strictEqual(r.type, type, 'type');
    assert.strictEqual(r.text, text, 'text');
    if (due) assert.strictEqual(fmt(r.due), due, 'due');
    if (allDay !== undefined && r.due) assert.strictEqual(r.allDay, allDay, 'allDay');
    pass++;
  } catch (e) {
    console.error(`✗ "${input}" → ${JSON.stringify({ ...r, due: r.due && fmt(r.due) })} (${e.message})`);
  }
}
assert.deepStrictEqual(extractTags('회의 준비 #업무 #급함 #업무'), ['업무', '급함']);
console.log(`${pass}/${cases.length} 통과`);
if (pass !== cases.length) process.exit(1);
