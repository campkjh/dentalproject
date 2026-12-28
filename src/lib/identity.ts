/**
 * 휴대폰 본인인증(포트원 V2 + NHN KCP, PASS·통신 3사·알뜰폰) 서버 헬퍼. 시크릿키를 쓰므로 서버에서만 import 한다.
 *
 * 켜는 조건(모두 있어야 인증을 요구한다 — 로그인한 고객의 화면 전체와 예약·상담·글·댓글·후기 작성):
 *   IDENTITY_VERIFICATION_REQUIRED=true
 *   PORTONE_API_SECRET                  — 포트원 콘솔 > 결제 연동 > 연동 정보 > 식별코드·API Keys > V2 API Secret
 *   NEXT_PUBLIC_PORTONE_STORE_ID         — 같은 화면의 상점 아이디(store-…)
 *   NEXT_PUBLIC_PORTONE_IDV_CHANNEL_KEY  — 채널 관리의 NHN KCP '본인인증' 채널 키(channel-key-…)
 * 하나라도 없으면 인증을 요구하지 않는다(계약 전 배포해도 서비스는 그대로).
 *
 * 켠 뒤의 예외(선택):
 *   IDENTITY_ENFORCE_LEGACY_ANDROID=true — 인증 창을 못 여는 예전 안드로이드 앱에도 요구한다(기본은 미룸)
 *   IDENTITY_EXEMPT_USER_IDS             — 스토어 심사용 계정 ID(쉼표로 구분). 한국 휴대폰이 없는 심사자만을 위한 값이다
 */
import { createHash, createHmac, timingSafeEqual } from 'crypto';
import { headers } from 'next/headers';
import { NextResponse } from 'next/server';
import { MIN_AGE, isLegacyAndroidAppUA, isListedUserId, koreanAge } from '@/lib/identity-shared';
import { createAdminClient } from '@/lib/supabase/server';

export { MIN_AGE, koreanAge };

/** 인증 완료 후 이 시간 안에 확인(저장)해야 한다. */
const VERIFICATION_MAX_AGE_MS = 30 * 60 * 1000;

/**
 * 인증을 시작한 계정에만 결과를 인정하기 위한 쿠키(/api/identity/start 가 발급).
 * 값은 `인증ID.발급시각.서명` — 서버 비밀키로 서명하므로 사용자가 쿠키를 직접 만들어 남의 인증 ID를 끼워 넣을 수 없다.
 */
export const IDV_PENDING_COOKIE = 'mydoc_idv_pending';
export const IDV_PENDING_COOKIE_PATH = '/api/identity';
export const IDV_PENDING_MAX_AGE_S = 30 * 60;

function pendingSecret() {
  return process.env.IDENTITY_COOKIE_SECRET || process.env.SUPABASE_SERVICE_ROLE_KEY || '';
}

function pendingMac(userId: string, identityVerificationId: string, issuedAt: number) {
  return createHmac('sha256', pendingSecret())
    .update(`idv-pending:${userId}.${identityVerificationId}.${issuedAt}`)
    .digest('base64url');
}

export function signPendingCookie(userId: string, identityVerificationId: string, issuedAt = Date.now()) {
  if (!pendingSecret()) return null;
  return `${identityVerificationId}.${issuedAt}.${pendingMac(userId, identityVerificationId, issuedAt)}`;
}

/** 쿠키가 이 계정이 방금(30분 안에) 서버에서 발급받은 그 인증 ID 것인지 */
export function verifyPendingCookie(cookie: string | undefined, userId: string, identityVerificationId: string) {
  if (!cookie || !pendingSecret()) return false;
  const [id, issuedAtRaw, mac, ...rest] = cookie.split('.');
  if (rest.length > 0 || id !== identityVerificationId || !/^\d{13}$/.test(issuedAtRaw ?? '') || !mac) return false;
  const issuedAt = Number(issuedAtRaw);
  const age = Date.now() - issuedAt;
  if (age < 0 || age > IDV_PENDING_MAX_AGE_S * 1000) return false;
  const expected = Buffer.from(pendingMac(userId, id, issuedAt));
  const actual = Buffer.from(mac);
  return expected.length === actual.length && timingSafeEqual(expected, actual);
}

