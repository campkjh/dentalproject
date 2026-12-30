/**
 * 예약의 결제 상태를 화면·서버가 같은 기준으로 읽는다.
 * 예약 상태(확인 대기·확정)와 결제 상태는 다른 값이다 — 앱결제를 골랐다는 것만으로 돈을 받은 것은 아니다.
 */
export type PaymentRow = {
  status?: string | null;
  payment_type?: string | null;
  payment_method?: string | null;
  payment_status?: string | null;
};

export type PaymentLabel = '환불 확인 중' | '입금 취소 확인 중' | '결제완료' | '입금대기' | '결제전' | '결제실패' | '결제취소';

/** 앱에서 결제하는 예약인지. 결제가 끝나면 payment_method 가 '앱결제' 대신 '카드'·'간편결제' 같은 실제 수단으로 바뀐다. */
export function isAppPayment(row: PaymentRow): boolean {
  const value = `${row.payment_type ?? ''} ${row.payment_method ?? ''}`.toLowerCase();
  if (value.includes('현장') || value.includes('후불') || value.includes('onsite')) return false;
  return value.includes('앱') || value.includes('app') || Boolean(row.payment_method);
}

/** 실제로 받은 돈 기준의 결제 표시. */
export function paymentLabel(row: PaymentRow): PaymentLabel {
  if (row.status === 'cancelled' && row.payment_status === 'paid') return '환불 확인 중';
  if (row.status === 'cancelled' && row.payment_status === 'waiting_deposit') return '입금 취소 확인 중';
  if (!isAppPayment(row)) return '결제전';
  if (row.status === 'cancelled') return '결제취소';
  if (row.payment_status === 'paid') return '결제완료';
  if (row.payment_status === 'waiting_deposit') return '입금대기';
  if (row.payment_status === 'failed') return '결제실패';
  if (row.payment_status === 'canceled') return '결제취소';
  return '결제전';
}

/** 앱결제 예약인데 아직 돈을 받지 못해 확정·완료할 수 없으면 그 이유, 확정해도 되면 null(현장결제는 결제 상태가 비어 있다). */
export function unpaidBlockReason(row: PaymentRow): string | null {
  if (row.payment_status === 'waiting_deposit') return '아직 입금 전인 예약이에요. 입금이 확인되면 확정할 수 있어요.';
  if (row.payment_status === 'ready') return '아직 결제가 끝나지 않은 예약이에요. 결제가 끝나면 확정할 수 있어요.';
  if (row.payment_status === 'failed' || row.payment_status === 'canceled') return '결제되지 않은 예약이라 확정할 수 없어요.';
  return null;
}
