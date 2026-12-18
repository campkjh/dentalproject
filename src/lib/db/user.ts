import { OWN_PROFILE_COLUMNS } from '@/lib/own-profile';
import { createAdminClient, createClient } from '@/lib/supabase/server';

export async function getCurrentUser() {
  const sb = await createClient();
  const {
    data: { user },
  } = await sb.auth.getUser();
  if (!user) return null;

  // 본인 비공개 컬럼은 0033 이후 세션 클라이언트로 읽을 수 없다 — 확인된 본인 id 로만 서버 권한으로 읽는다
  const admin = await createAdminClient();
  const { data: profile } = await admin
    .from('profiles')
    .select(OWN_PROFILE_COLUMNS)
    .eq('id', user.id)
    .maybeSingle();

  return { auth: user, profile };
}

export async function getMyCoupons(userId: string) {
  const sb = await createClient();
  const { data } = await sb
    .from('coupons')
    .select('*')
    .eq('user_id', userId)
    .order('created_at', { ascending: false });
  return data ?? [];
}

export async function getMyPointHistory(userId: string) {
  const sb = await createClient();
  const { data } = await sb
    .from('point_history')
    .select('*')
    .eq('user_id', userId)
    .order('created_at', { ascending: false });
  return data ?? [];
}

export async function getMyNotifications(userId: string) {
  const sb = await createClient();
  const { data } = await sb
    .from('notifications')
    .select('*')
    .eq('user_id', userId)
    .order('created_at', { ascending: false });
  return data ?? [];
}
