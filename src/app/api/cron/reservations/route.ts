import { NextResponse, type NextRequest } from 'next/server';
import {
  cancelExpiredPendingReservations,
  completePastConfirmedReservations,
  reconcileCancelledPayments,
} from '@/lib/db/reservation-status';
import { DOC_BUCKET } from '@/lib/document-policy';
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
  const [refundChecks, expired] = await Promise.all([checkRefunds(admin), expireCoupons(admin)]);
  return NextResponse.json({
    refundChecks,
    expired,
    ok: true,
    cancelled: cancelled.length,
    completed: completed.length,
    refunded,
  });
}
