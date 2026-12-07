// 실행: TZ=Asia/Seoul node tests/gcal.test.js
process.env.TZ = process.env.TZ || 'Asia/Seoul';
const assert = require('assert');
const { buildEvent, templateUrl, eventToFields } = require('../gcal.js');

const timed = { id: 'a1', text: '치과 정기검진 #건강', tags: ['건강'], due: new Date(2026, 11, 8, 15, 0).toISOString(), allDay: false, done: false };
const allDay = { id: 'a2', text: '팀 회식', tags: [], due: new Date(2026, 11, 18).toISOString(), allDay: true, done: false };

let ev = buildEvent(timed, { timeZone: 'Asia/Seoul', remindMinutes: 10 });
assert.strictEqual(ev.summary, '치과 정기검진');
assert.strictEqual(ev.start.dateTime, '2026-12-08T15:00:00+09:00');
assert.strictEqual(ev.end.dateTime, '2026-12-08T16:00:00+09:00');
assert.deepStrictEqual(ev.reminders, { useDefault: false, overrides: [{ method: 'popup', minutes: 10 }] });
assert.strictEqual(ev.extendedProperties.private.hanmadiId, 'a1');
assert.match(ev.description, /#건강/);

assert.strictEqual(buildEvent({ ...timed, done: true }).summary, '✓ 치과 정기검진');
assert.deepStrictEqual(buildEvent(timed, { remindMinutes: -1 }).reminders, { useDefault: true });

ev = buildEvent(allDay);
assert.deepStrictEqual(ev.start, { date: '2026-12-18' });
assert.deepStrictEqual(ev.end, { date: '2026-12-19' });

let u = new URL(templateUrl(timed));
assert.strictEqual(u.searchParams.get('action'), 'TEMPLATE');
assert.strictEqual(u.searchParams.get('text'), '치과 정기검진');
assert.strictEqual(u.searchParams.get('dates'), '20261208T150000/20261208T160000');
assert.strictEqual(u.searchParams.get('ctz'), 'Asia/Seoul');
u = new URL(templateUrl(allDay));
assert.strictEqual(u.searchParams.get('dates'), '20261218/20261219');

let f = eventToFields({ summary: '동창회', start: { dateTime: '2026-12-20T19:00:00+09:00' } });
assert.strictEqual(f.allDay, false);
assert.strictEqual(new Date(f.due).getHours(), 19);
f = eventToFields({ summary: '연차', start: { date: '2026-12-24' } });
assert.strictEqual(f.allDay, true);
assert.strictEqual(new Date(f.due).getDate(), 24);

console.log('gcal 테스트 모두 통과');
