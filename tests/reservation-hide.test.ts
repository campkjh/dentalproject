import assert from 'node:assert/strict';
import test from 'node:test';
import { createClient } from '@supabase/supabase-js';
import { hideOwnReservations, ownHiddenReservationIds, reservationHideInput } from '../src/lib/db/reservation-hide';
import { hideBlockReason, isListedReservation } from '../src/lib/reservation-hide';
import { useStore } from '../src/store';
import type { Reservation, User } from '../src/types';

const A = '00000000-0000-4000-8000-00000000000a';
const B = '00000000-0000-4000-8000-00000000000b';
const booking = (id: string, status: Reservation['status']) => ({ id, status }) as Reservation;
const client = (fetcher: (url: URL, init?: RequestInit) => Response) => createClient('https://reservations.example.test', 'test-only-key', {
  auth: { persistSession: false, autoRefreshToken: false },
  global: { fetch: async (input, init) => fetcher(new URL(String(input)), init) },
});

test('끝난 예약만 지울 수 있고, 진행 중이거나 환불 확인 중이면 막는다', () => {
  assert.match(hideBlockReason({ status: 'pending' }) ?? '', /취소한 뒤/);
  // 앱에서 취소할 수 없는 확정 예약(방문일시를 모름)에는 '취소한 뒤 삭제'라고 안내하지 않는다
  assert.match(hideBlockReason({ status: 'confirmed' }) ?? '', /병원에 문의/);
  for (const paymentStatus of ['paid', 'waiting_deposit']) {
    assert.match(hideBlockReason({ status: 'cancelled', paymentStatus, amount: 200 }) ?? '', /환불/);
    assert.match(hideBlockReason({ status: 'cancelled', paymentStatus }) ?? '', /환불/);
  }
  // 포인트·쿠폰으로 0원이 된 예약은 취소해도 paid 로 남는다 — 돌려줄 돈이 없으니 지울 수 있다
  assert.equal(hideBlockReason({ status: 'cancelled', paymentStatus: 'paid', amount: 0 }), null);
  assert.equal(hideBlockReason({ status: 'completed', paymentStatus: 'paid' }), null);
  for (const paymentStatus of [null, undefined, 'ready', 'failed', 'canceled']) assert.equal(hideBlockReason({ status: 'cancelled', paymentStatus }), null);
});

test('지운 예약은 목록에서 빠지지만, 다시 진행되거나 환불 확인이 필요하면 다시 보인다', () => {
  assert.equal(isListedReservation({ status: 'cancelled' }), true);
  assert.equal(isListedReservation({ status: 'cancelled', hidden: true }), false);
  assert.equal(isListedReservation({ status: 'confirmed', hidden: true }), true);
  assert.equal(isListedReservation({ status: 'cancelled', paymentStatus: 'paid', hidden: true }), true);
});

test('삭제 입력은 1~100개의 예약 id 만 받는다', () => {
  for (const input of [null, {}, { ids: [] }, { ids: ['x'] }, { ids: Array(101).fill(A) }, { ids: [A], user_id: B }, { all: true }]) {
    assert.equal(reservationHideInput.safeParse(input).success, false);
  }
  assert.equal(reservationHideInput.safeParse({ ids: [A, B] }).success, true);
});

test('서버는 행을 지우지 않고, 본인의 끝난 예약에만 감춘 시각을 적는다', async () => {
  const { data } = await hideOwnReservations(client((url, init) => {
    assert.equal(init?.method, 'PATCH');
    assert.equal(url.pathname, '/rest/v1/reservations');
    assert.equal(url.searchParams.get('user_id'), 'eq.me');
    assert.equal(url.searchParams.get('id'), `in.(${A},${B})`);
    assert.equal(url.searchParams.get('status'), 'in.(completed,cancelled)');
    assert.equal(url.searchParams.get('or'), '(status.eq.completed,payment_status.is.null,payment_status.not.in.(paid,waiting_deposit),amount.eq.0)');
    assert.deepEqual(Object.keys(JSON.parse(String(init?.body))), ['customer_hidden_at']);
    return Response.json([{ id: A }]);
  }), 'me', [A, B, A]);
  assert.deepEqual(data, [{ id: A }]);
});

test('SQL 을 실행하기 전이라 칸이 없어도 예약내역은 그대로 보인다', async () => {
  const ids = await ownHiddenReservationIds(client(() => Response.json({ code: '42703', message: 'column does not exist' }, { status: 400 })), 'me');
  assert.equal(ids.size, 0);
});

