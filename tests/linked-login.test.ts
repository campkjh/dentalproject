import assert from 'node:assert/strict';
import test from 'node:test';
import type { User } from '@supabase/supabase-js';
import { LINKED_LOGIN_SECURED_KEY, hasUnsecuredPassword, isSocialSession, socialOwnership } from '../src/lib/linked-login';
import { secureLinkedLogin } from '../src/lib/linked-login-server';

const token = (amr: unknown) => `h.${Buffer.from(JSON.stringify({ amr, name: '한글이름' })).toString('base64url')}.s`;
const social = token([{ method: 'oauth', timestamp: 1 }]);
const byPassword = token([{ method: 'password', timestamp: 1 }]);
const identity = (provider: string, email?: string, email_verified: unknown = true) => ({ provider, identity_data: { email, email_verified } });
const account = (...identities: ReturnType<typeof identity>[]) => ({
  id: 'owner', email: 'owner@example.com', identities,
  app_metadata: { provider: 'email', providers: [...new Set(identities.map((i) => i.provider))] },
}) as unknown as User;
const email = identity('email', 'owner@example.com');
const kakao = identity('kakao', 'Owner@Example.com');
const linked = account(email, kakao);

type Failure = { status?: number; code?: string } | null;
function fakes({ accessToken = social, updateError = null, adminError = null, latest = linked }: { accessToken?: string; updateError?: Failure; adminError?: Failure; latest?: User | null } = {}) {
  const calls: { name: string; args: unknown[] }[] = [];
  const record = (name: string, result: unknown) => async (...args: unknown[]) => { calls.push({ name, args }); return result; };
  const sb = { auth: {
    getSession: async () => ({ data: { session: { access_token: accessToken } } }),
    updateUser: record('본인 비밀번호 변경', { error: updateError }),
  } };
  const admin = {
    auth: { admin: {
      updateUserById: record('서버 변경', { error: adminError }),
      getUserById: async () => ({ data: { user: latest } }),
    } },
    from: (table: string) => ({ delete: () => ({ eq: record(`${table} 삭제`, { error: null }) }) }),
  };
  return { calls, run: (user = linked) => secureLinkedLogin(sb as never, admin as never, user) };
}

test('이메일과 카카오·애플이 이어졌고 아직 정리하지 않은 계정만 대상이다', () => {
  assert.equal(hasUnsecuredPassword(linked), true);
  assert.equal(hasUnsecuredPassword({ identities: [{ provider: 'email' }, { provider: 'apple' }] }), true);
  assert.equal(hasUnsecuredPassword({ app_metadata: { providers: ['email'] } }), false);
  assert.equal(hasUnsecuredPassword({ app_metadata: { providers: ['kakao', 'apple'] } }), false);
  assert.equal(hasUnsecuredPassword({ app_metadata: { providers: ['email', 'kakao'], [LINKED_LOGIN_SECURED_KEY]: 'x' } }), false);
  assert.equal(hasUnsecuredPassword(null), false);
});

test('카카오·애플로 로그인한 세션만 알아본다', () => {
  assert.equal(isSocialSession(social), true);
  assert.equal(isSocialSession(byPassword), false);
  assert.equal(isSocialSession(token([{ method: 'oauth' }, { method: 'password' }])), false);
  for (const broken of [undefined, null, '', 'abc', 'a.b.c', token('oauth'), token([])]) assert.equal(isSocialSession(broken), false);
});

test('확인된 이메일이 계정과 같은 카카오·애플만 주인의 것으로 본다', () => {
  assert.equal(socialOwnership(linked), 'owner');
  assert.equal(socialOwnership(account(email, kakao, identity('apple', 'owner@example.com'))), 'owner');
  assert.equal(socialOwnership(account(email, identity('kakao', 'attacker@example.com'))), 'unknown');
  assert.equal(socialOwnership(account(email, identity('kakao', 'owner@example.com', false))), 'unknown');
  assert.equal(socialOwnership(account(email, identity('kakao')))  , 'unknown');
  assert.equal(socialOwnership(account(email, identity('kakao', 'attacker@example.com'), kakao)), 'conflict');
  assert.equal(socialOwnership({ identities: [{ provider: 'kakao', identity_data: { email_verified: true } }] }), 'unknown');
  assert.equal(socialOwnership(null), 'unknown');
});

