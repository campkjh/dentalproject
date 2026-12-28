/* eslint-disable @typescript-eslint/no-explicit-any */
import { writeNotifications } from '@/lib/push/delivery';
import { cancelTossPayment, type TossPayment } from '@/lib/toss-server';

/**
 * paid·waiting — 예약에 기록했다 · already — 다른 요청이 먼저 기록했다
 * refunded — 그 사이 취소된 예약이라 결제를 돌려줬다 · refund_needed — 돌려주지 못해 관리자에게 알렸다
 * error — 저장하지 못했다(다시 시도하면 된다)
 */
export type SettleResult = 'paid' | 'waiting' | 'already' | 'refunded' | 'refund_needed' | 'error';

/** 예약 행의 값이 읽었을 때와 같을 때만 바꾸도록 건다(null 은 eq 로 비교되지 않는다). */
export function matchValue(query: any, column: string, value: string | null | undefined) {
  return value == null ? query.is(column, null) : query.eq(column, value);
}

export function virtualAccountOf(payment: TossPayment) {
  const va = payment.virtualAccount ?? {};
  return {
    bankCode: va.bankCode ?? null,
    accountNumber: va.accountNumber ?? null,
    customerName: va.customerName ?? null,
    dueDate: va.dueDate ?? null,
  };
}

/**
 * 토스에서 승인된 결제(DONE·WAITING_FOR_DEPOSIT)를 예약에 반영한다.
 *
 * 승인하는 동안 고객이 취소하거나 자동 취소될 수 있으므로, 예약이 살아 있고 아직 결제 전일 때만 기록한다.
 * 그 사이 취소·실패로 끝난 예약이면 포인트·쿠폰은 이미 돌려준 뒤라 되살리지 않고 받은 돈을 바로 돌려준다.
 * 주문번호·금액 확인은 부르는 쪽에서 끝낸 뒤 호출한다.
 */
export async function settleApprovedPayment(
  admin: any,
  reservation: { id: string; order_id?: string | null },
  payment: TossPayment
): Promise<SettleResult> {
  const waiting = payment.status === 'WAITING_FOR_DEPOSIT';
  const record: Record<string, unknown> = { payment_method: payment.method ?? (waiting ? '가상계좌' : '앱결제') };
  if (payment.paymentKey) record.payment_key = payment.paymentKey;
  if (waiting) record.virtual_account = virtualAccountOf(payment);
  else record.paid_at = payment.approvedAt ?? new Date().toISOString();

  const { data: updated, error } = await admin
    .from('reservations')
    .update({ ...record, payment_status: waiting ? 'waiting_deposit' : 'paid' })
    .eq('id', reservation.id)
    .neq('status', 'cancelled')
    .in('payment_status', waiting ? ['ready'] : ['ready', 'waiting_deposit'])
    .select('id');
  if (error) {
    console.error('[payments] 결제 기록 실패:', error.message, { reservationId: reservation.id });
    return 'error';
  }
  if (updated?.length) return waiting ? 'waiting' : 'paid';

  const { data: latest, error: readError } = await admin
    .from('reservations')
    .select('id, status, payment_status, payment_key, amount')
    .eq('id', reservation.id)
    .maybeSingle();
  if (readError || !latest) return 'error';
  if (latest.status !== 'cancelled' && ['paid', 'waiting_deposit'].includes(latest.payment_status)) return 'already';

  // 병원이 이미 확정했거나 진료를 마친 예약이면 돌려주지 않고 결제됨으로 바로잡는다(예전에 실패로 잘못 적힌 예약)
  if (!waiting && ['confirmed', 'completed'].includes(latest.status)) {
    const fix = admin.from('reservations').update({ ...record, payment_status: 'paid' }).eq('id', reservation.id).eq('status', latest.status);
    const { data: fixed, error: fixError } = await matchValue(fix, 'payment_status', latest.payment_status).select('id');
    return fixError || !fixed?.length ? 'error' : 'paid';
  }

  const paymentKey = payment.paymentKey ?? latest.payment_key;
  // 입금이 끝난 무통장 결제는 환불받을 계좌가 있어야 해서 자동으로 돌려줄 수 없다
  const refundable = Boolean(paymentKey) && (waiting || payment.method !== '가상계좌');
  const cancel = refundable
    ? await cancelTossPayment(paymentKey, '취소된 예약의 결제 자동 취소')
    : { ok: false as const, code: null, message: '자동 환불할 수 없는 결제' };

  const closed = latest.status === 'cancelled'
    ? {}
    : { status: 'cancelled', cancel_at: new Date().toISOString(), cancel_reason: '결제가 완료되지 않아 예약이 취소되었습니다.' };
  // 돌려주지 못했으면 받은 돈이 남아 있다는 사실을 그대로 남긴다(관리자 결제 화면의 '환불필요')
  const query = admin
    .from('reservations')
    .update({ ...record, ...closed, payment_status: cancel.ok ? 'canceled' : waiting ? 'waiting_deposit' : 'paid' })
    .eq('id', reservation.id);
  const { error: closeError } = await (cancel.ok ? query : matchValue(query, 'payment_status', latest.payment_status));
  if (closeError) console.error('[payments] 취소된 예약의 결제 기록 실패:', closeError.message, { reservationId: reservation.id });
  if (cancel.ok) return 'refunded';

  console.error('[payments] 취소된 예약의 결제를 돌려주지 못함:', cancel.code, { reservationId: reservation.id });
  // 같은 알림이 반복되지 않도록 처음 발견했을 때만 알린다
  if (!waiting && latest.payment_status !== 'paid') await notifyRefundNeeded(admin, reservation.id, latest.amount);
  return 'refund_needed';
}

async function notifyRefundNeeded(admin: any, reservationId: string, amount: number | null) {
  const { data: admins } = await admin.from('profiles').select('id').eq('is_admin', true);
  if (!admins?.length) return;
  await writeNotifications(admins.map((row: { id: string }) => ({
    user_id: row.id,
    type: 'important',
    title: '환불이 필요한 결제가 있습니다',
    content: `취소된 예약에 결제 ${(amount ?? 0).toLocaleString('ko-KR')}원이 남아 있어요. 결제 관리에서 '환불필요' 건을 확인해 주세요.\n예약 번호: ${reservationId.slice(0, 8)}`,
    link: '/admin/payments',
  })));
}
