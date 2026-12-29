import { NextResponse, type NextRequest } from 'next/server';
import { catalog } from './preview-catalog';
import { publicListing } from './showcase';
import { conversations } from './preview-feed';

const posts = conversations.map(c => c.post);
const json = (data: unknown, status = 200) => NextResponse.json(data, { status, headers: { 'Cache-Control': 'no-store' } });

export function previewResponse(request: NextRequest) {
  const { pathname, searchParams } = request.nextUrl;
  if (request.method === 'POST' && pathname === '/api/community/view') return json({});
  if (request.method !== 'GET') return;
  if (pathname === '/api/me') return json({ user: null });
  if (pathname === '/api/catalog') {
    // Development without Supabase mirrors the public cards, but cannot submit bookings.
    const hospitals = ['e6c62f66-ff5e-4c28-8255-8d047dbbe9de', '5a11230e-48b4-4c98-88b6-bec13348ab13'].map((id, index) => ({
      id, name: '테스트병원', category: index ? '성형외과' : '내과', tags: [], address: '', phone: '', location: '',
      coverImages: [], doctors: [], operatingHours: [], reviewCount: 0, rating: 0,
    }));
    const test = { ...catalog.products[5], id: '4c7affe9-3d82-4e77-8b04-17ebfefff99f',
      hospitalId: hospitals[0].id, hospitalName: hospitals[0].name, location: '', price: 200,
      rating: 0, reviewCount: 0, likeCount: 0 };
    return json({ ...catalog, ...publicListing(hospitals, [test], []), posts, comments: [] });
  }
  if (pathname === '/api/posts') {
    const board = searchParams.get('board');
    const limit = Number(searchParams.get('limit')) || 80;
    return json({ posts: posts.filter(p => !board || board === p.boardType).slice(0, Math.max(1,limit)) });
  }
  if (pathname === '/api/community/like') {
    return json({ liked: false, count: posts.find(p => p.id === searchParams.get('postId'))?.likeCount });
  }
  const match = pathname.match(/^\/api\/posts\/([^/]+)(\/comments)?$/);
  if (match) {
    const thread = conversations.find(c => c.post.id === match[1]);
    if (!thread) return json({ error: '게시글을 찾을 수 없습니다.' },404);
    return json(match[2] ? { comments: thread.comments, commentCount: thread.comments.length } : { post: thread.post });
  }
  if (/^\/api\/products\/preview-[^/]+\/like$/.test(pathname)) return json({ missing: true });
}
