import assert from 'node:assert/strict';
import test from 'node:test';
import { IDLE_CHECK_MS, IDLE_MS, RESUME_SETTLE_MS, RETRY_FAILED_MS, RETRY_QUIET_MS, createAppUpdater, isUpdateSafePath, openOnLatest, type AppUpdaterDeps } from '../src/lib/app-update';

function setup(over: Partial<AppUpdaterDeps> = {}) {
  const s = { time: 1_000_000, path: '/partner', visible: true, busy: false, latest: 'new' as string | null, attempt: null as string | null, reloads: 0, asked: 0, during: () => {}, settling: () => {} };
  const updater = createAppUpdater({
    current: 'old',
    fetchLatest: async () => { s.asked += 1; s.time += 100; s.during(); return s.latest; },
    now: () => s.time,
    wait: async (ms) => { s.time += ms; s.settling(); },
    isVisible: () => s.visible,
    pathname: () => s.path,
    isBusy: () => s.busy,
    readAttempt: () => s.attempt,
    saveAttempt: (v) => { s.attempt = v; return true; },
    reload: () => { s.reloads += 1; },
    ...over,
  });
  s.time += 1_000;
  return { s, updater };
}

test('앱으로 되돌아왔을 때 새 버전이 있으면 한 번 새로고침한다', async () => {
  const { s, updater } = setup();
  assert.equal(await updater.resume(), true);
  assert.equal(s.reloads, 1);
  assert.equal(s.attempt, 'new');
});

test('같은 버전이거나 답을 받지 못하면 그대로 둔다', async () => {
  for (const latest of ['old', null, '']) {
    const { s, updater } = setup();
    s.latest = latest;
    await updater.resume();
    assert.equal(s.reloads, 0);
  }
  const broken = setup({ fetchLatest: async () => { throw new Error('offline'); } });
  assert.equal(await broken.updater.resume(), false);
  broken.s.time += 1;
  assert.equal(await broken.updater.resume(), false, '실패한 뒤에도 다시 확인할 수 있다');
});

test('로컬처럼 버전 번호가 없으면 묻지도 않는다', async () => {
  const { s, updater } = setup({ current: '' });
  await updater.resume();
  assert.equal(s.asked, 0);
});

test('새로고침해도 예전 화면이 오면 되풀이하지 않고, 그다음 배포 때 다시 한다', async () => {
  const { s, updater } = setup();
  await updater.resume();
  s.time += 60_000;
  await updater.resume();
  assert.equal(s.reloads, 1);
  s.latest = 'newer';
  s.time += 60_000;
  await updater.resume();
  assert.equal(s.reloads, 2);
});

test('새로고침한 표시를 남길 수 없으면 하지 않는다', async () => {
  const { s, updater } = setup({ saveAttempt: () => false });
  await updater.resume();
  assert.equal(s.reloads, 0);
});

test('결제·예약·가입·글쓰기·수정 화면에서는 새로고침하지 않는다', async () => {
  const unsafe = ['/payment', '/payment/success', '/payment/fail', '/booking', '/login', '/verify-identity', '/hospital/register', '/community/write', '/community/a/edit',
    '/mypage/profile', '/mypage/reviews/write', '/mypage/support', '/consult/a', '/partner/login', '/partner/reservations/a/cancel', '/partner/hospital-info', '/partner/doctors/a',
    '/partner/events/new', '/partner/events/a/edit', '/partner/contact', '/partner/chat', '/admin', '/admin/payments', '/search', '/없는화면'];
  for (const path of unsafe) {
    assert.equal(isUpdateSafePath(path), false, path);
    const { s, updater } = setup();
    s.path = path;
    await updater.resume();
    assert.equal(s.reloads, 0, path);
    assert.equal(s.asked, 0, path);
  }
  for (const path of ['/', '/reservations', '/reservations/a', '/partner', '/partner/', '/partner/reservations', '/partner/reservations/a', '/product/a', '/mypage']) assert.equal(isUpdateSafePath(path), true, path);
});

test('글자를 적은 화면은 떠날 때까지 새로고침하지 않는다', async () => {
  const { s, updater } = setup();
  updater.edit();
  s.time += 60_000;
  await updater.resume();
  assert.equal(s.reloads, 0);
  updater.leavePage();
  await updater.resume();
  assert.equal(s.reloads, 1);
});

test('창이 떠 있으면 새로고침하지 않는다', async () => {
  const { s, updater } = setup();
  s.busy = true;
  await updater.resume();
  assert.equal(s.reloads, 0);
});

test('확인하는 사이 누르거나, 화면을 옮기거나, 앱을 내리면 미룬다', async () => {
  const cases: ((x: ReturnType<typeof setup>) => void)[] = [
    ({ updater }) => updater.touch(),
    ({ updater }) => updater.edit(),
    ({ s }) => { s.path = '/reservations'; },
    ({ s }) => { s.visible = false; },
    ({ s }) => { s.busy = true; },
    ({ updater }) => updater.hold(10_000),
  ];
  for (const when of ['settling', 'during'] as const) {
    for (const act of cases) {
      const x = setup();
      x.s[when] = () => act(x);
      await x.updater.resume();
      assert.equal(x.s.reloads, 0, `${when} ${act}`);
    }
  }
});

test('알림을 눌러 들어온 직후에는 이동을 먼저 마치게 둔다', async () => {
  const { s, updater } = setup();
  updater.hold(10_000);
  await updater.resume();
  assert.equal(s.reloads, 0);
  s.time += 10_000;
  await updater.resume();
  assert.equal(s.reloads, 1);
});

