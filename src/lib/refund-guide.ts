/** 예약은 취소됐는데 환불이 남았을 때 화면과 서버가 함께 쓰는 규칙과 문구. */

/**
 * 이 시각부터 취소한 예약은 환불이 막혀도 끝날 때까지 앱이 다시 시도한다(lib/refund-retry).
 * 그 전에 남은 결제는 왜 남았는지 알 수 없어 자동으로 돌려주지 않고 관리자가 확인한다.
 */
export const REFUND_RETRY_SINCE = '2026-12-30T06:30:00Z';

type RefundRow = { status?: string | null; payment_status?: string | null; payment_method?: string | null; cancel_at?: string | null };

/** 앱이 환불을 이어서 처리하고 있는 예약인지. 무통장입금은 환불 계좌가 있어야 해서 자동으로 돌려주지 못한다. */
export function isRefundRetried(row: RefundRow): boolean {
  return (
    row.status === 'cancelled' &&
    row.payment_status === 'paid' &&
    row.payment_method !== '가상계좌' &&
    Date.parse(row.cancel_at ?? '') >= Date.parse(REFUND_RETRY_SINCE)
  );
}

/** 고객이 예약을 취소한 뒤 띄우는 안내 */
export const cancelledMessage = (refundPending?: boolean) =>
  refundPending
    ? '환불은 조금 더 걸릴 수 있어요. 마이닥에서 이어서 처리하고, 끝나면 알림을 보내 드려요.'
    : '앱에서 결제한 금액은 결제수단에 따라 영업일 기준 3~5일 안에 환불돼요.';

/** 토스 취소 한도에 막힌 환불을 관리자가 바로 끝내는 방법 */
const TOSS_DEPOSIT = "토스페이먼츠 상점관리자 → 결제 조회에서 이 결제를 찾아 '취소하기' → '취소액 입금'을 해 주세요.";
export const TOSS_DEPOSIT_GUIDE = `바로 환불하려면 ${TOSS_DEPOSIT}`;
/** 일부만 취소된 결제는 관리자가 일부러 그만큼만 돌려준 것일 수 있어 나머지를 자동으로 돌려주지 않는다 */
const RETRY_NOTE = '앱이 30분마다 환불을 다시 시도해요(토스에서 일부만 취소된 결제는 제외).';

/** 결제 상세에서 환불이 남은 결제에 보이는 안내. 왜 남았는지는 화면이 알 수 없어, 눌러 보면 나오는 까닭에 따라 할 일을 알려 준다 */
export const refundLeftGuide = (retried: boolean) =>
  `${retried ? `예약은 취소됐고 환불만 남았어요. ${RETRY_NOTE} ` : ''}'환불 처리'를 누르면 지금 환불을 시도하고, 안 되면 까닭을 알려 드려요. 취소 한도가 부족하다고 나오면 ${TOSS_DEPOSIT} 고객에게 따로 송금하면 두 번 환불될 수 있어요.`;

/** 관리자가 취소했지만 환불은 아직일 때 */
export const REFUND_PENDING_ADMIN = {
  title: '예약은 취소했고 환불은 아직이에요',
  message: `토스 취소 한도가 부족해요. ${RETRY_NOTE} ${TOSS_DEPOSIT_GUIDE}`,
};
