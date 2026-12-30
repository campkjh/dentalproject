/**
 * 켜 둔 앱·브라우저 탭을 새 배포본으로 바꾼다.
 *
 * Vercel Skew Protection 때문에 열린 화면은 처음 받은 배포본에 묶여 있다. 앱을 끄지 않으면 배포한 뒤에도 예전 화면이 계속 나온다.
 * (우리가 직접 부르는 fetch 는 묶이지 않아 최신 배포본이 답한다 → /api/version 으로 새 버전을 알아낸다)
 *
 * 새로고침하면 화면에만 있던 내용이 사라진다. 그래서 되돌아왔을 때나 한참 쉬고 있을 때, 잃을 것이 없는 화면에서만 바꾼다.
 */

/** 이 화면이 만들어진 배포본. 빈 값(로컬)이면 아무 일도 하지 않는다. */
export const APP_VERSION = process.env.MYDOC_APP_VERSION ?? '';

/** 되돌아온 직후에는 알림 이동·로그인 결과처럼 앱이 화면을 옮길 수 있어 조금 기다렸다 확인한다 */
export const RESUME_SETTLE_MS = 1_500;
/** 켜 둔 채로 이만큼 아무것도 누르지 않으면 쉬는 것으로 본다(접수대 PC 등) */
export const IDLE_MS = 5 * 60_000;
/** 쉬는 동안 새 버전을 다시 묻는 간격 */
export const IDLE_CHECK_MS = 10 * 60_000;
/** 되돌아왔을 때 바로 확인하지 못했으면(누르는 중·알림 이동 중) 이만큼 손을 뗀 뒤 다시 한다. 짧으면 읽는 도중에 바뀐다 */
export const RETRY_QUIET_MS = 60_000;
/** 통신이 끊겨 답을 못 받았을 때 다시 묻는 간격 */
export const RETRY_FAILED_MS = 60_000;

// 보기만 하는 화면. 예약·결제·가입·인증·글쓰기·수정 화면은 넣지 않는다(적지 않은 화면은 새로고침하지 않는다).
const SAFE_PATHS = new Set([
  '/', '/reservations', '/wishlist', '/community', '/magazine', '/notifications', '/terms',
  '/mypage', '/mypage/announcements', '/mypage/coupons', '/mypage/faq', '/mypage/notifications', '/mypage/payments', '/mypage/points',
  '/partner', '/partner/account', '/partner/reservations', '/partner/notices',
]);
const SAFE_DETAIL = /^\/(?:reservations|product|hospital\/detail|doctor|magazine|notifications|terms|mypage\/announcements|partner\/reservations|partner\/customers)\/[^/]+$/;

export function isUpdateSafePath(pathname: string): boolean {
  const path = pathname.length > 1 ? pathname.replace(/\/+$/, '') : pathname;
  return SAFE_PATHS.has(path) || SAFE_DETAIL.test(path);
}

export interface AppUpdaterDeps {
  current: string;
  /** 지금 배포된 버전. 알 수 없으면 null */
  fetchLatest: () => Promise<string | null>;
  now: () => number;
  wait: (ms: number) => Promise<void>;
  isVisible: () => boolean;
  pathname: () => string;
  /** 창·메뉴가 떠 있거나 글자를 적는 칸에 커서가 있는지 */
  isBusy: () => boolean;
  /** 이미 새로고침해 본 버전 */
  readAttempt: () => string | null;
  /** 새로고침하기 전에 남긴다. 남기지 못하면(false) 새로고침이 되풀이될 수 있어 하지 않는다 */
  saveAttempt: (version: string) => boolean;
  reload: () => void;
}

