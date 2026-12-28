import { NextResponse, type NextRequest } from 'next/server';
import { canManageHospital } from '@/lib/owned-hospital';
import { reservationTopic } from '@/lib/realtime/topic';
import { createAdminClient, createClient } from '@/lib/supabase/server';

export const dynamic = 'force-dynamic';

const NO_STORE = { 'Cache-Control': 'private, no-store' };

/** 예약 실시간 알림 채널 이름 — hospitalId 가 있으면 그 병원을 관리하는 사람에게만, 없으면 로그인한 본인 것 */
export async function GET(req: NextRequest) {
  const sb = await createClient();
  const { data: { user } } = await sb.auth.getUser();
  if (!user) return NextResponse.json({ error: '로그인이 필요합니다.' }, { status: 401, headers: NO_STORE });

  const hospitalId = req.nextUrl.searchParams.get('hospitalId');
  if (hospitalId === null) {
    return NextResponse.json({ topic: reservationTopic('user', user.id) }, { headers: NO_STORE });
  }
  if (!/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(hospitalId)) {
    return NextResponse.json({ error: '병원 정보가 올바르지 않습니다.' }, { status: 400, headers: NO_STORE });
  }
  if (!(await canManageHospital(await createAdminClient(), user.id, hospitalId))) {
    return NextResponse.json({ error: '이 병원의 예약을 볼 권한이 없습니다.' }, { status: 403, headers: NO_STORE });
  }
  return NextResponse.json({ topic: reservationTopic('hospital', hospitalId) }, { headers: NO_STORE });
}
