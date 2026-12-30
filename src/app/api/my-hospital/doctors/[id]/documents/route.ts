import { NextResponse, type NextRequest } from 'next/server';
import { verifiedSession, auditEvent } from '@/lib/admin-security';
import { documentLink } from '@/lib/document-policy';
import { createAdminClient, createClient } from '@/lib/supabase/server';

export const dynamic = 'force-dynamic';

type DoctorDocumentRow = { kind: string; url: string; created_at: string | null };

/**
 * 의사 가입 신청 서류(면허증·전문의 자격증 이미지) 보기 — 그 의사가 신청한 병원의 대표(hospitals.owner_id)나 플랫폼 관리자만.
 * 서류는 서버 전용 표 doctor_documents 에 있어(anon·authenticated 권한 없음, 0033) 확인 뒤 service role 로 읽는다.
 */
export async function GET(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const sb = await createClient();
  const { data: { user } } = await sb.auth.getUser();
  if (!user) return NextResponse.json({ error: '로그인이 필요합니다.' }, { status: 401 });

  const admin = await createAdminClient();
  const { data: doctor } = await admin.from('doctors').select('id, hospital_id').eq('id', id).maybeSingle();
  if (!doctor) return NextResponse.json({ error: '해당 의사를 찾을 수 없습니다.' }, { status: 404 });

  const [{ data: profile }, { data: hospital }] = await Promise.all([
    admin.from('profiles').select('is_admin').eq('id', user.id).maybeSingle(),
    doctor.hospital_id
      ? admin.from('hospitals').select('owner_id').eq('id', doctor.hospital_id).maybeSingle()
      : Promise.resolve({ data: null as { owner_id: string | null } | null }),
  ]);
  if (profile?.is_admin && !await verifiedSession(sb,user.id)) return NextResponse.json({error:'인증 필요'},{status:403});
  const allowed = Boolean(profile?.is_admin) || Boolean(hospital?.owner_id && hospital.owner_id === user.id);
  if (!allowed) return NextResponse.json({ error: '해당 의사를 찾을 수 없습니다.' }, { status: 404 });

  const { data, error } = await admin
    .from('doctor_documents')
    .select('kind, url, created_at')
    .eq('doctor_id', id)
    .order('created_at', { ascending: true });
  if (error) {
    console.error('[doctor-documents] 조회 실패', error.message ?? '');
    return NextResponse.json({ error: '서류를 불러오지 못했습니다.' }, { status: 500 });
  }

  if (!await auditEvent(admin,user.id,'doctor.list',id)) return NextResponse.json({error:'기록 실패'},{status:503});
  const documents = ((data ?? []) as DoctorDocumentRow[])
    .map(row => ({ kind: row.kind, url: documentLink('doctor',id,row.url) })).filter(row => row.url);
  return NextResponse.json({ documents }, { headers: { 'Cache-Control': 'private, no-store' } });
}
