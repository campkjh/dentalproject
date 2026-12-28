import type { SupabaseClient } from '@supabase/supabase-js';
import { communityPostFromRow, type CommunityPostRow } from '@/lib/community';
import type { CommunityViewer } from '@/lib/community-viewer';
import type { Post } from '@/types';

const POST_COLUMNS = `id, board_type, title, content, author_id, view_count, like_count, comment_count, comments(count),
  tags, has_answer, answer_count, is_anonymous, anonymous_id, image_url, thumbnail_url, is_secret, created_at,
  author:profiles!posts_author_id_fkey(name, is_doctor, profile_image)`;

/**
 * 이 사람이 볼 수 있는 커뮤니티 글. 익명 글은 DB 에서 글쓴이 말고는 직접 읽을 수 없어서(0034) 서버 권한으로 읽고, 볼 수 있는지는 여기서 거른다.
 *  · 의사 전용 게시판 — 의사·관리자만  · 비밀 상담글 — 글쓴이와 의사·관리자만  · 익명 글의 작성자 — 본인에게만(communityPostFromRow)
 */
export async function loadCommunityPosts(
  admin: SupabaseClient,
  viewer: CommunityViewer,
  { board, ids, limit }: { board?: Post['boardType']; ids?: string[]; limit: number }
): Promise<Post[]> {
  const openOrMine = viewer.id ? `is_secret.eq.false,author_id.eq.${viewer.id}` : 'is_secret.eq.false';
  let query = admin
    .from('posts')
    .select(POST_COLUMNS)
    .or(openOrMine, { referencedTable: 'comments' }) // 남의 비밀 댓글은 댓글 수에도 넣지 않는다
    .order('created_at', { ascending: false })
    .limit(limit);
  if (!viewer.doctor) query = query.eq('board_type', 'question').or(openOrMine);
  if (board) query = query.eq('board_type', board);
  if (ids) query = query.in('id', ids);
  const { data, error } = await query;
  if (error) throw error;

  const rows = (data ?? []) as unknown as CommunityPostRow[];
  const posts = rows.map((row) => communityPostFromRow(row, viewer.id));

  // 내 글에 달린 비밀 댓글은 나에게 보이므로 댓글 수에 더한다
  const mine = rows.filter((row) => row.author_id === viewer.id).map((row) => row.id);
  if (mine.length) {
    const { data: secrets, error: secretsError } = await admin
      .from('comments').select('post_id').in('post_id', mine).eq('is_secret', true).neq('author_id', viewer.id);
    if (secretsError) throw secretsError;
    for (const { post_id: postId } of secrets ?? []) {
      const post = posts.find(({ id }) => id === postId);
      if (post) post.commentCount += 1;
    }
  }
  return posts;
}
