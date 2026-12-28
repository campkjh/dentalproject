import type { Post } from '@/types';

// 의사 전용 게시판(의사끼리) — 고객에게는 목록·상세·댓글 모두 보이지 않는다(API 에서 거름)
export const DOCTOR_ONLY_BOARDS: Post['boardType'][] = ['free', 'dental'];
export const isDoctorOnlyBoard = (board: string | null | undefined) => board === 'free' || board === 'dental';
// 의사 꿀팁 = 고객 커뮤니티(question 게시판)에 의사가 남기는 글. DB 칸을 늘리지 않고 첫 태그로 표시한다.
export const TIP_TAG = '의사꿀팁';
// 예전에 의사 계정이 질문 게시판에 쓴 글(표시 없음)도 꿀팁으로 본다 — 고객 질문 칸·답변 대기에 섞이지 않게
export const isTipPost = (post: Pick<Post, 'boardType' | 'tags' | 'authorTitle'>) => post.boardType === 'question' && (post.tags.includes(TIP_TAG) || post.authorTitle === '의사');

export type CustomerConsultFilter = 'all' | 'waiting' | 'mytips';

/** The shared consultation feed includes both customer questions and doctors' tips. */
export function postInCustomerConsult(post: Pick<Post, 'boardType' | 'tags' | 'authorTitle' | 'authorId' | 'hasAnswer' | 'answerCount'>, filter: CustomerConsultFilter, userId?: string) {
  if (post.boardType !== 'question') return false;
  if (filter === 'waiting') return !isTipPost(post) && !(post.hasAnswer || post.answerCount);
  if (filter === 'mytips') return Boolean(userId) && isTipPost(post) && post.authorId === userId;
  return true;
}

// 고객 커뮤니티 주제(261101) — 진료 과목(임플란트·교정…) 대신 글 성격으로 나눈다. 의사꿀팁 = 의사가 쓴 글(TIP_TAG).
export const communityTopicTags = ['자유수다', '시술질문', '병원추천'];
export type CustomerTopic = '자유수다' | '시술질문' | '병원추천';
export function isCustomerTopic(value: unknown): value is CustomerTopic {
  return typeof value === 'string' && communityTopicTags.includes(value);
}
/** 고객이 고른 주제 하나를 첫 태그로 저장하며, 이전 주제와 의사꿀팁 표시는 제외한다. */
export function customerPostTags(topic: unknown, existing: string[] = []): string[] | null {
  if (!isCustomerTopic(topic)) return null;
  return [topic, ...existing.filter(tag => !isCustomerTopic(tag) && tag !== TIP_TAG)].slice(0, 5);
}
export function selectedCustomerTags(value: unknown): string[] | null {
  if (!Array.isArray(value)) return null;
  const tags = value.filter((tag): tag is string => typeof tag === 'string');
  const topics = [...new Set(tags.filter(isCustomerTopic))];
  return topics.length === 1 ? customerPostTags(topics[0], tags) : null;
}
export const communityCategories = ['전체', ...communityTopicTags, TIP_TAG];
/** 탭 거르기 — 의사꿀팁은 꿀팁 글만, 시술질문엔 주제 태그가 없는 예전 질문(임플란트·교정 태그 등)도 넣는다 */
export function postInCategory(post: Pick<Post, 'boardType' | 'tags' | 'authorTitle'>, category: string) {
  if (category === '전체') return true;
  if (category === TIP_TAG) return isTipPost(post);
  if (isTipPost(post)) return false;
  if (post.tags.includes(category)) return true;
  return category === '시술질문' && !post.tags.some(t => communityTopicTags.includes(t));
}
// 글에 붙일 수 있는 사진이 올라가는 폴더(/api/upload)
export const COMMUNITY_IMAGE_FOLDERS = ['community-posts', 'images'];
export const communityBoards = [
  { value: 'question', label: '의사에게 질문', icon: '/icons/community-doctor-board-v2.svg' },
  { value: 'free', label: '자유익명게시판', icon: '/icons/nav-community.svg' },
  { value: 'dental', label: '과별게시판', icon: '/icons/nav-reservation.svg' },
] as const;