test('켜 둔 채 쓰는 중에는 두고, 한참 쉬고 있을 때만 바꾼다', async () => {
  const { s, updater } = setup();
  await updater.tick();
  assert.equal(s.asked, 0, '방금 연 화면');
  s.time += IDLE_CHECK_MS;
  updater.touch();
  s.time += IDLE_MS - 1;
  await updater.tick();
  assert.equal(s.asked, 0, '누른 지 얼마 안 됨');
  s.time += 1;
  await updater.tick();
  assert.equal(s.reloads, 1);
});

test('쉬는 동안 새 버전을 자주 묻지 않는다', async () => {
  const { s, updater } = setup();
  s.latest = 'old';
  s.time += IDLE_CHECK_MS;
  for (let i = 0; i < 30; i += 1) { await updater.tick(); s.time += 60_000; }
  assert.ok(s.asked <= 4, `${s.asked}번 물음`);
  s.visible = false;
  const asked = s.asked;
  s.time += IDLE_CHECK_MS * 2;
  await updater.tick();
  assert.equal(s.asked, asked, '안 보일 때는 묻지 않는다');
});

test('되돌아오는 신호가 겹쳐도 한 번만 확인한다', async () => {
  const { s, updater } = setup();
  await Promise.all([updater.resume(), updater.resume()]);
  assert.equal(s.asked, 1);
  assert.equal(s.reloads, 1);
  assert.ok(RESUME_SETTLE_MS > 0);
});

test('되돌아온 직후 누르거나 알림으로 들어와 미뤘으면, 잠깐 손을 뗐을 때 바꾼다', async () => {
  for (const block of ['touch', 'hold'] as const) {
    const { s, updater } = setup();
    s.settling = () => { if (block === 'touch') updater.touch(); else { updater.hold(10_000); s.path = '/partner/reservations/a'; } };
    s.time += 60 * 60_000; // 한 시간 만에 되돌아왔다
    await updater.resume();
    s.settling = () => {};
    if (block === 'hold') updater.leavePage(); // 알림이 가리키는 화면에 도착
    s.time += RETRY_QUIET_MS - 1_501;
    await updater.tick();
    assert.equal(s.reloads, 0, `${block}: 아직 쓰는 중`);
    s.time += 1_501;
    await updater.tick();
    assert.equal(s.reloads, 1, block);
  }
});

test('미뤄 둔 확인도 결제·글쓰기 화면을 벗어난 뒤에만 한다', async () => {
  const { s, updater } = setup();
  s.path = '/payment';
  await updater.resume();
  for (let i = 0; i < 10; i += 1) { s.time += RETRY_QUIET_MS; await updater.tick(); }
  assert.equal(s.asked, 0);
  s.path = '/reservations';
  updater.leavePage();
  s.time += RETRY_QUIET_MS;
  await updater.tick();
  assert.equal(s.reloads, 1);
});

test('이미 최신이면 미뤄 둔 확인이 남지 않는다', async () => {
  const { s, updater } = setup();
  s.latest = 'old';
  await updater.resume();
  assert.equal(s.asked, 1);
  s.time += RETRY_QUIET_MS * 2;
  await updater.tick();
  assert.equal(s.asked, 1);
});

test('통신이 끊겨 답을 못 받으면 1분 뒤 다시 묻는다', async () => {
  let online = false;
  let asked = 0;
  const { s, updater } = setup({ fetchLatest: async () => { asked += 1; if (!online) throw new Error('offline'); return 'new'; } });
  await updater.resume();
  s.time += RETRY_FAILED_MS - 1;
  await updater.tick();
  assert.equal(asked, 1);
  online = true;
  s.time += 1;
  await updater.tick();
  assert.equal(s.reloads, 1);
});

test('알림을 누르면 새 버전이 있을 때만 페이지를 통째로 새로 연다', async () => {
  const real = globalThis.fetch;
  const run = async (reply: () => Promise<Response>, current = 'old') => {
    const went: string[] = [];
    globalThis.fetch = reply as typeof fetch;
    await openOnLatest('/partner/reservations/a', (l) => went.push(`push ${l}`), (l) => went.push(`open ${l}`), current);
    return went;
  };
  try {
    const say = (version: string) => async () => new Response(JSON.stringify({ version }));
    assert.deepEqual(await run(say('new')), ['open /partner/reservations/a']);
    assert.deepEqual(await run(say('old')), ['push /partner/reservations/a']);
    assert.deepEqual(await run(async () => new Response('', { status: 404 })), ['push /partner/reservations/a']);
    assert.deepEqual(await run(async () => { throw new Error('offline'); }), ['push /partner/reservations/a']);
    assert.deepEqual(await run(say('new'), ''), ['push /partner/reservations/a']);
  } finally { globalThis.fetch = real; }
});

test('로그인을 마치고 막 도착한 화면은 바로 바꾸지 않는다', async () => {
  const { s, updater } = setup();
  s.path = '/login';
  s.time += 10 * 60_000; // 카카오톡에 다녀왔다
  await updater.resume();
  s.path = '/';
  updater.leavePage();
  s.time += 30_000;
  await updater.tick();
  assert.equal(s.reloads, 0);
  s.time += RETRY_QUIET_MS;
  await updater.tick();
  assert.equal(s.reloads, 1);
});
