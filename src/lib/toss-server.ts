/**
 * 토스페이먼츠 서버 전용 헬퍼. 시크릿키를 쓰므로 서버(API 라우트)에서만 import 한다.
 */

type CancelResult = { ok: true; status: string | null } | { ok: false; code: string | null; message: string; /** 토스에서 이미 일부만 취소된 결제 */ partial?: boolean };

/** 토스 Payment 객체 중 쓰는 값만. */
export type TossPayment = {
  status?: string;
  paymentKey?: string;
  orderId?: string;
  totalAmount?: number;
  method?: string | null;
  approvedAt?: string | null;
  virtualAccount?: { bankCode?: string | null; accountNumber?: string | null; customerName?: string | null; dueDate?: string | null } | null;
};

type LookupResult = { ok: true; payment: TossPayment } | { ok: false; notFound: boolean };

/** 승인된 결제인지. 가상계좌는 계좌가 발급된 상태(입금 전)도 포함한다. */
export function isApproved(payment: TossPayment) {
  return payment.status === 'DONE' || payment.status === 'WAITING_FOR_DEPOSIT';
}

/** 이 예약의 주문·금액으로 만든 결제인지. 결제 키는 화면에서 넘어온 값이라 이것으로 확인하기 전에는 믿지 않는다. */
export function isPaymentFor(payment: TossPayment, reservation: { order_id?: string | null; amount?: number | null }) {
  return Boolean(reservation.order_id) && payment.orderId === reservation.order_id && payment.totalAmount === reservation.amount;
}

function authorization(secretKey: string) {
  return `Basic ${Buffer.from(`${secretKey}:`).toString('base64')}`;
}

/** 토스에 저장된 결제를 조회한다. 조회하지 못한 것과 결제가 없는 것(notFound)을 구분한다. */
export async function fetchTossPayment(target: { paymentKey: string } | { orderId: string }): Promise<LookupResult> {
  const secretKey = process.env.TOSS_SECRET_KEY;
  if (!secretKey) return { ok: false, notFound: false };
  const path = 'paymentKey' in target ? encodeURIComponent(target.paymentKey) : `orders/${encodeURIComponent(target.orderId)}`;
  try {
    const res = await fetch(`https://api.tosspayments.com/v1/payments/${path}`, {
      headers: { Authorization: authorization(secretKey) },
      cache: 'no-store',
      // 예약 화면들이 이 조회를 기다린다 — 토스가 답하지 않으면 '확인 못 함'으로 두고 다음에 다시 본다
      signal: AbortSignal.timeout(3000),
    });
    if (!res.ok) return { ok: false, notFound: res.status === 404 };
    return { ok: true, payment: (await res.json()) as TossPayment };
  } catch {
    return { ok: false, notFound: false };
  }
}


/** 결제 전액 취소. 카드는 환불, 입금 전 가상계좌는 발급 취소가 된다. */
export async function cancelTossPayment(paymentKey: string, cancelReason: string): Promise<CancelResult> {
  const secretKey = process.env.TOSS_SECRET_KEY;
  if (!secretKey) return { ok: false, code: null, message: '결제 설정이 완료되지 않았습니다. (TOSS_SECRET_KEY 미설정)' };

  let data: { code?: string; message?: string; status?: string } = {};
  try {
    const res = await fetch(`https://api.tosspayments.com/v1/payments/${encodeURIComponent(paymentKey)}/cancel`, {
      method: 'POST',
      signal: AbortSignal.timeout(10000),
      headers: {
        Authorization: authorization(secretKey),
        'Content-Type': 'application/json',
        // 같은 결제를 겹쳐 취소 요청해도 한 번만 처리되도록. 토스는 같은 키에 처음 응답을 15일 동안 그대로 돌려주므로,
        // 한 번 실패한 뒤 다시 환불할 수 있게 분 단위로 바꾼다. 전액 취소만 하므로 키가 달라도 두 번 환불되지 않는다
        'Idempotency-Key': `cancel-${paymentKey}-${Math.floor(Date.now() / 60000)}`,
      },
      body: JSON.stringify({ cancelReason: cancelReason.slice(0, 200) }),
    });
    data = await res.json().catch(() => ({}));
    if (res.ok && data?.status === 'CANCELED') return { ok: true, status: 'CANCELED' };
  } catch {
    // 응답을 못 받았을 뿐 취소됐을 수 있다 — 아래에서 실제 상태를 확인한다
  }

  // 다른 요청이 같은 결제를 취소하는 중이면 끝날 때까지 잠깐 기다린 뒤 확인한다
  if (data.code === 'IDEMPOTENT_REQUEST_PROCESSING') await new Promise((resolve) => setTimeout(resolve, 1000));
  const lookup = await fetchTossPayment({ paymentKey });
  if (lookup.ok && lookup.payment.status === 'CANCELED') return { ok: true, status: 'CANCELED' };
  const partial = lookup.ok && lookup.payment.status === 'PARTIAL_CANCELED';
  return { ok: false, code: data.code ?? null, message: data.message ?? '결제 취소에 실패했습니다.', partial };
}
