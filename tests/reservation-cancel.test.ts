import assert from 'node:assert/strict';
import test from 'node:test';
import { customerCancelBlockReason } from '../src/lib/reservation-cancel';

const now = new Date('2026-12-28T06:00:00Z');
const past = '2026-12-28T05:00:00Z';
const future = '2026-12-29T05:00:00Z';

test('확정되거나 진료가 끝난 예약은 고객이 취소(환불)할 수 없다', () => {
  for (const payment_status of ['paid', 'waiting_deposit', null]) {
    for (const visit_at of [past, future, null]) {
      assert.match(customerCancelBlockReason({ status: 'confirmed', payment_status, visit_at }, now) ?? '', /병원에 문의/);
      assert.match(customerCancelBlockReason({ status: 'completed', payment_status, visit_at }, now) ?? '', /진료가 끝난/);
    }
  }
});

test('병원이 확정하지 않았어도 결제한 예약은 방문 시간이 지나면 고객이 취소할 수 없다', () => {
  assert.match(customerCancelBlockReason({ status: 'pending', payment_status: 'paid', visit_at: past }, now) ?? '', /고객센터/);
  assert.match(customerCancelBlockReason({ status: 'pending', payment_status: 'paid', visit_at: now.toISOString() }, now) ?? '', /고객센터/);
});

test('확인 중인 예약과 결제를 끝내지 않은 예약은 지금처럼 취소할 수 있다', () => {
  assert.equal(customerCancelBlockReason({ status: 'pending', payment_status: 'paid', visit_at: future }, now), null);
  assert.equal(customerCancelBlockReason({ status: 'pending', payment_status: 'paid', visit_at: null }, now), null);
  assert.equal(customerCancelBlockReason({ status: 'pending', payment_status: null, visit_at: past }, now), null);
  assert.equal(customerCancelBlockReason({ status: 'pending', payment_status: 'waiting_deposit', visit_at: past }, now), null);
  assert.equal(customerCancelBlockReason({ status: 'cancelled', payment_status: 'canceled', visit_at: past }, now), null);
});

test('결제창을 여는 사이 병원이 먼저 확정했어도, 결제하지 않은 앱결제 예약은 자동 취소된다', () => {
  for (const payment_status of ['ready', 'failed']) {
    assert.equal(customerCancelBlockReason({ status: 'confirmed', payment_status, visit_at: future }, now), null);
    assert.match(customerCancelBlockReason({ status: 'completed', payment_status, visit_at: past }, now) ?? '', /진료가 끝난/);
  }
});