export function isIdentityVerificationRequired() {
  return (
    process.env.IDENTITY_VERIFICATION_REQUIRED === 'true' &&
    Boolean(process.env.PORTONE_API_SECRET) &&
    Boolean(process.env.NEXT_PUBLIC_PORTONE_STORE_ID) &&
    Boolean(process.env.NEXT_PUBLIC_PORTONE_IDV_CHANNEL_KEY)
  );
}

/** 인증 창을 열 수 있을 만큼 설정됐는지(강제 여부와 무관) */
export function isIdentityVerificationConfigured() {
  return (
    Boolean(process.env.PORTONE_API_SECRET) &&
    Boolean(process.env.NEXT_PUBLIC_PORTONE_STORE_ID) &&
    Boolean(process.env.NEXT_PUBLIC_PORTONE_IDV_CHANNEL_KEY)
  );
}

export type VerifiedCustomer = {
  name: string;
  phoneNumber?: string | null;
  birthDate: string; // YYYY-MM-DD
  gender?: string | null;
  isForeigner?: boolean | null;
  operator?: string | null; // KCP: 항상 제공
  di?: string | null; // KCP: 항상 제공(사이트별 값)
  ci: string; // KCP: '가맹점 설정에 따라 제공' — 계약 때 CI 제공을 신청해야 한다
};

const GENERIC_FAIL = '본인인증 결과를 확인하지 못했어요. 잠시 후 다시 시도해 주세요.';

/** 포트원에 인증 결과를 직접 조회한다(클라이언트가 넘긴 값은 믿지 않는다). */
export async function fetchIdentityVerification(
  identityVerificationId: string
): Promise<{ ok: true; customer: VerifiedCustomer } | { ok: false; message: string }> {
  const secret = process.env.PORTONE_API_SECRET;
  if (!secret) return { ok: false, message: '본인인증 설정이 완료되지 않았습니다.' };

  const storeId = process.env.NEXT_PUBLIC_PORTONE_STORE_ID;
  const url =
    `https://api.portone.io/identity-verifications/${encodeURIComponent(identityVerificationId)}` +
    (storeId ? `?storeId=${encodeURIComponent(storeId)}` : '');

  let res: Response;
  try {
    res = await fetch(url, {
      headers: { Authorization: `PortOne ${secret}` },
      cache: 'no-store',
      signal: AbortSignal.timeout(10_000),
    });
  } catch (error) {
    console.error('[identity] PortOne 조회 실패', (error as Error)?.name);
    return { ok: false, message: GENERIC_FAIL };
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    // 401/403은 API Secret 만료·오설정 — 운영자가 알아야 하므로 로그를 남기고, 고객에게는 일반 문구만 보인다
    console.error('[identity] PortOne 조회 오류', res.status, data?.type ?? '');
    return { ok: false, message: GENERIC_FAIL };
  }
  if (data?.status !== 'VERIFIED') {
    return { ok: false, message: '본인인증이 완료되지 않았어요.' };
  }

  // 우리 본인인증 채널에서 끝난 건인지 — fail-closed: 채널 정보나 채널 키가 없거나, 설정한 채널 키와 다르면 거부한다
  const channel = data?.channel as { type?: string; key?: string } | undefined;
  const expectedChannelKey = process.env.NEXT_PUBLIC_PORTONE_IDV_CHANNEL_KEY;
  if (!expectedChannelKey || !channel?.key || channel.key !== expectedChannelKey) {
    console.error('[identity] 채널 확인 실패', channel?.key ? '다른 채널' : '채널 정보 없음', channel?.type ?? '');
    return { ok: false, message: '본인인증을 다시 진행해 주세요.' };
  }
  // 실연동(LIVE) 채널 건만 받는다 — 채널 종류가 없거나 모르는 값이면 거부한다(fail-closed).
  // 테스트 채널(TEST)은 운영과 다른 DB를 쓰는 로컬·프리뷰에서 IDENTITY_ALLOW_TEST_CHANNEL=true 일 때만 허용한다.
  // 운영(Vercel VERCEL_ENV=production, 또는 Vercel 밖에서 NODE_ENV=production 으로 VERCEL_ENV 없이 실행)에서는 설정과 상관없이 거부한다.
  const isProductionRuntime =
    process.env.VERCEL_ENV === 'production' || (!process.env.VERCEL_ENV && process.env.NODE_ENV === 'production');
  const allowTestChannel = process.env.IDENTITY_ALLOW_TEST_CHANNEL === 'true' && !isProductionRuntime;
  const channelAccepted = channel.type === 'LIVE' || (channel.type === 'TEST' && allowTestChannel);
  if (!channelAccepted) {
    console.error('[identity] 채널 종류 거부', channel.type ?? '(없음)');
    return { ok: false, message: '본인인증을 다시 진행해 주세요.' };
  }

  const customer = data?.verifiedCustomer as Partial<VerifiedCustomer> | undefined;
  const missing = (['name', 'birthDate', 'ci'] as const).filter((key) => !customer?.[key]);
  if (missing.length > 0) {
    // CI가 빠졌다면 KCP 가맹점 설정에서 CI 제공이 꺼져 있는 것 — 계약·설정 확인 필요
    console.error('[identity] 인증 결과 필수 항목 누락', missing.join(','));
    return { ok: false, message: GENERIC_FAIL };
  }
  if (koreanAge(customer!.birthDate!) === null) {
    console.error('[identity] 생년월일 형식 오류');
    return { ok: false, message: GENERIC_FAIL };
  }

  // 오래된 인증 결과를 다시 쓰지 못하게 — 방금(30분 이내) 끝난 인증만 받는다
  const verifiedAt = Date.parse(data?.verifiedAt ?? data?.statusChangedAt ?? '');
  if (!Number.isFinite(verifiedAt) || Date.now() - verifiedAt > VERIFICATION_MAX_AGE_MS) {
    return { ok: false, message: '본인인증 시간이 지났어요. 다시 인증해 주세요.' };
  }
  return { ok: true, customer: customer as VerifiedCustomer };
}

