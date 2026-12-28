/**
 * 이메일 가입(/api/auth/signup)은 메일 주인인지 확인하지 않는다. 그래서 남의 이메일로 먼저 가입해 둔 뒤,
 * 진짜 주인이 같은 이메일의 카카오·애플로 들어와 한 계정으로 이어지면 먼저 가입한 사람도 비밀번호로 계속 들어올 수 있다.
 * → 카카오·애플로 이메일 주인임이 확인되면 예전 비밀번호를 못 쓰게 하고 다른 기기의 로그인을 끊는다(linked-login-server.ts).
 * 여기 함수들은 브라우저와 서버가 함께 쓴다.
 */
export const LINKED_LOGIN_SECURED_KEY = 'linked_login_secured_at';

type AuthUserLike = {
  app_metadata?: Record<string, unknown> | null;
  identities?: { provider?: string }[] | null;
};

/** 이메일 비밀번호와 카카오·애플이 함께 연결됐는데 아직 예전 비밀번호를 정리하지 않은 계정인지 */
export function hasUnsecuredPassword(user: AuthUserLike | null | undefined): boolean {
  const meta = user?.app_metadata ?? {};
  if (meta[LINKED_LOGIN_SECURED_KEY]) return false;
  const providers = new Set<unknown>([
    ...(Array.isArray(meta.providers) ? meta.providers : []),
    ...(user?.identities ?? []).map((identity) => identity.provider),
  ]);
  return providers.has('email') && (providers.has('kakao') || providers.has('apple'));
}

/**
 * 카카오·애플로 로그인한 세션이면 로그인한 시각(초), 비밀번호로 로그인한 세션이거나 알 수 없으면 null.
 * 비밀번호로 들어온 쪽이 정리를 시키면 진짜 주인이 쫓겨나므로 반드시 구분한다.
 */
export function socialLoginAt(accessToken: string | null | undefined): number | null {
  try {
    const part = (accessToken ?? '').split('.')[1];
    const claims = JSON.parse(atob(part.replace(/-/g, '+').replace(/_/g, '/'))) as {
      amr?: { method?: string; timestamp?: number }[];
    };
    if (!Array.isArray(claims.amr) || claims.amr.some((entry) => entry.method === 'password')) return null;
    const social = claims.amr.find((entry) => entry.method === 'oauth');
    return typeof social?.timestamp === 'number' ? social.timestamp : null;
  } catch {
    return null;
  }
}
