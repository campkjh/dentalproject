import assert from 'node:assert/strict';
import test from 'node:test';
import { broadcastReservationChange } from '../src/lib/realtime/server';
import { reservationTopic } from '../src/lib/realtime/topic';

const HOSPITAL = '11111111-1111-4111-8111-111111111111';
const USER = '22222222-2222-4222-8222-222222222222';
const RESERVATION = '33333333-3333-4333-8333-333333333333';

function withEnv(t: test.TestContext, env: Record<string, string | undefined>) {
  const previous = Object.fromEntries(Object.keys(env).map((key) => [key, process.env[key]]));
  const apply = (values: Record<string, string | undefined>) => {
    for (const [key, value] of Object.entries(values)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  };
  apply(env);
  t.after(() => apply(previous));
}

test('채널 이름은 공개된 병원·회원 id 로 알아낼 수 없고 대상마다 다르다', (t) => {
  withEnv(t, { SUPABASE_SERVICE_ROLE_KEY: 'server-only-a' });
  const hospital = reservationTopic('hospital', HOSPITAL);
  assert.match(hospital ?? '', /^reservations:[0-9a-f]{64}$/);
  assert.equal(hospital, reservationTopic('hospital', HOSPITAL));
  assert.notEqual(hospital, reservationTopic('user', HOSPITAL));
  assert.notEqual(hospital, reservationTopic('hospital', USER));
  process.env.SUPABASE_SERVICE_ROLE_KEY = 'server-only-b';
  assert.notEqual(hospital, reservationTopic('hospital', HOSPITAL));
});

test('알림에는 예약·병원·회원 정보가 담기지 않는다', async (t) => {
  withEnv(t, { SUPABASE_SERVICE_ROLE_KEY: 'server-only-a', NEXT_PUBLIC_SUPABASE_URL: 'https://db.example' });
  const bodies: string[] = [];
  t.mock.method(globalThis, 'fetch', async (_url: string, init: RequestInit) => {
    bodies.push(String(init.body));
    return new Response(null, { status: 202 });
  });
  await broadcastReservationChange({ event: 'INSERT', reservationId: RESERVATION, hospitalId: HOSPITAL, userId: USER });
  assert.equal(bodies.length, 1);
  for (const id of [HOSPITAL, USER, RESERVATION]) assert.ok(!bodies[0].includes(id));
  assert.deepEqual(JSON.parse(bodies[0]).messages, [
    { topic: reservationTopic('hospital', HOSPITAL), event: 'reservation_changed', payload: {} },
    { topic: reservationTopic('user', USER), event: 'reservation_changed', payload: {} },
  ]);
});

test('서버 비밀값이 없으면 추측할 수 있는 이름으로 보내지 않는다', async (t) => {
  withEnv(t, { SUPABASE_SERVICE_ROLE_KEY: undefined, NEXT_PUBLIC_SUPABASE_URL: 'https://db.example' });
  const fetchMock = t.mock.method(globalThis, 'fetch', async () => new Response(null));
  await broadcastReservationChange({ event: 'INSERT', reservationId: RESERVATION, hospitalId: HOSPITAL, userId: USER });
  assert.equal(reservationTopic('hospital', HOSPITAL), null);
  assert.equal(fetchMock.mock.callCount(), 0);
});
