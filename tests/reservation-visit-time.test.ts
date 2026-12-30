import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { attachScheduleHistory, buildScheduleChangeContent } from '../src/lib/db/reservation-history';

const read = (path: string) => readFileSync(new URL(`../src/${path}`, import.meta.url), 'utf8');

test('일정 변경 안내는 방문일시를 한국 시간으로 적는다', () => {
  const text = buildScheduleChangeContent('마이닥치과', '2026-12-29T03:30:00+00:00', '2026-12-30T05:00:00.000Z');
  assert.match(text, /^마이닥치과의 방문일시가 2026년 12월 29일 오후 12:30에서 2026년 12월 30일 오후 2:00\(으\)로 변경되었습니다\.$/);
});

test('일정 변경 알림만 변경내역으로 묶고, 새 예약 알림은 고객 이름이 무엇이든 섞지 않는다', () => {
  const row = (id: string, title: string, content: string) => ({ id, title, content, link: '/partner/reservations/r1', created_at: `2026-12-2${id}T00:00:00Z` });
  const [reservation] = attachScheduleHistory([{ id: 'r1' }], [
    row('1', '예약 스케줄이 변경되었습니다', '예약일시가 바뀜'),
    row('2', '예약 스케줄이 변경되었습니다', '방문일시가 바뀜'),
    row('3', '새 예약이 들어왔습니다', '방문일시님이 스케줄치과에 예약을 신청했습니다.'),
  ]);
  assert.deepEqual(reservation.schedule_history.map((item) => item.id), ['2', '1']);
});

test('병원 화면은 방문일시를 보여 주고 일정 변경은 방문일시로 보낸다', () => {
  assert.match(read('app/partner/page.tsx'), /label="방문일시">.*formatVisit\(row\.visit_at\)/);
  assert.match(read('app/partner/reservations/[id]/page.tsx'), /JSON\.stringify\(\{ visitAt: nextSchedule \}\)/);
  for (const file of ['app/partner/reservations/[id]/page.tsx', 'app/partner/reservations/page.tsx']) {
    assert.doesNotMatch(read(file), /reservationAt:/);
  }
});
