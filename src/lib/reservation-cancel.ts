type CancelTarget = { status: string | null; payment_status?: string | null; payment_method?: string | null; visit_at?: string | null };

/** 한국 날짜(YYYY-MM-DD). 기기나 서버의 시간대와 상관없이 같은 값이 나온다. */
export const koreanDate = (time: Date) => new Date(time.getTime() + 9 * 60 * 60 * 1000).toISOString().slice(0, 10);

/**
 * 고객이 직접 취소(결제했다면 전액 환불)할 수 없는 예약이면 그 이유, 취소할 수 있으면 null.
 * 확정 전에는 방문 시간 전까지, 확정된 뒤에는 방문 전날까지(한국 날짜) 취소할 수 있다. 방문 당일에는 병원이 준비를 시작해 병원에 문의한다.
 * 화면과 서버가 같은 규칙을 쓴다. 안내 문구는 lib/cancel-policy 에 있다.
 * 병원·관리자의 취소에는 쓰지 않는다.
 */
export function customerCancelBlockReason(reservation: CancelTarget, now: Date = new Date()): string | null {
  // 결제창을 닫거나 결제에 실패하면 화면이 예약을 자동으로 취소한다. 그 사이 병원이 먼저 확정했어도 받은 돈이 없으니 취소되게 둔다
  const unpaidAppPayment = reservation.payment_status === 'ready' || reservation.payment_status === 'failed';
  if (reservation.status === 'confirmed' && !unpaidAppPayment) {
    const visit = reservation.visit_at ? new Date(reservation.visit_at) : null;
    if (!visit || Number.isNaN(visit.getTime())) return '확정된 예약은 병원에 문의해 취소할 수 있어요.';
    if (koreanDate(visit) < koreanDate(now)) return '방문일이 지난 예약은 앱에서 취소할 수 없어요. 고객센터로 문의해 주세요.';
    if (koreanDate(visit) === koreanDate(now)) return '방문 당일에는 병원에 문의해 취소할 수 있어요.';
  }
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
  if (reservation.payment_status === 'paid' && reservation.payment_method === '가상계좌') {
    return '무통장입금 결제는 환불 계좌 확인이 필요해요. 고객센터로 환불을 요청해 주세요.';
  }
  return null;
}

/** 화면에서 예약 취소 버튼을 보여 줄지. 서버가 막을 예약에는 버튼 대신 이유를 보여 준다. */
export function customerCancelState(
  reservation: { status: string; paymentStatus?: string | null; paymentMethod?: string | null; visitAt?: string },
  now: Date = new Date(),
): { canCancel: boolean; reason: string | null } {
  if (reservation.status !== 'pending' && reservation.status !== 'confirmed') return { canCancel: false, reason: null };
  const reason = customerCancelBlockReason({ status: reservation.status, payment_status: reservation.paymentStatus, payment_method: reservation.paymentMethod, visit_at: reservation.visitAt }, now);
  return { canCancel: reason === null, reason };
}
