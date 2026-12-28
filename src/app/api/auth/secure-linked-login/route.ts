import { NextResponse } from 'next/server';
import { secureLinkedLogin } from '@/lib/linked-login-server';
import { createAdminClient, createClient } from '@/lib/supabase/server';

export const dynamic = 'force-dynamic';

/** 앱의 카카오·애플 로그인(화면 이동 없음)과 이미 로그인된 기기에서 부른다 — 웹 로그인은 /auth/callback 이 바로 처리한다 */
export async function POST() {
  const sb = await createClient();
  const { data: { user } } = await sb.auth.getUser();
  if (!user) return NextResponse.json({ error: '로그인이 필요합니다.' }, { status: 401 });
  const result = await secureLinkedLogin(sb, await createAdminClient(), user);
  return NextResponse.json({ result }, { status: result === 'failed' ? 503 : 200 });
}
