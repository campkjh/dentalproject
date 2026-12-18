import { NextResponse, type NextRequest } from 'next/server';
import { createAdminClient, createClient } from '@/lib/supabase/server';
import { writeNotifications } from '@/lib/push/delivery';
import { identityRequiredResponse } from '@/lib/identity';

export const dynamic = 'force-dynamic';

const MAX_MESSAGE_LENGTH = 5000;

export async function GET(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params;
  const sb = await createClient();
  const { data, error } = await sb
    .from('consultation_messages')
    .select('id, sender_type, sender_id, content, image_url, created_at')
    .eq('room_id', id)
    .order('created_at', { ascending: true });
  if (error) return NextResponse.json({ error: error.message }, { status: 400 });
  return NextResponse.json({ messages: data ?? [] });
}

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id: roomId } = await params;
  const body = await req.json();
  const sb = await createClient();
  const {
    data: { user },
  } = await sb.auth.getUser();
  if (!user) return NextResponse.json({ error: '로그인이 필요합니다.' }, { status: 401 });

  // Determine sender_type from room ownership
  const { data: room } = await sb
    .from('consultation_rooms')
    .select('user_id, hospital_id, hospitals!inner(owner_id)')
    .eq('id', roomId)
    .maybeSingle();
  if (!room) return NextResponse.json({ error: '채팅방을 찾을 수 없습니다.' }, { status: 404 });
  const hospital = Array.isArray(room.hospitals) ? room.hospitals[0] : room.hospitals;
  if (room.user_id !== user.id && hospital?.owner_id !== user.id) return NextResponse.json({ error: '채팅방에 접근할 수 없습니다.' }, { status: 403 });

  // 보낸 사람 구분은 서버가 방 정보로만 정한다 — 방의 고객이면 'user', 방 병원의 대표(hospitals.owner_id)면 'hospital'.
  const senderType = room.user_id === user.id ? 'user' : 'hospital';
  // 고객 메시지만 본인인증(만 19세 이상)을 확인한다 — 병원 쪽 답장은 그대로 보낸다
  if (senderType === 'user') {
    const blocked = await identityRequiredResponse(user.id, '메시지를 보낼');
    if (blocked) return blocked;
  }

  const content = typeof body?.content === 'string' ? body.content.trim() : '';
  if (!content || content.length > MAX_MESSAGE_LENGTH) {
    return NextResponse.json({ error: '메시지는 1~5,000자로 입력해주세요.' }, { status: 400 });
  }

  // 0033 부터 클라이언트 INSERT 정책(insert_consult_msg)이 없다 — 위 참여자 확인을 통과한 뒤에만 서버 권한으로 쓴다.
  // room_id·sender_type·sender_id 는 요청 본문이 아니라 위에서 확인한 방·세션 값으로 고정한다.
  // (image_url 은 화면에서 보내지 않으므로 받지 않는다.)
  const admin = await createAdminClient();
  const { data, error } = await admin
    .from('consultation_messages')
    .insert({
      room_id: roomId,
      sender_type: senderType,
      sender_id: user.id,
      content,
    })
    .select('id, created_at')
    .single();

  if (error) return NextResponse.json({ error: error.message }, { status: 400 });

  // Touch room.last_message + last_at — 상담방에는 클라이언트 UPDATE 정책이 없어 서버 권한으로 갱신한다
  await admin
    .from('consultation_rooms')
    .update({ last_message: content, last_at: new Date().toISOString() })
    .eq('id', roomId);

  const recipient = senderType === 'user' ? hospital?.owner_id : room.user_id;
  if (recipient && recipient !== user.id) {
    const { error: notificationError } = await writeNotifications({
      user_id: recipient, type: 'info', title: '새 상담 메시지가 도착했습니다',
      content: '상담방에 새 메시지가 도착했어요. 앱에서 확인해주세요.',
      link: senderType === 'user' ? `/partner/chat?roomId=${roomId}` : `/consult/${room.hospital_id}`,
    });
    if (notificationError) console.error('Consultation message notification failed', { messageId: data.id });
  }

  return NextResponse.json({ id: data.id, createdAt: data.created_at });
}