export function hashCi(ci: string) {
  return createHash('sha256').update(ci).digest('hex');
}

const HOSPITAL_CI_PREFIX = 'hospital:';

/**
 * 병원 계정(승인된 병원 운영자·소속 의사)용 CI 해시. 계정 ID 를 섞어 이 계정에서만 같은 값이 나온다 —
 * 원장·의사가 고객 계정에서 이미 인증했거나 병원 계정이 둘이어도 '중복 명의'로 병원 관리 화면이 막히지 않게 한다.
 * 고객 계정끼리의 중복 가입 방지(hashCi 의 unique)는 그대로다. 앞의 'hospital:' 표시로 병원용 기록을 구분해,
 * 병원을 나가 고객이 된 계정은 이 기록을 인정하지 않고 고객으로 다시 인증하게 한다(getIdentityStatus).
 */
export function hashHospitalCi(ci: string, userId: string) {
  return HOSPITAL_CI_PREFIX + createHash('sha256').update(`hospital:${userId}:${ci}`).digest('hex');
}

/* eslint-disable @typescript-eslint/no-explicit-any */
/**
 * 인증 여부를 판단할 조회가 실패했다. '미인증'으로 처리하면 이미 인증한 회원과 면제 계정까지 인증 화면으로 쫓겨나므로
 * 판단하지 않고 던진다 — 화면(IdentityGate)은 그대로 두고, 쓰기 API 는 잠시 후 다시 시도하게 한다.
 */
export class IdentityLookupError extends Error {}

function assertLookup(what: string, error: { code?: string } | null | undefined) {
  if (!error) return;
  console.error('[identity] 상태 조회 실패', what, error.code ?? '');
  throw new IdentityLookupError(what);
}

/** 의사 계정이 '승인된' 병원에 소속돼 있는지 — 입점 심사 중인 병원이 스스로 의사 권한을 만든 경우를 뺀다 */
async function isDoctorAtApprovedHospital(admin: any, userId: string) {
  let { data: doctors, error } = await admin
    .from('doctors')
    .select('hospital_id')
    .eq('user_id', userId)
    .eq('member_status', 'active');
  if (error && `${error.message ?? ''}`.includes('member_status')) {
    // member_status 컬럼이 없는 DB(0009 이전) — 소속 여부만 본다
    ({ data: doctors, error } = await admin.from('doctors').select('hospital_id').eq('user_id', userId));
  }
  assertLookup('doctors', error);
  if (!Array.isArray(doctors)) return false;
  const hospitalIds = doctors.map((d: { hospital_id?: string | null }) => d.hospital_id).filter(Boolean);
  if (hospitalIds.length === 0) return false;
  const { data: approved, error: approvedError } = await admin
    .from('hospitals')
    .select('id')
    .in('id', hospitalIds)
    .eq('status', 'approved')
    .limit(1)
    .maybeSingle();
  assertLookup('hospitals', approvedError);
  return Boolean(approved);
}

