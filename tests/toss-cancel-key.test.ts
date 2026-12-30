import assert from 'node:assert/strict';
import test, { mock } from 'node:test';
import { cancelTossPayment } from '../src/lib/toss-server';

test('환불이 한 번 실패해도 나중에 다시 요청하면 새 요청으로 처리된다', async (t) => {
  // 토스는 같은 멱등키에 처음 응답(실패 포함)을 그대로 돌려준다
  const saved = new Map<string, { status: number; body: object }>();
  let tossDown = true;
  const keys: string[] = [];
  const originalKey = process.env.TOSS_SECRET_KEY;
  process.env.TOSS_SECRET_KEY = 'test_dummy';
  t.after(() => {
    if (originalKey === undefined) delete process.env.TOSS_SECRET_KEY;
    else process.env.TOSS_SECRET_KEY = originalKey;
    mock.timers.reset();
    mock.restoreAll();
  });
  mock.timers.enable({ apis: ['Date'], now: 1_800_000_000_000 });
  mock.method(globalThis, 'fetch', async (_url: string, init?: RequestInit) => {
    if (init?.method !== 'POST') return Response.json({ status: 'DONE' });
    const key = (init.headers as Record<string, string>)['Idempotency-Key'];
    keys.push(key);
    if (!saved.has(key)) saved.set(key, tossDown ? { status: 500, body: { code: 'FAILED_INTERNAL_SYSTEM_PROCESSING', message: '잠시 후 다시' } } : { status: 200, body: { status: 'CANCELED' } });
    const { status, body } = saved.get(key)!;
    return Response.json(body, { status });
  });

  assert.equal((await cancelTossPayment('pk', '취소')).ok, false);
  tossDown = false;
  // 같은 순간 겹쳐 누른 요청은 같은 키
  assert.equal((await cancelTossPayment('pk', '취소')).ok, false);
  assert.equal(keys[0], keys[1]);
  mock.timers.tick(60_000);
  assert.deepEqual(await cancelTossPayment('pk', '취소'), { ok: true, status: 'CANCELED' });
  assert.notEqual(keys[2], keys[0]);
});
