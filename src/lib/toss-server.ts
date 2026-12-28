/**
 * 토스페이먼츠 서버 전용 헬퍼. 시크릿키를 쓰므로 서버(API 라우트)에서만 import 한다.
 */

type CancelResult = { ok: true; status: string | null } | { ok: false; code: string | null; message: string };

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
    });
    if (!res.ok) return { ok: false, notFound: res.status === 404 };
    return { ok: true, payment: (await res.json()) as TossPayment };
  } catch {
    return { ok: false, notFound: false };
  }
}

// 이미 취소됐거나 환불이 진행 중인 결제는 성공으로 본다
const ALREADY_CANCELED = new Set(['ALREADY_CANCELED_PAYMENT', 'ALREADY_REFUND_PAYMENT', 'ALREADY_REFUNDING_PAYMENT']);

/** 결제 전액 취소. 카드는 환불, 입금 전 가상계좌는 발급 취소가 된다. */
export async function cancelTossPayment(paymentKey: string, cancelReason: string): Promise<CancelResult> {
  const secretKey = process.env.TOSS_SECRET_KEY;
  if (!secretKey) return { ok: false, code: null, message: '결제 설정이 완료되지 않았습니다. (TOSS_SECRET_KEY 미설정)' };

  let data: { code?: string; message?: string; status?: string } = {};
  try {
    const res = await fetch(`https://api.tosspayments.com/v1/payments/${encodeURIComponent(paymentKey)}/cancel`, {
      method: 'POST',
      headers: {
        Authorization: authorization(secretKey),
        'Content-Type': 'application/json',
        // 같은 결제를 두 번 취소 요청해도 한 번만 처리되도록
        'Idempotency-Key': `cancel-${paymentKey}`,
      },
      body: JSON.stringify({ cancelReason: cancelReason.slice(0, 200) }),
    });
    data = await res.json().catch(() => ({}));
    if (res.ok || ALREADY_CANCELED.has(data?.code ?? '')) return { ok: true, status: data?.status ?? 'CANCELED' };
  } catch {
    // 응답을 못 받았을 뿐 취소됐을 수 있다 — 아래에서 실제 상태를 확인한다
  }

  // 다른 요청이 같은 결제를 취소하는 중이면 끝날 때까지 잠깐 기다린 뒤 확인한다
  if (data.code === 'IDEMPOTENT_REQUEST_PROCESSING') await new Promise((resolve) => setTimeout(resolve, 1000));
  const lookup = await fetchTossPayment({ paymentKey });
  if (lookup.ok && lookup.payment.status === 'CANCELED') return { ok: true, status: 'CANCELED' };
  return { ok: false, code: data.code ?? null, message: data.message ?? '결제 취소에 실패했습니다.' };
}
