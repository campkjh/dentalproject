/**
 * 고객이 후기를 쓸 수 있는 예약인가. 결제했고 방문까지 마친 예약만 된다.
 * 확정된 예약은 방문 전날까지 고객이 취소할 수 있어, 방문 전에 쓰게 두면 포인트를 받은 뒤 환불받을 수 있다.
 */
export function isReviewableReservation(
  reservation: { status: string | null; payment_status?: string | null; visit_at?: string | null },
  now: Date = new Date(),
): boolean {
  if (reservation.payment_status !== 'paid') return false;
  if (reservation.status === 'completed') return true;
  // 방문 시간이 지난 확정 예약은 곧 자동으로 완료된다. 그 사이에도 쓸 수 있다
  const visit = reservation.visit_at ? new Date(reservation.visit_at).getTime() : NaN;
  return reservation.status === 'confirmed' && visit <= now.getTime();
}
