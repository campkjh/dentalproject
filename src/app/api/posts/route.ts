import { publicFeed } from '@/lib/showcase';
import { NextResponse, type NextRequest } from 'next/server';
import { createAdminClient, createClient } from '@/lib/supabase/server';
import { isOwnBlobUrl } from '@/lib/blob-url';
import { COMMUNITY_IMAGE_FOLDERS, selectedCustomerTags, TIP_TAG } from '@/lib/community';
import { loadCommunityPosts } from '@/lib/community-posts';
import { getCommunityViewer, isMissingSecretColumn } from '@/lib/community-viewer';
import { autoTags } from '@/lib/community-auto-tag';
import { identityRequiredResponse } from '@/lib/identity';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url);
  const rawLimit = Number(searchParams.get('limit') ?? 80);
  const limit = Number.isFinite(rawLimit) ? Math.min(Math.max(rawLimit, 1), 100) : 80;
  const board = searchParams.get('board');
  try {
  const sb = await createClient();

  // 의사 전용 게시판(자유·과별)은 의사·관리자에게만 — 고객 커뮤니티와 섞이지 않게
  const viewer = await getCommunityViewer(sb);
  if (board && ['question', 'free', 'dental'].includes(board) && !viewer.doctor && board !== 'question') {
    return NextResponse.json({ posts: [] }, { headers: { 'Cache-Control': 'private, no-store' } });
  }
  const posts = await loadCommunityPosts(await createAdminClient(), viewer, {
    board: board === 'question' || board === 'free' || board === 'dental' ? board : undefined,
    limit,
  });
  return NextResponse.json({ posts: !board || board === 'question' ? publicFeed(posts, limit) : posts }, { headers: { 'Cache-Control': 'private, no-store' } });
  } catch {
    return NextResponse.json({ error: '게시글을 불러오지 못했습니다.' }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  const body = await req.json();
  const sb = await createClient();
  const {
    data: { user },
  } = await sb.auth.getUser();
  if (!user) return NextResponse.json({ error: '로그인이 필요합니다.' }, { status: 401 });
  const blocked = await identityRequiredResponse(user.id, '글을 쓸');
  if (blocked) return blocked;
  const requestedBoard = body.boardType ?? 'free';
  if (!['question', 'free', 'dental'].includes(requestedBoard)) {
    return NextResponse.json({ error: '게시판 유형이 올바르지 않습니다.' }, { status: 400 });
  }
  const { data: profile } = await sb
    .from('profiles')
    .select('is_doctor')
    .eq('id', user.id)
    .maybeSingle();
  if (!profile?.is_doctor && requestedBoard !== 'question') {
    return NextResponse.json({ error: '일반 회원은 질문게시판에만 글을 작성할 수 있습니다.' }, { status: 403 });
  }

  // 고객 글은 선택한 주제 하나를 유지한다. 의사 글의 자동 태그는 기존대로 처리한다.
  const sentTags: string[] = Array.isArray(body.tags) ? body.tags.filter((tag: unknown): tag is string => typeof tag === 'string') : [];
  const tip = Boolean(profile?.is_doctor) && requestedBoard === 'question' && sentTags.includes(TIP_TAG);
  const tags = requestedBoard === 'question' && !tip
    ? selectedCustomerTags(sentTags)
    : [...(tip ? [TIP_TAG] : []), ...(await autoTags(requestedBoard, String(body.title ?? ''), String(body.content ?? '')))];
  if (!tags) return NextResponse.json({ error: '자유수다, 병원추천, 시술질문 중 카테고리 하나를 선택해주세요.' }, { status: 400 });
  const images = [body.imageUrl, body.thumbnailUrl].filter(Boolean);
  if (!images.every((url) => isOwnBlobUrl(url, COMMUNITY_IMAGE_FOLDERS))) {
    return NextResponse.json({ error: '사진을 다시 첨부해 주세요.' }, { status: 400 });
  }
  // 비밀 상담글 = 고객이 쓰는 질문만(꿀팁·의사 라운지는 비밀 없음)
  const secret = body.isSecret === true && requestedBoard === 'question' && !profile?.is_doctor;
  // 익명 번호는 댓글처럼 서버가 만든다 — 요청 본문 값을 받으면 다른 사람의 익명 번호를 흉내 낼 수 있다
  const anonymous = body.isAnonymous === true;
  const anonymousId = anonymous ? String(Math.floor(1000 + Math.random() * 9000)) : null;

  // 0033 부터 클라이언트 INSERT 정책(insert_own_post)이 없다 — 위 검사(본인인증·게시판·태그·비밀글)를 통과한 뒤에만
  // 서버 권한으로 쓴다. 작성자는 세션의 user.id 로 고정하고, 카운터·답변 상태·작성 시각은 DB 기본값에 맡긴다.
  const admin = await createAdminClient();
  const { data, error } = await admin
    .from('posts')
    .insert({
      author_id: user.id,
      board_type: requestedBoard,
      title: typeof body.title === 'string' ? body.title : '',
      content: typeof body.content === 'string' ? body.content : '',
      is_anonymous: anonymous,
      anonymous_id: anonymousId,
      image_url: body.imageUrl || null,
      thumbnail_url: body.thumbnailUrl || null,
      tags,
      ...(secret ? { is_secret: true } : {}),
    })
    .select('id')
    .single();

  if (error) {
    if (secret && isMissingSecretColumn(error)) return NextResponse.json({ error: '비밀글 기능을 준비하고 있어요. 잠시 뒤 다시 시도해 주세요.' }, { status: 503 });
    return NextResponse.json({ error: error.message }, { status: 400 });
  }
  return NextResponse.json({ id: data.id, tags, anonymousId });
}