/**
 * '승인된' 병원의 운영자이거나 소속 의사인 계정인지. 입점 신청만 한 계정(심사 중·반려·정지)은 아니다.
 * (is_doctor 는 0032 트리거로 서버만 바꿀 수 있다.) 조회가 실패하면 IdentityLookupError 를 던진다.
 */
export async function isHospitalAccount(admin: any, userId: string): Promise<boolean> {
  const [profileRes, hospitalRes] = await Promise.all([
    admin.from('profiles').select('is_doctor').eq('id', userId).maybeSingle(),
    admin.from('hospitals').select('id').eq('owner_id', userId).eq('status', 'approved').limit(1).maybeSingle(),
  ]);
  assertLookup('hospitals', hospitalRes.error);
  if (hospitalRes.data) return true;
  assertLookup('profiles', profileRes.error);
  return Boolean(profileRes.data?.is_doctor) && (await isDoctorAtApprovedHospital(admin, userId));
}

/** 예전 안드로이드 앱은 새 버전이 퍼질 때까지 인증을 미룬다 — 인증 창이 외부 브라우저로 나가 끝낼 수 없어 앱에 갇힌다. */
async function isDeferredLegacyAndroid() {
  if (process.env.IDENTITY_ENFORCE_LEGACY_ANDROID === 'true') return false;
  return isLegacyAndroidAppUA((await headers()).get('user-agent'));
}

/**
 * 이 사용자가 지금 본인인증을 해야 하는지. 언제 가입했는지와 상관없이 인증 기록이 없으면 요구한다.
 * 고객뿐 아니라 병원 계정(승인된 병원 운영자·소속 의사)도 인증한다. 관리자와 심사용 계정만 면제한다(is_admin 은 0032 트리거로 서버만 바꿀 수 있다).
 * hospital: 병원 계정이면 true — IdentityGate 가 병원 화면(/partner)에서도 인증 화면으로 보낼지 정하는 값(인증이 필요할 때만 조회한다).
 * 판단에 필요한 조회가 실패하면 IdentityLookupError 를 던진다.
 */
export async function getIdentityStatus(admin: any, userId: string) {
  if (!isIdentityVerificationRequired()) return { required: false, verified: false, exempt: false, hospital: false };
  const [profileRes, verificationRes] = await Promise.all([
    admin.from('profiles').select('is_admin').eq('id', userId).maybeSingle(),
    admin.from('identity_verifications').select('ci_hash').eq('user_id', userId).maybeSingle(),
  ]);
  // 인증 기록이 있으면 면제 조회가 실패했어도 통과다. 병원용 기록은 지금도 병원 계정일 때만 인정한다
  const ciHash: string | undefined = verificationRes.data?.ci_hash;
  if (ciHash && (!ciHash.startsWith(HOSPITAL_CI_PREFIX) || (await isHospitalAccount(admin, userId)))) {
    return { required: true, verified: true, exempt: false, hospital: false };
  }
  assertLookup('identity_verifications', verificationRes.error);
  assertLookup('profiles', profileRes.error);

  const exempt = Boolean(profileRes.data?.is_admin) || isListedUserId(process.env.IDENTITY_EXEMPT_USER_IDS, userId);
  if (exempt || (await isDeferredLegacyAndroid())) return { required: false, verified: false, exempt, hospital: false };
  return { required: true, verified: false, exempt: false, hospital: await isHospitalAccount(admin, userId) };
}

/**
 * 고객 쓰기 API 맨 앞에서 부른다. 본인인증(만 19세 이상)이 필요한데 안 했으면 403 응답을, 아니면 null 을 돌려준다.
 * 화면의 IdentityGate 를 건너뛴 직접 호출도 여기서 막는다.
 */
export async function identityRequiredResponse(userId: string, action = '이 기능을 이용할') {
  if (!isIdentityVerificationRequired()) return null;
  let status: Awaited<ReturnType<typeof getIdentityStatus>>;
  try {
    status = await getIdentityStatus(await createAdminClient(), userId);
  } catch (error) {
    if (!(error instanceof IdentityLookupError)) throw error;
    return NextResponse.json({ error: '잠시 후 다시 시도해 주세요.' }, { status: 503 });
  }
  if (status.required && !status.verified) {
    return NextResponse.json(
      { error: `본인인증 후 ${action} 수 있어요.`, code: 'IDENTITY_REQUIRED' },
      { status: 403 }
    );
  }
  return null;
}
