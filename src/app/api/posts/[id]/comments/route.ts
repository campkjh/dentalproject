import { writeNotifications } from '@/lib/push/delivery';
import { NextResponse } from 'next/server';
import type { SupabaseClient } from '@supabase/supabase-js';
import { createAdminClient, createClient } from '@/lib/supabase/server';
import { communityCommentNotifications } from '@/lib/community-comment-notification';
import { isDoctorOnlyBoard, visibleAuthorId } from '@/lib/community';
import { canSeeSecretPost, getCommunityViewer, isMissingSecretColumn } from '@/lib/community-viewer';
import { identityRequiredResponse } from '@/lib/identity';

export const dynamic = 'force-dynamic';
type Context = { params: Promise<{ id: string }> };
function one<T>(value: T | T[] | null | undefined): T | undefined {
  return Array.isArray(value) ? value[0] : value ?? undefined;
}

type CommentAccess = { id: string; author_id: string; parent_comment_id: string | null; is_secret?: boolean | null };

/** 비밀 댓글은 댓글 쓴이와 글 작성자만 본다. 비밀 댓글에 단 답글도 비밀이고, 원댓글 쓴이에게도 보인다 */
function visibleComments<T extends CommentAccess>(rows: T[], postAuthorId: string | undefined, viewerId: string | null) {
  const byId = new Map(rows.map(row => [row.id, row]));
  return rows.filter(row => {
    const parent = row.parent_comment_id ? byId.get(row.parent_comment_id) : undefined;
    if (!row.is_secret && !parent?.is_secret) return true;
    return viewerId !== null && [row.author_id, postAuthorId, parent?.is_secret ? parent.author_id : undefined].includes(viewerId);
  });
}

async function visibleCommentCount(admin: SupabaseClient, postId: string, postAuthorId: string | undefined, viewerId: string) {
  const { data } = await admin.from('comments').select('id, author_id, parent_comment_id, is_secret').eq('post_id', postId);
  return visibleComments((data ?? []) as CommentAccess[], postAuthorId, viewerId).length;
}

export async function GET(_request: Request, { params }: Context) {
  try {
    const { id } = await params;
    const sb = await createClient();
    const viewer = await getCommunityViewer(sb);
    // 익명 글·댓글은 DB 에서 직접 읽을 수 없어서(0034) 서버 권한으로 읽고, 볼 수 있는지는 여기서 거른다
    const admin = await createAdminClient();
    const { data: parentPost } = await admin.from('posts').select('board_type, author_id, is_secret').eq('id', id).maybeSingle();
    if (!parentPost) return NextResponse.json({ error: '게시글을 찾을 수 없습니다.' }, { status: 404 });
    if (isDoctorOnlyBoard(parentPost.board_type) && !viewer.doctor) {
      return NextResponse.json({ error: '의사 회원만 볼 수 있는 글이에요.' }, { status: 403 });
    }
    if (!canSeeSecretPost(parentPost, viewer)) return NextResponse.json({ error: '비밀 상담글은 작성자와 의사만 볼 수 있어요.' }, { status: 403 });
    const { data: rows, error } = await admin.from('comments')
      .select('id, post_id, author_id, parent_comment_id, content, is_anonymous, anonymous_id, is_secret, like_count, created_at, author:profiles!comments_author_id_fkey(name, is_doctor, profile_image)')
      .eq('post_id', id).order('created_at', { ascending: true });
    if (error) throw error;
    const comments = visibleComments(rows ?? [], parentPost.author_id, viewer.id)
      .map(row => ({ ...row, author: one(row.author) }));
    const user = viewer.id ? { id: viewer.id } : null;
    const doctorIds = [...new Set(comments.filter(c => c.author?.is_doctor && !c.is_anonymous).map(c => c.author_id))];
    const { data: doctors } = doctorIds.length ? await sb.from('doctors').select('user_id, title, specialty, profile_image, hospitals(name)').in('user_id', doctorIds) : { data: [] };
    const doctorMap = new Map((doctors ?? []).map(doctor => [doctor.user_id, { ...doctor, hospital: one(doctor.hospitals) }]));
    const commentIds = comments.map(c => c.id);
    const { data: likes } = user && commentIds.length ? await sb.from('comment_likes').select('comment_id').eq('user_id', user.id).in('comment_id', commentIds) : { data: [] };
    const liked = new Set((likes ?? []).map(like => like.comment_id));
    return NextResponse.json({ commentCount: comments.length, comments: comments.map(row => {
      const doctor = doctorMap.get(row.author_id);
      return {
        id: row.id, postId: row.post_id, authorId: visibleAuthorId(row, viewer.id),
        authorName: row.is_anonymous ? '익명' : row.author?.name || '익명',
        authorIsDoctor: !row.is_anonymous && row.author?.is_doctor,
        authorTitle: row.is_anonymous ? undefined : doctor?.title,
        authorHospital: row.is_anonymous ? undefined : doctor?.hospital?.name,
        authorSpecialty: row.is_anonymous ? undefined : doctor?.specialty,
        authorProfileImage: row.is_anonymous ? undefined : doctor?.profile_image || row.author?.profile_image,
        parentCommentId: row.parent_comment_id, content: row.content,
        isAnonymous: row.is_anonymous, anonymousId: row.anonymous_id, isSecret: Boolean(row.is_secret),
        likeCount: row.like_count ?? 0, liked: liked.has(row.id),
        createdAt: row.created_at, date: row.created_at ? new Date(row.created_at).toLocaleDateString('ko-KR') : '',
      };
    }) }, { headers: { 'Cache-Control': 'private, no-store' } });
  } catch {
    return NextResponse.json({ error: '댓글을 불러오지 못했습니다.' }, { status: 500 });
  }
}

