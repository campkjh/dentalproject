import assert from 'node:assert/strict';
import test from 'node:test';
import { RealtimeClient } from '@supabase/realtime-js';
import { subscribeReservationChanges } from '../src/lib/realtime/reservation-channels';

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** 실시간 서버 흉내 — 왕복 30ms, 구독한 채널에만 알림을 보낸다 */
class FakeSocket {
  static live: FakeSocket[] = [];
  readyState = 0;
  binaryType = '';
  joined = new Set<string>();
  onopen: ((e?: unknown) => void) | null = null;
  onclose: ((e?: unknown) => void) | null = null;
  onerror: ((e?: unknown) => void) | null = null;
  onmessage: ((e: { data: string }) => void) | null = null;
  constructor() { setTimeout(() => { this.readyState = 1; FakeSocket.live.push(this); this.onopen?.(); }, 15); }
  send(raw: string) {
    const [joinRef, ref, topic, event, payload] = JSON.parse(raw);
    setTimeout(() => {
      if (this.readyState !== 1) return;
      if (event === 'phx_join') this.joined.add(topic);
      if (event === 'phx_leave') this.joined.delete(topic);
      const postgres_changes = (payload?.config?.postgres_changes ?? []).map((change: object, id: number) => ({ id, ...change }));
      this.onmessage?.({ data: JSON.stringify([joinRef, ref, topic, 'phx_reply', { status: 'ok', response: { postgres_changes } }]) });
    }, 30);
  }
  close() { this.readyState = 2; setTimeout(() => { this.readyState = 3; FakeSocket.live = FakeSocket.live.filter((s) => s !== this); this.onclose?.({ code: 1000, wasClean: true }); }, 15); }
  static broadcast(topic: string) {
    for (const socket of FakeSocket.live) if (socket.joined.has(`realtime:${topic}`)) socket.onmessage?.({ data: JSON.stringify([null, null, `realtime:${topic}`, 'broadcast', { type: 'broadcast', event: 'reservation_changed', payload: {} }]) });
  }
}

function setup(t: test.TestContext, replies: (() => Promise<Response>)[]) {
  FakeSocket.live = [];
  const client = new RealtimeClient('wss://db.example/realtime/v1', { params: { apikey: 'k' }, transport: FakeSocket as never });
  const fetchMock = t.mock.method(globalThis, 'fetch', () => (replies.length > 1 ? replies.shift()! : replies[0])());
  t.after(() => { client.disconnect(); });
  return { supabase: client as never, client, fetchMock };
}
const topicAfter = (ms: number) => async () => { await wait(ms); return Response.json({ topic: 'reservations:secret' }); };

for (const delay of [20, 80, 170, 300]) {
  test(`화면을 옮겨도 실시간 알림이 이어진다(채널 이름 응답 ${delay}ms)`, async (t) => {
    const { supabase, client } = setup(t, [topicAfter(delay)]);
    const first = subscribeReservationChanges(supabase, { filter: 'hospital_id=eq.1', hospitalId: '1', onSignal: () => {} });
    await wait(delay + 150);
    first.unsubscribe();
    let signals = 0;
    const second = subscribeReservationChanges(supabase, { filter: 'hospital_id=eq.1', hospitalId: '1', onSignal: () => { signals += 1; } });
    await wait(delay + 450);
    assert.deepEqual(client.getChannels().map((channel) => channel.state), ['joined', 'joined']);
    FakeSocket.broadcast('reservations:secret');
    assert.equal(signals, 1);
    second.unsubscribe();
    FakeSocket.broadcast('reservations:secret');
    assert.equal(signals, 1);
    await wait(10);
    assert.equal(client.getChannels().length, 0);
  });
}

test('채널 이름을 못 받으면 화면에 돌아왔을 때 다시 시도하고, 권한이 없으면 다시 묻지 않는다', async (t) => {
  const failed = setup(t, [async () => new Response(null, { status: 503 }), topicAfter(1)]);
  const a = subscribeReservationChanges(failed.supabase, { filter: 'user_id=eq.1', onSignal: () => {} });
  await wait(20);
  assert.equal(failed.client.getChannels().length, 1);
  a.reconnect();
  await wait(20);
  assert.equal(failed.client.getChannels().length, 2);
  a.unsubscribe();
  failed.fetchMock.mock.restore();

  const denied = setup(t, [async () => Response.json({ error: '권한 없음' }, { status: 403 })]);
  const b = subscribeReservationChanges(denied.supabase, { filter: 'hospital_id=eq.1', hospitalId: '1', onSignal: () => {} });
  await wait(20);
  b.reconnect();
  await wait(20);
  assert.equal(denied.fetchMock.mock.callCount(), 1);
  b.unsubscribe();
});

test('이름을 받기 전에 화면을 떠나면 구독이 남지 않는다', async (t) => {
  const { supabase, client } = setup(t, [topicAfter(50)]);
  subscribeReservationChanges(supabase, { filter: 'user_id=eq.1', onSignal: () => {} }).unsubscribe();
  await wait(120);
  assert.equal(client.getChannels().length, 0);
});