export function createAppUpdater(deps: AppUpdaterDeps) {
  let lastTouch = deps.now();
  let lastCheck = deps.now();
  let holdUntil = 0;
  let edited = false;
  let checking = false;
  /** 되돌아온 뒤 아직 끝내지 못한 확인을 다시 해 볼 시각. 없으면 null */
  let retryAt: number | null = null;

  const canReload = (since: number, path: string) =>
    deps.isVisible()
    && lastTouch <= since
    && deps.now() >= holdUntil
    && !edited
    && deps.pathname() === path
    && isUpdateSafePath(path)
    && !deps.isBusy();

  const check = async (settleMs: number): Promise<boolean> => {
    if (!deps.current || checking) return false;
    checking = true;
    const since = deps.now();
    // 되돌아온 것도 쓰기 시작한 것이다 — 나가기 전에 누른 시각으로 쉬는 시간을 재지 않는다
    if (settleMs > 0) lastTouch = since;
    const path = deps.pathname();
    try {
      if (settleMs > 0) await deps.wait(settleMs);
      if (!canReload(since, path)) { retryAt = deps.now(); return false; }
      lastCheck = deps.now();
      // 답을 받지 못하면(통신 끊김) 조금 뒤 다시 묻는다
      retryAt = deps.now() + RETRY_FAILED_MS;
      const latest = await deps.fetchLatest();
      retryAt = null;
      if (!latest || latest === deps.current) return false;
      // 새로고침해도 예전 화면이 오면 끝없이 되풀이된다 → 한 버전에 한 번만
      if (deps.readAttempt() === latest) return false;
      // 답을 기다리는 사이 화면을 누르거나 옮겼으면 다음 기회로 미룬다
      if (!canReload(since, path)) { retryAt = deps.now(); return false; }
      if (!deps.saveAttempt(latest)) return false;
      deps.reload();
      return true;
    } catch {
      return false;
    } finally {
      checking = false;
    }
  };

  return {
    /** 앱·탭으로 되돌아왔을 때 */
    resume: () => check(RESUME_SETTLE_MS),
    /** 켜 둔 동안 주기적으로 */
    tick: async () => {
      if (!deps.isVisible()) return false;
      const now = deps.now();
      const quiet = now - lastTouch;
      const retry = retryAt !== null && now >= retryAt && quiet >= RETRY_QUIET_MS;
      const idle = quiet >= IDLE_MS && now - lastCheck >= IDLE_CHECK_MS;
      return retry || idle ? check(0) : false;
    },
    /** 화면을 만졌을 때 */
    touch: () => { lastTouch = deps.now(); },
    /** 글자를 적거나 무엇을 골랐을 때 — 이 화면을 떠날 때까지 새로고침하지 않는다 */
    edit: () => { lastTouch = deps.now(); edited = true; },
    /** 다른 화면으로 옮겼을 때 */
    leavePage: () => { lastTouch = deps.now(); edited = false; },
    /** 앱이 곧 다른 화면으로 옮길 때(알림을 눌러 들어온 경우 등) */
    hold: (ms: number) => { holdUntil = Math.max(holdUntil, deps.now() + ms); },
  };
}

export type AppUpdater = ReturnType<typeof createAppUpdater>;

const HOLD_EVENT = 'dental:hold-update';
/** 새로고침하기 직전에 알린다(고른 날짜 등을 남겨 두는 lib/keep-on-update.ts) */
export const BEFORE_UPDATE_EVENT = 'dental:before-update';
/** 화면을 옮기는 중이거나 서버 답을 기다리는 중이라 잠시 새로고침하면 안 될 때 부른다 */
export function holdAppUpdate(ms = 10_000) {
  if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent(HOLD_EVENT, { detail: ms }));
}
export { HOLD_EVENT };

/** 지금 배포된 버전을 묻는다. 버전을 알려 주지 않으면 null, 통신이 안 되면 던진다 */
export async function fetchLatestVersion(timeoutMs = 5_000): Promise<string | null> {
  const abort = new AbortController();
  const timer = setTimeout(() => abort.abort(), timeoutMs);
  try {
    const res = await fetch('/api/version', { cache: 'no-store', credentials: 'omit', signal: abort.signal });
    if (!res.ok) return null;
    const body = await res.json() as { version?: unknown };
    return typeof body.version === 'string' && body.version ? body.version : null;
  } finally {
    clearTimeout(timer);
  }
}

/** 새 버전이 나와 있으면 페이지를 통째로 새로 열고, 아니면 평소처럼 옮긴다(알림을 눌러 들어올 때) */
export async function openOnLatest(link: string, push: (link: string) => void, open: (link: string) => void, current = APP_VERSION) {
  const latest = current ? await fetchLatestVersion(1_500).catch(() => null) : null;
  if (latest && latest !== current) open(link);
  else push(link);
}
