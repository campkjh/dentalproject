import { NextResponse } from 'next/server';
import { createAdminClient, createClient } from '@/lib/supabase/server';
import { getCommunityViewer } from '@/lib/community-viewer';
import { communityPostFromRow, type CommunityPostRow } from '@/lib/community';
import { loadOwnPostRows } from '@/lib/own-posts';

export const dynamic = 'force-dynamic';

export async function GET() {
  const client = await createClient();
  const viewer = await getCommunityViewer(client);
  if (!viewer.id) return NextResponse.json({ error: '로그인이 필요합니다.' }, { status: 401 });
  // 내 글만 고르므로 서버 권한으로 읽는다 — 익명 댓글까지 댓글 수에 들어간다(0034)
  const { data, error } = await loadOwnPostRows(await createAdminClient(), viewer.id, viewer.doctor);
  if (error) return NextResponse.json({ error: '내가 쓴 글을 불러오지 못했어요.' }, { status: 500 });
  return NextResponse.json({ userId: viewer.id, posts: ((data ?? []) as unknown as CommunityPostRow[]).map((row) => communityPostFromRow(row, viewer.id)) },
    { headers: { 'Cache-Control': 'private, no-store' } });
}
