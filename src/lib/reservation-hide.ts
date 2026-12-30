import { customerCancelState } from './reservation-cancel';

type ListedReservation = { status: string; paymentStatus?: string | null; paymentMethod?: string | null; amount?: number; visitAt?: string; hidden?: boolean };

/**
 * 고객이 예약내역에서 지울 수 없는 예약이면 그 이유, 지울 수 있으면 null.
 * 지우기는 목록에서 감추기만 한다. 예약·결제 기록은 남고 결제·환불 내역에서 계속 볼 수 있다.
 */
export function hideBlockReason(reservation: ListedReservation): string | null {
  if (reservation.status === 'completed') return null;
  if (reservation.status !== 'cancelled') return `진행 중인 예약은 삭제할 수 없어요. ${customerCancelState(reservation).reason ?? '취소한 뒤에 삭제해 주세요.'}`;
  // 취소됐는데 받은 돈이 아직 남아 있으면 고객이 상태를 계속 볼 수 있어야 한다.
  // 포인트·쿠폰으로 0원이 된 예약은 처음부터 paid 로 저장되고 취소해도 그대로라, 돌려줄 돈이 없는 것으로 본다
  if (reservation.amount === 0) return null;
  if (reservation.paymentStatus === 'paid' || reservation.paymentStatus === 'waiting_deposit') return '환불을 확인하고 있는 예약은 삭제할 수 없어요.';
  return null;
}

/** 예약내역에 보여 줄 예약인가. 지운 예약이 다시 진행되거나 환불 확인이 필요해지면 다시 보여 준다. */
export function isListedReservation(reservation: ListedReservation): boolean {
  return !reservation.hidden || hideBlockReason(reservation) !== null;
}
