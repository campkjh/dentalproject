import assert from 'node:assert/strict';
import test from 'node:test';
import type { User } from '@supabase/supabase-js';
import { LINKED_LOGIN_SECURED_KEY, hasUnsecuredPassword, socialLoginAt } from '../src/lib/linked-login';
import { secureLinkedLogin } from '../src/lib/linked-login-server';

const LOGIN_AT = 1_798_430_000;
const token = (amr: unknown) => `h.${Buffer.from(JSON.stringify({ amr, name: '한글이름' })).toString('base64url')}.s`;
const social = token([{ method: 'oauth', timestamp: LOGIN_AT }]);
const byPassword = token([{ method: 'password', timestamp: LOGIN_AT }]);
const linked = { id: 'owner', app_metadata: { provider: 'email', providers: ['email', 'kakao'] } } as unknown as User;

type Failure = { status?: number; code?: string } | null;
function fakes({ accessToken = social, updateError = null, adminError = null }: { accessToken?: string; updateError?: Failure; adminError?: Failure } = {}) {
  const calls: { name: string; args: unknown[] }[] = [];
  const record = (name: string, result: unknown) => async (...args: unknown[]) => { calls.push({ name, args }); return result; };
  const sb = { auth: {
    getSession: async () => ({ data: { session: { access_token: accessToken } } }),
    updateUser: record('본인 비밀번호 변경', { error: updateError }),
  } };
  const admin = {
    auth: { admin: { updateUserById: record('서버 변경', { error: adminError }) } },
    from: (table: string) => ({ delete: () => ({ eq: (_c: string, user: string) => ({ lt: record(`${table} 삭제 ${user}`, { error: null }) }) }) }),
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
  assert.equal(socialLoginAt(social), LOGIN_AT);
  assert.equal(socialLoginAt(byPassword), null);
  assert.equal(socialLoginAt(token([{ method: 'oauth', timestamp: LOGIN_AT }, { method: 'password', timestamp: 1 }])), null);
  for (const broken of [undefined, null, '', 'abc', 'a.b.c', token('oauth'), token([{ method: 'oauth' }])]) assert.equal(socialLoginAt(broken), null);
});

test('진짜 주인이 카카오로 들어오면 비밀번호를 바꾸고 그전에 등록된 기기를 지우고 표시를 남긴다', async () => {
  const { calls, run } = fakes();
  assert.equal(await run(), 'secured');
  assert.deepEqual(calls.map((call) => call.name), ['본인 비밀번호 변경', 'push_devices 삭제 owner', '서버 변경']);
  assert.ok(((calls[0].args[0] as { password: string }).password).length >= 32);
  assert.deepEqual(calls[1].args, ['updated_at', new Date(LOGIN_AT * 1000).toISOString()]);
  assert.deepEqual(Object.keys(calls[2].args[1] as object), ['app_metadata']);
});

test('비밀번호로 들어온 사람은 진짜 주인을 내보낼 수 없다', async () => {
  const { calls, run } = fakes({ accessToken: byPassword });
  assert.equal(await run(), 'skip');
  assert.equal(calls.length, 0);
});

test('본인 변경이 거절되면(2단계 인증이 걸린 경우 등) 서버 권한으로 바꾸고 다시 로그인하게 한다', async () => {
  const { calls, run } = fakes({ updateError: { status: 401, code: 'insufficient_aal' } });
  assert.equal(await run(), 'relogin');
  const change = calls[1].args[1] as { password: string; app_metadata: Record<string, string> };
  assert.ok(change.password.length >= 32);
  assert.ok(change.app_metadata[LINKED_LOGIN_SECURED_KEY]);
});

test('연결이 잠시 끊기면 로그인을 끊지 않고 다음에 다시 시도한다', async () => {
  for (const updateError of [{ status: 0 }, { status: 503 }, { status: 429 }, {}]) {
    const { calls, run } = fakes({ updateError });
    assert.equal(await run(), 'failed');
    assert.equal(calls.length, 1);
  }
  assert.equal(await fakes({ updateError: { status: 401 }, adminError: { status: 500 } }).run(), 'failed');
});
