import { NextResponse } from 'next/server';
import { createAdminClient, createClient } from '@/lib/supabase/server';
type Client = Awaited<ReturnType<typeof createClient>>;
type Service = Awaited<ReturnType<typeof createAdminClient>>;

export async function verifiedSession(sb: Client, userId: string) {
  const { data, error } = await sb.auth.getClaims();
  const claims = data?.claims;
  return !error &&
    claims?.sub === userId &&
    (claims.aal === 'aal1' || claims.aal === 'aal2') &&
    typeof claims.session_id === 'string' &&
    claims.session_id
    ? claims.session_id
    : null;
}
export async function auditEvent(admin: Service, actor: string, action: string, subject: string) {
  const { error } = await admin.from('admin_security_events').insert({ actor, action, subject });
  return !error || (action === 'login' && error.code === '23505');
}
export async function isOwner(admin: Service, id: string) {
  const { data, error } = await admin.from('admin_owners').select('user_id').eq('user_id', id).maybeSingle();
  return !error && data?.user_id === id;
}
export function denial(status: number) {
  return NextResponse.json(
    {
      error:
        status === 401
          ? '로그인이 필요합니다.'
          : status === 503
            ? '보안 상태를 확인할 수 없습니다.'
            : '관리자 권한과 로그인 상태을 확인해 주세요.',
    },
    { status, headers: { 'Cache-Control': 'private, no-store' } },
  );
}
export async function adminGuard(resource: string, method: string) {
  const sb = await createClient();
  const {
    data: { user },
    error,
  } = await sb.auth.getUser();
  if (error || !user) return denial(401);
  const { data: profile } = await sb.from('profiles').select('is_admin').eq('id', user.id).maybeSingle();
  if (!profile?.is_admin) return denial(403);
  const admin = await createAdminClient();
  if (!(await verifiedSession(sb, user.id))) {
    await auditEvent(admin, user.id, 'access.denied', resource);
    return denial(403);
  }
  if ((resource === 'admins' || (resource === 'users' && method !== 'GET')) && !(await isOwner(admin, user.id))) {
    await auditEvent(admin, user.id, 'access.denied', resource);
    return denial(403);
  }
  if (
    !(await auditEvent(
      admin,
      user.id,
      method === 'GET' ? 'admin.read' : 'admin.' + method.toLowerCase(),
      resource,
    ))
  )
    return denial(503);
  return null;
}
