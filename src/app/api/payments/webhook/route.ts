import { flushNativePush, writeNotifications } from '@/lib/push/delivery';
import { after, NextResponse, type NextRequest } from 'next/server';
import { broadcastReservationChange } from '@/lib/realtime/server';
import { createAdminClient } from '@/lib/supabase/server';
import { fetchTossPayment } from '@/lib/toss-server';
import { matchValue, settleApprovedPayment } from '@/lib/payment-settle';
import { notifyRefundDone } from '@/lib/refund-retry';

export const dynamic = 'force-dynamic';

/**
 * 토스페이먼츠 웹훅.
 *
 * 개발자센터 > 웹훅에 이 주소(/api/payments/webhook)를 등록하고
 * `DEPOSIT_CALLBACK`(가상계좌 입금·취소), `PAYMENT_STATUS_CHANGED`(만료 등) 이벤트를 구독한다.
 *
 * 웹훅 본문은 위조될 수 있으므로 상태를 그대로 믿지 않는다.
 * 본문에서 orderId만 꺼내고, 시크릿키로 토스 결제 조회 API를 호출해 실제 상태를 확인한 뒤 반영한다.
 */
export async function POST(req: NextRequest) {
  if (!process.env.TOSS_SECRET_KEY) return NextResponse.json({ error: 'TOSS_SECRET_KEY 미설정' }, { status: 500 });

  const body = (await req.json().catch(() => null)) as
    | { orderId?: string; data?: { orderId?: string } }
    | null;
  // DEPOSIT_CALLBACK은 최상위에, PAYMENT_STATUS_CHANGED는 data 안에 orderId가 있다.
  const orderId = body?.orderId ?? body?.data?.orderId;
  if (!orderId) return NextResponse.json({ ok: true, ignored: 'no orderId' });

  const lookup = await fetchTossPayment({ orderId });
  if (!lookup.ok) {
    // 우리 상점의 주문이 아니면 재시도해도 의미 없으므로 200, 잠깐 조회하지 못한 것이면 토스가 다시 보내도록 503
    return lookup.notFound
      ? NextResponse.json({ ok: true, ignored: 'lookup failed' })
      : NextResponse.json({ error: '결제 조회 실패' }, { status: 503 });
  }
  const payment = lookup.payment;

  const admin = await createAdminClient();
  const { data: reservation, error: readError } = await admin
    .from('reservations')
    .select('id, user_id, hospital_id, order_id, status, payment_status, payment_key, amount')
    .eq('order_id', orderId)
    .maybeSingle();
  if (readError) return NextResponse.json({ error: '예약 조회 실패' }, { status: 503 });
  if (!reservation) return NextResponse.json({ ok: true, ignored: 'no reservation' });

  if (payment.orderId !== orderId || payment.totalAmount !== reservation.amount) return NextResponse.json({ error: '결제 금액 불일치' }, { status: 400 });
  const nowIso = new Date().toISOString();

  if (payment.status === 'DONE') {
    const result = await settleApprovedPayment(admin, reservation, payment);
    if (result === 'error') return NextResponse.json({ error: '예약 갱신 실패' }, { status: 503 });
    // 취소된 예약에 남아 있던 환불을 여기서 끝냈으면 약속한 대로 알린다
    if (result === 'refunded' && reservation.status === 'cancelled' && reservation.payment_status === 'paid') await notifyRefundDone(reservation);
    if (result === 'already') return NextResponse.json({ ok: true, unchanged: payment.status });
    after(async () => { await flushNativePush().catch(() => {}); });

    if (result === 'paid' && payment.method === '가상계좌' && reservation.user_id) {
      await writeNotifications({
        user_id: reservation.user_id,
        type: 'important',
        title: '입금이 확인되었습니다',
        content: '무통장입금 결제가 완료되었어요.',
        link: `/reservations/${reservation.id}`,
      });
    }
  } else if (
    (payment.status === 'EXPIRED' || payment.status === 'CANCELED' || payment.status === 'ABORTED') &&
    // 현장결제 예약은 결제 상태가 비어 있다 — 결제 만료·취소로 예약을 취소하지 않는다
    reservation.payment_status &&
    reservation.payment_status !== 'canceled' &&
    // 이미 결제된 예약은 그 결제가 취소됐을 때만 바꾼다
    (!reservation.payment_key || reservation.payment_key === payment.paymentKey)
  ) {
    const expired = payment.status === 'EXPIRED';
    const query = admin
      .from('reservations')
      .update({
        payment_status: 'canceled',
        updated_at: nowIso,
        // 이미 취소된 예약이면 처음 적힌 취소 사유와 시각을 그대로 둔다
        ...(reservation.status === 'cancelled' ? {} : {
          status: 'cancelled',
          cancel_at: nowIso,
          cancel_reason: expired
            ? '입금 기한이 지나 예약이 취소되었습니다.'
            : '결제가 취소되어 예약이 취소되었습니다.',
        }),
      })
      .eq('id', reservation.id)
      .eq('payment_status', reservation.payment_status);
    // 그 사이 예약이 바뀌었으면 토스가 다시 보낼 때 새 상태로 처리한다
    const { data: changed, error } = await matchValue(query, 'status', reservation.status).select('id');
    if (error || !changed?.length) return NextResponse.json({ error: '예약 갱신 실패' }, { status: 503 });

    if (reservation.user_id && reservation.status !== 'cancelled') {
      await writeNotifications({
        user_id: reservation.user_id,
        type: 'important',
        title: '예약이 취소되었습니다',
        content: expired
          ? '무통장입금 기한이 지나 예약이 자동 취소되었어요.'
          : '결제가 취소되어 예약이 취소되었어요.',
        link: `/reservations/${reservation.id}`,
      });
    } else if (reservation.payment_status === 'paid') {
      // 취소된 예약에 남아 있던 환불이 끝났다
      await notifyRefundDone(reservation);
    }
  } else {
    return NextResponse.json({ ok: true, unchanged: payment.status ?? null });
  }

  await broadcastReservationChange({
    event: 'UPDATE',
    reservationId: reservation.id,
    hospitalId: reservation.hospital_id,
    userId: reservation.user_id,
  });

  return NextResponse.json({ ok: true, status: payment.status });
}
