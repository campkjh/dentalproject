import { after, NextResponse, type NextRequest } from 'next/server';
import { flushNativePush } from '@/lib/push/delivery';
import { createAdminClient, createClient } from '@/lib/supabase/server';
import { broadcastReservationChange } from '@/lib/realtime/server';
import { fetchTossPayment, type TossPayment } from '@/lib/toss-server';
import { settleApprovedPayment, UNPAID_FILTER, virtualAccountOf } from '@/lib/payment-settle';

export const dynamic = 'force-dynamic';

const TOSS_CONFIRM_URL = 'https://api.tosspayments.com/v1/payments/confirm';

/** 토스 결제 상태 — 승인됨(가상계좌는 계좌 발급까지) · 승인되지 않고 끝남 */
const APPROVED = new Set(['DONE', 'WAITING_FOR_DEPOSIT']);
const CLOSED = new Set(['ABORTED', 'EXPIRED', 'CANCELED', 'PARTIAL_CANCELED']);

/** 거절이 아니라 '이미 처리됐거나 처리 중'이라는 뜻의 오류 — 결제가 됐을 수 있어 실패로 보지 않는다 */
const UNSETTLED_CODES = new Set([
  'ALREADY_PROCESSED_PAYMENT', 'ALREADY_COMPLETED_PAYMENT', 'ALREADY_PROCESSING_REQUEST', 'IDEMPOTENT_REQUEST_PROCESSING',
  'PROVIDER_ERROR', 'FAILED_PAYMENT_INTERNAL_SYSTEM_PROCESSING', 'FAILED_INTERNAL_SYSTEM_PROCESSING', 'UNKNOWN_PAYMENT_ERROR', 'FAILED_CARD_COMPANY_RESPONSE',
]);

/**
 * 토스페이먼츠 결제 승인(confirm).
 *
 * 결제창에서 successUrl로 리다이렉트되면 클라이언트가 이 라우트를 호출한다.
 * 서버에서 시크릿키로 승인 API를 호출해야 실제 결제가 완료된다(토스 필수 요건).
 *
 * 금액 위·변조 방지: 클라이언트가 넘긴 amount를 그대로 믿지 않고,
 * DB에 저장된 예약 금액(reservations.amount)과 대조한 뒤 그 값으로 승인한다.
 */
