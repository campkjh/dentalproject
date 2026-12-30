'use client';

import { useEffect, useRef } from 'react';
import { usePathname } from 'next/navigation';
import { APP_VERSION, BEFORE_UPDATE_EVENT, HOLD_EVENT, createAppUpdater, fetchLatestVersion, type AppUpdater as Updater } from '@/lib/app-update';

const ATTEMPT_KEY = 'mydoc:update-attempt';
const TICK_MS = 10_000;
// 누르기만 해서 고르는 칸 — 적은 글자처럼 새로고침하면 사라진다(상품 옵션, 포켓·예약내역의 고르기)
const CHOICE = '[role="checkbox"], [data-unsaved-choice]';

/** 창·메뉴·사진 크게 보기가 떠 있거나 글자를 적는 중인지 */
function isBusy(): boolean {
  if (document.querySelector('[aria-modal="true"]')) return true;
  const focused = document.activeElement;
  if (focused instanceof HTMLElement && (focused.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(focused.tagName))) return true;
  // aria-modal 을 적지 않은 창·메뉴도 있다 — 화면 가운데를 덮은 fixed 층이 있으면 떠 있는 것으로 본다
  const { innerWidth: w, innerHeight: h } = window;
  return document.elementsFromPoint(w / 2, h / 2).some((el) => {
    if (getComputedStyle(el).position !== 'fixed') return false;
    const box = el.getBoundingClientRect();
    return box.width >= w * 0.9 && box.height >= h * 0.9;
  });
}

/** 배포한 뒤에도 켜 둔 앱이 예전 화면에 머물지 않게 한다. 규칙은 lib/app-update.ts */
export default function AppUpdater() {
  const pathname = usePathname();
  const updaterRef = useRef<Updater | null>(null);

  useEffect(() => {
    if (!APP_VERSION) return;
    // 새 버전으로 바뀌었으면 표시를 지운다 — 뒤로 가기로 되살아난 예전 화면도 다시 바꿀 수 있게
    try { if (sessionStorage.getItem(ATTEMPT_KEY) === APP_VERSION) sessionStorage.removeItem(ATTEMPT_KEY); } catch { /* 저장소 막힘 */ }
    const updater = createAppUpdater({
      current: APP_VERSION,
      fetchLatest: () => fetchLatestVersion(),
      now: () => Date.now(),
      wait: (ms) => new Promise((done) => window.setTimeout(done, ms)),
      isVisible: () => document.visibilityState === 'visible',
      pathname: () => window.location.pathname,
      isBusy,
      readAttempt: () => { try { return sessionStorage.getItem(ATTEMPT_KEY); } catch { return null; } },
      saveAttempt: (version) => { try { sessionStorage.setItem(ATTEMPT_KEY, version); return sessionStorage.getItem(ATTEMPT_KEY) === version; } catch { return false; } },
      reload: () => { window.dispatchEvent(new Event(BEFORE_UPDATE_EVENT)); window.location.reload(); },
    });
    updaterRef.current = updater;

    const onVisible = () => { if (document.visibilityState === 'visible') void updater.resume(); };
    const onPageShow = (e: PageTransitionEvent) => { if (e.persisted) void updater.resume(); };
    const onTouch = () => updater.touch();
    const onEdit = () => updater.edit();
    const onClick = (e: MouseEvent) => {
      if (!(e.target instanceof Element)) return;
      if ((e.target instanceof HTMLInputElement && e.target.type === 'file') || e.target.closest(CHOICE)) updater.edit();
    };
    const onHold = (e: Event) => updater.hold((e as CustomEvent<number>).detail);
    const passive = { capture: true, passive: true } as const;
    const touches = ['pointerdown', 'touchstart', 'keydown', 'wheel'] as const;

    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('pageshow', onPageShow);
    window.addEventListener(HOLD_EVENT, onHold);
    touches.forEach((type) => document.addEventListener(type, onTouch, passive));
    document.addEventListener('input', onEdit, true);
    document.addEventListener('change', onEdit, true);
    document.addEventListener('click', onClick, true);
    const timer = window.setInterval(() => void updater.tick(), TICK_MS);
    return () => {
      updaterRef.current = null;
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('pageshow', onPageShow);
      window.removeEventListener(HOLD_EVENT, onHold);
      touches.forEach((type) => document.removeEventListener(type, onTouch, true));
      document.removeEventListener('input', onEdit, true);
      document.removeEventListener('change', onEdit, true);
      document.removeEventListener('click', onClick, true);
      window.clearInterval(timer);
    };
  }, []);

  useEffect(() => { updaterRef.current?.leavePage(); }, [pathname]);

  return null;
}
