import assert from 'node:assert/strict';
import * as nodeModule from 'node:module';
import test, { beforeEach, mock } from 'node:test';
import { state, type Row } from './fixtures/route-stubs';

/**
 * 예약 취소와 후기 API 를 실제로 불러 규칙이 지켜지는지 본다.
 * DB·로그인·알림은 fixtures/route-stubs 로 바꾸고, 토스는 fetch 를 가로챈다(바깥으로 나가는 요청은 없다).
 */
const stubs = new URL('./fixtures/route-stubs.ts', import.meta.url).href;
const STUBBED = new Set(['@/lib/supabase/server', '@/lib/owned-hospital', '@/lib/db/reservation-status', '@/lib/realtime/server', '@/lib/push/delivery', '@/lib/identity', 'next/server']);
// 설치된 @types/node 에는 아직 registerHooks 가 없다
type Resolve = (specifier: string, context: { parentURL?: string }, next: (specifier: string, context: unknown) => unknown) => unknown;
const { registerHooks } = nodeModule as unknown as { registerHooks: (hooks: { resolve: Resolve }) => void };
registerHooks({
  resolve: (specifier, context, next) => (STUBBED.has(specifier) && context.parentURL !== stubs ? { url: stubs, shortCircuit: true } : next(specifier, context)),
});
const toss = {
  status: 'DONE', refunds: 0, fails: false, limited: false,
  /** 여러 결제가 필요한 테스트: 결제 키마다 따로 둔다 */
  payments: {} as Record<string, { status: string; orderId: string; totalAmount: number }>,
  /** 이 금액부터 한도에 막힌다 */
  limitFrom: 0,
  asked: [] as string[],
  /** 토스가 취소를 처리하는 사이에 벌어지는 일 */
  during: null as null | (() => Promise<void>),
};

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
  const key = /payments\/(?!orders\/)([^/]+)/.exec(url)?.[1];
  const own = key ? toss.payments[key] : undefined;
  if (own) {
    if (init?.method !== 'POST') return Response.json({ ...own, paymentKey: key, method: '카드' });
    toss.asked.push(key!);
    if (own.totalAmount >= toss.limitFrom) return Response.json({ code: 'EXCEED_CANCEL_LIMIT', message: '취소 한도 금액을 초과 하였습니다.' }, { status: 403 });
    own.status = 'CANCELED';
    return Response.json({ status: 'CANCELED' });
  }
  if (key && key !== 'pk') return Response.json({ code: 'NOT_FOUND_PAYMENT' }, { status: 404 });
  if (init?.method === 'POST') {
    if (toss.fails) return Response.json({ code: 'FAILED', message: '잠시 후 다시' }, { status: 500 });
    if (toss.limited && toss.status !== 'CANCELED') await toss.during?.();
    if (toss.limited && toss.status !== 'CANCELED') return Response.json({ code: 'EXCEED_CANCEL_LIMIT', message: '취소 한도 금액을 초과 하였습니다.' }, { status: 403 });
    if (toss.status === 'CANCELED') return Response.json({ code: 'ALREADY_CANCELED_PAYMENT', message: '이미 취소된 결제 입니다.' }, { status: 400 });
    toss.refunds += 1;
    toss.status = 'CANCELED';
    await toss.during?.();
    return Response.json({ status: 'CANCELED' });
  }
  if (toss.status === 'NONE') return Response.json({ code: 'NOT_FOUND_PAYMENT' }, { status: 404 });
  return Response.json({ status: toss.status, paymentKey: 'pk', orderId: 'order', totalAmount: 200, method: '카드', approvedAt: '2026-12-30T00:00:00Z' });
}) as typeof fetch;

