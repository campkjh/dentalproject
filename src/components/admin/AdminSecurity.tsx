'use client';
import { createContext, useCallback, useEffect, useState, type ReactNode } from 'react';
import { createClient } from '@/lib/supabase/client';
import { useSession } from '@/lib/supabase/SessionProvider';
import { AdminGateLoading } from './AdminGate';

export const OwnerContext = createContext(false);
type Alert = { actor: string; created_at: string; alert: string };
const labels: Record<string, string> = {
  sessions: '10분 내 관리자 세션 3개 이상',
  documents: '10분 내 서류 열람 10회 이상',
  bulk: '10분 내 관리자 조회 60회 이상',
  denied: '10분 내 인증 실패 또는 접근 차단 5회 이상',
  role: '관리자 권한 변경',
};
export function SecurityAlerts() {
  const [alerts, setAlerts] = useState<Alert[]>([]);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let active = true;
    const refresh = async () => {
      if (document.hidden) return;
      try {
        const r = await fetch('/api/admin-security', { cache: 'no-store' });
        if (!active) return;
        if (r.status === 401 || r.status === 403) {
          location.reload();
          return;
        }
        if (!r.ok) throw Error();
        const data = await r.json();
        if (!data.verified) {
          location.reload();
          return;
        }
        if (active) {
          setAlerts(data.alerts ?? []);
          setFailed(false);
        }
      } catch {
        if (active) setFailed(true);
      }
    };
    void refresh();
    const timer = setInterval(refresh, 60000);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      active = false;
      clearInterval(timer);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, []);
  if (failed)
    return (
      <p role="alert" className="adm-note red">
        보안 알림을 불러오지 못했습니다. 잠시 후 다시 확인해 주세요.
      </p>
    );
  if (!alerts.length) return null;
  return (
    <details className="mb-5 rounded-xl bg-amber-50 p-4 text-sm text-amber-950">
      <summary className="cursor-pointer font-semibold" aria-live="polite">
        최근 24시간 보안 알림 · {labels[alerts[0].alert]}
        {alerts.length > 1 ? ' 외 ' + (alerts.length - 1) + '건' : ''}
      </summary>
      <ul className="pt-2">
        {alerts.map((a, i) => (
          <li className="py-1" key={i}>
            {new Date(a.created_at).toLocaleString('ko-KR')} · {a.actor} · {labels[a.alert]}
          </li>
        ))}
      </ul>
    </details>
  );
}

export function AdminSecurity({ children }: { children: ReactNode }) {
  const { signOut } = useSession();
  const [sb] = useState(() => createClient());
  const [mode, setMode] = useState<'loading' | 'setup' | 'code' | 'ready' | 'error'>('loading');
  const [owner, setOwner] = useState(false);
  const [factor, setFactor] = useState('');
  const [qr, setQr] = useState('');
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const check = useCallback(async () => {
    try {
      const r = await fetch('/api/admin-security', { cache: 'no-store' });
      if (!r.ok) throw Error();
      const status = await r.json();
      if (status.verified) {
        setQr('');
        setOwner(status.owner);
        setMode('ready');
        return;
      }
      const { data, error } = await sb.auth.mfa.listFactors();
      if (error) throw error;
      const id = data.totp[0]?.id;
      if (id) {
        setFactor(id);
        setMode('code');
      } else setMode('setup');
    } catch {
      setMode('error');
    }
  }, [sb]);
  useEffect(() => {
    void check();
  }, [check]);
  async function enroll() {
    setBusy(true);
    setError('');
    try {
      const list = await sb.auth.mfa.listFactors();
      if (list.error) throw list.error;
      if (list.data.totp.length) {
        await check();
        return;
      }
      for (const old of list.data.all) {
        if (old.factor_type === 'totp' && old.status === 'unverified' && old.friendly_name === '마이닥 관리자')
          await sb.auth.mfa.unenroll({ factorId: old.id });
      }
      const { data, error } = await sb.auth.mfa.enroll({
        factorType: 'totp',
        friendlyName: '마이닥 관리자',
        issuer: 'MyDoc',
      });
      if (error) throw error;
      setFactor(data.id);
      setQr(data.totp.qr_code);
      setMode('code');
    } catch {
      setError('인증 앱 등록을 시작하지 못했습니다. 다시 로그인해 주세요.');
    } finally {
      setBusy(false);
    }
  }
  async function verify() {
    if (busy || !/^\d{6}$/.test(code)) return;
    setBusy(true);
    setError('');
    try {
      const { error } = await sb.auth.mfa.challengeAndVerify({ factorId: factor, code });
      if (error) {
        void fetch('/api/admin-security', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: '{}',
        }).catch(() => {});
        throw error;
      }
      setQr('');
      await check();
    } catch {
      setError('인증번호를 확인하고 새 번호로 다시 시도해 주세요.');
    } finally {
      setBusy(false);
      setCode('');
    }
  }
  if (mode === 'loading') return <AdminGateLoading />;
  if (mode === 'ready') return <OwnerContext.Provider value={owner}>{children}</OwnerContext.Provider>;
  return (
    <div className="admin-shell adm-gate">
      <form
        className="adm-gate-card"
        onSubmit={(e) => {
          e.preventDefault();
          if (!busy) void (mode === 'code' ? verify() : mode === 'setup' ? enroll() : check());
        }}
      >
        <h1 className="adm-gate-title">관리자 2단계 인증</h1>
        <p className="adm-gate-desc">
          {mode === 'error'
            ? '권한 확인에 실패했습니다. 다시 시도하거나 로그아웃해 주세요.'
            : mode === 'setup'
              ? '휴대폰의 Google Authenticator 등 인증 앱을 준비해 주세요. 등록한 기기는 다음 로그인에도 필요합니다.'
              : qr
                ? '인증 앱으로 QR 코드를 스캔한 뒤 6자리 번호를 입력하세요. QR 코드는 공유하지 마세요.'
                : '인증 앱에 표시된 6자리 번호를 입력하세요.'}
        </p>
        {qr && (
          <img alt="관리자 인증 앱 등록용 QR 코드" width={200} height={200} className="mx-auto my-3" src={qr} />
        )}
        {mode === 'code' && (
          <input
            className="adm-gate-input"
            aria-label="인증번호"
            autoComplete="one-time-code"
            placeholder="인증번호 6자리"
            autoFocus
            inputMode="numeric"
            maxLength={6}
            value={code}
            onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))}
          />
        )}
        {error && (
          <p role="alert" className="mt-3 text-sm text-red-700">
            {error}
          </p>
        )}
        <button
          className="mt-5 w-full rounded-xl bg-violet-600 p-3 font-semibold text-white disabled:opacity-50"
          disabled={busy || (mode === 'code' && code.length !== 6)}
        >
          {busy ? '확인 중…' : mode === 'setup' ? '인증 앱 등록' : mode === 'error' ? '다시 시도' : '인증하기'}
        </button>
        <button className="mt-3 w-full p-2 text-sm" type="button" onClick={() => void signOut()}>
          로그아웃
        </button>
      </form>
    </div>
  );
}
