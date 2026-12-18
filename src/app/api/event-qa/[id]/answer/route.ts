import { NextResponse, type NextRequest } from 'next/server';
import { createAdminClient, createClient } from '@/lib/supabase/server';

export const dynamic = 'force-dynamic';

const MAX_ANSWER_LENGTH = 5000;

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { answer } = await req.json();
  const sb = await createClient();
  const { data: { user } } = await sb.auth.getUser();
  if (!user) return NextResponse.json({ error: '로그인이 필요합니다.' }, { status: 401 });

  const text = typeof answer === 'string' ? answer.trim() : '';
  if (!text || text.length > MAX_ANSWER_LENGTH) {
    return NextResponse.json({ error: '답변은 1~5,000자로 입력해주세요.' }, { status: 400 });
  }

  // 0033 부터 클라이언트 UPDATE 정책(answer_event_qa)이 없다 — 이 질문이 내 병원(hospitals.owner_id) 이벤트의 것인지
  // 서버에서 직접 확인한 뒤에만 답변 칸(answer·answered_by·answered_at)만 서버 권한으로 바꾼다.
  const admin = await createAdminClient();
  const { data: qa } = await admin.from('event_qa').select('id, event_id').eq('id', id).maybeSingle();
  if (!qa) return NextResponse.json({ error: '질문을 찾을 수 없습니다.' }, { status: 404 });
  const { data: event } = await admin.from('events').select('hospital_id').eq('id', qa.event_id).maybeSingle();
  const { data: hospital } = event?.hospital_id
    ? await admin.from('hospitals').select('owner_id').eq('id', event.hospital_id).maybeSingle()
    : { data: null };
  if (!hospital || hospital.owner_id !== user.id) {
    return NextResponse.json({ error: '질문을 찾을 수 없습니다.' }, { status: 404 });
  }

  const { error } = await admin
    .from('event_qa')
    .update({ answer: text, answered_by: user.id, answered_at: new Date().toISOString() })
    .eq('id', id);
  if (error) return NextResponse.json({ error: error.message }, { status: 400 });
  return NextResponse.json({ ok: true });
}
