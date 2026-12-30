import assert from 'node:assert/strict';
import test from 'node:test';
import { isReviewableReservation } from '../src/lib/review-eligible';

const now = new Date('2026-12-28T06:00:00Z');
const review = (status: string, payment_status: string | null, visit_at: string | null) => isReviewableReservation({ status, payment_status, visit_at }, now);

test('방문하기 전에는 확정·결제한 예약이라도 후기를 쓸 수 없다', () => {
  assert.equal(review('confirmed', 'paid', '2026-12-30T01:00:00Z'), false);
  assert.equal(review('confirmed', 'paid', null), false);
  assert.equal(review('confirmed', 'paid', '2026-12-28T05:59:00Z'), true, '방문 시간이 지나 곧 완료될 예약');
});

test('결제하고 진료를 마친 예약만 후기를 쓸 수 있다', () => {
  assert.equal(review('completed', 'paid', null), true);
  for (const payment of [null, 'ready', 'canceled', 'waiting_deposit']) assert.equal(review('completed', payment, '2026-12-01T00:00:00Z'), false);
  for (const status of ['pending', 'cancelled']) assert.equal(review(status, 'paid', '2026-12-01T00:00:00Z'), false);
});
