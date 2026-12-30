/* eslint-disable @typescript-eslint/no-explicit-any */
import { createHash } from 'node:crypto';
import { writeNotifications } from '@/lib/push/delivery';
import { REFUND_RETRY_SINCE, TOSS_DEPOSIT_GUIDE, isRefundRetried } from '@/lib/refund-guide';
import { koreanDate } from '@/lib/reservation-cancel';
import { cancelTossPayment, fetchTossPayment, isPaymentFor } from '@/lib/toss-server';

/**
 * 토스는 앞으로 정산할 금액과 오늘 결제된 금액만큼만 환불해 준다(취소 한도). 모자라면 이 코드로 거절한다.
 * 새 결제가 들어오거나 상점관리자에서 '취소액 입금'을 하면 풀린다.
 */
export const isRefundLimit = (code: string | null) => code === 'EXCEED_CANCEL_LIMIT';

/** 같은 일로 두 번 알리지 않도록 정해진 알림 번호를 만든다. */
function noticeId(key: string) {
  const hash = createHash('sha256').update(key).digest('hex');
  return `${hash.slice(0, 8)}-${hash.slice(8, 12)}-5${hash.slice(13, 16)}-8${hash.slice(17, 20)}-${hash.slice(20, 32)}`;
}
const ONCE = { onConflict: 'id', ignoreDuplicates: true };

type Blocked = { id: string; order_id?: string | null; amount: number | null; hospitalName?: string | null };

/** 왜 남았는지에 따라 관리자가 할 일. '앱이 다시 환불한다'는 말은 정말 그럴 때만 한다. */
const LIMIT_REASON = `토스 취소 한도가 부족해요. 앱이 30분마다 환불을 다시 시도해요. ${TOSS_DEPOSIT_GUIDE}`;
const refusedReason = (message: string) => `토스가 환불을 거절했어요(${message}). 토스페이먼츠 상점관리자에서 이 결제를 확인해 주세요.`;
export const PARTIAL_REASON = "토스에서 이미 일부만 취소된 결제라 앱이 자동으로 환불하지 않아요. 나머지도 돌려주려면 결제 관리에서 '환불'을 눌러 주세요.";
const MISMATCH_REASON = '토스의 결제 내용이 예약과 달라 앱이 자동으로 환불하지 않아요. 토스페이먼츠 상점관리자에서 이 결제를 확인해 주세요.';

/** 환불이 남았다고 관리자에게 알린다. 예약마다 하루(한국 날짜) 한 번만 간다. */
export async function notifyRefundBlocked(admin: any, blocked: Blocked, reason = LIMIT_REASON, now = new Date()) {
  const { data: admins } = await admin.from('profiles').select('id').eq('is_admin', true);
  if (!admins?.length) return;
  const { error } = await writeNotifications(
    (admins as { id: string }[]).map(({ id }) => ({
      id: noticeId(`refund-blocked:${blocked.id}:${id}:${koreanDate(now)}`),
      user_id: id,
      type: 'important',
      title: '아직 환불하지 못한 결제가 있습니다',
      content: [
        `${blocked.hospitalName ?? '병원'} ${(blocked.amount ?? 0).toLocaleString('ko-KR')}원 · 예약은 취소됨`,
        // 알림 목록은 세 줄까지만 보여 준다 — 왜 남았는지가 그 안에 보이게 바로 다음 줄에 적는다
        `${reason} 고객에게 따로 송금하면 두 번 환불될 수 있어요.`,
        `토스 주문번호: ${blocked.order_id ?? '-'}`,
      ].join('\n'),
      // 알림을 누르면 그 결제만 보이게 — 주소가 달라 다른 예약의 알림과 한 줄로 묶이지도 않는다
      link: `/admin/payments?q=PAY-${blocked.id.slice(0, 8).toUpperCase()}`,
    })),
    ONCE
  );
  if (error) console.error('[payments] 환불이 막혔다는 알림을 보내지 못함:', error.message, { reservationId: blocked.id });
}

