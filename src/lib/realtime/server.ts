import { reservationTopic } from '@/lib/realtime/topic';

type ReservationRealtimeEvent = 'INSERT' | 'UPDATE' | 'DELETE';

type BroadcastReservationChangeInput = {
  event: ReservationRealtimeEvent;
  reservationId: string;
  hospitalId?: string | null;
  userId?: string | null;
};

function getRealtimeBroadcastUrl() {
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  if (!supabaseUrl) return null;
  return `${supabaseUrl.replace(/\/$/, '')}/realtime/v1/api/broadcast`;
}

/**
 * 예약이 바뀌었다고 병원·고객 화면에 알린다. 화면은 신호만 받고 내용은 권한을 확인하는 API 로 다시 읽으므로,
 * 알림에는 예약·병원·회원 정보를 싣지 않는다.
 */
export async function broadcastReservationChange({ hospitalId, userId }: BroadcastReservationChangeInput) {
  const broadcastUrl = getRealtimeBroadcastUrl();
  const token = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!broadcastUrl || !token) return;

  const messages = [
    hospitalId ? reservationTopic('hospital', hospitalId) : null,
    userId ? reservationTopic('user', userId) : null,
  ]
    .filter((topic): topic is string => topic !== null)
    .map((topic) => ({ topic, event: 'reservation_changed', payload: {} }));

  if (messages.length === 0) return;

  try {
    await fetch(broadcastUrl, {
      method: 'POST',
      headers: {
        apikey: token,
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ messages }),
    });
  } catch {
    // Realtime delivery is best-effort; the DB write has already succeeded.
  }
}
