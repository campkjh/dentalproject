import { NextResponse, type NextRequest } from 'next/server';
import { createAdminClient } from '@/lib/supabase/server';

export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  try {
    const { postId } = await req.json();
    if (typeof postId !== 'string' || !/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(postId)) {
      return NextResponse.json({ count: 0 });
    }
    const admin = await createAdminClient();
    const { error } = await admin.rpc('increment_view_count', { p_post_id: postId });
    if (error) return NextResponse.json({ count: 0 });
    const { data } = await admin.from('posts').select('view_count').eq('id', postId).maybeSingle();
    return NextResponse.json({ count: data?.view_count ?? 0 });
  } catch {
    return NextResponse.json({ count: 0 });
  }
}
