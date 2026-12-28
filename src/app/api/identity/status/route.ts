import { NextResponse } from 'next/server';
import { IdentityLookupError, getIdentityStatus } from '@/lib/identity';
import { createAdminClient, createClient } from '@/lib/supabase/server';

export const dynamic = 'force-dynamic';

/** 로그인한 사용자가 본인인증을 해야 하는지 — IdentityGate가 쓴다. */
export async function GET() {
  const sb = await createClient();
  const {
    data: { user },
  } = await sb.auth.getUser();
  if (!user) return NextResponse.json({ required: false, verified: false, loggedIn: false });

  const admin = await createAdminClient();
  try {
    const status = await getIdentityStatus(admin, user.id);
    return NextResponse.json({ ...status, loggedIn: true });
  } catch (error) {
    if (!(error instanceof IdentityLookupError)) throw error;
    // IdentityGate 는 성공 응답이 아니면 아무 데도 보내지 않고 다음 화면 이동 때 다시 묻는다
    return NextResponse.json({ error: '잠시 후 다시 시도해 주세요.' }, { status: 503 });
  }
}
