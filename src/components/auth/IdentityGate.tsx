'use client';

/**
 * 본인인증 문 — 로그인한 고객이 아직 본인인증(만 19세 이상)을 하지 않았으면 /verify-identity 로 보낸다.
 * 카카오·애플·이메일 어떤 방식으로 가입해도 여기를 거친다. 의사·병원·관리자는 서버가 제외한다.
 * 서버 설정(IDENTITY_VERIFICATION_REQUIRED + 포트원 키)이 없으면 아무것도 하지 않는다.
 */
import { useEffect, useRef } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { useStore } from '@/store';

// 인증 전에도 열 수 있어야 하는 화면.
// 예약 내역·결제 결과·고객센터는 인증할 수 없는 회원(중복 명의, 본인 명의 휴대폰 없음 등)도 이미 한 예약을 취소·문의할 수 있게 연다.
// 새 예약·상담·글쓰기는 서버(identityRequiredResponse)가 계속 막는다.
const OPEN_PATHS = [
  '/verify-identity', '/login', '/terms', '/withdraw', '/partner/login', '/admin', '/hospital/register',
  '/payment/success', '/payment/fail', '/reservations', '/mypage/payments', '/mypage/support', '/mypage/faq',
];

export default function IdentityGate() {
  const pathname = usePathname() ?? '/';
  const router = useRouter();
  const isLoggedIn = useStore((s) => s.isLoggedIn);
  const isAdmin = useStore((s) => s.isAdmin);
  const userId = useStore(s => s.user?.id);
  const verifiedRef = useRef<string | null>(null); // 이미 확인된 사용자는 다시 묻지 않는다

  useEffect(() => {
    if (!isLoggedIn) { verifiedRef.current = null; return; }
    // 병원 계정(승인된 병원 운영자·소속 의사)도 인증한다 — 누가 병원 계정인지는 서버(/api/identity/status)가 판단한다
    if (isAdmin) return;
    if (OPEN_PATHS.some((p) => pathname === p || pathname.startsWith(`${p}/`))) return;
    if (userId && verifiedRef.current === userId) return;

    let cancelled = false;
    fetch('/api/identity/status', { cache: 'no-store' })
      .then((res) => (res.ok ? res.json() : null))
      .then((s: { required?: boolean; verified?: boolean; loggedIn?: boolean; hospital?: boolean } | null) => {
        // 서버가 로그인을 확인하지 못했으면 '확인됨'으로 기억하지 않고 다음 화면 이동 때 다시 묻는다
        if (cancelled || !s || s.loggedIn === false) return;
        if (!s.required || s.verified) { verifiedRef.current = userId ?? null; return; }
        // 입점 심사 중인 계정은 병원 화면에서 심사 상태를 볼 수 있어야 한다 — 고객 화면으로 가면 인증을 요구한다
        if (pathname.startsWith('/partner') && !s.hospital) return;
        const next = `${pathname}${window.location.search}`;
        router.replace(`/verify-identity?next=${encodeURIComponent(next)}`);
      })
      .catch(() => undefined);
    return () => { cancelled = true; };
  }, [isLoggedIn, isAdmin, userId, pathname, router]);

  return null;
}
