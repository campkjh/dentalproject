import { randomBytes } from 'crypto';
import type { SupabaseClient, User } from '@supabase/supabase-js';
import { LINKED_LOGIN_SECURED_KEY, hasUnsecuredPassword, isSocialSession, socialOwnership } from '@/lib/linked-login';

/**
 * skip 할 일 없음 · secured 정리함 · relogin 정리했지만 이 기기도 로그아웃됨 · failed 실패(다음에 다시 시도)
 * blocked 남의 카카오·애플이 함께 붙어 있어 이 계정을 쓰게 하면 안 됨(고객센터 확인)
 */
export type LinkedLoginResult = 'skip' | 'secured' | 'relogin' | 'failed' | 'blocked';

// 아무도 모르는 비밀번호. 비밀번호 규칙(대소문자·숫자·기호)이 켜져 있어도 통과하도록 끝에 붙인다
const unknownPassword = () => `${randomBytes(24).toString('base64url')}aA1!`;

function blocked(userId: string): LinkedLoginResult {
  console.error('[linked-login] 이메일이 다른 카카오·애플이 함께 붙은 계정', userId);
  return 'blocked';
}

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
    if (!isSocialSession(session?.access_token)) return 'skip';
    const ownership = socialOwnership(user);
    if (ownership === 'unknown') return 'skip';
    if (ownership === 'conflict') return blocked(user.id);

    let result: LinkedLoginResult = 'secured';

    // 본인 로그인으로 비밀번호를 바꾸면 Supabase 가 이 기기만 남기고 나머지 로그인을 모두 끊는다
    const { error } = await sb.auth.updateUser({ password: unknownPassword() });
    if (error) {
      // 연결 문제면 다음에 다시. 그 밖(먼저 가입한 사람이 2단계 인증을 걸어 둔 경우 등)은 서버 권한으로 바꾼다 — 이 기기도 로그아웃된다
      if (!error.status || error.status >= 500 || error.status === 429) {
        console.error('[linked-login] 비밀번호 정리 실패', error.status ?? '', error.code ?? '');
        return 'failed';
      }
      const { error: adminError } = await admin.auth.admin.updateUserById(user.id, { password: unknownPassword() });
      if (adminError) {
        console.error('[linked-login] 비밀번호 정리 실패(서버)', adminError.status ?? '', adminError.code ?? '');
        return 'failed';
      }
      result = 'relogin';
    }

    // 먼저 가입한 사람의 휴대폰으로 예약 알림이 가지 않게 등록된 기기를 모두 지운다. 다른 기기는 어차피 로그아웃됐고,
    // 이 휴대폰은 화면(SessionProvider·새 페이지)이 바로 다시 등록한다
    const { error: deviceError } = await admin.from('push_devices').delete().eq('user_id', user.id);
    if (deviceError) console.error('[linked-login] 예전 기기 정리 실패', deviceError.code ?? '');

    // 비밀번호를 바꾸기 직전에 남의 카카오가 붙었을 수 있어, 다른 로그인이 모두 끊긴 지금 한 번 더 본 뒤에만 끝난 것으로 표시한다.
    // 표시를 못 남기면 다음 로그인 때 다시 정리한다(해가 없다)
    const { data: latest } = await admin.auth.admin.getUserById(user.id);
    const after = socialOwnership(latest?.user);
    if (after === 'conflict') return blocked(user.id);
    if (after === 'owner') {
      // 이메일을 같은 값으로 다시 저장하면 먼저 가입한 사람이 신청해 둔 이메일 변경도 지워진다
      const { error: markError } = await admin.auth.admin.updateUserById(user.id, {
        email: user.email,
        email_confirm: true,
        app_metadata: { [LINKED_LOGIN_SECURED_KEY]: new Date().toISOString() },
      });
      if (markError) console.error('[linked-login] 표시 저장 실패', markError.status ?? '', markError.code ?? '');
    }
    return result;
  } catch (error) {
    console.error('[linked-login] 비밀번호 정리 실패', error instanceof Error ? error.name : '');
    return 'failed';
  }
}