export async function POST(req: NextRequest) {
  const secretKey = process.env.TOSS_SECRET_KEY;
  if (!secretKey) {
    return NextResponse.json(
      { error: '결제 설정이 완료되지 않았습니다. (TOSS_SECRET_KEY 미설정)' },
      { status: 500 }
    );
  }

  let body: { paymentKey?: string; orderId?: string; amount?: number | string; reservationId?: string };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: '잘못된 요청입니다.' }, { status: 400 });
  }

  const { paymentKey, orderId, reservationId } = body;
  const amount = Number(body.amount);
  if (!paymentKey || !orderId || !reservationId || !Number.isFinite(amount)) {
    return NextResponse.json({ error: '결제 정보가 올바르지 않습니다.' }, { status: 400 });
  }

  const sb = await createClient();
  const {
    data: { user },
  } = await sb.auth.getUser();
  if (!user) return NextResponse.json({ error: '로그인이 필요합니다.' }, { status: 401 });

  const admin = await createAdminClient();
  // 예약 조회 + 소유자/금액 검증
  const { data: reservation, error: resErr } = await admin
    .from('reservations')
    .select('id, user_id, hospital_id, amount, payment_status, virtual_account, order_id, status')
    .eq('id', reservationId)
    .maybeSingle();

  if (resErr) return NextResponse.json({ error: resErr.message }, { status: 400 });
  if (!reservation) return NextResponse.json({ error: '예약을 찾을 수 없습니다.' }, { status: 404 });
  if (reservation.user_id !== user.id) {
    return NextResponse.json({ error: '본인의 예약이 아닙니다.' }, { status: 403 });
  }

  if (reservation.order_id !== orderId || reservation.amount !== amount) return NextResponse.json({ error: '결제 주문 정보가 일치하지 않습니다.' }, { status: 400 });
  const finished = finishedResponse(reservation);
  if (finished) return finished;

  // 승인을 시작하기 전에 결제 키부터 남긴다. 취소된 예약이면 여기서 멈춰 돈이 나가지 않고,
  // 승인 뒤 기록에 실패해도 이 키로 실제 결제를 찾아 맞출 수 있다.
  const { data: started, error: startErr } = await admin
    .from('reservations')
    .update({ payment_key: paymentKey })
    .eq('id', reservationId)
    .neq('status', 'cancelled')
    .or(UNPAID_FILTER)
    .select('id');
  if (startErr) return NextResponse.json({ error: '결제를 시작하지 못했습니다. 잠시 후 다시 시도해주세요.' }, { status: 503 });
  if (!started?.length) return (await currentResponse(admin, reservationId)) ?? pendingResponse();

  // 토스 결제 승인 호출 (시크릿키는 서버에서만 사용)
  let responded = false;
  let tossData: (TossPayment & { code?: string; message?: string }) | null = null;
  let approved = false;
  try {
    const tossRes = await fetch(TOSS_CONFIRM_URL, {
      method: 'POST',
      headers: {
        Authorization: `Basic ${Buffer.from(`${secretKey}:`).toString('base64')}`,
        'Content-Type': 'application/json',
        'Idempotency-Key': reservationId,
      },
      body: JSON.stringify({ paymentKey, orderId, amount }),
    });
    tossData = await tossRes.json().catch(() => null);
    approved = tossRes.ok;
    responded = tossRes.status < 500;
  } catch {
    // 응답을 받지 못했다 — 승인됐을 수도 있으므로 아래에서 실제 상태를 조회한다
  }

  let payment: TossPayment | null = approved ? tossData : null;
  if (!payment) {
    // 오류가 났다고 결제가 안 된 것은 아니다(같은 승인이 겹쳤거나 응답만 끊긴 경우) — 토스에 실제 상태를 물어본다
    const lookup = await fetchTossPayment({ paymentKey });
    if (lookup.ok) payment = lookup.payment;

    if (!payment || !APPROVED.has(payment.status ?? '')) {
      const rejected = responded && Boolean(tossData?.code) && !UNSETTLED_CODES.has(tossData?.code ?? '');
      if (!rejected && !CLOSED.has(payment?.status ?? '')) return pendingResponse();

      // 승인 실패가 확실할 때만, 아직 결제 전인 예약만 실패로 바꾼다(포인트·쿠폰은 DB가 돌려준다)
      const { data: failed, error: failErr } = await admin
        .from('reservations')
        .update({ payment_status: 'failed' })
        .eq('id', reservationId)
        .neq('status', 'cancelled')
        .or(UNPAID_FILTER)
        .select('id');
      if (failErr) return pendingResponse();
      if (!failed?.length) {
        const current = await currentResponse(admin, reservationId);
        if (current) return current;
      }
      return NextResponse.json(
        { error: tossData?.message ?? '결제 승인에 실패했습니다.', code: tossData?.code ?? null },
        { status: 400 }
      );
    }
  }

  if (!APPROVED.has(payment.status ?? '') || payment.orderId !== orderId || payment.totalAmount !== amount) return NextResponse.json({ error: '결제 결과를 확인하지 못했습니다. 고객센터로 문의해주세요.', code: 'PAYMENT_UNKNOWN' }, { status: 502 });

  // 무통장입금(가상계좌)은 승인 시점에 계좌만 발급되고 입금 전이다('waiting_deposit').
  // 입금 확인은 /api/payments/webhook에서 처리한다.
  const result = await settleApprovedPayment(admin, reservation, { ...payment, paymentKey });
  // 결제는 됐는데 기록만 못 했다 — 화면이 다시 확인을 요청하면 같은 결제로 이어서 기록한다
  if (result === 'error') return pendingResponse();

  after(async () => {
    await Promise.allSettled([
      flushNativePush(),
      broadcastReservationChange({ event: 'UPDATE', reservationId, hospitalId: reservation.hospital_id, userId: user.id }),
    ]);
  });

  if (result === 'refunded') {
    return NextResponse.json({ error: '예약이 이미 취소되어 결제도 바로 취소했어요. 다시 예약해 주세요.', code: 'RESERVATION_CANCELLED' }, { status: 409 });
  }
  if (result === 'refund_needed') {
    return NextResponse.json({ error: '예약이 이미 취소됐는데 결제 취소를 마치지 못했어요. 고객센터로 문의해 주세요.', code: 'REFUND_NEEDED' }, { status: 409 });
  }
  if (payment.status === 'WAITING_FOR_DEPOSIT') {
    return NextResponse.json({ ok: true, status: 'WAITING_FOR_DEPOSIT', virtualAccount: virtualAccountOf(payment) });
  }
  return NextResponse.json({
    ok: true,
    method: payment.method ?? null,
    approvedAt: payment.approvedAt ?? null,
  });
}

type ReservationState = { status: string | null; payment_status: string | null; virtual_account?: unknown };

/** 이미 끝난(결제됨·계좌 발급·취소) 예약이면 그 결과, 아직 결제 전이면 null. */
function finishedResponse(reservation: ReservationState) {
  if (reservation.status === 'cancelled' || ['failed', 'canceled'].includes(reservation.payment_status ?? '')) {
    return NextResponse.json({ error: '취소된 주문입니다. 다시 예약해주세요.', code: 'RESERVATION_CANCELLED' }, { status: 409 });
  }
  // 이미 결제 완료된 예약이면 중복 승인하지 않고 성공 처리(멱등성)
  if (reservation.payment_status === 'paid') return NextResponse.json({ ok: true, alreadyPaid: true });
  // 가상계좌가 이미 발급된 예약(새로고침 등)이면 저장된 계좌 정보를 그대로 돌려준다
  if (reservation.payment_status === 'waiting_deposit') {
    return NextResponse.json({ ok: true, status: 'WAITING_FOR_DEPOSIT', virtualAccount: reservation.virtual_account });
  }
  return null;
}

async function currentResponse(admin: Awaited<ReturnType<typeof createAdminClient>>, reservationId: string) {
  const { data } = await admin.from('reservations').select('status, payment_status, virtual_account').eq('id', reservationId).maybeSingle();
  return data ? finishedResponse(data as ReservationState) : null;
}

/** 아직 결과를 모르는 결제 — 실패로 단정하지 않는다. 화면은 이 코드를 받으면 잠시 뒤 다시 확인한다. */
function pendingResponse() {
  return NextResponse.json({ error: '결제 결과를 확인하고 있어요. 잠시 후 결제 내역에서 확인해 주세요.', code: 'PAYMENT_PENDING' }, { status: 409 });
}
