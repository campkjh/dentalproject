import { guardedWithdrawal } from '@/lib/withdrawal';
import { NextResponse } from 'next/server';
import { createAdminClient, createClient } from '@/lib/supabase/server';

export const dynamic = 'force-dynamic';

export async function DELETE() {
  const sb = await createClient();
  const { data: { user } } = await sb.auth.getUser();
  if (!user) return NextResponse.json({ error: '로그인이 필요합니다.' }, { status: 401 });

  const uid = user.id;
  const admin = await createAdminClient();

  return guardedWithdrawal(admin, uid, uid);
}
