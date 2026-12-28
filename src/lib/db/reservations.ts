import { cancelExpiredPendingReservations, completePastConfirmedReservations } from '@/lib/db/reservation-status';
import { createAdminClient, createClient } from '@/lib/supabase/server';

/** 고객에게 주는 예약 칸. 병원이 적는 메모(memo)는 병원 화면(/api/my-hospital)에만 준다. */
export const CUSTOMER_RESERVATION_SELECT = `id, user_id, hospital_id, product_id, doctor_id, status, visit_at, reservation_at,
  cancel_at, cancel_reason, amount, points_used, customer_name, customer_phone,
  payment_type, payment_method, payment_status, created_at, updated_at,
  hospital:hospitals (id, slug, name, address, phone, location, logo_url, cover_images),
  product:products (id, title, image_url),
  doctor:doctors (id, name, title, profile_image)`;

export async function listMyReservations(userId: string) {
  const admin = await createAdminClient();
  await cancelExpiredPendingReservations(admin, { userId });
  await completePastConfirmedReservations(admin, { userId });

  const sb = await createClient();
  const { data, error } = await sb
    .from('reservations')
    .select(CUSTOMER_RESERVATION_SELECT)
    .eq('user_id', userId)
    .order('visit_at', { ascending: false });
  if (error) throw error;
  return data ?? [];
}

export async function getReservation(id: string) {
  const admin = await createAdminClient();
  await cancelExpiredPendingReservations(admin, { reservationId: id });
  await completePastConfirmedReservations(admin, { reservationId: id });

  const sb = await createClient();
  const { data, error } = await sb
    .from('reservations')
    .select(CUSTOMER_RESERVATION_SELECT)
    .eq('id', id)
    .maybeSingle();
  if (error) throw error;
  return data;
}
