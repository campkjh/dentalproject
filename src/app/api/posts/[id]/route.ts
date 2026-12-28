import { NextResponse } from 'next/server';
import { createAdminClient, createClient } from '@/lib/supabase/server';
import { isOwnBlobUrl } from '@/lib/blob-url';
import { COMMUNITY_IMAGE_FOLDERS, selectedCustomerTags, TIP_TAG } from '@/lib/community';
import { loadCommunityPosts } from '@/lib/community-posts';
import { getCommunityViewer } from '@/lib/community-viewer';

export const dynamic = 'force-dynamic';

export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;
    const viewer = await getCommunityViewer(await createClient());
    const [post] = await loadCommunityPosts(await createAdminClient(), viewer, { ids: [id], limit: 1 });
    if (!post) return NextResponse.json({ error: '게시글을 찾을 수 없습니다.' }, { status: 404 });
    return NextResponse.json({ post }, { headers: { 'Cache-Control': 'private, no-store' } });
  } catch {
    return NextResponse.json({ error: '게시글을 불러오지 못했습니다.' }, { status: 500 });
  }
}

export async function DELETE(
  _req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params;
  const sb = await createClient();
  const { data: { user } } = await sb.auth.getUser();
  if (!user) return NextResponse.json({ error: '로그인이 필요합니다.' }, { status: 401 });

  const { data: post } = await sb.from('posts').select('author_id').eq('id', id).single();
  if (!post) return NextResponse.json({ error: '게시글을 찾을 수 없습니다.' }, { status: 404 });
  if (post.author_id !== user.id) return NextResponse.json({ error: '권한이 없습니다.' }, { status: 403 });

  const { error } = await sb.from('posts').delete().eq('id', id);
  if (error) return NextResponse.json({ error: error.message }, { status: 400 });
  return NextResponse.json({ ok: true });
}

export async function PATCH(
  req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params;
  const body = await req.json();
  const sb = await createClient();
  const { data: { user } } = await sb.auth.getUser();
  if (!user) return NextResponse.json({ error: '로그인이 필요합니다.' }, { status: 401 });

  const { data: post } = await sb.from('posts').select('author_id, image_url').eq('id', id).single();
  if (!post) return NextResponse.json({ error: '게시글을 찾을 수 없습니다.' }, { status: 404 });
  if (post.author_id !== user.id) return NextResponse.json({ error: '권한이 없습니다.' }, { status: 403 });

  const patch: Record<string, unknown> = {};
  if (typeof body.title === 'string') patch.title = body.title;
  if (typeof body.content === 'string') patch.content = body.content;
  if (Array.isArray(body.tags)) {
    const { data: context } = await sb.from('posts').select('board_type, tags, author:profiles!posts_author_id_fkey(is_doctor)').eq('id', id).single();
    if (!context) return NextResponse.json({ error: '게시글 정보를 확인하지 못했습니다.' }, { status: 500 });
    const author = Array.isArray(context.author) ? context.author[0] : context.author;
    if (context.board_type === 'question' && !context.tags?.includes(TIP_TAG) && !author?.is_doctor) {
      const tags = selectedCustomerTags(body.tags);
      if (!tags) return NextResponse.json({ error: '카테고리 하나를 선택해주세요.' }, { status: 400 });
      patch.tags = tags;
    } else patch.tags = body.tags.filter((tag: unknown): tag is string => typeof tag === 'string');
  }
  if (typeof body.imageUrl === 'string' || body.imageUrl === null) {
    if (body.imageUrl && body.imageUrl !== post.image_url && !isOwnBlobUrl(body.imageUrl, COMMUNITY_IMAGE_FOLDERS)) {
      return NextResponse.json({ error: '사진을 다시 첨부해 주세요.' }, { status: 400 });
    }
    patch.image_url = body.imageUrl;
    patch.thumbnail_url = body.imageUrl;
  }

  // 0033 부터 클라이언트 UPDATE 정책(update_own_post)이 없다 — 작성자 확인 뒤 위 허용 컬럼(제목·내용·태그·이미지)만
  // 서버 권한으로 바꾼다. board_type·is_secret·카운터 등은 여기서도 바꾸지 않는다.
  const admin = await createAdminClient();
  const { error } = await admin.from('posts').update(patch).eq('id', id).eq('author_id', user.id);
  if (error) return NextResponse.json({ error: error.message }, { status: 400 });
  return NextResponse.json({ ok: true });
}