test('서버가 지웠다고 한 예약만 감추고, 늦게 도착한 옛 조회가 되살리지 않는다', async t => {
  const previous = useStore.getState();
  let finish!: (response: Response) => void;
  t.mock.method(globalThis, 'fetch', async (url: string, init?: RequestInit) => {
    if (url === '/api/me') return new Promise<Response>(resolve => { finish = resolve; });
    assert.equal(init?.method, 'DELETE');
    return Response.json({ ok: true, hiddenIds: [A] });
  });
  try {
    useStore.setState({ user: { id: 'me' } as User, reservations: [booking(A, 'cancelled'), booking(B, 'completed')] });
    const refresh = useStore.getState().hydrateMe();
    assert.equal(await useStore.getState().hideReservations([A, B]), 1);
    assert.deepEqual(useStore.getState().reservations.filter(isListedReservation).map(r => r.id), [B]);
    finish(Response.json({ user: { profile: {} }, reservations: [{ id: A, status: 'cancelled' }, { id: B, status: 'completed' }] }));
    await refresh;
    assert.deepEqual(useStore.getState().reservations.filter(isListedReservation).map(r => r.id), [B]);
    assert.equal(useStore.getState().reservations.length, 2);
  } finally { useStore.setState(previous); }
});

test('삭제에 실패하면 목록을 그대로 두고, 100건이 넘으면 나눠 보낸다', async t => {
  const previous = useStore.getState();
  const sizes: number[] = [];
  let fail = true;
  t.mock.method(globalThis, 'fetch', async (_url: string, init?: RequestInit) => {
    if (fail) return Response.json({ error: 'x' }, { status: 500 });
    const { ids } = JSON.parse(String(init?.body));
    sizes.push(ids.length);
    return Response.json({ ok: true, hiddenIds: ids });
  });
  try {
    const ids = Array.from({ length: 130 }, (_, i) => `10000000-0000-4000-8000-${String(i).padStart(12, '0')}`);
    useStore.setState({ user: { id: 'me' } as User, reservations: ids.map(id => booking(id, 'completed')) });
    await assert.rejects(useStore.getState().hideReservations(ids));
    assert.equal(useStore.getState().reservations.filter(isListedReservation).length, 130);
    fail = false;
    assert.equal(await useStore.getState().hideReservations(ids), 130);
    assert.deepEqual(sizes, [100, 30]);
    assert.equal(useStore.getState().reservations.filter(isListedReservation).length, 0);
  } finally { useStore.setState(previous); }
});

test('다시 조회할 때 지운 표시를 잠깐 읽지 못해도 이미 확인한 삭제는 유지한다', async t => {
  const previous = useStore.getState();
  const C = '00000000-0000-4000-8000-00000000000c';
  let marked = true;
  t.mock.method(globalThis, 'fetch', async () => Response.json({ user: { profile: {} }, reservations: [{ id: C, status: 'completed', customer_hidden: marked }] }));
  try {
    useStore.setState({ user: { id: 'me' } as User, reservations: [] });
    for (marked of [true, false]) {
      await useStore.getState().hydrateMe();
      assert.equal(useStore.getState().reservations.length, 1);
      assert.equal(useStore.getState().reservations.filter(isListedReservation).length, 0);
    }
  } finally { useStore.setState(previous); }
});

test('다른 예약의 취소가 실패해도 그 사이 지운 예약은 되살아나지 않는다', async t => {
  const previous = useStore.getState();
  const [P, D] = ['00000000-0000-4000-8000-0000000000d1', '00000000-0000-4000-8000-0000000000d2'];
  let failCancel!: (response: Response) => void;
  t.mock.method(globalThis, 'fetch', async (_url: string, init?: RequestInit) => init?.method === 'PATCH'
    ? new Promise<Response>(resolve => { failCancel = resolve; })
    : Response.json({ ok: true, hiddenIds: [D] }));
  try {
    useStore.setState({ user: { id: 'me' } as User, reservations: [booking(P, 'pending'), booking(D, 'completed')] });
    const cancel = useStore.getState().updateReservationStatus(P, 'cancelled');
    await useStore.getState().hideReservations([D]);
    failCancel(Response.json({ error: '취소 실패' }, { status: 503 }));
    assert.equal((await cancel).error, '취소 실패');
    assert.deepEqual(useStore.getState().reservations.filter(isListedReservation).map(r => [r.id, r.status]), [[P, 'pending']]);
  } finally { useStore.setState(previous); }
});

test('취소가 실패해도 그 사이 서버에서 받은 새 상태를 옛 상태로 되돌리지 않는다', async t => {
  const previous = useStore.getState();
  const E = '00000000-0000-4000-8000-0000000000e1';
  let failCancel!: (response: Response) => void;
  t.mock.method(globalThis, 'fetch', async (_url: string, init?: RequestInit) => init?.method === 'PATCH'
    ? new Promise<Response>(resolve => { failCancel = resolve; })
    : Response.json({ user: { profile: {} }, reservations: [{ id: E, status: 'confirmed' }] }));
  try {
    useStore.setState({ user: { id: 'me' } as User, reservations: [booking(E, 'pending')] });
    const cancel = useStore.getState().updateReservationStatus(E, 'cancelled');
    assert.equal(useStore.getState().reservations[0].status, 'cancelled');
    await useStore.getState().hydrateMe();
    failCancel(Response.json({ error: '취소 실패' }, { status: 409 }));
    assert.equal((await cancel).error, '취소 실패');
    assert.equal(useStore.getState().reservations[0].status, 'confirmed');
  } finally { useStore.setState(previous); }
});
