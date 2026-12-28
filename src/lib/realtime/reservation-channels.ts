import type { RealtimeChannel, SupabaseClient } from '@supabase/supabase-js';

const TOPIC_RETRY_MS = 2000;
const TOPIC_RETRY_LIMIT = 5;

/** 채널 이름은 권한을 확인한 서버만 알려 준다. null = 권한 없음(다시 묻지 않는다), undefined = 잠시 실패(다시 묻는다) */
async function fetchReservationTopic(hospitalId?: string | null): Promise<string | null | undefined> {
  try {
    const query = hospitalId ? `?hospitalId=${encodeURIComponent(hospitalId)}` : '';
    const res = await fetch(`/api/realtime/reservation-topic${query}`, { cache: 'no-store' });
    if (res.status === 400 || res.status === 403) return null;
    if (!res.ok) return undefined;
    return ((await res.json()) as { topic?: string | null }).topic || null;
  } catch {
    return undefined;
  }
}

/**
 * 예약이 바뀌면 onSignal 을 부른다.
 *  · DB 변경 알림 — 예약한 본인과 병원 대표에게만 온다(RLS). 화면이 열리는 즉시 구독한다: 채널이 하나도 없는 순간이 생기면
 *    라이브러리가 연결을 닫아 버려, 화면을 옮긴 뒤 갱신이 끊긴다.
 *  · 서버 알림 — 소속 의사까지 받는다. 채널 이름을 서버에서 받은 다음 따로 구독한다.
 */
export function subscribeReservationChanges(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  supabase: Pick<SupabaseClient<any>, 'channel' | 'removeChannel'>,
  { filter, hospitalId, onSignal }: { filter: string; hospitalId?: string | null; onSignal: () => void }
) {
  let active = true;
  let requesting = false;
  let denied = false;
  let retryTimer: ReturnType<typeof setTimeout> | null = null;
  let broadcast: RealtimeChannel | null = null;

  const changes = supabase
    .channel(`reservation-changes:${Math.random().toString(36).slice(2)}`)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'reservations', filter }, onSignal)
    .subscribe();

  const connectBroadcast = async (attempt = 0) => {
    if (!active || broadcast || requesting || denied) return;
    if (retryTimer) clearTimeout(retryTimer);
    requesting = true;
    const topic = await fetchReservationTopic(hospitalId);
    requesting = false;
    if (!active) return;
    if (topic) {
      broadcast = supabase.channel(topic).on('broadcast', { event: 'reservation_changed' }, onSignal).subscribe();
    } else if (topic === null) {
      denied = true;
    } else if (attempt < TOPIC_RETRY_LIMIT) {
      retryTimer = setTimeout(() => void connectBroadcast(attempt + 1), TOPIC_RETRY_MS * 2 ** attempt);
    }
  };
  void connectBroadcast();

  return {
    /** 화면으로 돌아오거나 인터넷이 다시 연결됐을 때 — 아직 서버 알림을 못 붙였으면 다시 시도한다 */
    reconnect: () => void connectBroadcast(),
    unsubscribe: () => {
      active = false;
      if (retryTimer) clearTimeout(retryTimer);
      void supabase.removeChannel(changes);
      if (broadcast) void supabase.removeChannel(broadcast);
    },
  };
}
