import assert from 'node:assert/strict';
import * as nodeModule from 'node:module';
import test, { beforeEach } from 'node:test';
import { state, type Row } from './fixtures/route-stubs';

/**
 * 예약 취소와 후기 API 를 실제로 불러 규칙이 지켜지는지 본다.
 * DB·로그인·알림은 fixtures/route-stubs 로 바꾸고, 토스는 fetch 를 가로챈다(바깥으로 나가는 요청은 없다).
 */
const stubs = new URL('./fixtures/route-stubs.ts', import.meta.url).href;
const STUBBED = new Set(['@/lib/supabase/server', '@/lib/owned-hospital', '@/lib/db/reservation-status', '@/lib/realtime/server', '@/lib/push/delivery', '@/lib/identity']);
// 설치된 @types/node 에는 아직 registerHooks 가 없다
type Resolve = (specifier: string, context: unknown, next: (specifier: string, context: unknown) => unknown) => unknown;
const { registerHooks } = nodeModule as unknown as { registerHooks: (hooks: { resolve: Resolve }) => void };
registerHooks({
  resolve: (specifier, context, next) => (STUBBED.has(specifier) ? { url: stubs, shortCircuit: true } : next(specifier, context)),
});
const toss = { status: 'DONE', refunds: 0, fails: false };

const HOSPITAL = '22222222-2222-4222-8222-222222222222';
const PRODUCT = '33333333-3333-4333-8333-333333333333';
const ID = '11111111-1111-4111-8111-111111111111';
const HOUR = 3600_000;
/** 한국 날짜로 오늘에서 며칠 뒤 낮 12시 */
const koreanNoon = (days: number) => {
  const today = new Date(Date.now() + 9 * HOUR).toISOString().slice(0, 10);
  return new Date(new Date(`${today}T12:00:00+09:00`).getTime() + days * 24 * HOUR).toISOString();
};

process.env.TOSS_SECRET_KEY = 'test_dummy';
globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
  const url = String(input);
  assert.match(url, /^https:\/\/api\.tosspayments\.com\/v1\/payments\//, '토스 말고는 부르지 않는다');
  if (init?.method === 'POST') {
    if (toss.fails) return Response.json({ code: 'FAILED', message: '잠시 후 다시' }, { status: 500 });
    toss.refunds += 1;
    toss.status = 'CANCELED';
    return Response.json({ status: 'CANCELED' });
  }
  if (toss.status === 'NONE') return Response.json({ code: 'NOT_FOUND_PAYMENT' }, { status: 404 });
  return Response.json({ status: toss.status, paymentKey: 'pk', orderId: 'order', totalAmount: 200, method: '카드', approvedAt: '2026-12-30T00:00:00Z' });
}) as typeof fetch;

beforeEach(() => {
  Object.assign(state, { user: 'customer', manager: false, notices: [], reviews: 0 });
  Object.assign(toss, { status: 'DONE', refunds: 0, fails: false });
  state.row = {
    id: ID, user_id: 'customer', hospital_id: HOSPITAL, product_id: PRODUCT, status: 'confirmed', visit_at: koreanNoon(1), amount: 200,
    order_id: 'order', payment_status: 'paid', payment_key: 'pk', payment_method: '카드',
  };
});

const cancel = async (extra: Row = {}) => {
  const { PATCH } = await import('../src/app/api/reservations/[id]/route');
  const request = new Request('http://test', { method: 'PATCH', body: JSON.stringify({ status: 'cancelled', ...extra }) });
  const response = await PATCH(request as never, { params: Promise.resolve({ id: ID }) });
  return { status: response.status, body: (await response.json()) as { code?: string; error?: string } };
};

test('방문 전날까지는 확정된 예약도 고객이 취소하면 한 번 전액 환불되고 병원에 알린다', async () => {
  assert.equal((await cancel()).status, 200);
  assert.equal(toss.refunds, 1);
  assert.equal(state.row.status, 'cancelled');
  assert.equal(state.row.payment_status, 'canceled');
  assert.match(String(state.notices.find((n) => n.user_id === 'owner')?.content), /방문 예정이던 시간/);
});

test('방문 당일과 그 뒤에는 고객이 취소하거나 환불받을 수 없고, 병원은 당일에도 취소할 수 있다', async () => {
  for (const days of [0, -1]) {
    state.row.visit_at = koreanNoon(days);
    assert.equal((await cancel()).status, 409);
  }
  state.row.status = 'completed';
  assert.equal((await cancel()).status, 409);
  assert.equal(toss.refunds, 0);
  assert.equal(state.row.payment_status, 'paid');

  // 방문 시간이 지나 자동으로 완료된 뒤라도 병원은 당일 취소를 받아 줄 수 있다
  state.row.visit_at = koreanNoon(0);
  Object.assign(state, { user: 'owner', manager: true });
  assert.equal((await cancel({ cancelReason: '고객 요청' })).status, 200);
  assert.equal(toss.refunds, 1);
  assert.equal(state.row.status, 'cancelled');
});

test('환불에 실패하면 예약도 취소되지 않는다', async () => {
  toss.fails = true;
  assert.equal((await cancel()).status, 400);
  assert.equal(state.row.status, 'confirmed');
  assert.equal(state.row.payment_status, 'paid');
});

test('다른 고객의 예약은 취소할 수 없다', async () => {
  state.user = 'stranger';
  assert.equal((await cancel()).status, 403);
  assert.equal(toss.refunds, 0);
});

test('결제창을 닫아 보내는 자동 취소는 결제를 마친 예약을 건드리지 않는다', async () => {
  for (const status of ['pending', 'confirmed']) {
    state.row.status = status;
    assert.deepEqual(await cancel({ onlyIfUnpaid: true }).then((r) => [r.status, r.body.code]), [409, 'ALREADY_PAID']);
    assert.equal(state.row.status, status);
  }
  // 토스에서는 결제됐는데 예약에 아직 적히지 않은 순간 — 환불하지 않고 결제됨으로 적는다
  Object.assign(state.row, { status: 'pending', payment_status: 'ready', payment_key: null });
  assert.deepEqual(await cancel({ onlyIfUnpaid: true }).then((r) => [r.status, r.body.code]), [409, 'ALREADY_PAID']);
  assert.equal(state.row.status, 'pending');
  assert.equal(state.row.payment_status, 'paid');
  assert.equal(toss.refunds, 0);
});

test('정말 결제하지 않은 예약은 자동 취소된다', async () => {
  Object.assign(state.row, { status: 'pending', payment_status: 'ready', payment_key: null });
  toss.status = 'NONE';
  assert.equal((await cancel({ onlyIfUnpaid: true })).status, 200);
  assert.equal(state.row.status, 'cancelled');
  assert.equal(toss.refunds, 0);
});

test('후기와 포인트는 방문을 마친 결제 예약에만 준다', async () => {
  const { POST } = await import('../src/app/api/reviews/route');
  const write = async () => {
    const response = await POST(new Request('http://test', {
      method: 'POST',
      body: JSON.stringify({ hospitalId: HOSPITAL, productId: PRODUCT, reservationId: ID, rating: 5, content: '친절하고 꼼꼼하게 설명해 주셔서 편하게 진료받았어요. '.repeat(3) }),
    }) as never);
    return { status: response.status, error: ((await response.json()) as { error?: string }).error };
  };
  const early = await write();
  assert.equal(early.status, 400);
  assert.match(early.error ?? '', /방문까지 마친/);
  assert.equal(state.reviews, 0);
  state.row.status = 'completed';
  assert.ok((await write()).status < 300);
  assert.equal(state.reviews, 1);
});
