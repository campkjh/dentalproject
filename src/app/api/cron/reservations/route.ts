import { NextResponse, type NextRequest } from 'next/server';
import {
  cancelExpiredPendingReservations,
  completePastConfirmedReservations,
  reconcileCancelledPayments,
} from '@/lib/db/reservation-status';
import { DOC_BUCKET } from '@/lib/document-policy';
import { retryBlockedRefunds } from '@/lib/refund-retry';
import { checkRefunds, expireCoupons } from '@/lib/transaction-checks';
import { createAdminClient } from '@/lib/supabase/server';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const cronSecret = process.env.CRON_SECRET;
  if (!cronSecret || req.headers.get('authorization') !== `Bearer ${cronSecret}`) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const admin = await createAdminClient();
  const cancelled = await cancelExpiredPendingReservations(admin);
  const refunded = await reconcileCancelledPayments(admin);
  const completed = await completePastConfirmedReservations(admin);

  const store = admin.storage.from(DOC_BUCKET);
  const { data: drafts } = await store.list('drafts', {
    limit: 100,
    sortBy: { column: 'updated_at', order: 'asc' },
  });
  const stale = (drafts ?? [])
    .filter((d) => Date.parse(d.updated_at ?? '') < Date.now() - 86400000)
    .map((d) => 'drafts/' + d.name);
  if (stale.length) await store.remove(stale);
  // 남은 환불을 다시 요청한 뒤 바로 아래에서 토스의 실제 상태를 확인해 예약에 적는다
  const retried = await retryBlockedRefunds(admin);
  const [refundChecks, expired] = await Promise.all([checkRefunds(admin), expireCoupons(admin)]);
  return NextResponse.json({
    retried,
    refundChecks,
    expired,
    ok: true,
    cancelled: cancelled.length,
    completed: completed.length,
    refunded,
  });
}
