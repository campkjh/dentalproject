/**
 * 본인인증에서 브라우저·서버가 같이 쓰는 순수 함수. 시크릿·DB 접근이 없으므로 어디서든 import 해도 된다.
 */

/** 이용 가능한 최소 만 나이 — 피부·미용 시술 플랫폼이라 성인만 가입한다. */
export const MIN_AGE = 19;

/**
 * 포트원 본인인증 ID 형식. NHN KCP는 '영문 대소문자·숫자만, 40자 이하'만 받으므로
 * 밑줄·하이픈 없이 'idv' + 영숫자로 만든다(서버는 'idv' + 32hex = 35자를 발급).
 */
export const IDV_ID_PATTERN = /^idv[A-Za-z0-9]{8,37}$/;

export function isIdentityVerificationId(value: unknown): value is string {
  return typeof value === 'string' && IDV_ID_PATTERN.test(value);
}

/**
 * 같은 사이트 안의 경로인지. '//evil.com', '/\evil.com' 처럼 브라우저가 다른 사이트로 해석하는 값은 막는다.
 * 탭·줄바꿈은 브라우저가 지우고 읽어서('/<탭>/evil.com' → '//evil.com') 제어문자도 막는다.
 */
export function isSameSitePath(path: unknown): path is string {
  if (typeof path !== 'string' || !path.startsWith('/') || path.startsWith('//')) return false;
  if (path.includes('\\') || /[\u0000-\u001F\u007F]/.test(path)) return false;
  // '/.//evil.com' 처럼 점을 정리하고 나면 '//evil.com' 이 되는 값
  return !new URL(path, 'https://site.invalid').pathname.startsWith('//');
}

/** 인증 후 돌아갈 경로. 같은 사이트 안의 경로만 허용한다. */
export function safeNextPath(path: string | null | undefined): string {
  if (!isSameSitePath(path)) return '/';
  if (path === '/verify-identity' || path.startsWith('/verify-identity?') || path.startsWith('/verify-identity/')) return '/';
  return path;
}

/**
 * 한국 시간 기준 만 나이. 생년월일이 'YYYY-MM-DD' 형식의 실제 날짜가 아니면 null —
 * 이상한 값이 NaN이 되어 나이 검사를 통과하는 일이 없게 한다.
 */
export function koreanAge(birthDate: string, now = new Date()): number | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(birthDate ?? '');
  if (!match) return null;
  const y = Number(match[1]);
  const m = Number(match[2]);
  const d = Number(match[3]);
  const probe = new Date(Date.UTC(y, m - 1, d));
  if (probe.getUTCFullYear() !== y || probe.getUTCMonth() !== m - 1 || probe.getUTCDate() !== d) return null;

  const kst = new Date(now.getTime() + 9 * 60 * 60 * 1000);
  const ty = kst.getUTCFullYear();
  const tm = kst.getUTCMonth() + 1;
  const td = kst.getUTCDate();
  const age = ty - y - (tm < m || (tm === m && td < d) ? 1 : 0);
  return age >= 0 ? age : null;
}

/**
 * KCP 인증 창을 앱 안에서 열지 못하는 예전 안드로이드 앱(Play 1.0.4 이하)인지.
 * 예전 앱은 UA 끝에 버전 없이 ' DentalApp'만 붙이고, 새 앱은 ' DentalApp/<버전>'을 붙인다. iOS 앱은 'MyDocApp/…'이라 해당하지 않는다.
 */
export function isLegacyAndroidAppUA(userAgent: string | null | undefined): boolean {
  const ua = (userAgent ?? '').trim();
  return /\bAndroid\b/.test(ua) && / DentalApp$/.test(ua);
}

/** 쉼표로 나열한 계정 ID 목록(환경변수)에 이 계정이 있는지 */
export function isListedUserId(list: string | null | undefined, userId: string): boolean {
  if (!userId) return false;
  return (list ?? '').split(',').some((id) => id.trim().toLowerCase() === userId.toLowerCase());
}

/** A browser history entry is never proof of identity. A pending ID only authorizes a server lookup. */
export function identityReturnAction(
  status: { loggedIn?: boolean; verified?: boolean } | null,
  id: string | null, cancelled: boolean,
) {
  if (status?.loggedIn === false) return 'signed_out';
  if (status?.loggedIn === true && status.verified === true) return 'complete';
  if (cancelled) return 'cancelled';
  if (isIdentityVerificationId(id)) return 'confirm';
  return status ? 'idle' : 'unavailable';
}
