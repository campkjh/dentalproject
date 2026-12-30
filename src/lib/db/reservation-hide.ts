import { z } from 'zod';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@/lib/supabase/types';

export const HIDE_LIMIT = 100;
export const reservationHideInput = z.object({ ids: z.array(z.string().uuid()).min(1).max(HIDE_LIMIT) }).strict();

/** 본인의 끝난 예약만 목록에서 감춘다. 조건은 hideBlockReason 과 같고, 읽은 뒤 상태가 바뀌어도 안전하게 DB 에서 한 번에 거른다. */
export function hideOwnReservations(admin: SupabaseClient<Database>, userId: string, ids: string[]) {
  return admin
    .from('reservations')
    .update({ customer_hidden_at: new Date().toISOString() })
    .eq('user_id', userId)
    .in('id', [...new Set(ids)])
    .in('status', ['completed', 'cancelled'])
    .or('status.eq.completed,payment_status.is.null,payment_status.not.in.(paid,waiting_deposit),amount.eq.0')
    .select('id');
}

/** 본인이 지운 예약 id. 칸이 아직 없으면(SQL 실행 전) 지운 예약이 없는 것으로 본다. */
export async function ownHiddenReservationIds(admin: SupabaseClient<Database>, userId: string): Promise<Set<string>> {
  const { data, error } = await admin.from('reservations').select('id').eq('user_id', userId).not('customer_hidden_at', 'is', null);
  if (error && error.code !== '42703') console.error('[reservations] 지운 예약 조회 실패', { code: error.code });
  return new Set((data ?? []).map((row: { id: string }) => row.id));
}
