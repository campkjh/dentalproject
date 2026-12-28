/* eslint-disable @typescript-eslint/no-explicit-any */
import { NextResponse } from 'next/server';
import { visibleAuthorId } from '@/lib/community';
import { createAdminClient } from '@/lib/supabase/server';

export const dynamic = 'force-dynamic';

// 응답을 모두가 함께 쓰는 임시 저장본(CDN)에 두므로, 로그인한 사람과 상관없이 누구나 볼 수 있는 글과 댓글만 싣는다.
export async function GET() {
  const admin = await createAdminClient();

  const { data: postRows } = await admin
    .from('posts')
    .select('id, content, tags, author_id, is_anonymous, created_at, author:profiles!posts_author_id_fkey (name)')
    .eq('board_type', 'question')
    .eq('is_secret', false)
    .order('created_at', { ascending: true })
    .limit(50);
  const posts = (postRows ?? []) as any[];

  const { data: commentRows } = posts.length
    ? await admin
        .from('comments')
        .select('id, post_id, content, created_at, author:profiles!comments_author_id_fkey (name, is_doctor)')
        .in('post_id', posts.map((p) => p.id))
        .eq('is_secret', false)
        .eq('is_anonymous', false)
        .order('created_at', { ascending: true })
        .limit(200)
    : { data: [] };
  const doctorReplies = ((commentRows ?? []) as any[]).filter((c) => c.author?.is_doctor);

  const questions = posts.map((p) => ({
    id: p.id,
    content: p.content,
    category: (p.tags?.[0]) || '기타',
    authorName: (!p.is_anonymous && p.author?.name) || '익명',
    authorId: visibleAuthorId(p, null),
    createdAt: p.created_at,
    replies: doctorReplies
      .filter((c) => c.post_id === p.id)
      .map((c) => ({
        id: c.id,
        doctorName: c.author?.name ?? '의사',
        content: c.content,
        createdAt: c.created_at,
      })),
  }));

  return NextResponse.json(
    { questions },
    { headers: { 'Cache-Control': 'public, s-maxage=30, stale-while-revalidate=120' } }
  );
}
