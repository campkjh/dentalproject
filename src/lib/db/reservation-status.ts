import { writeNotifications } from '@/lib/push/delivery';
/* eslint-disable @typescript-eslint/no-explicit-any */
import { broadcastReservationChange } from '@/lib/realtime/server';
import { settleApprovedPayment } from '@/lib/payment-settle';
import { fetchTossPayment } from '@/lib/toss-server';

type CompletePastReservationsOptions = {
  hospitalId?: string | null;
  reservationId?: string | null;
  userId?: string | null;
  now?: Date;
  limit?: number;
};

type CompletedReservation = {
  id: string;
  hospital_id: string | null;
  user_id: string | null;
};

type CancelledReservation = CompletedReservation;
type ExpiredReservation = CompletedReservation & {
  payment_status: string | null;
  payment_key: string | null;
  order_id: string | null;
  amount: number | null;
};

// 결제 완료(paid)된 예약은 자동 취소하면 환불 없이 취소되므로 제외하고,
// 무통장입금 대기(waiting_deposit) 예약은 입금 기한(웹훅 EXPIRED)으로 정리하므로 제외한다.
const NOT_PAID_FILTER = 'payment_status.is.null,payment_status.not.in.(paid,waiting_deposit)';

/**
 * 승인을 시작했지만 결과가 적히지 않은 예약을 토스의 실제 상태와 맞춘다.
 * 결제돼 있으면 예약에 기록하고(자동 취소 대상에서 빠진다), 결제되지 않았으면 true(취소해도 된다)를 돌려준다.
 */
async function confirmedUnpaid(admin: any, row: ExpiredReservation) {
  if (row.payment_status !== 'ready' || !row.payment_key) return true;
  const lookup = await fetchTossPayment({ paymentKey: row.payment_key });
  if (!lookup.ok) return lookup.notFound;
  const { payment } = lookup;
  if (payment.status !== 'DONE' && payment.status !== 'WAITING_FOR_DEPOSIT') return true;
  // 주문이 다르면 이 예약의 결제가 아니다 — 자동으로 처리하지 않고 남겨 둔다
  if (payment.orderId === row.order_id && payment.totalAmount === row.amount) {
    await settleApprovedPayment(admin, row, { ...payment, paymentKey: row.payment_key });
  }
  return false;
}

export async function completePastConfirmedReservations(admin: any, options: CompletePastReservationsOptions = {}) {
  const nowIso = (options.now ?? new Date()).toISOString();
  let query = admin
    .from('reservations')
    .select('id, hospital_id, user_id')
    .eq('status', 'confirmed')
    .not('visit_at', 'is', null)
    .lte('visit_at', nowIso)
    .limit(options.limit ?? 500);

  if (options.hospitalId) query = query.eq('hospital_id', options.hospitalId);
  if (options.reservationId) query = query.eq('id', options.reservationId);
  if (options.userId) query = query.eq('user_id', options.userId);

  const { data: candidates, error: selectError } = await query;
  if (selectError || !candidates?.length) return [] as CompletedReservation[];

  const ids = candidates.map((row: CompletedReservation) => row.id);
  const { data: completed, error: updateError } = await admin
    .from('reservations')
    .update({ status: 'completed', updated_at: nowIso })
    .in('id', ids)
    .eq('status', 'confirmed')
    .select('id, hospital_id, user_id');

  if (updateError || !completed?.length) return [] as CompletedReservation[];

  const notifications = completed
    .filter((row: CompletedReservation) => row.user_id)
    .map((row: CompletedReservation) => ({
      user_id: row.user_id,
      type: 'info',
      title: '진료가 완료되었습니다',
      content: '예약 시간이 지나 진료가 완료 처리되었습니다. 후기를 남기고 포인트를 받아보세요.',
      link: `/reservations/${row.id}`,
    }));

  if (notifications.length > 0) {
    await writeNotifications(notifications);
  }

  await Promise.all(
    completed.map((row: CompletedReservation) =>
      broadcastReservationChange({
        event: 'UPDATE',
        reservationId: row.id,
        hospitalId: row.hospital_id,
        userId: row.user_id,
      })
    )
  );

  return completed as CompletedReservation[];
}

export async function cancelExpiredPendingReservations(admin: any, options: CompletePastReservationsOptions = {}) {
  const now = options.now ?? new Date();
  const nowIso = now.toISOString();
  const cutoffIso = new Date(now.getTime() - 30 * 60 * 1000).toISOString();

  let query = admin
    .from('reservations')
    .select('id, hospital_id, user_id, payment_status, payment_key, order_id, amount')
    .eq('status', 'pending')
    .lte('created_at', cutoffIso)
    .or(NOT_PAID_FILTER)
    .limit(options.limit ?? 500);

  if (options.hospitalId) query = query.eq('hospital_id', options.hospitalId);
  if (options.reservationId) query = query.eq('id', options.reservationId);
  if (options.userId) query = query.eq('user_id', options.userId);

  const { data: candidates, error: selectError } = await query;
  if (selectError || !candidates?.length) return [] as CancelledReservation[];

  const checked = await Promise.all(
    (candidates as ExpiredReservation[]).map(async (row) => ((await confirmedUnpaid(admin, row)) ? row : null))
  );
  const expired = checked.filter((row): row is ExpiredReservation => row !== null);

  // 결제를 마치지 않은 앱결제 예약은 병원이 확정할 수 없으므로 '병원이 확인하지 않아서'라고 안내하지 않는다
  const groups = [
    { rows: expired.filter((row) => row.payment_status), reason: '결제가 완료되지 않아 예약이 자동 취소되었습니다.' },
    { rows: expired.filter((row) => !row.payment_status), reason: '병원에서 30분 이내 예약을 확인하지 않아 자동 취소되었습니다.' },
  ];
  const cancelled: (CancelledReservation & { reason: string })[] = [];
  for (const { rows, reason } of groups) {
    if (!rows.length) continue;
    const { data } = await admin
      .from('reservations')
      .update({ status: 'cancelled', cancel_at: nowIso, cancel_reason: reason, updated_at: nowIso })
      .in('id', rows.map((row) => row.id))
      .eq('status', 'pending')
      // 고르는 사이에 결제가 끝난 예약은 취소하지 않는다
      .or(NOT_PAID_FILTER)
      .select('id, hospital_id, user_id');
    cancelled.push(...((data ?? []) as CancelledReservation[]).map((row) => ({ ...row, reason })));
  }

  if (!cancelled.length) return [] as CancelledReservation[];

  const notifications = cancelled
    .filter((row) => row.user_id)
    .map((row) => ({
      user_id: row.user_id as string,
      type: 'important',
      title: '예약이 자동 취소되었습니다',
      content: row.reason,
      link: `/reservations/${row.id}`,
    }));

  if (notifications.length > 0) {
    await writeNotifications(notifications);
  }

  await Promise.all(
    cancelled.map((row) =>
      broadcastReservationChange({
        event: 'UPDATE',
        reservationId: row.id,
        hospitalId: row.hospital_id,
        userId: row.user_id,
      })
    )
  );

  return cancelled as CancelledReservation[];
}