export async function POST(request: Request, { params }: Context) {
  try {
    const { id } = await params;
    const sb = await createClient();
    const { data: { user } } = await sb.auth.getUser();
    if (!user) return NextResponse.json({ error: '로그인이 필요합니다.' }, { status: 401 });
    const blocked = await identityRequiredResponse(user.id, '댓글을 쓸');
    if (blocked) return blocked;
    const body = await request.json();
    const content = typeof body.content === 'string' ? body.content.trim() : '';
    if (!content || content.length > 5000) return NextResponse.json({ error: '댓글은 1~5,000자로 입력해주세요.' }, { status: 400 });
    const admin = await createAdminClient();
    const { data: post } = await admin.from('posts').select('board_type, author_id, is_secret').eq('id', id).maybeSingle();
    if (!post) return NextResponse.json({ error: '게시글을 찾을 수 없습니다.' }, { status: 404 });
    const viewer = await getCommunityViewer(sb);
    if (!canSeeSecretPost(post, viewer)) return NextResponse.json({ error: '이 게시글에 댓글을 남길 수 없습니다.' }, { status: 403 });
    if (isDoctorOnlyBoard(post.board_type) && !viewer.doctor) {
      return NextResponse.json({ error: '의사 회원만 댓글을 남길 수 있어요.' }, { status: 403 });
    }
    let parentAuthorId: string | undefined;
    let parentSecret = false;
    if (body.parentCommentId) {
      const { data: parent } = await admin.from('comments').select('id, author_id, parent_comment_id, is_secret').eq('id', body.parentCommentId).eq('post_id', id).single();
      if (!parent || parent.parent_comment_id || !visibleComments([parent], post.author_id, user.id).length) return NextResponse.json({ error: '답글을 작성할 댓글을 찾을 수 없습니다.' }, { status: 400 });
      parentAuthorId = parent.author_id;
      parentSecret = Boolean(parent.is_secret);
    }
    const anonymous = post.board_type === 'free';
    const secret = body.isSecret === true || parentSecret; // 비밀 댓글에 단 답글은 늘 비밀
    // 0033 부터 클라이언트 INSERT 정책(insert_own_comment)이 없다 — 위 검사(본인인증·글 열람 권한·의사 게시판·답글 깊이)를
    // 마친 뒤에만 서버 권한으로 쓴다. 작성자는 세션의 user.id 로 고정한다.
    const { data, error } = await admin.from('comments').insert({
      ...(secret ? { is_secret: true } : {}),
      post_id: id, author_id: user.id, content, is_anonymous: anonymous,
      anonymous_id: anonymous ? String(Math.floor(1000 + Math.random() * 9000)) : null,
      parent_comment_id: body.parentCommentId || null,
    }).select('id').single();
    if (error) {
      if (secret && isMissingSecretColumn(error)) return NextResponse.json({ error: '비밀 댓글 기능을 준비하고 있어요. 잠시 뒤 다시 시도해 주세요.' }, { status: 503 });
      return NextResponse.json({ error: error.message }, { status: 400 });
    }
    // Recipient RLS prevents a commenter from writing another member's inbox.
    // Use the service client only after the authorized comment has been saved.
    const notifications = communityCommentNotifications({
      commentId: data.id, postId: id, board: post.board_type,
      actorId: user.id, postAuthorId: post.author_id, parentAuthorId, parentSecret, secret,
    });
    let notificationsDelivered = true;
    if (notifications.length) {
      try {
        let result = await writeNotifications(notifications, { onConflict: 'id', ignoreDuplicates: true });
        if (result.error) result = await writeNotifications(notifications, { onConflict: 'id', ignoreDuplicates: true });
        if (result.error) throw result.error;
      } catch {
        notificationsDelivered = false;
        console.error('Community comment notification delivery failed', { commentId: data.id });
      }
    }
    const count = await visibleCommentCount(admin, id, post.author_id, user.id);
    return NextResponse.json({ id: data.id, commentCount: count, notificationsDelivered }, { status: 201 });
  } catch {
    return NextResponse.json({ error: '댓글을 등록하지 못했습니다.' }, { status: 500 });
  }
}

export async function DELETE(request: Request, { params }: Context) {
  try {
    const { id } = await params;
    const sb = await createClient();
    const { data: { user } } = await sb.auth.getUser();
    if (!user) return NextResponse.json({ error: '로그인이 필요합니다.' }, { status: 401 });
    const { commentId } = await request.json();
    const { data: comment } = await sb.from('comments').select('author_id').eq('id', commentId).eq('post_id', id).single();
    if (!comment) return NextResponse.json({ error: '댓글을 찾을 수 없습니다.' }, { status: 404 });
    if (comment.author_id !== user.id) return NextResponse.json({ error: '본인의 댓글만 삭제할 수 있습니다.' }, { status: 403 });
    const { error } = await sb.from('comments').delete().eq('id', commentId).eq('post_id', id).eq('author_id', user.id);
    if (error) return NextResponse.json({ error: error.message }, { status: 400 });
    const admin = await createAdminClient();
    const { data: post } = await admin.from('posts').select('author_id').eq('id', id).maybeSingle();
    return NextResponse.json({ ok: true, commentCount: await visibleCommentCount(admin, id, post?.author_id, user.id) });
  } catch {
    return NextResponse.json({ error: '댓글을 삭제하지 못했습니다.' }, { status: 500 });
  }
}