test('진짜 주인이 카카오로 들어오면 비밀번호를 바꾸고 기기를 지우고, 이메일 변경 신청까지 없앤다', async () => {
  const { calls, run } = fakes();
  assert.equal(await run(), 'secured');
  assert.deepEqual(calls.map((call) => call.name), ['본인 비밀번호 변경', 'push_devices 삭제', '서버 변경']);
  assert.ok(((calls[0].args[0] as { password: string }).password).length >= 32);
  assert.deepEqual(calls[1].args, ['user_id', 'owner']);
  const finish = calls[2].args[1] as Record<string, unknown>;
  assert.deepEqual([finish.email, finish.email_confirm, 'password' in finish], ['owner@example.com', true, false]);
  assert.ok((finish.app_metadata as Record<string, string>)[LINKED_LOGIN_SECURED_KEY]);
});

test('비밀번호로 들어온 사람은 진짜 주인을 내보낼 수 없다', async () => {
  const { calls, run } = fakes({ accessToken: byPassword });
  assert.equal(await run(), 'skip');
  assert.equal(calls.length, 0);
});

test('자기 카카오를 미리 붙여 둔 사람은 정리됐다는 표시를 남길 수 없고, 진짜 주인이 오면 계정을 막는다', async () => {
  const alone = fakes();
  assert.equal(await alone.run(account(email, identity('kakao', 'attacker@example.com'))), 'skip');
  assert.equal(alone.calls.length, 0);
  const both = fakes();
  assert.equal(await both.run(account(email, identity('kakao', 'attacker@example.com'), kakao)), 'blocked');
  assert.equal(both.calls.length, 0);
});

test('본인 변경이 거절되면(2단계 인증이 걸린 경우 등) 서버 권한으로 바꾸고 다시 로그인하게 한다', async () => {
  const { calls, run } = fakes({ updateError: { status: 401, code: 'insufficient_aal' } });
  assert.equal(await run(), 'relogin');
  assert.deepEqual(calls.map((call) => call.name), ['본인 비밀번호 변경', '서버 변경', 'push_devices 삭제', '서버 변경']);
  assert.ok((calls[1].args[1] as { password: string }).password.length >= 32);
  const finish = calls[3].args[1] as { email: string; app_metadata: Record<string, string> };
  assert.equal(finish.email, 'owner@example.com');
  assert.ok(finish.app_metadata[LINKED_LOGIN_SECURED_KEY]);
});

test('정리하는 사이에 남의 카카오가 붙었으면 끝난 것으로 표시하지 않고 막는다', async () => {
  const slipped = fakes({ latest: account(email, kakao, identity('kakao', 'attacker@example.com')) });
  assert.equal(await slipped.run(), 'blocked');
  assert.ok(!slipped.calls.some((call) => call.name === '서버 변경'));
  // 다시 읽지 못하면 표시만 남기지 않는다 — 다음 로그인 때 한 번 더 정리한다
  const unread = fakes({ latest: null });
  assert.equal(await unread.run(), 'secured');
  assert.ok(!unread.calls.some((call) => call.name === '서버 변경'));
});

test('연결이 잠시 끊기면 로그인을 끊지 않고 다음에 다시 시도한다', async () => {
  for (const updateError of [{ status: 0 }, { status: 503 }, { status: 429 }, {}]) {
    const { calls, run } = fakes({ updateError });
    assert.equal(await run(), 'failed');
    assert.equal(calls.length, 1);
  }
  assert.equal(await fakes({ updateError: { status: 401 }, adminError: { status: 500 } }).run(), 'failed');
});
