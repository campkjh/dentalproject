import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync, readdirSync } from 'node:fs';
import { CANCEL_POLICY } from '../src/lib/cancel-policy';
import { customerCancelBlockReason, customerCancelState } from '../src/lib/reservation-cancel';
import { hideBlockReason } from '../src/lib/reservation-hide';

const now = new Date('2026-12-28T06:00:00Z');
const past = '2026-12-28T05:00:00Z';
const future = '2026-12-29T05:00:00Z';

test('진료가 끝난 예약은 고객이 취소(환불)할 수 없다', () => {
  for (const payment_status of ['paid', 'waiting_deposit', null]) {
    for (const visit_at of [past, future, null]) {
      assert.match(customerCancelBlockReason({ status: 'completed', payment_status, visit_at }, now) ?? '', /진료가 끝난/);
    }
  }
});

test('확정된 예약은 방문 전날까지만 고객이 취소할 수 있다(한국 날짜 기준)', () => {
  const block = (visit_at: string | null, at: string, payment_status: string | null = 'paid') =>
    customerCancelBlockReason({ status: 'confirmed', payment_status, visit_at }, new Date(at));
  // 방문 12/29 10:00(한국) = 01:00Z. 방문일이 시작되는 때는 12/28 15:00Z
  const visit = '2026-12-29T01:00:00+00:00';
  for (const payment of ['paid', 'waiting_deposit', null]) {
    assert.equal(block(visit, '2026-12-28T14:59:59Z', payment), null, '전날 밤 11:59');
    assert.match(block(visit, '2026-12-28T15:00:00Z', payment) ?? '', /방문 당일/, '당일 0:00');
    assert.match(block(visit, '2026-12-29T05:00:00Z', payment) ?? '', /방문 당일/, '당일 방문 시간 뒤');
    assert.match(block(visit, '2026-12-29T15:00:00Z', payment) ?? '', /고객센터/, '다음 날');
  }
  // 이른 아침 방문은 UTC 로는 전날이다. 한국 날짜로 판단해야 한다
  assert.equal(block('2026-12-28T23:30:00Z', '2026-12-28T14:00:00Z'), null);
  assert.match(block('2026-12-28T23:30:00Z', '2026-12-28T15:30:00Z') ?? '', /방문 당일/);
  // 해가 바뀌는 날
  assert.equal(block('2026-12-31T16:00:00Z', '2026-12-31T14:59:00Z'), null);
  assert.match(block('2026-12-31T16:00:00Z', '2026-12-31T15:00:00Z') ?? '', /방문 당일/);
  // 방문일시를 모르면 열어 주지 않는다
  for (const unknown of [null, '', 'x']) assert.match(block(unknown, '2026-12-28T00:00:00Z') ?? '', /병원에 문의/);
});

test('입금이 끝난 무통장 예약은 버튼 대신 고객센터 안내를 보여 준다', () => {
  const at = new Date('2026-12-28T06:00:00Z');
  for (const status of ['pending', 'confirmed']) {
    const vbank = { status, paymentMethod: '가상계좌', visitAt: '2026-12-30T05:00:00Z' };
    assert.match(customerCancelState({ ...vbank, paymentStatus: 'paid' }, at).reason ?? '', /환불 계좌/);
    assert.equal(customerCancelState({ ...vbank, paymentStatus: 'waiting_deposit' }, at).canCancel, true);
  }
});

test('화면의 취소 버튼은 서버와 같은 규칙을 쓴다', () => {
  const at = new Date('2026-12-28T06:00:00Z');
  assert.deepEqual(customerCancelState({ status: 'confirmed', paymentStatus: 'paid', visitAt: '2026-12-29T05:00:00Z' }, at), { canCancel: true, reason: null });
  assert.deepEqual(customerCancelState({ status: 'pending', paymentStatus: 'paid', visitAt: '2026-12-28T07:00:00Z' }, at), { canCancel: true, reason: null });
  const today = customerCancelState({ status: 'confirmed', paymentStatus: 'paid', visitAt: '2026-12-28T07:00:00Z' }, at);
  assert.equal(today.canCancel, false);
  assert.match(today.reason ?? '', /방문 당일/);
  for (const status of ['completed', 'cancelled']) assert.deepEqual(customerCancelState({ status }, at), { canCancel: false, reason: null });
  // 아직 취소할 수 있는 확정 예약은 지우기 전에 취소하라고, 그렇지 않으면 병원에 문의하라고 안내한다
  assert.match(hideBlockReason({ status: 'confirmed', visitAt: '2999-01-01T00:00:00Z' }) ?? '', /취소한 뒤/);
  assert.match(hideBlockReason({ status: 'confirmed' }) ?? '', /병원에 문의/);
  for (const status of ['pending', 'confirmed']) {
    // 방문 시간이 지난 결제 예약은 앱에서 취소할 수 없으니 '취소한 뒤 삭제'라고 하지 않는다
    const past = hideBlockReason({ status, paymentStatus: 'paid', visitAt: '2020-01-01T00:00:00Z' }) ?? '';
    assert.match(past, /고객센터/);
    assert.doesNotMatch(past, /취소한 뒤/);
  }
});

test('취소·환불 안내는 한 곳의 문구만 쓰고, 예전 기준이 남아 있지 않다', () => {
  const files = (dir: string): string[] => readdirSync(dir, { withFileTypes: true }).flatMap((entry) =>
    entry.isDirectory() ? files(`${dir}/${entry.name}`) : /\.tsx?$/.test(entry.name) ? [`${dir}/${entry.name}`] : []);
  const source = files('src').map((file) => [file, readFileSync(file, 'utf8')] as const);
  for (const [file, text] of source) assert.doesNotMatch(text, /3일 전까지|위약금 \d|예약금의 50%|취소 수수료/, file);
  const users = source.filter(([, text]) => text.includes("from '@/lib/cancel-policy'")).map(([file]) => file);
  assert.equal(users.length, 6, users.join());
  assert.match(CANCEL_POLICY.faq, /방문 전날까지.*전액 환불.*확정된 예약을 방문 당일/);
  // 약관이 실제 처리와 다른 말을 하지 않는다: 예약금·부분 환불은 없고, 쿠폰은 돌려준다
  const terms = readFileSync('src/app/terms/[id]/page.tsx', 'utf8');
  assert.doesNotMatch(terms, /시술비의 10~30%|부분 환불의 경우|쿠폰 재발급 불가/);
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

test('화면 전환 효과가 끝난 뒤 아래 고정 버튼이 화면에 붙어 있다', () => {
  // fill 이 both·forwards 면 transform 이 남아, 안쪽의 fixed 버튼(예약 취소하기·예약 확정하기)이 페이지 맨 아래로 밀려난다
  const css = readFileSync('src/app/globals.css', 'utf8');
  for (const name of ['page-enter', 'partner-route-detail-enter']) {
    const rule = css.match(new RegExp(`\\.${name} \\{([^}]*)\\}`))?.[1] ?? '';
    assert.match(rule, /animation: .* backwards;/, name);
  }
});

test('방문 당일 요청을 받은 병원은 확정된 예약도 취소할 수 있다', () => {
  const page = readFileSync('src/app/partner/reservations/[id]/page.tsx', 'utf8');
  assert.equal(page.match(/\{cancelButton\}/g)?.length, 3, '확인 대기·확정·방문 당일 완료 화면에 취소 버튼');
});
