import assert from 'node:assert/strict';
import test from 'node:test';
import { isAppPayment, paymentLabel, unpaidBlockReason } from '../src/lib/payment-state';

test('앱결제를 골랐어도 돈을 받기 전이면 결제완료로 표시하지 않는다', () => {
  for (const status of ['pending', 'confirmed', 'completed']) {
    const row = { status, payment_method: '앱결제' };
    assert.equal(paymentLabel({ ...row, payment_status: 'ready' }), '결제전');
    assert.equal(paymentLabel({ ...row, payment_status: null }), '결제전');
    assert.equal(paymentLabel({ ...row, payment_status: 'failed' }), '결제실패');
    assert.equal(paymentLabel({ ...row, payment_status: 'canceled' }), '결제취소');
    assert.equal(paymentLabel({ status, payment_method: '가상계좌', payment_status: 'waiting_deposit' }), '입금대기');
    assert.equal(paymentLabel({ ...row, payment_status: 'paid' }), '결제완료');
  }
  assert.equal(paymentLabel({ status: 'cancelled', payment_method: '카드', payment_status: 'canceled' }), '결제취소');
});

test('결제가 끝나 수단이 카드·간편결제로 바뀌어도 앱결제로 본다', () => {
  for (const payment_method of ['앱결제', '카드', '간편결제', '가상계좌']) assert.equal(isAppPayment({ payment_method }), true);
  for (const payment_method of ['후불결제', '현장결제', null]) assert.equal(isAppPayment({ payment_method }), false);
  assert.equal(paymentLabel({ status: 'confirmed', payment_method: '후불결제', payment_status: null }), '결제전');
});

test('결제 전 앱결제 예약은 확정할 수 없고, 결제완료·현장결제 예약은 확정할 수 있다', () => {
  for (const payment_status of ['ready', 'waiting_deposit', 'failed', 'canceled']) assert.ok(unpaidBlockReason({ payment_status }));
  for (const payment_status of ['paid', null, undefined]) assert.equal(unpaidBlockReason({ payment_status }), null);
});
