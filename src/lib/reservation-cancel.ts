type CancelTarget = { status: string | null; payment_status?: string | null; visit_at?: string | null };

/**
 * 고객이 직접 취소(결제했다면 전액 환불)할 수 없는 예약이면 그 이유, 취소할 수 있으면 null.
 * 화면은 '확인 중' 예약에만 취소 버튼을 보여 주지만, API 를 바로 부르면 시술을 받은 뒤에도 환불받을 수 있어 서버에서 막는다.
 * 병원·관리자의 취소에는 쓰지 않는다.
 */
export function customerCancelBlockReason(reservation: CancelTarget, now: Date = new Date()): string | null {
  if (reservation.status === 'confirmed') return '확정된 예약은 병원에 문의해 취소할 수 있어요.';
  if (reservation.status === 'completed') return '진료가 끝난 예약은 취소할 수 없어요. 고객센터로 문의해 주세요.';
  // 병원이 확정을 누르지 않고 진료한 경우 — 결제한 예약은 방문 시간이 지나면 고객센터에서 확인하고 환불한다
  if (
    reservation.status === 'pending' &&
    reservation.payment_status === 'paid' &&
    reservation.visit_at &&
    new Date(reservation.visit_at).getTime() <= now.getTime()
  ) {
    return '방문 시간이 지난 예약은 앱에서 취소할 수 없어요. 고객센터로 문의해 주세요.';
  }
  return null;
}
