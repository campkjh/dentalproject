/**
 * 이메일 가입(/api/auth/signup)은 메일 주인인지 확인하지 않는다. 그래서 남의 이메일로 먼저 가입해 둔 뒤,
 * 진짜 주인이 같은 이메일의 카카오·애플로 들어와 한 계정으로 이어지면 먼저 가입한 사람도 비밀번호로 계속 들어올 수 있다.
 * → 카카오·애플로 이메일 주인임이 확인되면 예전 비밀번호를 못 쓰게 하고 다른 기기의 로그인을 끊는다(linked-login-server.ts).
 * 여기 함수들은 브라우저와 서버가 함께 쓴다.
 */
export const LINKED_LOGIN_SECURED_KEY = 'linked_login_secured_at';

type AuthUserLike = {
  email?: string | null;
  app_metadata?: Record<string, unknown> | null;
  identities?: { provider?: string; identity_data?: Record<string, unknown> | null }[] | null;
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
 * 이어진 카카오·애플이 정말 이 이메일 주인의 것인지.
 * 먼저 가입한 사람은 자기 카카오를 이 계정에 직접 붙여 둘 수도 있다(인증 서버가 막지 않는다). 그때는 이메일이 계정과 다르다.
 * owner 모두 계정 이메일과 같다 · unknown 같은 것이 없다(판단하지 않는다) · conflict 주인 것과 남의 것이 섞여 있다
 */
export function socialOwnership(user: AuthUserLike | null | undefined): 'owner' | 'unknown' | 'conflict' {
  const email = user?.email?.toLowerCase();
  const socials = (user?.identities ?? []).filter((identity) => identity.provider === 'kakao' || identity.provider === 'apple');
  const owned = socials.filter(({ identity_data: data }) =>
    data?.email_verified === true && typeof data.email === 'string' && data.email.toLowerCase() === email);
  if (!email || owned.length === 0) return 'unknown';
  return owned.length === socials.length ? 'owner' : 'conflict';
}

/**
 * 카카오·애플로 로그인한 세션인지. 비밀번호로 들어온 쪽이 정리를 시키면 진짜 주인이 쫓겨나므로 반드시 구분한다.
 */
export function isSocialSession(accessToken: string | null | undefined): boolean {
  try {
    const part = (accessToken ?? '').split('.')[1];
    const claims = JSON.parse(atob(part.replace(/-/g, '+').replace(/_/g, '/'))) as {
      amr?: { method?: string }[];
    };
    if (!Array.isArray(claims.amr) || claims.amr.some((entry) => entry.method === 'password')) return false;
    return claims.amr.some((entry) => entry.method === 'oauth');
  } catch {
    return false;
  }
}
