import { adminGuard } from '@/lib/admin-security';
/* eslint-disable @typescript-eslint/no-explicit-any */
import { guardedWithdrawal } from '@/lib/withdrawal';
import { recordAccess } from '@/lib/private-documents';
import { NextResponse, type NextRequest } from 'next/server';
import { createAdminClient, createClient } from '@/lib/supabase/server';

export const dynamic = 'force-dynamic';

async function requireAdmin() {
  const sb = await createClient();
  const { data: { user } } = await sb.auth.getUser();
  if (!user) return { error: NextResponse.json({ error: '로그인이 필요합니다.' }, { status: 401 }) };
  const { data: profile } = await sb.from('profiles').select('is_admin').eq('id', user.id).maybeSingle();
  if (!profile?.is_admin) return { error: NextResponse.json({ error: '관리자 권한이 필요합니다.' }, { status: 403 }) };
  return { sb, user };
}

export async function GET() {
  const denied = await adminGuard('users', 'GET');
  if (denied) return denied;

  const check = await requireAdmin();
  if (check.error) return check.error;

  // 회원 전화번호·성별 등은 0033 이후 세션 클라이언트로 읽을 수 없다 — 관리자 확인 뒤 서버 권한으로 읽는다
  const admin = await createAdminClient();
  if (!await recordAccess(admin, check.user.id, 'admin.read', 'users')) {
    return NextResponse.json({ error:'접근 기록을 저장할 수 없습니다.' }, { status:503 });
  }
  const { data, error } = await admin
    .from('profiles')
    .select('id, name, phone, login_type, gender, country, is_doctor, is_admin, points, created_at')
    .order('created_at', { ascending: false });
  if (error) return NextResponse.json({ error: error.message }, { status: 400 });

  const { data: authList, error: authError } = await admin.auth.admin.listUsers({ perPage: 1000 });
  if (authError) return NextResponse.json({ error: authError.message }, { status: 500 });
  const authMap = new Map<string, { email: string; bannedUntil: string | null }>();
  for (const u of authList?.users ?? []) {
    authMap.set(u.id, {
      email: u.email ?? '',
      bannedUntil: (u as any).banned_until ?? null,
    });
  }

  const now = Date.now();
  const users = (data ?? []).map((p: any) => {
    const info = authMap.get(p.id);
    const bannedUntilTs = info?.bannedUntil ? new Date(info.bannedUntil).getTime() : 0;
    return {
      ...p,
      email: info?.email ?? '',
      banned_until: info?.bannedUntil ?? null,
      is_banned: bannedUntilTs > now,
    };
  });

  return NextResponse.json({ users });
}

export async function POST(req: NextRequest) {
  const denied = await adminGuard('users', 'POST');
  if (denied) return denied;

  const check = await requireAdmin();
  if (check.error) return check.error;

  let body: { userId?: string; action?: string } = {};
  try { body = await req.json(); } catch { /* ignore */ }

  const userId = typeof body.userId === 'string' ? body.userId : '';
  const action = body.action;
  if (!userId || (action !== 'suspend' && action !== 'unsuspend' && action !== 'delete')) {
    return NextResponse.json({ error: '잘못된 요청입니다.' }, { status: 400 });
  }

  const admin = await createAdminClient();

  if (action === 'delete') return guardedWithdrawal(admin, userId, check.user.id);
  const {data:target}=await admin.from('profiles').select('is_admin').eq('id',userId).single();
  if (!target || target.is_admin || !await recordAccess(admin,check.user.id,'user.'+action,userId)) {
    return NextResponse.json({error:'관리자 계정 또는 처리할 수 없는 요청입니다.'},{status:403});
  }
  const banDuration = action === 'suspend' ? '8760h' : 'none';
  const { error } = await admin.auth.admin.updateUserById(userId, { ban_duration: banDuration } as any);
  if (error) return NextResponse.json({ error: error.message }, { status: 400 });
  return NextResponse.json({ ok: true });
}