beforeEach(() => {
  Object.assign(state, { user: 'customer', manager: false, isAdmin: false, admins: ['admin-1', 'admin-2'], noticeFails: false, notices: [], reviews: 0, more: [] });
  Object.assign(toss, { status: 'DONE', refunds: 0, fails: false, limited: false, payments: {}, limitFrom: 0, asked: [], during: null });
  state.row = {
    id: ID, user_id: 'customer', hospital_id: HOSPITAL, product_id: PRODUCT, status: 'confirmed', visit_at: koreanNoon(1), amount: 200,
    order_id: 'order', payment_status: 'paid', payment_key: 'pk', payment_method: '카드', hospital: { name: '테스트병원' },
  };
});

const cancel = async (extra: Row = {}) => {
  const { PATCH } = await import('../src/app/api/reservations/[id]/route');
  const request = new Request('http://test', { method: 'PATCH', body: JSON.stringify({ status: 'cancelled', ...extra }) });
  const response = await PATCH(request as never, { params: Promise.resolve({ id: ID }) });
  return { status: response.status, body: (await response.json()) as { code?: string; error?: string; refundPending?: boolean } };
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

const to = (user: string) => state.notices.filter((n) => n.user_id === user);
/** 정기 작업을 그 시각에 실제로 부른다 */
const cron = async (now: string) => {
  const { GET } = await import('../src/app/api/cron/reservations/route');
  process.env.CRON_SECRET = 'test_dummy';
  mock.timers.enable({ apis: ['Date'], now: Date.parse(now) });
  try {
    const response = await GET(new Request('http://test', { headers: { authorization: 'Bearer test_dummy' } }) as never);
    const { retried, refundChecks } = await response.json();
    return { retried, checked: refundChecks };
  } finally {
    mock.timers.reset();
  }
};
const webhook = async () => {
  const { POST } = await import('../src/app/api/payments/webhook/route');
  return POST(new Request('http://test', { method: 'POST', body: JSON.stringify({ data: { orderId: 'order' } }) }) as never);
};
/** 방금 취소한 예약을 다음 30분 정각에 처리한다 */
const nextHalfHour = () => new Date(Math.ceil((Date.now() + 1) / 1800_000) * 1800_000).toISOString();

test('토스 취소 한도에 막혀도 예약은 바로 취소되고, 남은 환불은 고객·병원·관리자에게 알린다', async () => {
  toss.limited = true;
  const { status, body } = await cancel();
  assert.deepEqual([status, body.refundPending], [200, true]);
  assert.deepEqual([state.row.status, state.row.payment_status], ['cancelled', 'paid']);
  assert.equal(toss.refunds, 0);
  assert.match(String(to('customer')[0].content), /환불은 조금 더 걸릴 수 있어요/);
  assert.match(String(to('owner')[0].content), /방문 예정이던 시간/);
  for (const admin of ['admin-1', 'admin-2']) {
    assert.equal(to(admin).length, 1);
    assert.match(String(to(admin)[0].content), /^테스트병원 200원[\s\S]*취소액 입금[\s\S]*토스 주문번호: order$/);
    assert.equal(to(admin)[0].link, '/admin/payments?q=PAY-11111111');
    assert.match(String(to(admin)[0].id), /^[0-9a-f]{8}-[0-9a-f]{4}-5[0-9a-f]{3}-8[0-9a-f]{3}-[0-9a-f]{12}$/);
  }
});

test('병원이 취소해도 같고, 병원이 적은 사유가 고객에게 전달된다', async () => {
  toss.limited = true;
  Object.assign(state, { user: 'owner', manager: true });
  assert.deepEqual(await cancel({ cancelReason: '병원 휴진' }).then((r) => [r.status, r.body.refundPending]), [200, true]);
  assert.equal(state.row.cancel_reason, '병원 휴진');
  assert.match(String(to('customer')[0].content), /사유: 병원 휴진/);
});

test('토스에서는 결제됐는데 예약에 적히지 않았던 돈도 한도에 막히면 받은 것으로 적어 둔다', async () => {
  toss.limited = true;
  Object.assign(state.row, { status: 'pending', payment_status: 'ready', payment_key: null, payment_method: '앱결제' });
  assert.equal((await cancel()).body.refundPending, true);
  assert.deepEqual(
    [state.row.status, state.row.payment_status, state.row.payment_key, state.row.payment_method, Boolean(state.row.paid_at)],
    ['cancelled', 'paid', 'pk', '카드', true]
  );
});

test('알림을 보내지 못해도 취소는 된다', async () => {
  Object.assign(toss, { limited: true });
  state.noticeFails = true;
  assert.equal((await cancel()).status, 200);
  assert.equal(state.row.status, 'cancelled');
});

test('한도가 아닌 실패나 입금 전 가상계좌는 예약을 취소하지 않는다', async () => {
  toss.fails = true;
  assert.equal((await cancel()).status, 400);
  Object.assign(toss, { fails: false, limited: true });
  Object.assign(state.row, { payment_status: 'waiting_deposit', payment_method: '가상계좌' });
  assert.equal((await cancel()).status, 400);
  assert.equal(state.row.status, 'confirmed');
  assert.equal(state.notices.length, 0);
});

const blocked = (extra: Row = {}) => {
  Object.assign(state.row, { status: 'cancelled', payment_status: 'paid', cancel_at: '2027-01-04T01:00:00Z', cancel_reason: '고객 취소', ...extra });
};

test('남은 환불은 30분마다 다시 시도하고, 한도가 풀리면 한 번 환불해 고객에게 한 번 알린다', async () => {
  blocked();
  toss.limited = true;
  assert.equal((await cron('2027-01-04T02:00:10Z')).retried, 0);
  assert.equal(state.row.payment_status, 'paid');
  toss.limited = false;
  // 30분이 되기 전에는 토스에 묻지 않는다
  assert.equal((await cron('2027-01-04T02:05:10Z')).retried, 0);
  assert.equal(toss.refunds, 0);
  assert.deepEqual(await cron('2027-01-04T02:30:10Z'), { retried: 1, checked: { confirmed: 1, pending: 0 } });
  assert.equal(state.row.payment_status, 'canceled');
  assert.equal(state.row.cancel_reason, '고객 취소');
  assert.deepEqual(await cron('2027-01-04T03:00:10Z'), { retried: 0, checked: { confirmed: 0, pending: 0 } });
  assert.equal(toss.refunds, 1);
  assert.deepEqual(to('customer').map((n) => n.title), ['환불이 완료되었습니다']);
});

test('계속 남아 있으면 까닭이 무엇이든 관리자에게 날마다 아침 9시에 한 번 알린다', async () => {
  for (const [setup, reason] of [
    [{ limited: true }, /취소 한도가 부족해요.*30분마다.*취소액 입금/],
    [{ fails: true }, /토스가 환불을 거절했어요\(잠시 후 다시\)/],
    [{ status: 'PARTIAL_CANCELED' }, /일부만 취소된 결제/],
  ] as const) {
    Object.assign(toss, { status: 'DONE', limited: false, fails: false }, setup);
    state.notices = [];
    blocked();
    await cron('2027-01-04T23:30:00Z'); // 한국 8시 30분
    assert.equal(state.notices.length, 0);
    await cron('2027-01-05T00:00:00Z'); // 9시
    await cron('2027-01-05T00:30:00Z');
    assert.deepEqual(state.notices.map((n) => n.user_id), ['admin-1', 'admin-2']);
    assert.match(String(state.notices[0].content), reason);
    if (!('limited' in setup)) assert.doesNotMatch(String(state.notices[0].content), /한도|다시 시도해요/);
    // 관리자가 알림을 지워도 그날 다시 울리지 않는다
    state.notices = [];
    await cron('2027-01-05T01:00:00Z');
    await cron('2027-01-05T14:30:00Z');
    assert.equal(state.notices.length, 0);
    await cron('2027-01-06T00:00:00Z');
    assert.equal(state.notices.length, 2);
    assert.equal(state.row.payment_status, 'paid');
  }
  assert.equal(toss.refunds, 0);
});

test('일부만 취소된 결제가 한도에 막히면 앱이 다시 환불한다고 하지 않고, 관리자가 누르면 끝난다', async () => {
  Object.assign(toss, { status: 'PARTIAL_CANCELED', limited: true });
  assert.deepEqual(await cancel().then((r) => [r.status, r.body.refundPending]), [200, true]);
  assert.deepEqual([state.row.status, state.row.payment_status], ['cancelled', 'paid']);
  // 알림 목록에 보이는 세 줄 안에 까닭이 들어간다
  const [, reason] = String(to('admin-1')[0].content).split('\n');
  assert.match(reason, /^토스에서 이미 일부만 취소된 결제라 앱이 자동으로 환불하지 않아요/);
  toss.limited = false;
  assert.equal((await cron(nextHalfHour())).retried, 0);
  assert.equal(toss.refunds, 0);
  Object.assign(state, { user: 'admin-1', isAdmin: true });
  assert.equal((await cancel()).status, 200);
  assert.deepEqual([toss.refunds, state.row.payment_status], [1, 'canceled']);
});

test('취소하고 나서 한도가 풀리면 정기 작업이 그 예약을 찾아 환불을 끝낸다', async () => {
  toss.limited = true;
  assert.equal((await cancel()).body.refundPending, true);
  // 한 번 더 눌러도 환불이 남았다고 답하고, 알림을 또 보내지 않는다
  const sent = state.notices.length;
  assert.deepEqual(await cancel().then((r) => [r.status, r.body.refundPending]), [200, true]);
  assert.equal(state.notices.length, sent);
  toss.limited = false;
  assert.equal((await cron(nextHalfHour())).retried, 1);
  assert.deepEqual([toss.refunds, state.row.payment_status], [1, 'canceled']);
  assert.deepEqual(to('customer').map((n) => n.title), ['예약이 취소되었습니다', '환불이 완료되었습니다']);
  assert.equal((await cancel()).body.refundPending, undefined);
});

test('이 기능을 올린 시각부터 취소한 예약만 자동으로 환불한다', async () => {
  blocked({ cancel_at: '2026-12-30T06:29:59Z' });
  assert.equal((await cron('2027-01-04T02:00:00Z')).retried, 0);
  blocked({ cancel_at: '2026-12-30T06:30:00Z' });
  assert.equal((await cron('2027-01-04T02:00:00Z')).retried, 1);
});

test('큰 금액이 막혀도 그보다 작은 환불은 이어서 하고, 막힌 금액보다 큰 것은 묻지 않는다', async () => {
  const add = (n: number, amount: number) => {
    toss.payments[`pk${n}`] = { status: 'DONE', orderId: `order${n}`, totalAmount: amount };
    return { ...state.row, id: `${n}`.repeat(8), order_id: `order${n}`, payment_key: `pk${n}`, amount };
  };
  blocked({ payment_status: 'canceled' });
  const base = { payment_status: 'paid' };
  state.more = [add(4, 500), add(5, 600), add(6, 300)].map((row) => ({ ...row, ...base }));
  toss.limitFrom = 400;
  assert.deepEqual(await cron('2027-01-05T00:00:00Z'), { retried: 1, checked: { confirmed: 1, pending: 2 } });
  assert.deepEqual(toss.asked, ['pk4', 'pk6']);
  assert.deepEqual(state.more.map((row) => row.payment_status), ['paid', 'paid', 'canceled']);
  // 묻지 않은 600원도 관리자에게는 알린다
  assert.deepEqual(to('admin-1').map((n) => n.link), ['/admin/payments?q=PAY-44444444', '/admin/payments?q=PAY-55555555']);
});

test('자동으로 돌려주면 안 되는 결제는 건드리지 않는다', async () => {
  const original = { ...state.row };
  for (const extra of [
    { cancel_at: '2026-12-29T01:00:00Z' }, // 이 기능 전에 남은 결제
    { payment_method: '가상계좌' },
    { order_id: 'other' }, // 토스의 결제와 다른 주문
    { amount: 300 },
    { payment_key: null },
    { status: 'confirmed' },
    { payment_status: 'canceled' },
  ]) {
    state.row = { ...original };
    blocked(extra);
    assert.equal((await cron('2027-01-04T02:00:00Z')).retried, 0, JSON.stringify(extra));
  }
  assert.equal(toss.refunds, 0);
});

test('관리자가 상점관리자에서 입금해 취소하면 다음 정기 작업이 예약에 적고 고객에게 알린다', async () => {
  blocked();
  toss.status = 'CANCELED';
  assert.deepEqual(await cron('2027-01-04T02:10:00Z'), { retried: 0, checked: { confirmed: 1, pending: 0 } });
  assert.equal(state.row.payment_status, 'canceled');
  assert.equal(to('customer').length, 1);
  assert.equal(toss.refunds, 0);
});

test('토스가 먼저 알려 줘도 환불 완료는 한 번만 알리고, 취소 사유는 그대로 둔다', async () => {
  blocked();
  toss.status = 'CANCELED';
  assert.equal((await webhook()).status, 200);
  await webhook();
  await cron('2027-01-04T02:00:00Z');
  assert.deepEqual([state.row.payment_status, state.row.cancel_reason], ['canceled', '고객 취소']);
  assert.deepEqual(state.notices.map((n) => [n.user_id, n.title]), [['customer', '환불이 완료되었습니다']]);
});

test('늦게 온 결제 완료 알림이 남은 환불을 끝내도 고객에게 알린다', async () => {
  blocked();
  assert.equal((await webhook()).status, 200);
  assert.deepEqual([toss.refunds, state.row.payment_status], [1, 'canceled']);
  assert.deepEqual(state.notices.map((n) => n.title), ['환불이 완료되었습니다']);
});

test('결제한 적 없는 취소 예약에는 환불됐다고 알리지 않는다', async () => {
  blocked({ payment_status: 'ready', payment_key: null });
  toss.status = 'EXPIRED';
  assert.equal((await webhook()).status, 200);
  assert.equal(state.row.payment_status, 'canceled');
  assert.equal(state.notices.length, 0);
});

test('관리자가 환불하는 사이 토스 알림이 먼저 도착해도 고객에게 한 번만 알린다', async () => {
  blocked();
  Object.assign(state, { user: 'admin-1', isAdmin: true });
  toss.during = async () => void (await webhook());
  assert.equal((await cancel()).status, 200);
  assert.deepEqual([toss.refunds, state.notices.length], [1, 1]);
});

test('고객이 취소하는 사이 병원이 먼저 취소했으면 사유를 덮지 않고 알림도 더 보내지 않는다', async () => {
  toss.limited = true;
  toss.during = async () => blocked({ cancel_reason: '병원 휴진' });
  assert.deepEqual(await cancel().then((r) => [r.status, r.body.refundPending]), [200, true]);
  assert.equal(state.row.cancel_reason, '병원 휴진');
  assert.equal(state.notices.length, 0);
});

test('관리자가 남은 환불을 직접 누르면 막혔을 때 할 일을 알려 주고, 끝나면 고객에게 환불만 알린다', async () => {
  blocked();
  toss.limited = true;
  Object.assign(state, { user: 'admin-1', isAdmin: true });
  const failed = await cancel({ cancelReason: '관리자 환불 처리' });
  assert.deepEqual([failed.status, failed.body.code], [409, 'REFUND_LIMIT']);
  assert.match(failed.body.error ?? '', /^예약은 이미 취소됐고[\s\S]*취소액 입금/);
  assert.equal(state.notices.length, 0);
  toss.limited = false;
  assert.equal((await cancel({ cancelReason: '관리자 환불 처리' })).status, 200);
  assert.deepEqual([state.row.payment_status, state.row.cancel_reason], ['canceled', '고객 취소']);
  assert.deepEqual(state.notices.map((n) => [n.user_id, n.title]), [['customer', '환불이 완료되었습니다']]);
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