export interface CommunityPostRow {
  id: string;
  board_type: Post['boardType'];
  title: string;
  content: string;
  author_id: string;
  is_anonymous?: boolean;
  anonymous_id?: string | null;
  is_secret?: boolean | null;
  created_at?: string;
  view_count?: number;
  like_count?: number;
  comment_count?: number;
  comments?: { count: number }[];
  image_url?: string | null;
  thumbnail_url?: string | null;
  tags?: string[];
  has_answer?: boolean;
  answer_count?: number;
  author?: { name?: string; is_doctor?: boolean; profile_image?: string } | null;
}

/** Prefer the live, viewer-visible count over the legacy cached counter. */
export function communityCommentCount(row: Pick<CommunityPostRow, 'comments' | 'comment_count'>) {
  return row.comments?.[0]?.count ?? row.comment_count ?? 0;
}

/** 화면에 내려 줄 작성자 id — 익명이면 본인에게만 준다(id 로 회원 이름을 찾을 수 있다). 그 밖에는 빈 값 */
export function visibleAuthorId(row: Pick<CommunityPostRow, 'author_id' | 'is_anonymous'>, viewerId: string | null) {
  return row.is_anonymous && row.author_id !== viewerId ? '' : row.author_id;
}

export function communityPostFromRow(p: CommunityPostRow, viewerId: string | null = null): Post {
  return {
    id: p.id, boardType: p.board_type, title: p.title, content: p.content,
    authorId: visibleAuthorId(p, viewerId),
    authorName: p.is_anonymous ? '익명' : p.author?.name || '익명',
    authorTitle: !p.is_anonymous && p.author?.is_doctor ? '의사' : undefined,
    authorProfileImage: p.is_anonymous ? undefined : p.author?.profile_image,
    isAnonymous: p.is_anonymous, anonymousId: p.anonymous_id ?? undefined, isSecret: Boolean(p.is_secret),
    date: p.created_at ? new Date(p.created_at).toLocaleDateString('ko-KR') : '',
    createdAt: p.created_at, viewCount: p.view_count ?? 0,
    likeCount: p.like_count ?? 0, commentCount: communityCommentCount(p),
    imageUrl: p.image_url?.startsWith('data:') ? undefined : p.image_url || undefined,
    thumbnailUrl: p.thumbnail_url?.startsWith('data:') ? undefined : p.thumbnail_url || undefined,
    tags: p.tags ?? [], hasAnswer: p.has_answer ?? false, answerCount: p.answer_count ?? 0,
  };
}

export function communityRelativeTime(post: Pick<Post, 'createdAt' | 'date'>) {
  const time = new Date(post.createdAt || post.date).getTime();
  if (!Number.isFinite(time)) return post.date;
  const minutes = Math.max(0, Math.floor((Date.now() - time) / 60000));
  if (minutes < 1) return '방금 전';
  if (minutes < 60) return `${minutes}분 전`;
  if (minutes < 1440) return `${Math.floor(minutes / 60)}시간 전`;
  if (minutes < 10080) return `${Math.floor(minutes / 1440)}일 전`;
  return new Date(time).toLocaleDateString('ko-KR', { month: 'long', day: 'numeric' });
}

export function getWeeklyPopularPosts(posts: Post[], now = new Date()) {
  const week = new Date(now);
  week.setDate(week.getDate() - ((week.getDay() + 6) % 7));
  week.setHours(0, 0, 0, 0);
  const answered = posts.filter(p => p.boardType === 'question' && (p.hasAnswer || (p.answerCount ?? 0) > 0));
  const current = answered.filter(p => new Date(p.createdAt || p.date).getTime() >= week.getTime());
  return [...(current.length ? current : answered)]
    .sort((a, b) => b.viewCount - a.viewCount || new Date(b.createdAt || b.date).getTime() - new Date(a.createdAt || a.date).getTime())
    .slice(0, 5);
}
