import { adminGuard } from '@/lib/admin-security';
import { recordAccess } from '@/lib/private-documents';
/* eslint-disable @typescript-eslint/no-explicit-any */
import { NextResponse } from 'next/server';
import { cancelExpiredPendingReservations, completePastConfirmedReservations } from '@/lib/db/reservation-status';
import { createAdminClient, createClient } from '@/lib/supabase/server';

export const dynamic = 'force-dynamic';

export async function GET() {
  const denied = await adminGuard('reservations', 'GET');
  if (denied) return denied;

  const sb = await createClient();
  const { data: { user } } = await sb.auth.getUser();
  if (!user) return NextResponse.json({ error: '로그인이 필요합니다.' }, { status: 401 });

  const { data: profile } = await sb.from('profiles').select('is_admin').eq('id', user.id).maybeSingle();
  if (!profile?.is_admin) return NextResponse.json({ error: '관리자 권한이 필요합니다.' }, { status: 403 });

  const admin = await createAdminClient();
  if (!await recordAccess(admin, user.id, 'admin.read', 'reservations')) {
    return NextResponse.json({ error:'접근 기록을 저장할 수 없습니다.' }, { status:503 });
  }
  await cancelExpiredPendingReservations(admin);
  await completePastConfirmedReservations(admin);

  const { data, error } = await admin
    .from('reservations')
    .select(
      `id, status, amount, customer_name, customer_phone, payment_type, payment_method, payment_status, created_at, visit_at,
       user:profiles!reservations_user_id_fkey (name, phone),
       hospital:hospitals (name),
       product:products (title),
       doctor:doctors (name)`
    )
    .order('created_at', { ascending: false })
    .limit(200);
  if (error) return NextResponse.json({ error: error.message }, { status: 400 });

  return NextResponse.json({ reservations: data ?? [] });
}
