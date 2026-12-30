import type { createAdminClient } from './supabase/server';
import { fetchTossPayment, isPaymentFor } from './toss-server';
import { recordAccess } from './private-documents';
import { broadcastReservationChange } from '@/lib/realtime/server';
import { notifyRefundDone } from './refund-retry';
type Admin = Awaited<ReturnType<typeof createAdminClient>>;

export async function expireCoupons(admin: Admin) {
  const today = new Date(Date.now() + 9 * 3600000).toISOString().slice(0, 10);
  const { error, count } = await admin
    .from('coupons')
    .update({ status: 'expired' }, { count: 'exact' })
    .eq('status', 'available')
    .lt('expiry_date', today);
  if (error) throw new Error('Coupon expiry check failed');
  return count;
}

// Read the provider state only. Never initiate a refund from this reconciliation.
export async function checkRefunds(admin: Admin) {
  const { data, error } = await admin
    .from('reservations')
    .select('id,user_id,hospital_id,order_id,amount,payment_key')
    .eq('status', 'cancelled')
    .eq('payment_status', 'paid')
    .gt('amount', 0)
    .order('cancel_at', { ascending: true })
    .limit(50);
  if (error) throw new Error('Refund reconciliation unavailable');
  let confirmed = 0;
  for (const row of data ?? []) {
    if (!row.payment_key || !row.order_id) continue;
    const outcome = await fetchTossPayment({ paymentKey: row.payment_key });
    if (
      !outcome.ok ||
      outcome.payment.status !== 'CANCELED' ||
      outcome.payment.paymentKey !== row.payment_key ||
      !isPaymentFor(outcome.payment, row)
    )
      continue;
    if (!(await recordAccess(admin, 'cron', 'refund.confirmed', row.id))) continue;
    const result = await admin
      .from('reservations')
      .update({ payment_status: 'canceled' })
      .eq('id', row.id)
      .eq('status', 'cancelled')
      .eq('payment_status', 'paid')
      .eq('payment_key', row.payment_key)
      .eq('order_id', row.order_id)
      .eq('amount', row.amount)
      .select('id')
      .maybeSingle();
    if (result.error || !result.data) continue;
    confirmed++;
    await notifyRefundDone(row);
    await broadcastReservationChange({ event: 'UPDATE', reservationId: row.id, hospitalId: row.hospital_id, userId: row.user_id });
  }
  const pending = (data?.length ?? 0) - confirmed;
  if (pending) console.warn('[payments] 관리자 환불 대조 필요', { pending });
  return { confirmed, pending };
}
