/* eslint-disable @typescript-eslint/no-explicit-any */
import { NextResponse } from 'next/server';
import { cancelExpiredPendingReservations, completePastConfirmedReservations } from '@/lib/db/reservation-status';
import { createAdminClient, createClient } from '@/lib/supabase/server';

export const dynamic = 'force-dynamic';

export async function GET() {
  const sb = await createClient();
  const { data: { user } } = await sb.auth.getUser();
  if (!user) return NextResponse.json({ payments: [] });

  const { data: hospital } = await sb.from('hospitals').select('id').eq('owner_id', user.id).maybeSingle();
  if (!hospital) return NextResponse.json({ payments: [] });

  const admin = await createAdminClient();
  await cancelExpiredPendingReservations(admin, { hospitalId: hospital.id });
  await completePastConfirmedReservations(admin, { hospitalId: hospital.id });

  // 내 병원인지 위에서 확인했다 — 고객 이름은 서버 권한으로만 읽힌다(0034)
  const { data, error } = await admin
    .from('reservations')
    .select(
      `id, status, amount, payment_type, payment_method, payment_status, customer_name, created_at, visit_at,
       user:profiles!reservations_user_id_fkey (name),
       product:products (title)`
    )
    .eq('hospital_id', hospital.id)
    .not('payment_method', 'is', null)
    .order('created_at', { ascending: false })
    .limit(100);

  if (error) return NextResponse.json({ error: error.message }, { status: 400 });
  return NextResponse.json({ payments: data ?? [] });
}
