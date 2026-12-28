import { randomBytes } from 'crypto';
import type { SupabaseClient, User } from '@supabase/supabase-js';
import { LINKED_LOGIN_SECURED_KEY, hasUnsecuredPassword, socialLoginAt } from '@/lib/linked-login';

/** skip 할 일 없음 · secured 정리함 · relogin 정리했지만 이 기기도 로그아웃됨 · failed 실패(다음에 다시 시도) */
export type LinkedLoginResult = 'skip' | 'secured' | 'relogin' | 'failed';

// 아무도 모르는 비밀번호. 비밀번호 규칙(대소문자·숫자·기호)이 켜져 있어도 통과하도록 끝에 붙인다
const unknownPassword = () => `${randomBytes(24).toString('base64url')}aA1!`;

/**
 * 카카오·애플로 로그인한 사람의 계정에 확인되지 않은 예전 이메일 비밀번호가 남아 있으면 못 쓰게 한다.
 * sb 는 그 사람의 로그인, user 는 방금 getUser() 로 확인한 값이어야 한다. 예외를 던지지 않는다.
 */
export async function secureLinkedLogin(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  sb: SupabaseClient<any>,
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  admin: SupabaseClient<any>,
  user: User
): Promise<LinkedLoginResult> {
  if (!hasUnsecuredPassword(user)) return 'skip';
  try {
    const { data: { session } } = await sb.auth.getSession();
    const loginAt = socialLoginAt(session?.access_token);
    if (loginAt === null) return 'skip';

    const mark = { [LINKED_LOGIN_SECURED_KEY]: new Date().toISOString() };
    let result: LinkedLoginResult = 'secured';

    // 본인 로그인으로 비밀번호를 바꾸면 Supabase 가 이 기기만 남기고 나머지 로그인과 걸려 있던 이메일 변경을 모두 없앤다
    const { error } = await sb.auth.updateUser({ password: unknownPassword() });
    if (error) {
      // 연결 문제면 다음에 다시. 그 밖(먼저 가입한 사람이 2단계 인증을 걸어 둔 경우 등)은 서버 권한으로 바꾼다 — 이 기기도 로그아웃된다
      if (!error.status || error.status >= 500 || error.status === 429) {
        console.error('[linked-login] 비밀번호 정리 실패', error.status ?? '', error.code ?? '');
        return 'failed';
      }
      const { error: adminError } = await admin.auth.admin.updateUserById(user.id, {
        password: unknownPassword(),
        app_metadata: mark,
      });
      if (adminError) {
        console.error('[linked-login] 비밀번호 정리 실패(서버)', adminError.status ?? '', adminError.code ?? '');
        return 'failed';
      }
      result = 'relogin';
    }

    // 먼저 가입한 사람의 휴대폰으로 예약 알림이 가지 않게, 이번 로그인 전에 등록된 기기를 지운다(이 휴대폰은 로그인 뒤 다시 등록된다)
    const { error: deviceError } = await admin
      .from('push_devices')
      .delete()
      .eq('user_id', user.id)
      .lt('updated_at', new Date(loginAt * 1000).toISOString());
    if (deviceError) console.error('[linked-login] 예전 기기 정리 실패', deviceError.code ?? '');

    if (result === 'secured') {
      // 표시를 못 남기면 다음 로그인 때 한 번 더 정리한다(해가 없다)
      const { error: markError } = await admin.auth.admin.updateUserById(user.id, { app_metadata: mark });
      if (markError) console.error('[linked-login] 표시 저장 실패', markError.status ?? '', markError.code ?? '');
    }
    return result;
  } catch (error) {
    console.error('[linked-login] 비밀번호 정리 실패', error instanceof Error ? error.name : '');
    return 'failed';
  }
}
