'use client';
import { createContext, useEffect, useState, type ReactNode } from 'react';
import { useSession } from '@/lib/supabase/SessionProvider';
import { AdminGateLoading } from './AdminGate';

export const OwnerContext = createContext(false);
type Alert = { actor: string; created_at: string; alert: string };
const labels: Record<string, string> = {
  sessions: '10분 내 관리자 세션 3개 이상',
  documents: '10분 내 서류 열람 10회 이상',
  bulk: '10분 내 관리자 조회 60회 이상',
  denied: '10분 내 접근 차단 5회 이상',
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
  const [owner, setOwner] = useState<boolean | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    async function check() {
      try {
        const response = await fetch('/api/admin-security', { cache: 'no-store', signal: controller.signal });
        if (!response.ok) throw Error();
        const status = await response.json();
        if (!status.verified) throw Error();
        if (!controller.signal.aborted) setOwner(status.owner === true);
      } catch {
        if (!controller.signal.aborted) setFailed(true);
      }
    }
    void check();
    return () => controller.abort();
  }, []);
  if (failed) return (
    <div className="admin-shell adm-gate">
      <div className="adm-gate-card">
        <h1 className="adm-gate-title">관리자 권한을 확인할 수 없습니다</h1>
        <button className="adm-btn primary" onClick={() => location.reload()}>다시 시도</button>
        <button className="adm-btn" onClick={() => void signOut()}>로그아웃</button>
      </div>
    </div>
  );
  if (owner === null) return <AdminGateLoading />;
  return <OwnerContext.Provider value={owner}>{children}</OwnerContext.Provider>;
}
