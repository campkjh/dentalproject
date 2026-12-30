import type { createAdminClient } from './supabase/server';
import { recordAccess } from './private-documents';

type Admin = Awaited<ReturnType<typeof createAdminClient>>;
const unavailable = () =>
  Response.json(
    { error: '기록을 확인할 수 없어 삭제하지 않았습니다. 잠시 후 다시 시도해 주세요.' },
    { status: 503 },
  );

// Never issue independent deletes. Auth owns the single transaction and database cascades.
export async function guardedWithdrawal(admin: Admin, uid: string, actor: string) {
  const [profile, ...checks] = await Promise.all([
    admin.from('profiles').select('is_admin,is_doctor,points').eq('id', uid).single(),
    admin.from('reservations').select('id').eq('user_id', uid).limit(1),
    admin.from('point_history').select('id').eq('user_id', uid).limit(1),
    admin.from('coupons').select('id').eq('user_id', uid).eq('status', 'used').limit(1),
    admin.from('hospitals').select('id').eq('owner_id', uid).limit(1),
    admin.from('doctors').select('id').eq('user_id', uid).limit(1),
  ]);
  if (profile.error || !profile.data || checks.some((c) => c.error || !c.data)) return unavailable();
  if (
    profile.data.is_admin ||
    profile.data.is_doctor ||
    profile.data.points ||
    checks.some((c) => c.data?.length)
  ) {
    return Response.json(
      { error: '거래 기록 또는 계정 권한 확인이 필요합니다. 고객센터에 탈퇴를 요청해 주세요.' },
      { status: 409 },
    );
  }
  if (!(await recordAccess(admin, actor, 'withdraw.request', uid))) return unavailable();
  const { error } = await admin.auth.admin.deleteUser(uid);
  if (error) return unavailable();
  await recordAccess(admin, actor, 'withdraw.completed', uid);
  return Response.json({ ok: true });
}
