/* eslint-disable @typescript-eslint/no-explicit-any */
import { NextResponse, type NextRequest } from 'next/server';
import { createAdminClient, createClient } from '@/lib/supabase/server';
import { identityRequiredResponse } from '@/lib/identity';

export const dynamic = 'force-dynamic';

async function resolveHospitalId(sb: any, hospitalIdOrSlug: string) {
  if (/^[0-9a-f]{8}-/.test(hospitalIdOrSlug)) return hospitalIdOrSlug;
  const { data } = await sb.from('hospitals').select('id').eq('slug', hospitalIdOrSlug).maybeSingle();
  return data?.id ?? null;
}

/** 이 사용자가 볼 수 있는 병원인지(RLS: 승인된 병원 또는 본인 병원) — 새 상담방은 이런 병원에만 만든다 */
async function canOpenRoomWith(sb: any, hospitalId: string) {
  const { data } = await sb.from('hospitals').select('id').eq('id', hospitalId).maybeSingle();
  return Boolean(data);
}

/**
 * POST /api/consult/rooms { hospitalId }
 * Creates (if needed) and returns the room id for the authenticated user + hospital.
 */
export async function POST(req: NextRequest) {
  const { hospitalId } = await req.json();
  const sb = await createClient();
  const {
    data: { user },
  } = await sb.auth.getUser();
  if (!user) return NextResponse.json({ error: '로그인이 필요합니다.' }, { status: 401 });

  const hId = await resolveHospitalId(sb, hospitalId);
  if (!hId) return NextResponse.json({ error: '병원을 찾을 수 없습니다.' }, { status: 404 });

  // Try get
  const { data: existing } = await sb
    .from('consultation_rooms')
    .select('id')
    .eq('user_id', user.id)
    .eq('hospital_id', hId)
    .maybeSingle();

  if (existing) return NextResponse.json({ id: existing.id });

  // 새 상담방은 본인인증(만 19세 이상)을 마친 고객만 — 이미 있는 방을 여는 건 조회라 막지 않는다(메시지 전송은 따로 막는다)
  const blocked = await identityRequiredResponse(user.id, '상담을 시작할');
  if (blocked) return blocked;
  if (!(await canOpenRoomWith(sb, hId))) return NextResponse.json({ error: '병원을 찾을 수 없습니다.' }, { status: 404 });

  // 0033 부터 클라이언트 INSERT 정책(insert_own_consult_room)이 없다 — 위 검사를 통과한 뒤에만 서버 권한으로 만든다.
  // 고객은 세션의 user.id 로 고정한다.
  const admin = await createAdminClient();
  const { data: created, error } = await admin
    .from('consultation_rooms')
    .insert({ user_id: user.id, hospital_id: hId })
    .select('id')
    .single();

  if (error?.code === '23505') {
    // 같은 고객·병원 방을 동시에 두 번 만들려 한 경우(unique(user_id, hospital_id)) — 이미 생긴 방을 돌려준다
    const { data: raced } = await admin
      .from('consultation_rooms')
      .select('id')
      .eq('user_id', user.id)
      .eq('hospital_id', hId)
      .maybeSingle();
    if (raced) return NextResponse.json({ id: raced.id });
  }
  if (error) return NextResponse.json({ error: error.message }, { status: 400 });
  return NextResponse.json({ id: created.id });
}