/** 취소한 뒤 늦게 끝난 환불을 고객에게 한 번 알린다. */
export async function notifyRefundDone(reservation: { id: string; user_id: string | null; amount: number | null }) {
  if (!reservation.user_id) return;
  const { error } = await writeNotifications(
    {
      id: noticeId(`refund-done:${reservation.id}`),
      user_id: reservation.user_id,
      type: 'important',
      title: '환불이 완료되었습니다',
      content: `취소한 예약의 결제 ${(reservation.amount ?? 0).toLocaleString('ko-KR')}원을 환불했어요. 결제수단에 따라 영업일 기준 3~5일 안에 반영돼요.`,
      link: `/reservations/${reservation.id}`,
    },
    ONCE
  );
  if (error) console.error('[payments] 환불 완료 알림을 보내지 못함:', error.message, { reservationId: reservation.id });
}

/**
 * 예약은 취소됐는데 남은 환불을 다시 시도하고, 그래도 남으면 날마다 아침 9시에 관리자에게 알린다. 5분마다 도는 정기 작업에서 부르고 30분에 한 번만 움직인다.
 * 토스에 취소만 요청한다 — 예약에 적고 고객에게 알리는 일은 바로 뒤의 checkRefunds 가 토스의 실제 상태를 보고 한다.
 * 토스에서 이미 취소된 결제는 건너뛰고 항상 전액 취소라, 겹쳐 실행돼도 두 번 환불되지 않는다.
 */
export async function retryBlockedRefunds(admin: any, now = new Date()) {
  if (now.getUTCMinutes() % 30 >= 5) return 0;
  const { data, error } = await admin
    .from('reservations')
    .select('id, status, order_id, amount, payment_status, payment_key, payment_method, cancel_at, cancel_reason, hospital:hospitals (name)')
    .eq('status', 'cancelled')
    .eq('payment_status', 'paid')
    .gt('amount', 0)
    .gte('cancel_at', REFUND_RETRY_SINCE)
    .order('cancel_at', { ascending: true })
    .limit(20);
  if (error) {
    console.error('[payments] 남은 환불을 읽지 못함:', error.message);
    return 0;
  }

  const reminding = new Date(now.getTime() + 9 * 3600_000).getUTCHours() === 9;
  let refunded = 0;
  // 한도는 상점 전체에 하나라, 이 금액이 막혔으면 같거나 큰 금액은 물어보지 않아도 막힌다
  let blockedFrom = Infinity;
  for (const row of data ?? []) {
    if (!row.payment_key || !isRefundRetried(row)) continue;
    const lookup = await fetchTossPayment({ paymentKey: row.payment_key });
    if (!lookup.ok) continue; // 잠깐 조회하지 못한 것이면 다음에 다시 본다
    const matches = isPaymentFor(lookup.payment, row);
    if (matches && lookup.payment.status === 'CANCELED') continue;

    let reason = matches && lookup.payment.status === 'PARTIAL_CANCELED' ? PARTIAL_REASON : MISMATCH_REASON;
    if (matches && lookup.payment.status === 'DONE') {
      reason = LIMIT_REASON;
      if (row.amount < blockedFrom) {
        const cancel = await cancelTossPayment(row.payment_key, row.cancel_reason ?? '예약 취소');
        if (cancel.ok) {
          refunded++;
          continue;
        }
        console.warn('[payments] 남은 환불 다시 시도 실패:', cancel.code, { reservationId: row.id });
        if (!cancel.code) continue; // 답을 받지 못했다
        if (isRefundLimit(cancel.code)) blockedFrom = row.amount;
        else reason = refusedReason(cancel.message);
      }
    }
    if (reminding) {
      await notifyRefundBlocked(admin, { id: row.id, order_id: row.order_id, amount: row.amount, hospitalName: row.hospital?.name }, reason, now);
    }
  }
  return refunded;
}
