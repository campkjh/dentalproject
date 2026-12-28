import { createHmac } from 'crypto';

/**
 * 예약 실시간 알림 채널 이름(서버 전용).
 * Supabase Realtime 의 공개 채널은 이름만 알면 로그인 없이도 들을 수 있다. 병원 id·회원 id 는 공개 값이라
 * 이름에 그대로 쓰면 누가 어느 병원에 예약했는지 밖에서 알 수 있다 → 서버만 만들 수 있는 이름을 쓰고,
 * 권한을 확인한 사람에게만 /api/realtime/reservation-topic 으로 알려 준다.
 */
export function reservationTopic(scope: 'hospital' | 'user', id: string): string | null {
  const secret = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!secret || !id) return null;
  return `reservations:${createHmac('sha256', secret).update(`reservation-topic:v1:${scope}:${id}`).digest('hex')}`;
}
