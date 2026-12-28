import { writeNotifications } from '@/lib/push/delivery';
/* eslint-disable @typescript-eslint/no-explicit-any */
import { broadcastReservationChange } from '@/lib/realtime/server';
import { settleApprovedPayment } from '@/lib/payment-settle';
import { fetchTossPayment, isApproved, isPaymentFor } from '@/lib/toss-server';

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
  order_id: string | null;
  amount: number | null;
};

// 결제 완료(paid)된 예약은 자동 취소하면 환불 없이 취소되므로 제외하고,
// 무통장입금 대기(waiting_deposit) 예약은 입금 기한(웹훅 EXPIRED)으로 정리하므로 제외한다.
const NOT_PAID_FILTER = 'payment_status.is.null,payment_status.not.in.(paid,waiting_deposit)';

/**
 * 앱결제를 시작한 예약을 취소하기 전에 토스의 실제 상태와 맞춘다(승인된 뒤 기록만 못 했을 수 있다).
 * 결제돼 있으면 예약에 기록하고(자동 취소 대상에서 빠진다), 결제되지 않았으면 true(취소해도 된다)를 돌려준다.
 */
async function confirmedUnpaid(admin: any, row: ExpiredReservation) {
  if (row.payment_status !== 'ready' || !row.order_id) return true;
  const lookup = await fetchTossPayment({ orderId: row.order_id });
  if (!lookup.ok) return lookup.notFound;
  if (!isApproved(lookup.payment)) return true;
  // 금액이 다르면 자동으로 처리하지 않고 남겨 둔다
  if (isPaymentFor(lookup.payment, row)) await settleApprovedPayment(admin, row, lookup.payment);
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
    .select('id, hospital_id, user_id, payment_status, order_id, amount')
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

/**
 * 결제 결과를 모르는 채 취소된 예약(취소·결제 전)을 토스와 맞춘다. 정기 작업에서만 부른다.
 * 취소한 뒤에 승인이 끝난 결제가 있으면 돌려주고, 한 시간이 지나도록 승인되지 않았으면(토스 결제는 30분이면 만료된다)
 * '결제취소'로 마무리해 다시 확인하지 않는다. 돌려주거나 관리자에게 알린 예약 수를 돌려준다.
 */
export async function reconcileCancelledPayments(admin: any, now: Date = new Date()) {
  const { data } = await admin
    .from('reservations')
    .select('id, order_id, amount, cancel_at')
    .eq('status', 'cancelled')
    .eq('payment_status', 'ready')
    .not('order_id', 'is', null)
    .gte('cancel_at', new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000).toISOString())
    .order('cancel_at', { ascending: false })
    .limit(50);
  const closedBefore = now.getTime() - 60 * 60 * 1000;

  const handled = await Promise.all(
    ((data ?? []) as { id: string; order_id: string; amount: number | null; cancel_at: string }[]).map(async (row) => {
      const lookup = await fetchTossPayment({ orderId: row.order_id });
      if (!lookup.ok && !lookup.notFound) return false;
      if (lookup.ok && isApproved(lookup.payment)) {
        if (!isPaymentFor(lookup.payment, row)) return false;
        const result = await settleApprovedPayment(admin, row, lookup.payment);
        return result === 'refunded' || result === 'refund_needed';
      }
      if (new Date(row.cancel_at).getTime() <= closedBefore) {
        await admin.from('reservations').update({ payment_status: 'canceled' }).eq('id', row.id).eq('status', 'cancelled').eq('payment_status', 'ready');
      }
      return false;
    })
  );
  return handled.filter(Boolean).length;
}
